/**
 * AAR-035 / AAR-036 against a real, isolated PostgreSQL: events posted to the
 * ingest route are persisted with allow-listed fields only; the traction KPIs
 * separate production from test accounts, count unique signed-in users,
 * honour date ranges, survive an application restart (in-memory buffer
 * cleared) and are admin-only.
 *
 *   TEST_DATABASE_URL=postgresql://localhost:5432/<local *qa* db> npm run test:analytics-pg
 *
 * Never production: the URL guard refuses anything but a local *qa* database.
 */
import assert from "node:assert/strict";
import test from "node:test";

const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^postgres(ql)?:\/\/[^/]*(127\.0\.0\.1|localhost)(:\d+)?\/[a-z0-9_]*qa[a-z0-9_]*$/i.test(url);
if (!local) {
  test("analytics KPI PostgreSQL suite", { skip: "set TEST_DATABASE_URL to a local *qa* database" }, () => {});
} else {
  process.env.DATABASE_URL = url;
  process.env.AUTH_SECRET ??= "analytics-pg-test-secret-0000000000000000";
  const { POST: ingest } = await import("@/app/api/analytics/events/route");
  const { GET: traction } = await import("@/app/api/analytics/traction/route");
  const { issueTokens } = await import("@/lib/mobile-auth");
  const { prisma } = await import("@/lib/prisma");
  const { clearFunnelBufferForTest } = await import("@/lib/analytics/store");
  const { computeTractionDbMetrics } = await import("@/lib/analytics/traction-db");

  const run = `k${Date.now().toString(36)}`;
  const people = {
    realA: { id: `${run}-a`, email: `${run}-a@kpi-buyers.org`, name: "Real A", role: "USER" },
    realB: { id: `${run}-b`, email: `${run}-b@kpi-buyers.org`, name: "Real B", role: "USER" },
    qa: { id: `${run}-qa`, email: `${run}-qa@qa.aarvasa.test`, name: "QA", role: "USER" },
    admin: { id: `${run}-admin`, email: `${run}-admin@admin.aarvasa.test`, name: "Admin", role: "ADMIN" },
  } as const;
  let ip = 0;
  const post = async (name: string, props: Record<string, unknown>, bearer?: string) => {
    ip += 1;
    return ingest(new Request("http://localhost/api/analytics/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": `10.88.${ip >> 8}.${ip & 255}`, ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify({ name, props }),
    }));
  };
  const get = async (query: string, bearer?: string) =>
    traction(new Request(`http://localhost/api/analytics/traction${query}`, { headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} }));

  test("KPI pipeline: persistence, test separation, unique users, ranges, restart and access", async () => {
    const tokens: Record<string, string> = {};
    for (const [key, u] of Object.entries(people)) {
      await prisma.user.upsert({ where: { id: u.id }, create: { id: u.id, email: u.email, name: u.name, role: u.role }, update: {} });
      tokens[key] = (await issueTokens(u)).accessToken;
    }
    const startedAt = new Date(Date.now() - 1000).toISOString();
    try {
      const view = { surface: "project", project: "reef-996-dubai-production-city" };
      // Production activity: 2 anonymous views, A views + enquires, B views.
      for (const r of [await post("property_detail_view", view), await post("property_detail_view", view)]) assert.equal(r.status, 202);
      assert.equal((await post("property_detail_view", view, tokens.realA)).status, 202);
      assert.equal((await post("enquiry_submitted", { surface: "services", via: "cta" }, tokens.realA)).status, 202);
      assert.equal((await post("property_detail_view", view, tokens.realB)).status, 202);
      // Test activity: QA account, 3 views and an enquiry.
      for (let i = 0; i < 3; i++) await post("property_detail_view", view, tokens.qa);
      await post("enquiry_submitted", { surface: "services", via: "cta" }, tokens.qa);
      // Not allow-listed: refused, and personal fields never stored.
      assert.equal((await post("raw_search", { q: "flat near 9999999999" })).status, 400);
      await post("compare_action", { surface: "compare", count: 2, email: "x@kpi-buyers.org", query: "9999999999" }, tokens.realB);

      const stored = await prisma.analyticsEvent.findMany({ where: { createdAt: { gte: new Date(startedAt) } } });
      assert.equal(stored.length, 10, "every accepted event is persisted: 6 production + 4 QA");
      assert.ok(!JSON.stringify(stored).includes("9999999999"), "no free text reaches the table");
      assert.ok(!JSON.stringify(stored).includes("x@kpi-buyers.org"));
      assert.equal(stored.filter((e) => e.userId === null).length, 2, "anonymous events carry no identity");

      // Access control.
      assert.equal((await get("")).status, 401);
      assert.equal((await get("", tokens.realA)).status, 403);
      assert.equal((await get("?days=0", tokens.admin)).status, 400);
      assert.equal((await get("?from=2026-12-14&to=2026-12-01", tokens.admin)).status, 400);
      assert.equal((await get("?from=not-a-date", tokens.admin)).status, 400);

      const res = await get(`?from=${encodeURIComponent(startedAt)}`, tokens.admin);
      assert.equal(res.status, 200);
      const body = await res.json();
      const m = body.dbMetrics;
      assert.equal(m.persistedEvents, 6, "production events: 2 anon + 2 A + 2 B");
      assert.equal(m.testAccountEvents, 4, "QA events counted apart");
      assert.equal(m.anonymousEvents, 2);
      assert.equal(m.uniqueSignedInUsers, 2, "A and B; the QA account is excluded");
      assert.deepEqual(m.productionEventsByName, { property_detail_view: 4, enquiry_submitted: 1, compare_action: 1 });
      assert.equal(m.leadConversionRate, 0.25);

      // Registered users and enquiries exclude reserved test domains.
      const allUsers = await prisma.user.count();
      const testUsers = await prisma.user.count({ where: { OR: [".test", ".example", ".invalid", ".localhost", "@example.com", "@example.net", "@example.org"].map((s) => ({ email: { endsWith: s, mode: "insensitive" as const } })) } });
      assert.equal(m.registeredUsers, allUsers - testUsers);
      assert.equal(m.testAccounts, testUsers);

      // A restart empties the in-memory buffer; the database figures do not change.
      clearFunnelBufferForTest();
      const after = await (await get(`?from=${encodeURIComponent(startedAt)}`, tokens.admin)).json();
      assert.equal(after.summary.totalEvents, 0);
      assert.deepEqual(after.dbMetrics, m);

      // A range that ends before the run holds none of it.
      const before = await computeTractionDbMetrics(prisma, { toMs: Date.parse(startedAt) - 60_000, fromMs: Date.parse(startedAt) - 120_000 });
      assert.equal(before.persistedEvents, 0);
      assert.equal(before.uniqueSignedInUsers, 0);
    } finally {
      await prisma.analyticsEvent.deleteMany({ where: { createdAt: { gte: new Date(startedAt) } } });
      await prisma.user.deleteMany({ where: { id: { in: Object.values(people).map((u) => u.id) } } });
      await prisma.$disconnect();
    }
  });
}
