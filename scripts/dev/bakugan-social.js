import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sections,SITE_ORIGIN } from '../site-config.js';

const SECTIONS=sections.baku;
const designs=new Map([
    [null,{image:'hub',title:'DonutCat’s Bakugan Hub',description:'Discover G1 and G2 cards and toys, organize your collection, and build decks — all in one place.'}],
    ['bakugan_card_archive',{image:'cards',title:'Bakugan Card Archive',description:'Search exact card printings by name, set, faction, stats and effects across G1 and G2.'}],
    ['bakugan-archive',{image:'toys',title:'Bakugan Toy Archive',description:'Identify physical Bakugan molds, factions, treatments and documented variants.'}],
    ['collection',{image:'collection',title:'Bakugan Collection Manager',description:'Track cards and toys, Have, Want and Trade quantities, virtual binders and inventory backups.'}],
    ['deckbuilder',{image:'deckbuilder',title:'Bakugan Deckbuilder',description:'Build G1 and G2 teams and decks, check construction and view explicitly shared deck snapshots.'}],
    ['shared',{image:'shared',title:'Shared Bakugan Lists',description:'Open an explicitly published Have, Want or Trade list. Anyone with its unlisted link can view it.'}],
    ['account-help',{image:'help',title:'Bakugan Account Help & Privacy',description:'Account assistance, backups, recovery, sharing, privacy and support for the Bakugan tools.'}]
]);
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const meta=(property,value)=>`<meta property="${property}" content="${escape(value)}">`;
const asset=(origin,image)=>`${origin}/content/bakugan-social/${image}.png`;
const button=(origin,key,label)=>({type:2,style:5,label,url:`${origin}${SECTIONS.route}/${key}/`});
export function hubComponentEmbed(origin=SITE_ORIGIN){
    return {component:{type:17,accent_color:0x70ddff,components:[
        {type:10,content:'# **Bakugan Hub**\nCards, toys, collections and decks across G1 and G2.'},
        {type:12,items:[{media:{url:asset(origin,'hub')},description:'DonutCat Bakugan Hub'}]},
        {type:1,components:[button(origin,'bakugan_card_archive','Card Archive'),button(origin,'bakugan-archive','Toy Archive')]},
        {type:1,components:[button(origin,'collection','Collection'),button(origin,'deckbuilder','Deckbuilder')]}
    ]}};
}
export function socialHead(page,origin=SITE_ORIGIN){
    const design=designs.get(page);if(!design)throw new Error(`Missing Bakugan social design for ${page}`);
    const tags=[meta('og:site_name','DonutCat · Bakugan'),meta('og:title',design.title),meta('og:description',design.description),meta('og:type','website'),
        meta('og:image',asset(origin,design.image)),meta('og:image:width','1200'),meta('og:image:height','630'),meta('og:image:type','image/png'),meta('og:image:alt',`${design.title} – DonutCat Bakugan tools`),'<meta name="twitter:card" content="summary_large_image">'];
    // Query-bearing archive and unlisted share URLs must keep the original
    // clicked URL. Do not make a generic page claim the URL of every snapshot.
    if(page===null){
        tags.push(meta('og:url',`${origin}${SECTIONS.landingRoute || SECTIONS.route}/`));
        const payload=JSON.stringify(hubComponentEmbed(origin)).replaceAll('<','\\u003c');
        if(Buffer.byteLength(payload,'utf8')>3000)throw new Error('Discord hub component embed exceeds 3,000 bytes.');
        tags.push(`<script id="discord:component-embed" type="application/json">${payload}</script>`);
    }
    return tags.join('\n  ');
}
export async function applyBakuganSocialMetadata(output,apps,target){
    const origin=target==='staging'?'https://baku-stage.donutcat.org':SITE_ORIGIN;
    for(const app of apps.filter(app=>app.section==='baku')){
        const path=join(output,app.path,'index.html'),html=await readFile(path,'utf8');
        if(!/<\/head>/i.test(html)||/property=["']og:title["']/i.test(html))throw new Error(`Unexpected social metadata source in ${app.path}`);
        await writeFile(path,html.replace(/<\/head>/i,`  ${socialHead(app.page,origin)}\n</head>`),'utf8');
    }
}
