import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { photoReview } from '../scripts/dev/photo-review.js';

test('private preview only serves matched source files with the expected digest', async t => {
    const folder = await mkdtemp(join(tmpdir(), 'photo-review-'));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const variantId = 'toy-1234';
    const lead = { variantId, file: 'Specimen.png', sha256: createHash('sha256').update(bytes).digest('hex') };
    const catalog = { variants: [{ id: variantId, evidence: { locator: 'Core / Specimen.png' } }], fusionProfiles: [{ variantId }] };
    await writeFile(join(folder, variantId + '.png'), bytes);
    await assert.rejects(photoReview(catalog, [{ ...lead, sha256: 'wrong' }], folder), /Unexpected photo/);
    await assert.rejects(photoReview({ ...catalog, fusionProfiles: [] }, [lead], folder), /No matching/);
    const files = await photoReview(catalog, [lead], folder);
    assert.deepEqual(files.get('/local-review/toy-1234.png'), bytes);
    assert.equal(JSON.parse(files.get('/baku/bakugan-archive/data/toys.json')).variants[0].image.width, 1);
});
