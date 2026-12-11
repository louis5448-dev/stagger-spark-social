import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Radio } from "lucide-react";
import { getIntegration } from "@/lib/integrations.functions";
import { Button } from "@/components/ui/button";

export function ProApifyStatus() {
  const get = useServerFn(getIntegration);
  const { data, isPending, isError } = useQuery({ queryKey: ["integration"], queryFn: () => get(), staleTime: 60000 });
  return <section aria-label="Apify connection" className="flex flex-wrap items-center justify-between gap-3 border-y py-4">
    <div><h2 className="flex items-center gap-2 font-semibold"><Radio className="size-4 text-primary" /> Apify</h2>
      <p className="mt-1 text-sm text-muted-foreground">{isPending ? "Checking connection…" : isError ? "Connection status unavailable" : data?.connected ? `Connected · ${data.masked}` : "Not connected"}</p></div>
    <Button variant="outline" asChild><Link to="/integrations">{data?.connected ? "Manage Apify" : "Connect Apify"}</Link></Button>
  </section>;
}