import { RENTAL_AGREEMENT_V1_6, RENEWAL_PAYMENT_POLICY_CLAUSE as PREVIOUS_POLICY, renderRentalAgreementV1_6 } from './rentalAgreementV1_6.ts';
import { LATE_PAYMENT_FEE_CLAUSE } from './latePaymentPolicy.ts';
export const RENTAL_AGREEMENT_VERSION = '1.7';
export const RENTAL_AGREEMENT_MASTER_ID = 'e012ed57-f757-4a0f-aa31-586285166ba7';
export const RENTAL_AGREEMENT_EFFECTIVE_AT = '2026-11-28T18:21:11Z';
export { RENTAL_AGREEMENT_TITLE, FLORIDA_PRIMARY_INSURANCE_HEADING, FLORIDA_PRIMARY_INSURANCE_STATUTORY_TEXT, EARLY_TERMINATION_CLAUSE } from './rentalAgreementV1_6.ts';
export type { RentalAgreementRenderValues } from './rentalAgreementV1_6.ts';
const oldFee = 'Late Payment Fee: If the renewal payment remains unpaid after the grace period expires, ZONYX may assess a late payment fee of seventy-five US dollars (USD $75.00) for that renewal period.';
if (PREVIOUS_POLICY.split(oldFee).length !== 2) throw new Error('Late payment clause source mismatch.');
export const RENEWAL_PAYMENT_POLICY_CLAUSE = PREVIOUS_POLICY.replace(oldFee,LATE_PAYMENT_FEE_CLAUSE);
export const RENTAL_AGREEMENT_V1_7 = RENTAL_AGREEMENT_V1_6.replace(PREVIOUS_POLICY,RENEWAL_PAYMENT_POLICY_CLAUSE);
export function renderRentalAgreementV1_7(values: Parameters<typeof renderRentalAgreementV1_6>[0]) {
  return renderRentalAgreementV1_6(values)
    .replace(PREVIOUS_POLICY,RENEWAL_PAYMENT_POLICY_CLAUSE)
    .replaceAll('b71d882a-4775-47b5-9be5-61b205a01506',RENTAL_AGREEMENT_MASTER_ID)
    .replaceAll('2026-10-15T20:02:30Z',RENTAL_AGREEMENT_EFFECTIVE_AT)
    .replaceAll('Version 1.6','Version 1.7')
    .replaceAll('Agreement Version: 1.6','Agreement Version: 1.7');
}

