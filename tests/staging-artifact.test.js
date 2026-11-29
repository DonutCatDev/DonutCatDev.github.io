import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildPages } from '../scripts/dev/build-pages.js';
import { createPreviewServer } from '../scripts/dev/serve.js';
import { bakuganNavItems } from '../scripts/dev/bakugan-navigation.js';
import { checkProductionConfig, STAGING_API, PRODUCTION_API } from '../scripts/dev/staging-artifact.js';

test('production assembly rejects a staging or unexpected API origin', () => {
    checkProductionConfig({schemaVersion:1,apiOrigin:null});
    checkProductionConfig({schemaVersion:1,apiOrigin:PRODUCTION_API,accessMode:'pilot'});
    checkProductionConfig({schemaVersion:1,apiOrigin:PRODUCTION_API,accessMode:'public'});
    assert.throws(()=>checkProductionConfig({schemaVersion:1,apiOrigin:PRODUCTION_API}),/Production configuration/);
    assert.throws(()=>checkProductionConfig({schemaVersion:1,apiOrigin:null,accessMode:'pilot'}),/Production configuration/);
    for (const apiOrigin of [STAGING_API,'https://example.com',undefined]) assert.throws(()=>checkProductionConfig({schemaVersion:1,apiOrigin}),/Production configuration/);
});

test('staging build isolates config, adds noindex headers and banner, and leaves the pinned public data alone', async () => {
    const source = new URL('../vendor/bakugan_collection/public/data/service-config.json',import.meta.url);
    const before = await readFile(source,'utf8');
    const output = await buildPages({target:'staging'});
    assert.ok(output.endsWith('_site-staging'));
    assert.deepEqual(JSON.parse(await readFile(join(output,'baku/collection/data/service-config.json'),'utf8')),{schemaVersion:1,apiOrigin:STAGING_API});
    assert.match(await readFile(join(output,'_headers'),'utf8'),/X-Robots-Tag: noindex, nofollow/);
    assert.match(await readFile(join(output,'robots.txt'),'utf8'),/Disallow: \//);
    for (const path of ['index.html','bakugan/index.html','baku/index.html','baku/bakugan_card_archive/index.html','baku/bakugan-archive/index.html','baku/collection/index.html','baku/deckbuilder/index.html','baku/shared/index.html']) {
        assert.match(await readFile(join(output,path),'utf8'),/Bakugan staging/);
    }
    const hub=await readFile(join(output,'bakugan/index.html'),'utf8');
    assert.match(hub,/https:\/\/baku-stage\.donutcat\.org\/content\/bakugan-social\/hub\.png/);
    assert.match(hub,/discord:component-embed/);
    assert.match(hub,/property="og:url" content="https:\/\/baku-stage\.donutcat\.org\/bakugan\/"/);
    const alias=await readFile(join(output,'baku/index.html'),'utf8');assert.match(alias,/http-equiv="refresh" content="0;url=\/bakugan\/"/);assert.match(alias,/rel="canonical" href="https:\/\/donutcat\.org\/bakugan\/"/);
    const routes=bakuganNavItems().map(item=>item.path);
    for(const path of routes){const html=await readFile(join(output,path,'index.html'),'utf8'),links=[...html.matchAll(/class="bakugan-nav-link" href="([^"]+)"( aria-current="page")?/g)];assert.deepEqual(links.map(row=>row[1]),routes);assert.deepEqual(links.filter(row=>row[2]).map(row=>row[1]),[path]);assert.match(html,/href="\/styles\/bakugan-navigation\.css"/);}
    const cards=await readFile(join(output,'baku/bakugan_card_archive/index.html'),'utf8');assert.match(cards,/<footer>[\s\S]*?Bakugan_Wiki:Bakugan_Card_Archive[\s\S]*?<\/footer>/);
    for (const path of ['baku/card/wiki-279824/', 'baku/toy/toy-0001/']) {
        const record=await readFile(join(output,path,'index.html'),'utf8');
        assert.ok(record.includes(`property="og:url" content="https://baku-stage.donutcat.org/${path}"`));
        assert.match(record,/discord:component-embed/);
        assert.match(record,/Bakugan staging/);
    }
    assert.match(cards,/\/styles\/bakugan-record\.css/);
    assert.match(await readFile(join(output,'baku/bakugan-archive/index.html'),'utf8'),/\/styles\/bakugan-record\.css/);
    await access(join(output,'scripts/lib/bakugan-record-share.js'));
    for (const path of ['baku/shared/index.html','baku/deckbuilder/index.html']) {
        const html=await readFile(join(output,path),'utf8');
        assert.match(html,/\/styles\/bakugan-snapshot-share\.css/);
        assert.doesNotMatch(html,/property="og:url"|discord:component-embed/);
    }
    await access(join(output,'scripts/lib/bakugan-snapshot-share.js'));
    assert.match(await readFile(join(output,'baku/collection/scripts/shared.js'),'utf8'),/mountSnapshotShare\(shareSlot, 'list', value\)/);
    assert.match(await readFile(join(output,'baku/deckbuilder/scripts/shared-deck.js'),'utf8'),/mountSnapshotShare\(shareSlot,'deck',shown/);
    await assert.rejects(access(join(output,'CNAME')));
    await assert.rejects(access(join(output,'sitemap.xml')));
    assert.equal(await readFile(source,'utf8'),before);
});

test('local browser preview disables live account access without changing the built pilot configuration',async()=>{
    const root=await mkdtemp(join(tmpdir(),'donutcat-preview-'));
    const dir=join(root,'baku','collection','data'),path=join(dir,'service-config.json');
    const raw=JSON.stringify({schemaVersion:1,apiOrigin:PRODUCTION_API,accessMode:'pilot'});
    await mkdir(dir,{recursive:true});await writeFile(path,raw);
    const server=createPreviewServer(root,{disableOnlineAccounts:true});
    try{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const response=await fetch(`http://127.0.0.1:${server.address().port}/baku/collection/data/service-config.json`);assert.deepEqual(await response.json(),{schemaVersion:1,apiOrigin:null});assert.equal(await readFile(path,'utf8'),raw);}
    finally{await new Promise(resolve=>server.close(resolve));assert.ok(root.startsWith(join(tmpdir(),'donutcat-preview-')));await rm(root,{recursive:true,force:true});}
});
