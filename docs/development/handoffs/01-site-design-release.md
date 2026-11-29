# Main site, Bakugan hub, styling and releases

**Fresh-chat context (2026-11-29).** Workspace: `S:/Project/donutcatdev.github.io`. Companion source checkouts are under `S:/Bakugan/website_stuff/`. See [handoff index](README.md) for baseline pins. Read the local `AGENTS.md` before editing. Make focused local commits after validation; the owner pushes manually, dependencies first. Keep the public site on GitHub Pages; use existing isolated staging for testing, not an unapproved production deployment.

## Intent and current state

The user wants a cohesive Bakugan service suite, initially matching the Card Archive's provisional dark navy, light text, cyan/gold/red accent identity. They are not committed to this look permanently, but want all services aligned before reconsidering the design. The main personal site's separate navy/light identity remains intact.

The hub is now a standalone branded page, built from `bakugan-hub/`, instead of a generic main-site project grid. Its canonical URL is `https://donutcat.org/bakugan/`; `/baku/` is a compatibility alias using a static meta refresh, canonical metadata and a usable fallback. Do not rename the existing tool namespace or historical query/share/OAuth return links:

| Navigation | Path |
| --- | --- |
| Hub | `/bakugan/` |
| Card Archive | `/baku/bakugan_card_archive/` |
| Toy Archive | `/baku/bakugan-archive/` |
| Collection Manager | `/baku/collection/` |
| Deckbuilder | `/baku/deckbuilder/` |
| Shared Lists | `/baku/shared/` |
| Help & Privacy | `/baku/account-help/` |

All seven assembled pages receive the same generated header, current-page `aria-current`, and separate DonutCat.org return link. The responsive header retains all destinations without a scripted menu. The original card wiki attribution link is retained in its footer. Staging hub: `https://baku-stage.donutcat.org/bakugan/`. Last implementation commit `88dd8a1`: 169 unit tests, lint and 77 browser smoke checks passed; live staging HTML and account-client checksums verified. Actual production serving was not re-probed in the handoff.

## Architecture and locations

- `index.html`, `404.html`, `scripts/app.js`, `scripts/site-config.js`, `scripts/features/`, `styles/main.css`: main vanilla SPA, routes, legacy aliases, lifecycle, metadata and visual shell. `sections.baku.route` intentionally remains `/baku`, with `landingRoute:'/bakugan'`.
- `bakugan-hub/`: original hub source. `scripts/dev/bakugan-navigation.js` and `styles/bakugan-navigation.css`: one build-time header across all standalone apps. `scripts/dev/bakugan-social.js` owns generated social metadata; see the Discord sharing handoff.
- `scripts/dev/static-apps.js`: explicit app source/output manifest and content checksum/reference validation. Four Git submodules in `vendor/` pin the separate card, toy, collection and deck source repos. Only `public/` is distributed. Collection `shared/` and `help/` subtrees get separate canonical routes. Do not return to copied unversioned app folders or edit the vendored files directly.
- `scripts/dev/build-pages.js`: assembles `_site/`; copies the pinned Card Archive `public/styles/main.css` bytes to `/styles/bakugan-archive.css` for the other apps. App CSS should be task-specific layout adapters, not parallel themes. Applies common header, social metadata and alias before staging overlay. `.github/workflows/deploy-pages.yml` is the production GitHub Pages workflow; `.github/workflows/quality.yml` is quality automation.
- `npm run build:staging` emits `_site-staging/` with staging API, banner, noindex, no production sitemap/CNAME. Local `npm run preview` serves assembled output and disables live online access in preview response. Never accidentally deploy stage config to production.

## Next work and release checklist

1. For visual redesign, first propose a shared token/component direction and compare all routes rather than restyling a single app. Check mobile, 320px, keyboard, focus, forced colors, reduced motion, dialogs and account states. Preserve direct links and browser navigation.
2. For cross-app changes, update source repo(s), build release manifests where applicable, run `npm test` and `npm run lint`, commit. Advance site Git pins to those exact commits. A card data change may require toy link digest validation and a coordinated catalog rebuild. Push source repos before the site.
3. In site run `npm test`, `npm run lint`, `npm run test:browser`, and both target builds as relevant. Test refresh, Back/Forward, legacy hub, account links and all headers. Staging upload uses existing Pages project `bakugan-suite-staging`; production remains manual Git push. `npm run staging:verify` checks pinned account clients.
4. Do not introduce a runtime framework, a server requirement for GitHub Pages, external arbitrary HTML insertion, or unpinned runtime dependencies. Never include user data or private source credentials in static output.

Primary records in this repo: [suite styling](../decisions/2026-11-22-bakugan-suite-styling.md), [navigation](../decisions/2026-11-29-bakugan-shared-navigation.md), [hub and embeds](../decisions/2026-11-29-bakugan-hub-discord-previews.md), [staging](../decisions/2026-11-28-cloudflare-staging-release.md), and `AGENTS.md`.

**Suggested opening prompt:** “Continue targeted development of the DonutCat Bakugan hub and shared visual design. Read this handoff and the main site's AGENTS.md, inspect current pins and generated output, then implement the design or routing change I describe. Preserve all tool URLs and commit locally for my manual push.”
