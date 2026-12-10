import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const check = (source, pattern, description) => {
  if (!pattern.test(source)) throw new Error('ZONYX release blocked: ' + description);
};
const admin = read('src/pages/AdminDashboard.tsx');
check(admin, /<AccountModeGuard\s+mode="admin"/, 'admin access check is missing');
check(admin, /<TabsTrigger\s+value="payments"[^>]*aria-label="ZONYX Pay"/, 'admin processor tab is missing');
check(admin, /<TabsContent\s+value="payments">\s*<PaymentRuntimeTab\s*\/>/, 'admin processor panel is not mounted');
const panel = read('src/components/admin/PaymentRuntimeTab.tsx');
check(panel, /invoke\("admin-payment-runtime"/, 'processor controls do not use the admin server endpoint');
check(panel, /<AlertDialog\s+open=\{confirm\}/, 'processor changes lack the confirmation dialog');
const booking = read('src/pages/Booking.tsx');
check(booking, /guestMode\s*&&\s*<GuestCheckoutDetails/, 'guest booking form is missing');
check(booking, /guestMode\s*\?\s*await saveGuestDetails/, 'guest checkout is not wired to driver details');
const paymentEntry = read('src/pages/PaymentCheckout.tsx');
check(paymentEntry, /export\s*\{\s*default\s*\}\s*from\s*["']\.\/PayPalCheckout["']/, 'PayPal card checkout no longer shares one route for guests and signed-in customers');
if (/depositPhase|Authorize security deposit/i.test(paymentEntry)) {
  throw new Error('ZONYX release blocked: a separate PayPal deposit screen is wired to the payment entry');
}
const cardCheckout = read('src/pages/PayPalCheckout.tsx');
check(cardCheckout, /action:\s*"capture"[\s\S]*?await finishDeposit\(rentalPaymentId/, 'rental capture is not followed by the automatic deposit attempt');
check(cardCheckout, /action:\s*"deposit-auto-authorize"[\s\S]*?action:\s*"status"/, 'automatic deposit is not reconciled with the payment receipt');
check(read('src/lib/payments.ts'), /function selectRentalCheckoutProvider[\s\S]*?invoke\("payment-routing"/, 'checkout no longer follows the active server processor');
if (process.env.VERCEL_ENV === 'production' && process.env.VITE_GUEST_CHECKOUT_ENABLED !== 'true') {
  throw new Error('ZONYX release blocked: production guest checkout is disabled');
}
console.log('ZONYX release gate passed: admin processor controls, guest booking, and server routing.');
