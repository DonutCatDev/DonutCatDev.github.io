import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { sections } from '../site-config.js';

const suite=sections.baku;
const hubPath=`${suite.landingRoute || suite.route}/`;
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const wiki='https://bakugan.wiki/wiki/Bakugan_Wiki:Bakugan_Card_Archive';

export function bakuganNavItems(){
    return [{page:null,path:hubPath,label:'Hub'},...Object.entries(suite.subpages).filter(([,page])=>page.type==='static').map(([key,page])=>({page:key,path:`${suite.route}/${key}/`,label:page.navLabel||page.title}))];
}
export function renderBakuganHeader(currentPage){
    const items=bakuganNavItems();
    if(!items.some(item=>item.page===currentPage))throw new Error('Unknown Bakugan navigation page.');
    const links=items.map(item=>`<a class="bakugan-nav-link" href="${escape(item.path)}"${item.page===currentPage?' aria-current="page"':''}>${escape(item.label)}</a>`).join('\n      ');
    return `<header class="site-header bakugan-header">
    <a class="brand bakugan-brand" href="${hubPath}" aria-label="Bakugan Hub"><span class="brand-mark" aria-hidden="true">B</span><span><span class="eyebrow">donutcat.org presents</span><span class="brand-name">Bakugan Hub</span></span></a>
    <a class="bakugan-main-site" href="/">DonutCat.org <span aria-hidden="true">↗</span></a>
    <nav class="bakugan-navigation" aria-label="Bakugan navigation">
      ${links}
    </nav>
  </header>`;
}

export async function applyBakuganNavigation(output,apps){
    for(const app of apps.filter(app=>app.section==='baku')){
        const path=join(output,app.path,'index.html');let html=await readFile(path,'utf8');
        const headers=html.match(/<header\b[^>]*class=["'][^"']*\bsite-header\b[^"']*["'][^>]*>[\s\S]*?<\/header>/gi);
        if(headers?.length!==1||!/<\/head>/i.test(html))throw new Error(`Missing or ambiguous Bakugan header in ${app.path}`);
        const oldHeader=headers[0];
        html=html.replace(oldHeader,renderBakuganHeader(app.page)).replace(/<\/head>/i,'  <link rel="stylesheet" href="/styles/bakugan-navigation.css">\n</head>');
        if (['bakugan_card_archive', 'bakugan-archive'].includes(app.page)) html=html.replace(/<\/head>/i,'  <link rel="stylesheet" href="/styles/bakugan-record.css">\n</head>');
        if (['shared', 'deckbuilder'].includes(app.page)) html=html.replace(/<\/head>/i,'  <link rel="stylesheet" href="/styles/bakugan-snapshot-share.css">\n</head>');
        // The old archive header had a source-specific link. Keep it visible
        // in its attribution footer rather than cluttering the global nav.
        if(oldHeader.includes(wiki)&&!html.includes(wiki)){
            if(!/<\/footer>/i.test(html))throw new Error('Card Archive source attribution footer missing.');
            html=html.replace(/<\/footer>/i,`  <p><a href="${wiki}" rel="noopener noreferrer">Original wiki archive ↗</a></p>\n</footer>`);
        }
        // Only exact former hub links are rewritten; subpages, snapshots,
        // query-bearing links and account return paths remain unchanged.
        html=html.replace(/href=(["'])\/baku\/?\1/g,`href="${hubPath}"`);
        await writeFile(path,html,'utf8');
    }
}

export async function emitBakuganHubAlias(output){
    if(suite.landingRoute===undefined||suite.landingRoute===suite.route)return;
    const canonical=await readFile(join(output,hubPath,'index.html'),'utf8');
    // GitHub Pages is static. A real document with meta refresh preserves
    // old links, the canonical metadata, and a usable no-refresh fallback.
    const alias=canonical.replace(/<\/head>/i,`  <meta name="robots" content="noindex,follow">\n  <meta http-equiv="refresh" content="0;url=${hubPath}">\n</head>`);
    const oldDirectory=join(output,suite.route);await mkdir(oldDirectory,{recursive:true});
    await writeFile(join(oldDirectory,'index.html'),alias,'utf8');
}
