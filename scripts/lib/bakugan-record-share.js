import { sections } from '../site-config.js';

export function recordPath(kind, id) {
    const patterns = { card: /^wiki-\d+(?:-[a-z0-9]+)*$/, toy: /^toy-\d+$/ };
    if (!Object.hasOwn(patterns, kind) || typeof id !== 'string' || !patterns[kind].test(id)) throw new Error('Invalid catalog record identity.');
    const suite = sections.baku;
    return `${suite.route}/${suite.recordRoutes[kind]}/${id}/`;
}

// Only the public catalog identity is used. The current location's query,
// collection state, and account session never contribute to the share URL.
export function recordShareUrl(kind, id, origin) {
    const base = new URL(origin);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid share origin.');
    return new URL(recordPath(kind, id), base.origin).href;
}

export function mountRecordShare(container, kind, id, { origin = location.origin, clipboard = navigator.clipboard } = {}) {
    const url = recordShareUrl(kind, id, origin);
    const document = container.ownerDocument;
    const controller = new AbortController();
    const create = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node; };
    const link = create('a', 'Open shareable record');
    link.href = url;
    link.className = 'source-link';
    const copy = create('button', 'Copy Discord share link');
    copy.type = 'button';
    copy.className = 'clear-button';
    const status = create('p', '');
    status.className = 'record-share-status';
    status.setAttribute('role', 'status');
    const manual = document.createElement('input');
    manual.type = 'url';
    manual.readOnly = true;
    manual.value = url;
    manual.setAttribute('aria-label', 'Shareable record URL');
    manual.hidden = true;
    manual.className = 'record-share-url';
    copy.addEventListener('click', async () => {
        try {
            if (!clipboard?.writeText) throw new Error('Clipboard unavailable');
            await clipboard.writeText(url);
            if (!controller.signal.aborted) { manual.hidden = true; status.textContent = 'Link copied. Paste it in Discord to share this exact record.'; }
        } catch {
            if (!controller.signal.aborted) {
                manual.hidden = false;
                manual.focus(); manual.select();
                status.textContent = 'Copy the selected URL manually, or use the link above.';
            }
        }
    }, { signal: controller.signal });
    container.classList.add('record-share-controls');
    container.replaceChildren(link, copy, manual, status);
    container.hidden = false;
    return () => { controller.abort(); container.replaceChildren(); container.hidden = true; };
}
