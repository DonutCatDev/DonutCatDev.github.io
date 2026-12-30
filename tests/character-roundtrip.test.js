import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { buildCharacterLinks } from '../vendor/bakugan_card_archive/public/scripts/lib/character-links.js';
import { characterImages } from '../vendor/bakugan_toy_archive/public/scripts/lib/character-preview.js';

const catalog = async path => JSON.parse(await readFile(new URL('../vendor/' + path, import.meta.url)));
test('every reviewed toy printing links back to the same physical variants and resolves its scan', async () => {
    const cards = await catalog('bakugan_card_archive/public/data/cards.json');
    const toys = await catalog('bakugan_toy_archive/public/data/toys.json');
    const { toysByCard, opposite } = buildCharacterLinks(toys, cards.cards);
    const imageFor = characterImages(cards);
    const profiles = new Map(toys.profiles.map(profile => [profile.id, profile]));
    const expected = [];
    for (const toy of toys.variants) {
        for (const id of toy.profileIds) {
            for (const card of profiles.get(id).cardPrintingIds) expected.push([card, toy.id]);
        }
    }
    for (const { front, back, variantId } of toys.fusionProfiles) {
        assert.equal(opposite.get(front.id)?.id, back.id);
        assert.equal(opposite.get(back.id)?.id, front.id);
        expected.push([front.id, variantId], [back.id, variantId]);
        assert.ok(imageFor(front) && imageFor(back));
    }
    for (const card of toys.cardPrintings) assert.ok(imageFor(card), card.id);
    const actual = [...toysByCard].flatMap(([card, variants]) => variants.map(variant => [card, variant.id]));
    assert.deepEqual(actual.sort(), expected.sort());
    assert.deepEqual(toysByCard.get('wiki-299479').map(toy => toy.id), ['toy-1138']);
});
