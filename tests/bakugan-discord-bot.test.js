import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBotCatalog, compactCatalog } from '../scripts/dev/build-discord-bot.js';
import { createLookup } from '../discord-bot/catalog-lookup.js';
import { commandDefinitions, handleInteraction } from '../discord-bot/commands.js';
import { handleRequest, installationPolicy } from '../discord-bot/http.js';

const origin = 'https://baku-stage.donutcat.org';
const APP = '111111111111111111', GUILD = '222222222222222222', OTHER = '333333333333333333', USER = '444444444444444444';
const sample = [{ id: 'wiki-1', kind: 'card', title: 'Pyrus Dragonoid', foldedTitle: 'pyrus dragonoid', choice: 'Pyrus Dragonoid · wiki-1', search: 'pyrus dragonoid battle planet wiki-1', description: 'Faction: Pyrus · Set: Battle Planet', path: '/baku/card/wiki-1/', image: null }, { id: 'wiki-2', kind: 'card', title: 'Dragonoid', foldedTitle: 'dragonoid', choice: 'Dragonoid · Aquos · wiki-2', search: 'aquos dragonoid wiki-2', description: 'Faction: Aquos', path: '/baku/card/wiki-2/', image: null }, { id: 'toy-1', kind: 'toy', title: 'Pyrus Dragonoid', foldedTitle: 'pyrus dragonoid', choice: 'Pyrus Dragonoid · Standard · toy-1', search: 'pyrus dragonoid standard toy-1', description: 'Treatment: Standard', path: '/baku/toy/toy-1/', image: null }];
const lookup = createLookup(sample);
const record = (value, name = 'record', focused = false) => ({ type: 3, name, value, ...(focused ? { focused: true } : {}) });
const command = (name, options = []) => ({ name: 'baku', type: 1, options: [{ type: 1, name, options }] });
const guildInteraction = (type, data, guild = GUILD) => ({ type, application_id: APP, context: 0, guild_id: guild, authorizing_integration_owners: { '0': guild }, member: { user: { id: USER }, permissions: '0' }, app_permissions: '16384', data });
const invoke = (name, options, extras = {}) => handleInteraction({ type: 2, data: command(name, options) }, lookup, { origin, ...extras });

test('guild test command definition omits global contexts; optional personal installation extends the same commands', () => {
    const [pilot] = commandDefinitions();
    const [guild] = commandDefinitions('guild'), [dual] = commandDefinitions('dual');
    assert.equal(pilot.name, 'baku'); assert.equal(pilot.integration_types, undefined);
    assert.deepEqual(guild.integration_types, [0]); assert.deepEqual(guild.contexts, [0]);
    assert.deepEqual(dual.integration_types, [0, 1]); assert.deepEqual(dual.contexts, [0, 1, 2]);
    assert.deepEqual(pilot.options, dual.options);
    assert.deepEqual(pilot.options.map(x => x.name), ['card', 'toy', 'compare', 'help']);
});

test('autocomplete uses the full pinned public catalog, bounded unique labels, exact identities and meaningful filters', async () => {
    const records = await loadBotCatalog(), live = createLookup(records);
    assert.ok(records.length > 7000);
    assert.equal(new Set(records.map(r => r.id)).size, records.length);
    for (const row of records) {
        assert.ok(row.choice.length <= 100 && row.choice.endsWith(row.id));
        assert.equal(row.path, `/baku/${row.kind}/${row.id}/`);
        assert.ok(row.image === null || new URL(row.image).hostname === 'cards.donutcat.org');
    }
    const cards = live.choices('card', 'dragonoid');
    assert.ok(cards.length > 1 && cards.length <= 25); assert.ok(cards.every(c => c.value.startsWith('wiki-')));
    assert.equal(live.choices('card', 'wiki-279824')[0].value, 'wiki-279824');
    assert.equal(live.choices('toy', 'toy-0001')[0].value, 'toy-0001');
    assert.ok(live.choices('toy', 'pyrus dragonoid').every(c => c.value.startsWith('toy-')));
    assert.ok(live.choices('card', 'g2 dragonoid').length > 0);
    assert.ok(live.choices('toy', 'generation 1 delta dragonoid').some(c => c.value === 'toy-0001'));
    assert.equal(live.exact('Dragonoid'), null);
    assert.equal(live.exact('wiki-279824', 'toy'), null);
    assert.deepEqual(live.choices(null, 'no matching record xxxxx'), []);
    assert.ok(live.choices(null, '').length <= 25);
});

test('projection does not include account fields, title identity is not inferred', () => {
    const records = compactCatalog({ cards: [{ id: 'wiki-1', name: 'Demo', ownerId: 'private-owner', notes: 'secret', effect: 'Public printed effect' }] }, { models: [], sources: [], variants: [] });
    assert.doesNotMatch(JSON.stringify(records), /private-owner|secret/);
    assert.match(records[0].description, /Public printed effect/);
    assert.equal(records[0].id, 'wiki-1');
});

test('exact commands return rich links, private option, truthful comparison and no mention parsing', () => {
    const response = invoke('card', [record('wiki-1')]);
    assert.equal(response.type, 4); assert.equal(response.data.flags, undefined);
    assert.equal(response.data.embeds[0].url, `${origin}/baku/card/wiki-1/`);
    assert.equal(response.data.components[0].components[0].url, response.data.embeds[0].url);
    assert.deepEqual(response.data.allowed_mentions.parse, []);
    assert.equal(invoke('toy', [record('toy-1'), { type: 5, name: 'private', value: true }]).data.flags, 64);
    const comparison = invoke('compare', [record('wiki-2', 'left'), record('toy-1', 'right')]);
    assert.equal(comparison.data.embeds.length, 2); assert.equal(comparison.data.components[0].components.length, 2);
    const noEmbed = invoke('compare', [record('wiki-2', 'left'), record('toy-1', 'right')], { canEmbed: false });
    assert.equal(noEmbed.data.embeds, undefined); assert.ok(noEmbed.data.content.includes('/baku/card/wiki-2/') && noEmbed.data.content.includes('/baku/toy/toy-1/'));
    assert.equal(invoke('compare', [record('wiki-1', 'left'), record('wiki-1', 'right')]).data.flags, 64);
    assert.equal(invoke('card', [record('Dragonoid')]).data.flags, 64);
    assert.equal(invoke('toy', [record('wiki-1')]).data.flags, 64);
    assert.equal(invoke('card', [record('wiki-1'), record('wiki-2')]).data.flags, 64);
    assert.equal(invoke('help', []).type, 4);
});

test('autocomplete focuses only a valid record option and is limited to its command kind', () => {
    const response = handleInteraction({ type: 4, data: command('card', [record('dragonoid', 'record', true)]) }, lookup, { origin });
    assert.equal(response.type, 8); assert.ok(response.data.choices.every(c => c.value.startsWith('wiki-')));
    const compare = handleInteraction({ type: 4, data: command('compare', [record('dragonoid', 'left', true)]) }, lookup, { origin });
    assert.ok(compare.data.choices.some(c => c.value === 'toy-1'));
    assert.deepEqual(handleInteraction({ type: 4, data: command('card', [record('dragonoid')]) }, lookup, { origin }).data.choices, []);
});

test('installation policy accepts ordinary server members and optional personal installs only in enabled mode', () => {
    const input = guildInteraction(2, command('help'));
    assert.equal(installationPolicy(input, { mode: 'guild-pilot', testGuild: GUILD }).allowed, true);
    assert.equal(installationPolicy(input, { mode: 'guild-pilot', testGuild: OTHER }).allowed, false);
    const personal = { ...input, authorizing_integration_owners: { '1': USER } };
    assert.equal(installationPolicy(personal, { mode: 'guild' }).allowed, false);
    assert.deepEqual(installationPolicy(personal, { mode: 'dual' }), { allowed: true, forcePrivate: true });
    personal.member.permissions = String(1n << 50n);
    assert.deepEqual(installationPolicy(personal, { mode: 'dual' }), { allowed: true, forcePrivate: false });
    const dm = { ...input, context: 2, guild_id: undefined, member: undefined, user: { id: USER }, authorizing_integration_owners: { '1': USER } };
    assert.equal(installationPolicy(dm, { mode: 'dual' }).allowed, true);
    assert.equal(installationPolicy({ ...dm, authorizing_integration_owners: { '1': OTHER } }, { mode: 'dual' }).allowed, false);
});

test('signed HTTP interactions authenticate before processing, acknowledge PING and reject tampering, stale and unauthorized requests', async () => {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const key = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
    const env = { DISCORD_APPLICATION_ID: APP, DISCORD_PUBLIC_KEY: key, DISCORD_TEST_GUILD_ID: GUILD, DISCORD_INSTALL_MODE: 'guild-pilot', SITE_ORIGIN: origin };
    const now = Date.now(), timestamp = String(Math.floor(now / 1000));
    async function signed(payload, { time = timestamp, tamper = false } = {}) {
        const body = JSON.stringify(payload);
        const sig = Buffer.from(await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(time + body))).toString('hex');
        return new Request('https://local.example/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature-Ed25519': sig, 'X-Signature-Timestamp': time }, body: tamper ? body + ' ' : body });
    }
    const ping = { type: 1, application_id: APP };
    assert.deepEqual(await (await handleRequest(await signed(ping), env, lookup, now)).json(), { type: 1 });
    const input = guildInteraction(2, command('card', [record('wiki-1')]));
    const result = await handleRequest(await signed(input), env, lookup, now);
    assert.equal(result.status, 200); assert.match((await result.json()).data.embeds[0].url, /wiki-1/);
    assert.equal((await handleRequest(await signed(ping, { tamper: true }), env, lookup, now)).status, 401);
    assert.equal((await handleRequest(await signed(ping, { time: String(Number(timestamp) - 600) }), env, lookup, now)).status, 401);
    assert.equal((await handleRequest(await signed({ ...ping, application_id: OTHER }), env, lookup, now)).status, 401);
    assert.equal((await handleRequest(await signed(ping), {}, lookup, now)).status, 503);
    const denied = await handleRequest(await signed(guildInteraction(2, command('help'), OTHER)), env, lookup, now);
    assert.equal((await denied.json()).data.flags, 64);
    const suggestions = await handleRequest(await signed(guildInteraction(4, command('card', [record('drag', 'record', true)]))), env, lookup, now);
    assert.equal((await suggestions.json()).type, 8);
    assert.equal((await handleRequest(new Request('https://local.example/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(70000) }), env, lookup, now)).status, 413);
    assert.equal((await handleRequest(new Request('https://local.example/interactions'), env, lookup, now)).status, 405);
    const rates=[];
    const rateEnv={...env, RATE_DISCORD:{limit:async entry=>{rates.push(entry.key);return {success:false};}}};
    const busy=await handleRequest(await signed(input),rateEnv,lookup,now);
    assert.equal((await busy.json()).data.flags,64);assert.deepEqual(rates,[`discord:${USER}`]);
    const blockedAutocomplete=await handleRequest(await signed(guildInteraction(4, command('card', [record('drag','record',true)]))),rateEnv,lookup,now);
    assert.deepEqual((await blockedAutocomplete.json()).data.choices,[]);
    await handleRequest(await signed(ping),rateEnv,lookup,now);
    assert.equal(rates.length,2);
});
