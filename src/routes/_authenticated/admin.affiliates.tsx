import { createFileRoute } from "@tanstack/react-router";
import { AffiliateDashboard, affiliateOptions } from "@/components/affiliates/AffiliateDashboard";

export const Route = createFileRoute("/_authenticated/admin/affiliates")({
  loader: ({ context }) => context.queryClient.ensureQueryData(affiliateOptions(true)),
  head: () => ({ meta: [
    { title: "Affiliates & payouts — Staggerly Admin" }, { name: "description", content: "Review Staggerly referral attribution, deposit commissions and withdrawal payouts." },
    { property: "og:title", content: "Affiliates & payouts — Staggerly Admin" }, { property: "og:description", content: "Manage affiliate referrals and record verified withdrawal payouts." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: AdminAffiliates,
});

function AdminAffiliates() { return <AffiliateDashboard admin />; }