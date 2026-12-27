-- PERFORMANCE.md: the sections report joined BookingSeat -> Seat -> SeatRow for every row
-- just to find the section. A seat never changes section, so the booking seat carries it.
ALTER TABLE "BookingSeat" ADD COLUMN "sectionId" INTEGER;
UPDATE "BookingSeat" bs SET "sectionId" = r."sectionId" FROM "Seat" s JOIN "SeatRow" r ON r.id = s."rowId" WHERE s.id = bs."seatId";
ALTER TABLE "BookingSeat" ALTER COLUMN "sectionId" SET NOT NULL;

-- Active seats per section: index-only scan
CREATE INDEX "BookingSeat_active_by_section" ON "BookingSeat" ("eventId", "sectionId") WHERE active;
-- Refunds paid in a date range: index-only scan
CREATE INDEX "BookingSeat_refunds" ON "BookingSeat" ("eventId", "cancelledAt") INCLUDE ("sectionId", refund) WHERE "cancelledAt" IS NOT NULL;
-- Unpaid bookings that still hold seats are few; this finds them without a scan
CREATE INDEX "Booking_event_status" ON "Booking" ("eventId", status);
