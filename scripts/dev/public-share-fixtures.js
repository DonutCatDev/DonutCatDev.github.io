// Synthetic local-only public snapshots. Never read account storage or a
// hosted service here; the fixture HTTP handler serves only fixed GETs.
export const LIST_FIXTURE_ID = '11111111-1111-4111-8111-111111111111';
export const DECK_FIXTURE_ID = '22222222-2222-4222-8222-222222222222';
export const LIST_FIXTURE = Object.freeze({
    id: LIST_FIXTURE_ID, title: 'Demo trade list (synthetic)', quantityField: 'offered', createdAt: '2026-11-29T00:00:00Z',
    entries: [{ kind: 'card', id: 'wiki-279824', name: 'Dragonoid', set: 'Battle Brawlers', serial: '343_CC_BB', quantity: 3 }, { kind: 'toy', id: 'toy-0001', name: 'Pyrus Delta Dragonoid', quantity: 2 }]
});
export const DECK_FIXTURE = Object.freeze({
    id: DECK_FIXTURE_ID, createdAt: '2026-11-29T00:00:00Z',
    deck: { title: 'Demo Battle Planet deck (synthetic, partial)', formatId: 'g2-bp-tcg-v1', team: [{ toyId: 'toy-0019', name: 'Pyrus Dragonoid', profileId: 'profile-0019', cardId: 'wiki-279824' }], cards: [{ id: 'wiki-279263', name: 'Absorb', zone: 'deck', quantity: 2 }], cores: { Fist: 1, 'Flaming Fist': 1, Shield: 0, 'Magic Shield': 0, Helix: 0 } }
});

export function publicShareFixtureResponse(path, method, origin) {
    if (path === '/baku/collection/data/service-config.json' && method === 'GET') return { status: 200, body: { schemaVersion: 1, apiOrigin: origin, accessMode: 'pilot' } };
    if (!path.startsWith('/v1/')) return null;
    if (method !== 'GET') return { status: 405, body: { error: 'METHOD_NOT_ALLOWED' } };
    if (path === '/v1/session') return { status: 200, body: { signedIn: false } };
    if (path === `/v1/shared/${LIST_FIXTURE_ID}`) return { status: 200, body: LIST_FIXTURE };
    if (path === `/v1/shared-decks/${DECK_FIXTURE_ID}`) return { status: 200, body: DECK_FIXTURE };
    if (path.startsWith('/v1/shared/') || path.startsWith('/v1/shared-decks/')) return { status: 200, body: null };
    return { status: 404, body: { error: 'NOT_FOUND' } };
}
