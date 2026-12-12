import { createFileRoute } from "@tanstack/react-router";
import { AffiliateDashboard, affiliateOptions } from "@/components/affiliates/AffiliateDashboard";

export const Route = createFileRoute("/_authenticated/affiliates")({
  loader: ({ context }) => context.queryClient.ensureQueryData(affiliateOptions()),
  head: () => ({ meta: [
    { title: "Affiliates — Staggerly" }, { name: "description", content: "Track your Staggerly referrals, first-five deposit commissions and affiliate withdrawals." },
    { property: "og:title", content: "Affiliates — Staggerly" }, { property: "og:description", content: "Your referral network, earnings and payouts on Staggerly." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: AffiliateDashboard,
});