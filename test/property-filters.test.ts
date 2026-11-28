import assert from "node:assert/strict";
import { test } from "node:test";

import { propertyFiltersSchema } from "../src/lib/validations/property.ts";

const parse = (query: string) => propertyFiltersSchema.safeParse(Object.fromEntries(new URLSearchParams(query)));

test("query-string booleans mean what they say", () => {
  assert.equal(parse("verified=true").data?.verified, true);
  assert.equal(parse("verified=false").data?.verified, false, "z.coerce.boolean() read 'false' as true");
  assert.equal(parse("featured=0").data?.featured, false);
  assert.equal(parse("").data?.verified, undefined, "absent stays absent");
  assert.equal(parse("verified=maybe").success, false, "nonsense is rejected, not guessed");
});

test("numeric filters are parsed and bounded", () => {
  const ok = parse("minPrice=5000000&bedrooms=2&page=2&limit=50");
  assert.deepEqual([ok.data?.minPrice, ok.data?.bedrooms, ok.data?.page, ok.data?.limit], [5000000, 2, 2, 50]);
  assert.equal(parse("limit=500").success, false);
  assert.equal(parse("bedrooms=two").success, false);
  assert.equal(parse("sortBy=drop_table").success, false);
});
