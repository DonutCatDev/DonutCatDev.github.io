import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sections, SITE_ORIGIN } from '../site-config.js';
import { STAGING_FRONTEND } from './staging-artifact.js';
import { renderBakuganHeader } from './bakugan-navigation.js';
import { recordPath } from '../lib/bakugan-record-share.js';
export { recordPath };

const suite = sections.baku;
const archives = { card: 'bakugan_card_archive', toy: 'bakugan-archive' };
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const plain = value => (Array.isArray(value) ? value.join(' / ') : ['string', 'number'].includes(typeof value) ? String(value) : '').replace(/\s+/gu, ' ').trim();
const clip = (value, limit) => Array.from(plain(value)).slice(0, limit).join('');
const markdown = value => value.replace(/[\\*_~`|<>\[\]()#@]/gu, '\\$&');
const meta = (property, value) => `<meta property="${property}" content="${escape(value)}">`;
const fact = (label, value) => [label, plain(value)];
const nonempty = facts => facts.filter(([, value]) => value !== '');

function safeHttps(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 2048 ? url.href : null;
    } catch { return null; }
}

function cardImage(card) {
    // Use only the archive's existing image asset host, not newly sourced art.
    const url = safeHttps(card.imageUrl);
    if (url && new URL(url).hostname === 'cards.donutcat.org' && Number.isSafeInteger(card.imageWidth) && card.imageWidth > 0 && Number.isSafeInteger(card.imageHeight) && card.imageHeight > 0) {
        return { url, width: card.imageWidth, height: card.imageHeight, type: 'image/webp', credit: 'Card image from the Bakugan Wiki archive' };
    }
    return null;
}

export function projectRecords(cards, toys) {
    const models = new Map(toys.models.map(model => [model.id, model]));
    const sources = new Map(toys.sources.map(source => [source.id, source]));
    const records = cards.cards.map(card => ({ kind: 'card', id: card.id, title: plain(card.name) || card.id,
        facts: nonempty([fact('Generation', card.generation), fact('Series', card.series), fact('Set', card.set), fact('Card series', card.cardSeries), fact('Card number', card.cardNumber), fact('Serial', card.serial), fact('Type', card.cardType), fact('Faction', card.factions), fact('Energy', card.energyCost), fact('B-Power', card.bPower), fact('Damage', card.damage), fact('BakuCores', card.bakuCores)]),
        image: cardImage(card), source: safeHttps(card.sourceUrl), revision: card.sourceRevision }));
    for (const variant of toys.variants) {
        const model = models.get(variant.modelId), source = sources.get(variant.evidence?.sourceId);
        if (!model || !source) throw new Error(`Missing toy provenance: ${variant.id}`);
        const unknownLegacyAttribute = model.generation === 'G1' && variant.treatment === 'Clear' && variant.faction === null;
        const faction = unknownLegacyAttribute ? 'Attribute unknown' : plain(variant.fusionFactions || variant.supportFactions || variant.legacyFactions || variant.faction);
        records.push({ kind: 'toy', id: variant.id, title: `${faction} ${plain(model.name)}`.trim(),
            facts: nonempty([fact('Generation', model.generation), fact('Series', model.series), fact('Edition', model.edition), fact('Treatment', variant.treatment), fact('Attribute', unknownLegacyAttribute ? 'Unknown' : null), fact('G-Power', variant.gPower), fact('Physical detail', variant.physicalDetail), fact('Attribute wheel', variant.attributeWheel), fact('Physical type', model.generation === 'G1' ? model.kind : null), fact('Secondary attributes', variant.secondaryAttributes)]),
            image: null, source: safeHttps(source.url), revision: source.revision });
    }
    const seen = new Set();
    for (const record of records) {
        const path = recordPath(record.kind, record.id);
        if (seen.has(path)) throw new Error(`Duplicate preview identity: ${path}`);
        seen.add(path);
    }
    return records;
}

export function renderRecord(record, origin) {
    const { kind, id, title, facts } = record;
    const path = recordPath(kind, id), url = `${origin}${path}`;
    const archive = `${suite.route}/${archives[kind]}/?${new URLSearchParams(kind === 'card' ? { q: id } : { item: id })}`;
    const heading = `${title} · ${id}`;
    const description = clip(facts.map(([key, value]) => `${key}: ${value}`).join(' · '), 350) || 'Public Bakugan catalog record';
    const image = record.image || { url: `${origin}/content/bakugan-social/${kind === 'card' ? 'cards' : 'toys'}.png`, width: 1200, height: 630, type: 'image/png', credit: 'DonutCat archive artwork (not a record photo)' };
    const button = (label, target) => ({ type: 2, style: 5, label, url: target });
    const components = [{ type: 10, content: `## ${markdown(clip(title, 160))}\n${markdown(clip(description, 350))}\n${id}` }];
    if (record.image) components.push({ type: 12, items: [{ media: { url: image.url }, description: image.credit }] });
    components.push({ type: 1, components: [button('Open record', url), button('Open archive', `${origin}${archive}`)] });
    const payload = JSON.stringify({ component: { type: 17, accent_color: kind === 'card' ? 0x70ddff : 0xffca55, components } }).replaceAll('<', '\\u003c');
    if (Buffer.byteLength(payload, 'utf8') > 3000) throw new Error(`Oversized component preview: ${id}`);
    const tags = [meta('og:site_name', 'DonutCat · Bakugan'), meta('og:title', heading), meta('og:description', description), meta('og:type', 'website'), meta('og:url', url), meta('og:image', image.url), meta('og:image:width', image.width), meta('og:image:height', image.height), meta('og:image:type', image.type), meta('og:image:alt', image.credit)];
    return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(heading)} | Bakugan Archive</title>
<meta name="description" content="${escape(description)}"><meta name="robots" content="noindex,follow">
<link rel="canonical" href="${escape(url)}">
${tags.join('\n')}
<meta name="twitter:card" content="${record.image ? 'summary' : 'summary_large_image'}">
<script id="discord:component-embed" type="application/json">${payload}</script>
<link rel="stylesheet" href="/styles/bakugan-archive.css"><link rel="stylesheet" href="/styles/bakugan-navigation.css"><link rel="stylesheet" href="/styles/bakugan-record.css">
</head><body>
<a class="skip-link" href="#record">Skip to record</a>
${renderBakuganHeader(archives[kind])}
<main id="record" class="record-preview">
<p class="eyebrow">${kind === 'card' ? 'Card printing' : 'Physical toy variant'} · ${escape(id)}</p>
<h1>${escape(title)}</h1>
<div class="record-layout"><figure><img src="${escape(record.image ? image.url : new URL(image.url).pathname)}" alt="${escape(record.image ? title : '')}" width="${image.width}" height="${image.height}"><figcaption>${escape(image.credit)}</figcaption></figure>
<div><dl class="detail-grid">${facts.map(([key, value]) => `<div class="detail-item"><dt>${escape(key)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
<p><a class="primary-button record-action" href="${escape(archive)}">Open in ${kind === 'card' ? 'Card' : 'Toy'} Archive</a></p>
${record.source ? `<p><a href="${escape(record.source)}">Source: Bakugan Wiki</a>${Number.isSafeInteger(record.revision) ? ` · captured revision ${record.revision}` : ''}</p>` : ''}
<p>Share this page's address in Discord for a preview of this exact catalog record.</p>
</div></div></main><footer><p>DonutCat · Public catalog facts only. Preview is not a legality ruling.</p></footer>
</body></html>`;
}

export async function emitBakuganRecordPreviews(output, apps, target) {
    const origin = target === 'staging' ? STAGING_FRONTEND : SITE_ORIGIN;
    const load = async (page, file) => JSON.parse(await readFile(join(apps.find(app => app.page === page).source, 'data', file), 'utf8'));
    const records = projectRecords(await load(archives.card, 'cards.json'), await load(archives.toy, 'toys.json'));
    let bytes = 0;
    // Bounded batches keep file handles under control on local and CI hosts.
    for (let i = 0; i < records.length; i += 32) await Promise.all(records.slice(i, i + 32).map(async record => {
        const directory = join(output, recordPath(record.kind, record.id));
        const html = renderRecord(record, origin);
        bytes += Buffer.byteLength(html);
        await mkdir(directory, { recursive: true });
        await writeFile(join(directory, 'index.html'), html, 'utf8');
    }));
    console.log(`Record previews: ${records.length} HTML pages, ${bytes} bytes before staging overlay.`);
}
