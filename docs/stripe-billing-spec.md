# Stripe billing specification

The approved [refund and cancellation terms](../packages/billing-policy/terms.json) remain in
effect for the plans they describe. The new prices are pending. Production checkout stays off
until the release gates below are met.

## Products, prices, and allowances

Pay-as-you-go storage and excess downloads are billed monthly in arrears. There is no free
storage tier, and an account needs a paid plan or an initial payment before any upload.

The approved catalog can contain any mix of metered and fixed-capacity plans. A metered plan
has a monthly price per TB and a monthly minimum. A fixed plan has a monthly list price for
its capacity and one or more configured terms. Fixed terms may be one year, two years or three years. Each term is paid up front and maps to its own recurring licensed Stripe Price.

A fixed term with omitted `TERM_DISCOUNT_PCT` uses 0%. Each configured longer term
must have a strictly larger discount, including when the shorter term uses that default. Discounts range from 0% up to
100%, excluding 100%. Percentages allow two decimal places. Apply the term discount, then
the optional extra Founders discount, rounding to the nearest cent after each step. Apply
the optional first-term-only discount last, with the same rounding. It must match a Stripe
coupon that applies once to the base product. Renewals use the term and Founders discounts.

Fixed plans without Founders pricing omit both Founders settings. When configured, the cap is
shared across the plan’s terms. The console counts spots from active Founders subscriptions.
The picker labels this count as the spots before Checkout holds. A hold can temporarily
reserve one of those spots. Checkout reserves a slot atomically against active subscriptions
and holds across all workspaces. Verified expiration releases a hold and a confirmed
subscription end releases a sold slot. Stripe keeps the subscribed rate while a Founders
plan stays active. Other plans follow the approved price-change notice process.

The release reads `KOFRA_BILLING_CATALOG`. Each entry in `PLANS` supplies `id`, `label`,
`monthly_cents`, and its `terms`. Fixed plans supply `capacity_tb` and may supply `FOUNDERS_LIMIT` and `FOUNDERS_DISCOUNT_PCT`.
Metered plans supply `minimum_monthly_cents` and use one monthly term with a zero discount. A term supplies `months`
and may supply `TERM_DISCOUNT_PCT` and a `first_term` object with
`FIRST_TERM_DISCOUNT_PCT` and `coupon_id`.
The catalog also supplies `PRICE_EXTRA_PER_GB` and `DOWNLOAD_MULTIPLE`.

Provide `STRIPE_PRICE_<PLAN>_<MONTHS>M` and the matching tax-inclusive variant in
`STRIPE_PRICE_IDS`. Metered plans also require `STRIPE_METER_PLAN_<PLAN>`. The picker prefers a selectable one-year
fixed term by default. Otherwise it uses the first selectable offer from the API.
If the API offers no selectable plans, the picker leaves the selection empty. Each Checkout
stores its quote so a later catalog change leaves prior purchases on their agreed rate.

## Checkout and provisioning

- Require a signed-in workspace owner for Stripe Checkout and the Customer Portal. Keep one Stripe
  customer and at most one active billing subscription per workspace. Look up the customer and
  approved price on the server from the workspace and chosen plan. Serialize checkout attempts for
  a workspace and reuse the open session for the same attempt to prevent duplicate subscriptions.
  Use the Portal for payment methods and invoices. Apply plan changes and cancellation in the
  console so they follow the committed base term and capacity limits.
- For pay-as-you-go, create the subscription in hosted Checkout with the storage meter and
  monthly download overage meter. For fixed blocks, Checkout starts the licensed base
  in flexible billing mode. After the first invoice is paid, attach the monthly overage item
  idempotently to that subscription. Stripe Checkout currently requires aligned intervals when
  creating a subscription. Use the overage item's monthly period boundaries for downloads, including
  on annual terms. Enable storage only after the metered item is attached and ready.
  [Stripe mixed interval subscriptions](https://docs.stripe.com/billing/subscriptions/mixed-interval)
- Verify webhook signatures against the raw request body and check event mode. Record the event
  durably by event ID before acknowledging it. Treat `checkout.session.completed` as a signal to
  reconcile the server-created session and its workspace mapping. In every case verify the active
  subscription, matching customer, approved prices, and ready subscription items. Blocks require a collected base invoice. Metered plans require a completed session, a saved
  payment method, and a verified first payment before allowing uploads. The API denies requests
  for a new upload-capable key without verified payment. The S3 data plane must also enforce
  payment per request before activation. The Checkout return page shows the status while confirmation is pending.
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
   amounts derived from the approved storage and download rates in the catalog. Stripe rounds the
   line totals to cents. Show customers TB and GB in the console.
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
- Require measured fixed, variable storage, ingest and download costs. The first charge and renewal
  for each offer must meet the configured margin floor, including each discount and the full
  included-download allowance. Gross margin divides the difference between price and modeled cost by
  price. Each offer bears fixed monthly cost, variable storage cost and its full included downloads.
  The model includes one initial ingest for the prepaid first term and one ingest of the modeled
  volume each PAYG month. PAYG validation checks the crossover from the minimum to the metered
  price and the marginal rate. The download overage price per GB must also meet the margin floor
  for every plan, including fixed blocks. The minimum allowed floor is 50%.
- Rehearse every approved fixed-term and usage-based price in Stripe's sandbox. Verify webhook delivery
  before and after payment, duplicates and out-of-order events, zero and excess usage, invoice
  totals, dunning and recovery, cancellation, and rollback. To roll back, stop new Checkout
  sessions and new live submissions. Preserve billing records and reconcile pending Stripe work
  before resuming. Turning off the app flag alone does not stop existing Stripe renewals or retries.
