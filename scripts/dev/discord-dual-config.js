import { cp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readPilotConfig, validatePilotConfig, PILOT_CONFIG_PATH, PILOT_ENDPOINT } from './discord-pilot-config.js';

const root = resolve(import.meta.dirname, '..', '..');
export const DUAL_CONFIG_PATH = join(root, '_discord-bot', 'wrangler.dual.json');
export const DUAL_RATE_LIMIT = Object.freeze({ name: 'RATE_DISCORD', namespace_id: '1576733588', simple: Object.freeze({ limit: 90, period: 60 }) });

export function makeDualConfig(pilot) {
    validatePilotConfig(pilot);
    return { ...structuredClone(pilot), vars: { ...pilot.vars, DISCORD_INSTALL_MODE: 'dual' }, ratelimits: [structuredClone(DUAL_RATE_LIMIT)] };
}

export function validateDualConfig(config, pilot) {
    const expected = makeDualConfig(pilot);
    if (JSON.stringify(config) !== JSON.stringify(expected)) throw new Error('Dual configuration must preserve the verified pilot identity, endpoint, and catalog origin.');
    return config;
}

export function dualInviteLinks(pilot) {
    const { applicationId } = validatePilotConfig(pilot);
    const invite = params => `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: applicationId, ...params })}`;
    return { server: invite({ scope: 'bot applications.commands', permissions: '0', integration_type: '0' }), personal: invite({ scope: 'applications.commands', integration_type: '1' }) };
}

export async function readDualConfig() {
    const pilot = await readPilotConfig(), dual = JSON.parse(await readFile(DUAL_CONFIG_PATH, 'utf8'));
    return validateDualConfig(dual, pilot);
}

export async function prepareDualConfig() {
    const pilot = await readPilotConfig(), config = makeDualConfig(pilot), output = join(root, '_discord-bot');
    // Reuse the already verified public catalog, including any older live pin.
    // An unrelated unpushed catalog update must not change the deployed index.
    const catalog = await readFile(join(output, 'catalog.js'), 'utf8');
    if (!catalog.startsWith('// Generated from the pinned public catalogs. Do not edit.\nexport default ')) throw new Error('Missing the verified pilot catalog bundle.');
    for (const file of ['catalog-lookup.js','commands.js','http.js','worker.js']) await cp(join(root, 'discord-bot', file), join(output, file));
    await writeFile(DUAL_CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8');
    console.log(`Dual-install configuration ready: ${DUAL_CONFIG_PATH}\nRollback remains ${PILOT_CONFIG_PATH}\nInteraction endpoint unchanged: ${PILOT_ENDPOINT}\nNo catalog regeneration or remote changes.`);
    console.log(JSON.stringify(dualInviteLinks(pilot), null, 2));
    return config;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await prepareDualConfig();
