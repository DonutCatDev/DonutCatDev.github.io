# Discord installation and bot architecture comparison

**Status (2026-11-29): owner accepted server-first HTTP bot with optional personal install.** See the [local pilot implementation](2026-11-29-discord-http-bot-pilot.md); this comparison did not authorize remote provisioning. The existing OAuth sign-in application, GitHub Pages record previews, and published snapshot copy controls remain independent.

## Correct the distinction

Discord's developer platform separates three choices: the application (the container for commands and other features), its installation context (server, user, or both), and how interactions are delivered (HTTP or Gateway). An application can have a bot user; having one doesn't force its commands to use a persistent Gateway connection. A server administrator or a member with Manage Server can authorize a server installation once, so ordinary permitted members do not need a personal installation. The `applications.commands` scope can be authorized without adding a bot user; adding the `bot` scope also includes commands. [Discord app usage](https://support.discord.com/hc/en-us/articles/21334461140375-Using-Apps-on-Discord), [command authorization](https://docs.discord.com/developers/interactions/application-commands#authorizing-your-application), [interaction delivery](https://docs.discord.com/developers/interactions/overview#preparing-for-interactions).

## Compare the deployment models

| | User-installed commands | Server-installed commands only | Server-installed bot + HTTP commands | Persistent Gateway bot |
|---|---|---|---|---|
| Installation | Each user adds to their account | Manage Server installs once | Manage Server installs once | Manage Server installs once |
| Access for members without personal installation | No independent invocation | Yes, subject to command/channel permissions | Yes, subject to command/channel permissions | Yes, subject to command/channel permissions |
| Access outside installed servers | Supported user contexts, including applicable private conversations | No, unless separately supported/installed | Bot DM or optional user install, if configured | Bot DM or optional user install, if configured |
| `/baku card`, `/baku toy`, autocomplete, comparisons | Yes | Yes | Yes | Yes |
| Public / private interaction replies | Subject to external-app policy and channel permissions | Yes, subject to permissions | Yes, subject to permissions | Yes, subject to permissions |
| Traditional bot member identity | No guild bot needed | No guild bot needed | Yes | Yes |
| Scheduled or independently triggered announcements | Not as an independent server user | Requires another authorized mechanism (such as webhook) | Yes, with bot token and channel permissions; HTTP/Cron sufficient | Yes |
| Respond to a normal message or bot mention automatically | No passive server events | No passive server events | Not with HTTP interactions alone | Yes, using relevant Gateway events and permitted content |
| Arbitrary message-content access | No | No | Not requested for slash commands | Privileged intent generally required for arbitrary content; exceptions include direct bot mentions and user-selected message commands |
| Presence, moderation, role operations, voice | No | Not as a server member | REST operations possible with separately granted bot permissions; real-time presence/voice/events need Gateway | Possible with required permissions/intents |
| Hosting | Request-driven endpoint | Request-driven endpoint | Request-driven endpoint; optionally scheduled HTTP calls | Continuous event connection, heartbeats, reconnect/resume and process supervision |
| Relative operating complexity | Low | Low | Low to moderate | Highest |

Discord's [command permission controls](https://docs.discord.com/developers/interactions/application-commands#permissions) allow server admins to manage role, user and channel access under Server Settings > Integrations. A purely personal installation is indeed more friction for a community deployment, and it may not be permitted to publish a response in a server: `USE_EXTERNAL_APPS` can restrict an external user-installed app's replies to the invoker, but that restriction does not apply when the app is also installed to the server. [Permissions reference](https://docs.discord.com/developers/topics/permissions). A user-install option is useful later for enthusiasts in servers whose admins haven't installed the app; it should not replace the community installation.

The practical difference between HTTP and Gateway is event delivery, not whether the server sees slash commands. A bot identity may be added with minimal guild permissions and still receive slash-command interactions over HTTP; a scheduled job could use the permitted bot REST API to announce updates without a live WebSocket. Receiving general new-message events, presence, or similar real-time activity requires the appropriate Gateway connection/intents. Do not assume access to arbitrary user content simply because the bot was installed. [Gateway and intents](https://docs.discord.com/developers/events/gateway), [message REST API](https://docs.discord.com/developers/resources/message#create-message). Actual Discord member-list/status and command-picker UI should be checked in the pilot; do not use visible online presence as the availability test for a request-driven command app.

## Recommendation: server-first, interaction-based app with optional bot identity

Favor a **single separate Bakugan Discord application**, supporting server installation first and HTTP interactions. It can be invited as a recognizable server bot if the owner wants that identity, without requiring a persistent process. Start with `applications.commands` alone if testing minimal authorization; adding `bot` is appropriate when a server member identity or independently posted announcements is a product requirement. This keeps a traditional community invite experience while avoiding a gateway workload until a specific feature requires one. Add optional user installation later as an alternate access path, not a requirement for existing community members.

First feature set:

- `/baku card` and `/baku toy`: autocomplete exact public printing/variant IDs, show a disambiguated result and link to the already generated GitHub Pages record. Never equate names with catalog identity.
- `/baku compare`: compare two explicitly selected exact records; links remain public and stable.
- A user-invoked message context command such as **Look up Bakugan link**: inspect only the selected message for a supported public catalog link. This avoids monitoring ordinary conversations.
- Optional `/baku share`: accept a verified existing public snapshot URL in a later iteration, not an account identifier or private deck. Preserve the current explicit publication/revocation design.
- Public command replies for sharing, with an optional private-to-invoker lookup/disambiguation mode. No Bakugan OAuth sign-in required for catalog commands. Keep account mutation, unrestricted posting, moderation, and automatic channel reading out of scope.

If the owner later wants `@Bakugan Dragonoid` responses, a narrow Gateway adapter for direct mentions is possible without broad message-content access. If they want `[[Dragonoid]]` or automatic parsing of arbitrary links/chatter, evaluate message-content permissions, scope to approved channels, avoid spam, and validate that the benefit exceeds the privacy/hosting cost. No application, bot token, server ID, installation, or posting has been configured by this comparison.

## Runtime and costs

- GitHub Pages continues to serve all static record links; no catalog lookups require the private account database. GitHub Pages cannot receive Discord's signed HTTP POSTs, so the command backend requires a dynamic endpoint independent of the website.
- A small dedicated HTTP Worker can use a generated compact projection from the pinned public catalogs and existing record routes. Discord provides an [official Cloudflare Workers example](https://docs.discord.com/developers/tutorials/hosting-on-cloudflare-workers). Benchmark response time, catalog index size, and cold-start CPU before deciding its storage/runtime shape. Avoid fetch-and-parse of the full catalog for every autocomplete key.
- The [current Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) lists 100,000 requests/day and 10 ms CPU per Free invocation; Paid begins at $5/month. This is an account-wide allowance shared with existing services, not a new independent budget. Example: 100 searches/day × (five autocomplete callbacks + one command) = 600 requests/day, excluding retries and button clicks. An HTTP bot with the same workload has the same interaction cost as a command-only app.
- A persistent Gateway process needs reliable uptime and connection recovery regardless of command traffic. Running it on an existing machine can reduce direct hosting charges but makes availability depend on that machine; renting a host incurs recurring cost dependent on provider and resource requirements. Discord's bot identity itself is not what creates the persistent runtime requirement.

## Controlled pilot acceptance

Before wider release, verify with a test server and two consenting members: install the app once via Manage Server; a member who never personally installed it can invoke `/baku card`; configure a test channel/role restriction; verify autocomplete distinguishes repeated card names and toy variants; confirm public result and optional private reply; ensure all returned links resolve to GitHub Pages; keep user installation disabled for that first test. If bot identity is desired, test the same commands with the bot scope and minimal permissions, then compare the member-visible install and app presence. Verify the signed HTTP interactions, initial three-second response requirement and immediate autocomplete response, bounded resources, no unwanted mentions, and no private service calls. No public command registration, server invitation or deployment before the owner chooses the pilot model.
