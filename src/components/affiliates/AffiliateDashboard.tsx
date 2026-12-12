import { useEffect, useState } from "react";
import { queryOptions, useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Users, Copy, Send, Wallet, ArrowDownToLine, ArrowLeft, ArrowRight, Check, X, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { getAffiliateDashboard, requestAffiliateWithdrawal, transferAffiliateEarnings, reviewAffiliateWithdrawal } from "@/lib/affiliate.functions";
import { transferSchema, withdrawalSchema } from "@/lib/affiliate";
import { fmtMoney } from "@/lib/money";
import { fmtTime } from "@/lib/format";

export const affiliateOptions = (admin = false, page = 0) => queryOptions({
  queryKey: ["affiliates", admin, page], queryFn: () => getAffiliateDashboard({ data: { admin, page } }), refetchInterval: 15000,
});

function EarningsAction({ available, kind }: { available: number; kind: "wallet" | "withdraw" }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [upi, setUpi] = useState("");
  const [requestId, setRequestId] = useState("");
  const transfer = useServerFn(transferAffiliateEarnings);
  const withdraw = useServerFn(requestAffiliateWithdrawal);
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      if (kind === "wallet") return transfer({ data: transferSchema.parse({ amount: Number(amount), requestId }) });
      return withdraw({ data: withdrawalSchema.parse({ amount: Number(amount), upi, requestId }) });
    },
    onSuccess: async () => {
      toast.success(kind === "wallet" ? "Earnings added to your panel wallet" : "Withdrawal requested. Earnings reserved for payout.");
      setOpen(false); setAmount(""); setUpi("");
      await Promise.all([qc.invalidateQueries({ queryKey: ["affiliates"] }), qc.invalidateQueries({ queryKey: ["wallet"] }), qc.invalidateQueries({ queryKey: ["wallet-transactions"] })]);
    },
    onError: e => toast.error(e.message),
  });
  return <>
    <Button variant={kind === "wallet" ? "default" : "outline"} disabled={available < (kind === "wallet" ? 0.01 : 200)} onClick={() => { setRequestId(crypto.randomUUID()); setOpen(true); }}>
      {kind === "wallet" ? <Wallet /> : <ArrowDownToLine />}{kind === "wallet" ? "Use in panel" : "Withdraw"}
    </Button>
    <Dialog open={open} onOpenChange={value => { if (!mutation.isPending) setOpen(value); }}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader>
      <DialogTitle>{kind === "wallet" ? "Transfer to panel wallet" : "Request UPI withdrawal"}</DialogTitle>
      <DialogDescription>{kind === "wallet" ? "Transferred earnings can be used for orders and cannot also be withdrawn." : "Minimum ₹200. Earnings are reserved immediately. Admin pays your UPI and confirms the payout; rejected requests return to available earnings."}</DialogDescription>
    </DialogHeader><p className="text-sm">Available: <strong>{fmtMoney(available)}</strong></p>
      <form className="grid gap-4" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}>
        <div className="grid gap-2"><Label htmlFor={`affiliate-${kind}-amount`}>Amount (₹)</Label><Input id={`affiliate-${kind}-amount`} type="number" min={kind === "wallet" ? "0.01" : "200"} max={available} step="0.01" required disabled={mutation.isPending} value={amount} onChange={e => { setAmount(e.target.value); setRequestId(crypto.randomUUID()); }} /></div>
        {kind === "withdraw" && <div className="grid gap-2"><Label htmlFor="affiliate-upi">Your UPI ID</Label><Input id="affiliate-upi" required maxLength={100} placeholder="name@bank" value={upi} disabled={mutation.isPending} onChange={e => { setUpi(e.target.value); setRequestId(crypto.randomUUID()); }} /></div>}
        <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : kind === "wallet" ? "Transfer earnings" : "Request withdrawal"}</Button>
      </form>
    </DialogContent></Dialog>
  </>;
}

function ReviewPayout({ id, amount, upi }: { id: string; amount: number; upi: string }) {
  const [decision, setDecision] = useState<"paid" | "rejected" | null>(null);
  const [reference, setReference] = useState("");
  const review = useServerFn(reviewAffiliateWithdrawal);
  const qc = useQueryClient();
  const mutation = useMutation({ mutationFn: () => review({ data: decision === "paid" ? { id, paid: true, reference } : { id, paid: false } }), onSuccess: async status => { toast.success(`Withdrawal ${status}`); setDecision(null); await qc.invalidateQueries({ queryKey: ["affiliates"] }); }, onError: e => toast.error(e.message) });
  return <><div className="flex gap-2"><Button size="sm" onClick={() => setDecision("paid")}><Check />Mark paid</Button><Button size="sm" variant="outline" onClick={() => setDecision("rejected")}><X />Reject</Button></div>
    <Dialog open={decision !== null} onOpenChange={value => { if (!value && !mutation.isPending) setDecision(null); }}><DialogContent><DialogHeader><DialogTitle>{decision === "paid" ? "Confirm payout sent" : "Reject withdrawal"}</DialogTitle><DialogDescription>{decision === "paid" ? "Send the money from your bank first. This button records your payment; it does not send money." : "Reserved earnings will return to the user's available affiliate balance."}</DialogDescription></DialogHeader>
      <p className="break-all text-sm">{fmtMoney(amount)} → {upi}</p><form className="grid gap-4" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}>{decision === "paid" && <div className="grid gap-2"><Label htmlFor={`reference-${id}`}>Bank payout reference</Label><Input id={`reference-${id}`} value={reference} onChange={e => setReference(e.target.value)} required maxLength={150} disabled={mutation.isPending} /></div>}<Button disabled={mutation.isPending} type="submit">{mutation.isPending ? "Saving…" : "Confirm"}</Button></form>
    </DialogContent></Dialog></>;
}

export function AffiliateDashboard({ admin = false }: { admin?: boolean }) {
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState("referrals");
  const [origin, setOrigin] = useState("");
  const { data, isFetching } = useSuspenseQuery(affiliateOptions(admin, page));
  const qc = useQueryClient();
  useEffect(() => setOrigin(window.location.origin), []);
  const link = origin ? `${origin}/auth?mode=signup&ref=${data.code}` : "";
  const message = `Join me on Staggerly: ${link}`;
  const count = tab === "referrals" ? data.joined : data.withdrawal_count;
  const stats = admin ? [
    { label: "Affiliate accounts", value: String(data.accounts) }, { label: "Total joined", value: String(data.joined) }, { label: "Commission earned", value: fmtMoney(data.earned) }, { label: "Pending payouts", value: fmtMoney(data.pending) },
  ] : [
    { label: "Joined through your link", value: String(data.joined) }, { label: "Total earned", value: fmtMoney(data.earned) }, { label: "Available earnings", value: fmtMoney(data.available) }, { label: "Pending withdrawal", value: fmtMoney(data.pending) },
  ];
  return <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase text-primary"><Users className="size-4" />{admin ? "Affiliate control" : "Your referral network"}</p><h1 className="text-3xl font-semibold">{admin ? "Affiliates & payouts" : "Affiliates"}</h1><p className="mt-2 text-sm text-muted-foreground">Unlimited referrals · 5% of each friend's first 5 approved deposits</p></div><Button variant="ghost" size="icon" aria-label="Refresh affiliate data" title="Refresh affiliate data" disabled={isFetching} onClick={() => qc.invalidateQueries({ queryKey: ["affiliates"] })}><RefreshCw className="size-4" /></Button></header>
    <section className="my-7 grid grid-cols-2 gap-x-5 gap-y-6 border-y py-6 lg:grid-cols-4">{stats.map(stat => <div key={stat.label} className="min-w-0"><p className="text-xs text-muted-foreground">{stat.label}</p><p className="num mt-2 break-words text-2xl font-semibold">{stat.value}</p></div>)}</section>
    {!admin && <section className="mb-7 grid gap-6 border-b pb-7 md:grid-cols-2"><div className="min-w-0"><h2 className="mb-3 font-semibold">Your unique referral link</h2><div className="flex gap-2"><Input value={link} readOnly aria-label="Your referral link" className="min-w-0" /><Button variant="outline" size="icon" title="Copy referral link" aria-label="Copy referral link" disabled={!link} onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Referral link copied")).catch(() => toast.error("Could not copy link"))}><Copy /></Button></div><div className="mt-3 flex flex-wrap gap-2"><Button asChild variant="outline" size="sm"><a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"><Send />WhatsApp</a></Button><Button asChild variant="outline" size="sm"><a href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Join me on Staggerly")}`} target="_blank" rel="noopener noreferrer"><Send />Telegram</a></Button></div></div><div><h2 className="mb-3 font-semibold">Your earnings</h2><div className="flex flex-wrap gap-2"><EarningsAction available={data.available} kind="wallet" /><EarningsAction available={data.available} kind="withdraw" /></div><p className="mt-3 text-xs text-muted-foreground">Minimum withdrawal ₹200 · Deposits under review do not earn commission.</p><p className="mt-2 text-xs text-muted-foreground">Used in panel: {fmtMoney(data.transferred)} · Paid out: {fmtMoney(data.paid)}</p></div></section>}
    {admin && <p className="mb-5 text-sm text-muted-foreground">All referred accounts and their link owners appear below. Send payouts yourself, then record the bank reference.</p>}
    <Tabs value={tab} onValueChange={value => { setTab(value); setPage(0); }}><TabsList><TabsTrigger value="referrals">Joined users ({data.joined})</TabsTrigger><TabsTrigger value="withdrawals">Withdrawals ({data.withdrawal_count})</TabsTrigger></TabsList></Tabs>
    {tab === "referrals" ? <section className="mt-5 divide-y">
      {data.referrals.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">{page === 0 ? "No one has joined through a referral link yet." : "No joined users on this page."}</p>}
      {data.referrals.map(row => <article key={row.user_id} className="grid gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_auto]"><div className="min-w-0"><p className="break-all font-medium">{row.email ?? `User ${row.user_id.slice(0, 8)}`}</p><p className="mt-1 text-xs text-muted-foreground">Joined {fmtTime(row.created_at)} · {Math.min(row.approved_count, 5)}/5 deposits rewarded</p>{admin && <p className="mt-2 break-all text-xs text-muted-foreground">User: {row.user_id}<br />Referrer: {row.referrer_id}<br />Referral code: {row.code}</p>}</div><div className="flex flex-wrap gap-x-6 gap-y-2 sm:text-right"><div><p className="text-xs text-muted-foreground">Approved deposits ({row.approved_count})</p><p className="num mt-1 font-semibold">{fmtMoney(row.deposit_total)}</p></div><div><p className="text-xs text-muted-foreground">5% commission earned</p><p className="num mt-1 font-semibold text-primary">{fmtMoney(row.commission_total)}</p></div></div></article>)}
    </section> : <section className="mt-5 divide-y">
      {data.withdrawals.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No withdrawal requests on this page.</p>}
      {data.withdrawals.map(row => <article key={row.id} className="flex flex-wrap items-center justify-between gap-4 py-5"><div className="min-w-0"><p className="font-semibold">{fmtMoney(row.amount)} <span className="ml-2 text-sm capitalize text-muted-foreground">{row.status}</span></p><p className="mt-1 break-all text-sm">{row.upi_id}</p><p className="mt-1 text-xs text-muted-foreground">{fmtTime(row.created_at)}</p>{admin && <p className="mt-1 break-all text-xs text-muted-foreground">User: {row.user_id}</p>}{row.payout_reference && <p className="mt-1 break-all text-xs text-muted-foreground">Payout reference: {row.payout_reference}</p>}</div>{admin && row.status === "pending" && <ReviewPayout id={row.id} amount={row.amount} upi={row.upi_id} />}</article>)}
    </section>}
    {count > 20 && <nav className="mt-5 flex items-center justify-between gap-3 border-t pt-4" aria-label="Affiliate pages"><Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(value => value - 1)}><ArrowLeft />Previous</Button><span className="text-xs text-muted-foreground">Page {page + 1} / {Math.ceil(count / 20)}</span><Button variant="outline" size="sm" disabled={(page + 1) * 20 >= count} onClick={() => setPage(value => value + 1)}>Next<ArrowRight /></Button></nav>}
  </div>;
}
