import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectRecords, recordPath, renderRecord } from '../scripts/dev/bakugan-record-previews.js';
import { createPreviewServer } from '../scripts/dev/serve.js';

const origin = 'https://baku-stage.donutcat.org';
const load = path => readFile(new URL(path, import.meta.url), 'utf8').then(JSON.parse);

test('every pinned catalog identity has a unique safe static path and valid bounded preview payload', async () => {
    const cards = await load('../vendor/bakugan_card_archive/public/data/cards.json');
    const toys = await load('../vendor/bakugan_toy_archive/public/data/toys.json');
    const records = projectRecords(cards, toys);
    assert.equal(records.length, cards.cards.length + toys.variants.length);
    assert.equal(new Set(records.map(r => recordPath(r.kind, r.id))).size, records.length);
    for (const record of records) {
        const path = recordPath(record.kind, record.id);
        const html = renderRecord(record, origin);
        assert.ok(html.includes(`property="og:url" content="${origin}${path}"`));
        assert.ok(html.includes(`rel="canonical" href="${origin}${path}"`));
        assert.match(html, /name="robots" content="noindex,follow"/);
        const payload = /<script id="discord:component-embed" type="application\/json">(.+)<\/script>/.exec(html)[1];
        assert.ok(Buffer.byteLength(payload) <= 3000);
        const { component } = JSON.parse(payload);
        assert.equal(component.type, 17);
        assert.equal(component.components.at(-1).components[0].url, `${origin}${path}`);
        assert.equal(new URL(component.components.at(-1).components[1].url).searchParams.get(record.kind === 'card' ? 'q' : 'item'), record.id);
    }
});

test('invalid paths and duplicate IDs are rejected; HTML and Discord JSON cannot become executable markup', () => {
    for (const id of ['../index', 'wiki-1/../../x', 'wiki-1\\x', 'wiki-1%2f', 'wiki-1\n']) assert.throws(() => recordPath('card', id), /Invalid/);
    const card = { id: 'wiki-1', name: '<script>alert("x")</script>', generation: 'G1', damage: 0, sourceUrl: 'javascript:alert(1)', imageUrl: 'https://elsewhere.example/file.webp', imageWidth: 360, imageHeight: 480, owner: 'private-owner', notes: 'private-note' };
    const toys = { models: [], sources: [], variants: [] };
    assert.throws(() => projectRecords({ cards: [card, card] }, toys), /Duplicate/);
    const [record] = projectRecords({ cards: [card] }, toys);
    const html = renderRecord(record, origin);
    assert.doesNotMatch(html, /<script>alert|javascript:|private-owner|private-note|elsewhere\.example/);
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /Damage: 0/);
    assert.match(html, /bakugan-social\/cards\.png/);
});

test('crawler receives static exact-record HTML and missing records return 404', async () => {
    const root = await mkdtemp(join(tmpdir(), 'donutcat-record-preview-'));
    const server = createPreviewServer(root);
    try {
        const record = { kind: 'toy', id: 'toy-0001', title: 'Pyrus Delta Dragonoid', facts: [['G-Power', '290']] };
        const path = recordPath(record.kind, record.id);
        await mkdir(join(root, path), { recursive: true });
        await writeFile(join(root, path, 'index.html'), renderRecord(record, origin));
        await writeFile(join(root, '404.html'), '<h1>Not found</h1>');
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const base = `http://127.0.0.1:${server.address().port}`;
        const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' };
        const response = await fetch(base + path.slice(0, -1), { headers, redirect: 'follow' });
        assert.equal(response.status, 200);
        assert.equal(response.url, base + path);
        assert.match(response.headers.get('content-type'), /text\/html/);
        assert.match(await response.text(), /property="og:title" content="Pyrus Delta Dragonoid · toy-0001"/);
        assert.equal((await fetch(base + '/baku/toy/toy-999999/', { headers })).status, 404);
    } finally {
        if (server.listening) await new Promise(resolve => server.close(resolve));
        await rm(root, { recursive: true, force: true });
    }
});
