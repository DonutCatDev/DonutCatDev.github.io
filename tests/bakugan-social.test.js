import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hubComponentEmbed,socialHead } from '../scripts/dev/bakugan-social.js';
import { getStaticApps } from '../scripts/dev/static-apps.js';

test('all suite routes have static Discord/Open Graph metadata and committed raster artwork',async()=>{
    const apps=getStaticApps({});
    for(const app of apps.filter(value=>value.section==='baku')){
        const markup=socialHead(app.page),image=/property="og:image" content="https:\/\/donutcat\.org(\/content\/bakugan-social\/[^"\s]+)"/.exec(markup)?.[1];
        assert.ok(image);assert.match(markup,/property="og:title"/);assert.match(markup,/summary_large_image/);
        const bytes=await readFile(new URL('..'+image,import.meta.url));
        assert.equal(bytes.subarray(1,4).toString('ascii'),'PNG');assert.equal(bytes.readUInt32BE(16),1200);assert.equal(bytes.readUInt32BE(20),630);
        if(app.page!==null)assert.doesNotMatch(markup,/property="og:url"|discord:component-embed/);
    }
});
test('hub component payload uses link-only navigation within the chosen environment',()=>{
    for(const origin of ['https://donutcat.org','https://baku-stage.donutcat.org']){
        const value=hubComponentEmbed(origin),payload=JSON.stringify(value);assert.ok(Buffer.byteLength(payload)<=3000);assert.equal(value.component.type,17);
        const buttons=value.component.components.filter(row=>row.type===1).flatMap(row=>row.components);
        assert.equal(buttons.length,4);assert.ok(buttons.every(button=>button.type===2&&button.style===5&&new URL(button.url).origin===origin));
        assert.deepEqual(buttons.map(button=>new URL(button.url).pathname),['/baku/bakugan_card_archive/','/baku/bakugan-archive/','/baku/collection/','/baku/deckbuilder/']);
        assert.deepEqual(JSON.parse(/<script id="discord:component-embed" type="application\/json">(.+)<\/script>/.exec(socialHead(null,origin))[1]),value);
        assert.ok(socialHead(null,origin).includes(`property="og:url" content="${origin}/bakugan/"`));
    }
});
