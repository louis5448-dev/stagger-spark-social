import { ArrowUpRight, AudioLines, Leaf, ChartNoAxesCombined } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/app/Logo";
import { useWallet } from "@/hooks/use-data";
const PROMPTS = [
  { icon: Leaf, title: "A balanced Reel boost", detail: "2,000 views, with the right engagement", text: "Plan 2,000 views for my Instagram Reel with balanced engagement. Ask me for the best delivery time." },
  { icon: ChartNoAxesCombined, title: "A natural 48-hour drip", detail: "10,000 YouTube views, spread over time", text: "Create a 48-hour natural drip for 10,000 YouTube views." },
  { icon: AudioLines, title: "Talk growth, not just orders", detail: "Hooks, retention, timing and reach", text: "How can I make my next Instagram Reel hold attention and get more organic reach?" },
];
const PRO_PROMPTS = [
  { icon: Leaf, title: "Build my service bundle", detail: "Views, likes, comments and backups", text: "Help me design a bundle from my connected services, with suitable backups and balanced engagement." },
  { icon: ChartNoAxesCombined, title: "Compare my services", detail: "Panel rates and batch limits", text: "Compare my available services for an Instagram reel. Show their panel, currency and limits, and explain what you cannot verify." },
  { icon: AudioLines, title: "Pace my saved bundle", detail: "A schedule for my own panels", text: "Help me choose a saved bundle and a paced delivery schedule. Ask me for my link, quantities and delivery time." },
];
export function CopilotWelcome({ onSend, busy = false }: { onSend: (text: string) => void; busy?: boolean }) {
  const { data: wallet } = useWallet();
  const prompts = wallet?.pro ? PRO_PROMPTS : PROMPTS;
  return (
    <section className="copilot-welcome mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-5 py-10 text-center sm:px-10 sm:py-14">
      <div className="copilot-identity mb-7" aria-hidden="true">
        <span className="copilot-orbit copilot-orbit-one" />
        <span className="copilot-orbit copilot-orbit-two" />
        <Logo />
      </div>
      <p className="mb-4 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-muted-foreground"><span className="copilot-live-dot" /> Your personal growth studio</p>
      <h1 className="font-logo text-3xl font-semibold leading-tight tracking-tight sm:text-5xl"><span className="copilot-brand">Staggerly</span><br /><span className="text-foreground">AI Copilot</span></h1>
      <p className="mt-5 max-w-md text-sm leading-relaxed text-muted-foreground">Big ideas. Thoughtful timing. Your next move, together.<br className="hidden sm:block" /> Plan a campaign or talk through your growth strategy.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2 text-[10px] font-medium text-muted-foreground"><span className="copilot-capability">Growth advice</span><span className="copilot-capability">Live plan previews</span><span className="copilot-capability">Your pace, your control</span></div>
      <div className="mt-9 grid w-full gap-3 sm:grid-cols-3">{prompts.map((p) => <Button key={p.title} variant="outline" disabled={busy} onClick={() => onSend(p.text)} className="copilot-starter h-auto min-w-0 flex-col items-start gap-3 rounded-3xl p-5 text-left whitespace-normal"><span className="flex w-full items-center justify-between"><span className="copilot-prompt-icon"><p.icon className="size-4 text-primary" /></span><ArrowUpRight className="size-4 text-muted-foreground" /></span><span className="text-sm font-semibold leading-snug">{p.title}</span><span className="text-xs font-normal leading-relaxed text-muted-foreground">{p.detail}</span></Button>)}</div>
    </section>
  );
}
