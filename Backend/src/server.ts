import { createAdapter } from "@socket.io/redis-adapter";
import { createServer } from "http";
import { Server } from "socket.io";
import app from "./app";
import config from "./config";
import { userFromToken } from "./lib/auth";
import { prisma } from "./lib/db";
import { redis } from "./lib/redis";

const server = createServer(app);
const io = new Server(server, { cors: { origin: config.corsOrigins } });
io.adapter(createAdapter(redis, redis.duplicate()));

// WebSocket permission check: a valid token is needed to connect; rooms only for real events
io.use(async (socket, next) => {
  try {
    socket.data.user = await userFromToken(socket.handshake.auth?.token);
    next();
  } catch {
    next(new Error("unauthorized"));
  }
});
io.on("connection", (socket) => {
  socket.on("join", async (eventId: number, ack?: (ok: boolean) => void) => {
    const exists = Number.isInteger(eventId) && (await prisma.event.count({ where: { id: eventId } })) > 0;
    if (exists) socket.join(`event:${eventId}`);
    ack?.(exists);
  });
});

server.listen(config.port, () => console.log(`API on :${config.port}`));
