# Bakugan Deckbuilder: G1/G2 formats, profiles and saved decks

**Fresh-chat context (2026-12-05).** Primary workspace `S:/Bakugan/website_stuff/bakugan_deckbuilder`, GitHub `DonutCatDev/Bakugan_Deckbuilder`, baseline `f668bb1`, release `2026-12-05-deck.19`. Main site `S:/Project/donutcatdev.github.io` pins it at `vendor/bakugan_deckbuilder` and publishes `/baku/deckbuilder/`. Both archive catalogs, Collection Manager shared local and online transport, and Worker live in separate sibling repos. Read per-repo `AGENTS.md`; validate and commit source before advancing site pin, owner manually pushes.

G1 Clear-tab variants with null fixed attribute have searchable explicit labels and remain unverified in construction checks; Gate bonuses are unknown. G1 special forms (dual attribute, Deka, Trap) are cataloged but outside current ordinary team pools; imported entries trigger an explicit unsupported-form construction error and no assumed Gate bonus. Attribute-wheel variants (including the new Elfin records) remain selectable for exact drafts but are unverified; Gate boosts remain unknown rather than assuming shell color. No format rule changes.

## User's intent and current rules

Support both G1 and G2 “deck” formats with card count, role/color/faction matching, per-name duplicate constraints where sourced, useful synergy/activation advisories and collection-aware missing list. The result is explicitly versioned construction pilots, not full gameplay simulation or tournament legality certification. Error = supported rule violation; unknown = missing evidence/unsupported identity; advisory = gameplay guidance/scope note. Do not turn natural-language effects or ambiguous data into hard legality rules.

| Profile | Supported construction |
| --- | --- |
| G1 New Vestroia basic | 3 physical toys, 3 Gate cards (Gold/Silver/Copper), 3 Ability cards (Red/Blue/Green); frame colors are roles not attributes. No unsupported general attribute-matching or Big Game duplicate restriction. |
| G1 New Vestroia Big Game | 6 toys, 6 Gate and 6 Ability, two each frame color; exact card duplicate prohibited, same-name distinct printing caution. |
| G2 Battle Planet | 3 toy/Character pairs, 6 matching core symbols, 40 main cards, faction constraints, 3-copy rule. |
| G2 Battle Planet + Armored Alliance | Expands reviewed single-faction pool including Baku-Gear. |
| G2 all seasons single-faction | Reviewed BP/AA/GR/EV/Legends ordinary pairings, no Fusion or dual-faction. |
| G2 all seasons Fusion | Opt-in 54 exact two-sided Fusion pairings, starting faction only contributes team eligibility, all distinct factions of dual-faction main cards must match; one physical Character and both face stats. Fusion synergy advisories. |
| G2 all seasons support | Opt-in Geogan cards inside main 40, separately linked physical Geogan requirements; optional Nanogan zone 0–3 outside 40, starting faction checks, optional physical Nanogan; 15 revision-bound core recipe advisories. |

See repo `docs/formats.md` for actual IDs, exact support/pool rules, duplicate equivalence, primary rule sources and caveats. Don't alter existing profile IDs/semantics without migration/explicit versioning. Format switches retain incompatible entries for inspection. G1 later Traps/HSP/BakuTech and later-era rules, G2 Flip Heroes and incomplete advanced mechanics are not complete. Card types, energy and Gate boost analytics, missing owned items are informational.

## Character pairing and coverage

Physical variant and exact Character printing are distinct. Verified Toy Archive profile association binds source evidence/name/faction/stats/core pair to exact card printing. If more than one confirmed pairing, require explicit selection. Ordinary unmatched variant can offer manual candidates only for review-compatible name, series, single faction, known stats and two core indicators; never auto-select, never mark verified just because manually chosen. Existing manual choice remains readable after a verified option is added; choosing verified clears unknown association. Unmatched Fusion and support pieces have their own evidence-based rules, not ordinary fallback. Empty search explains format exclusion vs missing evidence, rather than silently filtering everything.

User identified Warrior Whale, Tretorous, Serpillious coverage gaps; fixed via source-led G2 expansion. Later Aquos Diamond Platinum Warrior Whale showed no Character option while Diamond Webam/Tretorous worked. Base `wiki-301882` series was incorrectly GR; printed EV set and filename correction plus exact standard toy link made manual Diamond base candidate available. Do not pair the Diamond Evo as base. Current catalog 631 verified ordinary variants, 146 with manual candidates, six no options; exact missing association remains unknown. See [toy archive](06-toy-archive.md) and [set correction](../decisions/2026-11-27-character-set-corrections.md). Remaining coverage is a data/evidence task, not justification to weaken legality checks.

## Storage, ownership and sharing

Local deck library `bakugan-suite.decks.v1`, independent revisions and active draft; Web Locks and exact prior raw token protect stale writes, corrupt storage retained until explicit valid backup. Import creates new IDs/copies, never changes collection. Exact printing/toy IDs, fallback names, format version retained across catalog changes. Account library is separate, uses shared Collection Manager service config/transport and same Discord account. Explicit guest-copy preview, revision-checked sync, exact mutation retry, conflict recovery, no persistent signed-in drafts. Private/saved exports and immutable unlisted deck snapshots reuse existing Worker API and `/baku/shared/?id=…` reader. Ownership comparison uses saved account inventory only in account mode; unavailable != empty; guest mode uses guest inventory, never implicitly merges. Pilot frontend enabled; real production pilot verification pending (see [Cloudflare](02-cloudflare-services.md)).

## Implementation and next work

- `public/scripts/lib/formats.js`, `validate.js`, `catalog.js`, `decks.js`, `ui.js`, `account-ownership.js`, `account-workspace.js`, `deck-service-api.js`; `public/scripts/app.js`, `account-shell.js`, `shared-deck.js`, `deck-snapshot.js`. Repo `docs/formats.md`, `docs/account-decks.md` provide durable detail.
- Next: stronger evidence-backed duplicate identity across printings/languages, improve exact character/support gaps using Toy/Card Archive reviews, new independently versioned G1/G2 profiles from actual rules sources, clearer synergy/activation advisories rather than broad auto-enforcement, deck UX and item links. Preserve older formats and draft compatibility; do not assert tournament legality. User wanted both generations, not just G2.
- Run `npm run build:release`, `npm test`, `npm run lint`; commit and pin, main browser suite at mobile/desktop verifies each format, pairing, ownership, conflict/retry, snapshots, account switches and guest storage. No backend change needed for pure rules release unless schema/contract changes. Coordinate source catalog changes before Deckbuilder/site.

Site records: [format expansion](../decisions/2026-11-27-bakugan-deckbuilder-format-expansion.md), [Fusion](../decisions/2026-11-27-g2-fusion-deckbuilding.md), [support](../decisions/2026-11-27-g2-support-deckbuilding.md), [pairing usability](../decisions/2026-11-27-character-pairing-usability.md), [account library](../decisions/2026-11-27-account-deck-libraries.md), [ownership](../decisions/2026-11-27-account-deck-ownership.md).

**Suggested opening prompt:** “Continue G1/G2 Deckbuilder development from this handoff and formats.md. Implement the format, validation, pairing or usability change I describe with sourced constraints, stable drafts and accurate collection comparison. Commit locally after integrated testing.”
