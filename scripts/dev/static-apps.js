import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { sections } from '../site-config.js';
import { validateCardLinks, validateCatalog } from '../../vendor/bakugan_toy_archive/public/scripts/lib/catalog.js';

const root = resolve(import.meta.dirname, '..', '..');
// Route names come from site-config; this manifest declares source/output contracts only.
const manifest = [
    { section: 'baku', page: null, directory: 'bakugan-hub', required: ['index.html', 'styles.css'] },
    { section: 'baku', page: 'bakugan_card_archive', directory: 'vendor/bakugan_card_archive/public', override: 'BAKUGAN_ARCHIVE_PUBLIC', required: ['index.html', 'data/cards.json', 'scripts/app.js', 'styles/main.css'] },
    { section: 'baku', page: 'bakugan-archive', directory: 'vendor/bakugan_toy_archive/public', release: 'vendor/bakugan_toy_archive/release.json', contract: 'toy-catalog', required: ['index.html', 'data/toys.json', 'scripts/app.js'] },
    { section: 'baku', page: 'collection', directory: 'vendor/bakugan_collection/public', release: 'vendor/bakugan_collection/release.json', contract: 'collection-app', required: ['index.html', 'scripts/app.js', 'scripts/lib/inventory.js', 'scripts/lib/service-api.js', 'scripts/lib/archive-account.js', 'data/service-config.json', 'shared/index.html', 'help/index.html', 'styles/main.css'], separateDirectories: ['shared', 'help'] },
    // The enclosing collection release checksums this subtree. Copy it only
    // to its own canonical static route, not a nested duplicate.
    { section: 'baku', page: 'shared', directory: 'vendor/bakugan_collection/public/shared', required: ['index.html'] },
    { section: 'baku', page: 'account-help', directory: 'vendor/bakugan_collection/public/help', required: ['index.html'] },
    { section: 'baku', page: 'deckbuilder', directory: 'vendor/bakugan_deckbuilder/public', release: 'vendor/bakugan_deckbuilder/release.json', contract: 'deckbuilder-app', required: ['index.html', 'scripts/app.js', 'scripts/account-shell.js', 'scripts/shared-deck.js', 'scripts/deck-snapshot.js', 'scripts/lib/account-workspace.js', 'scripts/lib/account-ownership.js', 'scripts/lib/deck-service-api.js', 'scripts/lib/formats.js', 'scripts/lib/validate.js', 'styles/main.css'] }
];

export function getStaticApps(environment = process.env) {
    return manifest.map((entry) => {
        const section = sections[entry.section];
        const page = entry.page === null ? section : section?.subpages[entry.page];
        if (page?.type !== 'static') throw new Error(`Missing static route for ${entry.page}.`);
        return {
            ...entry,
            path: entry.page === null ? `${section.landingRoute || section.route}/` : `${section.route}/${entry.page}/`,
            source: entry.override && environment[entry.override] ? resolve(environment[entry.override]) : join(root, entry.directory),
            release: entry.release ? join(root, entry.release) : null
        };
    });
}

async function publicFiles(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isSymbolicLink()) throw new Error('Public snapshots must not contain symlinks.');
        if (entry.isDirectory()) files.push(...await publicFiles(path));
        else files.push(path);
    }
    return files;
}

export async function validateStaticApp(app) {
    for (const required of app.required) {
        const path = join(app.source, required);
        try {
            if (!(await stat(path)).isFile()) throw new Error();
        } catch { throw new Error(`${app.page}: required public file is missing: ${required}`); }
    }
    if (!app.release) return;
    const release = JSON.parse(await readFile(app.release, 'utf8'));
    if (release.schemaVersion !== 1 || !release.files || Array.isArray(release.files)) throw new Error(`${app.page}: invalid release manifest.`);
    const actual = await publicFiles(app.source);
    if (actual.length !== Object.keys(release.files).length) throw new Error(`${app.page}: public snapshot file count differs from release manifest.`);
    for (const file of actual) {
        const path = relative(app.source, file).split(sep).join('/');
        const expected = release.files[path];
        const digest = createHash('sha256').update(await readFile(file)).digest('hex');
        if (!/^[a-f0-9]{64}$/.test(expected || '') || digest !== expected) throw new Error(`${app.page}: public snapshot checksum mismatch: ${path}`);
    }
    if (app.contract === 'collection-app') {
        if (release.sourceProject !== 'Bakugan_Collection' || typeof release.appRelease !== 'string' || !release.appRelease.trim()) throw new Error(`${app.page}: invalid application release.`);
        return;
    }
    if (app.contract === 'deckbuilder-app') {
        if (release.sourceProject !== 'Bakugan_Deckbuilder' || typeof release.appRelease !== 'string' || !release.appRelease.trim()) throw new Error(`${app.page}: invalid deckbuilder release.`);
        return;
    }
    if (app.contract !== 'toy-catalog') return;
    const catalog = JSON.parse(await readFile(join(app.source, 'data/toys.json'), 'utf8'));
    if (catalog.catalogRelease !== release.catalogRelease) throw new Error(`${app.page}: catalog release mismatch.`);
    validateCatalog(catalog);
    if (catalog.cardPrintings.length) {
        const cardArchive = getStaticApps().find((entry) => entry.page === 'bakugan_card_archive');
        const bytes = await readFile(join(cardArchive.source, 'data/cards.json'));
        validateCardLinks(catalog, JSON.parse(bytes.toString('utf8')), createHash('sha256').update(bytes).digest('hex'));
    }
}
