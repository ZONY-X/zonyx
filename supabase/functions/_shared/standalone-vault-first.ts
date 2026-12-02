import {PayPalClient} from './paypal-client.ts';
import {PaymentError} from './payment-policy.ts';
import {standaloneService,hashLinkToken,supabaseLinkStore} from './standalone-paypal-link.ts';
export const VAULT_CONSENT_TEXT='I authorize ZONYX to save this PayPal payment method for this rental and to charge documented, contractually authorized expenses such as additional mileage, tolls, late returns, fuel or charging, and documented damages.';
const categories=['administrative_fee','charging_energy','cleaning','damage','excess_mileage','late_return','other','parking_tickets_violations','tolls'];
const termsVersion='paypal-vault-v1';
const err=(message:string)=>new PaymentError(409,message);
export function standaloneVaultFirst(db:any,env:(n:string)=>string|undefined,provider:()=>PayPalClient,paymentId:string){
 const store=supabaseLinkStore(db);
 const scoped={...store,byToken:async(hash:string)=>{const p=await store.byToken(hash);return p?.id===paymentId?p:null;},byId:async(id:string)=>id===paymentId?store.byId(id):null};
 const rpc=async(name:string,args:Record<string,unknown>)=>{const r=await db.rpc(name,args);if(r.error)throw err('Saved payment method requires reconciliation.');return r.data;};
 const one=async(table:string,column:string,id:string)=>{const r=await db.from(table).select('*').eq(column,id).maybeSingle();if(r.error)throw err('Saved payment record unavailable.');return r.data;};
 const enabled=()=>env('PAYPAL_VAULT_ENABLED')==='true'&&env('PAYPAL_VAULT_LIVE_ENABLED')==='true';
 const saved=async(strict=true)=>{
  const p=await store.byId(paymentId);if(!p)throw err('Existing payment unavailable.');
  const q=await one('standalone_upgrade_quotes','id',p.quote_id),b=await one('bookings','id',q.source_booking_id);
  if(q.guest_profile_id!==b?.renter_profile_id)throw err('Customer ownership changed.');
  const r=await one('paypal_vault_requests','standalone_payment_id',paymentId);
  if(!r?.payment_source_id)return null;
  const s=await one('paypal_payment_sources','id',r.payment_source_id);
  const c=await db.from('paypal_payment_consents').select('id').eq('payment_source_id',s?.id).eq('profile_id',b.renter_profile_id).eq('booking_id',b.id).eq('scope','after_trip_charges').eq('consent_text_hash',r.consent_text_hash).is('revoked_at',null).limit(1).maybeSingle();
  if(!s||s.profile_id!==b.renter_profile_id||s.environment!==p.environment||s.status!=='active'||c.error||!c.data){if(strict)throw err('Saved payment consent is unavailable or revoked.');return null;}
  return s;
 };
 // Reuse the existing protected create/capture/reconciliation lifecycle. Only the
 // order's card source changes to the already-saved, consented vault identifier.
 const experienceContext=()=>{
  const base=env('STANDALONE_CARD_RETURN_URL');
  if(!base)throw new PaymentError(503,'Card authentication return URL is unavailable.');
  const url=new URL(base);
  if(url.protocol!=='https:'||url.hostname!=='www.gozonyx.com'||url.pathname!=='/model3-period-payment.html'||url.search||url.hash)throw new PaymentError(503,'Card authentication return URL is invalid.');
  return {return_url:base+'?card-auth=complete',cancel_url:base+'?card-auth=cancel'};
 };
 const wrappedProvider=()=>{
  const client=provider();
  return {
   environment:client.environment,browserClientToken:()=>client.browserClientToken(),getOrder:(id:string)=>client.getOrder(id),captureOrder:async(id:string,key:string)=>{await client.captureOrder(id,key);return client.getOrder(id)},verifyWebhook:(...args:Parameters<PayPalClient['verifyWebhook']>)=>client.verifyWebhook(...args),
   createOrder:async(body:any,key:string)=>{const source=await saved();if(!source)throw err('Save the payment method before starting the payment.');return client.createOrder({...body,payment_source:{card:{vault_id:source.vault_token,experience_context:experienceContext(),stored_credential:{payment_initiator:'CUSTOMER',usage:'SUBSEQUENT',payment_type:'UNSCHEDULED'},attributes:{verification:{method:'SCA_ALWAYS'}}}}},key);},
  };
 };
 const core=standaloneService(scoped,env,wrappedProvider);
 return {async action(input:Record<string,unknown>){
  if(typeof input.token!=='string'||!/^[a-f0-9]{64}$/.test(input.token))throw new PaymentError(400,'Invalid payment link.');
  const p=await scoped.byToken(await hashLinkToken(input.token));if(!p||!p.enabled)throw new PaymentError(404,'Payment link unavailable.');
  if(input.action==='details'||input.action==='status'){
   const result=await core.action(input);return {...result,vaultFirst:true,vaultEnabled:enabled(),vaultConsentText:VAULT_CONSENT_TEXT,vaultSaved:!!await saved(false)};
  }
  if(!enabled())throw new PaymentError(503,'Existing LIVE PayPal vault capability is not enabled.');
  if(input.action==='vault-setup'){
   if(Object.keys(input).some(k=>!['action','token','agreementAccepted','agreementHash','storageConsent','attemptId'].includes(k))||input.storageConsent!==true||input.agreementAccepted!==true||typeof input.agreementHash!=='string')throw new PaymentError(400,'Rental agreement and saved payment consent are required.');
   if(await saved())return {vaultSaved:true};
   const consentHash=await hashLinkToken(`${termsVersion}|after_trip_charges|${categories.join(',')}|${VAULT_CONSENT_TEXT}`);
   let r=await rpc('claim_standalone_vault_setup',{_id:p.id,_agreement_hash:input.agreementHash,_terms_version:termsVersion,_consent_hash:consentHash});
   if(r.payment_source_id){await saved();return {vaultSaved:true};}
   const paypal=provider();
   if(paypal.environment!==p.environment)throw err('Payment environment mismatch.');
   if(typeof input.attemptId!=='string'||!/^[a-f0-9-]{36}$/.test(input.attemptId))throw new PaymentError(400,'Checkout attempt identity required.');
   let status='CREATED';
   if(!r.setup_token.startsWith('standalone_')){
    const canonical=await paypal.request<any>(`/v3/vault/setup-tokens/${encodeURIComponent(r.setup_token)}`);
    if(canonical.id!==r.setup_token)throw err('Provider setup identity mismatch.');
    status=canonical.status;
    if(status==='APPROVED'){const auth=canonical.payment_source?.card?.authentication_result?.three_d_secure;if(auth&&['Y','A'].includes(auth.authentication_status)&&auth.enrollment_status==='Y')return {vaultSetupToken:r.setup_token,setupAlreadyApproved:true};status='APPROVED_AUTHENTICATION_FAILED';}
    if(!['CREATED','PAYER_ACTION_REQUIRED','APPROVAL_PENDING','EXPIRED','VOIDED','APPROVED_AUTHENTICATION_FAILED'].includes(status))throw err('Provider setup state requires reconciliation.');
   }
   r=await rpc('claim_standalone_vault_retry',{_id:p.id,_previous_token:r.setup_token,_provider_status:status,_attempt_id:input.attemptId});
   if(r.payment_source_id){await saved();return {vaultSaved:true};}
   if(!r.setup_token.startsWith('standalone_'))return {vaultSetupToken:r.setup_token};
   const token=await paypal.createVaultSetupToken({...(r.customer_reference?{customer:{id:r.customer_reference}}:{}),payment_source:{card:{verification_method:'SCA_ALWAYS',usage_type:'MERCHANT',experience_context:experienceContext()}}},r.setup_request_id);
   if(!token.id)throw err('PayPal did not return a setup token.');
   await rpc('attach_standalone_vault_retry',{_id:p.id,_setup_request_id:r.setup_request_id,_setup_token:token.id});return {vaultSetupToken:token.id};
  }
  if(input.action==='vault-store'){
   if(Object.keys(input).some(k=>!['action','token','setupToken'].includes(k))||typeof input.setupToken!=='string')throw new PaymentError(400,'Invalid saved payment request.');
   const r=await one('paypal_vault_requests','standalone_payment_id',p.id);
   if(!r||r.setup_token!==input.setupToken)throw err('Setup token does not belong to this checkout.');
   if(r.payment_source_id){await saved();return {vaultSaved:true};}
   const paypal=provider();
   const canonical=await paypal.request<any>(`/v3/vault/setup-tokens/${encodeURIComponent(r.setup_token)}`);
   if(canonical.id!==r.setup_token||canonical.status!=='APPROVED')throw err('PayPal card setup has not been approved.');
   const auth=canonical.payment_source?.card?.authentication_result?.three_d_secure;
   if(!auth||!['Y','A'].includes(auth.authentication_status)||auth.enrollment_status!=='Y')throw err('Saved card authentication was unsuccessful. Retry with the same or another card.');
   const token=await paypal.exchangeVaultSetupToken(r.setup_token,r.request_id);
   if(!token.id||!token.customer?.id)throw err('PayPal saved payment method could not be verified.');
   await rpc('persist_standalone_vault_source',{_id:p.id,_setup_token:r.setup_token,_vault_token:token.id,_customer_reference:token.customer.id});
   await saved();return {vaultSaved:true};
  }
  if(input.action==='create'||input.action==='capture'){
   if(!await saved())throw err('Save the payment method and its consent before paying.');
  }
  return core.action(input);
 },webhook:core.webhook};
}
