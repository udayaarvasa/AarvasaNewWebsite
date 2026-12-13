/**
 * Key prefixes the models CDN serves only with a CloudFront signature (the
 * distribution's trusted-key-group behaviours). Everything else on that CDN,
 * including every legacy `m/<id>/<hash>/scene.glb`, stays unsigned so installed
 * mobile clients keep working; signing those would add a login requirement and
 * a database lookup to every public model view for no protection.
 */
export const SIGNED_MEDIA_PREFIXES: readonly string[] = ["m/reefresidence/"];

/** Resolve a protected published-media key through the authenticated signer. */
export async function resolveProtectedMediaUrl(
  rawUrl: string,
  options: { production?: boolean; fetcher?: typeof fetch; signal?: AbortSignal } = {},
): Promise<string> {
  const production = options.production ?? process.env.NODE_ENV === "production";
  if (!production) return rawUrl;
  let asset: URL;
  try { asset = new URL(rawUrl, "https://aarvasa.invalid"); } catch { return rawUrl; }
  const path = asset.pathname.replace(/^\/+/, "");
  if (!SIGNED_MEDIA_PREFIXES.some((prefix) => path.startsWith(prefix))) return rawUrl;
  const response = await (options.fetcher ?? fetch)("/api/media/signed-url", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
    signal: options.signal,
  });
  // During staged rollout the signer is intentionally disabled until every
  // viewer is ready. Only its explicit disabled response can use the still
  // public model URL; auth, expiry, and service failures fail closed.
  if (response.status === 404) return rawUrl;
  if (!response.ok) throw new Error(`Protected model authorization failed (${response.status})`);
  const body = await response.json() as { url?: unknown };
  if (typeof body.url !== "string") throw new Error("Protected model authorization response is invalid");
  const signed = new URL(body.url);
  if (signed.protocol !== "https:" || !signed.hostname.endsWith(".cloudfront.net") || !signed.searchParams.has("Expires") || !signed.searchParams.has("Signature") || !signed.searchParams.has("Key-Pair-Id")) {
    throw new Error("Protected model authorization response is invalid");
  }
  return signed.toString();
}
