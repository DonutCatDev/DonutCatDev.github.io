# Bakugan HTTP bot pilot (server-first, optional personal install)

**Owner decision: proceed with the HTTP bot architecture and optional personal installation.** This milestone is a local, read-only implementation. No Discord application, command registration, invitation, Worker route, deployment, account API change, or external message has been made. The site continues serving record links from GitHub Pages.

## Implemented

- `discord-bot/` contains a standalone Worker entry, catalog lookup, command schema/response formatting, and signed HTTP handler. It is not copied into the GitHub Pages public artifact. The existing account login application's credentials, D1 bindings, and private API are not used.
- `npm run discord:build` assembles the *current pinned public* card and toy catalogs into an ignored `_discord-bot/` directory, including the generated compact index, Worker module, unconfigured `wrangler.json`, and three command registration payloads. It reuses the record-page projection and exact ID path validation. The compact index contains public names/facts, generation aliases, documented toy model aliases, card effects/conditions, and existing image URLs only; no account data, uploaded collections, private IDs, drafts, or publication records. It regenerates with catalog updates and requires no KV, D1 or R2 storage for lookup.
- `/baku card record:<autocomplete>`, `/baku toy record:<autocomplete>`, `/baku compare left:<autocomplete> right:<autocomplete>`, `/baku help`. Autocomplete ranks exact identity/title first and then normalized token matches, returns up to 25 stable ID choices, and limits labels to 100 characters while retaining the ID. Repeated names never cause an arbitrary exact match. Results are rich embeds with existing card thumbnails or branded fallback, exact GitHub Pages links, direct link buttons, and printed facts. `private:true` makes the reply invoker-only; lack of embed permission falls back to text and retains both comparison links. No mentions are parsed.
- `POST /interactions` verifies Discord Ed25519 signatures on the raw timestamp/body before interpreting JSON, requires the configured application ID, rejects stale or oversized bodies, acknowledges signed PING, and accepts only the implemented command/autocomplete types. The handler stores no interaction tokens or logs of user content and makes no outbound requests. No bot token is needed at runtime for inline responses. [Discord interaction response and signature documentation](https://docs.discord.com/developers/interactions/receiving-and-responding), [HTTP interaction setup](https://docs.discord.com/developers/interactions/overview#configuring-an-interactions-endpoint-url), [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/).

## Three installation modes, one bot

| Mode | Registration payload | Access |
|---|---|---|
| `guild-pilot` (default) | `commands-guild-pilot.json` | Explicit test guild and verified server installation; ordinary members do not need personal authorization |
| `guild` | `commands-guild.json` | Global commands with `GUILD_INSTALL` and guild context; eligible members of each installed server |
| `dual` | `commands-dual.json` | Same global commands, `GUILD_INSTALL` and `USER_INSTALL`, supported guild and private contexts |

`install-contexts.example.json` shows proposed default install settings: `bot` and `applications.commands` scopes for server install, zero requested bot permissions initially; `applications.commands` only for personal installs. This is a configuration template, not an API call. Discord controls actual installation and command permissions. In dual mode a purely personal install is accepted only for the authorizing invoking user; external-app permission restrictions on public channel replies are honored (private fallback), while server installations continue to work for all eligible members. No personal install is required for server users. See [Discord installation and command contexts](https://docs.discord.com/developers/interactions/application-commands#contexts) and [permissions](https://docs.discord.com/developers/topics/permissions).

## Local developer commands

```powershell
npm run discord:build
npm run discord:demo -- card Dragonoid
npm run discord:demo -- toy "Pyrus Dragonoid"
npm run discord:demo -- card wiki-279824
npm run discord:demo -- compare wiki-279824 toy-0019
```

Demo prints the actual interaction response JSON locally; it never calls Discord. The optional `npm run discord:runtime` executes the generated Worker under an installed Miniflare/workerd using generated temporary signing keys and synthetic server/user IDs. Set `BAKUGAN_MINIFLARE_MODULE` to the installed Miniflare entry (`dist/src/index.js`). The existing developer machine has a compatible pinned runtime under `S:/Bakugan/website_stuff/bakugan_services/.local-tools/runtime/node_modules/miniflare/dist/src/index.js`; use the same portable Node/npm installation as the site. The Worker compatibility date is pinned to 2026-07-30, consistent with the already tested account-service runtime. This is not a dependency of the static site build or ordinary tests.

The generated `wrangler.json` deliberately leaves application ID, verification key and test guild ID blank; the service rejects requests until set, has no public route, and disables the workers.dev and preview URLs. Assembled bundle is local only. To check packaging, Wrangler's `deploy --dry-run` may be run with that generated config and a local output directory; it does not upload. Do not fill configuration with the existing sign-in app's values or commit any Discord token.

## Measured feasibility

The pinned catalog at this milestone contains **7,220 exact records** (5,516 cards and 1,704 toy variants). Generated index: 5,229,967 bytes, 793,337 bytes gzip. Wrangler 4.168.0 dry run reports 5,547.10 KiB uncompressed / 786.84 KiB gzip. Current [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) list a 64 MiB uncompressed bundle ceiling, one-second startup limit, and 10 ms CPU on Free per invocation. Bundled public lookup data comfortably fits the size ceiling, so no extra storage binding is justified in the pilot. The local Node benchmark performed 140 representative warm queries in 149 ms; local workerd measured signed PING cold wall 312 ms and 30 warm signed autocomplete requests in 68 ms. Hosted CPU and end-to-end Discord latency remain unmeasured and must be verified before expanding access. All lookup, comparison, authorization, signature validation and optional personal-install runtime tests passed. An initial workerd attempt used a date newer than the existing pinned runtime; aligning to 2026-07-30 resolved it, and the final local dry run used a workspace log path.

Main-site validation: 205 tests passed, lint passed, normal production and staging artifacts built successfully, and the Worker source/generated bundle are absent from the public GitHub Pages artifact. No site interface was changed in this milestone. Discord actual client rendering, installation flow and hosted resource use remain unverified until the controlled pilot is provisioned.

## Pilot rollout after explicit authorization

Create a separate Discord application with a recognizable Bakugan bot identity. Register only the guild-pilot command payload in one consenting guild, using the server install scope and verifying that a member without a personal install can invoke it. Discord requires the real application's verification public key/ID and an HTTPS interactions endpoint. Provision a dedicated Worker route separate from the account API, set the three non-secret identity values in the deployment configuration, and verify PING before setting its interaction endpoint in the Developer Portal. Keep bot token used for command registration outside Git and logs; inline command handling does not need that token. Do not request Message Content, member list, moderation or Administrator permissions for the lookup pilot. Restrict test channel/roles in Discord's integration settings and benchmark hosted CPU, request budget, cold-start latency and Discord actual embeds before global release. When ready, explicitly enable both portal installation contexts and register `commands-dual.json`, and move the isolated Worker to dual mode. Remove obsolete guild-specific test commands deliberately after global cutover rather than overwriting unrelated commands. Public snapshot lookups and passive chat/mention processing remain separate later features.
