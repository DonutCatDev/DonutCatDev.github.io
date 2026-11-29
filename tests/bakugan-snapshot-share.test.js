import test from 'node:test';
import assert from 'node:assert/strict';
import { formatListSummary, formatDeckSummary, mountSnapshotShare, snapshotUrl, SUMMARY_LIMIT } from '../scripts/lib/bakugan-snapshot-share.js';
import { createPreviewServer } from '../scripts/dev/serve.js';
import { LIST_FIXTURE_ID, DECK_FIXTURE_ID } from '../scripts/dev/public-share-fixtures.js';
import { createServiceApi, createServiceTransport, parseServiceConfig } from '../vendor/bakugan_collection/public/scripts/lib/service-api.js';
import { createDeckServiceApi } from '../vendor/bakugan_deckbuilder/public/scripts/lib/deck-service-api.js';

const id = '11111111-aaaa-4444-8888-111111111111';
const origin = 'https://baku-stage.donutcat.org';
const list = { id, title: 'Trade night @everyone', quantityField: 'offered', entries: [{ name: 'Dragonoid\n**fake header** <@123456>', id: 'wiki-279824', kind: 'card', quantity: 3, set: 'Battle Brawlers', notes: 'PRIVATE NOTE' }, { name: 'Delta Dragonoid', id: 'toy-0001', kind: 'toy', quantity: 2 }], ownerId: 'PRIVATE OWNER', sourceRevision: 7 };
const deck = { id, ownerId: 'PRIVATE OWNER', deck: { title: 'My G2 deck', formatId: 'g2-bp-tcg-v1', team: [{ name: 'Pyrus Dragonoid', toyId: 'toy-0001', cardId: 'wiki-279824', profileId: 'profile-private' }], cards: [{ name: 'Action', quantity: 3, id: 'wiki-123', zone: 'deck' }, { name: 'Nano example', quantity: 1, id: 'wiki-456', zone: 'nanogan', supportToyId: 'toy-1234' }], cores: { Fist: 2, Shield: 1 }, notes: 'PRIVATE NOTE' } };

test('published link construction preserves the environment and only includes the public ID', () => {
    assert.equal(snapshotUrl('list', id.toUpperCase(), origin), `${origin}/baku/shared/?id=${id}`);
    assert.equal(snapshotUrl('deck', id, 'https://donutcat.org'), `https://donutcat.org/baku/deckbuilder/?share=${id}`);
    assert.throws(() => snapshotUrl('list', '../private', origin));
    assert.throws(() => snapshotUrl('deck', id, 'javascript:alert(1)'));
    assert.throws(() => snapshotUrl('private', id, origin));
});

test('list summary is bounded, contains published quantities, and avoids private fields or mention syntax', () => {
    const { message, url } = formatListSummary(list, origin);
    assert.match(message, /Bakugan Trade list/);
    assert.match(message, /2 entries · 5 copies/);
    assert.match(message, /3 × Dragonoid/);
    assert.match(message, /2 × Delta Dragonoid/);
    assert.doesNotMatch(message, /PRIVATE|@everyone|<@123456>|\n\*\*fake header\*\*/);
    assert.ok(message.endsWith(url));
    assert.ok(message.includes('wiki-279824'));
});

test('large lists explicitly report omitted rows and retain the link under the message ceiling', () => {
    const many = { ...list, entries: Array.from({ length: 20000 }, (_, i) => ({ name: '🔴'.repeat(500), id: `wiki-${i}`, kind: 'card', quantity: 1 })) };
    const { message, url } = formatListSummary(many, origin);
    const shown = message.split('\n').filter(row => row.startsWith('•')).length;
    assert.ok(message.length <= SUMMARY_LIMIT);
    assert.ok(shown > 0 && shown < 20000);
    assert.match(message, new RegExp(`${20000 - shown} more entries`));
    assert.ok(message.endsWith(url));
});

test('deck summary distinguishes team, exact Character printing, zones, support and cores', () => {
    const { message, url } = formatDeckSummary(deck, origin, 'Battle Planet TCG');
    for (const text of ['Battle Planet TCG', 'Team: 1', 'Main deck: 3', 'Nanogan cards: 1', 'BakuCores: 2 Fist, 1 Shield', 'Character wiki-279824', 'Support toy-1234']) assert.ok(message.includes(text), text);
    assert.doesNotMatch(message, /PRIVATE|profile-private/);
    assert.ok(message.endsWith(url));
});

test('preview supports explicit link and summary copy, manual fallback, and abortable cleanup', async () => {
    class Node extends EventTarget {
        classList = { add() {} };
        children = [];
        setAttribute() {}
        append(...nodes) { this.children.push(...nodes); }
        replaceChildren(...nodes) { this.children = nodes; }
        focus() { this.focused = true; }
        select() { this.selected = true; }
    }
    const container = new Node(); container.ownerDocument = { createElement: () => new Node() };
    const copied = [];
    const cleanup = mountSnapshotShare(container, 'list', list, { origin, clipboard: { writeText: async value => { copied.push(value); } } });
    const [, , label, actions, fallback, status] = container.children;
    const preview = label.children[0];
    assert.equal(preview.readOnly, true);
    assert.deepEqual(copied, []);
    actions.children[0].dispatchEvent(new Event('click')); await Promise.resolve();
    assert.equal(copied[0], snapshotUrl('list', id, origin));
    actions.children[1].dispatchEvent(new Event('click')); await Promise.resolve();
    assert.equal(copied[1], preview.value);
    assert.match(status.textContent, /Summary copied/);
    assert.equal(fallback.hidden, true);
    cleanup(); assert.deepEqual(container.children, []); assert.equal(container.hidden, true);
    const close = mountSnapshotShare(container, 'deck', deck, { origin, clipboard: {} });
    const [, , deckLabel, deckActions, manual] = container.children;
    deckActions.children[0].dispatchEvent(new Event('click'));
    assert.equal(manual.hidden, false); assert.equal(manual.selected, true);
    deckActions.children[1].dispatchEvent(new Event('click'));
    assert.equal(deckLabel.children[0].selected, true);
    close();
});

test('local-only fixture server supplies validated public snapshots, no account or mutation API', async () => {
    const server = createPreviewServer(import.meta.dirname, { disableOnlineAccounts: true, publicShareFixtures: true });
    try {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const base = `http://127.0.0.1:${server.address().port}`;
        const config = await (await fetch(`${base}/baku/collection/data/service-config.json`)).json();
        assert.equal(parseServiceConfig(config, base), base);
        const api = createServiceApi(base);
        assert.deepEqual(await api.session(), { signedIn: false });
        const publicList = await api.readShare(LIST_FIXTURE_ID);
        assert.match(formatListSummary(publicList, base).message, /2 entries · 5 copies/);
        const publicDeck = await createDeckServiceApi(createServiceTransport(base)).readShare(DECK_FIXTURE_ID);
        assert.match(formatDeckSummary(publicDeck, base).message, /Team: 1 · Main deck: 2/);
        assert.equal(await api.readShare(id), null);
        assert.equal((await fetch(`${base}/v1/inventory`, { method: 'POST' })).status, 405);
        assert.equal((await fetch(`${base}/v1/inventory`)).status, 404);
    } finally { await new Promise(resolve => server.close(resolve)); }
});
