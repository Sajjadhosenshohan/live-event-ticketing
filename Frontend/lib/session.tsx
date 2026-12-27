"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { get, tokenStore } from "./api";
import { User } from "./types";

type Session = { user: User | null; ready: boolean; signIn: (user: User, token: string) => void; signOut: () => void };
const Ctx = createContext<Session>({ user: null, ready: false, signIn: () => {}, signOut: () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!tokenStore.get()) return setReady(true);
    get<User>("/auth/me")
      .then(setUser)
      .catch(() => tokenStore.set(null))
      .finally(() => setReady(true));
  }, []);
  const signIn = (u: User, token: string) => {
    tokenStore.set(token);
    setUser(u);
  };
  const signOut = () => {
    tokenStore.set(null);
    setUser(null);
  };
  return <Ctx.Provider value={{ user, ready, signIn, signOut }}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
