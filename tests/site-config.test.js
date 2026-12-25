import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { getRouteDetails, sections, SITE_ORIGIN } from '../scripts/site-config.js';

test('every configured route has complete unique metadata', () => {
    const paths = ['/'];
    for (const [sectionKey, section] of Object.entries(sections)) {
        paths.push(section.landingRoute || section.route);
        for (const subpageKey of Object.keys(section.subpages)) {
            paths.push(`/${sectionKey}/${subpageKey}`);
        }
    }

    assert.equal(new Set(paths).size, paths.length);
    paths.forEach((path) => {
        const route = getRouteDetails(path);
        assert.ok(route, `${path} should resolve`);
        assert.ok(route.title, `${path} should have a title`);
        assert.ok(route.description, `${path} should have a description`);
    });
});

test('the sitemap lists each indexable canonical route exactly once', async () => {
    const sitemap = await readFile(new URL('../sitemap.xml', import.meta.url), 'utf8');
    const expected = [SITE_ORIGIN + '/'];
    for (const [sectionKey, section] of Object.entries(sections)) {
        const landing = section.landingRoute || section.route;
        expected.push(SITE_ORIGIN + landing + (section.type === 'static' ? '/' : ''));
        for (const [key, page] of Object.entries(section.subpages)) {
            if (page.indexable === false) continue;
            expected.push(`${SITE_ORIGIN}/${sectionKey}/${key}${page.type === 'static' ? '/' : ''}`);
        }
    }

    const xml = sitemap.replace(/<!--[\s\S]*?-->/g, '');
    const entries = [...xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/g)];
    const locations = entries.map(([, entry], index) => {
        const matches = [...entry.matchAll(/<loc>([^<]*)<\/loc>/g)];
        assert.equal(matches.length, 1, `expected one location in URL ${index + 1}`);
        return matches[0][1].trim();
    });
    assert.deepEqual(locations.sort(), expected.sort());
});

test('Bakugan aliases and non-indexable pages retain their routing policy', () => {
    for (const key of ['bakugan-archive', 'collection', 'shared', 'deckbuilder', 'account-help']) {
        assert.equal(getRouteDetails(`/baku/${key}`).indexable, false, key);
    }
    assert.equal(getRouteDetails('/baku').standalone, true);
    assert.equal(getRouteDetails('/baku').path, '/bakugan');
    assert.equal(getRouteDetails('/bakugan').path, '/bakugan');
});
