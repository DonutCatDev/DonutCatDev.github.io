// Runtime-only public catalog lookup. The index is generated from the same
// pinned records used to create GitHub Pages share links, never account data.
export const MAX_CHOICES = 25;
export const fold = value => String(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();
export function clip(value, limit) {
    const text = String(value);
    if (text.length <= limit) return text;
    let prefix = text.slice(0, limit - 1);
    if (/[\uD800-\uDBFF]$/.test(prefix)) prefix = prefix.slice(0, -1);
    return prefix + '…';
}

export function createLookup(records) {
    const byId = new Map(records.map(record => [record.id, record]));
    if (byId.size !== records.length) throw new Error('Duplicate public catalog identity.');
    const exact = (id, kind = null) => {
        if (typeof id !== 'string' || id.length > 100) return null;
        const record = byId.get(id.toLowerCase());
        return record && (!kind || kind === record.kind) ? record : null;
    };
    function choices(kind, query) {
        if (typeof query !== 'string' || query.length > 100) return [];
        const term = fold(query), words = term.split(' ').filter(Boolean);
        // The generated index is pre-sorted. Keep only 25 entries per rank,
        // avoiding a sort and a full array of hits on every keystroke.
        const ranks = [[], [], [], []];
        for (const record of records) {
            if (kind && record.kind !== kind) continue;
            if (words.some(word => !record.search.includes(word))) continue;
            const rank = term === record.id ? 0 : term === record.foldedTitle ? 1 : term && record.foldedTitle.startsWith(term) ? 2 : 3;
            if (ranks[rank].length < MAX_CHOICES) ranks[rank].push({ name: record.choice, value: record.id });
            if (!term && ranks[3].length >= MAX_CHOICES) break;
        }
        return ranks.flat().slice(0, MAX_CHOICES);
    }
    return { exact, choices };
}
