import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { commandDefinitions } from '../../discord-bot/commands.js';
import { readPilotConfig, validatePilotConfig, PILOT_ENDPOINT } from './discord-pilot-config.js';
import { readDualConfig, dualInviteLinks } from './discord-dual-config.js';
import { commandShape, createDiscordApi, verifiedApplication, readTokenFromTerminal } from './discord-register-pilot.js';

const root = resolve(import.meta.dirname, '..', '..');
const serverDefault = () => ({ oauth2_install_params: { scopes: ['bot','applications.commands'], permissions: '0' } });
const userDefault = () => ({ oauth2_install_params: { scopes: ['applications.commands'], permissions: '0' } });
const sorted = values => Array.isArray(values) ? [...values].sort() : [];
const globalShape = command => ({ ...commandShape(command), contexts: sorted(command.contexts), integration_types: sorted(command.integration_types), default_member_permissions: command.default_member_permissions ?? null });
const sameCommand = (left, right) => JSON.stringify(globalShape(left)) === JSON.stringify(globalShape(right));
const scopes = config => sorted(config?.oauth2_install_params?.scopes);

export function installationSettings(current) {
    if (current !== undefined && current !== null && (typeof current !== 'object' || Array.isArray(current))) throw new Error('Unexpected application installation settings.');
    const existing = current || {};
    if (existing['1']?.oauth2_install_params && (JSON.stringify(scopes(existing['1'])) !== JSON.stringify(['applications.commands']) || String(existing['1'].oauth2_install_params.permissions ?? '0') !== '0')) throw new Error('Existing personal-install settings have different scopes or permissions. Review in Discord before changing them.');
    return { ...existing, '0': existing['0']?.oauth2_install_params ? existing['0'] : serverDefault(), '1': existing['1']?.oauth2_install_params ? existing['1'] : userDefault() };
}

export async function registerDual(pilot, { token, apply = false, replace = false, fetchImpl = fetch } = {}) {
    const { applicationId } = validatePilotConfig(pilot);
    const path = `/applications/${applicationId}/commands`, command = commandDefinitions('dual')[0], invites = dualInviteLinks(pilot);
    if (!apply) return { status: 'dry-run', path, command, installationDefaults: { '0': serverDefault(), '1': userDefault() }, invites };
    const call = createDiscordApi(token, fetchImpl), identity = await verifiedApplication(call, pilot);
    if (identity.interactions_endpoint_url !== PILOT_ENDPOINT) throw new Error('Unexpected Discord interaction endpoint. No installation settings or commands changed.');
    const settings = installationSettings(identity.integration_types_config);
    const existing = await call(path);
    if (!Array.isArray(existing)) throw new Error('Unexpected global command list.');
    const matches = existing.filter(row => row?.name === 'baku' && (row.type ?? 1) === command.type);
    if (matches.length > 1) throw new Error('Unexpected duplicate global /baku commands; no changes made.');
    const unchanged = matches.length === 1 && sameCommand(matches[0], command);
    if (matches.length && !unchanged && !replace) throw new Error('Existing global /baku differs. Review it before using --apply --replace; no settings changed.');
    // Enable the additional install context without replacing server scopes,
    // endpoint, OAuth settings, unrelated commands, or the pilot guild command.
    let installed = identity;
    if (!identity.integration_types_config?.['0']?.oauth2_install_params || !identity.integration_types_config?.['1']?.oauth2_install_params) {
        installed = await call('/applications/@me', 'PATCH', { integration_types_config: settings });
        if (installed?.id !== applicationId || installed.interactions_endpoint_url !== PILOT_ENDPOINT || !installed.integration_types_config?.['0'] || JSON.stringify(scopes(installed.integration_types_config?.['1'])) !== JSON.stringify(['applications.commands'])) throw new Error('Discord returned unexpected installation settings. Review the Developer Portal before retrying.');
    }
    const registered = unchanged ? matches[0] : await call(path, 'POST', command);
    if (registered?.application_id !== applicationId || registered.guild_id || !sameCommand(registered, command)) throw new Error('Discord returned an unexpected global command. Review before retrying.');
    return { status: unchanged ? 'already-current' : matches.length ? 'updated' : 'created', commandId: registered.id, applicationId, serverInstall: true, personalInstall: true, publicBot: installed.bot_public === true, invites };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const args = process.argv.slice(2);
    if (args.some(arg => !['--apply','--replace'].includes(arg)) || (args.includes('--replace') && !args.includes('--apply'))) throw new Error('Expected no arguments (dry run), --apply, or --apply --replace.');
    const pilot = await readPilotConfig(), apply = args.includes('--apply');
    if (apply) await readDualConfig();
    const token = apply ? process.env.BAKUGAN_DISCORD_BOT_TOKEN || await readTokenFromTerminal() : undefined;
    const result = await registerDual(pilot, { token, apply, replace: args.includes('--replace') });
    if (apply) await writeFile(join(root, '_discord-bot', 'dual-install-receipt.json'), JSON.stringify({ ...result, verifiedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(result, null, 2));
}
