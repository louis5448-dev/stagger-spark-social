import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { REFERRAL_STORAGE, referralCode } from "@/lib/affiliate";
import { claimReferral } from "@/lib/affiliate.functions";

export function ReferralClaim() {
  const claim = useServerFn(claimReferral);
  useEffect(() => {
    const stored = localStorage.getItem(REFERRAL_STORAGE);
    const parsed = referralCode.safeParse(stored);
    if (!parsed.success) return;
    claim({ data: parsed.data }).then(() => localStorage.removeItem(REFERRAL_STORAGE))
      .catch(() => toast.error("Referral linking was unavailable. Refresh to retry."));
  }, [claim]);
  return null;
}