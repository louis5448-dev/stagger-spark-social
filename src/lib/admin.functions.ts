import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CUSTOMER_PLATFORM_IDS } from "./platforms";

async function checkAdmin(
  supabase: typeof import("@/integrations/supabase/client").supabase,
  userId: string,
) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error || data !== true) throw new Error("Admin access required");
}

export const updateServiceRetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.string().uuid(),
        sellRate: z.number().positive().max(1_000_000_000),
        visible: z.boolean(),
        platform: z.enum(CUSTOMER_PLATFORM_IDS).nullable().optional(),
        customerName: z.string().trim().min(1).max(160).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await checkAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("panel_services")
      .update({
        sell_rate: data.sellRate,
        visible: data.visible,
        ...(data.platform !== undefined ? { platform: data.platform } : {}),
        ...(data.customerName !== undefined ? { customer_name: data.customerName } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const applyServiceMarkup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ panelId: z.string().uuid().optional(), markup: z.number().min(0).max(1000) })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await checkAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { referenceRates } = await import("./currency.server");
    await referenceRates();
    let query = supabaseAdmin.from("panels").select("id, user_id").eq("pro_owned", false);
    if (data.panelId) query = query.eq("id", data.panelId);
    const { data: panels, error } = await query;
    if (error) throw new Error(error.message);
    let updated = 0;
    for (const panel of panels ?? []) {
      const { data: count, error: markupError } = await supabaseAdmin.rpc(
        "admin_apply_service_markup",
        { _user_id: panel.user_id, _panel_id: panel.id, _markup: data.markup },
      );
      if (markupError) throw new Error(markupError.message);
      updated += count ?? 0;
    }
    return { ok: true, updated };
  });

export const getAdminCustomers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await checkAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const users: Array<{
      id: string;
      email?: string;
      created_at: string;
      last_sign_in_at?: string;
    }> = [];
    for (let page = 1; ; page++) {
      const { data: authData, error } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (error) throw new Error("Unable to load accounts");
      users.push(...authData.users);
      if (authData.users.length < 200) break;
    }
    const { data: roles, error: rolesError } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role");
    if (rolesError) throw new Error(rolesError.message);
    const [wallets, spend, orders] = await Promise.all([
      supabaseAdmin.from("user_wallets").select("user_id, balance, is_suspended, is_pro"),
      supabaseAdmin.from("wallet_transactions").select("user_id, amount").in("kind", ["order", "refund"]).limit(20000),
      supabaseAdmin.from("tasks").select("user_id").eq("source", "customer").limit(20000),
    ]);
    if (wallets.error || spend.error || orders.error) throw new Error("Unable to load wallets");
    return users.map((user) => ({
      balance: wallets.data.find((w) => w.user_id === user.id)?.balance ?? 0,
      suspended: wallets.data.find((w) => w.user_id === user.id)?.is_suspended ?? false,
      pro: wallets.data.find((w) => w.user_id === user.id)?.is_pro ?? false,
      spent: Math.round(-spend.data.filter((t) => t.user_id === user.id).reduce((a, t) => a + t.amount, 0) * 100) / 100,
      orders: orders.data.filter((t) => t.user_id === user.id).length,
      id: user.id,
      email: user.email ?? "No email",
      createdAt: user.created_at,
      lastSignInAt: user.last_sign_in_at ?? null,
      roles: (roles ?? []).filter((row) => row.user_id === user.id).map((row) => row.role),
      isSelf: user.id === context.userId,
    }));
  });

export const setAdminAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ userId: z.string().uuid(), enabled: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await checkAdmin(context.supabase, context.userId);
    if (!data.enabled && data.userId === context.userId)
      throw new Error("You cannot remove your own admin access");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: target, error: targetError } = await supabaseAdmin.auth.admin.getUserById(
      data.userId,
    );
    if (targetError || !target.user)
      throw new Error("Account not found. Ask them to sign up first.");
    const { data: changed, error } = await supabaseAdmin.rpc("admin_set_access", {
      _actor_id: context.userId,
      _target_id: target.user.id,
      _enabled: data.enabled,
    });
    if (error) throw new Error("Unable to change admin access. Refresh and try again.");
    return { changed: changed === true };
  });
