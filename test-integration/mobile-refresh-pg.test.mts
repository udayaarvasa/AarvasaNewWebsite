/**
 * Refresh-token rotation, replay and logout against a real, isolated PostgreSQL.
 *
 *   TEST_DATABASE_URL=postgresql://127.0.0.1:5432/<throwaway db> npm run test:refresh-pg   (local QA database only)
 *
 * The database must be local and named for QA (all migrations applied). It is
 * never production: the URL guard below refuses anything else.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^postgres(ql)?:\/\/[^/]*(127\.0\.0\.1|localhost)(:\d+)?\/[a-z0-9_]*qa[a-z0-9_]*$/i.test(url);
if (!local) {
  test("refresh-token PostgreSQL suite", { skip: "set TEST_DATABASE_URL to a local *qa* database" }, () => {});
} else {
  process.env.DATABASE_URL = url;
  process.env.AUTH_SECRET ??= "refresh-pg-test-secret-000000000000000000";
  const { POST: refresh } = await import("@/app/api/mobile/auth/refresh/route");
  const { POST: logout } = await import("@/app/api/mobile/auth/logout/route");
  const { issueTokens } = await import("@/lib/mobile-auth");
  const { prisma } = await import("@/lib/prisma");
  const { CONCURRENT_REFRESH_LEEWAY_MS } = await import("@/lib/mobile-refresh");

  const sha = (t: string) => createHash("sha256").update(t).digest("hex");
  let ip = 0;
  const post = async (handler: (r: Request) => Promise<Response>, path: string, body: unknown, bearer?: string) => {
    ip += 1;
    const res = await handler(new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": `10.77.${ip >> 8}.${ip & 255}`, ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
    }));
    return { status: res.status, body: await res.json() as { refreshToken?: string; accessToken?: string; code?: string; revoked?: number; rotation?: string } };
  };
  const doRefresh = (t: string) => post(refresh, "/api/mobile/auth/refresh", { refreshToken: t });
  const doLogout = (access: string, t: string, allDevices?: boolean) => post(logout, "/api/mobile/auth/logout", { refreshToken: t, allDevices }, access);
  const user = { id: "qa-refresh-user", email: "qa-refresh@example.test", name: "QA", role: "USER" as const };
  const other = { id: "qa-refresh-other", email: "qa-refresh-other@example.test", name: "QA2", role: "USER" as const };
  const enable = (on: boolean) => {
    process.env.AARVASA_MOBILE_REFRESH_ROTATION_ENABLED = on ? "1" : "";
    delete process.env.AARVASA_MOBILE_REFRESH_LEGACY_IAT_BEFORE;
    delete process.env.AARVASA_MOBILE_REFRESH_LEGACY_ACCEPT_UNTIL;
  };
  /** A sign-in as the login route performs it: a new family in the ledger. */
  const signIn = async (u = user) => {
    const { rememberRefreshToken } = await import("@/lib/mobile-refresh");
    const t = await issueTokens(u);
    await rememberRefreshToken(u.id, t.refreshToken);
    return t;
  };
  const row = (t: string) => prisma.mobileRefreshToken.findUnique({ where: { tokenHash: sha(t) } });
  /** Pretend a token was spent long enough ago that reuse is a replay, not a retry. */
  const age = (t: string) => prisma.mobileRefreshToken.update({ where: { tokenHash: sha(t) }, data: { consumedAt: new Date(Date.now() - CONCURRENT_REFRESH_LEEWAY_MS - 1000) } });

  test.before(async () => {
    for (const u of [user, other]) {
      await prisma.mobileRefreshToken.deleteMany({ where: { userId: u.id } });
      await prisma.user.upsert({ where: { id: u.id }, create: { id: u.id, email: u.email, name: u.name }, update: {} });
    }
  });
  test.after(async () => { await prisma.$disconnect(); });

  test("rotation off (production today): refresh and logout work without touching the ledger", async () => {
    enable(false);
    const t = await issueTokens(user);
    assert.equal((await doRefresh(t.refreshToken)).status, 200);
    const out = await doLogout(t.accessToken, t.refreshToken);
    assert.equal(out.status, 200);
    assert.equal(out.body.rotation, "disabled");
    assert.equal(await prisma.mobileRefreshToken.count({ where: { userId: user.id } }), 0);
  });

  test("rotation: a refresh spends the token and continues its family; the raw token is never stored", async () => {
    enable(true);
    const t = await signIn();
    const r = await doRefresh(t.refreshToken);
    assert.equal(r.status, 200);
    const [parent, child] = await Promise.all([row(t.refreshToken), row(r.body.refreshToken!)]);
    assert.ok(parent?.consumedAt && !parent.revokedAt);
    assert.ok(child && !child.consumedAt && child.familyId === parent.familyId, "replacement joins the same family");
    assert.equal(parent.replacedByHash, sha(r.body.refreshToken!));
    assert.equal(await prisma.mobileRefreshToken.count({ where: { tokenHash: r.body.refreshToken! } }), 0);
  });

  test("concurrency: of 8 simultaneous refreshes exactly one wins; the rest get 409 and the session survives", async () => {
    enable(true);
    const t = await signIn();
    const racers = await Promise.all(Array.from({ length: 8 }, () => doRefresh(t.refreshToken)));
    const winners = racers.filter((r) => r.status === 200);
    assert.equal(winners.length, 1, racers.map((r) => r.status).join(","));
    assert.ok(racers.filter((r) => r.status !== 200).every((r) => r.status === 409 && r.body.code === "refresh_in_progress"));
    const fam = (await row(t.refreshToken))!.familyId;
    assert.equal(await prisma.mobileRefreshToken.count({ where: { familyId: fam, revokedAt: { not: null } } }), 0, "a retry is not treated as theft");
    assert.equal((await doRefresh(winners[0].body.refreshToken!)).status, 200, "the winner's token keeps working");
  });

  test("replay: reuse of a spent token after the leeway revokes the whole family atomically", async () => {
    enable(true);
    const t = await signIn();
    const r1 = await doRefresh(t.refreshToken);
    const r2 = await doRefresh(r1.body.refreshToken!);
    assert.equal(r2.status, 200);
    await age(t.refreshToken);
    const stolen = await doRefresh(t.refreshToken);
    assert.equal(stolen.status, 401);
    assert.equal(stolen.body.code, "refresh_reuse_detected");
    const fam = (await row(t.refreshToken))!.familyId;
    assert.equal(await prisma.mobileRefreshToken.count({ where: { familyId: fam, revokedAt: null } }), 0, "every token of the sign-in is revoked");
    assert.equal((await doRefresh(r2.body.refreshToken!)).status, 401, "the legitimate client must sign in again");
    // Concurrent replays revoke once and all fail.
    const u = await signIn();
    const u1 = await doRefresh(u.refreshToken);
    await age(u.refreshToken);
    const replays = await Promise.all(Array.from({ length: 6 }, () => doRefresh(u.refreshToken)));
    assert.ok(replays.every((x) => x.status === 401));
    assert.equal((await doRefresh(u1.body.refreshToken!)).status, 401);
  });

  test("replay detection is scoped to one sign-in: another device keeps its session", async () => {
    enable(true);
    const phone = await signIn();
    const tablet = await signIn();
    await doRefresh(phone.refreshToken);
    await age(phone.refreshToken);
    assert.equal((await doRefresh(phone.refreshToken)).status, 401);
    assert.equal((await doRefresh(tablet.refreshToken)).status, 200, "a different family is untouched");
  });

  test("logout: requires the account's access token and revokes that sign-in's family", async () => {
    enable(true);
    const t = await signIn();
    const r = await doRefresh(t.refreshToken);
    const latest = r.body.refreshToken!;
    assert.equal((await post(logout, "/api/mobile/auth/logout", { refreshToken: latest })).status, 401, "no bearer");
    assert.equal((await doLogout(t.refreshToken, latest)).status, 401, "a refresh token is not an access token");
    const intruder = await signIn(other);
    assert.equal((await doLogout(intruder.accessToken, latest)).status, 400, "another account's session cannot be ended");
    assert.equal((await doRefresh(latest)).status, 200, "the rejected logouts revoked nothing");
    const fresh = await signIn();
    const out = await doLogout(fresh.accessToken, fresh.refreshToken);
    assert.equal(out.status, 200);
    assert.ok((out.body.revoked ?? 0) >= 1);
    assert.equal((await doRefresh(fresh.refreshToken)).status, 401, "revoked on logout");
    const again = await doLogout(fresh.accessToken, fresh.refreshToken);
    assert.equal(again.status, 200, "logout is idempotent");
  });

  test("logout of a rotated session revokes the descendants too", async () => {
    enable(true);
    const t = await signIn();
    const r = await doRefresh(t.refreshToken);
    const out = await doLogout(r.body.accessToken!, t.refreshToken);
    assert.equal(out.status, 200);
    assert.equal((await doRefresh(r.body.refreshToken!)).status, 401, "the current token of the family is revoked");
  });

  test("logout racing a refresh of the same token leaves no live token", async () => {
    enable(true);
    for (let i = 0; i < 5; i++) {
      const t = await signIn();
      const [r] = await Promise.all([doRefresh(t.refreshToken), doLogout(t.accessToken, t.refreshToken)]);
      const fam = (await row(t.refreshToken))!.familyId;
      assert.equal(await prisma.mobileRefreshToken.count({ where: { familyId: fam, revokedAt: null } }), 0, `round ${i}`);
      if (r.status === 200) assert.equal((await doRefresh(r.body.refreshToken!)).status, 401, `round ${i}: replacement does not survive`);
    }
  });

  test("logout of an untracked pre-rotation token blocks its legacy claim", async () => {
    enable(true);
    const t = await issueTokens(user);
    const now = Math.floor(Date.now() / 1000);
    process.env.AARVASA_MOBILE_REFRESH_LEGACY_IAT_BEFORE = String(now + 5);
    process.env.AARVASA_MOBILE_REFRESH_LEGACY_ACCEPT_UNTIL = String(now + 3600);
    const out = await doLogout(t.accessToken, t.refreshToken);
    assert.equal(out.status, 200);
    assert.equal((await doRefresh(t.refreshToken)).status, 401, "cannot be claimed after logout");
    const live = await issueTokens(user);
    assert.equal((await doRefresh(live.refreshToken)).status, 200, "an untouched legacy token still transitions once");
    assert.equal((await doRefresh(live.refreshToken)).status, 409, "and its immediate reuse is a retry");
  });

  test("logout on all devices ends every sign-in of the account only", async () => {
    enable(true);
    const a = await signIn();
    const b = await signIn();
    const o = await signIn(other);
    const out = await doLogout(a.accessToken, a.refreshToken, true);
    assert.equal(out.status, 200);
    assert.equal((await doRefresh(b.refreshToken)).status, 401);
    assert.equal((await doRefresh(o.refreshToken)).status, 200, "other accounts are untouched");
  });

  test("expired and revoked rows are refused without revoking anything else", async () => {
    enable(true);
    const a = await issueTokens(user);
    await prisma.mobileRefreshToken.create({ data: { tokenHash: sha(a.refreshToken), userId: user.id, familyId: "qa-expired", expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await doRefresh(a.refreshToken)).status, 401);
    const b = await issueTokens(user);
    await prisma.mobileRefreshToken.create({ data: { tokenHash: sha(b.refreshToken), userId: user.id, familyId: "qa-revoked", expiresAt: new Date(Date.now() + 3600e3), revokedAt: new Date() } });
    assert.equal((await doRefresh(b.refreshToken)).status, 401);
  });
}
