import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { affiliateDashboardSchema, referralCode, reviewWithdrawalSchema, transferSchema, withdrawalSchema } from "./affiliate";

export const getAffiliateDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ page: z.number().int().min(0).max(100000), admin: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("affiliate_dashboard", { _page: data.page, _admin: data.admin });
    if (result.error) throw new Error("Could not load affiliate data");
    return affiliateDashboardSchema.parse(result.data);
  });

export const claimReferral = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(input => referralCode.parse(input))
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("affiliate_claim", { _code: data });
    if (result.error) throw new Error("Could not link your referral");
    return result.data;
  });

export const transferAffiliateEarnings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(input => transferSchema.parse(input))
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("affiliate_move_request", { _request: data.requestId, _amount: data.amount });
    if (result.error) throw new Error(result.error.message);
    return result.data;
  });

export const requestAffiliateWithdrawal = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(input => withdrawalSchema.parse(input))
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("affiliate_move_request", { _request: data.requestId, _amount: data.amount, _upi: data.upi });
    if (result.error) throw new Error(result.error.message);
    return result.data;
  });

export const reviewAffiliateWithdrawal = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(input => reviewWithdrawalSchema.parse(input))
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("affiliate_review", { _id: data.id, _paid: data.paid, ...(data.paid ? { _reference: data.reference } : {}) });
    if (result.error) throw new Error(result.error.message);
    return result.data;
  });