# Bakugan suite: fresh-chat handoffs

Updated 2026-12-25. Read the relevant sibling’s `AGENTS.md` and `docs/context.md` alongside these historical handoffs. Earlier paths, deployment plans and counts reflect the dates of those handoffs.

| Scope | Handoff |
| --- | --- |
| Main website, hub, styles, routes and release assembly | [01-site-design-release.md](01-site-design-release.md) |
| Cloudflare Workers, D1, staging, production and cost | [02-cloudflare-services.md](02-cloudflare-services.md) |
| Discord sign-in and session integration | [03-discord-authentication.md](03-discord-authentication.md) |
| Discord embeds, individual content links and potential bot | [04-discord-sharing.md](04-discord-sharing.md) |
| Card Archive data, search and images | [05-card-archive.md](05-card-archive.md) |
| Physical Toy Archive and coverage | [06-toy-archive.md](06-toy-archive.md) |
| Collection, binders, trade lists and account workspace | [07-collection-management.md](07-collection-management.md) |
| G1/G2 deckbuilding, pairing, validation and saved decks | [08-deckbuilder.md](08-deckbuilder.md) |
| Support email, privacy, recovery and account lifecycle | [09-support-privacy-recovery.md](09-support-privacy-recovery.md) |

## How the projects fit together

Use the independent checkouts under `website_stuff/`. From `donutcatdev-github-io`, run `git submodule status` for the four frontend pins. The site assembles their public files and checks the Toy Archive’s reference to the exact card catalog. Services deploys independently. Collection selects public account access, consistent with the December 3 rollout in `bakugan_services/docs/production-rollout.md`. Completion of sign-in by a previously unapproved user still needs confirmation.

| Sibling | Start here |
| --- | --- |
| `bakugan_card_archive` | Run `npm run audit:coverage` and see `docs/coverage.md`. Check printed footers before assigning numbers. Checklist sort groups runs and the Card image filter isolates missing links. |
| `bakugan_toy_archive` | Run `npm run audit:photos` and see `docs/pilot-photo-review.md`. Match the exact specimen and verify credit and reuse terms. Never infer a variant from an adjacent photo. |
| `bakugan_collection` | Check both guest and account inventory against stable printing and variant IDs. Preserve notes and binder membership across imports. |
| `bakugan_deckbuilder` | Run `npm run check:pairings` against both sibling catalogs. Review changed IDs even when counts stay constant. |
| `bakugan_services` | Run offline SQLite and synthetic identity tests. Use `docs/contract.md` for API changes and `docs/support-recovery.md` for recovery. |

For card corrections, check the Card Archive diff first, then verify ordinary, Fusion and support links and regenerate the Toy Archive catalog and release manifest. Run the Deckbuilder pairing check before advancing pins together. The December 25 review corrected Helix Dragonoid (`wiki-1840`, 29/48a) and Random Spark (`wiki-2408`, 38/48f) from their scans. Both retain their IDs and source-listed numbers. Neither correction adds a new printing.

## Shared working convention

- Inspect repository instructions and Git status first; preserve unrelated work. Work in independent source checkouts, not generated `_site`/`_site-staging` or detached vendor submodules.
- Complete changes, rebuild the relevant release, run tests and lint, then make focused local commits in affected repositories. If several repos change, commit dependencies first and then the main site's pins. The owner manually pushes dependency repos first, main site last. Do not silently push or publish production.
- Check current authorization before any hosted staging or production action. Historical approvals describe previous releases.
- Retain stable IDs, existing public links, guest/account isolation, safe DOM rendering and accessibility. Do not commit credentials, provider subject IDs, user backups, local databases, raw captures or generated reports.
- Have fresh chats verify changed facts from current source and deployed targets as needed. Older README/decision wording may describe a previous milestone: latest code and dated rollout updates take precedence.

For broader history, see [platform expansion plan](../plans/2026-11-21-bakugan-platform-expansion.md), [staging acceptance](../plans/2026-11-29-bakugan-staging-acceptance.md) and the original [development documentation index](../README.md).
