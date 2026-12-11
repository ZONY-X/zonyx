import assert from 'node:assert/strict';
import {currentAgreementText} from './operativeAgreement';
import type {ExecutedRentalAgreement} from './executedRentalAgreement';
const legal='PRIMARY INSURANCE — FLORIDA RENTALS\n\nExact accepted legal wording remains unchanged.\n\n1. EXISTING CONTRACT\n\nRecorded contractual terms.';
const accepted='ZONYX TRIP RENTAL AGREEMENT\n\nTRIP & FINANCIAL SUMMARY\n\nGuest: Synthetic Driver\nVehicle: Tesla Model 3\nMileage: Recorded allowance\nPickup: 2026-09-21\n\nThe information above forms part of this Agreement.\n\n⸻\n\n'+legal+'\n\nELECTRONIC ACCEPTANCE RECORD\n\nOriginal evidence.';
const a={reservation_number:'SYNTHETIC',rendered_text:'Original accepted text with $1,537.00.',original_document_hash:'original-hash',current_revision:{revision_number:4,operative_state:{}},operative_renewal:{extension_start_date:'2026-10-21',return_date:'2027-01-21',return_time:'10:00',original_start_date:'2026-09-21',original_end_date:'2026-10-21',original_amount_cents:153700,currency:'usd',source_revision_id:'revision',source_revision_hash:'source-hash',accepted_renewal:{id:'acceptance',version:'1.6',accepted_at:'2026-10-16T18:37:45Z',document_hash:'accepted-hash',rendered_text:accepted,consent_text:'Exact original consent.'},periods:[{period_start:'2026-10-21',period_end:'2026-11-21',amount_cents:158400,currency:'usd',payment_status:'paid',paid_at:'2026-10-16T18:37:48Z',verified_square_payment_id:'verified-payment'},{period_start:'2026-11-21',period_end:'2026-12-21',amount_cents:158400,currency:'usd',payment_status:'scheduled',paid_at:null,verified_square_payment_id:null}]}} as unknown as ExecutedRentalAgreement;
const before=JSON.stringify(a),text=currentAgreementText(a);
assert.ok(text.includes('October 21, 2026 – January 21, 2027'));assert.ok(text.includes('Verified renewal payment: $1,584.00 USD'));assert.ok(text.includes('Payment covers: October 21, 2026 – November 21, 2026'));assert.ok(text.includes('Scheduled — not paid'));assert.ok(text.indexOf('Initial rental period: 2026-09-21 – 2026-10-21: $1,537.00 USD')<text.indexOf('October 21, 2026 – November 21, 2026 |'));assert.ok(text.includes('Historical original booking total: $1,537.00 USD'));assert.ok(text.includes(legal));assert.ok(text.includes('Guest: Synthetic Driver'));assert.ok(text.includes('Mileage: Recorded allowance'));assert.ok(!text.includes('Pickup: 2026-09-21'));assert.ok(text.includes('No separate start time is recorded'));assert.equal(JSON.stringify(a),before);
assert.equal(currentAgreementText({...a,operative_renewal:null}),a.rendered_text);

const originalHeading='Rental Charges — Existing Renewal Periods:';
const projectedHeading='Rental Charges — Initial Rental and Renewal Periods:';
const renewalRows=[
 '2031-06-10 – 2031-07-10: $284.50 EUR · Original payment due date: 2031-06-03',
 '2031-07-10 – 2031-08-10: $399.00 EUR · Original payment due date: 2031-07-03',
];
const consolidated={
 ...a,operative_renewal:null,
 trip_financial_summary:{start_date:'2031-05-10',end_date:'2031-06-10',final_total_cents:28750,currency:'eur',original_payment_due_date:'2031-05-08'},
 rendered_text:['TITLE','','TRIP & FINANCIAL SUMMARY','',originalHeading,...renewalRows,'','The information above forms part of this Agreement.','','Exact authenticated acceptance evidence.','',''+legal].join('\n'),
};
const updated=currentAgreementText(consolidated);
const inserted='Initial rental period: 2031-05-10 – 2031-06-10: €287.50 EUR · Original payment due date: 2031-05-08';
assert.equal(updated,consolidated.rendered_text.replace(originalHeading,projectedHeading+'\n'+inserted));
assert.equal(currentAgreementText({...consolidated,rendered_text:updated}),updated); // no double insertion
assert.ok(currentAgreementText({...consolidated,trip_financial_summary:{...consolidated.trip_financial_summary,original_payment_due_date:'2031-02-31'}}).includes('Original payment due date: Not separately recorded'));
assert.equal(currentAgreementText({...consolidated,trip_financial_summary:{...consolidated.trip_financial_summary,end_date:'2031-07-10'}}),consolidated.rendered_text); // don't invent an overlapping period
assert.equal(currentAgreementText({...consolidated,rendered_text:legal}),legal); // leave original accepted documents alone
console.log('Operative dates, individual payment coverage, historical separation, exact accepted clauses and immutable inputs verified.');
