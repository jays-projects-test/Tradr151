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
## Catalogue staging (27 Dec 2026)
- Fresh Supabase project: 004_catalog_staging.sql adds two private tables and a service-only SECURITY INVOKER RPC for atomic page upsert plus compare-and-swap checkpoint. No card printing is verified by a catalogue list record; edition/finish must be matched independently. No images, gameplay text, guide prices or sold prices enter staging.
- The PkmnPrices list endpoint charges per returned card, supports keyset pagination and permits up to 100 rows per page. The worker requests English and at most 50 rows by default, preserves 100 allowance credits by default, and sets the allowance-only header to prohibit use of prepaid credits. It stops on 429, invalid data, failed storage or completed cursor. A single worker should be scheduled to avoid concurrent duplicate upstream requests; the database CAS detects stale commits but does not itself cap API calls across workers.
- Run `node --test scripts/market-engine/pkmn-catalogue.test.mjs` (10 passing synthetic tests). `catalog-staging-test.sql` is rollback-only and passes on the fresh empty database. The provider connection diagnostic returned HTTP 200 on 27 Dec 2026; actual ingestion and scheduling have NOT been enabled.
- The provider terms (https://www.pkmnprices.com/terms) limit Free to personal/non-commercial projects. The intended product is commercial, so the importer requires explicit confirmed rights AND a paid plan before requesting catalogue pages. No purchase or upgrade is made by the worker. Verify downstream marketplace rights separately before exposing data. API docs: https://www.pkmnprices.com/docs/cards and https://www.pkmnprices.com/docs/rate-limits.
- Next: investigate TCGdex factual card metadata under its MIT database licence as an independent low-cost catalogue source; avoid reproducing artwork or card text and preserve the licence notice. Build exact provider mapping and an authorized server scheduler, then run a real ingestion pilot only when rights are established.

## Sold-data request gate (31 Dec 2026)
- `fetchPsa10Page` defaults to blocked. It requires explicit `authorizedIngestion: true` and `confirmedRights: true` before even checking quota. These are server-side deployment gates, not end-user input or evidence of a licence. Leave them disabled until separate approval and documented rights.
- It checks the current plan and allowance on each page, rejects Free/unknown plans, sends `x-credits-source: allowance` on every request, caps pages at 20, and leaves at least 100 daily allowance credits in the preflight budget. It rejects malformed quota/page/cursor responses and does not retry 429. Quota is shared across keys; preserve the reserve reliably by using a single serialized worker (concurrent callers can race the quota snapshot). No provider calls, subscription upgrades, prepaid credits or production writes were made while testing. Tests use synthetic responses only.
