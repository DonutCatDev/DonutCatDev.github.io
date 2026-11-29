// Optional maintainer artwork generator. Build/deploy uses the committed PNGs;
// ImageMagick is not a runtime or CI dependency.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root=resolve(import.meta.dirname,'..','..');
const output=join(root,'content','bakugan-social'),temp=join(root,'test-results','bakugan-social');
const designs=[
  ['hub','Bakugan','Hub','Cards · Toys · Collections · Decks','#70ddff'],
  ['cards','Card','Archive','Explore exact Bakugan card printings','#70ddff'],
  ['toys','Toy','Archive','Identify molds, factions and variants','#ff5e61'],
  ['collection','Collection','Manager','Have · Want · Trade · Binders','#ffca55'],
  ['deckbuilder','Deck','Builder','Build and check G1 and G2 decks','#338cff'],
  ['shared','Shared','Lists','Read an explicitly published snapshot','#70ddff'],
  ['help','Account','Help','Privacy · Backups · Support','#ffca55']
];
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
mkdirSync(output,{recursive:true});mkdirSync(temp,{recursive:true});
for(const [id,line1,line2,subtitle,accent] of designs){
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#07162f"/><stop offset="1" stop-color="#040b1b"/></linearGradient><radialGradient id="glow"><stop stop-color="${accent}" stop-opacity=".23"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient><linearGradient id="card" x2="1" y2="1"><stop stop-color="#0b2346"/><stop offset="1" stop-color="${accent}"/></linearGradient><linearGradient id="core" x2="1" y2="1"><stop stop-color="#ffca55"/><stop offset=".5" stop-color="#ff5e61"/><stop offset="1" stop-color="#338cff"/></linearGradient><pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse"><path d="M42 0H0V42" stroke="#bac4d7" stroke-opacity=".075" fill="none"/></pattern></defs><rect width="1200" height="630" fill="url(#bg)"/><rect width="1200" height="630" fill="url(#grid)"/><ellipse cx="963" cy="320" rx="420" ry="370" fill="url(#glow)"/><rect x="32" y="32" width="1136" height="566" rx="25" fill="none" stroke="#bac4d7" stroke-opacity=".26" stroke-width="2"/><g fill="none" stroke="#bac4d7" stroke-opacity=".28" stroke-width="2"><circle cx="930" cy="324" r="215"/><circle cx="930" cy="324" r="160" stroke-dasharray="8 8"/><circle cx="930" cy="324" r="98"/></g><rect x="805" y="162" width="112" height="160" rx="13" fill="url(#card)" stroke="${accent}" stroke-width="3" transform="rotate(-18 861 242)"/><rect x="972" y="324" width="112" height="160" rx="13" fill="url(#card)" stroke="${accent}" stroke-width="3" transform="rotate(19 1028 404)"/><circle cx="930" cy="324" r="75" fill="url(#core)" stroke="#f7f3e8" stroke-opacity=".4" stroke-width="5"/><text x="930" y="348" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="72" fill="#f7f3e8">B</text><circle cx="930" cy="109" r="7" fill="${accent}"/><circle cx="930" cy="539" r="7" fill="#ffca55"/><g font-family="Arial, sans-serif"><text x="90" y="118" fill="${accent}" font-size="25" font-weight="bold" letter-spacing="3">DONUTCAT.ORG  /  BAKUGAN</text><text x="85" y="270" font-size="86" font-weight="bold" fill="#f7f3e8">${escape(line1)}</text><text x="85" y="365" font-size="86" font-weight="bold" fill="${accent}">${escape(line2)}</text><text x="90" y="445" fill="#bac4d7" font-size="28">${escape(subtitle)}</text><rect x="90" y="498" width="140" height="45" rx="22" fill="#0b2346" stroke="${accent}"/><text x="160" y="529" text-anchor="middle" font-size="20" font-weight="bold" fill="#f7f3e8">G1 + G2</text></g></svg>`;
 const source=join(temp,id+'.svg');writeFileSync(source,svg,'utf8');execFileSync('magick',['-background','none',source,'-strip','-define','png:color-type=2',join(output,id+'.png')],{stdio:'inherit'});
}
console.log(`Generated ${designs.length} branded social preview images.`);
