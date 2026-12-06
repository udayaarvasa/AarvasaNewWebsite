import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_RUNTIME_PROD_RELEASE } from "../src/stacks/app-runtime-prod-release";
import { APP_CONFIG_SECRET_KEYS, AppRuntimeProdStack, CONTAINER_PORT, ORIGIN_VERIFY_HEADER } from "../src/stacks/app-runtime-prod-stack";

const app = new App();
const stack = new AppRuntimeProdStack(app, "AppRuntimeTest", {
  env: { account: "123456789012", region: "us-east-1" },
  namePrefix: "aarvasa-web-prod",
  vpcId: "vpc-0123456789abcdef0",
  availabilityZones: ["us-east-1a", "us-east-1b"],
  publicSubnetIds: ["subnet-aaaaaaaaaaaaaaaaa", "subnet-bbbbbbbbbbbbbbbbb"],
  databaseSecurityGroupId: "sg-0databasedatabase",
  databaseSecretName: "aarvasa/prod/database/app-runtime",
  appConfigSecretName: "aarvasa/prod/web/app-config",
  cloudFrontPrefixListId: "pl-3b927c52",
  imageRepositoryName: "aarvasa-web",
  imageTag: "abc1234",
  databaseInstanceId: "database-1",
  alertEmail: "ops@example.test",
  monthlyBudgetUsd: 80,
  githubRepository: "example/web",
  githubOidcProviderArn: "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com",
});
type Res = { Type: string; Properties: Record<string, any> };
const t = Template.fromStack(stack).toJSON() as { Resources: Record<string, Res> };
const ofType = (type: string) => Object.values(t.Resources).filter((r) => r.Type === type).map((r) => r.Properties);

describe("private-database web runtime", () => {
  it("only ADDS a database ingress rule — from the task group, on 5432, never a CIDR", () => {
    const rules = ofType("AWS::EC2::SecurityGroupIngress").filter((r) => r.GroupId === "sg-0databasedatabase");
    assert.equal(rules.length, 1);
    assert.equal(rules[0].FromPort, 5432);
    assert.ok(rules[0].SourceSecurityGroupId, "source is a security group");
    assert.equal(rules[0].CidrIp, undefined);
    // No resource in this stack touches the database instance itself.
    assert.equal(ofType("AWS::RDS::DBInstance").length, 0);
  });

  it("admits the ALB from CloudFront's origin-facing range only, and the tasks from the ALB only", () => {
    const [alb] = ofType("AWS::ElasticLoadBalancingV2::LoadBalancer");
    assert.equal(alb.Scheme, "internet-facing");
    const groups = ofType("AWS::EC2::SecurityGroup");
    for (const g of groups) {
      assert.match(String(g.GroupDescription), /^[a-zA-Z0-9. _\-:/()#,@[\]+=&;{}!$*]*$/, "CloudFormation-valid description");
      assert.equal((g.SecurityGroupIngress ?? []).length, 0, "no inline ingress");
    }
    const ingress = ofType("AWS::EC2::SecurityGroupIngress");
    assert.equal(ingress.some((r) => r.CidrIp || r.CidrIpv6), false, "no CIDR ingress anywhere");
    assert.deepEqual(ingress.filter((r) => r.FromPort === 80).map((r) => r.SourcePrefixListId), ["pl-3b927c52"]);
    const taskIngress = ofType("AWS::EC2::SecurityGroupIngress").filter((r) => r.FromPort === CONTAINER_PORT);
    assert.equal(taskIngress.length, 1);
    assert.ok(taskIngress[0].SourceSecurityGroupId);
  });

  it("injects every secret from Secrets Manager; none is a plain environment variable", () => {
    const [task] = ofType("AWS::ECS::TaskDefinition");
    const [web] = task.ContainerDefinitions;
    const names = web.Secrets.map((s: any) => s.Name).sort();
    assert.deepEqual(names, ["DATABASE_URL", ...APP_CONFIG_SECRET_KEYS].sort());
    const env = Object.fromEntries(web.Environment.map((e: any) => [e.Name, e.Value]));
    for (const k of ["DATABASE_URL", ...APP_CONFIG_SECRET_KEYS]) assert.equal(env[k], undefined, k);
  });

  it("runs one Graviton task with public IPs (no NAT gateway), scales to three, and rolls back a failed deployment", () => {
    const [svc] = ofType("AWS::ECS::Service");
    assert.equal(svc.DesiredCount, 1);
    assert.equal(svc.DeploymentConfiguration.MinimumHealthyPercent, 100, "deploys start the new task first");
    const [task] = ofType("AWS::ECS::TaskDefinition");
    assert.equal(task.RuntimePlatform.CpuArchitecture, "ARM64");
    const [target] = ofType("AWS::ApplicationAutoScaling::ScalableTarget");
    assert.equal(target.MinCapacity, 1);
    assert.equal(target.MaxCapacity, 3);
    assert.equal(svc.NetworkConfiguration.AwsvpcConfiguration.AssignPublicIp, "ENABLED");
    assert.deepEqual(svc.DeploymentConfiguration.DeploymentCircuitBreaker, { Enable: true, Rollback: true });
    assert.equal(ofType("AWS::EC2::NatGateway").length, 0);
  });

  it("never caches through CloudFront, so a session cookie cannot be replayed", () => {
    const [cdn] = ofType("AWS::CloudFront::Distribution");
    const b = cdn.DistributionConfig.DefaultCacheBehavior;
    assert.equal(b.CachePolicyId, "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"); // Managed-CachingDisabled
    assert.equal(b.ViewerProtocolPolicy, "redirect-to-https");
  });

  it("puts a WAF with managed rules and sign-in rate limits in front of CloudFront", () => {
    const [acl] = ofType("AWS::WAFv2::WebACL");
    assert.equal(acl.Scope, "CLOUDFRONT");
    const names = acl.Rules.map((r: any) => r.Name);
    for (const n of ["AWSManagedRulesAmazonIpReputationList", "AWSManagedRulesCommonRuleSet", "AWSManagedRulesKnownBadInputsRuleSet", "SignInRateLimit", "GlobalRateLimit"]) {
      assert.ok(names.includes(n), n);
    }
    const signIn = acl.Rules.find((r: any) => r.Name === "SignInRateLimit");
    assert.ok(signIn.Statement.RateBasedStatement.Limit <= 100);
    const [cdn] = ofType("AWS::CloudFront::Distribution");
    assert.ok(cdn.DistributionConfig.WebACLId, "distribution uses the web ACL");
  });

  it("refuses ALB requests that do not carry CloudFront's secret header", () => {
    const [listener] = ofType("AWS::ElasticLoadBalancingV2::Listener");
    assert.equal(listener.DefaultActions[0].Type, "fixed-response");
    assert.equal(listener.DefaultActions[0].FixedResponseConfig.StatusCode, "403");
    const [rule] = ofType("AWS::ElasticLoadBalancingV2::ListenerRule");
    assert.equal(rule.Conditions[0].HttpHeaderConfig.HttpHeaderName, ORIGIN_VERIFY_HEADER);
    const [cdn] = ofType("AWS::CloudFront::Distribution");
    const headers = cdn.DistributionConfig.Origins[0].OriginCustomHeaders;
    assert.equal(headers[0].HeaderName, ORIGIN_VERIFY_HEADER);
    assert.doesNotMatch(JSON.stringify(headers[0].HeaderValue), /^"[A-Za-z0-9]{48}"$/, "value is a dynamic reference, not a literal");
  });

  it("alarms on outages, errors, load and the database, and mails a budget warning", () => {
    const alarms = ofType("AWS::CloudWatch::Alarm").map((a) => a.AlarmName);
    for (const n of ["SiteDown", "ServerErrors", "SlowResponses", "CpuHigh", "MemoryHigh", "DatabaseCpuHigh", "DatabaseStorageLow"]) {
      assert.ok(alarms.includes(`aarvasa-web-prod-${n}`), n);
    }
    for (const a of ofType("AWS::CloudWatch::Alarm")) assert.equal(a.AlarmActions.length, 1);
    assert.equal(ofType("AWS::SNS::Subscription")[0].Endpoint, "ops@example.test");
    assert.equal(ofType("AWS::Budgets::Budget")[0].Budget.BudgetLimit.Amount, 80);
  });

  it("lets only the main branch of the repository deploy, without long-lived keys", () => {
    const role = ofType("AWS::IAM::Role").find((r) => r.RoleName === "aarvasa-web-prod-github-deploy")!;
    const condition = role.AssumeRolePolicyDocument.Statement[0].Condition.StringEquals;
    assert.equal(condition["token.actions.githubusercontent.com:sub"], "repo:example/web:ref:refs/heads/main");
    assert.equal(ofType("AWS::IAM::User").length, 0);
    assert.equal(ofType("AWS::IAM::AccessKey").length, 0);
  });
});

describe("reconciled production safeguard (external DatabaseFromTasks)", () => {
  const prodApp = new App();
  const prodStack = new AppRuntimeProdStack(prodApp, "AppRuntimeProdSafeguardTest", {
    env: { account: "123456789012", region: "us-east-1" },
    namePrefix: "aarvasa-web-prod",
    vpcId: "vpc-0123456789abcdef0",
    availabilityZones: ["us-east-1a", "us-east-1b"],
    publicSubnetIds: ["subnet-aaaaaaaaaaaaaaaaa", "subnet-bbbbbbbbbbbbbbbbb"],
    databaseSecretName: "arn:aws:secretsmanager:us-east-1:123456789012:secret:aarvasa/prod/database/app-runtime-xxxxxx",
    appConfigSecretName: "arn:aws:secretsmanager:us-east-1:123456789012:secret:aarvasa/prod/web/app-config-yyyyyy",
    cloudFrontPrefixListId: "pl-3b927c52",
    imageRepositoryName: "aarvasa-web",
    imageTag: "abc1234",
    databaseInstanceId: "database-1",
    alertEmail: "ops@example.test",
    monthlyBudgetUsd: 80,
    githubRepository: "example/web",
    hostedZoneId: "Z00000000000000000000",
    domainName: "example.test",
    siteSubdomain: "new",
    apexRedirect: true,
  });
  const prodTemplate = Template.fromStack(prodStack).toJSON() as { Resources: Record<string, Res> };
  const prodOfType = (type: string) => Object.values(prodTemplate.Resources).filter((r) => r.Type === type).map((r) => r.Properties);

  it("omits DatabaseFromTasks (port 5432 ingress) when databaseSecurityGroupId is omitted", () => {
    const dbIngress = prodOfType("AWS::EC2::SecurityGroupIngress").filter((r) => r.FromPort === 5432);
    assert.equal(dbIngress.length, 0, "must not recreate DatabaseFromTasks when external SG rule is used");
    assert.equal(prodTemplate.Resources.DatabaseFromTasks, undefined);
  });

  it("uses native OIDC provider, full secret ARNs, and custom domain resources when configured", () => {
    assert.equal(prodOfType("AWS::IAM::OIDCProvider").length, 1);
    assert.equal(prodOfType("AWS::CertificateManager::Certificate").length, 1);
    assert.equal(prodOfType("AWS::CloudFront::Function").length, 1);
    assert.equal(prodOfType("AWS::Route53::RecordSet").length, 2);
    const [task] = prodOfType("AWS::ECS::TaskDefinition");
    const dbSecret = task.ContainerDefinitions[0].Secrets.find((s: any) => s.Name === "DATABASE_URL");
    assert.match(dbSecret.ValueFrom, /aarvasa\/prod\/database\/app-runtime-xxxxxx:url::$/);
  });
});

describe("REEF release configuration", () => {
  const base = {
    env: { account: "123456789012", region: "us-east-1" },
    namePrefix: "aarvasa-web-prod",
    vpcId: "vpc-0123456789abcdef0",
    availabilityZones: ["us-east-1a", "us-east-1b"],
    publicSubnetIds: ["subnet-aaaaaaaaaaaaaaaaa", "subnet-bbbbbbbbbbbbbbbbb"],
    databaseSecretName: "aarvasa/prod/database/app-runtime",
    appConfigSecretName: "aarvasa/prod/web/app-config",
    cloudFrontPrefixListId: "pl-3b927c52",
    imageRepositoryName: "aarvasa-web",
    imageTag: "abc1234",
  };
  const signer = {
    cloudFrontSignerSecretArn: "arn:aws:secretsmanager:us-east-1:123456789012:secret:aarvasa/prod/cloudfront/model-signer-AbCdEf",
    cloudFrontPublicKeyId: APP_RUNTIME_PROD_RELEASE.signer.publicKeyId,
    cloudFrontMediaOrigin: APP_RUNTIME_PROD_RELEASE.signer.mediaOrigin,
  };
  let n = 0;
  const synth = (props: Record<string, unknown>) => {
    const s = new AppRuntimeProdStack(new App(), `ReefRelease${n++}`, { ...base, ...props } as any);
    return Template.fromStack(s).toJSON() as { Resources: Record<string, Res> };
  };
  const envOf = (tpl: { Resources: Record<string, Res> }) => {
    const task = Object.values(tpl.Resources).find((r) => r.Type === "AWS::ECS::TaskDefinition")!;
    return Object.fromEntries((task.Properties.ContainerDefinitions[0].Environment as Array<{ Name: string; Value: unknown }>).map((e) => [e.Name, e.Value]));
  };

  it("the committed release reproduces the live REEF, signer and residence settings", () => {
    const env = envOf(synth({ ...signer, reefExperienceEnabled: true, reefResidenceOrigin: APP_RUNTIME_PROD_RELEASE.reefResidenceOrigin }));
    assert.equal(env.AARVASA_REEF_EXPERIENCE, "1");
    assert.equal(env.AARVASA_REEF_RESIDENCE_ORIGIN, "https://doddmim7wttd0.cloudfront.net/m/reefresidence/75a70e8e5507018f");
    assert.equal(env.AARVASA_CLOUDFRONT_SIGNER_ENABLED, "1");
    assert.equal(env.AARVASA_CLOUDFRONT_PUBLIC_KEY_ID, "K3SVKCONPL5545");
    assert.equal(env.AARVASA_CLOUDFRONT_MEDIA_ORIGIN, "https://doddmim7wttd0.cloudfront.net/");
    assert.equal(env.AARVASA_CLOUDFRONT_SIGNER_SECRET_ARN, signer.cloudFrontSignerSecretArn);
    assert.equal(env.AARVASA_MOBILE_REFRESH_ROTATION_ENABLED, undefined, "rotation stays off");
  });

  it("grants the task role read on the exact signer secret only", () => {
    const tpl = synth({ ...signer, reefExperienceEnabled: true, reefResidenceOrigin: APP_RUNTIME_PROD_RELEASE.reefResidenceOrigin });
    const policies = Object.values(tpl.Resources).filter((r) => r.Type === "AWS::IAM::Policy");
    const grant = policies.find((p) => JSON.stringify(p.Properties).includes("model-signer-AbCdEf"));
    assert.ok(grant, "a policy names the exact secret");
    assert.equal(JSON.stringify(grant!.Properties).includes('"Resource":"*"'), false);
  });

  it("refuses a REEF experience without the signer or the residence origin", () => {
    assert.throws(() => synth({ reefExperienceEnabled: true }), /needs the CloudFront signer and the residence origin/);
    assert.throws(() => synth({ ...signer, reefExperienceEnabled: true }), /needs the CloudFront signer and the residence origin/);
  });

  it("keeps the residence under the signed m/reefresidence/ prefix of the media origin", () => {
    for (const bad of [
      "https://doddmim7wttd0.cloudfront.net/m/other/75a70e8e5507018f",
      "https://elsewhere.cloudfront.net/m/reefresidence/75a70e8e5507018f",
      "https://doddmim7wttd0.cloudfront.net/m/reefresidence/75a70e8e5507018f/",
    ]) assert.throws(() => synth({ ...signer, reefResidenceOrigin: bad }), /residence origin/, bad);
    assert.throws(() => synth({ reefResidenceOrigin: APP_RUNTIME_PROD_RELEASE.reefResidenceOrigin }), /residence origin/, "no media origin");
  });

  it("refuses a partial signer or a non-CloudFront media origin", () => {
    assert.throws(() => synth({ cloudFrontPublicKeyId: "K3SVKCONPL5545" }), /together/);
    assert.throws(() => synth({ ...signer, cloudFrontMediaOrigin: "https://example.com/" }), /media origin/);
  });

  it("keeps refresh rotation's legacy window bounded to 14 days", () => {
    const env = envOf(synth({ mobileRefreshRotationEnabled: true, mobileRefreshLegacyIatBefore: 1_800_000_000, mobileRefreshLegacyAcceptUntil: 1_801_209_600 }));
    assert.equal(env.AARVASA_MOBILE_REFRESH_ROTATION_ENABLED, "1");
    assert.throws(() => synth({ mobileRefreshRotationEnabled: true, mobileRefreshLegacyIatBefore: 1_800_000_000, mobileRefreshLegacyAcceptUntil: 1_801_209_601 }), /14 days/);
    assert.throws(() => synth({ mobileRefreshLegacyIatBefore: 1_800_000_000 }), /while rotation is disabled/);
  });

  it("the deploy entry point fails closed without the signer ARN instead of dropping REEF", () => {
    const bin = readFileSync(join(__dirname, "..", "bin", "aarvasa-app-runtime-prod.js"), "utf8");
    assert.match(bin, /if \(!withdrawReef && !signerSecretArn\)/);
    const r = spawnSync(process.execPath, [join(__dirname, "..", "bin", "aarvasa-app-runtime-prod.js")], {
      env: { ...process.env, CDK_CONTEXT_JSON: JSON.stringify({ "aarvasa:accountId": "123456789012" }), CDK_OUTDIR: mkdtempSync(join(tmpdir(), "cdk-")) },
      encoding: "utf8",
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Production signs REEF media/);
  });
});
