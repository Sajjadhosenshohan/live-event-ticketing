import cors from "cors";
import express from "express";
import config from "./config";
import { errorHandler } from "./lib/http";
import { authRoutes } from "./modules/auth/auth.routes";
import { bookingRoutes } from "./modules/bookings/bookings.routes";
import { eventRoutes } from "./modules/events/events.routes";
import { paymentRoutes } from "./modules/payments/payments.routes";
import { reportRoutes } from "./modules/reports/reports.routes";

const app = express();
app.use(cors({ origin: config.corsOrigins }));
app.get("/health", (_req, res) => res.json({ ok: true }));
// Before express.json, so the webhook route gets the raw body
app.use("/api/v1", paymentRoutes);
app.use(express.json({ limit: "20kb" }));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/events", eventRoutes);
app.use("/api/v1/bookings", bookingRoutes);
app.use("/api/v1/reports", reportRoutes);
app.use((_req, res) => res.status(404).json({ success: false, message: "Not found", meta: null, result: null }));
app.use(errorHandler);

export default app;
