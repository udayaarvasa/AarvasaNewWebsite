import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { CfnBudget } from "aws-cdk-lib/aws-budgets";
import { Certificate, CertificateValidation } from "aws-cdk-lib/aws-certificatemanager";
import { Alarm, ComparisonOperator, MathExpression, Metric, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { EmailSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import { CfnWebACL } from "aws-cdk-lib/aws-wafv2";
import { Effect, OidcProviderNative, OpenIdConnectProvider, PolicyStatement, Role, WebIdentityPrincipal } from "aws-cdk-lib/aws-iam";
import { createAlertTopic } from "./alarm-topic";
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function as CloudFrontFunction,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  HttpVersion,
  OriginProtocolPolicy,
  OriginRequestPolicy,
  PriceClass,
  ViewerProtocolPolicy,
} from "aws-cdk-lib/aws-cloudfront";
import { LoadBalancerV2Origin } from "aws-cdk-lib/aws-cloudfront-origins";
import { AaaaRecord, ARecord, HostedZone, RecordTarget } from "aws-cdk-lib/aws-route53";
import { CloudFrontTarget } from "aws-cdk-lib/aws-route53-targets";
import { CfnSecurityGroupIngress, Peer, Port, SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { Repository } from "aws-cdk-lib/aws-ecr";
import {
  Cluster,
  ContainerImage,
  ContainerInsights,
  CpuArchitecture,
  FargateService,
  FargateTaskDefinition,
  LogDrivers,
  OperatingSystemFamily,
  Secret as EcsSecret,
} from "aws-cdk-lib/aws-ecs";
import { ApplicationLoadBalancer, ApplicationProtocol, ListenerAction, ListenerCondition } from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";

/**
 * The production web runtime that reaches the database privately.
 *
 * WHY. Amplify Hosting's SSR compute cannot join a VPC, so while the site runs
 * there the database must accept connections from the internet. This stack is
 * the replacement path: the same Next.js app as a container on ECS Fargate in
 * the database's own VPC and region, so the database can later drop its public
 * endpoint and its 0.0.0.0/0 rule.
 *
 * COST. One Graviton task (0.5 vCPU / 1 GB) that scales out to three on CPU,
 * no NAT gateway, no Container Insights (alarms use the free AWS/ECS metrics).
 *
 * PROTECTION. WAF on CloudFront (AWS managed rules, IP reputation, rate
 * limits, tighter on sign-in), and a secret origin header the ALB requires,
 * so the ALB cannot be used to bypass CloudFront and the WAF.
 *
 * MONITORING. Alarms for 5xx, unhealthy targets, CPU, memory and the
 * database, plus a monthly budget, all to one SNS topic (email optional).
 *
 * SHAPE, chosen for the fewest moving parts and no NAT gateway:
 *   CloudFront -> ALB (accepts only CloudFront's origin-facing range)
 *              -> Fargate tasks in the VPC's public subnets with public IPs
 *                 (outbound to Google, Gemini and Cloudinary needs no NAT)
 *              -> RDS on 5432, admitted from the task security group only.
 *
 * WHAT IT DOES NOT DO. It never removes the database's public access or its
 * existing rules: it only ADDS an ingress rule from the task security group.
 * Closing the public path is a separate, later step in
 * docs/private-database-runbook.md, taken only after the cutover is proven.
 *
 * Secrets are read at task start: DATABASE_URL from the existing restricted
 * aarvasa_app secret (its `url` field), everything else from one app-config
 * secret. Nothing secret is a plain environment variable or in the image.
 */

export const APP_RUNTIME_PROD_STACK_ID = "AarvasaAppRuntimeProd";

/** Keys the app-config secret must hold (DATABASE_URL comes from the database secret). */
export const APP_CONFIG_SECRET_KEYS = [
  "AUTH_SECRET",
  "AUTH_URL",
  "AUTH_GOOGLE_ID",
  "AUTH_GOOGLE_SECRET",
  "GEMINI_API_KEY",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_UPLOAD_PRESET",
] as const;

export const CONTAINER_PORT = 3000;

export interface AppRuntimeProdStackProps extends StackProps {
  readonly namePrefix: string;
  /** The VPC the database lives in. */
  readonly vpcId: string;
  readonly availabilityZones: readonly string[];
  /** Public subnets of that VPC, one per availability zone, in the same order. */
  readonly publicSubnetIds: readonly string[];
  /** Optional: only set if CFN should manage an ingress rule on an external DB SG (sgr-0a84dc313542401b6 is managed externally). */
  readonly databaseSecurityGroupId?: string;
  /** The restricted aarvasa_app secret; its `url` field becomes DATABASE_URL. */
  readonly databaseSecretName: string;
  /** JSON secret holding APP_CONFIG_SECRET_KEYS. */
  readonly appConfigSecretName: string;
  /** CloudFront's managed origin-facing prefix list in this region. */
  readonly cloudFrontPrefixListId: string;
  readonly imageRepositoryName: string;
  readonly imageTag: string;
  /** Optional, exact CloudFront signing secret. Omit to keep the signer disabled. */
  readonly cloudFrontSignerSecretArn?: string;
  readonly cloudFrontPublicKeyId?: string;
  readonly cloudFrontMediaOrigin?: string;
  /** Serve /experience/reef (AARVASA_REEF_EXPERIENCE=1). Needs the signer and the residence origin. */
  readonly reefExperienceEnabled?: boolean;
  /** Signed origin of the illustrative REEF residence (AARVASA_REEF_RESIDENCE_ORIGIN), under the media origin's m/reefresidence/. */
  readonly reefResidenceOrigin?: string;
  /** Enable database-backed rotating refresh tokens only after the additive migration is deployed. */
  readonly mobileRefreshRotationEnabled?: boolean;
  /** Epoch-second cutoff and hard end of the one-time legacy-token grace window. */
  readonly mobileRefreshLegacyIatBefore?: number;
  readonly mobileRefreshLegacyAcceptUntil?: number;
  /** Minimum tasks. One is enough at current traffic; deploys still start the new task first. */
  readonly desiredCount?: number;
  /** Upper bound for CPU-based scale-out. */
  readonly maxCount?: number;
  /** The RDS instance identifier, for database alarms. */
  readonly databaseInstanceId?: string;
  /** Where alarm and budget mail goes (the recipient confirms the subscription). */
  readonly alertEmail?: string;
  /** Monthly budget for the whole account, in USD. */
  readonly monthlyBudgetUsd?: number;
  /** "owner/repo" whose main branch may deploy new images (GitHub OIDC). */
  readonly githubRepository?: string;
  /** ARN of the account's existing GitHub OIDC provider, if one exists. */
  readonly githubOidcProviderArn?: string;
  /** Optional Route 53 hosted zone ID for custom domain, ACM cert, and DNS alias records. */
  readonly hostedZoneId?: string;
  /** Optional apex domain name (e.g. aarvasa.com). */
  readonly domainName?: string;
  /** Optional subdomain label for CloudFront alias & Route 53 records (e.g. new). */
  readonly siteSubdomain?: string;
  /** Whether to attach a CloudFront viewer-request Function redirecting bare apex to www. */
  readonly apexRedirect?: boolean;
}

/** Header CloudFront adds and the ALB requires; its value is a generated secret. */
export const ORIGIN_VERIFY_HEADER = "x-aarvasa-origin-verify";

export class AppRuntimeProdStack extends Stack {
  public readonly service: FargateService;
  public readonly loadBalancer: ApplicationLoadBalancer;
  public readonly distribution: Distribution;
  public readonly taskSecurityGroup: SecurityGroup;

  constructor(scope: Construct, id: string, props: AppRuntimeProdStackProps) {
    super(scope, id, props);

    if (props.availabilityZones.length !== props.publicSubnetIds.length || props.publicSubnetIds.length < 2) {
      throw new Error("Give at least two public subnets, one per availability zone, in matching order.");
    }
    const signerConfigured = Boolean(props.cloudFrontSignerSecretArn || props.cloudFrontPublicKeyId || props.cloudFrontMediaOrigin);
    if (signerConfigured && !(props.cloudFrontSignerSecretArn && props.cloudFrontPublicKeyId && props.cloudFrontMediaOrigin)) {
      throw new Error("Configure the CloudFront signer secret, key ID, and media origin together.");
    }
    if (props.cloudFrontSignerSecretArn && !/^arn:aws:secretsmanager:[a-z0-9-]+:\d{12}:secret:[A-Za-z0-9/_+=.@-]+$/.test(props.cloudFrontSignerSecretArn)) {
      throw new Error("CloudFront signer secret must be an exact Secrets Manager ARN.");
    }
    if (props.cloudFrontMediaOrigin && !/^https:\/\/[a-z0-9.-]+\.cloudfront\.net\/?$/.test(props.cloudFrontMediaOrigin)) {
      throw new Error("CloudFront media origin must be https://<distribution>.cloudfront.net/.");
    }
    if (props.reefResidenceOrigin !== undefined) {
      const media = props.cloudFrontMediaOrigin?.replace(/\/+$/, "");
      if (!media || !props.reefResidenceOrigin.startsWith(`${media}/m/reefresidence/`) || props.reefResidenceOrigin.endsWith("/")) {
        throw new Error("The REEF residence origin must sit under the signed media origin's m/reefresidence/ prefix, without a trailing slash.");
      }
    }
    if (props.reefExperienceEnabled && !(signerConfigured && props.reefResidenceOrigin)) {
      // The residence is only served signed; enabling the experience without both would publish a broken page.
      throw new Error("The REEF experience needs the CloudFront signer and the residence origin.");
    }
    const hasRefreshWindow = props.mobileRefreshLegacyIatBefore !== undefined || props.mobileRefreshLegacyAcceptUntil !== undefined;
    if (props.mobileRefreshRotationEnabled && (
      !Number.isSafeInteger(props.mobileRefreshLegacyIatBefore) ||
      !Number.isSafeInteger(props.mobileRefreshLegacyAcceptUntil) ||
      props.mobileRefreshLegacyAcceptUntil! <= props.mobileRefreshLegacyIatBefore! ||
      props.mobileRefreshLegacyAcceptUntil! - props.mobileRefreshLegacyIatBefore! > 14 * 24 * 60 * 60
    )) {
      throw new Error("Refresh-token rotation requires an epoch-second legacy window no longer than 14 days.");
    }
    if (!props.mobileRefreshRotationEnabled && hasRefreshWindow) {
      throw new Error("Do not configure a legacy refresh window while rotation is disabled.");
    }

    const vpc = Vpc.fromVpcAttributes(this, "Vpc", {
      vpcId: props.vpcId,
      availabilityZones: [...props.availabilityZones],
      publicSubnetIds: [...props.publicSubnetIds],
    });

    const albSecurityGroup = new SecurityGroup(this, "AlbSecurityGroup", {
      vpc,
      description: "ALB - HTTP from the CloudFront origin-facing range only",
      allowAllOutbound: false,
    });
    albSecurityGroup.addIngressRule(Peer.prefixList(props.cloudFrontPrefixListId), Port.tcp(80), "CloudFront origin-facing");

    this.taskSecurityGroup = new SecurityGroup(this, "TaskSecurityGroup", {
      vpc,
      description: "Web tasks: from the ALB only; outbound for the database and third-party APIs",
      allowAllOutbound: true,
    });
    this.taskSecurityGroup.addIngressRule(albSecurityGroup, Port.tcp(CONTAINER_PORT), "ALB to web tasks");
    albSecurityGroup.addEgressRule(this.taskSecurityGroup, Port.tcp(CONTAINER_PORT), "ALB to web tasks");

    // Only create DatabaseFromTasks if databaseSecurityGroupId is explicitly provided;
    // production sgr-0a84dc313542401b6 on sg-09c0cba244a6458c1 is managed externally.
    if (props.databaseSecurityGroupId) {
      new CfnSecurityGroupIngress(this, "DatabaseFromTasks", {
        groupId: props.databaseSecurityGroupId,
        ipProtocol: "tcp",
        fromPort: 5432,
        toPort: 5432,
        sourceSecurityGroupId: this.taskSecurityGroup.securityGroupId,
        description: "Aarvasa web tasks (private path)",
      });
    }

    const databaseSecret = props.databaseSecretName.startsWith("arn:")
      ? Secret.fromSecretCompleteArn(this, "DatabaseSecret", props.databaseSecretName)
      : Secret.fromSecretNameV2(this, "DatabaseSecret", props.databaseSecretName);
    const appConfigSecret = props.appConfigSecretName.startsWith("arn:")
      ? Secret.fromSecretCompleteArn(this, "AppConfigSecret", props.appConfigSecretName)
      : Secret.fromSecretNameV2(this, "AppConfigSecret", props.appConfigSecretName);
    const originVerify = new Secret(this, "OriginVerify", {
      description: "Shared value CloudFront sends and the ALB requires",
      generateSecretString: { excludePunctuation: true, passwordLength: 48 },
    });
    // Resolved by CloudFormation at deploy time; never in the synthesized template.
    const originVerifyValue = originVerify.secretValue.unsafeUnwrap();

    const logGroup = new LogGroup(this, "Logs", {
      logGroupName: `/${props.namePrefix}/web`,
      retention: RetentionDays.THREE_MONTHS,
    });

    const taskDefinition = new FargateTaskDefinition(this, "Task", {
      cpu: 512,
      memoryLimitMiB: 1024,
      // Graviton: about 20% cheaper; Prisma ships linux-arm64-openssl-3.0.x (schema binaryTargets).
      runtimePlatform: { cpuArchitecture: CpuArchitecture.ARM64, operatingSystemFamily: OperatingSystemFamily.LINUX },
    });
    const signerSecret = props.cloudFrontSignerSecretArn
      ? Secret.fromSecretCompleteArn(this, "CloudFrontSignerSecret", props.cloudFrontSignerSecretArn)
      : undefined;
    signerSecret?.grantRead(taskDefinition.taskRole);
    taskDefinition.addContainer("web", {
      image: ContainerImage.fromEcrRepository(
        Repository.fromRepositoryName(this, "Images", props.imageRepositoryName),
        props.imageTag,
      ),
      portMappings: [{ containerPort: CONTAINER_PORT }],
      environment: {
        NODE_ENV: "production",
        AUTH_TRUST_HOST: "true",
        ...(props.reefExperienceEnabled ? { AARVASA_REEF_EXPERIENCE: "1" } : {}),
        ...(props.reefResidenceOrigin ? { AARVASA_REEF_RESIDENCE_ORIGIN: props.reefResidenceOrigin } : {}),
        ...(props.mobileRefreshRotationEnabled ? {
          AARVASA_MOBILE_REFRESH_ROTATION_ENABLED: "1",
          AARVASA_MOBILE_REFRESH_LEGACY_IAT_BEFORE: String(props.mobileRefreshLegacyIatBefore),
          AARVASA_MOBILE_REFRESH_LEGACY_ACCEPT_UNTIL: String(props.mobileRefreshLegacyAcceptUntil),
        } : {}),
        ...(signerSecret ? {
          AWS_REGION: this.region,
          AARVASA_CLOUDFRONT_SIGNER_ENABLED: "1",
          AARVASA_CLOUDFRONT_PUBLIC_KEY_ID: props.cloudFrontPublicKeyId!,
          AARVASA_CLOUDFRONT_MEDIA_ORIGIN: props.cloudFrontMediaOrigin!,
          AARVASA_CLOUDFRONT_SIGNER_SECRET_ARN: props.cloudFrontSignerSecretArn!,
        } : {}),
      },
      secrets: {
        DATABASE_URL: EcsSecret.fromSecretsManager(databaseSecret, "url"),
        ...Object.fromEntries(APP_CONFIG_SECRET_KEYS.map((k) => [k, EcsSecret.fromSecretsManager(appConfigSecret, k)])),
      },
      logging: LogDrivers.awsLogs({ logGroup, streamPrefix: "web" }),
      readonlyRootFilesystem: false,
    });

    const cluster = new Cluster(this, "Cluster", {
      vpc,
      // Container Insights bills per metric; the free AWS/ECS metrics cover the alarms.
      containerInsightsV2: ContainerInsights.DISABLED,
    });

    this.service = new FargateService(this, "Service", {
      cluster,
      taskDefinition,
      desiredCount: props.desiredCount ?? 1,
      assignPublicIp: true,
      vpcSubnets: { subnetType: SubnetType.PUBLIC },
      securityGroups: [this.taskSecurityGroup],
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
      circuitBreaker: { rollback: true },
      enableExecuteCommand: false,
    });
    const scaling = this.service.autoScaleTaskCount({ minCapacity: props.desiredCount ?? 1, maxCapacity: props.maxCount ?? 3 });
    scaling.scaleOnCpuUtilization("Cpu", {
      targetUtilizationPercent: 60,
      scaleOutCooldown: Duration.seconds(60),
      scaleInCooldown: Duration.minutes(5),
    });

    this.loadBalancer = new ApplicationLoadBalancer(this, "Alb", {
      vpc,
      internetFacing: true,
      securityGroup: albSecurityGroup,
      vpcSubnets: { subnetType: SubnetType.PUBLIC },
      dropInvalidHeaderFields: true,
    });
    const listener = this.loadBalancer.addListener("Http", {
      port: 80,
      protocol: ApplicationProtocol.HTTP,
      open: false,
      // Anything without CloudFront's secret header is refused.
      defaultAction: ListenerAction.fixedResponse(403, { contentType: "text/plain", messageBody: "Forbidden" }),
    });
    const targets = listener.addTargets("Web", {
      priority: 10,
      conditions: [ListenerCondition.httpHeader(ORIGIN_VERIFY_HEADER, [originVerifyValue])],
      port: CONTAINER_PORT,
      protocol: ApplicationProtocol.HTTP,
      targets: [this.service],
      healthCheck: { path: "/robots.txt", healthyHttpCodes: "200", interval: Duration.seconds(15) },
      deregistrationDelay: Duration.seconds(20),
    });

    const webAcl = this.createWebAcl(props.namePrefix);

    const hostedZone = props.hostedZoneId && props.domainName
      ? HostedZone.fromHostedZoneAttributes(this, "HostedZone", {
          hostedZoneId: props.hostedZoneId,
          zoneName: props.domainName,
        })
      : undefined;
    const certificate = hostedZone && props.domainName
      ? new Certificate(this, "Certificate", {
          domainName: props.domainName,
          subjectAlternativeNames: [`*.${props.domainName}`],
          validation: CertificateValidation.fromDns(hostedZone),
        })
      : undefined;
    const apexRedirect = props.apexRedirect
      ? new CloudFrontFunction(this, "ApexRedirect", {
          comment: "301 the bare domain to the canonical www host",
          runtime: FunctionRuntime.JS_2_0,
          code: FunctionCode.fromInline(`
function handler(event) {
  var req = event.request;
  if (req.headers.host && req.headers.host.value === "aarvasa.com") {
    var qs = [];
    for (var k in req.querystring) {
      var v = req.querystring[k];
      if (v.multiValue) { for (var i = 0; i < v.multiValue.length; i++) qs.push(k + "=" + v.multiValue[i].value); }
      else qs.push(v.value === "" ? k : k + "=" + v.value);
    }
    return { statusCode: 301, statusDescription: "Moved Permanently",
      headers: { location: { value: "https://www.aarvasa.com" + req.uri + (qs.length ? "?" + qs.join("&") : "") } } };
  }
  return req;
}`),
        })
      : undefined;
    const siteFqdn = props.domainName
      ? (props.siteSubdomain ? `${props.siteSubdomain}.${props.domainName}` : props.domainName)
      : undefined;

    this.distribution = new Distribution(this, "Cdn", {
      comment: `${props.namePrefix}: Aarvasa web (private database path)`,
      httpVersion: HttpVersion.HTTP2_AND_3,
      // Includes India and the Middle East; excludes only South America and Oceania edges.
      priceClass: PriceClass.PRICE_CLASS_200,
      webAclId: webAcl.attrArn,
      ...(certificate && siteFqdn && props.domainName
        ? { certificate, domainNames: [siteFqdn, `*.${props.domainName}`] }
        : {}),
      defaultBehavior: {
        origin: new LoadBalancerV2Origin(this.loadBalancer, {
          protocolPolicy: OriginProtocolPolicy.HTTP_ONLY,
          customHeaders: { [ORIGIN_VERIFY_HEADER]: originVerifyValue },
        }),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: AllowedMethods.ALLOW_ALL,
        // The app sets its own Cache-Control; sessions must never be cached.
        cachePolicy: CachePolicy.CACHING_DISABLED,
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER,
        ...(apexRedirect
          ? { functionAssociations: [{ function: apexRedirect, eventType: FunctionEventType.VIEWER_REQUEST }] }
          : {}),
      },
    });

    if (hostedZone && siteFqdn && props.siteSubdomain) {
      const suffix = siteFqdn.replace(/[^a-zA-Z0-9]/g, "");
      new ARecord(this, `A${suffix}`, {
        zone: hostedZone,
        recordName: siteFqdn,
        target: RecordTarget.fromAlias(new CloudFrontTarget(this.distribution)),
      });
      new AaaaRecord(this, `Aaaa${suffix}`, {
        zone: hostedZone,
        recordName: siteFqdn,
        target: RecordTarget.fromAlias(new CloudFrontTarget(this.distribution)),
      });
    }

    this.createMonitoring(props, targets.targetGroupFullName);
    if (props.githubRepository) this.createDeployRole(props, taskDefinition);

    new CfnOutput(this, "DistributionDomain", { value: this.distribution.distributionDomainName });
    new CfnOutput(this, "ServiceName", { value: this.service.serviceName });
    new CfnOutput(this, "ClusterName", { value: cluster.clusterName });
    new CfnOutput(this, "TaskSecurityGroupId", { value: this.taskSecurityGroup.securityGroupId });
  }

  /** AWS managed protections plus rate limits; the sign-in paths get a much lower limit. */
  private createWebAcl(namePrefix: string): CfnWebACL {
    const visibility = (metricName: string) => ({ cloudWatchMetricsEnabled: true, sampledRequestsEnabled: true, metricName });
    const managed = (name: string, priority: number, excluded: string[] = []) => ({
      name,
      priority,
      overrideAction: { none: {} },
      statement: {
        managedRuleGroupStatement: {
          vendorName: "AWS",
          name,
          // Rules switched to COUNT so legitimate uploads and payloads are not blocked.
          ruleActionOverrides: excluded.map((rule) => ({ name: rule, actionToUse: { count: {} } })),
        },
      },
      visibilityConfig: visibility(name),
    });
    const rateLimit = (name: string, priority: number, limit: number, paths?: string[]) => ({
      name,
      priority,
      action: { block: {} },
      statement: {
        rateBasedStatement: {
          limit,
          evaluationWindowSec: 300,
          aggregateKeyType: "IP",
          ...(paths
            ? {
                scopeDownStatement: {
                  orStatement: {
                    statements: paths.map((path) => ({
                      byteMatchStatement: {
                        searchString: path,
                        fieldToMatch: { uriPath: {} },
                        positionalConstraint: "STARTS_WITH",
                        textTransformations: [{ priority: 0, type: "LOWERCASE" }],
                      },
                    })),
                  },
                },
              }
            : {}),
        },
      },
      visibilityConfig: visibility(name),
    });

    return new CfnWebACL(this, "WebAcl", {
      name: `${namePrefix}-web`,
      scope: "CLOUDFRONT",
      defaultAction: { allow: {} },
      visibilityConfig: visibility(`${namePrefix}-web`),
      rules: [
        managed("AWSManagedRulesAmazonIpReputationList", 0),
        managed("AWSManagedRulesCommonRuleSet", 1, ["SizeRestrictions_BODY"]),
        managed("AWSManagedRulesKnownBadInputsRuleSet", 2),
        rateLimit("SignInRateLimit", 3, 100, ["/api/mobile/auth", "/api/auth", "/login", "/signup"]),
        rateLimit("GlobalRateLimit", 4, 2000),
      ],
    });
  }

  private createMonitoring(props: AppRuntimeProdStackProps, targetGroupFullName: string): void {
    const topic = createAlertTopic(this, "Alerts", `${props.namePrefix}-alerts`, { cloudWatch: true, budgets: true });
    if (props.alertEmail) topic.addSubscription(new EmailSubscription(props.alertEmail));
    const action = new SnsAction(topic);
    const alarm = (id: string, description: string, metric: Metric | MathExpression, threshold: number, periods = 1,
      comparisonOperator = ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD) => {
      const created = new Alarm(this, id, {
        alarmName: `${props.namePrefix}-${id}`,
        alarmDescription: description,
        metric,
        threshold,
        evaluationPeriods: periods,
        comparisonOperator,
        treatMissingData: TreatMissingData.NOT_BREACHING,
      });
      created.addAlarmAction(action);
      created.addOkAction(action);
    };
    const albDimensions = { LoadBalancer: this.loadBalancer.loadBalancerFullName };
    const fiveMinutes = Duration.minutes(5);

    alarm("SiteDown", "No healthy web task behind the load balancer",
      new Metric({ namespace: "AWS/ApplicationELB", metricName: "HealthyHostCount", statistic: "Minimum", period: Duration.minutes(1),
        dimensionsMap: { ...albDimensions, TargetGroup: targetGroupFullName } }),
      1, 2, ComparisonOperator.LESS_THAN_THRESHOLD);
    alarm("ServerErrors", "The app returned 10 or more 5xx responses in 5 minutes",
      new Metric({ namespace: "AWS/ApplicationELB", metricName: "HTTPCode_Target_5XX_Count", statistic: "Sum", period: fiveMinutes, dimensionsMap: albDimensions }),
      10);
    alarm("SlowResponses", "p95 response time above 3 s for 15 minutes",
      new Metric({ namespace: "AWS/ApplicationELB", metricName: "TargetResponseTime", statistic: "p95", period: fiveMinutes, dimensionsMap: albDimensions }),
      3, 3);
    const ecsDimensions = { ClusterName: this.service.cluster.clusterName, ServiceName: this.service.serviceName };
    alarm("CpuHigh", "Web service CPU above 85% for 15 minutes",
      new Metric({ namespace: "AWS/ECS", metricName: "CPUUtilization", statistic: "Average", period: fiveMinutes, dimensionsMap: ecsDimensions }), 85, 3);
    alarm("MemoryHigh", "Web service memory above 85% for 15 minutes",
      new Metric({ namespace: "AWS/ECS", metricName: "MemoryUtilization", statistic: "Average", period: fiveMinutes, dimensionsMap: ecsDimensions }), 85, 3);
    alarm("WafBlocksSpike", "WAF blocked more than 500 requests in 5 minutes",
      new Metric({ namespace: "AWS/WAFV2", metricName: "BlockedRequests", statistic: "Sum", period: fiveMinutes,
        dimensionsMap: { WebACL: `${props.namePrefix}-web`, Rule: "ALL" } }), 500);

    if (props.databaseInstanceId) {
      const db = { DBInstanceIdentifier: props.databaseInstanceId };
      alarm("DatabaseCpuHigh", "Database CPU above 80% for 15 minutes",
        new Metric({ namespace: "AWS/RDS", metricName: "CPUUtilization", statistic: "Average", period: fiveMinutes, dimensionsMap: db }), 80, 3);
      alarm("DatabaseStorageLow", "Database free storage below 2 GB",
        new Metric({ namespace: "AWS/RDS", metricName: "FreeStorageSpace", statistic: "Minimum", period: fiveMinutes, dimensionsMap: db }),
        2 * 1024 ** 3, 1, ComparisonOperator.LESS_THAN_THRESHOLD);
      alarm("DatabaseMemoryLow", "Database freeable memory below 100 MB for 15 minutes",
        new Metric({ namespace: "AWS/RDS", metricName: "FreeableMemory", statistic: "Minimum", period: fiveMinutes, dimensionsMap: db }),
        100 * 1024 ** 2, 3, ComparisonOperator.LESS_THAN_THRESHOLD);
    }

    if (props.monthlyBudgetUsd) {
      new CfnBudget(this, "MonthlyBudget", {
        budget: {
          budgetName: `${props.namePrefix}-monthly`,
          budgetType: "COST",
          timeUnit: "MONTHLY",
          budgetLimit: { amount: props.monthlyBudgetUsd, unit: "USD" },
        },
        notificationsWithSubscribers: [
          { notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold: 80, thresholdType: "PERCENTAGE" },
            subscribers: [{ subscriptionType: "SNS", address: topic.topicArn }] },
          { notification: { notificationType: "FORECASTED", comparisonOperator: "GREATER_THAN", threshold: 100, thresholdType: "PERCENTAGE" },
            subscribers: [{ subscriptionType: "SNS", address: topic.topicArn }] },
        ],
      });
    }
  }

  /**
   * Lets GitHub Actions on the main branch push an image and roll the service,
   * with no long-lived keys. It can touch only this repository, cluster and
   * service, and pass only this task's roles.
   */
  private createDeployRole(props: AppRuntimeProdStackProps, taskDefinition: FargateTaskDefinition): void {
    const provider = props.githubOidcProviderArn
      ? OpenIdConnectProvider.fromOpenIdConnectProviderArn(this, "GithubOidc", props.githubOidcProviderArn)
      : new OidcProviderNative(this, "GithubOidc", { url: "https://token.actions.githubusercontent.com", clientIds: ["sts.amazonaws.com"] });
    const role = new Role(this, "GithubDeployRole", {
      roleName: `${props.namePrefix}-github-deploy`,
      description: "GitHub Actions (main branch) deploys the Aarvasa web image",
      maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": `repo:${props.githubRepository}:ref:refs/heads/main`,
        },
      }),
    });
    const repositoryArn = this.formatArn({ service: "ecr", resource: "repository", resourceName: props.imageRepositoryName });
    role.addToPolicy(new PolicyStatement({ effect: Effect.ALLOW, actions: ["ecr:GetAuthorizationToken"], resources: ["*"] }));
    role.addToPolicy(new PolicyStatement({
      effect: Effect.ALLOW,
      actions: ["ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload",
        "ecr:PutImage", "ecr:BatchGetImage", "ecr:DescribeImages", "ecr:DescribeImageScanFindings"],
      resources: [repositoryArn],
    }));
    // Task definitions cannot be scoped by ARN for Register/Describe.
    role.addToPolicy(new PolicyStatement({ effect: Effect.ALLOW, actions: ["ecs:RegisterTaskDefinition", "ecs:DescribeTaskDefinition"], resources: ["*"] }));
    role.addToPolicy(new PolicyStatement({ effect: Effect.ALLOW, actions: ["ecs:UpdateService", "ecs:DescribeServices"], resources: [this.service.serviceArn] }));
    role.addToPolicy(new PolicyStatement({
      effect: Effect.ALLOW,
      actions: ["iam:PassRole"],
      resources: [taskDefinition.taskRole.roleArn, taskDefinition.obtainExecutionRole().roleArn],
      conditions: { StringEquals: { "iam:PassedToService": "ecs-tasks.amazonaws.com" } },
    }));
    new CfnOutput(this, "GithubDeployRoleArn", { value: role.roleArn });
  }
}
