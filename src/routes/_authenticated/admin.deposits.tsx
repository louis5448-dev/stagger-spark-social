import { createFileRoute } from "@tanstack/react-router";
import { Deposits, depositsOptions } from "@/components/payments/Deposits";
export const Route = createFileRoute("/_authenticated/admin/deposits")({
 head:()=>({meta:[{title:"Deposits — Staggerly Admin"},{name:"description",content:"Review UPI payment requests and manage Telegram deposit approvals."},{property:"og:title",content:"Deposits — Staggerly Admin"},{property:"og:description",content:"Review UPI payment requests and manage Telegram deposit approvals."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}]}),
 loader:({context})=>context.queryClient.ensureQueryData(depositsOptions),
 component:()=> <div className="mx-auto max-w-5xl px-5 py-8"><h1 className="text-2xl font-semibold">Deposits</h1><Deposits admin /></div>,
});
