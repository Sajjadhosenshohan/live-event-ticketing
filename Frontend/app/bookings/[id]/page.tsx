"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Checkbox, Group, Loader, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import PriceBreakdown from "@/components/PriceBreakdown";
import Shell from "@/components/Shell";
import { bdt, failure, get, post, when } from "@/lib/api";
import { Booking } from "@/lib/types";
import { useServerTime } from "@/lib/useServerTime";

export default function BookingPage() {
  return (
    <Shell need="any">
      <BookingScreen id={Number(useParams<{ id: string }>().id)} />
    </Shell>
  );
}

// One route, two screens: checkout while the booking is held, "my booking" after
function BookingScreen({ id }: { id: number }) {
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () => get<Booking>(`/bookings/${id}`).then(setBooking).catch((e) => setError(failure(e).message)),
    [id]
  );
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <Alert color="red" title="Booking unavailable">{error}</Alert>;
  if (!booking) return <Loader aria-label="Loading booking" />;
  return booking.status === "HELD" ? <Checkout booking={booking} reload={load} /> : <MyBooking booking={booking} reload={load} />;
}

function Checkout({ booking, reload }: { booking: Booking; reload: () => Promise<unknown> }) {
  const now = useServerTime(booking.serverNow);
  const [waiting, setWaiting] = useState("");
  const left = Math.max(0, new Date(booking.expiresAt).getTime() - now);
  const expired = left === 0;

  // The booking is confirmed only by the gateway webhook, so after paying we poll the server
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(reload, 1500);
    return () => clearInterval(t);
  }, [waiting, reload]);

  const pay = async (mode: string) => {
    try {
      await post(`/bookings/${booking.id}/pay`, { mode });
      setWaiting(mode === "late" ? "The gateway will send the result in 9 minutes." : "Waiting for the payment gateway…");
    } catch (e) {
      setWaiting(failure(e).message);
    }
  };

  return (
    <Stack maw={560}>
      <Title order={1} size="h2">Checkout</Title>
      <Text>{booking.event.name} · {when(booking.event.startsAt)}</Text>
      {expired ? (
        <Alert color="orange" title="Your hold has ended" role="alert">
          The seats were held until {when(booking.expiresAt)} and are released now. If you already paid, we will confirm or refund it.{" "}
          <Button component={Link} href={`/events/${booking.event.id}`} size="xs" mt="xs">Choose seats again</Button>
        </Alert>
      ) : (
        <Alert color="indigo" aria-live="polite">
          Seats held for <b>{Math.floor(left / 60000)}:{String(Math.floor(left / 1000) % 60).padStart(2, "0")}</b> more. Pay before the timer ends.
        </Alert>
      )}
      <Text fw={600}>Seats: {booking.seats.map((s) => `${s.label} (${s.section})`).join(", ")}</Text>
      <PriceBreakdown price={booking} />
      {booking.problem && <Alert color="red">{booking.problem}</Alert>}

      <Card withBorder>
        <Text fw={700}>Test payment gateway</Text>
        <Text size="sm" c="dimmed" mb="sm">Reference {booking.paymentRef} · amount {bdt(booking.payable)}</Text>
        <SimpleGrid cols={{ base: 1, xs: 2 }}>
          <Button onClick={() => pay("succeed")} disabled={expired}>Succeed</Button>
          <Button onClick={() => pay("fail")} variant="default" disabled={expired}>Fail</Button>
          <Button onClick={() => pay("twice")} variant="default" disabled={expired}>Succeed, webhook twice</Button>
          <Button onClick={() => pay("late")} variant="default" disabled={expired}>Succeed, webhook in 9 min</Button>
        </SimpleGrid>
        <Button mt="sm" size="xs" variant="subtle" onClick={() => post("/gateway/deliver-late-now")}>Test hook: send delayed webhooks now</Button>
        {waiting && <Text size="sm" mt="sm" aria-live="polite">{waiting}</Text>}
      </Card>
    </Stack>
  );
}

const statusText: Record<string, string> = {
  PAID: "Paid. Your tickets are below.",
  CANCELLED: "Cancelled. Refunds are listed per seat.",
  EXPIRED: "The hold expired before payment. No money was taken.",
  REFUND_DUE: "Payment arrived after the hold expired and the seats were sold. You will get a full refund.",
  AMOUNT_MISMATCH: "The paid amount did not match. The booking is not confirmed; the organizer will contact you.",
};

function MyBooking({ booking, reload }: { booking: Booking; reload: () => Promise<unknown> }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const active = booking.seats.filter((s) => s.active);

  const cancel = () =>
    modals.openConfirmModal({
      title: "Cancel seats?",
      children: <Text size="sm">Cancel {chosen.join(", ")}? The refund depends on how long before the event you cancel. Service fee and VAT are not refunded.</Text>,
      labels: { confirm: "Cancel seats", cancel: "Keep them" },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await post(`/bookings/${booking.id}/cancel`, { seats: chosen });
          setChosen([]);
          reload();
        } catch (e) {
          setError(failure(e).message);
        }
      },
    });

  return (
    <Stack maw={640}>
      <Group justify="space-between">
        <Title order={1} size="h2">Booking #{booking.id}</Title>
        <Badge size="lg" variant="light">{booking.status.replace("_", " ")}</Badge>
      </Group>
      <Text>{booking.event.name} · {when(booking.event.startsAt)}</Text>
      <Alert color={booking.status === "PAID" ? "teal" : "gray"}>{statusText[booking.status]}</Alert>
      {error && <Alert color="red">{error}</Alert>}
      <Table.ScrollContainer minWidth={320}>
        <Table>
          <Table.Thead>
            <Table.Tr><Table.Th /><Table.Th>Seat</Table.Th><Table.Th>Ticket</Table.Th><Table.Th ta="right">Net</Table.Th><Table.Th ta="right">Refund</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {booking.seats.map((s) => (
              <Table.Tr key={s.id}>
                <Table.Td>
                  {booking.status === "PAID" && s.active && (
                    <Checkbox aria-label={`Select ${s.label} to cancel`} checked={chosen.includes(s.label)}
                      onChange={(e) => setChosen((c) => (e.currentTarget.checked ? [...c, s.label] : c.filter((l) => l !== s.label)))} />
                  )}
                </Table.Td>
                <Table.Td>{s.label} <Text span size="xs" c="dimmed">{s.section}</Text></Table.Td>
                <Table.Td>{s.cancelledAt ? "Cancelled" : s.ticket ?? (booking.status === "PAID" ? "Issuing…" : "—")}</Table.Td>
                <Table.Td ta="right">{bdt(s.net)}</Table.Td>
                <Table.Td ta="right">{s.cancelledAt ? bdt(s.refund) : ""}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {booking.status === "PAID" && active.length > 0 && (
        <Button color="red" variant="light" disabled={!chosen.length} onClick={cancel}>Cancel selected seats</Button>
      )}
      <PriceBreakdown price={booking} />
      {booking.seats.some((s) => s.active && !s.ticket) && booking.status === "PAID" && (
        <Button variant="subtle" size="xs" onClick={() => reload()}>Refresh tickets</Button>
      )}
    </Stack>
  );
}
