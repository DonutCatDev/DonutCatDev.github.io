// Optional local workerd smoke check; no deployment or Discord connection.
// Set BAKUGAN_MINIFLARE_MODULE to the installed module's dist/src/index.js.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildDiscordBot } from './build-discord-bot.js';

if (!process.env.BAKUGAN_MINIFLARE_MODULE) throw new Error('Set BAKUGAN_MINIFLARE_MODULE to an installed Miniflare module.');
const { Miniflare, Response: RuntimeResponse } = await import(pathToFileURL(resolve(process.env.BAKUGAN_MINIFLARE_MODULE)).href);
const prepared = process.argv.includes('--prepared-dual');
// Preserve the deployed catalog when verifying an installation-only change.
const output = prepared ? resolve('_discord-bot') : (await buildDiscordBot()).output;
const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign','verify']);
const app = '111111111111111111', guild = '222222222222222222', user = '333333333333333333';
const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
const bindings = { DISCORD_APPLICATION_ID: app, DISCORD_PUBLIC_KEY: publicKey, DISCORD_TEST_GUILD_ID: guild, DISCORD_INSTALL_MODE: 'guild-pilot', SITE_ORIGIN: 'https://baku-stage.donutcat.org' };
const options = { modules: true, modulesRules: [{ type: 'ESModule', include: ['**/*.js'], fallthrough: true }], modulesRoot: output, scriptPath: join(output, 'worker.js'), compatibilityDate: '2026-07-30', cf: false, bindings, outboundService: () => new RuntimeResponse('No outbound requests in this smoke test', { status: 502 }) };
const mf = new Miniflare(options);
async function request(body, tamper = false) {
    const text = JSON.stringify({ application_id: app, ...body }), timestamp = String(Math.floor(Date.now() / 1000));
    const signature = Buffer.from(await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(timestamp + text))).toString('hex');
    return mf.dispatchFetch('https://local.example/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature-Ed25519': signature, 'X-Signature-Timestamp': timestamp }, body: tamper ? text + ' ' : text });
}
const invocation = (type, name, options) => ({ type, context: 0, guild_id: guild, authorizing_integration_owners: { '0': guild }, member: { user: { id: user }, permissions: '0' }, app_permissions: '16384', data: { name: 'baku', options: [{ type: 1, name, options }] } });
try {
    const started = performance.now();
    const ping = await request({ type: 1 }); assert.equal(ping.status, 200); assert.deepEqual(await ping.json(), { type: 1 });
    const cold = performance.now() - started;
    const suggestions = await request(invocation(4, 'card', [{ type: 3, name: 'record', value: 'Pyrus Dragonoid', focused: true }]));
    const choices = (await suggestions.json()).data.choices; assert.ok(choices.length > 1 && choices.length <= 25);
    const card = await request(invocation(2, 'card', [{ type: 3, name: 'record', value: 'wiki-279824' }]));
    assert.equal((await card.json()).data.embeds[0].url, 'https://baku-stage.donutcat.org/baku/card/wiki-279824/');
    const compare = await request(invocation(2, 'compare', [{ type: 3, name: 'left', value: 'wiki-279824' }, { type: 3, name: 'right', value: 'toy-0019' }]));
    assert.equal((await compare.json()).data.embeds.length, 2);
    assert.equal((await request({ type: 1 }, true)).status, 401);
    const denied = await request({ ...invocation(2, 'help', []), guild_id: '444444444444444444' }); assert.equal((await denied.json()).data.flags, 64);
    const warm = performance.now();
    for (let i = 0; i < 30; i++) assert.equal((await request(invocation(4, 'toy', [{ type: 3, name: 'record', value: 'dragonoid', focused: true }]))).status, 200);
    console.log(`Local workerd signed PING, autocomplete, exact public results, comparison, signature and guild checks passed; cold wall ${cold.toFixed(1)} ms, 30 warm signed requests ${Math.round(performance.now() - warm)} ms. Not a hosted CPU measurement.`);
    await mf.setOptions({ ...options, bindings: { ...bindings, DISCORD_INSTALL_MODE: 'dual' } });
    const personal = { ...invocation(2, 'card', [{ type: 3, name: 'record', value: 'wiki-279824' }]), authorizing_integration_owners: { '1': user } };
    assert.equal((await (await request(personal)).json()).data.flags, 64);
    const dm = { ...personal, context: 2, guild_id: undefined, member: undefined, user: { id: user } };
    assert.equal((await (await request(dm)).json()).data.embeds[0].url, 'https://baku-stage.donutcat.org/baku/card/wiki-279824/');
    console.log('Local workerd optional personal-install context and external-app private fallback passed.');
    if (prepared) {
        await mf.setOptions({ ...options, bindings: { ...bindings, DISCORD_INSTALL_MODE: 'dual' }, ratelimits: { RATE_DISCORD: { namespace_id: '1576733588', simple: { limit: 2, period: 60 } } } });
        assert.equal((await (await request({ type: 1 })).json()).type, 1);
        assert.equal((await (await request(invocation(2, 'help', []))).json()).type, 4);
        assert.equal((await (await request(dm)).json()).data.embeds[0].url, 'https://baku-stage.donutcat.org/baku/card/wiki-279824/');
        const limited = await (await request(invocation(2, 'help', []))).json();
        assert.equal(limited.data.flags, 64);
        assert.match(limited.data.content, /Too many lookups/);
        assert.deepEqual((await (await request(invocation(4, 'card', [{ type: 3, name: 'record', value: 'Dragonoid', focused: true }]))).json()).data.choices, []);
        assert.equal((await (await request({ type: 1 })).json()).type, 1);
        console.log('Local workerd native rate-limit binding passed for both installation contexts; PING remains available.');
    }
} finally { await mf.dispose(); }
