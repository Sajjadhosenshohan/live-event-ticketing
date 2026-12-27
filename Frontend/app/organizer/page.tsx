"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Group, Loader, Select, SimpleGrid, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import Shell from "@/components/Shell";
import { bdt, failure, get, when } from "@/lib/api";

type Day = { day: string; revenue: number; bookings: number };
type SectionRow = { section: string; seats: number; sold: number; occupancy: number; refunds: number };
type Row = { id: number; email: string; status: string; payable: number; heldAt: string; paidAt: string | null; problem: string | null; seats: number };

export default function OrganizerPage() {
  return (
    <Shell need="ORGANIZER">
      <Dashboard />
    </Shell>
  );
}

function Dashboard() {
  const [events, setEvents] = useState<{ id: number; name: string }[] | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [from, setFrom] = useState("2026-12-01");
  const [to, setTo] = useState("2027-01-15");
  const [error, setError] = useState("");

  useEffect(() => {
    get<{ id: number; name: string }[]>("/reports/events")
      .then((e) => {
        setEvents(e);
        if (e[0]) setEventId(String(e[0].id));
      })
      .catch((e) => setError(failure(e).message));
  }, []);

  if (error) return <Alert color="red">{error}</Alert>;
  if (!events) return <Loader aria-label="Loading events" />;
  if (!events.length) return <Text>You have no events yet.</Text>;

  return (
    <Stack>
      <Title order={1} size="h2">Organizer dashboard</Title>
      <Group align="end" wrap="wrap">
        <Select label="Event" data={events.map((e) => ({ value: String(e.id), label: e.name }))} value={eventId} onChange={setEventId} allowDeselect={false} />
        <TextInput label="From" type="date" value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
        <TextInput label="To" type="date" value={to} onChange={(e) => setTo(e.currentTarget.value)} />
      </Group>
      {eventId && <Reports key={`${eventId}-${from}-${to}`} base={`/reports/events/${eventId}`} range={{ from, to }} />}
    </Stack>
  );
}

function useReport<T>(url: string, params: object) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    get<T>(url, params).then(setData).catch((e) => setError(failure(e).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, JSON.stringify(params)]);
  return { data, error };
}

function Reports({ base, range }: { base: string; range: { from: string; to: string } }) {
  const days = useReport<Day[]>(`${base}/daily`, range);
  const sections = useReport<SectionRow[]>(`${base}/sections`, range);
  const total = days.data?.reduce((a, d) => ({ revenue: a.revenue + d.revenue, bookings: a.bookings + d.bookings }), { revenue: 0, bookings: 0 });

  return (
    <Stack>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <Card withBorder>
          <Text fw={700} mb="xs">Revenue per day (Dhaka){total && ` · ${bdt(total.revenue)}, ${total.bookings} bookings`}</Text>
          <ReportState {...days}>
            <Table.ScrollContainer minWidth={280} mah={320}>
              <Table stickyHeader>
                <Table.Thead><Table.Tr><Table.Th>Day</Table.Th><Table.Th ta="right">Bookings</Table.Th><Table.Th ta="right">Revenue</Table.Th></Table.Tr></Table.Thead>
                <Table.Tbody>
                  {days.data?.map((d) => (
                    <Table.Tr key={d.day} c={d.bookings ? undefined : "dimmed"}>
                      <Table.Td>{d.day}</Table.Td><Table.Td ta="right">{d.bookings}</Table.Td><Table.Td ta="right">{bdt(d.revenue)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </ReportState>
        </Card>
        <Card withBorder>
          <Text fw={700} mb="xs">Sections</Text>
          <ReportState {...sections}>
            <Table.ScrollContainer minWidth={280}>
              <Table>
                <Table.Thead><Table.Tr><Table.Th>Section</Table.Th><Table.Th ta="right">Sold</Table.Th><Table.Th ta="right">Occupancy</Table.Th><Table.Th ta="right">Refunds paid</Table.Th></Table.Tr></Table.Thead>
                <Table.Tbody>
                  {sections.data?.map((s) => (
                    <Table.Tr key={s.section}>
                      <Table.Td>{s.section}</Table.Td><Table.Td ta="right">{s.sold}/{s.seats}</Table.Td>
                      <Table.Td ta="right">{s.occupancy.toFixed(2)}%</Table.Td><Table.Td ta="right">{bdt(s.refunds)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </ReportState>
        </Card>
      </SimpleGrid>
      <BookingList base={base} />
    </Stack>
  );
}

function ReportState({ data, error, children }: { data: unknown; error: string; children: React.ReactNode }) {
  if (error) return <Alert color="red">{error}</Alert>;
  if (!data) return <Loader size="sm" aria-label="Loading report" />;
  return <>{children}</>;
}

// Keyset pages: "Load more" asks for rows older than the last id shown
function BookingList({ base }: { base: string }) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (before?: number) => {
      setBusy(true);
      try {
        const r = await get<{ rows: Row[]; next: number | null }>(`${base}/bookings`, { email: email || undefined, status: status || undefined, before, limit: 20 });
        setRows((old) => (before ? [...old, ...r.rows] : r.rows));
        setNext(r.next);
        setError("");
      } catch (e) {
        setError(failure(e).message);
      } finally {
        setBusy(false);
      }
    },
    [base, email, status]
  );
  useEffect(() => {
    const t = setTimeout(() => load(), 300);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <Card withBorder>
      <Text fw={700} mb="xs">Bookings</Text>
      <Group mb="sm" wrap="wrap">
        <TextInput label="Search email" value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
        <Select label="Status" clearable value={status} onChange={setStatus}
          data={["HELD", "PAID", "EXPIRED", "REFUND_DUE", "AMOUNT_MISMATCH", "CANCELLED"]} />
      </Group>
      {error && <Alert color="red">{error}</Alert>}
      {!busy && !rows.length && !error && <Text c="dimmed">No bookings match.</Text>}
      <Table.ScrollContainer minWidth={560}>
        <Table>
          <Table.Thead><Table.Tr><Table.Th>#</Table.Th><Table.Th>Customer</Table.Th><Table.Th>Status</Table.Th><Table.Th ta="right">Seats</Table.Th><Table.Th ta="right">Payable</Table.Th><Table.Th>Paid</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.id}>
                <Table.Td>{r.id}</Table.Td><Table.Td>{r.email}</Table.Td>
                <Table.Td>{r.status}{r.problem && <Text size="xs" c="red">{r.problem}</Text>}</Table.Td>
                <Table.Td ta="right">{r.seats}</Table.Td><Table.Td ta="right">{bdt(r.payable)}</Table.Td>
                <Table.Td>{r.paidAt ? when(r.paidAt) : "—"}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {next && <Button mt="sm" variant="default" loading={busy} onClick={() => load(next)}>Load more</Button>}
    </Card>
  );
}
