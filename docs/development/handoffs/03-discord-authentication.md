# Discord OAuth, account identity and session continuity

**Fresh-chat context (2026-11-29).** Start in `S:/Bakugan/website_stuff/bakugan_services`, with `bakugan_collection`, `bakugan_deckbuilder` and main site `S:/Project/donutcatdev.github.io` available for client integration. Read `AGENTS.md` in each affected repo; commit locally after tests and leave pushing to the owner. [Cloudflare handoff](02-cloudflare-services.md) describes the exact deployed topology; [Discord sharing](04-discord-sharing.md) is a different scope. No bot is currently provisioned.

## What exists

One Discord OAuth identity is used across all Bakugan tools. This avoids a separate paid identity provider and does not require a Discord account for guest browsing. The Worker uses authorization-code flow, `identify` only, S256 PKCE, single-use expiring D1 state, fixed redirects and server-generated sessions. It stores a verified provider subject, opaque internal account ID and hashed session token, not provider access/refresh tokens, username or email. Host-only HttpOnly Secure SameSite=Lax cookies are scoped to the environment API hostname; writes require exact allowed frontend Origin and expected-account assertion (`X-Bakugan-Account`). Never identify a user by display name or accept a browser-supplied owner ID as authority.

| | Staging | Production |
| --- | --- | --- |
| Frontend | `https://baku-stage.donutcat.org` | `https://donutcat.org` |
| Worker | `bakugan-services-staging` | `bakugan-services` |
| Exact callback | `https://baku-api-stage.donutcat.org/v1/auth/discord/callback` | `https://baku-api.donutcat.org/v1/auth/discord/callback` |
| App | Existing staging-specific Discord app | Separate production app, Application ID `1576505859758886983` (public identifier, not secret) |
| Worker secret names | `DISCORD_CLIENT_SECRET`, `STAGING_DISCORD_SUBJECTS` | `DISCORD_CLIENT_SECRET`, `PRODUCTION_DISCORD_SUBJECTS` |

The owner's secret values are configured in Cloudflare, not chat or Git. Never ask them to paste values, user IDs, OAuth codes or cookies. Use the existing applications; they are separate by environment. **December 3, 2026:** the owner authorized public registration. The production Worker is now in `public` mode, accepting verified Discord identities without an allowlist; the prior production allowlist is retained for rollback. The staging allowlist is unchanged. Production anonymous readiness and the real OAuth start redirect passed after deployment; a newly registered non-allowlisted user still needs to complete the real sign-in. The Collection Manager release `2026-12-03-account.20` sets `accessMode: public` and removes invite-only wording after the owner pushes the collection dependency and site pin.

## Prior problems and fixes

- Staging originally returned from Discord authorization to Collection Manager with “Sign-in failed”; sanitized diagnostics reported `token exchange`, later `token-network`. The latest implementation uses the documented Discord API v10 endpoints, identifiable User-Agent, bounded fetch timeout and safe phase diagnostics. The owner subsequently confirmed login and account collecting worked. Do not revert that flow or log provider response bodies/tokens to diagnose it. Read the diagnostic section of service `docs/staging.md` and `src/auth.js` for actual current categories.
- During production setup the dashboard saved secrets in an undeployed version, so active Worker still returned `AUTH_NOT_CONFIGURED`. The secret-bearing production version was deployed to 100% and the actual start redirect verified. When dashboard secrets are edited, verify active deployment as well as presence of secret names; never inspect values.
- Collection Manager intermittently jumped to top or blinked on idle return. Focus/visibility revalidation now avoids remounting the already verified same-account editor. Actual reload/discard recovery restores view only after independently confirming the same account; session-change notifications suspend immediately, and mismatch or failure clears/hides private state. Owner confirmed issue resolved. Do not reintroduce routine visibility-driven full rerenders.

## Source and testing

- Service `src/auth.js`, `src/worker.js`, session tables in `migrations/0001_collection.sql`; config checks and probes in `tools/`. `docs/contract.md`, `docs/staging.md`, `docs/production-rollout.md` are authoritative details.
- Collection source `public/scripts/lib/service-api.js` (shared transport + config), `public/scripts/account-shell.js`, `public/scripts/lib/account-workspace.js`, `public/scripts/lib/archive-account.js`; Deckbuilder own account shell and workspace uses same service transport. Account mutation handlers verify expected identity; never persist signed-in records in browser-local storage.
- Sign-in never implicitly uploads guest data; local and account workspaces are explicit. Session changes broadcast non-identifying notifications, discard stale async results, and prohibit applying a mutation to a switched account. Unsynced drafts stay in memory and can be exported; a real tab discard loses unsynced memory, so show recovery notice rather than implying recovery of the draft.
- Run service `npm test`, `npm run lint`, optional `npm run test:runtime`; app release builds/tests and main-site `npm run test:browser`. Real hosted OAuth must be exercised by consenting authorized accounts, not with user secrets in scripts. Probe readiness first. Check same-account idle return, two-profile isolation, explicit switching, expiry, logout and failed requests. Maintain generic production error messages.

Next: verify actual production login and sign-out with a previously non-allowlisted identity; review any new error by sanitized phase/HTTP status, not credentials. If user asks about the bot, use the separate Discord application and the [sharing handoff](04-discord-sharing.md).

**Suggested opening prompt:** “Continue Discord account sign-in work from this file. Inspect the current Worker and client session flow, diagnose the specific issue I report using non-secret phase information, and verify fixes in staging without changing pilot access.”
