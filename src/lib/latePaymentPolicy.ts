/** Late fee totals in cents; elapsed time is measured from the immutable original due instant. */
export const LATE_PAYMENT_TIERS = [
  { afterHours: 24, totalCents: 7500 },
  { afterHours: 72, totalCents: 12500 },
  { afterHours: 168, totalCents: 17500 },
  { afterHours: 336, totalCents: 25000 },
] as const;

export const LATE_PAYMENT_FEE_CLAUSE = `Late Payment Fee Schedule: The first twenty-four (24) hours after the original Payment Due Date are a grace period with no late fee. If the outstanding rental-period payment remains unpaid, the total applicable late fee is USD $75.00 after twenty-four (24) hours, USD $125.00 after seventy-two (72) hours, USD $175.00 after seven (7) days, and USD $250.00 after fourteen (14) days. Each tier replaces the previous tier; these amounts are total fees, never additional or cumulative charges. For a date-only deadline, payment is due at the end of that date in America/New_York; the grace period begins at midnight starting the following date. All thresholds are measured from the original Payment Due Date, not from a reminder, retry, partial payment, or previous fee assessment. Partial payments do not restart the clock. Once the outstanding rental-period payment is paid in full, the applicable late fee is fixed at the tier reached at the verified payment time and will not increase further. No late fee accrues on an unpaid late fee. Any late fee already paid is credited against the single applicable total, and the same fee must never be collected twice.`;

export function latePaymentFeeCents(originalDueAt: string, asOf: string, paidInFullAt?: string | null): number {
  const due = Date.parse(originalDueAt), now = Date.parse(asOf);
  const paid = paidInFullAt == null ? null : Date.parse(paidInFullAt);
  if (!Number.isFinite(due) || !Number.isFinite(now) || (paid !== null && !Number.isFinite(paid))) {
    throw new Error('Valid original due, calculation, and settlement timestamps are required.');
  }
  const elapsed = (Math.min(now, paid ?? now) - due) / 3_600_000;
  let total = 0;
  // "After" is strictly greater: exactly 24 hours is still inside the grace period.
  for (const tier of LATE_PAYMENT_TIERS) if (elapsed > tier.afterHours) total = tier.totalCents;
  return total;
}

export function rentalPaymentBalance(input: {
  principalCents: number; principalPaidCents: number; lateFeePaidCents: number;
  originalDueAt: string; asOf: string; paidInFullAt?: string | null;
}) {
  for (const n of [input.principalCents, input.principalPaidCents, input.lateFeePaidCents]) {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('Amounts must be nonnegative integer cents.');
  }
  if (input.principalPaidCents > input.principalCents) throw new Error('Principal allocation exceeds the payment.');
  if (input.principalPaidCents === input.principalCents && !input.paidInFullAt) throw new Error('Verified full-payment timestamp required.');
  if (input.paidInFullAt && input.principalPaidCents !== input.principalCents) throw new Error('Full-payment timestamp conflicts with outstanding principal.');
  const lateFeeCents = latePaymentFeeCents(input.originalDueAt, input.asOf, input.paidInFullAt);
  const principalOutstandingCents = input.principalCents - input.principalPaidCents;
  const lateFeeOutstandingCents = Math.max(0, lateFeeCents - input.lateFeePaidCents);
  return { principalCents: input.principalCents, principalOutstandingCents, lateFeeCents,
    lateFeePaidCents: input.lateFeePaidCents, lateFeeOutstandingCents,
    outstandingCents: principalOutstandingCents + lateFeeOutstandingCents };
}

