import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildDiscordBot } from './build-discord-bot.js';
import { readBotConfig } from '../../discord-bot/http.js';

const root = resolve(import.meta.dirname, '..', '..');
export const PILOT_WORKER = 'bakugan-discord-pilot';
export const PILOT_HOST = 'baku-discord-stage.donutcat.org';
export const PILOT_ENDPOINT = `https://${PILOT_HOST}/interactions`;
export const PILOT_CONFIG_PATH = join(root, '_discord-bot', 'wrangler.pilot.json');
// Public OAuth application IDs only; never use either login app for this bot.
const ACCOUNT_APPS = new Set(['1576505859758886983', '1576133693305655406']);

export function makePilotConfig({ applicationId, publicKey, guildId, linkOrigin = 'https://baku-stage.donutcat.org' }) {
    const vars = { DISCORD_APPLICATION_ID: applicationId, DISCORD_PUBLIC_KEY: publicKey, DISCORD_TEST_GUILD_ID: guildId, DISCORD_INSTALL_MODE: 'guild-pilot', SITE_ORIGIN: linkOrigin };
    const config = { name: PILOT_WORKER, main: 'worker.js', compatibility_date: '2026-07-30', workers_dev: false, preview_urls: false, routes: [{ pattern: PILOT_HOST, custom_domain: true }], vars };
    validatePilotConfig(config);
    return config;
}

export function validatePilotConfig(config) {
    const expectedKeys = ['name','main','compatibility_date','workers_dev','preview_urls','routes','vars'];
    if (!config || Object.keys(config).some(key => !expectedKeys.includes(key)) || config.name !== PILOT_WORKER || config.main !== 'worker.js' || config.compatibility_date !== '2026-07-30' || config.workers_dev !== false || config.preview_urls !== false || config.routes?.length !== 1 || Object.keys(config.routes[0]).length !== 2 || config.routes[0].pattern !== PILOT_HOST || config.routes[0].custom_domain !== true) throw new Error('Not the isolated Discord pilot configuration.');
    const keys = ['DISCORD_APPLICATION_ID','DISCORD_PUBLIC_KEY','DISCORD_TEST_GUILD_ID','DISCORD_INSTALL_MODE','SITE_ORIGIN'];
    if (!config.vars || Object.keys(config.vars).length !== keys.length || Object.keys(config.vars).some(key => !keys.includes(key))) throw new Error('Unexpected Discord pilot variables.');
    const identity = readBotConfig(config.vars);
    if (identity.mode !== 'guild-pilot' || ACCOUNT_APPS.has(identity.applicationId) || identity.applicationId === identity.testGuild || /^0+$/.test(identity.publicKey)) throw new Error('Use a separate new Discord application and a real test server.');
    return identity;
}

export function pilotInvite(config) {
    const { applicationId, testGuild } = validatePilotConfig(config);
    return `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: applicationId, scope: 'bot applications.commands', permissions: '0', guild_id: testGuild, disable_guild_select: 'true', integration_type: '0' })}`;
}

export async function readPilotConfig() {
    const value = JSON.parse(await readFile(PILOT_CONFIG_PATH, 'utf8'));
    validatePilotConfig(value);
    return value;
}

export async function preparePilot(config) {
    validatePilotConfig(config);
    await buildDiscordBot();
    await writeFile(PILOT_CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8');
    console.log(`Prepared ignored pilot config: ${PILOT_CONFIG_PATH}\nPilot endpoint: ${PILOT_ENDPOINT}\nServer-only invite: ${pilotInvite(config)}\nNo remote changes made.`);
    return config;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const [, , applicationId, publicKey, guildId, linkOrigin] = process.argv;
    if (process.argv.length < 5 || process.argv.length > 6) throw new Error('Usage: npm run discord:configure -- <application-id> <public-key> <test-guild-id> [link-origin]');
    await preparePilot(makePilotConfig({ applicationId, publicKey, guildId, linkOrigin }));
}
