# Tradr151 market engine — phase 1

This is an additive backend foundation, not a live sold-sales feed or a public API. The existing app, workspace sync, JSON market guide data, and existing Actions remain unchanged.

## Database
- `001_foundation.sql`: server-only canonical printings, provider mapping (card ID + exact variant), completed transactions, separate guide/asking observations, population snapshots, ingestion runs and checkpoints. Existing project tables are untouched.
- The rolling PSA 10 view uses exact completed sales with known GBP amounts and a minimum of 3 samples. The sample count and last sale date are available. No price is manufactured when coverage is low.
- All new tables have RLS enabled and grants revoked from anonymous and authenticated users; only server-side service role credentials can write. Do not copy a service key into GitHub Pages or a frontend.
- `smoke-test.sql`: rollback-only fixture (not production data). Run after applying the foundation to confirm aggregation and permissions.
- Apply the SQL once using the Supabase project's migration interface and keep the resulting migration history. Do not rerun on an already migrated database.

## Provider adapter
Run `node --test scripts/market-engine/pkmnprices.test.mjs` (Node 22).

The adapter reads bounded pages of PSA 10 eBay-comps data from PkmnPrices, checks exact attribution, verified variant mapping, known sale type, original currency, listing identity and provider timestamps. It rejects ambiguous rows; GBP conversions for USD/EUR require independently sourced daily FX rates. It is not scheduled or connected to live storage yet. The initial fetch and incremental/correction queries are separate. Corrections can change a grade or variant, so process the unfiltered correction feed and invalidate previously accepted rows when they no longer qualify; periodically reconcile removals, which the provider does not emit. Do not advance checkpoints before all pages and writes succeed. Deduplicate by marketplace and listing ID conservatively; multi-quantity listings cannot be assumed to represent distinct transactions.

## Next implementation steps
1. Confirm provider commercial display/caching rights, obtain an authorized server-side API key, set a credit budget, and select a pilot coverage of verified English and Japanese printings (focus on PSA 10).
2. Populate exact printing and provider mapping, backfill completed sales, handle corrections and removals, add a dated FX source and test against real comps. Never infer edition, finish, language, or grade from similar names.
3. Build a bounded scheduled server-side job with retries, lock/idempotency, quota handling, run logs, and freshness alerts. Start daily because provider price coverage is typically daily; only increase refresh frequency when supported.
4. Publish read-only, approved aggregate endpoints (7/30/90/365-day returns, median, average, sample count, liquidity, population and gem metrics) using secured service access. Never expose raw licensed data wholesale or private transaction records.
5. Connect app views only after acceptance tests pass, retaining guide-price labels and missing-data states. Preserve existing portfolio/account experience.

Provider reference: https://www.pkmnprices.com/docs/ebay-listings ; terms: https://www.pkmnprices.com/terms. No credentials or paid-data records are committed.