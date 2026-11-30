import { RENTAL_AGREEMENT_V1_7, renderRentalAgreementV1_7 } from './rentalAgreementV1_7.ts';
export { RENTAL_AGREEMENT_TITLE, RENEWAL_PAYMENT_POLICY_CLAUSE, EARLY_TERMINATION_CLAUSE, FLORIDA_PRIMARY_INSURANCE_HEADING, FLORIDA_PRIMARY_INSURANCE_STATUTORY_TEXT } from './rentalAgreementV1_7.ts';
export type { RentalAgreementRenderValues } from './rentalAgreementV1_7.ts';
export const RENTAL_AGREEMENT_VERSION = '1.8';
export const RENTAL_AGREEMENT_MASTER_ID = 'a6c49a21-72e1-45bb-bb20-dce769685f29';
export const RENTAL_AGREEMENT_EFFECTIVE_AT = '2026-11-30T19:50:07Z';
export const VIOLATION_FEE_POLICY = String.raw`For unauthorized driver violations under Section 4 or material misrepresentation or prohibited straw rentals under Section 5, ZONYX may assess a violation fee of up to USD $400 per reservation, determined on a case-by-case basis at ZONYX’s reasonable discretion according to the nature, severity, duration, and circumstances of the violation, subject to applicable law. This fee does not limit Guest’s liability for separately recoverable damages, losses, reasonable administrative or recovery expenses, or other authorized charges. All or part of the security deposit may be applied to amounts lawfully owed, with any remaining balance released or refunded following reconciliation. No duplicate recovery is permitted.`;
const anchor = 'Authorization of one driver does not constitute authorization of any other person.';
function addPolicy(text:string) {
 if(text.split(anchor).length !== 2) throw new Error('Violation policy insertion source mismatch.');
 return text.replace(anchor,anchor+'\n\n'+VIOLATION_FEE_POLICY);
}
export const RENTAL_AGREEMENT_V1_8 = addPolicy(RENTAL_AGREEMENT_V1_7);
export function renderRentalAgreementV1_8(values: Parameters<typeof renderRentalAgreementV1_7>[0]) {
 return addPolicy(renderRentalAgreementV1_7(values))
 .replaceAll('e012ed57-f757-4a0f-aa31-586285166ba7',RENTAL_AGREEMENT_MASTER_ID)
 .replaceAll('2026-11-28T18:21:11Z',RENTAL_AGREEMENT_EFFECTIVE_AT)
 .replaceAll('Version 1.7','Version 1.8')
 .replaceAll('Agreement Version: 1.7','Agreement Version: 1.8');
}
