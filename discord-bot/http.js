import { autocompleteResponse, handleInteraction, messageResponse } from './commands.js';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_AGE_SECONDS = 300;
const snowflake = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
const allowedOrigins = new Set(['https://donutcat.org', 'https://baku-stage.donutcat.org']);
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const hex = value => Uint8Array.from(value.match(/../g).map(part => Number.parseInt(part, 16)));
const bit = (value, flag) => {
    try { return typeof value === 'string' && /^\d{1,30}$/.test(value) && (BigInt(value) & flag) !== 0n; } catch { return false; }
};
const EMBED_LINKS = 1n << 14n;
const USE_EXTERNAL_APPS = 1n << 50n;

export function readBotConfig(env) {
    const mode = env.DISCORD_INSTALL_MODE || 'guild-pilot';
    if (!['guild-pilot', 'guild', 'dual'].includes(mode) || !snowflake(env.DISCORD_APPLICATION_ID) || !/^[0-9a-f]{64}$/i.test(env.DISCORD_PUBLIC_KEY || '') || !allowedOrigins.has(env.SITE_ORIGIN)) throw new Error('Discord endpoint is not configured.');
    if (mode === 'guild-pilot' && !snowflake(env.DISCORD_TEST_GUILD_ID)) throw new Error('Missing test server ID.');
    return { mode, applicationId: env.DISCORD_APPLICATION_ID, publicKey: env.DISCORD_PUBLIC_KEY.toLowerCase(), testGuild: env.DISCORD_TEST_GUILD_ID, origin: env.SITE_ORIGIN };
}

// Only the installation that authorized this interaction is relevant. Never
// infer a user's personal installation from membership in the server.
export function installationPolicy(interaction, config) {
    const owners = interaction.authorizing_integration_owners;
    const guild = interaction.guild_id;
    const inGuild = interaction.context === 0 && snowflake(guild);
    const serverInstalled = inGuild && owners?.['0'] === guild;
    if (config.mode === 'guild-pilot') return { allowed: serverInstalled && guild === config.testGuild, forcePrivate: false };
    if (config.mode === 'guild') return { allowed: serverInstalled, forcePrivate: false };
    if (serverInstalled) return { allowed: true, forcePrivate: false };
    if (interaction.context === 1 && owners?.['0'] === '0') return { allowed: true, forcePrivate: false };
    const invoker = inGuild ? interaction.member?.user?.id : interaction.user?.id;
    const personal = (inGuild || [1, 2].includes(interaction.context)) && snowflake(invoker) && owners?.['1'] === invoker;
    return { allowed: Boolean(personal), forcePrivate: Boolean(personal && inGuild && !bit(interaction.member?.permissions, USE_EXTERNAL_APPS)) };
}

async function boundedBody(request) {
    const length = request.headers.get('content-length');
    if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) return null;
    if (!request.body) return null;
    const reader = request.body.getReader(), chunks = [];
    let size = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX_BODY_BYTES) { await reader.cancel(); return null; }
            chunks.push(value);
        }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
}

let cachedKey, cachedKeyHex;
async function verify(publicKey, signature, timestamp, bytes, now) {
    if (!/^[0-9a-f]{128}$/i.test(signature || '') || !/^\d{10}$/.test(timestamp || '') || Math.abs(now / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return false;
    try {
        let key = cachedKeyHex === publicKey ? cachedKey : null;
        if (!key) { key = await crypto.subtle.importKey('raw', hex(publicKey), { name: 'Ed25519' }, false, ['verify']); cachedKey = key; cachedKeyHex = publicKey; }
        const prefix = encoder.encode(timestamp), signed = new Uint8Array(prefix.length + bytes.length);
        signed.set(prefix); signed.set(bytes, prefix.length);
        return await crypto.subtle.verify({ name: 'Ed25519' }, key, hex(signature), signed);
    } catch { return false; }
}

export async function handleRequest(request, env, lookup, now = Date.now()) {
    if (new URL(request.url).pathname !== '/interactions') return json({ error: 'Not found' }, 404);
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    let config;
    try { config = readBotConfig(env); } catch { return json({ error: 'Endpoint not configured' }, 503); }
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return json({ error: 'Expected JSON' }, 415);
    let bytes;
    try { bytes = await boundedBody(request); } catch { return json({ error: 'Invalid request' }, 400); }
    if (!bytes) return json({ error: 'Request body exceeds limit or is missing' }, 413);
    if (!await verify(config.publicKey, request.headers.get('x-signature-ed25519'), request.headers.get('x-signature-timestamp'), bytes, now)) return json({ error: 'Invalid signature' }, 401);
    let interaction;
    try { interaction = JSON.parse(decoder.decode(bytes)); } catch { return json({ error: 'Invalid JSON' }, 400); }
    if (!interaction || typeof interaction !== 'object' || interaction.application_id !== config.applicationId) return json({ error: 'Invalid application' }, 401);
    if (interaction.type === 1) return json({ type: 1 });
    if (![2, 4].includes(interaction.type)) return json({ error: 'Unsupported interaction' }, 400);
    const policy = installationPolicy(interaction, config);
    if (!policy.allowed) return json(interaction.type === 4 ? autocompleteResponse([]) : messageResponse('This Bakugan app is not available in this installation yet.', { privateReply: true }));
    if (env.RATE_DISCORD?.limit) {
        const invoker = interaction.context === 0 ? interaction.member?.user?.id : interaction.user?.id;
        let allowed = false;
        try { if (snowflake(invoker)) allowed = (await env.RATE_DISCORD.limit({ key: `discord:${invoker}` })).success === true; } catch { /* Keep responses bounded if the limiter is unavailable. */ }
        if (!allowed) return json(interaction.type === 4 ? autocompleteResponse([]) : messageResponse('Too many lookups or the lookup service is busy. Try again in a minute.', { privateReply: true }));
    }
    // Read-only synchronous replies. No bot token, outbound REST requests,
    // account DB, message archive, or interaction token storage is needed.
    return json(handleInteraction(interaction, lookup, { origin: config.origin, forcePrivate: policy.forcePrivate, canEmbed: bit(interaction.app_permissions, EMBED_LINKS) }));
}
