# Affiliate accounting
- Keep attribution immutable and scoped to new signups; this prevents existing deposit histories being reassigned.
- Credit commissions only through approved-deposit triggers with serialized referral rows; this preserves the first-five cutoff under concurrent approvals.
- Keep affiliate funds separate until idempotent wallet transfer or reserved withdrawal; this prevents withdrawing earnings already spent on orders.
- Record payouts only after an admin sends money and supplies a bank reference; marking paid is not a payment-provider transfer.