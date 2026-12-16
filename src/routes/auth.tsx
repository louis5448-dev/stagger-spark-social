import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/app/Logo";
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck } from "lucide-react";
import { OpticalAtmosphere } from "@/components/app/OpticalAtmosphere";
import { REFERRAL_STORAGE, referralCode } from "@/lib/affiliate";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: { mode?: string; ref?: string; oauthError?: string }): { mode?: "signup"; ref?: string; oauthError?: string } => {
    const ref = referralCode.safeParse(search.ref);
    const oauthError = typeof search.oauthError === "string" && search.oauthError.trim() ? search.oauthError.trim().slice(0, 300) : undefined;
    return {
      ...(search.mode === "signup" || ref.success ? { mode: "signup" } : {}),
      ...(ref.success ? { ref: ref.data } : {}),
      ...(oauthError ? { oauthError } : {}),
    };
  },
  head: () => ({ meta: [
    { title: "Sign in — Staggerly" }, { name: "description", content: "Sign in to plan and run your drip-feed schedules." },
    { property: "og:title", content: "Sign in — Staggerly" }, { property: "og:description", content: "Sign in to plan and run your drip-feed schedules." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: AuthPage,
});

function GoogleG() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(search.mode ?? "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(search.oauthError ?? null);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    if (search.ref) localStorage.setItem(REFERRAL_STORAGE, search.ref);
  }, [search.ref]);

  useEffect(() => {
    const queryParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const callbackError =
      search.oauthError ??
      queryParams.get("error_description") ??
      hashParams.get("error_description") ??
      queryParams.get("error") ??
      hashParams.get("error");
    if (callbackError) {
      setOauthError(callbackError);
      toast.error(callbackError);
    }

    let active = true;
    const goToDashboard = () => {
      if (active) void navigate({ to: "/dashboard", replace: true });
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) goToDashboard();
    });

    void supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) goToDashboard();
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [navigate, search.oauthError]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        void navigate({ to: "/dashboard", replace: true });
      } else if (mode === "signup") {
        const ref = referralCode.safeParse(localStorage.getItem(REFERRAL_STORAGE));
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + "/dashboard", ...(ref.success ? { data: { referral_code: ref.data } } : {}) } });
        if (error) throw error;
        if (data.session) void navigate({ to: "/dashboard", replace: true });
        else setSent(`We sent a confirmation link to ${email}. Open it to finish creating your account.`);
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        setSent(`If an account exists for ${email}, a reset link is on its way.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sign in");
    } finally { setBusy(false); }
  }

  async function social() {
    setOauthError(null);
    setGoogleBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/dashboard`,
        },
      });
      if (error) throw error;
      if (!data.url) {
        throw new Error("Google sign-in could not start. Check your Supabase Google provider settings.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not sign in with Google";
      setOauthError(message);
      toast.error(message);
      setGoogleBusy(false);
    }
  }

  return (
    <div className="optical-shell auth-shell flex flex-col bg-background">
      <OpticalAtmosphere />
      <header className="flex items-center justify-between px-5 py-6 sm:px-10"><Link to="/"><Logo /></Link><Button asChild variant="ghost" size="sm"><Link to="/"><ArrowLeft /> Back</Link></Button></header>
      <section className="flex flex-1 items-center justify-center px-5 pb-12 pt-6">
        <div className="auth-panel optical-surface w-full max-w-md p-6 sm:p-9">
          <p className="optical-eyebrow mb-3 flex items-center gap-2"><span className="optical-live-dot" /> YOUR NEXT WAVE STARTS HERE</p>
          <h1 className="text-3xl font-bold">{mode === "signin" ? "Welcome back." : mode === "signup" ? "Create your account." : "Reset your password."}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{mode === "signup" ? "A fresh start. A rhythm of your own." : mode === "forgot" ? "Let's get you back to your workspace." : "Your workspace is ready when you are."}</p>
          {sent ? (
            <div className="mt-6 text-sm">{sent}<Button variant="link" className="mt-3 px-0" onClick={() => { setSent(null); setMode("signin"); }}>Back to sign in</Button></div>
          ) : (
            <>
              {oauthError && (
                <div role="alert" className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                  {oauthError}
                </div>
              )}
              {mode !== "forgot" && (
                <div className="mt-6 grid gap-2">
                  <Button type="button" variant="optical" className="h-12 [&_svg]:size-[18px]" disabled={busy || googleBusy} onClick={() => void social()}>
                    {googleBusy ? <><Loader2 className="animate-spin" /> Redirecting to Google…</> : <><GoogleG /> Continue with Google</>}
                  </Button>
                  <div className="my-3 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or with email<span className="h-px flex-1 bg-border" /></div>
                </div>
              )}
              <form onSubmit={submit} className={mode === "forgot" ? "mt-6 grid gap-4" : "grid gap-4"}>
                <div className="grid gap-1.5"><Label htmlFor="email">Email</Label><Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                {mode !== "forgot" && (
                  <div className="grid gap-1.5">
                    <div className="flex items-center justify-between"><Label htmlFor="password">Password</Label>
                      {mode === "signin" && <Button type="button" variant="link" className="h-auto p-0 text-xs" onClick={() => setMode("forgot")}>Forgot password?</Button>}</div>
                    <Input id="password" type="password" required minLength={8} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                )}
                <Button type="submit" variant="optical" className="optical-primary h-12" disabled={busy || googleBusy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}<ArrowRight /></Button>
              </form>
              <p className="mt-6 text-sm text-muted-foreground">
                {mode === "signin" ? <>New here? <Button variant="link" className="h-auto px-1 py-0" onClick={() => setMode("signup")}>Create an account</Button></> : <>Have an account? <Button variant="link" className="h-auto px-1 py-0" onClick={() => setMode("signin")}>Sign in</Button></>}
              </p>
            </>
          )}
          <p className="mt-8 flex items-center justify-center gap-2 border-t pt-5 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-live" /> Your account. Your control.</p>
        </div>
      </section>
    </div>
  );
}
