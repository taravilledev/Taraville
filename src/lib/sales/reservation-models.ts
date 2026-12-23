import { z } from "zod";

const cents = z.string().regex(/^\d+$/);
// summary and booking_contract_id are the current ones (ADR 0087, from 20261218100000): they match the plot and price now.
export const reservationSchema = z.object({ active: z.boolean(), options: z.object({ id: z.uuid(), label: z.string() }).array(),
  summary: z.object({ id: z.uuid(), number: z.string(), development: z.string(), plot: z.string(), total_cents: cents, booking_cents: cents.nullable(),
    down_count: z.number().int().nullish(), contract_cents: cents.nullish(), contract_date: z.iso.date().nullish() }).nullable(),
  /** The latest booking summary as printed, current or not: a new one starts from it. */
  last_summary: z.record(z.string(), z.unknown()).nullish(),
  booking_contract_id: z.uuid().nullable(), is_taken: z.boolean(),
  booking_invoice: z.object({ document_id: z.uuid(), number: z.string(), due_date: z.iso.date(), outstanding_cents: cents, can_cancel: z.boolean() }).nullish(),
  booking_received_cents: cents, is_finished: z.boolean().default(false) });
export type Reservation = z.infer<typeof reservationSchema>;
/** A reservation contract needs an agreed booking amount. */
export const isBookingDue = (reservation: Reservation | null) => BigInt(reservation?.summary?.booking_cents ?? "0") > BigInt(0);
/** The sale contract waits for the booking money in full, net of refunds. */
export const isBookingPaid = (reservation: Reservation | null) => isBookingDue(reservation)
  && BigInt(reservation?.booking_received_cents ?? "0") >= BigInt(reservation?.summary?.booking_cents ?? "0");
