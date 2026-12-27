import { Router } from "express";
import { z } from "zod";
import { auth } from "../../lib/auth";
import { handle, parse } from "../../lib/http";
import { listEvents } from "../events/events.service";
import { id } from "../events/events.routes";
import { bookingList, daily, ownEvent, sections } from "./reports.service";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const range = z.object({ from: date, to: date });
const list = z.object({
  email: z.string().max(100).optional(),
  status: z.enum(["HELD", "PAID", "EXPIRED", "REFUND_DUE", "AMOUNT_MISMATCH", "CANCELLED"]).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// Organizer only (a customer gets 403); another organizer's event answers 404
export const reportRoutes = Router()
  .use(auth("ORGANIZER"))
  .get("/events", handle((req) => listEvents(req.user.id)))
  .use("/events/:id", async (req, _res, next) => {
    try {
      await ownEvent(id(req.params.id), req.user.id);
      next();
    } catch (err) {
      next(err);
    }
  })
  .get("/events/:id/daily", handle((req) => {
    const q = parse(range, req.query);
    return daily(id(req.params.id), q.from, q.to);
  }))
  .get("/events/:id/sections", handle((req) => {
    const q = parse(range, req.query);
    return sections(id(req.params.id), q.from, q.to);
  }))
  .get("/events/:id/bookings", handle((req) => bookingList(id(req.params.id), parse(list, req.query))));
