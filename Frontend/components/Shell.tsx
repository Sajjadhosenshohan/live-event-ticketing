"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { Anchor, Button, Center, Container, Group, Loader, Text } from "@mantine/core";
import { useSession } from "@/lib/session";
import { Role } from "@/lib/types";
import AuthForm from "./AuthForm";

// Page frame. `need` gates the page: a sign-in form, or a message for the wrong role.
export default function Shell({ children, need }: { children: ReactNode; need?: Role | "any" }) {
  const { user, ready, signOut } = useSession();
  let body = children;
  if (need && !ready) body = <Center py="xl"><Loader aria-label="Loading" /></Center>;
  else if (need && !user) body = <AuthForm />;
  else if (need && need !== "any" && user?.role !== need) body = <Text py="xl">This page is for {need.toLowerCase()}s only.</Text>;

  return (
    <>
      <header style={{ borderBottom: "1px solid var(--mantine-color-default-border)" }}>
        <Container size="lg" py="sm">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Anchor component={Link} href="/" fw={700} c="var(--mantine-color-text)">Tickets</Anchor>
            <Group gap="sm" component="nav" aria-label="Main">
              {user?.role === "CUSTOMER" && <Anchor component={Link} href="/bookings">My bookings</Anchor>}
              {user?.role === "ORGANIZER" && <Anchor component={Link} href="/organizer">Dashboard</Anchor>}
              {user ? <Button size="xs" variant="default" onClick={signOut}>Sign out</Button>
                : <Anchor component={Link} href="/bookings">Sign in</Anchor>}
            </Group>
          </Group>
        </Container>
      </header>
      <Container size="lg" py="md" component="main">{body}</Container>
    </>
  );
}
