import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { stagingScriptExpectations,verifyStagingScripts } from '../scripts/dev/verify-staging.js';
const root=resolve(import.meta.dirname,'..');
test('staging checksum verification reads only fixed public script URLs and detects older releases',async()=>{
    const expectations=await stagingScriptExpectations();let count=0;
    const fetchImpl=async(url,options)=>{assert.equal(new URL(url).origin,'https://baku-stage.donutcat.org');assert.equal(options.credentials,'omit');assert.equal(options.method,'GET');const row=expectations.find(value=>new URL(url).pathname===`/baku/${value.route}/${value.path}`);assert.ok(row);count++;return new Response(await readFile(join(root,'vendor',row.repo,'public',row.path)));};
    assert.match(await verifyStagingScripts(fetchImpl),/match/);assert.equal(count,3);
    await assert.rejects(verifyStagingScripts(async()=>new Response('older client')),/not the pinned/);
});
