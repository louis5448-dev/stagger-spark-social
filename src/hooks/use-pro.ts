import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseBundleItems } from "@/lib/pro";

export const proKeys = { panels: ["pro-panels"], services: ["pro-services"], bundles: ["pro-bundles"] } as const;
async function ownerId() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Sign in to open your Pro workspace");
  return data.user.id;
}

export const useProPanels = () =>
  useQuery({
    queryKey: proKeys.panels,
    queryFn: async () => {
      const userId = await ownerId();
      const { data, error } = await supabase
        .from("panels")
        .select("id, name, api_url, key_last4, balance, currency, status, last_error, last_synced_at, service_count")
        .eq("pro_owned", true)
        .eq("user_id", userId)
        .order("created_at");
      if (error) throw new Error("Could not load your panels");
      return data;
    },
  });

export const useProServices = () =>
  useQuery({
    queryKey: proKeys.services,
    queryFn: async () => {
      const userId = await ownerId();
      const page = async (from: number) => {
        const { data, error } = await supabase
        .from("panel_services")
        .select("id, panel_id, service_id, name, type, rate, min_qty, max_qty")
        .eq("pro_owned", true)
        .eq("user_id", userId)
        .order("rate")
        .order("id")
        .range(from, from + 999);
        if (error) throw new Error("Could not load your services");
        return data;
      };
      const all = await page(0);
      for (let from = 1000; all.length === from; from += 1000) {
        const next = await page(from);
        all.push(...next);
        if (next.length < 1000) break;
      }
      return all;
    },
  });

export const useProBundles = () =>
  useQuery({
    queryKey: proKeys.bundles,
    queryFn: async () => {
      const userId = await ownerId();
      const { data, error } = await supabase.from("pro_bundles").select("id, name, platform, items, updated_at").eq("user_id", userId).order("updated_at", { ascending: false });
      if (error) throw new Error("Could not load your bundles");
      return data.map((b) => ({ ...b, items: parseBundleItems(b.items) }));
    },
  });
