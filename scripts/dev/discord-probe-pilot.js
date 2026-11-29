import { PILOT_ENDPOINT, readPilotConfig } from './discord-pilot-config.js';

const config = await readPilotConfig();
const get = await fetch(PILOT_ENDPOINT, { redirect: 'error', signal: AbortSignal.timeout(15000) });
if (get.status !== 405) throw new Error(`Expected HTTP 405 on GET; received ${get.status}.`);
const unsigned = await fetch(PILOT_ENDPOINT, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 1, application_id: config.vars.DISCORD_APPLICATION_ID }) });
if (unsigned.status !== 401) throw new Error(`Expected HTTP 401 for unsigned PING; received ${unsigned.status}.`);
console.log('Pilot HTTPS endpoint reachable; unsigned PING rejected. Real signed Discord PING must still pass in the Developer Portal.');
