import test from 'node:test';
import assert from 'node:assert/strict';
import { bakuganNavItems,renderBakuganHeader } from '../scripts/dev/bakugan-navigation.js';
import { getStaticApps } from '../scripts/dev/static-apps.js';

test('every standalone Bakugan route has the same complete header and one distinct current page',()=>{
    const items=bakuganNavItems(),apps=getStaticApps({}).filter(app=>app.section==='baku');
    assert.deepEqual(items.map(item=>item.path),['/bakugan/','/baku/bakugan_card_archive/','/baku/bakugan-archive/','/baku/collection/','/baku/deckbuilder/','/baku/shared/','/baku/account-help/']);
    assert.deepEqual(items.map(item=>item.path).sort(),apps.map(app=>app.path).sort());
    for(const app of apps){
        const header=renderBakuganHeader(app.page);
        const anchors=[...header.matchAll(/class="bakugan-nav-link" href="([^"]+)"( aria-current="page")?/g)];
        assert.deepEqual(anchors.map(match=>match[1]),items.map(item=>item.path));
        assert.deepEqual(anchors.filter(match=>match[2]).map(match=>match[1]),[app.path]);
        assert.match(header,/class="bakugan-main-site" href="\/"/);
    }
});
