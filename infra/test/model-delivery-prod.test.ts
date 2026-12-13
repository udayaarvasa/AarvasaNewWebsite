import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { ModelDeliveryProdStack, PROD_MODEL_READ_ORIGINS, PROTECTED_MODEL_PATH_PATTERNS, validateReviewOrigins } from "../src/stacks/model-delivery-prod-stack";

const app = new App();
const stack = new ModelDeliveryProdStack(app, "ModelsProdTest", {
  env: { account: "123456789012", region: "ap-south-1" },
  namePrefix: "aarvasa-models-prod",
});
const t = Template.fromStack(stack).toJSON() as { Resources: Record<string, { Type: string; Properties: Record<string, unknown> }> };
const ofType = (type: string) => Object.values(t.Resources).filter((r) => r.Type === type).map((r) => r.Properties);

describe("production model delivery", () => {
  it("creates only delivery resources: no Lambda, no custom resource, no IAM principal for the app", () => {
    const types = new Set(Object.values(t.Resources).map((r) => r.Type));
    assert.deepEqual([...types].sort(), [
      "AWS::CloudFront::CachePolicy",
      "AWS::CloudFront::Distribution",
      "AWS::CloudFront::Function",
      "AWS::CloudFront::OriginAccessControl",
      "AWS::CloudFront::ResponseHeadersPolicy",
      "AWS::S3::Bucket",
      "AWS::S3::BucketPolicy",
    ]);
  });

  it("keeps the bucket private, encrypted and versioned", () => {
    const [bucket] = ofType("AWS::S3::Bucket");
    assert.deepEqual(bucket.PublicAccessBlockConfiguration, {
      BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
    });
    assert.deepEqual(bucket.VersioningConfiguration, { Status: "Enabled" });
  });

  it("lets only this distribution read, and only under m/", () => {
    const [policy] = ofType("AWS::S3::BucketPolicy");
    const statements = (policy.PolicyDocument as { Statement: Array<Record<string, unknown>> }).Statement;
    const allows = statements.filter((s) => s.Effect === "Allow");
    assert.equal(allows.length, 1);
    assert.deepEqual(allows[0].Principal, { Service: "cloudfront.amazonaws.com" });
    assert.equal(allows[0].Action, "s3:GetObject");
    assert.match(JSON.stringify(allows[0].Resource), /\/m\/\*"/);
    assert.ok((allows[0].Condition as Record<string, unknown>).StringEquals, "scoped to the distribution ARN");
  });

  it("allows exactly the production site origins, credentialed, never a wildcard or localhost", () => {
    const [headers] = ofType("AWS::CloudFront::ResponseHeadersPolicy");
    const cors = (headers.ResponseHeadersPolicyConfig as { CorsConfig: Record<string, { Items: string[] } | boolean> }).CorsConfig;
    assert.deepEqual((cors.AccessControlAllowOrigins as { Items: string[] }).Items, [...PROD_MODEL_READ_ORIGINS]);
    assert.equal(cors.AccessControlAllowCredentials, true);
    assert.deepEqual((cors.AccessControlAllowHeaders as { Items: string[] }).Items, ["Range", "Accept"]);
    const [fn] = ofType("AWS::CloudFront::Function");
    assert.ok(!/localhost|127\.0\.0\.1|\*/.test(JSON.stringify(PROD_MODEL_READ_ORIGINS)));
    assert.ok(String(fn.FunctionCode).includes("https://www.aarvasa.com"));
    assert.ok(!String(fn.FunctionCode).includes("localhost"));
  });

  it("reads S3 through origin access control, not a legacy identity", () => {
    const [dist] = ofType("AWS::CloudFront::Distribution");
    const origin = (dist.DistributionConfig as { Origins: Array<Record<string, unknown>> }).Origins[0];
    assert.ok(origin.OriginAccessControlId);
    assert.ok(!(origin.S3OriginConfig as { OriginAccessIdentity?: string } | undefined)?.OriginAccessIdentity);
  });

  it("keeps the distribution public until a trusted key group is explicitly supplied", () => {
    const [distribution] = ofType("AWS::CloudFront::Distribution");
    const config = distribution.DistributionConfig as { DefaultCacheBehavior: Record<string, unknown>; CacheBehaviors?: { Items?: unknown[] } };
    assert.equal(config.DefaultCacheBehavior.TrustedKeyGroups, undefined);
    assert.equal(config.CacheBehaviors?.Items?.length ?? 0, 0);
  });
});

describe("staging review origins on production model delivery", () => {
  const REVIEW = "https://review-branch.example0app.amplifyapp.com";
  const synth = (reviewReadOrigins?: string[]) => {
    const a = new App();
    const s = new ModelDeliveryProdStack(a, "ModelsProdReview", { env: { account: "123456789012", region: "ap-south-1" }, namePrefix: "aarvasa-models-prod", reviewReadOrigins });
    return Template.fromStack(s).toJSON() as { Resources: Record<string, { Type: string; Properties: Record<string, unknown> }> };
  };
  const props = (tpl: ReturnType<typeof synth>, type: string) => Object.values(tpl.Resources).filter((r) => r.Type === type).map((r) => r.Properties);

  it("requires signatures only on REEF residence paths during the legacy-client transition", () => {
    const a = new App();
    const s = new ModelDeliveryProdStack(a, "ModelsProdProtected", {
      env: { account: "123456789012", region: "ap-south-1" },
      namePrefix: "aarvasa-models-prod",
      protectedModelTrustedKeyGroupId: "K1234567890123",
    });
    const tpl = Template.fromStack(s).toJSON() as { Resources: Record<string, { Type: string; Properties: Record<string, unknown> }> };
    const [distribution] = props(tpl, "AWS::CloudFront::Distribution");
    const config = distribution.DistributionConfig as { CacheBehaviors: Array<Record<string, unknown>> };
    assert.equal(config.CacheBehaviors.length, PROTECTED_MODEL_PATH_PATTERNS.length);
    assert.deepEqual(config.CacheBehaviors.map((item) => item.PathPattern), [...PROTECTED_MODEL_PATH_PATTERNS]);
    assert.deepEqual([...PROTECTED_MODEL_PATH_PATTERNS], ["m/reefresidence/*"]);
    for (const behavior of config.CacheBehaviors) {
      assert.deepEqual(behavior.TrustedKeyGroups, ["K1234567890123"]);
    }
    const [fn] = props(tpl, "AWS::CloudFront::Function");
    assert.ok(String(fn.FunctionCode).includes("SIGNED_QUERY_PATH_PREFIXES"));
    assert.equal(props(tpl, "AWS::CloudFront::KeyGroup").length, 0, "key material is managed outside this CDK stack");
  });

  it("changes nothing unless a review origin is named", () => {
    // Identical to the template the existing tests check, which matches what is deployed.
    assert.deepEqual(synth(), t);
    assert.deepEqual(synth([]), t);
  });

  it("adds a named review origin to both the CORS policy and the preflight function, after production's", () => {
    const tpl = synth([REVIEW]);
    const [headers] = props(tpl, "AWS::CloudFront::ResponseHeadersPolicy");
    const cors = (headers.ResponseHeadersPolicyConfig as { CorsConfig: Record<string, { Items: string[] }> }).CorsConfig;
    assert.deepEqual(cors.AccessControlAllowOrigins.Items, [...PROD_MODEL_READ_ORIGINS, REVIEW]);
    const [fn] = props(tpl, "AWS::CloudFront::Function");
    assert.ok(String(fn.FunctionCode).includes(REVIEW));
    assert.ok(String(fn.FunctionCode).includes("https://www.aarvasa.com"));
  });

  it("refuses wildcards, http, localhost, ports, paths, duplicates of production and long lists", () => {
    for (const bad of ["https://*.amplifyapp.com", "http://staging.aarvasa.com", "http://localhost:3000", "https://staging.aarvasa.com:8443", "https://staging.aarvasa.com/", "https://Staging.aarvasa.com", "https://aarvasa.com"]) {
      assert.throws(() => validateReviewOrigins([bad]), /Invalid review origin|already a production origin/, bad);
    }
    assert.throws(() => validateReviewOrigins([REVIEW, "https://a.example.com", "https://b.example.com"]));
    assert.deepEqual(validateReviewOrigins([REVIEW]), [REVIEW]);
  });
});
