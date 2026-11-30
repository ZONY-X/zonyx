import { TERMS_OF_SERVICE_VERSION, TERMS_OF_SERVICE_V2_2 } from '../../../src/lib/termsOfServiceV2_2.ts';
import { bookingTestMode } from "../_shared/booking-test-mode.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { calculateAuthorizationHold } from "../../../src/lib/authorizationHold.ts";
import {
  RENTAL_AGREEMENT_EFFECTIVE_AT,
  RENTAL_AGREEMENT_MASTER_ID,
  RENTAL_AGREEMENT_TITLE,
  RENTAL_AGREEMENT_V1_8,
  RENTAL_AGREEMENT_VERSION,
  renderRentalAgreementV1_8,
} from "../../../src/lib/rentalAgreementV1_8.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const FSD_ADDON_CENTS = 17500;
const DIGITAL_KEY_ADDON_CENTS = 15000;
const AIRPORT_DELIVERY_ADDON_CENTS = 12000;
const CUSTOM_DESTINATION_ADDON_CENTS = 12000;
const TAX_RATE = 0.08;
const MINIMUM_TOTAL_CENTS = 50;

type AddOns = { fsd?: boolean; digitalKey?: boolean; airportDelivery?: boolean; customDestination?: boolean };
type PrepareInput = {
  action: "prepare";
  idempotencyKey: string;
  vehicleId: string;
  startDate: string;
  endDate: string;
  pickupTime: string;
  dropoffTime: string;
  pickupLocation: string;
  dropoffLocation: string;
  promoCode?: string;
  internalBookingCode?: string;
  reservationContextId?: string;
  addOns?: AddOns;
};
type AcceptInput = { action: "accept"; agreementId: string; documentHash: string; termsAccepted: boolean; rentalAgreementAccepted: boolean };

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const money = (cents: number, currency = "usd") => new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: currency.toUpperCase(),
}).format(cents / 100);
const dateTime = (date: string, time: string, location: string) => `${date} / ${time.slice(0, 5)} / ${location}`;

serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed." });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const authorization = request.headers.get("authorization") || "";
    if (!supabaseUrl || !anonKey || !serviceKey) return json(500, { error: "Server configuration is incomplete." });
    if (!authorization) return json(401, { error: "Authentication required." });

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const serviceClient = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: userData, error: userError } = await userClient.auth.getUser(authorization.replace(/^Bearer\s+/i, ""));
    if (userError || !userData.user) return json(401, { error: "Invalid auth session." });

    if (userData.user.is_anonymous) {
      if (Deno.env.get("GUEST_CHECKOUT_ENABLED") !== "true") return json(403, { error: "Guest checkout is unavailable." });
      const { error } = await serviceClient.rpc("assert_guest_checkout_contact", { _user_id: userData.user.id });
      if (error) return json(409, { error: "Complete guest contact details before reviewing your agreement." });
    }

    const input = await request.json() as PrepareInput | AcceptInput;
    if (input.action === "accept") {
      const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
      const userAgent = request.headers.get("user-agent") || "";
      const { data: bookingId, error } = await serviceClient.rpc("accept_prepared_rental_agreement", {
        _agreement_id: input.agreementId,
        _document_hash: input.documentHash,
        _terms_accepted: input.termsAccepted,
        _rental_agreement_accepted: input.rentalAgreementAccepted,
        _guest_auth_user_id: userData.user.id,
        _accepted_ip: forwardedFor,
        _accepted_user_agent: userAgent,
      });
      if (error) return json(400, { error: error.message });
      return json(200, { bookingId, agreementId: input.agreementId });
    }

    if (input.action !== "prepare") return json(400, { error: "Invalid Rental Agreement action." });
    if (!input.idempotencyKey || !input.vehicleId || !input.startDate || !input.endDate || !input.pickupTime || !input.dropoffTime || !input.pickupLocation || !input.dropoffLocation) {
      return json(400, { error: "Complete booking details are required." });
    }

    const { data: profile, error: profileError } = await serviceClient.from("profiles")
      .select("id,user_id,full_name,email,is_admin,is_internal_tester").eq("user_id", userData.user.id).maybeSingle();
    if (profileError || !profile) return json(400, { error: "Guest profile not found." });
    const testMode = bookingTestMode((key) => Deno.env.get(key), input.internalBookingCode, userData.user.email ?? null, profile.is_admin === true);
    if (testMode === "invalid") return json(403, { error: "Internal booking code is invalid or unavailable for this account. No payment was started." });

    const { data: eligibility } = await userClient.rpc("get_my_driver_eligibility", { _trip_end_date: input.endDate });
    if (eligibility?.[0]?.status !== "eligible_self_attested") return json(400, { error: "Driver eligibility requirements are not met." });
    const guestLegalName = eligibility[0].legal_name?.trim();
    if (!guestLegalName) return json(400, { error: "Guest legal name is required." });

    let { data: existingPreparation } = await serviceClient.from("booking_rental_agreements")
      .select("id,proposed_booking_id,master_version,rendered_text,document_hash,trip_financial_summary,preparation_expires_at,reservation_context_id")
      .eq("guest_profile_id", profile.id).eq("idempotency_key", input.idempotencyKey).is("accepted_at", null).maybeSingle();
    if (!existingPreparation && input.reservationContextId) {
      const { data: contextPreparation } = await serviceClient.from("booking_rental_agreements")
        .select("id,proposed_booking_id,master_version,rendered_text,document_hash,trip_financial_summary,preparation_expires_at,reservation_context_id")
        .eq("guest_profile_id", profile.id).eq("reservation_context_id", input.reservationContextId).is("accepted_at", null).maybeSingle();
      existingPreparation = contextPreparation;
    }
    if (existingPreparation) {
      const snapshot=existingPreparation.trip_financial_summary as Record<string,unknown>;
      const {error:durationError}=await serviceClient.rpc("validate_vehicle_rental_duration",{_vehicle_id:input.vehicleId,_start_date:input.startDate,_pickup_time:input.pickupTime,_end_date:input.endDate,_dropoff_time:input.dropoffTime});
      if(durationError)return json(409,{error:durationError.message});
      const {data:currentVehicle}=await serviceClient.from("vehicles").select("base_daily_rate_cents").eq("id",input.vehicleId).maybeSingle();
      if((snapshot.live_reduced_amount_test === true) !== (testMode === "live_reduced") || (snapshot.internal_test === true) !== (testMode === "sandbox") || currentVehicle?.base_daily_rate_cents!==snapshot.daily_rate_cents || (input.promoCode?.trim().toUpperCase() === "ZONYX47" && Array.isArray(snapshot.add_ons) && snapshot.add_ons.some((item: {key?: string; amount_cents?: number}) => ["airport_delivery","custom_destination"].includes(item.key || "") && Number(item.amount_cents) !== 0))) existingPreparation=null;
    }
    if (
      existingPreparation
      && new Date(existingPreparation.preparation_expires_at) > new Date()
      && existingPreparation.master_version === RENTAL_AGREEMENT_VERSION
      && existingPreparation.reservation_context_id === (input.reservationContextId || null)
      && (existingPreparation.trip_financial_summary as Record<string, unknown>)?.pricing_rule_version === "started_24_hour_periods_v1"
    ) {
      return json(200, {
        agreementId: existingPreparation.id,
        proposedBookingId: existingPreparation.proposed_booking_id,
        masterVersion: existingPreparation.master_version,
        renderedText: existingPreparation.rendered_text,
        documentHash: existingPreparation.document_hash,
        summary: existingPreparation.trip_financial_summary,
      });
    }

    const { data: vehicle, error: vehicleError } = await serviceClient.from("vehicles")
      .select("id,host_profile_id,year,brand,name,vehicle_identifier,vin,base_daily_rate_cents,is_active,availability_status,mileage_calculation_method,included_mileage_allowance,additional_mile_rate_cents")
      .eq("id", input.vehicleId).eq("is_active", true).eq("availability_status", "active").maybeSingle();
    if (vehicleError || !vehicle) return json(400, { error: "Vehicle not found or inactive." });
    if (vehicle.mileage_calculation_method == null || vehicle.included_mileage_allowance == null || vehicle.additional_mile_rate_cents == null) {
      return json(400, { error: "Vehicle mileage terms are not configured." });
    }

    const { data: host } = await serviceClient.from("profiles").select("id,full_name,email").eq("id", vehicle.host_profile_id).maybeSingle();
    if (!host) return json(400, { error: "Vehicle provider not found." });

    let trustedContext: Record<string, unknown> | null = null;
    let additionalDrivers: Array<{ id: string; full_legal_name: string; approved_at: string }> = [];
    if (input.reservationContextId) {
      const { data: context, error: contextError } = await serviceClient.from("reservation_agreement_contexts").select("*").eq("id",input.reservationContextId).maybeSingle();
      if (contextError || !context) return json(400,{error:"Trusted reservation context not found."});
      if (context.status!=="active" || context.guest_profile_id!==profile.id || context.vehicle_id!==input.vehicleId || context.start_date!==input.startDate || context.end_date!==input.endDate || context.pickup_time.slice(0,5)!==input.pickupTime.slice(0,5) || context.dropoff_time.slice(0,5)!==input.dropoffTime.slice(0,5) || context.pickup_location!==input.pickupLocation || context.dropoff_location!==input.dropoffLocation) return json(400,{error:"The trusted reservation configuration does not match this booking."});
      trustedContext=context;
      const {data: drivers,error:driversError}=await serviceClient.from("reservation_additional_authorized_drivers").select("id,full_legal_name,approved_at").eq("reservation_context_id",context.id).eq("approval_status","approved").order("approved_at");
      if(driversError)return json(500,{error:"Unable to load approved Additional Authorized Drivers."});
      additionalDrivers=drivers??[];
    }

    const { data: rentalDays, error: rentalDaysError } = await serviceClient.rpc("validate_vehicle_rental_duration", {
      _vehicle_id: input.vehicleId,
      _start_date: input.startDate,
      _pickup_time: input.pickupTime,
      _end_date: input.endDate,
      _dropoff_time: input.dropoffTime,
    });
    if (rentalDaysError || !Number.isInteger(rentalDays) || rentalDays < 1) return json(400, { error: rentalDaysError?.message || "Drop-off must be after pickup." });

    const { data: available, error: availabilityError } = await userClient.rpc("check_vehicle_availability", {
      _vehicle_id: input.vehicleId, _start_date: input.startDate, _end_date: input.endDate,
      _pickup_time: input.pickupTime, _dropoff_time: input.dropoffTime,
    });
    if (availabilityError || !available) return json(409, { error: "Vehicle is not available for the selected dates." });

    let subtotalCents = vehicle.base_daily_rate_cents * rentalDays;
    let serviceFeeCents = Math.round(subtotalCents * 0.12);
    let taxesCents = Math.round(subtotalCents * TAX_RATE);
    const internalTest = testMode === "sandbox";
    const reducedAmountTest = testMode === "live_reduced";
    if (internalTest || reducedAmountTest) {
      subtotalCents = Math.max(1, Math.round(subtotalCents * 0.01));
      serviceFeeCents = 0;
      taxesCents = Math.round(subtotalCents * TAX_RATE);
    }

    const complimentaryDelivery=(input.promoCode || "").trim().toUpperCase()==="ZONYX47";
    const addOns = input.addOns || {};
    const addOnItems = [
      addOns.fsd ? { key: "fsd", label: "Full Self-Driving (FSD)", amount_cents: FSD_ADDON_CENTS } : null,
      addOns.digitalKey ? { key: "digital_key", label: "Digital Key / Tesla App Access", amount_cents: DIGITAL_KEY_ADDON_CENTS } : null,
      addOns.airportDelivery ? { key: "airport_delivery", label: "Airport Delivery", amount_cents: complimentaryDelivery ? 0 : AIRPORT_DELIVERY_ADDON_CENTS } : null,
      addOns.customDestination ? { key: "custom_destination", label: "Custom Pickup / Drop-off Destination", amount_cents: complimentaryDelivery ? 0 : CUSTOM_DESTINATION_ADDON_CENTS } : null,
    ].filter(Boolean) as { key: string; label: string; amount_cents: number }[];
    const addOnTotalCents = addOnItems.reduce((total, item) => total + item.amount_cents, 0);

    const normalizedPromoCode = (input.promoCode || "").trim().toUpperCase();
    let promoDiscountCents = 0;
    let promoCodeId: string | null = null;
    if (normalizedPromoCode) {
      const { data: promo } = await serviceClient.from("promo_codes")
        .select("id,discount_type,discount_value_cents,discount_percent,is_active,expires_at,max_uses,uses_count")
        .ilike("code", normalizedPromoCode).maybeSingle();
      const valid = promo && promo.is_active && (!promo.expires_at || new Date(promo.expires_at) > new Date()) && (promo.max_uses == null || promo.uses_count < promo.max_uses);
      if (!valid) return json(400, { error: "Invalid promo code." });
      if(normalizedPromoCode==="ZONYX47" && (promo.discount_type!=="fixed" || Number(promo.discount_value_cents)!==4700))return json(409,{error:"Introductory promotion configuration requires review."});
      promoCodeId = promo.id;
      const beforeDiscount = subtotalCents + serviceFeeCents + taxesCents + addOnTotalCents;
      promoDiscountCents = promo.discount_type === "percentage"
        ? Math.round(beforeDiscount * (Number(promo.discount_percent) || 0) / 100)
        : Number(promo.discount_value_cents) || 0;
    }

    const finalTotalCents = Math.max(MINIMUM_TOTAL_CENTS, subtotalCents + serviceFeeCents + taxesCents + addOnTotalCents - promoDiscountCents);
    const holdAmountCents = ((internalTest || reducedAmountTest) ? 1 : calculateAuthorizationHold(vehicle.name || vehicle.brand, rentalDays)) * 100;
    const agreementId = crypto.randomUUID();
    const proposedBookingId = trustedContext ? String(trustedContext.proposed_booking_id) : crypto.randomUUID();
    const { data: reservationNumber, error: reservationNumberError } = await serviceClient.rpc("generate_reservation_number");
    if (reservationNumberError || !reservationNumber) throw new Error("Unable to allocate a reservation number.");
    const mileageMethodLabels: Record<string, string> = {
      per_day_non_cumulative: "Per-day, non-cumulative",
      total_trip_cumulative: "Total-trip, cumulative",
      custom: "Custom booking-specific calculation",
    };
    let reservationSpecificProtection = null;
    if(trustedContext?.protection_provider){
      if(trustedContext.protection_provider!=="CarInsuRent" || trustedContext.protection_product!=="Rental Vehicle Excess Protection" || trustedContext.insured_primary_driver_name!==guestLegalName) return json(400,{error:"Trusted reservation protection is incomplete or does not apply to this reservation."});
      reservationSpecificProtection={provider:String(trustedContext.protection_provider),product:String(trustedContext.protection_product),insured_primary_driver:String(trustedContext.insured_primary_driver_name),policy_or_certificate_number:String(trustedContext.policy_or_certificate_number),coverage_start_at:String(trustedContext.coverage_start_at),coverage_end_at:String(trustedContext.coverage_end_at),protection_limit_cents:trustedContext.protection_limit_cents==null?null:Number(trustedContext.protection_limit_cents),rental_vehicle_excess_cents:trustedContext.rental_vehicle_excess_cents==null?null:Number(trustedContext.rental_vehicle_excess_cents),currency:String(trustedContext.protection_currency),verified_at:String(trustedContext.protection_verified_at),administrative_source:String(trustedContext.administrative_source),administrative_source_reference:trustedContext.administrative_source_reference?String(trustedContext.administrative_source_reference):null};
    }
    const primaryAuthorizedDriver={profile_id:profile.id,legal_name:guestLegalName,role:"primary" as const};
    const additionalAuthorizedDrivers=additionalDrivers.map(driver=>({record_id:driver.id,legal_name:driver.full_legal_name,role:"additional" as const,approved_at:driver.approved_at}));
    const summary = {
      agreement_version_id: RENTAL_AGREEMENT_MASTER_ID,
      agreement_version: RENTAL_AGREEMENT_VERSION,
      terms_of_service_version: TERMS_OF_SERVICE_VERSION, terms_of_service_hash: await sha256(TERMS_OF_SERVICE_V2_2),
      agreement_effective_at: RENTAL_AGREEMENT_EFFECTIVE_AT,
      guest_profile_id: profile.id,
      guest_auth_user_id: userData.user.id,
      guest_legal_name: guestLegalName,
      reservation_number: reservationNumber, vehicle_id: vehicle.id, host_profile_id: vehicle.host_profile_id,
      vehicle_identifier: vehicle.vehicle_identifier, vehicle_vin: vehicle.vin,
      start_date: input.startDate, end_date: input.endDate, pickup_time: input.pickupTime, dropoff_time: input.dropoffTime,
      pickup_location: input.pickupLocation, dropoff_location: input.dropoffLocation,
      fulfillment_method: addOns.airportDelivery ? "airport_delivery" : addOns.customDestination ? "delivery" : "pickup",
      pricing_rule_version: "started_24_hour_periods_v1",
      rental_days: rentalDays, daily_rate_cents: vehicle.base_daily_rate_cents, subtotal_cents: subtotalCents,
      service_fee_cents: serviceFeeCents, taxes_cents: taxesCents, add_ons: addOnItems, add_on_total_cents: addOnTotalCents,
      promo_code: normalizedPromoCode || null, promo_code_id: promoCodeId, promo_discount_cents: promoDiscountCents,
      final_total_cents: finalTotalCents, currency: "usd", authorization_hold_amount_cents: holdAmountCents,
      mileage_calculation_method: vehicle.mileage_calculation_method,
      included_mileage_allowance: vehicle.included_mileage_allowance,
      additional_mile_rate_cents: vehicle.additional_mile_rate_cents,
      primary_authorized_driver:primaryAuthorizedDriver,additional_authorized_drivers:additionalAuthorizedDrivers,
      damage_liability_excess:{amount_cents:50000,currency:"usd",basis:"per_covered_incident"},reservation_specific_protection:reservationSpecificProtection,
      authorized_drivers: [primaryAuthorizedDriver,...additionalAuthorizedDrivers.map(driver=>({profile_id:null,legal_name:driver.legal_name,role:"additional"}))],
      additional_booking_specific_terms: reducedAmountTest ? "Authorized LIVE reduced-amount test: real rental charge; separate $1 deposit authorization, never automatically captured." : null, internal_test: internalTest,
      live_reduced_amount_test: reducedAmountTest,
    };
    const rentalCharges = [
      `Daily rate: ${money(vehicle.base_daily_rate_cents)} × ${rentalDays} day(s)`,
      `Rental subtotal: ${money(subtotalCents)}`,
      `Service / marketplace fees: ${money(serviceFeeCents)}`,
      `Taxes: ${money(taxesCents)}`,
      `Add-ons: ${addOnItems.length ? addOnItems.map((item) => `${item.label} (${money(item.amount_cents)})`).join(", ") : "None"}`,
      `Promo / discount: ${normalizedPromoCode ? `${normalizedPromoCode} (-${money(promoDiscountCents)})` : "None"}`,
      `Final agreed rental total: ${money(finalTotalCents)} USD`,
    ].join("\n");
    const renderedText = renderRentalAgreementV1_8({
      agreementId, accountId: userData.user.id, guestProfileId: profile.id, guestLegalName, bookingId: `${reservationNumber} / ${proposedBookingId}`,
      vehicle: `${vehicle.year} / ${vehicle.brand} / ${vehicle.name} / ${vehicle.vehicle_identifier}`,
      vehicleVin: vehicle.vin,
      host: host.full_name || host.email,
      pickup: dateTime(input.startDate, input.pickupTime, input.pickupLocation),
      scheduledReturn: dateTime(input.endDate, input.dropoffTime, input.dropoffLocation),
      rentalCharges, securityDepositAuthorizationHold: `${money(holdAmountCents)} USD`,
      mileage: `${mileageMethodLabels[vehicle.mileage_calculation_method] || vehicle.mileage_calculation_method}; ${vehicle.included_mileage_allowance} included mile(s) ${vehicle.mileage_calculation_method === "per_day_non_cumulative" ? "per day" : "per trip"}`,
      additionalMileage: `${money(vehicle.additional_mile_rate_cents)} per additional mile`,
      primaryAuthorizedDriver:guestLegalName,additionalAuthorizedDrivers:additionalAuthorizedDrivers.map(driver=>driver.legal_name),reservationSpecificProtection:reservationSpecificProtection?"CarInsuRent Rental Vehicle Excess Protection":"None",additionalBookingSpecificTerms: "None",
    });
    const documentHash = await sha256(renderedText);
    const masterHash = await sha256(RENTAL_AGREEMENT_V1_8);

    const { error: masterError } = await serviceClient.from("rental_agreement_versions").insert({
      id: RENTAL_AGREEMENT_MASTER_ID, version: RENTAL_AGREEMENT_VERSION, title: RENTAL_AGREEMENT_TITLE,
      canonical_body: RENTAL_AGREEMENT_V1_8, content_hash: masterHash,
      effective_at: RENTAL_AGREEMENT_EFFECTIVE_AT, status: "published",
    });
    if (masterError?.code === "23505") {
      const { data: existingMaster, error: existingMasterError } = await serviceClient.from("rental_agreement_versions")
        .select("id,version,content_hash,status").eq("version", RENTAL_AGREEMENT_VERSION).maybeSingle();
      if (existingMasterError || !existingMaster || existingMaster.id !== RENTAL_AGREEMENT_MASTER_ID || existingMaster.content_hash !== masterHash || existingMaster.status !== "published") {
        throw new Error("Published Rental Agreement v1.8 does not match the internal authoritative source.");
      }
    } else if (masterError) {
      throw masterError;
    }

    await serviceClient.from("booking_rental_agreements")
      .delete().eq("guest_profile_id", profile.id).eq("idempotency_key", input.idempotencyKey).is("accepted_at", null);
    const { error: agreementError } = await serviceClient.from("booking_rental_agreements").insert({
      id: agreementId, proposed_booking_id: proposedBookingId, master_agreement_id: RENTAL_AGREEMENT_MASTER_ID,reservation_context_id:trustedContext?.id??null,
      master_version: RENTAL_AGREEMENT_VERSION, guest_profile_id: profile.id, guest_auth_user_id: userData.user.id,
      trip_financial_summary: summary, rendered_text: renderedText, document_hash: documentHash,
      idempotency_key: input.idempotencyKey, preparation_expires_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
    });
    if (agreementError) throw agreementError;
    if(trustedContext){const{error:claimError}=await serviceClient.rpc("claim_reservation_agreement_context",{_context_id:trustedContext.id,_agreement_id:agreementId,_guest_profile_id:profile.id,_vehicle_id:input.vehicleId,_start_date:input.startDate,_pickup_time:input.pickupTime,_end_date:input.endDate,_dropoff_time:input.dropoffTime,_pickup_location:input.pickupLocation,_dropoff_location:input.dropoffLocation});if(claimError){await serviceClient.from("booking_rental_agreements").delete().eq("id",agreementId).is("accepted_at",null);throw new Error(claimError.message);}}
    return json(200, { agreementId, proposedBookingId, masterVersion: RENTAL_AGREEMENT_VERSION, renderedText, documentHash, summary });
  } catch (error) {
    console.error("rental agreement error", error);
    return json(500, { error: error instanceof Error ? error.message : "Unable to prepare Rental Agreement." });
  }
});
