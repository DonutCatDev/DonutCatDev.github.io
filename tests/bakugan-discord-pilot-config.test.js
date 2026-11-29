import test from 'node:test';
import assert from 'node:assert/strict';
import { makePilotConfig, validatePilotConfig, pilotInvite, PILOT_HOST, PILOT_WORKER } from '../scripts/dev/discord-pilot-config.js';
import { registerPilot, registrationPlan } from '../scripts/dev/discord-register-pilot.js';

const applicationId = '111111111111111111', guildId = '222222222222222222', publicKey = 'ab'.repeat(32);
const config = makePilotConfig({ applicationId, guildId, publicKey, linkOrigin: 'https://donutcat.org' });
const token = 'synthetic-fixture-token';

test('pilot config is isolated from both account Workers, production DNS, and global installs', () => {
    assert.equal(config.name, PILOT_WORKER); assert.equal(config.workers_dev, false); assert.equal(config.preview_urls, false);
    assert.deepEqual(config.routes, [{ pattern: PILOT_HOST, custom_domain: true }]);
    assert.equal(validatePilotConfig(config).mode, 'guild-pilot');
    for (const app of ['1576505859758886983','1576133693305655406',guildId]) assert.throws(() => makePilotConfig({ applicationId: app, publicKey, guildId }));
    assert.throws(() => makePilotConfig({ applicationId, publicKey, guildId, linkOrigin:'https://example.com' }));
    assert.throws(() => validatePilotConfig({ ...config, routes:[{pattern:'donutcat.org',custom_domain:true}] }));
    assert.throws(() => validatePilotConfig({ ...config, vars:{...config.vars,DISCORD_INSTALL_MODE:'dual'} }));
    const invite = new URL(pilotInvite(config));
    assert.equal(invite.origin, 'https://discord.com'); assert.equal(invite.searchParams.get('guild_id'), guildId);
    assert.equal(invite.searchParams.get('disable_guild_select'), 'true'); assert.equal(invite.searchParams.get('permissions'), '0');
    assert.equal(invite.searchParams.get('scope'), 'bot applications.commands');
});

test('registration dry-run makes no network calls', async () => {
    const result = await registerPilot(config, { fetchImpl: () => { throw new Error('Unintended network access'); } });
    assert.equal(result.status, 'dry-run');
    assert.equal(result.path, `/applications/${applicationId}/guilds/${guildId}/commands`);
    assert.equal(result.command.name, 'baku'); assert.equal(result.command.integration_types, undefined);
});

function fakeDiscord({ app = applicationId, key = publicKey, existing = [], fail = null } = {}) {
    const calls = [], { path } = registrationPlan(config);
    let posted = null;
    const fetchImpl = async (url, options) => {
        const route = new URL(url).pathname.replace('/api/v10', '');
        assert.equal(new URL(url).origin, 'https://discord.com');
        assert.equal(options.headers.Authorization, `Bot ${token}`);
        calls.push([options.method, route]);
        if (route === '/applications/@me') return Response.json({ id: app, verify_key: key });
        if (route !== path) throw new Error('Unexpected endpoint');
        if (fail) return Response.json({ error: 'Do not print this response body' }, { status: fail });
        if (options.method === 'GET') return Response.json(existing);
        posted = JSON.parse(options.body);
        return Response.json({ ...posted, id:'333333333333333333', application_id:applicationId, guild_id:guildId });
    };
    return { fetchImpl, calls, get posted() { return posted; } };
}

test('applied registration verifies bot identity and creates only the named test-guild command', async () => {
    const mock = fakeDiscord({ existing:[{ name:'unrelated',type:1 }] });
    const result = await registerPilot(config, {token,apply:true,fetchImpl:mock.fetchImpl});
    assert.equal(result.status, 'created'); assert.equal(mock.posted.name,'baku');
    assert.deepEqual(mock.calls,[['GET','/applications/@me'],['GET',registrationPlan(config).path],['POST',registrationPlan(config).path]]);
    for (const bad of [{app:'333333333333333333'},{key:'cd'.repeat(32)}]) {
        const wrong = fakeDiscord(bad);
        await assert.rejects(registerPilot(config,{token,apply:true,fetchImpl:wrong.fetchImpl}),/different application/);
        assert.deepEqual(wrong.calls,[['GET','/applications/@me']]);
    }
});

test('existing command is not overwritten without explicit replacement; unchanged command is skipped', async () => {
    const current = {...registrationPlan(config).command,id:'333333333333333333'};
    const same = fakeDiscord({existing:[current]});
    assert.equal((await registerPilot(config,{token,apply:true,fetchImpl:same.fetchImpl})).status,'already-current');
    assert.equal(same.calls.length,2);
    const changed = fakeDiscord({existing:[{...current,description:'Existing different command'}]});
    await assert.rejects(registerPilot(config,{token,apply:true,fetchImpl:changed.fetchImpl}),/No commands changed/);
    assert.equal(changed.calls.length,2);
    const replacement = fakeDiscord({existing:[{...current,description:'Existing different command'}]});
    assert.equal((await registerPilot(config,{token,apply:true,replace:true,fetchImpl:replacement.fetchImpl})).status,'updated');
    assert.equal(replacement.calls.length,3);
    const rate = fakeDiscord({fail:429});
    await assert.rejects(registerPilot(config,{token,apply:true,fetchImpl:rate.fetchImpl}), error => error.message.includes('429') && !error.message.includes('Do not print'));
});
