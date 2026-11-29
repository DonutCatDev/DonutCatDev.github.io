# Discord sharing: static record-preview experiment and integration options

**Status: local experiment, not a production rollout or bot approval (2026-11-29).** The existing hub embed and OAuth sign-in are separate features. No Discord app, webhook, cloud service, credential, or hosting change is required for the experiment.

## What can be done without a bot?

Discord reads a URL's initial HTML; client-side JavaScript cannot customize the crawler's response. [Link previews](https://docs.discord.com/developers/link-previews/overview) and [component embeds](https://docs.discord.com/developers/link-previews/component-embeds) support ordinary Open Graph metadata plus text, thumbnails/galleries and navigation buttons. Current documented component limits: 3,000 bytes, 40 components, and a ten-second total media fetch budget. Link buttons navigate to a URL, rather than sending an interaction to an application. Keep the Open Graph fallback.

| Approach | Experience | Infrastructure and trade-offs |
|---|---|---|
| Existing hub/tool links | Paste a branded link with navigation | Shipped; no new infrastructure |
| Exact card/toy links | Paste a link with name, set/faction/variant facts, image where available and buttons | Static HTML per catalog ID; no dynamic calls. Best next step |
| Copy link / share sheet | Choose a printing in the website, copy its exact URL or share through the platform's available targets | Browser-only; provide copy/manual fallback; Discord may not be an available native share target |
| Selected filter or comparison links | Share e.g. a search for a particular faction and set | Existing query links remain functional but previews generic; only curated combinations should become static pages, not a combinatorial expansion. Dynamic HTML could preview arbitrary public filters at added compute cost |
| Exportable card/deck images or text | Send an image, short summary or Markdown link manually | Can be local-only; explicit preview and copy/download; copied content will outlive changes/revocation |
| Rich public list/deck links | Share explicitly published snapshot link with aggregate facts and a record/image sample | On-demand rendering using public projection only; no session or private data access; caching and revocation trade-off. Keep generic previews by default |
| Incoming channel webhook | Approved event announcements or catalog release notes posted to a designated channel | No bot user, but server-side secret and channel permission required. Not a personal arbitrary-channel sharing feature or a search interface. [Webhook API](https://docs.discord.com/developers/resources/webhook) |
| Discord application commands | Search/choose a card or toy in chat and post a result | Requires an installed app and interaction endpoint, but not necessarily a bot user or a persistent connection |
| Gateway bot | Respond automatically to permitted message events, moderate or post scheduled alerts | Long-lived runtime, more permissions and operational work; unnecessary for requested catalog lookup |
| Discord Activity | Embedded browsing, collaborative tools or a small multiplayer experience in Discord | Larger client integration; only worth exploring if in-client collaborative browsing becomes a goal. [Activities](https://docs.discord.com/developers/activities/overview) |

## Local record-preview experiment

Run `npm run build:sharing-preview` to build the isolated `_site-sharing-preview` directory with exact record URLs; normal production and staging builds remain unchanged apart from the shared stylesheet. A production-format experiment can be assembled in the same isolated directory with `node scripts/dev/build-pages.js --record-previews` (local only), or viewed through `npm run preview -- --record-previews`. The generator uses the assembled archive sources, not private account state. Example paths:

- `/baku/card/wiki-279824/` (Dragonoid printing; existing archive image when present)
- `/baku/toy/toy-0001/` (Pyrus Delta Dragonoid, 290 G; branded fallback, not a photo)

Each page has its own canonical URL, original catalog ID, metadata, bounded Discord component payload, source attribution, facts, keyboard-accessible archive link and noindex marker while experimental. The ordinary archive links use the existing card ID search and toy item query, without replacing either URL convention. Cards reuse the existing archive image host; toys currently have no catalog variant photos in the measured release, so no invented or representative photo is implied. The same-origin fallback art uses previously generated assets. A nonexistent record is not manufactured. No private collection values, drafts, account identity, or snapshot IDs are read or emitted.

The initial benchmark used 5,516 card printings and 1,625 toy variants (the Toy Archive advanced by five variants during this work): 7,141 generated pages, 33.4 MB of record HTML before staging overlays, 7,218 files and 46.7 MB total after overlay. Largest file was 6.8 MB. The preceding non-experiment artifact was about 12 MB. This fits comfortably within [GitHub Pages' 1 GB site limit and ten-minute deployment timeout](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) and [Cloudflare Pages' Free limits of 20,000 files and 25 MiB per asset](https://developers.cloudflare.com/pages/platform/limits/). Actual upload/deployment duration is not measured; staging deployment and Discord-client rendering are separate acceptance checks. External card asset availability and latency also need a real-client test. Current artifact has room for about 12,782 additional files at the Pages Free limit, not an unlimited growth guarantee.

Unit and HTTP tests passed, including unique identities, component byte limits, escape/rejection behavior, metadata in initial HTML, and missing-record 404s. Lint passed. Chromium browser QA was attempted twice using the existing smoke runner and once with a focused preview check; all attempts failed before navigating due to a DevTools `Page.enable` timeout. Visual, keyboard and mobile behavior remain unverified in a live browser in this environment.

Do not modify the concurrent Toy Archive research changes. The experimental links can be opened directly. Integrating a discoverable “Copy preview link” / native share affordance in the card and toy detail dialogs is the next source-repository change after accepting the experiment; preserve old links and standalone archive compatibility. A full rollout would enable the generator in the default build, track removed IDs/aliases deliberately, and decide whether record pages should become indexable. Do not add speculative sitemap routes now.

## App rather than an always-on bot

Discord's [application command documentation](https://docs.discord.com/developers/docs/interactions/slash-commands) allows the `applications.commands` scope without a bot user. A [user-installable app](https://docs.discord.com/developers/tutorials/developing-a-user-installable-app) can travel with its installer, with the supported interaction/installation contexts and target channel permissions governing availability. Server installation is preferable for the first controlled test; user installation would be a useful subsequent experiment for enthusiasts who cannot install a bot in every community.

Possible command design (not registered): `/baku card name:<autocomplete>`, `/baku toy name:<autocomplete>`, `/baku compare`, `/baku share` for an already-published link. Search suggestions should distinguish exact printing/variant ID with series, faction and treatment and select ID rather than name; cap suggestions to Discord's documented 25 choices. Return a concise public result or private-to-invoker disambiguation with an explicit share action; no implicit public posting of account information. Buttons and select menus offer pagination and comparison after an interaction; a message context command could inspect a user-selected message containing a public catalog link without scanning channel history. Avoid general message-content access. [Interaction responses](https://docs.discord.com/developers/interactions/receiving-and-responding) support signed HTTP requests, immediate or deferred responses, ephemeral messages, and interaction components. Initial response deadline is three seconds; autocomplete needs an immediate result.

Use a separate Discord application and an independent HTTP Worker if this phase is chosen. Reuse a build-generated public catalog projection, not the account database; measure a compact lookup index, precise ID matching, response latency and CPU before accepting the design. Keep the app test-server restricted initially, verify signatures, suppress unwanted mentions, avoid logging interaction tokens/content, and avoid private-account mutation or additional OAuth scopes. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) currently includes 100,000 Free requests/day and 10 ms CPU/invocation across the account allowance; paid starts at $5/month. Autocomplete inputs multiply requests, so benchmark rather than promise zero cost. For example, 100 searches/day with five suggestion requests and one submit each produce 600 interaction requests/day before any retries or component clicks. An isolated Worker still competes for the account-level free budget; static links do not consume this dynamic quota.

## Recommended order

1. Test exact record links in local browser and Discord staging client/Embed Debugger; compare standard OG vs components and realistic slow/missing images.
2. Accept and integrate copy/share controls in both archive source repositories, then enable production generation after deployment budget validation. Consider local image/text export next.
3. Decide whether explicitly published snapshot previews add enough value. Revocation stops future public API reads, not cached Discord previews or user copies. Never preview private account data by default.
4. Prototype the separate, read-only HTTP interaction app only if users want search inside Discord itself; compare server installation with user installation.
5. Consider channel webhooks for approved catalog announcements, then a Gateway bot/Activity only for a concrete need beyond link sharing and commands.

Nothing in this decision authorizes Discord posting, provisioning, registration, or hosting changes.
