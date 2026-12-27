import express, { Router } from "express";
import { auth } from "../../lib/auth";
import { handle } from "../../lib/http";
import { deliverDelayedNow, receiveWebhook } from "./payments.service";

export const paymentRoutes = Router()
  // Raw body: the signature is over the exact bytes received, not re-serialised JSON
  .post("/webhooks/payment", express.raw({ type: "*/*", limit: "10kb" }), handle((req) =>
    receiveWebhook(req.body.toString("utf8"), req.header("X-Timestamp"), req.header("X-Signature"))))
  .post("/gateway/deliver-late-now", auth(), handle(() => deliverDelayedNow()));
