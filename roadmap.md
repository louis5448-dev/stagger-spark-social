# Testing readiness
- [x] Focused backup recovery: persisted retry sequence, no automatic task pause, unchanged quantities; 145 tests and lint pass.
- [ ] Full-order organic timeline shifting waits for the owner's next request; not included in the focused backup fix.
- [ ] Previously paused orders need owner review of uncertain provider sends before manual recovery; do not silently resume old paid orders.
- [ ] Restore managed Google sign-in for Lovable testing.
- [ ] Multi-provider discovery/sync live testing waits on owner credentials and provider access; backup recovery now retries ambiguous replies under the owner's explicit risk acceptance.
- [ ] Check managed cron, Cloud functions, Pro screens and Copilot.
- [ ] Run tests, lint, typecheck and browser checks; save changes.
- [ ] Canonical Cloud client connection: supported rebind requires workspace integration/project permissions.
- [ ] Real provider orders: owner must connect valid provider keys and fund provider accounts; no paid orders created by automated checks.
