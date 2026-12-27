import { Role } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import config from "../config";
import { prisma } from "./db";
import { ApiError } from "./http";
import { redis } from "./redis";

declare global {
  namespace Express {
    interface Request {
      user: { id: number; role: Role };
    }
  }
}

export const signToken = (id: number) =>
  jwt.sign({ id }, config.jwtSecret, { algorithm: "HS256", expiresIn: config.jwtExpiresIn as any });

// Shared by REST and the WebSocket handshake. The role is read from the database, not the token.
export const userFromToken = async (token: string | undefined) => {
  if (!token) throw new ApiError(401, "Please sign in");
  let id: number;
  try {
    id = (jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] }) as { id: number }).id;
  } catch {
    throw new ApiError(401, "Session expired, please sign in again");
  }
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
  if (!user) throw new ApiError(401, "Account no longer exists");
  return user;
};

export const auth =
  (...roles: Role[]) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.user = await userFromToken(req.headers.authorization?.replace(/^Bearer /, ""));
      if (roles.length && !roles.includes(req.user.role)) throw new ApiError(403, "Not allowed for your role");
      next();
    } catch (err) {
      next(err);
    }
  };

// Per-account limit on hold requests, counted in Redis per minute
export const holdRateLimit = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const key = `rate:holds:${req.user.id}:${Math.floor(Date.now() / 60000)}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60);
    if (count > config.holdsPerMinute) throw new ApiError(429, "Too many hold requests, wait a minute");
    next();
  } catch (err) {
    next(err);
  }
};
