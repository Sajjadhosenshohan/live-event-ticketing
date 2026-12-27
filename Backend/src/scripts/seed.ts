import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";
import { prisma } from "../lib/db";

type Venue = {
  users: { email: string; name: string; password: string; role: "CUSTOMER" | "ORGANIZER" }[];
  event: {
    name: string; organizer: string; startsAt: string; holdMinutes: number; maxSeats: number;
    feeBp: number; feeMin: number; feeMax: number; vatBp: number;
    sections: { name: string; price: number; rows: string[]; seatsPerRow: number }[];
    promotions: { code: string; kind: "SEAT" | "BOOKING"; percentBp: number; sections?: string[]; minSeats?: number;
      minSubtotal?: number; cap?: number; endsAt?: string; coupon?: string; priority?: number }[];
    refundTiers: { minHours: number; percentBp: number }[];
  };
};

// Loads any venue file of this shape. Safe to run again: existing users and events are kept.
export async function loadVenue(file = path.join(__dirname, "../../seed/venue.json")) {
  const venue: Venue = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const u of venue.users)
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { email: u.email, name: u.name, role: u.role, passwordHash: await bcrypt.hash(u.password, 10) },
    });

  const { sections, promotions, refundTiers, organizer, ...e } = venue.event;
  const existing = await prisma.event.findUnique({ where: { name: e.name } });
  if (existing) return existing;
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: organizer } });
  const event = await prisma.event.create({ data: { ...e, startsAt: new Date(e.startsAt), organizerId: owner.id } });

  let rowSort = 0;
  const sectionIds = new Map<string, number>();
  for (const [i, s] of sections.entries()) {
    const section = await prisma.section.create({ data: { eventId: event.id, name: s.name, price: s.price, sort: i } });
    sectionIds.set(s.name, section.id);
    for (const label of s.rows)
      await prisma.seatRow.create({
        data: {
          eventId: event.id, sectionId: section.id, label, sort: rowSort++,
          seats: { create: Array.from({ length: s.seatsPerRow }, (_, n) => ({ number: n + 1, label: `${label}-${n + 1}` })) },
        },
      });
  }
  await prisma.promotion.createMany({
    data: promotions.map(({ sections: names = [], endsAt, ...p }) => ({
      ...p, eventId: event.id, endsAt: endsAt ? new Date(endsAt) : null, sectionIds: names.map((n) => sectionIds.get(n)!),
    })),
  });
  await prisma.refundTier.createMany({ data: refundTiers.map((t) => ({ ...t, eventId: event.id })) });
  return event;
}

if (require.main === module)
  loadVenue(process.argv[2])
    .then((e) => console.log(`seeded event ${e.id}: ${e.name}`))
    .finally(() => prisma.$disconnect());
