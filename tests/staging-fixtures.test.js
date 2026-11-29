import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixtures } from '../scripts/dev/staging-fixtures.js';
import { validateInventory, MAX_IMPORT_BYTES } from '../vendor/bakugan_collection/public/scripts/lib/inventory.js';
import { parseImport, MAX_BACKUP_BYTES } from '../vendor/bakugan_deckbuilder/public/scripts/lib/decks.js';

test('synthetic acceptance fixtures are valid, disjoint between accounts, and bounded for normal imports',async()=>{
    const {files,manifest}=await createFixtures();assert.equal(manifest.length,7);
    const a=files['inventory-a-100.json'],b=files['inventory-b-100.json'];assert.equal(a.items.length,100);assert.equal(b.items.length,100);
    assert.equal(new Set([...a.items,...b.items].map(item=>item.key)).size,200);
    for(const [name,doc] of Object.entries(files)){
        const encoded=JSON.stringify(doc);if(name.startsWith('inventory')){assert.deepEqual(validateInventory(doc),doc);assert.ok(Buffer.byteLength(encoded)<=MAX_IMPORT_BYTES);assert.ok(doc.binders[0].name.startsWith('STAGING ONLY'));}
        else{assert.deepEqual(parseImport(encoded),doc.decks);assert.ok(Buffer.byteLength(encoded)<=MAX_BACKUP_BYTES);assert.ok(doc.decks.every(deck=>deck.title.startsWith('STAGING ONLY')));}
    }
    assert.equal(files['inventory-1000.json'].items.length,1000);assert.equal(files['inventory-5000.json'].items.length,5000);assert.equal(files['decks-30.json'].decks.length,30);
});
