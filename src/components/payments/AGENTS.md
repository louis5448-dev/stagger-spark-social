# Payment flow
- UPI submissions never credit wallets; service-role review_payment_deposit locks each request and uses wallet_apply exactly once after admin approval.
- Telegram callbacks require the webhook secret, configured private-chat sender, and a current database admin role; this prevents forwarded buttons from granting credit.
- Display the owner's uploaded QR through an asset pointer, preserving the QR pattern; hiding the UPI label does not conceal it from scanners.