import { Emitter } from "@socket.io/redis-emitter";
import { Queue } from "bullmq";
import Redis from "ioredis";
import config from "../config";

export const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: null });

// One queue for all background work: tickets, webhook delivery, the expiry sweep
export const jobs = new Queue("jobs", { connection: redis });

export type SeatState = "FREE" | "HELD" | "SOLD";
export type SeatChange = { id: number; state: SeatState; holdExpiresAt?: Date | null };

// API and worker publish through Redis; the Socket.IO adapter in the API delivers to browsers
const emitter = new Emitter(redis);
export const publishSeats = (eventId: number, seq: number, seats: SeatChange[]) => {
  try {
    emitter.to(`event:${eventId}`).emit("seats", { eventId, seq, seats });
  } catch (err) {
    console.error("publish failed", err);
  }
};

// Ticket job id is the booking id, so queueing it twice runs it once
export const queueTickets = (bookingId: number) =>
  jobs.add("tickets", { bookingId }, { jobId: `tickets-${bookingId}`, removeOnComplete: true, attempts: 5 });
