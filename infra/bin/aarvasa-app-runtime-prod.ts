#!/usr/bin/env node
import { App, CliCredentialsStackSynthesizer, Tags } from "aws-cdk-lib";
import { APP_RUNTIME_PROD_STACK_ID, AppRuntimeProdStack } from "../src/stacks/app-runtime-prod-stack";
import { APP_RUNTIME_PROD_RELEASE } from "../src/stacks/app-runtime-prod-release";

/**
 * The private-database web runtime. Synthesizes only; an operator deploys it
 * after review, following docs/private-database-runbook.md. Every
 * environment-specific value is a context parameter, so no account, VPC or
 * security-group identifier is committed to this public repository:
 *
 *   npx cdk --app "node dist/infra/bin/aarvasa-app-runtime-prod.js" deploy AarvasaAppRuntimeProd \
 *     -c aarvasa:accountId=<account> -c vpcId=<vpc> -c azs=us-east-1a,us-east-1b \
 *     -c publicSubnetIds=<subnet-a>,<subnet-b> -c databaseSecurityGroupId=<sg> \
 *     -c cloudFrontPrefixListId=<pl> -c imageTag=<git sha> \
 *     -c aarvasa:cloudFrontSignerSecretArn=<exact ARN of the model-signer secret>
 *
 * Release settings (REEF flag, signer key and origins) come from the committed
 * src/stacks/app-runtime-prod-release.ts, not from optional context.
 */
const app = new App();
const ctx = (k: string): string => {
  const v = app.node.tryGetContext(k) as string | undefined;
  if (!v) throw new Error(`Missing -c ${k}=…`);
  return v;
};

const optionalCtx = (k: string): string | undefined => app.node.tryGetContext(k) as string | undefined;
const optionalEpochCtx = (k: string): number | undefined => {
  const value = optionalCtx(k);
  if (value === undefined) return undefined;
  const epoch = Number(value);
  if (!Number.isSafeInteger(epoch) || epoch <= 0) throw new Error(`Invalid epoch seconds in -c ${k}`);
  return epoch;
};

/*
 * The committed release (src/stacks/app-runtime-prod-release.ts) is what
 * production runs. A deploy must reproduce it: if it signs REEF media, the exact
 * signer-secret ARN is required, so leaving the context out fails here instead
 * of quietly removing the signer, the REEF flag and the residence origin.
 */
const release = APP_RUNTIME_PROD_RELEASE;
const withdrawReef = optionalCtx("aarvasa:reefRelease") === "withdraw";
const signerSecretArn = optionalCtx("aarvasa:cloudFrontSignerSecretArn");
if (!withdrawReef && !signerSecretArn) {
  throw new Error(
    "Production signs REEF media: pass -c aarvasa:cloudFrontSignerSecretArn=<exact ARN of " +
    `${release.signer.secretName}> (or -c aarvasa:reefRelease=withdraw to remove REEF deliberately).`,
  );
}
if (signerSecretArn && !signerSecretArn.includes(`:secret:${release.signer.secretName}-`)) {
  throw new Error(`The signer-secret ARN must name ${release.signer.secretName}.`);
}

const accountId = ctx("aarvasa:accountId");
const detected = process.env.CDK_DEFAULT_ACCOUNT;
if (detected && detected !== accountId) {
  throw new Error(`Refusing to continue: credentials are for account ${detected}, but aarvasa:accountId is ${accountId}.`);
}

new AppRuntimeProdStack(app, APP_RUNTIME_PROD_STACK_ID, {
  env: { account: accountId, region: "us-east-1" },
  synthesizer: new CliCredentialsStackSynthesizer(),
  description: "Aarvasa web runtime with a private database path (ECS Fargate behind CloudFront)",
  terminationProtection: true,
  namePrefix: "aarvasa-web-prod",
  vpcId: ctx("vpcId"),
  availabilityZones: ctx("azs").split(","),
  publicSubnetIds: ctx("publicSubnetIds").split(","),
  databaseSecurityGroupId: app.node.tryGetContext("databaseSecurityGroupId") as string | undefined,
  databaseSecretName: (app.node.tryGetContext("databaseSecretName") as string | undefined) ?? "aarvasa/prod/database/app-runtime",
  appConfigSecretName: (app.node.tryGetContext("appConfigSecretName") as string | undefined) ?? "aarvasa/prod/web/app-config",
  cloudFrontPrefixListId: ctx("cloudFrontPrefixListId"),
  imageRepositoryName: "aarvasa-web",
  imageTag: ctx("imageTag"),
  databaseInstanceId: app.node.tryGetContext("databaseInstanceId") as string | undefined,
  alertEmail: app.node.tryGetContext("alertEmail") as string | undefined,
  monthlyBudgetUsd: Number(app.node.tryGetContext("monthlyBudgetUsd") ?? 0) || undefined,
  githubRepository: app.node.tryGetContext("githubRepository") as string | undefined,
  githubOidcProviderArn: app.node.tryGetContext("githubOidcProviderArn") as string | undefined,
  hostedZoneId: app.node.tryGetContext("hostedZoneId") as string | undefined,
  domainName: app.node.tryGetContext("domainName") as string | undefined,
  siteSubdomain: app.node.tryGetContext("siteSubdomain") as string | undefined,
  apexRedirect: app.node.tryGetContext("apexRedirect") === "true" || app.node.tryGetContext("apexRedirect") === true,
  ...(withdrawReef ? {} : {
    cloudFrontSignerSecretArn: signerSecretArn,
    cloudFrontPublicKeyId: release.signer.publicKeyId,
    cloudFrontMediaOrigin: release.signer.mediaOrigin,
    reefExperienceEnabled: release.reefExperienceEnabled,
    reefResidenceOrigin: release.reefResidenceOrigin,
  }),
  mobileRefreshRotationEnabled: optionalCtx("aarvasa:mobileRefreshRotationEnabled") === "1",
  mobileRefreshLegacyIatBefore: optionalEpochCtx("aarvasa:mobileRefreshLegacyIatBefore"),
  mobileRefreshLegacyAcceptUntil: optionalEpochCtx("aarvasa:mobileRefreshLegacyAcceptUntil"),
});

Tags.of(app).add("Project", "aarvasa");
Tags.of(app).add("Environment", "production");
Tags.of(app).add("Component", "web-runtime");
app.synth();
