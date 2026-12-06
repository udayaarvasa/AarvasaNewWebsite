/**
 * CSRF guard for cookie-authenticated POSTs: true only when the browser's
 * Origin names the host the request was sent to.
 *
 * `new URL(req.url)` is not enough behind the production chain (CloudFront ->
 * ALB -> standalone Next): the server builds req.url as http://localhost:PORT,
 * so it never equals https://www.aarvasa.com. CloudFront forwards the viewer's
 * Host (Managed-AllViewer), so the Host / X-Forwarded-Host header carries the
 * site the browser addressed. A cross-site page cannot set either header on
 * the victim's request, and its Origin stays its own.
 *
 * Production origins must be https, except loopback hosts for local checks.
 */
export function isSameOriginRequest(req: Request, production = process.env.NODE_ENV === "production"): boolean {
  const raw = req.headers.get("origin");
  if (!raw || raw === "null") return false;
  let origin: URL;
  try { origin = new URL(raw); } catch { return false; }
  if (origin.protocol !== "https:" && origin.protocol !== "http:") return false;

  const hosts = new Set<string>();
  try { hosts.add(new URL(req.url).host.toLowerCase()); } catch { /* invalid request URL */ }
  const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded) hosts.add(forwarded);
  const host = req.headers.get("host")?.trim().toLowerCase();
  if (host) hosts.add(host);
  if (!hosts.has(origin.host.toLowerCase())) return false;

  if (origin.protocol === "https:") return true;
  const loopback = origin.hostname === "localhost" || origin.hostname === "127.0.0.1" || origin.hostname === "[::1]";
  return !production || loopback;
}
