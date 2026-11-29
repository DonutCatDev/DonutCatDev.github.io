# Bakugan Card Archive: catalog, search, images and integration

**Fresh-chat context (2026-11-29).** Primary workspace `S:/Bakugan/website_stuff/bakugan_card_archive`, GitHub `DonutCatDev/Bakugan_Card_Archive`, baseline `181a3f3`. Main site `S:/Project/donutcatdev.github.io` pins it at `vendor/bakugan_card_archive`; only `public/` is deployed at `/baku/bakugan_card_archive/`. Read repo `AGENTS.md`. Edit sibling source, validate and commit locally; advance main-site pin after dependent catalog review, owner pushes dependencies first.

## Current tool and data

Fast static vanilla HTML/CSS/JS full-text and field/boolean search with filters, images, card details, local owned collection and archive attribution. Public catalog `public/data/cards.json` contains 5,516 card printing/source records (5,272 Wiki source pages, both G1/G2); not unique gameplay identities. Multi-infobox pages can yield distinct printings. The audited import had no rejected records, duplicate IDs or missing core identity fields. Offline-generated source facts mean search doesn't require live Wiki availability. English translation display is supported. The current Card Archive stylesheet is the shared suite design source: the main build emits it unchanged as `/styles/bakugan-archive.css` for other tools. Coordinate stylistic changes, don't make each app a separate theme.

## Import and identity boundaries

- `tools/import-mediawiki.mjs`: repeatable importer, MediaWiki XML input or permitted API acquisition. Use normal permitted Wiki access; archived raw exports live in ignored `imports/`, generated candidate data/report in `data/`. Example `npm run import:wiki -- --xml imports/cards-001.xml --xml imports/cards-002.xml --output data/cards.generated.json`. Review `data/import-report.json` before replacing public snapshot. Preserve source URLs/revisions, unmapped Facts and card IDs. Respect attribution and image reuse terms; see docs.
- Image pipeline is separate because XML filenames lack reliable URLs: `tools/prepare-image-inventory.mjs`, `tools/browser-image-inventory.js`, `tools/apply-image-manifest.mjs`, `tools/build-image-assets.mjs` and `docs/image-workflow.md`. Review reachability and exact printing; avoid assuming all image records have usable art.
- `public/scripts/lib/catalog.js`, `search.js`, `collection.js`, `shared-collection.js`; UI `public/scripts/app.js`. `docs/data-model.md`, `docs/search-syntax.md`, `docs/paired-core-counts.md` document fields/grammar/core evidence.
- Printing IDs (`wiki-*`, occasionally multi-infobox suffixes) are stable references for inventory, toys and decks. Don't regenerate identities by label, reorder or fuzzy matching; preserve unresolved references and review remappings. Card name alone does not determine gameplay duplicate equivalence. Exact Character links and core counts are consumed by Toy Archive, including SHA-256 of the precise pinned Card Archive snapshot. If changing card JSON, review linked card facts and regenerate Toy Archive mapping digests/manifest before advancing both pins; build rejects incompatible data.

## Prior G2 correction

User reported Aquos Diamond Platinum Warrior Whale had no Character dropdown while other Diamond treatments offered options. Root cause was captured base Character `wiki-301882` declared Geogan Rising despite printed EV set and filename; narrow normalization fixed it and three other records (`wiki-301557`, `wiki-300557`, `wiki-304172`), preserving source series in Facts, IDs, stats and images. `tools/normalize-g2-set-series.mjs` applies the same idempotent fix. Missing filename or disagreement remains unknown. The Diamond Evo is not its base Character. Toy release `.20` has the corrected standard profile and a manual candidate for the Diamond; see [set correction](../decisions/2026-11-27-character-set-corrections.md). Never silently replace an Evo with a starting profile.

## Collections and account integration

Guest v1 card-owned store `bakugan-card-archive.collection.v1` works until explicit suite adoption; after adoption the card archive reads/writes the card-owned projection of `bakugan-suite.inventory.v2` without damaging notes, binders, toy entries, wants or offers. Card-only backup retains old schema; full-suite import/migration/recovery belongs in Collection Manager. Archive also loads shared signed-in quantity controls (Collection Manager owns implementation) and preserves the original collection handoff before online controls. Guest and account quantities are never silently merged. See [collection handoff](07-collection-management.md).

## Next work and validation

- Improve catalog accuracy and imaging with audited inputs, preserve exact IDs and pairings, expand source-driven copy-equivalence/activation metadata only with proven evidence. Consider record-specific metadata/share affordances jointly with [Discord sharing](04-discord-sharing.md), not a new account backend.
- `npm test`, `npm run lint`, `npm run preview` (HTTP, never file URL); integrated `npm run test:browser` and builds in main site. Read `docs/import-workflow.md`, `docs/import-audit.md`, `docs/image-workflow.md`, `docs/collection.md`. This repo is pinned by Git commit rather than a separate release.json; dependent toy manifest is checksum-validated.

**Suggested opening prompt:** “Continue Card Archive development using this handoff and repository instructions. Focus on the card data/search/image or detail improvement I describe; preserve IDs, legacy/suite collection compatibility and linked toy/deck evidence. Validate and commit locally.”
