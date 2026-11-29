import { sections } from '../site-config.js';

export const SUMMARY_LIMIT = 1900;
const LIST_LABELS = Object.freeze({ owned: 'Have', wanted: 'Want', offered: 'Trade' });
const ZONE_LABELS = Object.freeze({ gate: 'Gate cards', ability: 'Ability cards', deck: 'Main deck', nanogan: 'Nanogan cards' });
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Snapshot fields are user-controlled text. Preserve names without letting
// line breaks, Discord markdown, or mention syntax change the message layout.
function safeText(value, limit = 120) {
    const clean = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim() : '';
    const chars = Array.from(clean);
    const clipped = chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : clean;
    return clipped.replaceAll('@', '＠').replaceAll('<', '‹').replaceAll('>', '›').replace(/[\\*_~`|\[\]()#]/gu, '\\$&');
}

export function snapshotUrl(kind, id, origin) {
    if (!['list', 'deck'].includes(kind) || typeof id !== 'string' || !UUID.test(id)) throw new Error('Invalid publication identity.');
    const base = new URL(origin);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid share origin.');
    const route = `${sections.baku.route}/${kind === 'list' ? 'shared' : 'deckbuilder'}/`;
    return new URL(`${route}?${new URLSearchParams({ [kind === 'list' ? 'id' : 'share']: id.toLowerCase() })}`, base.origin).href;
}

function boundedSummary(header, rows, url) {
    const footer = `\n\nFull published snapshot: ${url}`;
    let text = header;
    let count = 0;
    for (const row of rows) {
        const omitted = rows.length - count - 1;
        const suffix = omitted ? `\n… ${omitted} more entries in the full snapshot` : '';
        if ((text + '\n' + row + suffix + footer).length > SUMMARY_LIMIT) break;
        text += '\n' + row;
        count++;
    }
    if (count < rows.length) text += `\n… ${rows.length - count} more entries in the full snapshot`;
    const message = text + footer;
    if (message.length > SUMMARY_LIMIT) throw new Error('Summary exceeds the message budget.');
    return message;
}

export function formatListSummary(snapshot, origin) {
    const url = snapshotUrl('list', snapshot.id, origin);
    const label = LIST_LABELS[snapshot.quantityField];
    if (!Object.hasOwn(LIST_LABELS, snapshot.quantityField) || !Array.isArray(snapshot.entries)) throw new Error('Expected a published list.');
    const count = snapshot.entries.reduce((sum, row) => sum + row.quantity, 0);
    const header = `**Bakugan ${label} list — ${safeText(snapshot.title, 100)}**\n${snapshot.entries.length} entries · ${count} copies`;
    const rows = snapshot.entries.map(row => `• ${row.quantity} × ${safeText(row.name)} [${row.kind === 'card' ? 'Card' : 'Toy'}]${row.set ? ` · ${safeText(row.set, 70)}` : ''}${row.serial ? ` · ${safeText(row.serial, 50)}` : ''} (${safeText(row.id, 80)})`);
    return { url, message: boundedSummary(header, rows, url) };
}

export function formatDeckSummary(snapshot, origin, formatLabel = snapshot.deck.formatId) {
    const url = snapshotUrl('deck', snapshot.id, origin);
    const deck = snapshot.deck;
    const zoneCounts = Object.entries(ZONE_LABELS).map(([zone, label]) => [label, deck.cards.filter(row => row.zone === zone).reduce((sum, row) => sum + row.quantity, 0)]).filter(([, count]) => count > 0);
    const cores = Object.entries(deck.cores).filter(([, count]) => count > 0).map(([name, count]) => `${count} ${safeText(name, 40)}`);
    const header = `**Bakugan deck — ${safeText(deck.title, 100)}**\n${safeText(formatLabel, 120)}\nTeam: ${deck.team.length}${zoneCounts.map(([label, count]) => ` · ${label}: ${count}`).join('')}${cores.length ? `\nBakuCores: ${cores.join(', ')}` : ''}`;
    const rows = deck.team.map(row => `• Team: ${safeText(row.name)} (${safeText(row.toyId, 80)})${row.cardId ? ` · Character ${safeText(row.cardId, 80)}` : ''}`);
    for (const [zone, label] of Object.entries(ZONE_LABELS)) {
        rows.push(...deck.cards.filter(row => row.zone === zone).map(row => `• ${label}: ${row.quantity} × ${safeText(row.name)} (${safeText(row.id, 80)})${row.supportToyId ? ` · Support ${safeText(row.supportToyId, 80)}` : ''}`));
    }
    return { url, message: boundedSummary(header, rows, url) };
}

// Only invoked after a public snapshot has been successfully retrieved.
// This module does not fetch, publish, retain, or transmit any account data.
export function mountSnapshotShare(container, kind, snapshot, { origin = location.origin, clipboard = navigator.clipboard, formatLabel } = {}) {
    if (!['list', 'deck'].includes(kind)) throw new Error('Invalid publication kind.');
    const { url, message } = kind === 'list' ? formatListSummary(snapshot, origin) : formatDeckSummary(snapshot, origin, formatLabel);
    const controller = new AbortController();
    const document = container.ownerDocument;
    const create = (tag, text = '') => { const element = document.createElement(tag); element.textContent = text; return element; };
    const heading = create('h3', 'Share in Discord');
    const note = create('p', 'Copy only the link, or review and copy this ready-to-paste summary of the published snapshot. Copies pasted in chat may remain after the owner revokes the link. Nothing is posted automatically.');
    const label = create('label', 'Discord message preview');
    const preview = create('textarea');
    preview.readOnly = true; preview.rows = 7; preview.value = message;
    label.append(preview);
    const actions = create('div'); actions.className = 'snapshot-share-actions';
    const linkButton = create('button', 'Copy link'); linkButton.type = 'button'; linkButton.className = 'clear-button';
    const messageButton = create('button', 'Copy Discord summary'); messageButton.type = 'button'; messageButton.className = 'primary-button';
    const fallback = create('input'); fallback.type = 'url'; fallback.readOnly = true; fallback.value = url; fallback.hidden = true; fallback.setAttribute('aria-label', 'Published snapshot URL');
    const status = create('p'); status.setAttribute('role', 'status');
    const copy = async (value, field, success) => {
        try {
            if (!clipboard?.writeText) throw new Error('Clipboard unavailable');
            await clipboard.writeText(value);
            if (!controller.signal.aborted) { fallback.hidden = true; status.textContent = success; }
        } catch {
            if (!controller.signal.aborted) { field.hidden = false; field.focus(); field.select(); status.textContent = 'Copy the selected text manually.'; }
        }
    };
    linkButton.addEventListener('click', () => copy(url, fallback, 'Link copied.'), { signal: controller.signal });
    messageButton.addEventListener('click', () => copy(message, preview, 'Summary copied. Paste it in Discord.'), { signal: controller.signal });
    actions.append(linkButton, messageButton);
    container.classList.add('snapshot-share-panel');
    container.replaceChildren(heading, note, label, actions, fallback, status);
    container.hidden = false;
    return () => { controller.abort(); container.replaceChildren(); container.hidden = true; };
}
