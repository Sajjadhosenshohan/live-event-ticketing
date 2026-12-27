import { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, ZodTypeAny } from "zod";

// An expected failure. `details` goes to the client as is (taken seats, rule violations).
export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

// Wraps a handler that returns the result: errors go to the error handler, data to the envelope
export const handle =
  (fn: (req: Request) => Promise<unknown>, status = 200): RequestHandler =>
  async (req, res, next) => {
    try {
      res.status(status).json({ success: true, message: "OK", meta: null, result: await fn(req) });
    } catch (err) {
      next(err);
    }
  };

export const parse = <T extends ZodTypeAny>(schema: T, data: unknown) => schema.parse(data) as T["_output"];

export const errorHandler = (err: any, _req: Request, res: Response, _next: NextFunction) => {
  let status = 500;
  let message = "Internal server error";
  let details: unknown;
  if (err instanceof ApiError) ({ status, message, details } = err);
  else if (err instanceof ZodError) {
    status = 400;
    message = err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  } else console.error(err);
  res.status(status).json({ success: false, message, meta: null, result: null, details });
};
