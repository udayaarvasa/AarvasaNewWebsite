-- General and catalogue-project enquiries (AAR-023).
--
-- Every enquiry used to need a Property row, but the public catalogue lives in
-- code (src/lib/projects.ts) and production has no Property rows, so the
-- in-app enquiry forms could never record anything and fell back to email.
--
-- Additive and backward compatible: existing rows keep their propertyId; the
-- foreign key and its cascade are unchanged; nothing is backfilled.

-- AlterTable
ALTER TABLE "Inquiry" ALTER COLUMN "propertyId" DROP NOT NULL;
ALTER TABLE "Inquiry" ADD COLUMN "projectSlug" TEXT;

-- CreateIndex
CREATE INDEX "Inquiry_projectSlug_idx" ON "Inquiry"("projectSlug");
