"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Anchor, Badge, Loader, Table, Text, Title } from "@mantine/core";
import Shell from "@/components/Shell";
import { bdt, failure, get, when } from "@/lib/api";
import { useSession } from "@/lib/session";
import { BookingSummary } from "@/lib/types";

export default function MyBookingsPage() {
  return (
    <Shell need="CUSTOMER">
      <Title order={1} size="h2" mb="md">My bookings</Title>
      <List />
    </Shell>
  );
}

function List() {
  const { user } = useSession();
  const [rows, setRows] = useState<BookingSummary[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    get<BookingSummary[]>("/bookings").then(setRows).catch((e) => setError(failure(e).message));
  }, [user]);
  if (error) return <Alert color="red">{error}</Alert>;
  if (!rows) return <Loader aria-label="Loading bookings" />;
  if (!rows.length) return <Text>No bookings yet. <Anchor component={Link} href="/">Find an event</Anchor>.</Text>;
  return (
    <Table.ScrollContainer minWidth={320}>
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Booking</Table.Th><Table.Th>Status</Table.Th><Table.Th ta="right">Payable</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody>
          {rows.map((b) => (
            <Table.Tr key={b.id}>
              <Table.Td><Anchor component={Link} href={`/bookings/${b.id}`}>#{b.id} {b.event.name}</Anchor><Text size="xs" c="dimmed">{when(b.heldAt)}</Text></Table.Td>
              <Table.Td><Badge variant="light">{b.status.replace("_", " ")}</Badge></Table.Td>
              <Table.Td ta="right">{bdt(b.payable)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
