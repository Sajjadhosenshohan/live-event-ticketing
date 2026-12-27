"use client";

import type { ReactNode } from "react";
import { createTheme, MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { Notifications } from "@mantine/notifications";
import { SessionProvider } from "@/lib/session";

const theme = createTheme({ primaryColor: "indigo", defaultRadius: "md", fontFamily: "system-ui, sans-serif" });

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <ModalsProvider>
        <Notifications position="top-center" />
        <SessionProvider>{children}</SessionProvider>
      </ModalsProvider>
    </MantineProvider>
  );
}
