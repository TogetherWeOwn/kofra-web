# Stripe billing specification

Approved USD rates and terms live in the shared [billing policy](../packages/billing-policy/defaults.json)
and [terms template](../packages/billing-policy/terms.json). Production checkout stays off until the
release gates below are met.

## Products, prices, and allowances

Founding Storage Blocks reserve fixed capacity for backup vaults. The monthly base price is billed
upfront every month. The annual base price is billed upfront every year and equals ten monthly
payments. Both terms include downloads up to 3× the reserved capacity per monthly usage period.
Unused allowance expires at the end of each period. Bill downloads above the allowance monthly at
$0.01 per GB. API requests are included. Limit new writes to the block capacity. A capacity limit
does not remove existing files or trigger an automatic storage charge. The first 50 purchased blocks
receive a locked price while their subscription stays active. Open Checkout reservations temporarily
count toward the cap.

| Capacity | Downloads included each month | Monthly price | Monthly Price ID slot           | Annual price | Annual Price ID slot           |
| -------- | ----------------------------- | ------------- | ------------------------------- | ------------ | ------------------------------ |
| 10 TB    | 30 TB                         | $60           | `STRIPE_PRICE_BLOCK_10_MONTHLY` | $600         | `STRIPE_PRICE_BLOCK_10_ANNUAL` |
| 25 TB    | 75 TB                         | $150          | `STRIPE_PRICE_BLOCK_25_MONTHLY` | $1,500       | `STRIPE_PRICE_BLOCK_25_ANNUAL` |
| 50 TB    | 150 TB                        | $300          | `STRIPE_PRICE_BLOCK_50_MONTHLY` | $3,000       | `STRIPE_PRICE_BLOCK_50_ANNUAL` |

Use a separate recurring, fixed-quantity Stripe Price for each block and term. For pay-as-you-go
plans, bill the average of daily stored bytes over the active days of the monthly usage period.
Exclude days before activation and after the service ends. Downloads are included up to 3× that
average, with the same overage rate as the blocks. The minimum applies to the storage line before
adding download overage. API requests are included.

| Monthly meter                | Rate         | Minimum      | Price ID slot                   |
| ---------------------------- | ------------ | ------------ | ------------------------------- |
| Storage                      | $6 per TB    | $1 per month | `STRIPE_PRICE_STORAGE_METERED`  |
| Team                         | $9 per TB    | $1 per month | `STRIPE_PRICE_TEAM_METERED`     |
| Downloads over the allowance | $0.01 per GB | $0           | `STRIPE_PRICE_DOWNLOAD_OVERAGE` |

The slots name server-side configuration for Stripe-issued Price IDs. Supply different IDs in the
sandbox and in production. Validate the Price mode, currency, recurrence, and meter association
against the server's approved catalog before enabling checkout. Stripe prices are versioned by ID.
Changing a price for new customers uses a fresh Price and preserves existing subscriptions.

## Checkout and provisioning

- Require a signed-in workspace owner for Stripe Checkout and the Customer Portal. Keep one Stripe
  customer and at most one active billing subscription per workspace. Look up the customer and
  approved price on the server from the workspace and chosen plan. Serialize checkout attempts for
  a workspace and reuse the open session for the same attempt to prevent duplicate subscriptions.
  Use the Portal for payment methods and invoices. Apply plan changes and cancellation in the
  console so they follow the committed base term and capacity limits.
- For monthly terms, create the subscription in hosted Checkout with the monthly base or storage
  meter and the monthly download overage meter. For annual blocks, Checkout starts the annual base
  in flexible billing mode. After the first invoice is paid, attach the monthly overage item
  idempotently to that subscription. Stripe Checkout currently requires aligned intervals when
  creating a subscription. Use the overage item's monthly period boundaries for downloads, including
  on annual terms. Enable storage only after the metered item is attached and ready.
  [Stripe mixed interval subscriptions](https://docs.stripe.com/billing/subscriptions/mixed-interval)
- Verify webhook signatures against the raw request body and check event mode. Record the event
  durably by event ID before acknowledging it. Treat `checkout.session.completed` as a signal to
  reconcile the server-created session and its workspace mapping. In every case verify the active
  subscription, matching customer, approved prices, and ready subscription items. Blocks also
  require a paid initial invoice. Metered-only Storage and Team may begin without an initial
  invoice. Require a completed session with a payment method saved for recurring charges before
  provisioning those plans. The Checkout return page shows the status while confirmation is pending.
- On `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, and
  `customer.subscription.deleted`, fetch the current Stripe state for the mapped subscription.
  Serialize changes per workspace and apply each entitlement transition idempotently so duplicate
  or late deliveries cannot reverse a newer state. Reconcile pending and failed events against
  Stripe, using the same transition logic.

## Usage reporting and invoices

1. Record daily storage snapshots and bytes delivered to customers. Use decimal units (1 TB is
   1,000 GB, and 1 GB is 1,000 MB). For partial periods, use the days when storage was active.
   Apply the allowance to the period's total downloads in bytes before rounding. Billable download
   overage is the positive difference between bytes delivered and the allowance.
2. Close each usage period using the Stripe subscription item's UTC period boundaries. Convert the
   period's average storage and download overage to whole MB, rounding to the nearest MB once.
   For active pay-as-you-go plans, floor the billed storage quantity to the configured monthly minimum divided by the plan’s storage
   rate, rounded up to whole MB. Calculate the download allowance from
   actual average storage before applying the floor. Use summed Stripe meters with decimal unit
   amounts of 0.0006, 0.0009, and 0.001 cents per MB respectively. Stripe rounds the line totals to
   cents. Show customers TB and GB in the console.
3. Store one immutable report and a separate delivery record per workspace, environment, meter, and period.
   For each report, send the same quantity and timestamp (the final second of the period) with a
   stable meter event identifier and request idempotency key. Record acceptance and retry with the
   same values within Stripe's deduplication window. If a response is still ambiguous after that
   window, reconcile against Stripe before any correction. Keep a durable uniqueness constraint
   beyond Stripe's window and avoid sending a second event on an unverified outcome. Route reports
   older than Stripe's meter timestamp limit to the invoice adjustment process.
4. Hold draft usage invoices until the report has settled and invoice quantities match the ledger.
   Stripe aggregates events asynchronously. Check meter summaries and invoice lines, surface
   mismatches, and treat late data or finalized-invoice corrections as auditable adjustments.
   Validate this sequence for a month that closes on the same day as an annual renewal.
   [Stripe usage recording](https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage)

## Dunning, cancellation, and recovery

When an invoice fails, update the workspace's billing status and notify the owner with a link to
update payment in the Customer Portal. Keep access during the configured Stripe retry period. On
retry exhaustion, set the subscription to unpaid and make the workspace read-only. Preserve
downloads for recovery and keep recording them under the monthly allowance and overage rules.
Restore writes when Stripe confirms all overdue invoices are paid and the subscription is active.
After 14 days of failed payments, the account becomes read-only. If payment stays unpaid for
another 30 days, the subscription ends. The download window then lasts 30 days, with warnings
seven days and one day before deletion. Apply the approved cancellation and withdrawal terms
and settle final usage before closing an account. Storage enforcement and permanent deletion need
a verified tenant-scoped implementation before launch.

## Release gates

- Keep `BILLING_ENABLED=false` in production. The console sends owner operations through the private
  API binding. The API accepts sandbox keys only in the staging preparation release.
- Require the seller legal name, address, support email, and a verified backup purge window before
  enabling billing. Rehearse prices, tax, consent, withdrawal, and the storage lifecycle in Stripe’s
  sandbox and verify invoice reconciliation before enabling the meter event flag.
- Rehearse all six block prices plus Storage and Team in Stripe's sandbox. Verify webhook delivery
  before and after payment, duplicates and out-of-order events, zero and excess usage, invoice
  totals, dunning and recovery, cancellation, and rollback. To roll back, stop new Checkout
  sessions and new live submissions. Preserve billing records and reconcile pending Stripe work
  before resuming. Turning off the app flag alone does not stop existing Stripe renewals or retries.
