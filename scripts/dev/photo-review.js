// Local-only review overlay. Never copy candidate images into a Pages artifact.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPages } from './build-pages.js';
import { createPreviewServer } from './serve.js';

export async function photoReview(catalog, leads, directory) {
    const files = new Map();
    const variants = new Map(catalog.variants.map(variant => [variant.id, variant]));
    const matched = new Set(catalog.fusionProfiles.map(pair => pair.variantId));
    for (const lead of leads) {
        const id = lead.variantId;
        const variant = variants.get(id);
        if (!/^toy-\d+$/.test(id) || !matched.has(id) || !variant ||
            !lead.sha256 || !lead.file.endsWith('.png') || !variant.evidence.locator.split(' / ').includes(lead.file)) continue;
        const bytes = await readFile(join(directory, id + '.png')).catch(error => {
            if (error.code !== 'ENOENT') throw error;
        });
        if (!bytes) continue;
        if (createHash('sha256').update(bytes).digest('hex') !== lead.sha256 ||
            bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) throw new Error('Unexpected photo for ' + id);
        const url = '/local-review/' + id + '.png';
        variant.image = variant.image ? { ...variant.image, url } : {
            url, sourceUrl: lead.referenceUrl, rightsUrl: 'https://bakugan.wiki/wiki/File:' + encodeURIComponent(lead.file.replaceAll(' ', '_')),
            credit: 'Local review only · Bakugan Wiki', rights: 'Reuse unconfirmed · check source',
            view: 'open', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20)
        };
        files.set(url, bytes);
    }
    if (!files.size) throw new Error('No matching Fusion photos in the supplied directory.');
    files.set('/baku/bakugan-archive/data/toys.json', Buffer.from(JSON.stringify(catalog)));
    return files;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    if (!process.argv[2]) throw new Error('Supply the private review directory containing toy-ID.png files.');
    const root = await buildPages();
    const catalog = JSON.parse(await readFile(join(root, 'baku/bakugan-archive/data/toys.json'), 'utf8'));
    const leads = JSON.parse(await readFile(new URL('../../vendor/bakugan_toy_archive/data/photo-leads.json', import.meta.url), 'utf8'));
    const manifest = JSON.parse(await readFile(new URL('../../vendor/bakugan_toy_archive/data/image-manifest.json', import.meta.url), 'utf8'));
    const reviewFiles = await photoReview(catalog, [...leads, ...manifest.images], process.argv[2]);
    const server = createPreviewServer(root, { disableOnlineAccounts: true, reviewFiles });
    server.listen(Number(process.env.PORT || 8002), '127.0.0.1', () => {
        console.log(`Local review only · ${reviewFiles.size - 1} review photos · http://127.0.0.1:${server.address().port}/baku/bakugan_card_archive/?q=wiki-297756&card=wiki-297756`);
    });
}
