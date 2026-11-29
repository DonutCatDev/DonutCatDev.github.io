import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cardRecords, toyRecords } from '../../vendor/bakugan_collection/public/scripts/lib/catalog.js';
import { validateInventory, MAX_IMPORT_BYTES } from '../../vendor/bakugan_collection/public/scripts/lib/inventory.js';
import { validateLibrary, emptyCores, MAX_BACKUP_BYTES } from '../../vendor/bakugan_deckbuilder/public/scripts/lib/decks.js';
import { prepareCatalogs } from '../../vendor/bakugan_deckbuilder/public/scripts/lib/catalog.js';

const root=resolve(import.meta.dirname,'..','..');
const readJson=async path=>JSON.parse(await readFile(join(root,path),'utf8'));
const encode=value=>JSON.stringify(value);
const bytes=value=>Buffer.byteLength(encode(value),'utf8');
const note=(tag,index)=>`STAGING ONLY · ${tag} · synthetic item ${index+1}`;

export function makeInventory(cards,toys,count,tag,offset=0){
    const toyCount=Math.floor(count/4),cardCount=count-toyCount;
    const rows=[...cards.slice(offset,offset+cardCount),...toys.slice(offset,offset+toyCount)];
    if(rows.length!==count)throw new Error('Pinned catalog does not contain enough distinct fixtures.');
    const items=rows.map(({key,kind,id,snapshot},index)=>({key,kind,id,snapshot,owned:1+index%4,wanted:index%3,offered:index%2,notes:index%5===0?note(tag,index):''}));
    const binders=[{id:'binder-staging-'+tag,name:'STAGING ONLY · '+tag,entries:items.filter((_,index)=>index%3===0).map(item=>item.key)}];
    const result=validateInventory({schemaVersion:2,revision:0,items,binders});
    if(bytes(result)>MAX_IMPORT_BYTES)throw new Error('Generated inventory exceeds the import limit.');return result;
}

function makeDeckLibrary(catalog,count,tag,offset=0){
    const toys=[...catalog.toys.values()].filter(toy=>toy.generation==='G2'&&!toy.kind&&toy.choices.length===1);
    const cards=[...catalog.cards.values()].filter(card=>card.generation==='G2'&&card.type==='Action');
    if(toys.length<3||cards.length<14)throw new Error('Catalog lacks the required staging deck references.');
    const decks=Array.from({length:count},(_,index)=>{
        const team=Array.from({length:3},(_,i)=>{const toy=toys[(offset+index*3+i)%toys.length],choice=toy.choices[0];return {toyId:toy.id,name:toy.name,profileId:choice.profileId,cardId:choice.cardId};});
        const entries=Array.from({length:14},(_,i)=>{const card=cards[(offset+index*14+i)%cards.length];return {zone:'deck',id:card.id,name:card.name,quantity:i===13?1:3};});
        return {id:`deck-staging-${tag}-${index+1}`,title:`STAGING ONLY · ${tag} draft ${index+1}`,formatId:'g2-all-seasons-support-v1',team,cards:entries,cores:emptyCores()};
    });
    const result=validateLibrary({schemaVersion:1,revision:0,activeId:decks[0].id,decks});
    if(bytes(result)>MAX_BACKUP_BYTES)throw new Error('Generated deck library exceeds the import limit.');return result;
}

export async function createFixtures(){
    const [cardData,toyData]=await Promise.all([readJson('vendor/bakugan_card_archive/public/data/cards.json'),readJson('vendor/bakugan_toy_archive/public/data/toys.json')]);
    const cards=cardRecords(cardData),toys=toyRecords(toyData),catalog=prepareCatalogs(cardData,toyData);
    const files={
        'inventory-a-100.json':makeInventory(cards,toys,100,'a'),
        'inventory-b-100.json':makeInventory(cards,toys,100,'b',100),
        'inventory-1000.json':makeInventory(cards,toys,1000,'medium'),
        'inventory-5000.json':makeInventory(cards,toys,5000,'large'),
        'decks-a-2.json':makeDeckLibrary(catalog,2,'a'),
        'decks-b-2.json':makeDeckLibrary(catalog,2,'b',100),
        'decks-30.json':makeDeckLibrary(catalog,30,'large')
    };
    const manifest=Object.entries(files).map(([file,value])=>{const item=value.items?.find(row=>row.kind==='toy');return {file,bytes:bytes(value),...(item?{entries:value.items.length,checkId:item.id,checkName:item.snapshot.name,checkOwned:item.owned,binder:value.binders[0].name}:{drafts:value.decks.length,firstDeck:value.decks[0].title})};});
    return {files,manifest};
}

async function main(){
    if(process.argv.length!==2)throw new Error('No arguments expected; fixtures are written to test-results/bakugan-acceptance only.');
    const {files,manifest}=await createFixtures(),output=join(root,'test-results','bakugan-acceptance');
    await mkdir(output,{recursive:true});
    for(const [name,value] of Object.entries(files))await writeFile(join(output,name),encode(value),'utf8');
    await writeFile(join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n','utf8');
    console.table(manifest);console.log(`Synthetic staging-only backups written to ${output}. No account or hosted service accessed.`);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
