# Cloudflare infrastructure and account API

**Fresh-chat context (2026-11-29).** Primary workspace: `S:/Bakugan/website_stuff/bakugan_services` (baseline `5ccd316`). Site: `S:/Project/donutcatdev.github.io`; client config belongs to `S:/Bakugan/website_stuff/bakugan_collection`. Read per-repo `AGENTS.md`; commit validated changes locally, dependency commits before main-site pins, owner pushes manually. Existing staging deployment is authorized; avoid unrelated infrastructure, billing changes or production rollout without owner direction.

## Architecture and current configuration

The user selected Workers + D1 for low cost. Supabase was a prior local experiment retained in history at `7f49ddf`, not a live backend. Production static hosting remains GitHub Pages. Use the existing separate resources, not a single Worker serving both static frontend and API.

| Resource | Staging | Production |
| --- | --- | --- |
| Frontend | `https://baku-stage.donutcat.org` | `https://donutcat.org` |
| Static host | Pages project `bakugan-suite-staging` (Direct Upload) | GitHub Pages |
| Worker | `bakugan-services-staging` | `bakugan-services` |
| API custom domain | `https://baku-api-stage.donutcat.org` | `https://baku-api.donutcat.org` |
| D1 database | `bakugan-services-staging` | `bakugan-services` |
| Access | Explicit staging tester allowlist | Public Discord sign-in |

Workers have a `DB` D1 binding, environment-specific rate-limit bindings, daily cleanup trigger. Only the API hostname belongs on the corresponding Worker; staging frontend hostname belongs on Pages. Workers.dev and previews are disabled. Staging and production have separate Discord apps, sessions, databases and allowlists. Do not modify apex/www DNS or copy staging data to production. During setup, Cloudflare schedule API error 10063 required initializing the workers.dev subdomain via the dashboard; a 503 staging frontend probe was traced to missing/misassigned frontend Pages hosting. Correct topology is above, not both custom domains on the same Worker.

The owner confirmed hosted staging acceptance passed, authorized production provisioning and restricted pilot deployment, saved production secrets, and approved preparing the production frontend. All three migrations were applied to production and staging. Production secret-bearing Worker version deployed to 100%; anonymous readiness and OAuth start were verified. The invite-only frontend release was verified live on December 3 before the approved public rollout below. Actual production sign-in with a newly eligible account has not been independently verified.

## Contract and module map

**December 3, 2026 update:** The owner authorized public production Discord sign-in. Deployed `bakugan-services` version `c597b6c9-5430-4036-9acd-cc9d206a1eae` in `public` mode with the same D1, rate limits, domain, OAuth application, secrets and cleanup schedule. Production readiness and OAuth start redirect passed; staging readiness passed independently. No schema or data migration occurred. The prior allowlist remains available for rollback. The local collection release `2026-12-03-account.20` updates frontend access messaging and requires the owner's dependency-first Git push; real new-user OAuth completion remains to be checked.

- `src/worker.js`, `auth.js`, `store.js`, `contract.js`, `deck-store.js`, `deck-contract.js`, `traffic.js`, `release.js`: versioned `/v1/` API, session and auth, atomic inventory/deck storage, validation, rate limits and release fingerprints.
- `migrations/0001_collection.sql`, `0002_decks.sql`, `0003_minimize_revoked_receipts.sql`: account/inventory/publications, deck library/snapshots, revoked receipt minimization. Conditional D1 writes use revisions and chunked documents; exact mutation IDs resolve uncertain latest receipts. D1 batches prevent stale writers replacing current chunks. Keep guest/local storage independent; server verifies expected account header for authenticated requests, not a client-selected owner.
- Private account data and immutable unlisted public projections remain separate. Account deletion cascades; revocation removes snapshot contents while retaining minimal receipt tombstones. See support handoff for restore implications.
- `wrangler.toml` local, `wrangler.staging.example.toml` template; already configured ignored `wrangler.staging.toml` and `wrangler.production.toml`. Do not overwrite known-good local configs or expose secret values. Verify target and use `npm run staging:check` / `production:check`.
- Staging frontend build overlays API config separately. `npm run staging:probe` (service) and `npm run staging:verify` (site) are anonymous readiness/checksum probes; they don't establish real OAuth or isolation. `npm run production:probe -- --enabled` checks expected pilot frontend state.

## Cost and operation

Stay on Free unless owner decides otherwise. Historical Free limits checked 2026-11-26: 100k Worker requests/day, 10ms CPU/invocation, 5M D1 rows read/day, 100k written/day, 500MB/database, 5GB total; seven-day Time Travel. Verify current pricing/limits before decisions. Native rate limits: 30 auth/minute/network, 120 other API/minute/network, 30 ordinary mutations/previews/minute/account; recovery/logout/revoke/delete retain separate access from mutation counter, network limit still applies. Location-local counters are approximate. Don't promise free service indefinitely. Hosted aggregate CPU/error/usage measurement remains important; local 3.1MB synthetic runtime success does not prove Free CPU capacity. Earlier D1 metrics show small staging volume, not load testing.

## Development workflow and pending work

- Node >=22.13; `npm test`, `npm run lint`, optional `npm run test:runtime` (pinned Miniflare/workerd, synthetic OAuth/D1). The Windows machine has ignored portable Node `S:/Bakugan/website_stuff/bakugan_services/.local-tools/node-v24.22.3-win-x64/node.exe` and Wrangler `4.168.0` in `.local-tools/node_modules/wrangler/bin/wrangler.js` if PATH lacks them.
- Stage Worker deployments target existing `wrangler.staging.toml`; check migrations and release compatibility, deploy updated Worker before frontend when required, probe. Site: `npm run build:staging`, verify isolated stage API config, deploy `_site-staging` to `bakugan-suite-staging`, run `npm run staging:verify`. Keep production untouched absent specific authorization. Don't run automated load tests against live environments.
- Next: verify deployed production pilot frontend and consenting production pilot login, observe normal-use metrics and errors, complete any remaining operational recovery exercises using disposable data, decide if broader registration is appropriate only with owner approval. Public mode is explicit; rollback can close online access without deleting records, and public links may remain readable.

Read service `docs/staging.md`, `docs/production-rollout.md` (dated provisioning updates override historical intro), `docs/contract.md`, `docs/traffic-budget.md`, `docs/support-recovery.md`; site [staging acceptance](../plans/2026-11-29-bakugan-staging-acceptance.md), [traffic decision](../decisions/2026-11-29-bakugan-traffic-budget.md). For credential flows see [Discord authentication](03-discord-authentication.md).

**Suggested opening prompt:** “Continue Cloudflare account-service development from this handoff. Inspect existing configurations without exposing secrets, validate current environment targets, and develop/test the requested feature in staging. Keep cost low and production invite-only; commit locally.”
