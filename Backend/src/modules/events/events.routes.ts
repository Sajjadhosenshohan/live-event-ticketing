import { Router } from "express";
import { z } from "zod";
import { auth, holdRateLimit } from "../../lib/auth";
import { ApiError, handle, parse } from "../../lib/http";
import { createHold } from "../holds/holds.service";
import { getEvent, listEvents, seatMap } from "./events.service";

const holdBody = z.object({ seats: z.array(z.string()).min(1).max(50), coupon: z.string().max(40).nullish() });
export const id = (v: string) => parse(z.coerce.number().int().positive(), v);

export const eventRoutes = Router()
  .get("/", handle(() => listEvents()))
  .get("/:id", handle(async (req) => {
    const { organizerId, ...event } = await getEvent(id(req.params.id));
    return event;
  }))
  .get("/:id/seats", handle((req) => seatMap(id(req.params.id))))
  .post("/:id/holds", auth("CUSTOMER"), holdRateLimit, handle(async (req) => {
    const key = req.header("Idempotency-Key");
    if (!key || key.length > 100) throw new ApiError(400, "Idempotency-Key header is required");
    const body = parse(holdBody, req.body);
    return createHold(req.user.id, id(req.params.id), body.seats, body.coupon ?? null, key);
  }, 201));
