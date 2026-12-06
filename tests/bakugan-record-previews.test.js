import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectRecords, recordPath, renderRecord } from '../scripts/dev/bakugan-record-previews.js';
import { createPreviewServer } from '../scripts/dev/serve.js';
import { recordShareUrl, mountRecordShare } from '../scripts/lib/bakugan-record-share.js';

const origin = 'https://baku-stage.donutcat.org';
const load = path => readFile(new URL(path, import.meta.url), 'utf8').then(JSON.parse);

test('share URLs keep the environment and include only the public record identity', () => {
    assert.equal(recordShareUrl('card', 'wiki-279824', 'https://donutcat.org'), 'https://donutcat.org/baku/card/wiki-279824/');
    assert.equal(recordShareUrl('toy', 'toy-0001', origin), `${origin}/baku/toy/toy-0001/`);
    assert.equal(recordShareUrl('toy', 'toy-0001', 'http://127.0.0.1:8000'), 'http://127.0.0.1:8000/baku/toy/toy-0001/');
    assert.throws(() => recordShareUrl('toy', '../private', origin));
    assert.throws(() => recordShareUrl('toy', 'toy-0001', 'javascript:alert(1)'));
});

test('share controls copy an exact URL, offer a manual fallback, and clean up on close', async () => {
    class Node extends EventTarget {
        classList = { add() {} };
        attributes = {};
        setAttribute(key, value) { this.attributes[key] = value; }
        replaceChildren(...children) { this.children = children; }
        focus() { this.focused = true; }
        select() { this.selected = true; }
    }
    const container = new Node();
    container.ownerDocument = { createElement: () => new Node() };
    let copied;
    const cleanup = mountRecordShare(container, 'toy', 'toy-0001', { origin, clipboard: { writeText: async value => { copied = value; } } });
    const [link, copy, manual, status] = container.children;
    assert.equal(link.href, `${origin}/baku/toy/toy-0001/`);
    assert.equal(copy.type, 'button');
    copy.dispatchEvent(new Event('click'));
    await Promise.resolve();
    assert.equal(copied, link.href);
    assert.match(status.textContent, /Link copied/);
    assert.equal(manual.hidden, true);
    cleanup();
    assert.equal(container.hidden, true);
    assert.deepEqual(container.children, []);
    const fallback = mountRecordShare(container, 'card', 'wiki-279824', { origin, clipboard: {} });
    const [, fallbackButton, field, fallbackStatus] = container.children;
    fallbackButton.dispatchEvent(new Event('click'));
    assert.equal(field.hidden, false);
    assert.equal(field.selected, true);
    assert.equal(field.value, `${origin}/baku/card/wiki-279824/`);
    assert.match(fallbackStatus.textContent, /manually/);
    fallback();
});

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


test('Clear toy permalinks preserve unknown attribute and known or missing printed G-Power', async () => {
    const toys = await load('../vendor/bakugan_toy_archive/public/data/toys.json');
    const records = projectRecords({ cards: [] }, toys);
    const siege = records.find(r => r.id === 'toy-1626');
    const hynoid = records.find(r => r.id === 'toy-1630');
    assert.equal(siege.title, 'Attribute unknown Siege');
    assert.deepEqual(siege.facts.find(([key]) => key === 'Attribute'), ['Attribute','Unknown']);
    assert.deepEqual(siege.facts.find(([key]) => key === 'G-Power'), ['G-Power','550']);
    assert.equal(hynoid.facts.some(([key]) => key === 'G-Power'), false);
    assert.match(renderRecord(siege, origin), /Attribute unknown Siege/);
    assert.match(renderRecord(siege, origin), /item=toy-1626/);
});


test('inline Serpenoid record uses the exact parent article revision and physical facts', async()=>{
    const toys=await load('../vendor/bakugan_toy_archive/public/data/toys.json');
    const record=projectRecords({cards:[]},toys).find(r=>r.id==='toy-1634');
    assert.equal(record.title,'Pyrus Serpenoid');assert.equal(record.revision,864881);
    assert.equal(record.source,'https://bakugan.wiki/wiki/Serpenoid');
    assert.deepEqual(record.facts.find(([key])=>key==='G-Power'),['G-Power','310']);
    assert.match(renderRecord(record,origin),/Early Japanese version/);
    assert.match(renderRecord(record,origin),/item=toy-1634/);
});


test('two-sided Preyas II share previews preserve the whole pair without single G-Power',async()=>{
    const toys=await load('../vendor/bakugan_toy_archive/public/data/toys.json');
    const record=projectRecords({cards:[]},toys).find(r=>r.id==='toy-1699');
    assert.equal(record.title,'Aquos Preyas II');assert.equal(record.revision,854409);
    assert.equal(record.facts.some(([label])=>label==='G-Power'),false);
    assert.match(record.facts.find(([label])=>label==='Physical detail')[1],/460 \/ 360 G/);
    assert.match(renderRecord(record,origin),/item=toy-1699/);
});

test('G1 special forms retain symbol order, primary and secondary meanings and distinct size in previews',async()=>{
 const toys=await load('../vendor/bakugan_toy_archive/public/data/toys.json');const records=projectRecords({cards:[]},toys);const byId=id=>records.find(r=>r.id===id);
 assert.equal(byId('toy-1718').title,'Haos / Subterra Naga');assert.equal(byId('toy-1719').title,'Subterra / Haos Naga');
 assert.deepEqual(byId('toy-1726').facts.find(([k])=>k==='Edition'),['Edition','Deka (100 mm)']);
 const trap=byId('toy-1728');assert.equal(trap.title,'Pyrus Fortress');assert.deepEqual(trap.facts.find(([k])=>k==='Secondary attributes'),['Secondary attributes','Haos / Darkus']);assert.equal(trap.facts.some(([k])=>k==='G-Power'),false);
 assert.match(renderRecord(trap,origin),/Secondary attributes/);
});

test('Double-Strike static previews never combine or invent printed powers',async()=>{
 const toys=await load('../vendor/bakugan_toy_archive/public/data/toys.json');const records=projectRecords({cards:[]},toys);const byId=id=>records.find(r=>r.id===id);
 for(const id of ['toy-1756','toy-1757','toy-1758','toy-1759','toy-1760'])assert.equal(byId(id).facts.some(([k])=>k==='G-Power'),false);
 assert.deepEqual(byId('toy-1756').facts.find(([k])=>k==='Physical detail'),['Physical detail','Separate printed G-Powers: 700 + 50 G']);
 assert.match(renderRecord(byId('toy-1759'),origin),/extra power not documented/);
});

test('Elfin previews distinguish ordered attribute-wheel symbols from the source shell attribute',async()=>{
 const toys=await load('../vendor/bakugan_toy_archive/public/data/toys.json');const records=projectRecords({cards:[]},toys),elfin=records.find(r=>r.id==='toy-1775');assert.equal(elfin.title,'Aquos Elfin');assert.deepEqual(elfin.facts.find(([k])=>k==='Attribute wheel'),['Attribute wheel','Aquos / Ventus / Darkus']);assert.deepEqual(elfin.facts.find(([k])=>k==='G-Power'),['G-Power','460']);
 const power=records.find(r=>r.id==='toy-1776');assert.equal(power.facts.some(([k])=>k==='G-Power'),false);assert.match(renderRecord(power,origin),/550 \/ 510 \/ 650 G/);
});

test('wave treatment previews preserve printed attribute, unknown Clear rework and supplemental source revision',async()=>{
 const toys=await load('../vendor/bakugan_toy_archive/public/data/toys.json'),records=projectRecords({cards:[]},toys),find=id=>records.find(r=>r.id===id);
 const camo=find('toy-1804');assert.equal(camo.title,'Ventus Helix Dragonoid');assert.equal(camo.revision,856291);assert.match(camo.facts.find(([k])=>k==='Physical detail')[1],/Black shell/);
 const clear=find('toy-1832');assert.equal(clear.title,'Attribute unknown Cosmic Ingram');assert.equal(clear.revision,850162);assert.match(renderRecord(clear,origin),/Baku-Legacy rework/);
 const pearl=find('toy-1853');assert.equal(pearl.title,'Darkus Ravenoid');assert.equal(pearl.revision,861235);assert.equal(pearl.facts.some(([k])=>k==='G-Power'),false);
});
