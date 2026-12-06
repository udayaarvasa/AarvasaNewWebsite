import { createPrivateKey } from "node:crypto";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { getSignedUrl } from "@aws-sdk/cloudfront-signer";
import { HOLM_CENTRAL_MODEL } from "../holm-central-model.ts";
import { REEF_RELEASE_MODELS } from "../reef-release-models.ts";

export const CLOUDFRONT_URL_TTL_SECONDS = 300;
export const REEF_RESIDENCE_ASSET_PREFIX = "m/reefresidence/75a70e8e5507018f";

const RELEASED_MODEL_KEYS = [
  ...Object.values(REEF_RELEASE_MODELS).map((model) => `${model.storageKey}/${model.entryFile}`),
  `${HOLM_CENTRAL_MODEL.storageKey}/${HOLM_CENTRAL_MODEL.entryFile}`,
];
const REEF_RESIDENCE_KEYS = [
  `${REEF_RESIDENCE_ASSET_PREFIX}/residence.json`,
  `${REEF_RESIDENCE_ASSET_PREFIX}/residence-full.glb`,
  `${REEF_RESIDENCE_ASSET_PREFIX}/residence-lite.glb`,
];
export const PROTECTED_MEDIA_KEYS: ReadonlySet<string> = new Set([...RELEASED_MODEL_KEYS, ...REEF_RESIDENCE_KEYS]);

type SignerSecret = { privateKeyPem: string };
type Signer = (input: { url: string; keyPairId: string; privateKey: string; dateLessThan: string }) => string;

let cachedPem: { value: string; expiresAt: number } | null = null;
let secretsClient: SecretsManagerClient | null = null;

function secretArn(env: NodeJS.ProcessEnv): string {
  const value = env.AARVASA_CLOUDFRONT_SIGNER_SECRET_ARN?.trim();
  if (!value || !/^arn:aws:secretsmanager:[a-z0-9-]+:\d{12}:secret:[A-Za-z0-9/_+=.@-]+$/.test(value)) {
    throw new Error("CloudFront signer secret is not configured");
  }
  return value;
}

function cloudfrontOrigin(env: NodeJS.ProcessEnv): URL {
  const raw = env.AARVASA_CLOUDFRONT_MEDIA_ORIGIN?.trim();
  if (!raw) throw new Error("CloudFront media origin is not configured");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("CloudFront media origin is invalid"); }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".cloudfront.net") || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("CloudFront media origin is invalid");
  }
  return url;
}

function verifyPrivateKey(pem: string): void {
  const key = createPrivateKey(pem);
  const details = key.asymmetricKeyDetails;
  const validRsa = key.asymmetricKeyType === "rsa" && (details?.modulusLength ?? 0) >= 2048;
  const validEc = key.asymmetricKeyType === "ec" && details?.namedCurve === "prime256v1";
  if (!validRsa && !validEc) throw new Error("CloudFront signing key type is unsupported");
}

async function loadPrivateKey(env: NodeJS.ProcessEnv, nowMs: number): Promise<string> {
  if (cachedPem && cachedPem.expiresAt > nowMs) return cachedPem.value;
  const region = env.AWS_REGION || env.AWS_DEFAULT_REGION;
  if (!region) throw new Error("AWS region is not configured for CloudFront signer");
  secretsClient ??= new SecretsManagerClient({ region });
  const secret = await secretsClient.send(new GetSecretValueCommand({ SecretId: secretArn(env) }));
  if (!secret.SecretString || secret.SecretString.length > 16_384) throw new Error("CloudFront signing secret is invalid");
  let parsed: SignerSecret;
  try { parsed = JSON.parse(secret.SecretString) as SignerSecret; } catch { throw new Error("CloudFront signing secret is invalid"); }
  if (typeof parsed.privateKeyPem !== "string" || parsed.privateKeyPem.length > 12_000) throw new Error("CloudFront signing secret is invalid");
  verifyPrivateKey(parsed.privateKeyPem);
  cachedPem = { value: parsed.privateKeyPem, expiresAt: nowMs + 5 * 60_000 };
  return parsed.privateKeyPem;
}

export function protectedMediaKey(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 256) return null;
  const key = input.startsWith("/") ? input.slice(1) : input;
  if (key.includes("\\") || key.includes("%") || key.includes("?") || key.includes("#") || key.split("/").some((part) => !part || part === "." || part === "..")) return null;
  return PROTECTED_MEDIA_KEYS.has(key) ? key : null;
}

export async function createProtectedMediaUrl(
  key: string,
  options: {
    env?: NodeJS.ProcessEnv;
    now?: () => Date;
    loadKey?: () => Promise<string>;
    sign?: Signer;
  } = {},
): Promise<{ url: string; expiresAt: string }> {
  const env = options.env ?? process.env;
  if (env.AARVASA_CLOUDFRONT_SIGNER_ENABLED !== "1") throw new Error("CloudFront signer is disabled");
  const normalized = protectedMediaKey(key);
  if (!normalized) throw new Error("Protected media key is not allow-listed");
  const keyPairId = env.AARVASA_CLOUDFRONT_PUBLIC_KEY_ID?.trim();
  if (!keyPairId || !/^[A-Za-z0-9_-]{8,128}$/.test(keyPairId)) throw new Error("CloudFront public key is not configured");
  const now = options.now?.() ?? new Date();
  const expiresAt = new Date(now.getTime() + CLOUDFRONT_URL_TTL_SECONDS * 1000);
  const url = new URL(normalized, cloudfrontOrigin(env));
  const privateKey = await (options.loadKey ? options.loadKey() : loadPrivateKey(env, now.getTime()));
  const sign = options.sign ?? getSignedUrl;
  return {
    url: sign({ url: url.toString(), keyPairId, privateKey, dateLessThan: expiresAt.toISOString() }),
    expiresAt: expiresAt.toISOString(),
  };
}
