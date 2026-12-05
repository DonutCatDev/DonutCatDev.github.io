# Bakugan suite: fresh-chat handoffs

**Snapshot: 2026-11-29.** These are targeted starting points for new development chats, not an alternative to the repositories' `AGENTS.md`, current source, or original decision records. Each file includes the relevant local checkout, shipped behavior, unresolved work, and an initial prompt. Open the relevant repository as the chat workspace and attach or reference the corresponding file. If work crosses tool boundaries, attach both relevant handoffs.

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

The original goal was to grow the Card Archive into a suite of tools for cards, physical toys, inventory, have/want/trade lists, virtual binders, sharing, and G1/G2 deck construction. The owner prioritized the searchable physical catalog first, requested matching visual design across the suite, and selected Cloudflare instead of Supabase for cost minimization. All frontend tools have usable guest modes; online access is an invite-only pilot, not public registration.

| Local checkout | Role | Baseline / latest locally advanced dependency pin |
| --- | --- | --- |
| `S:/Project/donutcatdev.github.io` | Main site and pinned release assembly | `d325fa7` plus local package-review pin update |
| `S:/Bakugan/website_stuff/bakugan_card_archive` | Card data and interface | `65d5263` |
| `S:/Bakugan/website_stuff/bakugan_toy_archive` | Physical catalog | `caa0249` / `2026-12-05-pilot.28` |
| `S:/Bakugan/website_stuff/bakugan_collection` | Inventory, account config, shared lists and help | `02a68e6` / `2026-12-03-account.21` |
| `S:/Bakugan/website_stuff/bakugan_deckbuilder` | Deck editor and rules | `ac7f7e7` / `2026-12-03-deck.18` |
| `S:/Bakugan/website_stuff/bakugan_services` | Worker API and D1 migrations | `5ccd316` |

At the original handoff inspection the checkouts aligned with their tracking refs. The latest Bronze Attack and special-power review advances the Toy Archive pin locally; the preceding special-form review also updated Collection Manager and Deckbuilder; check tracking refs before pushing. This describes local Git evidence, not a fresh production HTTP check. The previous chat deployed the navigation update to staging, verified all routes and pinned clients, and the owner subsequently pushed the main-site commit (as indicated by the tracking ref). Check deployment workflow status if live production behavior matters.

## Shared working convention

- Inspect repository instructions and Git status first; preserve unrelated work. Work in independent source checkouts, not generated `_site`/`_site-staging` or detached vendor submodules.
- Complete changes, rebuild the relevant release, run tests and lint, then make focused local commits in affected repositories. If several repos change, commit dependencies first and then the main site's pins. The owner manually pushes dependency repos first, main site last. Do not silently push or publish production.
- Use the existing isolated staging deployment for acceptance; staging deployments were explicitly authorized in the conversation. Production provisioning already occurred with separate authorization for invite-only pilot access. Do not interpret that as approval to open public registration, change billing, move DNS, provision unrelated resources, or deploy arbitrary production updates.
- Retain stable IDs, existing public links, guest/account isolation, safe DOM rendering and accessibility. Do not commit credentials, provider subject IDs, user backups, local databases, raw captures or generated reports.
- Have fresh chats verify changed facts from current source and deployed targets as needed. Older README/decision wording may describe a previous milestone: latest code and dated rollout updates take precedence.

For broader history, see [platform expansion plan](../plans/2026-11-21-bakugan-platform-expansion.md), [staging acceptance](../plans/2026-11-29-bakugan-staging-acceptance.md) and the original [development documentation index](../README.md).
