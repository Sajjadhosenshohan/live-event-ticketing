import { Worker } from "bullmq";
import config from "./config";
import { jobs, redis } from "./lib/redis";
import { issueTickets, sign, sweep } from "./modules/payments/payments.service";

// Webhook delivery is signed on every attempt with a fresh timestamp; event_id stays the same.
// A non-2xx answer throws, and BullMQ retries with growing delays (up to 5 retries).
async function deliver(body: object) {
  const raw = JSON.stringify(body);
  const ts = Math.floor(Date.now() / 1000);
  const res = await fetch(`${config.apiUrl}/api/v1/webhooks/payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Timestamp": String(ts), "X-Signature": sign(ts, raw) },
    body: raw,
  });
  if (!res.ok) throw new Error(`webhook answered ${res.status}`);
}

new Worker(
  "jobs",
  async (job) => {
    if (job.name === "tickets") return issueTickets(job.data.bookingId);
    if (job.name === "webhook") return deliver(job.data);
    if (job.name === "sweep") return sweep();
  },
  { connection: redis, concurrency: 10 }
);

jobs.upsertJobScheduler("sweep", { every: 5000 }, { name: "sweep" });
console.log("worker running");
