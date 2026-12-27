"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Box, Button, Card, Group, Loader, Paper, ScrollArea, Stack, Text, TextInput, Title } from "@mantine/core";
import SeatButton, { Look, Swatch } from "@/components/SeatButton";
import Shell from "@/components/Shell";
import { bdt, failure, get, post, when } from "@/lib/api";
import { Booking, EventDetail, SeatStatus } from "@/lib/types";
import { useLiveSeats } from "@/lib/useLiveSeats";
import { useServerTime } from "@/lib/useServerTime";

export default function SeatMapPage() {
  return (
    <Shell need="CUSTOMER">
      <SeatMap id={Number(useParams<{ id: string }>().id)} />
    </Shell>
  );
}

function SeatMap({ id }: { id: number }) {
  const router = useRouter();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [coupon, setCoupon] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ color: string; text: string } | null>(null);
  const key = useRef<string | null>(null);
  const labelOf = useMemo(() => new Map(event?.rows.flatMap((r) => r.seats.map((s) => [s.id, s.label]))), [event]);

  // Someone else took a seat in my selection: drop it, keep the rest, and say which one
  const { map, conn, error, reload } = useLiveSeats(id, (changes: SeatStatus[]) => {
    if (busy) return;
    const lost = changes.filter((c) => c.state !== "FREE").map((c) => labelOf.get(c.id)!).filter((l) => selected.includes(l));
    if (lost.length) {
      setSelected((sel) => sel.filter((l) => !lost.includes(l)));
      setNotice({ color: "orange", text: `${lost.join(", ")} was just taken by someone else. The rest of your selection is kept.` });
    }
  });
  const now = useServerTime(map?.serverNow);

  useEffect(() => {
    get<EventDetail>(`/events/${id}`).then(setEvent).catch((e) => setNotice({ color: "red", text: failure(e).message }));
  }, [id]);
  useEffect(() => {
    key.current = null; // a new selection is a new hold request
  }, [selected, coupon]);

  const look = (seatId: number, label: string): Look => {
    if (selected.includes(label)) return "selected";
    const s = map?.seats[seatId];
    if (s?.state === "SOLD") return "sold";
    if (s?.state === "HELD" && s.holdExpiresAt && new Date(s.holdExpiresAt).getTime() > now) return "held";
    return "free";
  };
  const toggle = (label: string) => setSelected((sel) => (sel.includes(label) ? sel.filter((l) => l !== label) : [...sel, label]));

  const hold = async () => {
    key.current ??= crypto.randomUUID();
    setBusy(true);
    setNotice(null);
    try {
      const b = await post<Booking>(`/events/${id}/holds`, { seats: selected, coupon: coupon || null }, { "Idempotency-Key": key.current });
      router.push(`/bookings/${b.id}`);
    } catch (e) {
      const f = failure(e);
      if (f.status === 409 && f.details?.taken) {
        setSelected((sel) => sel.filter((l) => !f.details.taken.includes(l)));
        setNotice({ color: "orange", text: `${f.details.taken.join(", ")} already taken. The rest of your selection is kept.` });
        reload();
      } else if (f.details?.violations) {
        setNotice({ color: "red", text: f.details.violations.map((v: { message: string }) => v.message).join(". ") + "." });
      } else setNotice({ color: "red", text: f.message });
      setBusy(false);
    }
  };

  if (!event || !map) {
    if (error) return <Alert color="red" title="Could not load the seat map">{error} <Button size="xs" onClick={reload}>Try again</Button></Alert>;
    return <Loader aria-label="Loading seat map" />;
  }

  const price = new Map(event.sections.map((s) => [s.id, s.price]));
  const freeIn = (sectionId: number) =>
    event.rows.filter((r) => r.sectionId === sectionId).flatMap((r) => r.seats).filter((s) => look(s.id, s.label) === "free").length;
  const total = selected.reduce((sum, l) => {
    const row = event.rows.find((r) => r.seats.some((s) => s.label === l));
    return sum + (row ? price.get(row.sectionId)! : 0);
  }, 0);

  return (
    <Stack pb={140}>
      <div>
        <Title order={1} size="h2">{event.name}</Title>
        <Text c="dimmed" size="sm">{when(event.startsAt)} · up to {event.maxSeats} seats per booking · held {event.holdMinutes} minutes</Text>
      </div>

      <Group gap="xs" aria-live="polite">
        <Badge color={conn === "live" ? "teal" : "orange"} variant="light">
          {conn === "live" ? "● Live" : conn === "connecting" ? "Connecting…" : "Reconnecting… the map will catch up"}
        </Badge>
        <Legend />
      </Group>

      {/* Sections first, with price and seats left, so a phone user can jump straight to a price */}
      <Group gap="xs">
        {event.sections.map((s) => (
          <Button key={s.id} variant="light" size="compact-sm" component="a" href={`#section-${s.id}`}>
            {s.name} · {bdt(s.price)} · {freeIn(s.id)} free
          </Button>
        ))}
      </Group>

      {notice && <Alert color={notice.color} role="alert" withCloseButton onClose={() => setNotice(null)}>{notice.text}</Alert>}

      <Paper withBorder p="xs" ta="center" c="dimmed" fw={600}>STAGE</Paper>

      {event.sections.map((section) => (
        <Card key={section.id} withBorder padding="sm" id={`section-${section.id}`}>
          <Text fw={700} mb="xs">{section.name} <Text span c="dimmed" fw={400}>{bdt(section.price)}</Text></Text>
          <ScrollArea type="auto" offsetScrollbars>
            <Stack gap={6} align="center" miw="max-content">
              {event.rows.filter((r) => r.sectionId === section.id).map((row) => (
                <Group key={row.id} gap={4} wrap="nowrap" role="group" aria-label={`Row ${row.label}`}>
                  <Text w={20} size="sm" fw={600} aria-hidden>{row.label}</Text>
                  {row.seats.map((s) => (
                    <SeatButton key={s.id} label={s.label} number={s.number} price={bdt(section.price)} look={look(s.id, s.label)} onToggle={() => toggle(s.label)} />
                  ))}
                </Group>
              ))}
            </Stack>
          </ScrollArea>
        </Card>
      ))}

      <Box pos="fixed" bottom={0} left={0} right={0} p="sm" style={{ background: "var(--mantine-color-body)", borderTop: "1px solid var(--mantine-color-default-border)", zIndex: 10 }}>
        <Stack gap={6} maw={900} mx="auto">
          <Text size="sm" aria-live="polite">
            {selected.length ? `${selected.join(", ")} · ${bdt(total)} before discounts and fees` : "Tap seats to select them."}
          </Text>
          <Group gap="xs" wrap="nowrap">
            <TextInput aria-label="Coupon code" placeholder="Coupon" value={coupon} onChange={(e) => setCoupon(e.currentTarget.value)} style={{ flex: 1 }} maw={180} />
            <Button onClick={hold} loading={busy} disabled={!selected.length} style={{ flex: 1 }}>
              Hold {selected.length || ""} seat{selected.length === 1 ? "" : "s"}
            </Button>
          </Group>
        </Stack>
      </Box>
    </Stack>
  );
}

function Legend() {
  const items: [Look, string][] = [["free", "Available"], ["selected", "Selected"], ["held", "On hold"], ["sold", "Sold"]];
  return (
    <Group gap="sm">
      {items.map(([l, text]) => (
        <Group key={l} gap={4}>
          <Swatch look={l} />
          <Text size="xs">{text}</Text>
        </Group>
      ))}
    </Group>
  );
}
