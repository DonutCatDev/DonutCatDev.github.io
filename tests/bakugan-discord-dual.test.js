import test from 'node:test';
import assert from 'node:assert/strict';
import { makePilotConfig, PILOT_ENDPOINT } from '../scripts/dev/discord-pilot-config.js';
import { makeDualConfig, validateDualConfig, dualInviteLinks, DUAL_RATE_LIMIT } from '../scripts/dev/discord-dual-config.js';
import { registerDual, installationSettings } from '../scripts/dev/discord-register-dual.js';
import { commandDefinitions } from '../discord-bot/commands.js';

const app = '111111111111111111', guild = '222222222222222222', key = 'ab'.repeat(32), token = 'synthetic-token';
const pilot = makePilotConfig({ applicationId: app, guildId: guild, publicKey: key, linkOrigin: 'https://donutcat.org' });
const server = { oauth2_install_params: { scopes: ['bot','applications.commands'], permissions: '0' } };
const personal = { oauth2_install_params: { scopes: ['applications.commands'], permissions: '0' } };
const desired = commandDefinitions('dual')[0];

test('dual Worker config preserves the entire pilot target, catalog origin, rollback, and new rate binding', () => {
    const dual = makeDualConfig(pilot);
    assert.equal(dual.vars.DISCORD_INSTALL_MODE, 'dual'); assert.equal(pilot.vars.DISCORD_INSTALL_MODE, 'guild-pilot');
    assert.deepEqual(dual.routes, pilot.routes); assert.equal(dual.name, pilot.name); assert.deepEqual(dual.ratelimits, [DUAL_RATE_LIMIT]);
    assert.deepEqual(validateDualConfig(dual, pilot), dual);
    assert.throws(() => validateDualConfig({ ...dual, vars: { ...dual.vars, SITE_ORIGIN: 'https://example.com' } }, pilot));
    const invites = dualInviteLinks(pilot);
    for (const [name, url] of Object.entries(invites)) {
        const parsed = new URL(url); assert.equal(parsed.origin, 'https://discord.com'); assert.equal(parsed.searchParams.get('client_id'), app);
        assert.equal(parsed.searchParams.get('integration_type'), name === 'server' ? '0' : '1');
        assert.equal(parsed.searchParams.has('guild_id'), false);
    }
    assert.equal(new URL(invites.personal).searchParams.get('scope'), 'applications.commands');
});

test('default install settings add commands-only user install and preserve existing server settings', () => {
    const existing = { ...server, oauth2_install_params: { ...server.oauth2_install_params, permissions: '16384' } };
    assert.deepEqual(installationSettings({ '0': existing }), { '0': existing, '1': personal });
    assert.throws(() => installationSettings({ '0':server, '1':{oauth2_install_params:{scopes:['identify','applications.commands'],permissions:'0'}} }), /different scopes/);
});

function fake({ identity = {}, commands = [], failPost = false } = {}) {
    const calls = [];
    let settings = { '0': server }, before = { id: app, verify_key: key, interactions_endpoint_url: PILOT_ENDPOINT, integration_types_config: settings, bot_public: true, ...identity };
    const fetchImpl = async (url, options) => {
        const route = new URL(url).pathname.replace('/api/v10',''), method = options.method;
        calls.push([method, route, options.body ? JSON.parse(options.body) : null]);
        assert.equal(options.headers.Authorization, `Bot ${token}`);
        if (route === '/applications/@me') {
            if (method === 'GET') return Response.json(before);
            assert.equal(method,'PATCH'); settings = JSON.parse(options.body).integration_types_config;
            before = { ...before, integration_types_config: settings };
            return Response.json(before);
        }
        if (route !== `/applications/${app}/commands`) throw new Error('Unexpected endpoint');
        if (method === 'GET') return Response.json(commands);
        assert.equal(method,'POST');
        if (failPost) return Response.json({}, { status: 429 });
        return Response.json({ ...JSON.parse(options.body), application_id:app, id:'333333333333333333' });
    };
    return { fetchImpl, calls };
}

test('dual dry run does not access credentials or network', async () => {
    const result = await registerDual(pilot, { fetchImpl: () => { throw new Error('Network called'); } });
    assert.equal(result.status,'dry-run'); assert.deepEqual(result.command.integration_types,[0,1]); assert.deepEqual(result.command.contexts,[0,1,2]);
});

test('dual rollout checks app and endpoint, enables user context, and upserts only global baku', async () => {
    const m = fake({ commands: [{name:'unrelated',type:1}] });
    const result = await registerDual(pilot,{token,apply:true,fetchImpl:m.fetchImpl});
    assert.equal(result.status,'created'); assert.equal(result.personalInstall,true); assert.equal(result.publicBot,true);
    assert.deepEqual(m.calls.map(row=>row.slice(0,2)),[['GET','/applications/@me'],['GET',`/applications/${app}/commands`],['PATCH','/applications/@me'],['POST',`/applications/${app}/commands`]]);
    assert.deepEqual(m.calls[2][2],{ integration_types_config:{'0':server,'1':personal} });
    assert.deepEqual(m.calls[3][2],desired);
    const bad = fake({identity:{interactions_endpoint_url:'https://wrong.example'}});
    await assert.rejects(registerDual(pilot,{token,apply:true,fetchImpl:bad.fetchImpl}),/Unexpected Discord interaction endpoint/);
    assert.equal(bad.calls.length,1);
});

test('reuse current dual registration; mismatched global command fails before settings changes', async () => {
    const current = { ...desired, application_id:app, id:'333333333333333333' };
    const same = fake({identity:{integration_types_config:{'0':server,'1':personal}},commands:[current]});
    assert.equal((await registerDual(pilot,{token,apply:true,fetchImpl:same.fetchImpl})).status,'already-current');
    assert.equal(same.calls.length,2);
    const changed = fake({commands:[{...current,description:'Different'}]});
    await assert.rejects(registerDual(pilot,{token,apply:true,fetchImpl:changed.fetchImpl}),/no settings changed/);
    assert.equal(changed.calls.length,2);
    const partial = fake({failPost:true});
    await assert.rejects(registerDual(pilot,{token,apply:true,fetchImpl:partial.fetchImpl}),/HTTP 429/);
    assert.equal(partial.calls.length,4);
});
