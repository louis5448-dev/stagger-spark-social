# Current build
- [x] Restore the missing shared logo using a current-project asset, preserving existing effects.
- [x] QR deposits and admin/Telegram approval: existing UPI ID approved; signed-in submission, rejection and customer read-back verified; webhook registered and rejects unsigned requests; 109 tests and lint pass.
- [ ] Real paid deposit approval from Telegram: needs owner's bank-verified payment and callback tap; no simulated wallet credit was added.
- [x] Embed the existing optional Apify preview and verified baseline in Pro New order.
- [x] Give verified Pro members owner-scoped provider and saved-bundle Copilot guidance without retail checkout tools.
- [x] Restore and verify the managed every-minute scheduler (active job 1); unauthenticated calls return 401.
- [x] Verify remaining Pro changes: 101 tests pass, lint clean, preview build OK, signed-out Pro access redirects to sign-in without runtime errors.
- [ ] Live signed-in Pro provider/bundle/order/Apify/Copilot check: blocked by fresh remix with zero users, Pro memberships and connected panels; do not create the first admin as a test account.
- [x] Dashboard category cards filter matching orders, with All and separate cancelled/attention categories.
- [x] Apify New Order preview controls, visible loading, bounded faster polling and fresh cockpit tracking; Integrations unchanged.
- [x] Automatic persisted FX rates, INR admin costs/balances and correctly converted markup; preserve wallet/order history.
- [x] Supported SMM auth/protocol detection with safe errors, no duplicate orders and no security bypass promises.
- [x] Admin Backup services and finder, primary-first two-retry collision queue with unchanged customer charges.
- [ ] Portability guide and verification; current full database data awaits official export upload (user agreed).
- [x] Run rule tests, lint, typecheck and browser checks, then commit.
- [ ] Live check with a real provider: needs the owner to sign up (first account becomes admin) and add the provider key.

- [ ] Update PANEL_KEY_SECRET via secure form (after remix)
