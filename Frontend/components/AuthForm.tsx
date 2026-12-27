"use client";

import { FormEvent, useState } from "react";
import { Alert, Button, Card, PasswordInput, SegmentedControl, Stack, Text, TextInput, Title } from "@mantine/core";
import { failure, post } from "@/lib/api";
import { useSession } from "@/lib/session";
import { User } from "@/lib/types";

export default function AuthForm() {
  const { signIn } = useSession();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await post<{ user: User; token: string }>(`/auth/${mode}`, Object.fromEntries(new FormData(e.currentTarget)));
      signIn(r.user, r.token);
    } catch (err) {
      setError(failure(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card withBorder padding="lg" maw={420} mx="auto" mt="xl">
      <form onSubmit={submit}>
        <Stack>
          <div>
            <Title order={2}>Sign in</Title>
            <Text size="sm" c="dimmed">Sign in to hold seats and see your bookings.</Text>
          </div>
          <SegmentedControl value={mode} onChange={(v) => setMode(v as typeof mode)}
            data={[{ label: "Sign in", value: "login" }, { label: "Create account", value: "register" }]} />
          {mode === "register" && <TextInput name="name" label="Name" required />}
          <TextInput name="email" type="email" label="Email" required autoComplete="email" />
          <PasswordInput name="password" label="Password" required minLength={mode === "register" ? 8 : 1} />
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Button type="submit" loading={busy}>{mode === "login" ? "Sign in" : "Create account"}</Button>
        </Stack>
      </form>
    </Card>
  );
}
