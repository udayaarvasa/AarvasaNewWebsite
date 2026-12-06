# Security, onboarding and optimization closure

This branch is based on frozen REEF website `823d96d` and keeps the REEF
release assets unchanged. It is not deployed or merged.

## Completed locally

- AAR-061 server-side gates cover `/experience/reef`, `/advisor` and
  `/blockchain/demo`; the AI, chat, site-guide and blockchain evidence APIs
  reject unauthenticated requests. Login redirects preserve the requested
  internal destination.
- Project-page immersive models are withheld from anonymous server renders;
  mobile property models and the REEF route use the same authenticated gate.
- AAR-023 is included from `3c54da4`: anonymous developer/contact enquiries may
  persist without a `Property` row, catalogue slugs are validated, and hidden
  listings remain rejected.
- Mobile refresh tokens are now represented by an additive
  `MobileRefreshToken` migration and are hashed, one-time, atomically consumed
  records. This requires a coordinated migration and re-authentication policy
  before production deployment.
- SMS login and email verification have mock-provider-only endpoints. India
  (`+91`) and UAE (`+971`) numbers are normalized; codes expire after ten
  minutes and allow five attempts. No provider, paid delivery or production
  OTP activation is enabled.
- `viem` was pinned to `2.58.10`; the installed dependency tree carries
  `ws 8.23.1`. `npm audit` still reports the viem/ws advisory and must be
  rechecked with the upstream advisory database before calling it closed.

## Evidence

- Website tests: 441 passed, 1 existing database-dependent test skipped.
- Website TypeScript and production `next build`: passed.
- Mobile TypeScript: passed.
- Mobile tests: 36 passed, 4 PostgreSQL tests skipped without `TEST_PG_URL`.
- Isolated PostgreSQL rerun after clearing only QA tables: 5 passed, 0 skipped.
- Mobile production bundle: `dist` 4.1 MiB; largest chunks are the shared
  engine (1.27 MiB) and ProjectModel (1.08 MiB), both already lazy-loaded.
- Website `.next`: 236 MiB local build output; website `public`: 57 MiB.
- Cross-website/mobile catalogue duplicate assets measured: 1,033,926 bytes.
  They are intentional copies for separate deploy packages and were not
  deleted.

## Production blockers

- Apply and verify the two additive Prisma migrations in an isolated staging
  database first. Do not run them against production without approval.
- Decide how existing pre-rotation mobile refresh sessions are handled; the
  secure default is coordinated re-authentication rather than accepting
  untracked legacy refresh tokens.
- Approve an SMS provider and India DLT/UAE delivery compliance before
  enabling OTP. Approve email delivery configuration separately.
- Direct CDN downloads for REEF GLBs remain public if the existing CDN origin
  is public. Route authentication does not protect a copied URL. Signed URLs
  or signed cookies require a separate CDN/key design and approval.
- Physical AR remains disabled; REEF remains illustrative.
