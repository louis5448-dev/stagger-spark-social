import { createFileRoute, Link } from "@tanstack/react-router";
import { Crown } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/hooks/use-data";
import { ProBadge, ProSidebarEntry } from "@/components/pro/ProUpgrade";
import { ProBalances, ProPanels } from "@/components/pro/ProPanels";
import { ProBundles } from "@/components/pro/ProBundles";
import { ProOrder } from "@/components/pro/ProOrder";

const DESC = "Connect your own SMM panels, save service bundles and run paced orders at your panel's price.";
export const Route = createFileRoute("/_authenticated/pro")({
  head: () => ({ meta: [{ title: "Pro workspace — Staggerly" }, { name: "description", content: DESC }, { property: "og:title", content: "Pro workspace — Staggerly" }, { property: "og:description", content: DESC }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ProPage,
});

function ProPage() {
  const { data, isPending } = useWallet();
  if (isPending) return null;
  if (!data?.pro)
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <Crown className="mx-auto size-10 text-amber-500" />
        <h1 className="mt-3 text-xl font-bold">Pro workspace</h1>
        <p className="mt-2 text-sm text-muted-foreground">{DESC}</p>
        <div className="mt-4"><ProSidebarEntry /></div>
      </div>
    );
  return (
    <div className="pro-shell min-h-screen p-4 md:p-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="flex items-center gap-2 text-2xl font-bold">Pro workspace <ProBadge /></h1><p className="mt-1 text-sm text-muted-foreground">Your own panels, your prices, the same Staggerly pacing.</p></div>
        <Button variant="outline" asChild><Link to="/copilot">Ask Pro Copilot</Link></Button>
      </header>
      <Tabs defaultValue="dashboard">
        <TabsList><TabsTrigger value="dashboard">Dashboard</TabsTrigger><TabsTrigger value="order">New order</TabsTrigger><TabsTrigger value="api">API</TabsTrigger><TabsTrigger value="bundles">Bundles</TabsTrigger></TabsList>
        <TabsContent value="dashboard" className="mt-5 space-y-4"><h2 className="font-semibold">Panel balances</h2><ProBalances /><p className="text-xs text-muted-foreground">Reel previews use your Apify connection from <Link to="/integrations" className="text-primary underline">Integrations</Link>.</p></TabsContent>
        <TabsContent value="order" className="mt-5"><ProOrder /></TabsContent>
        <TabsContent value="api" className="mt-5"><ProPanels /></TabsContent>
        <TabsContent value="bundles" className="mt-5"><ProBundles /></TabsContent>
      </Tabs>
    </div>
  );
}
