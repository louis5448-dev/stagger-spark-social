import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BadgePercent, Search, Tags } from "lucide-react";
import { ServicePoolEditor } from "@/components/app/ServicePoolEditor";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { usePanels, useServices, useSettings } from "@/hooks/use-data";
import { applyServiceMarkup, updateServiceRetail } from "@/lib/admin.functions";
import { toInr } from "@/lib/currency";
import { useCurrency } from "@/hooks/use-currency";
import { fmtMoney } from "@/lib/money";
import { marginPercent, priceWithMarkup } from "@/lib/pricing";
import {
  CUSTOMER_PLATFORMS,
  CUSTOMER_PLATFORM_IDS,
  type CustomerPlatformId,
} from "@/lib/platforms";
import { errMsg, fmtNum } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin/services")({
  validateSearch: (s: Record<string, unknown>): { panel?: string } =>
    typeof s["panel"] === "string" ? { panel: s["panel"] } : {},
  head: () => ({
    meta: [
      { title: "Services & Pricing — Staggerly Admin" },
      {
        name: "description",
        content: "Set retail prices, margins and customer visibility for synced services.",
      },
      { property: "og:title", content: "Services & Pricing — Staggerly Admin" },
      {
        property: "og:description",
        content: "Set retail prices, margins and customer visibility for synced services.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminServicesPage,
});

function AdminServicesPage() {
  const { panel: panelParam } = Route.useSearch();
  const navigate = useNavigate({ from: "/admin/services" });
  const { data: panels = [] } = usePanels();
  const panel = panels.find((item) => item.id === panelParam) ?? panels[0];
  const { data: services, isLoading } = useServices(panel?.id);
  const { data: settings } = useSettings();
  const fx = useCurrency();
  const [query, setQuery] = useState("");
  const [visibility, setVisibility] = useState("all");
  const [markup, setMarkup] = useState(40);
  const [platforms, setPlatforms] = useState<Record<string, string>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [rates, setRates] = useState<Record<string, string>>({});
  const qc = useQueryClient();
  const update = useServerFn(updateServiceRetail);
  const applyMarkup = useServerFn(applyServiceMarkup);

  useEffect(() => {
    if (settings) setMarkup(settings.default_markup);
  }, [settings]);
  useEffect(() => {
    if (!services) return;
    setPlatforms(Object.fromEntries(services.map((s) => [s.id, s.platform ?? "unassigned"])));
    setNames(Object.fromEntries(services.map((s) => [s.id, s.customer_name ?? ""])));
    setRates(
      Object.fromEntries(
        services.map((service) => [
          service.id,
          String(
            service.sell_rate ?? ((toInr(service.rate, panel?.currency, fx.data?.rates ?? []) !== null) ? priceWithMarkup(toInr(service.rate, panel?.currency, fx.data?.rates ?? []) ?? 0, settings?.default_markup ?? 40) : ""),
          ),
        ]),
      ),
    );
  }, [services, settings?.default_markup, fx.data, panel?.currency]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (services ?? []).filter((service) => {
      const matchesTerm =
        !term ||
        service.name.toLowerCase().includes(term) ||
        service.category.toLowerCase().includes(term) ||
        service.service_id.includes(term);
      const matchesVisibility =
        visibility === "all" || (visibility === "visible" ? service.visible : !service.visible);
      return matchesTerm && matchesVisibility;
    });
  }, [services, query, visibility]);

  const saveRetail = useMutation({
    mutationFn: (input: {
      id: string;
      sellRate: number;
      visible: boolean;
      platform: CustomerPlatformId | null;
      customerName?: string;
    }) => update({ data: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["services"] });
      void qc.invalidateQueries({ queryKey: ["admin-stats"] });
      void qc.invalidateQueries({ queryKey: ["customer-catalog"] });
      toast.success("Service pricing updated");
    },
    onError: (error) => toast.error(errMsg(error)),
  });
  const markupMutation = useMutation({
    mutationFn: () =>
      applyMarkup({ data: { ...(panel?.id ? { panelId: panel.id } : {}), markup } }),
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: ["services"] });
      void qc.invalidateQueries({ queryKey: ["customer-catalog"] });
      toast.success(`${fmtNum(result.updated)} service prices recalculated`);
    },
    onError: (error) => toast.error(errMsg(error)),
  });

  return (
    <>
      <PageHeader title="Services & pricing">
        {panel && (
          <div className="hidden sm:block">
            <Select
              value={panel.id}
              onValueChange={(value) => navigate({ search: { panel: value } })}
            >
              <SelectTrigger className="h-8 w-auto rounded-full" aria-label="Provider">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {panels.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </PageHeader>
      <div className="grid gap-5 p-5 sm:p-8">
        <p className="text-xs text-muted-foreground">Automatic reference conversion · {fx.data?.rates[0]?.source_date ?? "Loading rates…"}{fx.data?.stale ? " · using last available rates" : ""}. Existing customer prices stay unchanged until you apply markup.</p>
        {panel && (
          <div className="sm:hidden">
            <Select
              value={panel.id}
              onValueChange={(value) => navigate({ search: { panel: value } })}
            >
              <SelectTrigger className="w-full rounded-full" aria-label="Provider mobile">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {panels.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <section className="glass-surface grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <div className="flex items-center gap-2">
              <BadgePercent className="size-4 text-primary" />
              <h2 className="font-bold">INR markup calculator</h2>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Recalculate INR selling prices from converted provider cost. Existing visibility choices stay
              unchanged.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="markup">Markup %</Label>
              <Input
                id="markup"
                type="number"
                min={0}
                max={1000}
                step={1}
                className="num w-28"
                value={markup}
                onChange={(event) => setMarkup(Number(event.target.value))}
              />
            </div>
            <Button
              disabled={!panel || markupMutation.isPending}
              onClick={() => markupMutation.mutate()}
            >
              {markupMutation.isPending
                ? "Applying…"
                : `Apply to ${panel ? "this provider" : "provider"}`}
            </Button>
          </div>
        </section>

        <section className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1 sm:max-w-sm">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search ID, service or category"
              aria-label="Search services"
              className="pl-9"
            />
          </div>
          <Select value={visibility} onValueChange={setVisibility}>
            <SelectTrigger className="w-40" aria-label="Filter visibility">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All services</SelectItem>
              <SelectItem value="visible">Visible only</SelectItem>
              <SelectItem value="hidden">Hidden only</SelectItem>
            </SelectContent>
          </Select>
          <span className="ml-auto text-xs text-muted-foreground">
            {fmtNum(filtered.length)} matches · showing first {Math.min(filtered.length, 150)}
          </span>
        </section>

        {isLoading && <Skeleton className="h-96 rounded-2xl" />}
        {!isLoading && !panel && (
          <div className="glass-surface border-dashed p-10 text-center">
            <Tags className="mx-auto size-8 text-muted-foreground" />
            <h2 className="mt-3 font-bold">Connect a provider first</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Synced services will appear here for pricing.
            </p>
          </div>
        )}
        {!isLoading && !!panel && !filtered.length && (
          <div className="glass-surface border-dashed p-10 text-center text-sm text-muted-foreground">
            No services match this view. Sync the provider or change the filters.
          </div>
        )}
        {!!filtered.length && (
          <div className="glass-surface overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Provider service</th>
                  <th className="font-medium">Customer name</th>
                  <th className="font-medium">Platform</th>
                  <th className="font-medium">Cost / 1k</th>
                  <th className="font-medium">Selling / 1k</th>
                  <th className="font-medium">Margin</th>
                  <th className="font-medium">Published</th>
                  <th className="pr-4 font-medium">Save</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 150).map((service) => {
                  const numericRate = Number(rates[service.id] ?? "");
                  const selectedPlatform = platforms[service.id] ?? "unassigned";
                  const customerName = (names[service.id] ?? "").trim();
                  const ready =
                    numericRate > 0 && selectedPlatform !== "unassigned" && !!customerName;
                  const save = (visible: boolean) =>
                    saveRetail.mutate({
                      id: service.id,
                      sellRate: numericRate,
                      visible,
                      platform: CUSTOMER_PLATFORM_IDS.find((id) => id === selectedPlatform) ?? null,
                      ...(customerName ? { customerName } : {}),
                    });
                  return (
                    <tr key={service.id} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="max-w-64 px-4 py-4">
                        <p className="truncate font-semibold" title={service.name}>
                          {service.name}
                        </p>
                        <p className="mt-1 truncate text-xs text-muted-foreground">
                          ID {service.service_id} · {service.category}
                        </p>
                      </td>
                      <td className="pr-3">
                        <ServicePoolEditor id={service.id} name={service.name} />
                        <Input
                          className="w-52"
                          aria-label={`Customer name for ${service.name}`}
                          placeholder="e.g. Instagram Reel Views"
                          value={names[service.id] ?? ""}
                          maxLength={160}
                          onChange={(e) => setNames({ ...names, [service.id]: e.target.value })}
                        />
                      </td>
                      <td className="pr-3">
                        <Select
                          value={selectedPlatform}
                          onValueChange={(value) =>
                            setPlatforms({ ...platforms, [service.id]: value })
                          }
                        >
                          <SelectTrigger
                            className="w-40"
                            aria-label={`Platform for ${service.name}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned">Not assigned</SelectItem>
                            {CUSTOMER_PLATFORMS.map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="num pr-3">{fx.convert(service.rate, panel?.currency) === null ? "Conversion unavailable" : fmtMoney(fx.convert(service.rate, panel?.currency) ?? 0)}<p className="text-xs text-muted-foreground">{service.rate} {panel?.currency} · reference rate</p></td>
                      <td className="pr-3">
                        <Input
                          className="num w-28"
                          type="number"
                          min={0.0001}
                          step={0.0001}
                          aria-label={`Selling rate for ${service.name}`}
                          value={rates[service.id] ?? ""}
                          onChange={(e) => setRates({ ...rates, [service.id]: e.target.value })}
                        />
                      </td>
                      <td className="num pr-3 text-xs">
                        {numericRate > 0 && fx.convert(service.rate, panel?.currency) !== null
                          ? `${marginPercent(fx.convert(service.rate, panel?.currency) ?? 0, numericRate).toFixed(1)}% markup`
                          : "—"}
                      </td>
                      <td className="pr-3">
                        <Switch
                          aria-label={`Show ${service.name} to customers`}
                          checked={service.visible && !!service.platform && !!service.customer_name}
                          disabled={!ready || saveRetail.isPending}
                          onCheckedChange={save}
                        />
                      </td>
                      <td className="pr-4">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={numericRate <= 0 || saveRetail.isPending}
                          onClick={() => save(service.visible && ready)}
                        >
                          Save
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
