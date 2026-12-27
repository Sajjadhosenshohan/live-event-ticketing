"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Group, Loader, Stack, Text, Title } from "@mantine/core";
import Shell from "@/components/Shell";
import { failure, get, when } from "@/lib/api";

type EventItem = { id: number; name: string; startsAt: string };

export default function Home() {
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    get<EventItem[]>("/events").then(setEvents).catch((e) => setError(failure(e).message));
  }, []);

  return (
    <Shell>
      <Title order={1} mb="md">Events</Title>
      {error && <Alert color="red">{error}</Alert>}
      {!events && !error && <Loader aria-label="Loading events" />}
      {events?.length === 0 && <Text>No events on sale yet.</Text>}
      <Stack>
        {events?.map((e) => (
          <Card key={e.id} withBorder>
            <Group justify="space-between">
              <div>
                <Text fw={600}>{e.name}</Text>
                <Text size="sm" c="dimmed">{when(e.startsAt)}</Text>
              </div>
              <Button component={Link} href={`/events/${e.id}`}>Choose seats</Button>
            </Group>
          </Card>
        ))}
      </Stack>
    </Shell>
  );
}
