import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve,join } from 'node:path';

const root=resolve(import.meta.dirname,'..','..'),origin='https://baku-stage.donutcat.org';
const apps=[['bakugan_collection','collection',['scripts/lib/service-api.js','scripts/account-shell.js']],['bakugan_deckbuilder','deckbuilder',['scripts/account-shell.js']]];
export async function stagingScriptExpectations(){
    const results=[];
    for(const [repo,route,paths] of apps){const manifest=JSON.parse(await readFile(join(root,'vendor',repo,'release.json'),'utf8'));for(const path of paths)results.push({repo,path,route,release:manifest.appRelease,digest:manifest.files[path]});}
    return results;
}
export async function verifyStagingScripts(fetchImpl=fetch){
    const expected=await stagingScriptExpectations();
    for(const {route,path,digest,release} of expected){
        const response=await fetchImpl(`${origin}/baku/${route}/${path}`,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
        assert.equal(response.status,200,`${route}/${path}`);
        const actual=createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
        assert.equal(actual,digest,`${route}/${path} is not the pinned ${release}; redeploy the latest staging frontend.`);
    }
    return `Staging account client checksums match ${[...new Set(expected.map(row=>row.release))].join(', ')}.`;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)console.log(await verifyStagingScripts());
