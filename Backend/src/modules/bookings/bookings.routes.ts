import { Router } from "express";
import { z } from "zod";
import { auth } from "../../lib/auth";
import { handle, parse } from "../../lib/http";
import { id } from "../events/events.routes";
import { pay } from "../payments/payments.service";
import { bookingView, cancelSeats, myBookings } from "./bookings.service";

export const bookingRoutes = Router()
  .use(auth())
  .get("/", handle((req) => myBookings(req.user.id)))
  .get("/:id", handle((req) => bookingView(id(req.params.id), req.user.id)))
  .post("/:id/cancel", handle((req) =>
    cancelSeats(id(req.params.id), req.user.id, parse(z.object({ seats: z.array(z.string()).min(1) }), req.body).seats)))
  // Fake gateway pay page buttons
  .post("/:id/pay", handle((req) =>
    pay(id(req.params.id), req.user.id, parse(z.object({ mode: z.enum(["succeed", "fail", "twice", "late"]) }), req.body).mode)));
