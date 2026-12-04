import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { getStaticApps, validateStaticApp } from './static-apps.js';
import { projectRecords, recordPath } from './bakugan-record-previews.js';
import { clip, createLookup, fold } from '../../discord-bot/catalog-lookup.js';
import { commandDefinitions } from '../../discord-bot/commands.js';

const root = resolve(import.meta.dirname, '..', '..');
const runtimeFiles = ['catalog-lookup.js', 'commands.js', 'http.js', 'worker.js'];
const distinct = values => [...new Set(values.filter(Boolean))];
const choiceFields = { card: ['Faction', 'Set', 'Serial', 'Card number', 'Type', 'Series'], toy: ['Series', 'Edition', 'Treatment', 'G-Power', 'Attribute', 'Physical detail', 'Attribute wheel', 'Physical type', 'Secondary attributes'] };

export function compactCatalog(cards, toys) {
    const cardsById = new Map(cards.cards.map(card => [card.id, card]));
    const models = new Map(toys.models.map(model => [model.id, model]));
    const variants = new Map(toys.variants.map(variant => [variant.id, variant]));
    const records = projectRecords(cards, toys).map(record => {
        if (record.id.length > 100) throw new Error('Catalog identity exceeds Discord option value budget.');
        const facts = new Map(record.facts);
        const extra = distinct(choiceFields[record.kind].map(key => facts.get(key)));
        const suffix = ` · ${record.id}`;
        const choice = clip([record.title, ...extra].join(' · '), 100 - suffix.length) + suffix;
        const card = cardsById.get(record.id);
        const model = models.get(variants.get(record.id)?.modelId);
        const generation = facts.get('Generation');
        const generationAliases = /^(?:G1|Generation 1)$/i.test(generation || '') ? 'G1 Generation 1' : /^(?:G2|Generation 2)$/i.test(generation || '') ? 'G2 Generation 2' : '';
        const rules = card ? ['condition', 'effect'].flatMap(key => typeof card[key] === 'string' && card[key].trim() ? [`${key === 'effect' ? 'Effect' : 'Condition'}: ${card[key].replace(/\s+/gu, ' ').trim()}`] : []) : [];
        return { id: record.id, kind: record.kind, title: clip(record.title, 180), foldedTitle: fold(record.title), choice,
            search: fold([record.id, record.title, generationAliases, ...(model?.aliases || []), ...record.facts.flat()].join(' ')),
            description: clip([record.facts.map(([label, value]) => `${label}: ${value}`).join(' · '), ...rules].filter(Boolean).join('\n'), 600),
            path: recordPath(record.kind, record.id), image: record.image?.url || null };
    });
    return records.sort((a, b) => a.foldedTitle.localeCompare(b.foldedTitle, 'en') || a.id.localeCompare(b.id, 'en'));
}

export async function loadBotCatalog() {
    const apps = getStaticApps();
    const card = apps.find(app => app.page === 'bakugan_card_archive'), toy = apps.find(app => app.page === 'bakugan-archive');
    await Promise.all([validateStaticApp(card), validateStaticApp(toy)]);
    const [cards, toys] = await Promise.all([readFile(join(card.source, 'data/cards.json'), 'utf8'), readFile(join(toy.source, 'data/toys.json'), 'utf8')]);
    return compactCatalog(JSON.parse(cards), JSON.parse(toys));
}

export async function buildDiscordBot() {
    const output = join(root, '_discord-bot');
    const records = await loadBotCatalog();
    const catalog = `// Generated from the pinned public catalogs. Do not edit.\nexport default ${JSON.stringify(records)};\n`;
    await mkdir(output, { recursive: true });
    for (const file of runtimeFiles) await cp(join(root, 'discord-bot', file), join(output, file));
    await writeFile(join(output, 'catalog.js'), catalog, 'utf8');
    for (const mode of ['guild-pilot', 'guild', 'dual']) await writeFile(join(output, `commands-${mode}.json`), JSON.stringify(commandDefinitions(mode), null, 2) + '\n');
    await writeFile(join(output, 'install-contexts.example.json'), JSON.stringify({
        integration_types_config: { '0': { oauth2_install_params: { scopes: ['bot', 'applications.commands'], permissions: '0' } }, '1': { oauth2_install_params: { scopes: ['applications.commands'], permissions: '0' } } }
    }, null, 2) + '\n');
    // No live routes or credentials. The unconfigured endpoint rejects calls.
    await writeFile(join(output, 'wrangler.json'), JSON.stringify({ name: 'bakugan-discord-pilot', main: 'worker.js', compatibility_date: '2026-07-30', workers_dev: false, preview_urls: false,
        vars: { DISCORD_APPLICATION_ID: '', DISCORD_PUBLIC_KEY: '', DISCORD_TEST_GUILD_ID: '', DISCORD_INSTALL_MODE: 'guild-pilot', SITE_ORIGIN: 'https://baku-stage.donutcat.org' }
    }, null, 2) + '\n');
    const lookup = createLookup(records);
    const queries = ['dragonoid', 'pyrus dragonoid', 'haos clear', 'battle brawlers', 'wiki-279824', 'toy-0001', 'nonexistent'];
    const start = performance.now();
    for (let i = 0; i < 20; i++) for (const query of queries) lookup.choices(null, query);
    console.log(`Discord bot artifact: ${records.length} exact records; generated index ${Buffer.byteLength(catalog)} bytes, gzip ${gzipSync(catalog).length} bytes; ${queries.length * 20} warm searches in ${(performance.now() - start).toFixed(1)} ms (local Node, not hosted Worker CPU).`);
    console.log(`Local bundle: ${output}. No remote resources created.`);
    return { output, records };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await buildDiscordBot();
