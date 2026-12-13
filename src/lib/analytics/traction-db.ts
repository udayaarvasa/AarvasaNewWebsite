/**
 * Authoritative traction figures from PostgreSQL (AAR-035).
 *
 * Every count separates production activity from test activity: accounts
 * (and their events and enquiries) on reserved test domains are reported in
 * their own fields, never added to the production figures. Anonymous events
 * carry no identity at all, so unique users are counted for signed-in
 * visitors only; anonymous activity is reported as an event count.
 */
import type { PrismaClient } from "@prisma/client";
import { testEmailWhere } from "./test-data.ts";

export const MAX_RANGE_DAYS = 366;

export type TractionRange = { fromMs?: number; toMs?: number };

/** Reads ?days=N or ?from=&to= (ISO dates). Rejects malformed or inverted ranges. */
export function parseTractionRange(params: URLSearchParams, now: number = Date.now()):
  | { ok: true; range: TractionRange }
  | { ok: false; error: string } {
  const daysRaw = params.get("days");
  if (daysRaw !== null) {
    const days = Number(daysRaw);
    if (!Number.isInteger(days) || days < 1 || days > MAX_RANGE_DAYS) {
      return { ok: false, error: `days must be a whole number from 1 to ${MAX_RANGE_DAYS}` };
    }
    return { ok: true, range: { fromMs: now - days * 86_400_000, toMs: now } };
  }
  const parse = (key: "from" | "to") => {
    const raw = params.get(key);
    if (raw === null || raw === "") return { value: undefined };
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? { value: ms } : { error: `${key} is not a date` };
  };
  const from = parse("from");
  const to = parse("to");
  if (from.error || to.error) return { ok: false, error: (from.error ?? to.error)! };
  if (from.value !== undefined && to.value !== undefined && from.value > to.value) {
    return { ok: false, error: "from is after to" };
  }
  return { ok: true, range: { fromMs: from.value, toMs: to.value } };
}

export type TractionDbMetrics = {
  registeredUsers: number;
  testAccounts: number;
  totalInquiries: number;
  testInquiries: number;
  persistedEvents: number;
  testAccountEvents: number;
  anonymousEvents: number;
  uniqueSignedInUsers: number;
  productionEventsByName: Record<string, number>;
  leadConversionRate: number;
};

type Db = Pick<PrismaClient, "user" | "inquiry" | "analyticsEvent">;

export async function computeTractionDbMetrics(db: Db, range: TractionRange = {}): Promise<TractionDbMetrics> {
  const createdAt = {
    ...(range.fromMs !== undefined ? { gte: new Date(range.fromMs) } : {}),
    ...(range.toMs !== undefined ? { lte: new Date(range.toMs) } : {}),
  };
  const testUser = testEmailWhere();
  const inRange = { createdAt };
  const production = { ...inRange, NOT: { user: { is: testUser } } };

  const [registeredUsers, testAccounts, totalInquiries, testInquiries, persistedEvents, testAccountEvents, anonymousEvents, grouped, signedIn] =
    await Promise.all([
      db.user.count(),
      db.user.count({ where: testUser }),
      db.inquiry.count({ where: inRange }),
      db.inquiry.count({ where: { ...inRange, ...testUser } }),
      db.analyticsEvent.count({ where: inRange }),
      db.analyticsEvent.count({ where: { ...inRange, user: { is: testUser } } }),
      db.analyticsEvent.count({ where: { ...inRange, userId: null } }),
      db.analyticsEvent.groupBy({ by: ["name"], where: production, _count: { _all: true } }),
      db.analyticsEvent.findMany({
        where: { ...production, userId: { not: null } },
        distinct: ["userId"],
        select: { userId: true },
      }),
    ]);

  const byName: Record<string, number> = Object.fromEntries(
    grouped.map((g: { name: string; _count: { _all: number } }) => [g.name, g._count._all]),
  );
  const views = byName.property_detail_view ?? 0;
  const leads = (byName.enquiry_submitted ?? 0) + (byName.developer_chat ?? 0);
  return {
    registeredUsers: registeredUsers - testAccounts,
    testAccounts,
    totalInquiries: totalInquiries - testInquiries,
    testInquiries,
    persistedEvents: persistedEvents - testAccountEvents,
    testAccountEvents,
    anonymousEvents,
    uniqueSignedInUsers: signedIn.length,
    productionEventsByName: byName,
    leadConversionRate: views > 0 ? Number((leads / views).toFixed(4)) : 0,
  };
}
