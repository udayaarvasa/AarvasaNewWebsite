import type { NextConfig } from "next";

/**
 * Security response headers.
 *
 * The application previously returned none of these — no HSTS, no nosniff, no
 * framing policy — and advertised its framework through X-Powered-By.
 *
 * A note on Strict-Transport-Security and `includeSubDomains`: this directive
 * forces HTTPS on *every* subdomain of the serving domain, and browsers cache
 * it for the full max-age, so a subdomain still served over plain HTTP becomes
 * unreachable and cannot be quickly undone. That is a production DNS fact which
 * cannot be verified from a development checkout — confirm every subdomain
 * terminates TLS before this reaches production. Drop `; includeSubDomains`
 * from the value below if any does not. The header is emitted only in
 * production; browsers ignore it over plain HTTP in any case.
 *
 * No full Content-Security-Policy is set here. Next.js injects inline bootstrap
 * scripts, and the app loads Google Fonts and remote images, so a policy strict
 * enough to be worth having needs to be built against a report-only rollout
 * with real traffic. Shipping a guessed CSP would risk breaking the application,
 * which the brief explicitly rules out. Framing is covered by X-Frame-Options
 * below; `frame-ancestors` should be added when that CSP work happens.
 */
const securityHeaders = [
  // Block MIME-type sniffing, so a user-uploaded file cannot be re-interpreted
  // as script by a browser guessing at its type.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Clickjacking protection. SAMEORIGIN rather than DENY so the app can still
  // embed its own pages (the media preview surfaces rely on that).
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  // Do not leak full URLs (which carry ids and query filters) to third parties.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The app requests none of these; deny by default.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(process.env.NODE_ENV === "production"
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

/**
 * The staging-only four-mode review route (src/app/review/four-modes/page.review.tsx).
 *
 * On only when the build is given AARVASA_REVIEW_DEMO=staging and an exact
 * AARVASA_REVIEW_HOST: a lowercase hostname, no port, scheme or path, and never
 * an aarvasa.com name. Then, and only then, "review.tsx" and "review.ts" join
 * the page extensions, so the route exists in that build and in no other; the
 * flag and host are inlined for the page's own host check. Production builds
 * set neither, and test/review-route.test.ts checks a real build has no route.
 */
const REVIEW_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
export function reviewDemoConfig(env: Record<string, string | undefined>): { enabled: boolean; host: string | null } {
  const host = env.AARVASA_REVIEW_HOST ?? "";
  const production = host === "aarvasa.com" || host.endsWith(".aarvasa.com");
  const enabled = env.AARVASA_REVIEW_DEMO === "staging" && REVIEW_HOST.test(host) && !production;
  return { enabled, host: enabled ? host : null };
}
const reviewDemo = reviewDemoConfig(process.env);

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  ...(reviewDemo.enabled
    ? {
        pageExtensions: ["tsx", "ts", "jsx", "js", "review.tsx", "review.ts"],
        env: { AARVASA_REVIEW_DEMO: "staging", AARVASA_REVIEW_HOST: reviewDemo.host ?? "" },
      }
    : {}),
  // Framework and version disclosure serves no one but an attacker fingerprinting
  // the stack for known advisories.
  poweredByHeader: false,
  /* A self-contained server bundle for the container runtime that will reach the
     database privately (Dockerfile, docs/private-database-runbook.md). Off unless
     asked for, so the Amplify build is unchanged. */
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // Lab files are read from disk only in development. A production server
  // trace must never package a developer's local renders or staging outputs.
  outputFileTracingExcludes: {
    "/labs/**": ["./media-pilot/.staging/**/*", "./public/**/*", "./.env*"],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "ui-avatars.com",
      },
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },
  /* /projects and /property have only child routes, so the bare paths fell
     through to the prerendered 404 shell. That shell is rendered for no path,
     while the navbar on the client sees /projects, marks Properties active and
     adds its pill — a hydration mismatch (React #418) on every visit. Both now
     go where the navbar already files them. Temporary (307), so a future index
     page can replace them without cached permanent redirects in the way. */
  async redirects() {
    return [
      { source: "/projects", destination: "/listings", permanent: false },
      { source: "/property", destination: "/listings", permanent: false },
    ];
  },
  async headers() {
    // Applies to pages and API routes alike: an API response can be framed or
    // sniffed just as a document can.
    const review = { key: "X-Robots-Tag", value: "noindex, nofollow" };
    return [
      { source: "/:path*", headers: securityHeaders },
      ...(reviewDemo.enabled
        ? [
            { source: "/review/:path*", headers: [review, { key: "Cache-Control", value: "private, no-store" }] },
            { source: "/review-assets/:path*", headers: [review, { key: "Cache-Control", value: "private, max-age=3600" }] },
          ]
        : []),
    ];
  },
};

export default nextConfig;
