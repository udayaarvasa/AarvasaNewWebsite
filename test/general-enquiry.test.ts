/**
 * AAR-023: the in-app enquiry forms must be able to record an enquiry without
 * a database listing. Production's catalogue lives in code and has no Property
 * rows, so a required propertyId meant every enquiry failed validation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { inquirySchema } from "../src/lib/validations/property.ts";

const contactFormBody = { name: "Website visitor", email: "buyer@example.test", message: "Project/Area: REEF 997\n\nPlease share payment plans." };

test("the contact form's exact payload is accepted (it sends no propertyId)", () => {
  assert.equal(inquirySchema.safeParse(contactFormBody).success, true);
});

test("a catalogue project slug is accepted; a malformed one is not", () => {
  assert.equal(inquirySchema.safeParse({ ...contactFormBody, projectSlug: "reef-997-dubai-islands" }).success, true);
  assert.equal(inquirySchema.safeParse({ ...contactFormBody, projectSlug: "../admin" }).success, false);
  assert.equal(inquirySchema.safeParse({ ...contactFormBody, projectSlug: "REEF 997" }).success, false);
});

test("the existing listing path and the field rules are unchanged", () => {
  assert.equal(inquirySchema.safeParse({ ...contactFormBody, propertyId: "some-listing" }).success, true);
  assert.equal(inquirySchema.safeParse({ ...contactFormBody, email: "not-an-email" }).success, false);
  assert.equal(inquirySchema.safeParse({ ...contactFormBody, message: "short" }).success, false);
});

test("the service still refuses hidden listings and unknown projects", async () => {
  const svc = await readFile(new URL("../src/lib/services/property.service.ts", import.meta.url), "utf8");
  assert.match(svc, /if \(data\.propertyId\) \{[\s\S]*?if \(!listing \|\| !isPubliclyVisible\(listing\)\) return null;/);
  assert.match(svc, /if \(data\.projectSlug && !isCatalogueProject\(data\.projectSlug\)\) return null;/);
});

test("the migration is additive: nullable propertyId, new projectSlug, no data change", async () => {
  const sql = await readFile(new URL("../prisma/migrations/20261130090000_inquiry_general_enquiries/migration.sql", import.meta.url), "utf8");
  assert.match(sql, /ALTER COLUMN "propertyId" DROP NOT NULL/);
  assert.match(sql, /ADD COLUMN "projectSlug" TEXT/);
  assert.doesNotMatch(sql, /DROP (TABLE|COLUMN)|UPDATE |DELETE /i);
});
