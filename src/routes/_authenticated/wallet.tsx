import { createFileRoute, Link } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { AddFunds, Deposits, depositsOptions } from "@/components/payments/Deposits";
import { useWallet, useWalletTransactions } from "@/hooks/use-data";
import { fmtMoney } from "@/lib/money";
import { fmtTime } from "@/lib/format";

const KIND: Record<string, string> = { order: "Order", refund: "Refund", adjustment: "Adjustment", deposit: "Deposit", affiliate: "Affiliate earnings" };

export const Route = createFileRoute("/_authenticated/wallet")({
  loader: ({ context }) => context.queryClient.ensureQueryData(depositsOptions),
  head: () => ({
    meta: [
      { title: "Wallet — Staggerly" },
      { name: "description", content: "Your Staggerly wallet balance and every payment, refund and adjustment." },
      { property: "og:title", content: "Wallet — Staggerly" },
      { property: "og:description", content: "Your Staggerly wallet balance and every payment, refund and adjustment." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WalletPage,
});

function WalletPage() {
  const { data: wallet } = useWallet();
  const { data: rows, isLoading, error } = useWalletTransactions();
  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-10">
      <section className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border bg-card p-6">
        <div>
          <p className="text-xs font-semibold uppercase text-primary">Wallet balance</p>
          <h1 className="num mt-2 text-4xl font-semibold">{fmtMoney(wallet?.balance ?? 0)}</h1>
          {wallet?.suspended && <p className="mt-2 text-sm text-destructive">This account is suspended.</p>}
        </div>
        <AddFunds />
      </section>
      <Deposits />
      <h2 className="mb-3 mt-8 text-lg font-semibold">History</h2>
      {isLoading && <Skeleton className="h-40 rounded-3xl" />}
      {error && <p className="rounded-2xl bg-destructive/10 p-4 text-sm text-destructive">{error.message}</p>}
      {rows && !rows.length && (
        <p className="rounded-3xl border bg-card p-10 text-center text-sm text-muted-foreground">
          No wallet activity yet. Payments, refunds and adjustments will show here.
        </p>
      )}
      {rows && rows.length > 0 && (
        <ul className="divide-y rounded-3xl border bg-card">
          {rows.map((t) => (
            <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{t.note || KIND[t.kind] || t.kind}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {KIND[t.kind] ?? t.kind} · {fmtTime(t.created_at)}
                  {t.task_id && (
                    <>
                      {" · "}
                      <Link to="/tasks/$taskId" params={{ taskId: t.task_id }} className="font-semibold text-primary">
                        Open order
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <div className="text-right">
                <p className={`num text-sm font-semibold ${t.amount < 0 ? "text-destructive" : "text-primary"}`}>
                  {t.amount > 0 ? "+" : ""}
                  {fmtMoney(t.amount)}
                </p>
                <p className="num text-xs text-muted-foreground">{fmtMoney(t.balance_after)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
