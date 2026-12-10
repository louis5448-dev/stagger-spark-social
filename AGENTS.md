<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Linting

The `lint` script runs Oxlint with the rules in `oxlint.config.ts`.
Run it after changing code and fix each finding in the code: do not disable a
rule, add an ignore or add a cast. Fix type errors first.

Common findings:

- Unhandled promise: `await` it, return it or give it a `.catch()`. Use `void`
  only when a failure needs no handling.
- `as` cast: check the value instead.
- `sort()` or `reverse()`: use `toSorted()` or `toReversed()`.
- Impure render: read the clock, random values and refs in an effect or a
  handler.
- Component defined inside a component: move it to module level.
- File over 600 lines: move a component, hook or helper into its own file.


- Keep the shared logo typography live and its icon in a project asset pointer; this keeps the name crisp at small sizes while reusing the same icon for the favicon.
- Animate branding through shared CSS gradient tokens and an asset-masked icon overlay; this preserves live typography, the existing icon, and reduced-motion behavior.
- Keep premium public-page effects in shared CSS tokens and reuse the existing Button variants; this keeps visual changes separate from order and authentication logic.
- Mount touch feedback once in the root using passive presentation-only listeners and temporary pointer-transparent overlays; this covers links and portaled controls without changing handlers or navigation.
- Scope optical tokens to public/admin shells and customer tokens to .customer-workspace; this isolates customer presentation without changing authentication or delivery.
- Order delivery runs from the managed every-minute schedule calling /api/public/scheduler/tick; this keeps pacing going with every browser closed.
- Admin authorization uses public.user_roles and server-verified has_role checks; shared admin visibility stays in RLS while privileged writes recheck the role inside server functions.
- Admin access changes use a service-role-only atomic RPC with serialized role checks, self-removal prevention, and activity logging; this prevents concurrent changes from removing every administrator.
- Campaign drafts persist an AI Gateway review tied to plan_revision; generation, regeneration, and edits refresh it, and approval requires a matching current review so changed plans cannot bypass warnings.

- Customer services are read from a retail-only catalog synchronized from explicitly assigned admin services; this prevents provider credentials, names, IDs and wholesale prices from entering customer catalog responses.
- Provider functions and raw panel/service access are admin-only until Pro authorization exists; this prevents hidden customer controls from being bypassed.
- Label sent run quantities as submitted, not delivered; provider acceptance alone does not prove fulfillment.
- Customer dashboard metric surfaces use scoped studio tokens and actual order counts; this enriches empty states without inventing growth, wallet balances, or fulfillment claims.
- The first account to sign up while no admin exists gets admin via the on_auth_user_created_role trigger on auth.users; later admins are granted through admin_set_access.
- Customer orders go through the placeCampaign server function, which reprices from stored selling rates, checks every run against the service limits and debits the wallet before the order starts; only admins may write tasks, task_metrics or runs directly. This prevents free or mispriced orders.
- Wallet balances change only through the service-role wallet_apply database function, which locks the wallet, refuses a negative balance and records a transaction; this keeps money atomic and auditable.
- Refunds go through refund_task_unsent and refund_run_remains, which stamp runs.refunded_at; this pays each unsent or undelivered run back once only.
- Customer pricing, auto runs and the pattern risk score live in src/lib/order-plan.ts and are used by both the order page and the server; this keeps shown and charged numbers identical. The risk score describes the plan's shape only and must not be presented as a platform-detection guarantee.
- Wallet top-ups are written only after the Razorpay connector is linked; never add a simulated or test path that credits a wallet.
- Keep the interim funding and support contact in src/lib/support.ts and use external links for Telegram; navigation must never mutate balances or imply verified payment.

- Copilot inherits customer workspace palette; scope its atmosphere, glass and motion to .copilot-studio, with pause and reduced-motion support, to avoid changing chat or order behavior.
- Schema changes go through migrations; it was rebuilt from generated types and call sites, so fix the schema, not the caller.
- Signed-in roles cannot select panels.api_key_ciphertext; client queries list panel columns, never select("*").
- wallet_transactions is append-only by trigger; correct mistakes with a new adjustment row.
- Never create a test account while no admin exists: the first sign-up takes the admin role.

- Configure retail delivery pools through admin_set_service_pool; its serialized validation enforces platform, engagement, type and batch limits so alternation cannot send the wrong service.
- Record dispatch_panel_id on accepted runs and use it for status polling; a fallback may use a different provider from the original metric.
- Keep customer delivery reads on delivery.functions DTOs and safe column grants; raw provider IDs, errors and log details remain admin-only.
- Per-customer Apify BYOK uses encrypted user_integrations, claim_reel_preflight and bounded cached Actor jobs; unique claims prevent duplicate paid lookups and integration failures never block delivery.
- Lock only a fresh server-owned reel snapshot during placement; platform counts include organic activity and provider acceptance is never reported as fulfillment.
- Split order presentation into OrderSections and TaskSchedule while mutations stay in the owning route; this keeps the screens below the source size limit without altering workflow.
- Runs go primary → 2 retries on active-link rejection → backups in order → requeue, never fail; customers pay only their chosen retail service and never see backup or active-order details.
- Convert provider money to INR from cached currency_rates; never invent a rate.
- panels.api_adapter stores only the verified request shape; never retry an order in another format after an unclear reply.
- After a remix, re-create the on_auth_user_created_role trigger and the every-minute scheduler job.
