// Must match the backend responses. Money is integer poisha.
export type Role = "CUSTOMER" | "ORGANIZER";
export type User = { id: number; email: string; name: string; role: Role };
export type BookingStatus = "HELD" | "PAID" | "EXPIRED" | "REFUND_DUE" | "AMOUNT_MISMATCH" | "CANCELLED";

export type ApiEnvelope<T> = { success: boolean; message: string; meta: unknown; result: T };

export type Seat = { id: number; number: number; label: string };
export type EventDetail = {
  id: number;
  name: string;
  startsAt: string;
  holdMinutes: number;
  maxSeats: number;
  sections: { id: number; name: string; price: number; sort: number }[];
  rows: { id: number; sectionId: number; label: string; sort: number; seats: Seat[] }[];
};

export type SeatState = "FREE" | "HELD" | "SOLD";
export type SeatStatus = { id: number; state: SeatState; holdExpiresAt: string | null };
export type SeatMapData = { seq: number; serverNow: string; seats: SeatStatus[] };

export type Price = {
  gross: number;
  earlyBird: number;
  subtotal: number;
  discount: number;
  discountCode: string | null;
  serviceFee: number;
  vat: number;
  payable: number;
};
export type Booking = Price & {
  id: number;
  status: BookingStatus;
  heldAt: string;
  expiresAt: string;
  paidAt: string | null;
  paymentRef: string;
  problem: string | null;
  serverNow: string;
  event: { id: number; name: string; startsAt: string };
  seats: { id: number; label: string; section: string; price: number; earlyBird: number; net: number; active: boolean; cancelledAt: string | null; refund: number; ticket: string | null }[];
};
export type BookingSummary = { id: number; status: BookingStatus; payable: number; heldAt: string; event: { name: string } };
