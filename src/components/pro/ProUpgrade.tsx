import { Link } from "@tanstack/react-router";
import { Crown, Zap, PlugZap, Package, Sparkles, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useWallet } from "@/hooks/use-data";
import { SUPPORT_HANDLE, SUPPORT_URL } from "@/lib/support";

const BENEFITS = [
  { icon: PlugZap, title: "Connect your own panels", text: "Add several SMM panel APIs and order at their own price, with no Staggerly markup." },
  { icon: Package, title: "Saved service bundles", text: "Pick views, likes, comments, shares, saves and reposts services once, with backups, and reuse them." },
  { icon: Zap, title: "Same pacing engine", text: "All 8 pacing curves, automatic backups and the cloud scheduler for every order." },
  { icon: Sparkles, title: "Pro Copilot", text: "Help finding services and building bundles from your connected panels." },
];

export function ProBadge() {
  return <span className="pro-badge inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"><Crown className="size-3" /> Pro</span>;
}

export function ProSidebarEntry() {
  const { data } = useWallet();
  if (data?.pro)
    return (
      <Link to="/pro" className="pro-entry mt-2 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold" activeProps={{ className: "ring-1 ring-amber-300/70" }}>
        <Crown className="size-4 shrink-0" /> Pro workspace
      </Link>
    );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" className="pro-entry mt-2 flex w-full justify-start gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold">
          <Zap className="size-4 shrink-0" /> Upgrade to Pro
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">Staggerly <ProBadge /></DialogTitle>
          <DialogDescription>Pro is for resellers and agencies who use their own SMM panels.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-3">
          {BENEFITS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3"><Icon className="mt-0.5 size-4 shrink-0 text-amber-500" /><div><p className="text-sm font-semibold">{title}</p><p className="text-xs text-muted-foreground">{text}</p></div></li>
          ))}
        </ul>
        <Button asChild className="w-full"><a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer"><Send /> Contact {SUPPORT_HANDLE} to upgrade</a></Button>
      </DialogContent>
    </Dialog>
  );
}
