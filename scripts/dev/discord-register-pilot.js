import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { commandDefinitions } from '../../discord-bot/commands.js';
import { readPilotConfig, validatePilotConfig } from './discord-pilot-config.js';

const API = 'https://discord.com/api/v10';
export const commandShape = command => ({ type: command.type ?? 1, name: command.name, description: command.description, options: (command.options || []).map(optionShape) });
function optionShape(option) {
    return { type: option.type, name: option.name, description: option.description, required: option.required ?? false, autocomplete: option.autocomplete ?? false,
        ...(option.max_length === undefined ? {} : { max_length: option.max_length }), options: (option.options || []).map(optionShape) };
}

export function registrationPlan(config) {
    const { applicationId, testGuild } = validatePilotConfig(config);
    return { path: `/applications/${applicationId}/guilds/${testGuild}/commands`, command: commandDefinitions('guild-pilot')[0] };
}

export async function registerPilot(config, { token, apply = false, replace = false, fetchImpl = fetch } = {}) {
    const { path, command } = registrationPlan(config);
    if (!apply) return { status: 'dry-run', path, command };
    const call = createDiscordApi(token, fetchImpl);
    const identity = await verifiedApplication(call, config);
    const current = await call(path);
    if (!Array.isArray(current)) throw new Error('Unexpected Discord command list.');
    const matches = current.filter(row => row?.name === command.name && (row.type ?? 1) === command.type);
    if (matches.length > 1) throw new Error('Unexpected duplicate command identities; no changes made.');
    if (matches.length && JSON.stringify(commandShape(matches[0])) === JSON.stringify(commandShape(command))) return { status: 'already-current', id: matches[0].id };
    if (matches.length && !replace) throw new Error('Existing /baku command differs. Run with --apply --replace only after reviewing it. No commands changed.');
    // POST upserts this one named command only. Never use bulk overwrite or
    // any global registration path in a controlled guild pilot.
    const result = await call(path, 'POST', command);
    if (result?.name !== 'baku' || result.application_id !== identity.id || result.guild_id !== config.vars.DISCORD_TEST_GUILD_ID || JSON.stringify(commandShape(result)) !== JSON.stringify(commandShape(command))) throw new Error('Discord accepted the request but the returned command could not be verified. Check the test server before retrying.');
    return { status: matches.length ? 'updated' : 'created', id: result.id };
}

export function createDiscordApi(token, fetchImpl = fetch) {
    if (typeof token !== 'string' || !token || /\s/.test(token) || token.length > 200) throw new Error('Provide the new bot token only in the local process environment.');
    return async (route, method = 'GET', body) => {
        let response;
        try { response = await fetchImpl(API + route, { method, redirect: 'error', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://donutcat.org, 1.0)' }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
        catch { throw new Error('Discord API request failed (network or timeout).'); }
        if (!response.ok) throw new Error(`Discord API returned HTTP ${response.status}. No response body or token logged.`);
        try { return await response.json(); } catch { throw new Error('Unexpected Discord API response.'); }
    };
}

export async function verifiedApplication(call, config) {
    const identity = await call('/applications/@me');
    if (identity?.id !== config.vars.DISCORD_APPLICATION_ID || String(identity?.verify_key || '').toLowerCase() !== config.vars.DISCORD_PUBLIC_KEY.toLowerCase()) throw new Error('Bot token belongs to a different application or verification key. No commands changed.');
    return identity;
}

export async function readTokenFromTerminal() {
    if (!process.stdin.isTTY) throw new Error('Set BAKUGAN_DISCORD_BOT_TOKEN in a local terminal process, or run this command interactively. Never put a token in chat or command arguments.');
    // Keep terminal input off the screen. The token is held in this process
    // only, not in a file, history, configuration, or command-line argument.
    const output = new Writable({ write(_chunk, _encoding, done) { done(); } });
    const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
    process.stdout.write('Paste the NEW pilot bot token (hidden), then press Enter: ');
    try { return (await rl.question('')).trim(); }
    finally { rl.close(); process.stdout.write('\n'); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const args = process.argv.slice(2);
    if (args.some(arg => !['--apply', '--replace'].includes(arg)) || (args.includes('--replace') && !args.includes('--apply'))) throw new Error('Expected no arguments (dry run), --apply, or --apply --replace.');
    const config = await readPilotConfig();
    const apply = args.includes('--apply');
    const token = apply ? process.env.BAKUGAN_DISCORD_BOT_TOKEN || await readTokenFromTerminal() : undefined;
    const result = await registerPilot(config, { token, apply, replace: args.includes('--replace') });
    console.log(JSON.stringify(result, null, 2));
}
