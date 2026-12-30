# donutcat.org

The source for DonutCat's nonsense and sometimes useful information emporium: Beyblade, foam-blaster, 3D-printing, and Bakugan resources.

The production site is a static, framework-free GitHub Pages application served from `https://donutcat.org`.

## Local preview

Build and serve the assembled public site through HTTP:

```powershell
npm run preview
```

Then open `http://127.0.0.1:8000`. Preview includes both Bakugan archives, Collection Manager and Deckbuilder and reproduces the GitHub Pages 404 handoff for direct SPA routes. It serves `_site/`, so private source files are not exposed. Restart preview after editing source files to rebuild the artifact.

## Validation

Node.js 22 or newer is recommended. The project has no runtime npm dependencies.

```powershell
npm test
npm run lint
```

Optional browser smoke checks use an installed Chromium browser (Edge is detected on this workstation):

```powershell
npm run test:browser
```

Set `BROWSER_PATH` if your browser is installed elsewhere. The runner uses a temporary profile, a loopback server, and ignored `test-results/` screenshots. It covers site routes, archive filters, navigation, keyboard and mobile layouts, collection and deck workflows, and simulated account recovery. Live Discord, Worker and spreadsheet availability require separate checks.

## Structure

- `index.html` and `404.html`: GitHub Pages entry points.
- `scripts/site-config.js`: routes and page metadata.
- `scripts/app.js`: SPA shell and navigation.
- `scripts/features/`: interactive page adapters.
- `scripts/lib/`: reusable logic.
- `styles/main.css`: shared visual system.
- `tests/`: unit tests using `node:test`.
- `docs/development/`: engineering plans and audits.
- `vendor/bakugan_card_archive/` supplies card printings and the shared archive stylesheet.
- `vendor/bakugan_toy_archive/` supplies physical variants and reviewed card links.
- `vendor/bakugan_collection/` supplies inventory, account controls, shared lists and help.
- `vendor/bakugan_deckbuilder/` supplies deck construction, ownership checks and shared decks.

## Pages deployment

Run `git submodule update --init --recursive` after cloning or pulling the site. GitHub Actions checks out all four pinned frontend repositories. The existing `BAKUGAN_ARCHIVE_TOKEN` needs read access to the site and these dependencies. The separately deployed Bakugan Services Worker stays outside the Pages artifact.

Edit the independent sibling repositories. The [assembly manifest](scripts/dev/static-apps.js) defines public routes and validates release files. Changes to card catalog bytes require reviewing linked toy facts and refreshing the Toy Archive checksums. Commit and publish dependencies before publishing new site pins, with Card Archive before Toy Archive when both change. Verify the assembled site with `npm test`, `npm run lint`, `npm run build:pages` and `npm run test:browser`.

See the [suite handoffs](docs/development/handoffs/README.md) for coverage audits, photo review and pairing checks, and [AGENTS.md](AGENTS.md) for repository conventions.

### Local Fusion photo review

Run `npm run preview:photos -- /absolute/path/to/private/photos` with original PNGs named by variant ID, for example `toy-1297.png`. Open the printed loopback URL. Hover or focus the toy link, follow it to the physical variant and compare both Character printings. Use the flip button to change the active card face.

The preview checks the source filename against the variant record and the file digest against the reviewed lead. Only matched candidates are served in memory. The production artifact stays unchanged and online accounts are disabled in the preview. These images require a separate identity, credit and reuse review before promotion to the Toy Archive manifest.
