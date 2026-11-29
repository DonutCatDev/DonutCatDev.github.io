# Bakugan staging acceptance and production pilot

The production frontend is deliberately still configured with `apiOrigin:null`. The static tools and help page are already live. On November 29, an anonymous staging readiness probe passed, but a comparison of the served staging service client found it did not contain the current deletion or rate-limit handling. Redeploy the current staging Worker and Pages artifact before recording acceptance. The Worker now reports a release fingerprint in health; the current service probe requires that fingerprint. The main-site `npm run staging:verify` also compares the public account-client scripts against the pinned release checksums. Both new verifiers confirmed the live staging deployments are older than the current local releases. A successful probe of an older deployment is not evidence of current release acceptance.

**Deployment update:** Later November 29, the owner authorized staging deployment. Worker commit `5eba3c6` and site commit `e7b99b7` were deployed to the existing staging resources, migration 0003 applied, and both verifiers passed against the live custom staging hostnames. The new release is ready for the browser acceptance checks below; production configuration was independently confirmed still disabled.

## Preparation

1. Push the committed service and main site changes (and any outstanding dependency commits first), then deploy the staging Worker with the verified existing `wrangler.staging.toml`. Apply any still-pending staging migrations (0003 was introduced by the privacy milestone; no migration is introduced by the production-pilot release). Build/deploy `_site-staging` to `bakugan-suite-staging`, not the production site.
2. Run `npm run staging:probe` in the services repository and `npm run staging:verify` in the main site repository. They use only anonymous reads, no real account credentials. Record the passed release commits, not user IDs or cookies.
3. In the main site repo run `npm run staging:fixtures` (or the portable Node command `node scripts/dev/staging-fixtures.js`). The ignored `test-results/bakugan-acceptance/` folder contains deterministic synthetic backups and a `manifest.json` with expected quantities and binder/deck labels. These are never packaged into the public site. Files use exact existing catalog identities but synthetic quantities, notes, and draft titles. Deck drafts are not claims of tournament legality.
4. Use two consenting Discord identities in separate browser profiles; if needed, add the second user's ID to the **existing full** staging allowlist secret (retain the first user's ID, do not paste IDs/secret in chat). Use only the staging hostname. Do not use a valued collection or delete a real account.

## Acceptance checks

| Test | Procedure | Pass condition |
| --- | --- | --- |
| Separate accounts | A imports `inventory-a-100.json` and `decks-a-2.json`; B imports `inventory-b-100.json` and `decks-b-2.json`. Open the account workspace, review each import, sync explicitly. | A & B each see 100 distinct inventory entries and 2 decks. Manifest check item and binder names are distinct. Neither account sees the other's quantities, private notes or binds; guest data unaffected. |
| Cross-device | On a second private browser/device sign in as A, open the saved collection and library, change one quantity and sync. Return to first device and refresh saved account. | The revision and exact quantity agree; B unchanged. |
| Revision conflict | Make different edits to the same revision in two A tabs, sync each. | One saves, the other reports conflict and preserves draft until review. |
| Shares and backup | Publish a selected list and deck, open links signed out, then revoke; download both saved backups and import into a disposable guest profile. | Only intended snapshot visible; old links unavailable after revocation; saved backup recovery retains data. |
| Account removal | Only after disposable B finishes testing and keeps any desired synthetic backup, use the delete confirmation flow. First cancel or mistype DELETE, then confirm deliberately. | B's online data, sessions and links removed; A and guest data intact. Re-sign-in B opens an empty account. |
| Moderate collection | Import `inventory-1000.json` into disposable A; choose replace only after reviewing preview and ensure no valued data present; sync, reload and verify 1,000 entries then edit one item. | Save/read/update succeeds, no lost draft or unexpected guest changes. |
| Large collection | Repeat with `inventory-5000.json` (about 1.36 MB), then import `decks-30.json` into a disposable deck workspace. | Verify sizes and content on reload; observe actual latency and errors. If a save is unavailable, retain draft, record the result and do not repeatedly retry. |

After each size and normal activity, record aggregate Worker CPU percentile/error/request and D1 read/write/storage metrics from the Cloudflare dashboard. This is manual normal use, not an automated load test. The local test succeeds for a 3.1 MB synthetic document but does not prove the 10 ms hosted Free CPU budget. Keep accounts/links and test documents private. If no second approved tester is available, complete the independent size and recovery tests while arranging one; do not report multi-account acceptance as complete.

## Production pilot

Follow the service repository's `docs/production-rollout.md`. Provision a separate empty D1 and Discord application, generate the distinct production configuration in allowlisted pilot mode, deploy the API and check its anonymous health/readiness. After staging acceptance and owner approval, a focused frontend release sets the production API origin, explains invite-only access, and enables pilot selection. Public registration is a subsequent explicit Worker mode change and owner rollout. Keep GitHub Pages and Cloudflare staging separate; never change apex DNS or move staging data.
