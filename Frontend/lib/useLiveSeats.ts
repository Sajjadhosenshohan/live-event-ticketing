"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { failure, get, tokenStore, WS_URL } from "./api";
import { SeatMapData, SeatStatus } from "./types";

export type Conn = "connecting" | "live" | "reconnecting";

// D6: every message carries the event's seq. A gap, or a reconnect, reloads the whole map,
// so missed messages are never replayed one by one; the snapshot replaces them.
export function useLiveSeats(eventId: number, onRemoteChange: (seats: SeatStatus[]) => void) {
  const [map, setMap] = useState<{ serverNow: string; seats: Record<number, SeatStatus> } | null>(null);
  const [conn, setConn] = useState<Conn>("connecting");
  const [error, setError] = useState("");
  const seq = useRef(-1);
  const changed = useRef(onRemoteChange);
  changed.current = onRemoteChange;

  const reload = useCallback(async () => {
    try {
      const m = await get<SeatMapData>(`/events/${eventId}/seats`);
      seq.current = m.seq;
      setMap({ serverNow: m.serverNow, seats: Object.fromEntries(m.seats.map((s) => [s.id, s])) });
      setError("");
    } catch (e) {
      setError(failure(e).message);
    }
  }, [eventId]);

  useEffect(() => {
    reload();
    const socket = io(WS_URL, { auth: { token: tokenStore.get() }, transports: ["websocket"] });
    socket.on("connect", () => {
      setConn("live");
      socket.emit("join", eventId);
      reload();
    });
    socket.on("disconnect", () => setConn("reconnecting"));
    socket.on("connect_error", () => setConn("reconnecting"));
    socket.on("seats", (msg: { seq: number; seats: SeatStatus[] }) => {
      if (msg.seq <= seq.current) return;
      if (msg.seq !== seq.current + 1) return void reload();
      seq.current = msg.seq;
      const seats = msg.seats.map((s) => ({ ...s, holdExpiresAt: s.holdExpiresAt ?? null }));
      setMap((m) => m && { ...m, seats: { ...m.seats, ...Object.fromEntries(seats.map((s) => [s.id, s])) } });
      changed.current(seats);
    });
    return () => {
      socket.disconnect();
    };
  }, [eventId, reload]);

  return { map, conn, error, reload };
}
