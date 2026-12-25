import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getStaticApps, validateStaticApp } from '../scripts/dev/static-apps.js';
import { sections } from '../scripts/site-config.js';
import { prepareCatalog } from '../vendor/bakugan_toy_archive/public/scripts/lib/catalog.js';
import { createPreviewServer } from '../scripts/dev/serve.js';
import { prepareCatalogs } from '../vendor/bakugan_deckbuilder/public/scripts/lib/catalog.js';
import { createDeck, addToy, setCardQuantity, setTeamChoice, setSupportToy, validateDeck } from '../vendor/bakugan_deckbuilder/public/scripts/lib/decks.js';
import { requiredCores, validateConstruction, ownershipRequirements } from '../vendor/bakugan_deckbuilder/public/scripts/lib/validate.js';
import { toyRecords } from '../vendor/bakugan_collection/public/scripts/lib/catalog.js';

test('each standalone route has exactly one artifact contract', () => {
    const apps = getStaticApps({});
    const paths = Object.values(sections).flatMap((section) => [...(section.type === 'static' ? [`${section.landingRoute || section.route}/`] : []), ...Object.entries(section.subpages)
        .filter(([, page]) => page.type === 'static').map(([key]) => `${section.route}/${key}/`)]);
    assert.deepEqual(apps.map((app) => app.path).sort(), paths.sort());
    assert.equal(new Set(apps.map((app) => app.path)).size, apps.length);
});

test('the pinned toy archive matches its release and catalog contract', async () => {
    const app = getStaticApps({}).find((entry) => entry.page === 'bakugan-archive');
    await validateStaticApp(app);
    const data = JSON.parse(await readFile(join(app.source, 'data/toys.json'), 'utf8'));
    assert.equal(prepareCatalog(data).length, 1853);
    assert.equal(data.coverage.complete, false);
    const wheel = toyRecords(data).find(row => row.id === 'toy-1622');
    assert.equal(wheel.key, 'toy:toy-1622');
    assert.match(wheel.snapshot.name, /G-Power wheel: 550 \/ 680 \/ unknown G/);
    assert.equal(wheel.href, '/baku/bakugan-archive/?item=toy-1622');
    const clear = toyRecords(data).find(row => row.id === 'toy-1626');
    assert.equal(clear.key, 'toy:toy-1626');
    assert.equal(clear.snapshot.faction, '');
    assert.match(clear.snapshot.name, /Attribute unknown.*Siege.*550 G/);
    const serpenoid = toyRecords(data).find(row=>row.id==='toy-1634');
    assert.equal(serpenoid.key,'toy:toy-1634');
    assert.match(serpenoid.snapshot.name,/Serpenoid.*310 G.*Early Japanese version/);
    assert.equal(serpenoid.href,'/baku/bakugan-archive/?item=toy-1634');
    const paired=toyRecords(data).find(row=>row.id==='toy-1699');
    assert.equal(paired.key,'toy:toy-1699');assert.match(paired.snapshot.name,/Preyas II.*460 \/ 360 G/);
    const limulus=data.variants.find(v=>v.id==='toy-1656');assert.deepEqual(limulus.releaseIds,['release-0748']);
    const sega=data.releases.find(r=>r.id==='release-0758');assert.deepEqual(sega.members.map(m=>m.variantId),['toy-0445','toy-0780','toy-1635']);
    assert.equal(sega.packageEvidence.sourceRevision,868694);
    assert.deepEqual(data.releases.find(r=>r.id==='release-0351').packageEvidence.memberIds,['toy-0576']);
});

test('the collection manager has a pinned public release and canonical route', async () => {
    const app = getStaticApps({}).find(entry => entry.page === 'collection');
    assert.equal(app.path, '/baku/collection/');
    await validateStaticApp(app);
    const source = await readFile(join(app.source, 'scripts/lib/inventory.js'), 'utf8');
    assert.match(source, /bakugan-suite\.inventory\.v2/);
    const shared = getStaticApps({}).find(entry => entry.page === 'shared');
    assert.equal(shared.path, '/baku/shared/');
    assert.equal(shared.source, join(app.source, 'shared'));
    assert.ok(app.separateDirectories.includes('shared'));
    await validateStaticApp(shared);
    const config = JSON.parse(await readFile(join(app.source, 'data/service-config.json'), 'utf8'));
    assert.equal(config.schemaVersion, 1);
});

test('the deckbuilder release resolves real pinned fixtures for all seven G1 and G2 formats',async()=>{
    const apps=getStaticApps({}),app=apps.find(entry=>entry.page==='deckbuilder');assert.equal(app.path,'/baku/deckbuilder/');await validateStaticApp(app);
    const cards=JSON.parse(await readFile(join(apps.find(entry=>entry.page==='bakugan_card_archive').source,'data/cards.json'),'utf8'));
    const toys=JSON.parse(await readFile(join(apps.find(entry=>entry.page==='bakugan-archive').source,'data/toys.json'),'utf8'));
    const catalog=prepareCatalogs(cards,toys);assert.ok(catalog.cards.size>=5516);assert.equal(catalog.toys.size,1853);
    assert.deepEqual(catalog.toys.get('toy-0043').choices[0].cores,['Shield','Shield']);
    let g1=createDeck('deck-fixture-g1','g1-nv-basic-v1');for(const id of ['toy-0001','toy-0002','toy-0001'])g1=addToy(g1,catalog.toys.get(id));
    for(const id of ['wiki-901','wiki-854','wiki-7905'])g1=setCardQuantity(g1,'gate',catalog.cards.get(id),1);for(const id of ['wiki-866','wiki-293938','wiki-307937'])g1=setCardQuantity(g1,'ability',catalog.cards.get(id),1);
    assert.equal(validateConstruction(g1,catalog).state,'checks-passed');
    const clear = catalog.toys.get('toy-1626');
    assert.equal(clear.faction,'');assert.match(clear.name,/Attribute unknown.*Siege/);
    const incompleteAttribute=addToy(validateDeck({...g1,team:g1.team.slice(0,2)}),clear);
    assert.equal(validateConstruction(incompleteAttribute,catalog).state,'unverified');
    const paired=catalog.toys.get('toy-1699');assert.equal(paired.gPower,null);assert.match(paired.name,/460 \/ 360 G/);
    const twoSided=addToy(validateDeck({...g1,team:g1.team.slice(0,2)}),paired);
    assert.equal(validateConstruction(twoSided,catalog).state,'unverified');
    assert.ok(validateConstruction(twoSided,catalog).issues.some(issue=>issue.id==='team.g1-physical'&&issue.severity==='unknown'));
    assert.ok(validateConstruction(incompleteAttribute,catalog).issues.some(issue=>issue.id==='team.g1-physical'&&issue.severity==='unknown'));
    let g2=createDeck('deck-fixture-g2','g2-bp-tcg-v1');for(const id of ['toy-0019','toy-0020','toy-0043'])g2=addToy(g2,catalog.toys.get(id));
    const ids=['wiki-282358','wiki-282359','wiki-282397','wiki-279662','wiki-279663','wiki-282360','wiki-279622','wiki-279623','wiki-279624','wiki-279625','wiki-279626','wiki-282361','wiki-279366','wiki-282398'];for(const [index,id] of ids.entries())g2=setCardQuantity(g2,'deck',catalog.cards.get(id),index===13?1:3);
    g2=validateDeck({...g2,cores:requiredCores(g2,catalog).cores});assert.deepEqual(g2.cores,{Fist:2,'Flaming Fist':1,Shield:3,'Magic Shield':0,Helix:0});
    assert.equal(validateConstruction(g2,catalog).state,'checks-passed');
    let big=validateDeck({...g1,formatId:'g1-nv-big-game-v1'});
    for(const id of ['toy-0002','toy-0001','toy-0002'])big=addToy(big,catalog.toys.get(id));
    for(const id of ['wiki-916','wiki-1614','wiki-8055'])big=setCardQuantity(big,'gate',catalog.cards.get(id),1);
    for(const id of ['wiki-844','wiki-889','wiki-860'])big=setCardQuantity(big,'ability',catalog.cards.get(id),1);
    assert.equal(validateConstruction(big,catalog).state,'checks-passed');
    assert.ok(validateConstruction(setCardQuantity(big,'gate',catalog.cards.get('wiki-901'),2),catalog).issues.some(issue=>issue.id==='big-game.copies'&&issue.severity==='error'));
    assert.equal([...catalog.toys.values()].filter(toy=>toy.series==='Armored Alliance'&&!toy.kind&&toy.choices.length).length,136);
    let aa=validateDeck({...g2,formatId:'g2-bp-aa-tcg-v1',team:g2.team.slice(1)});aa=addToy(aa,catalog.toys.get('toy-0057'));
    aa=setCardQuantity(aa,'deck',catalog.cards.get(ids.at(-1)),0);aa=setCardQuantity(aa,'deck',catalog.cards.get('wiki-291286'),1);
    aa=validateDeck({...aa,cores:requiredCores(aa,catalog).cores});assert.deepEqual(aa.cores,{Fist:3,'Flaming Fist':0,Shield:3,'Magic Shield':0,Helix:0});
    assert.equal(validateConstruction(aa,catalog).state,'checks-passed');
    assert.equal(validateConstruction({...aa,formatId:'g2-bp-tcg-v1'},catalog).state,'incomplete');
    assert.equal([...catalog.toys.values()].filter(toy=>!toy.kind&&toy.choices.length).length,633);
    assert.deepEqual(catalog.toys.get('toy-1059').choices.map(choice=>choice.cardId),['wiki-298101']);
    assert.deepEqual(catalog.toys.get('toy-1235').choices.map(choice=>choice.cardId),['wiki-304586']);
    assert.deepEqual(catalog.toys.get('toy-1096').choices.map(choice=>choice.cardId),['wiki-300520','wiki-302480']);
    let later=validateDeck({...g2,formatId:'g2-all-seasons-single-faction-v1',team:[]});
    for(const id of ['toy-1099','toy-1101','toy-1109'])later=addToy(later,catalog.toys.get(id));
    later=validateDeck({...later,cores:requiredCores(later,catalog).cores});assert.deepEqual(later.cores,{Fist:2,'Flaming Fist':1,Shield:2,'Magic Shield':1,Helix:0});
    assert.equal(validateConstruction(later,catalog).state,'checks-passed');assert.equal(validateConstruction({...later,formatId:'g2-bp-aa-tcg-v1'},catalog).state,'incomplete');
    let legends=validateDeck({...later,team:[]});for(const id of ['toy-1216','toy-1246','toy-1101'])legends=addToy(legends,catalog.toys.get(id));
    legends=validateDeck({...legends,cores:requiredCores(legends,catalog).cores});assert.deepEqual(legends.cores,{Fist:0,'Flaming Fist':3,Shield:0,'Magic Shield':1,Helix:2});assert.equal(validateConstruction(legends,catalog).state,'checks-passed');
    const fusion=catalog.toys.get('toy-1300');assert.deepEqual(fusion.factions,['Pyrus','Darkus']);assert.equal(fusion.kind,'Fusion');assert.equal(fusion.choices.length,1);assert.equal(fusion.choices[0].cardId,'wiki-293557');assert.equal(fusion.choices[0].backCardId,'wiki-293556');
    assert.ok(validateConstruction(addToy(legends,fusion),catalog).issues.some(issue=>issue.id==='team.kind'&&issue.severity==='error'));
    const collected=toyRecords(toys).find(row=>row.id==='toy-1300');assert.equal(collected.snapshot.faction,'Pyrus / Darkus');assert.match(collected.snapshot.name,/Fusion/);
    for(const [id,kind] of [['toy-1441','Baku-Gear'],['toy-1483','Geogan'],['toy-1524','Nanogan']]){const piece=catalog.toys.get(id);assert.equal(piece.kind,kind);assert.deepEqual(piece.choices,[]);assert.ok(validateConstruction(addToy(legends,piece),catalog).issues.some(i=>i.id==='team.kind'));}
    assert.equal(toyRecords(toys).find(row=>row.id==='toy-1441').snapshot.faction,'Pyrus / Aurelus');
    assert.equal(catalog.toys.get('toy-1620').choices[0].cardId,'wiki-298461');
    assert.equal(catalog.toys.get('toy-0441').choices[0].cardId,catalog.toys.get('toy-0410').choices[0].cardId);
    assert.equal(toys.releases.find(r=>r.id==='release-0746').packageEvidence.memberIds.length,7);
    assert.equal([...catalog.toys.values()].filter(toy=>toy.kind==='Fusion'&&toy.choices.length).length,54);
    assert.equal(catalog.toys.get('toy-1306').faction,'Aquos');assert.equal(catalog.toys.get('toy-1306').choices[0].faction,'Ventus');
    assert.deepEqual(catalog.toys.get('toy-1338').choices[0].fused.factions,['Darkus']);assert.deepEqual(catalog.toys.get('toy-1328').choices,[]);
    let f=validateDeck({...g2,formatId:'g2-all-seasons-fusion-v1',team:[]});for(const id of ['toy-1300','toy-0020','toy-0043'])f=addToy(f,catalog.toys.get(id));f=validateDeck({...f,cores:requiredCores(f,catalog).cores});
    assert.equal(validateConstruction(f,catalog).state,'checks-passed');
    const dualCard=catalog.cards.get('wiki-303615');f=setCardQuantity(setCardQuantity(f,'deck',catalog.cards.get(ids.at(-1)),0),'deck',dualCard,1);
    assert.ok(validateConstruction(f,catalog).issues.some(i=>i.id==='card.faction'&&i.severity==='error'&&i.entries.includes(dualCard.id)));
    f=addToy(validateDeck({...f,team:f.team.slice(0,2)}),catalog.toys.get('toy-0023'));f=validateDeck({...f,cores:requiredCores(f,catalog).cores});
    assert.equal(validateConstruction(f,catalog).state,'checks-passed');
    let noFusion=addToy(validateDeck({...f,team:f.team.slice(1)}),catalog.toys.get('toy-0019'));noFusion=validateDeck({...noFusion,cores:requiredCores(noFusion,catalog).cores});
    assert.ok(validateConstruction(noFusion,catalog).issues.some(i=>i.id==='synergy.fusion-team'&&i.severity==='warning'));
    assert.equal(validateConstruction(noFusion,catalog).state,'checks-passed');
    const unlinked=[...catalog.toys.values()].filter(toy=>toy.generation==='G2'&&!toy.kind&&!toy.choices.length);
    assert.equal(unlinked.length,150);assert.equal(unlinked.filter(toy=>toy.manualChoices.length).length,146);
    const diamond=catalog.toys.get('toy-0049');assert.deepEqual(diamond.manualChoices.map(choice=>choice.cardId),['wiki-279824']);
    // Regression: the three reported Diamond treatments use their ordinary
    // Character rather than the included Diamond Evo; the series metadata is fixed.
    const whale=catalog.toys.get('toy-1206');
    assert.deepEqual(whale.manualChoices.map(choice=>choice.cardId),['wiki-301882']);
    assert.deepEqual(whale.manualChoices[0].cores,['Flaming Fist','Shield']);
    assert.equal(whale.manualChoices[0].bPower,1000);assert.equal(whale.manualChoices[0].damage,1);
    assert.equal(catalog.cards.get('wiki-301882').series,'Evolutions');assert.equal(catalog.cards.get('wiki-302730').type,'Evo');
    assert.deepEqual(catalog.toys.get('toy-0347').manualChoices.map(choice=>choice.cardId),['wiki-282620']);
    assert.deepEqual(catalog.toys.get('toy-0412').manualChoices.map(choice=>choice.cardId),['wiki-289932']);
    assert.deepEqual(catalog.toys.get('toy-1252').manualChoices.map(choice=>choice.cardId),['wiki-305214']);
    for(const [toyId,cardId] of [['toy-1103','wiki-301882'],['toy-1261','wiki-304172'],['toy-0432','wiki-289929'],['toy-1186','wiki-306611'],['toy-1278','wiki-304179']])assert.equal(catalog.toys.get(toyId).choices[0].cardId,cardId);

    assert.equal(catalog.toys.get('toy-1016').manualChoices.length,0);
    let manual=addToy(validateDeck({...g2,team:g2.team.slice(1)}),diamond);assert.equal(manual.team[2].cardId,null);
    manual=setTeamChoice(manual,2,diamond.manualChoices[0]);manual=validateDeck({...manual,cores:requiredCores(manual,catalog).cores});
    assert.equal(validateConstruction(manual,catalog).state,'unverified');assert.ok(validateConstruction(manual,catalog).issues.some(issue=>issue.id==='team.character-review'));
    assert.equal(requiredCores(manual,catalog).selected,3);assert.equal(requiredCores(manual,catalog).matched,2);
    assert.equal(toys.supportCardLinks.length,149);
    for(const [type,total,verified] of [['Geogan Card',98,97],['Nanogan Card',58,52]]){
      const rows=[...catalog.cards.values()].filter(card=>card.type===type);
      assert.equal(rows.length,total);assert.equal(rows.filter(card=>card.supportChoices.some(choice=>choice.verified)).length,verified);
    }
    const geo=catalog.cards.get('wiki-294853'),nano=catalog.cards.get('wiki-305258');
    let support=validateDeck({...g2,formatId:'g2-all-seasons-support-v1'});
    support=setCardQuantity(setCardQuantity(support,'deck',catalog.cards.get(ids.at(-1)),0),'deck',geo,1);
    assert.equal(support.cards.find(x=>x.id===geo.id).supportToyId,'toy-1480');assert.equal(validateConstruction(support,catalog).state,'checks-passed');
    support=setCardQuantity(support,'nanogan',nano,1);let checked=validateConstruction(support,catalog);
    assert.equal(checked.state,'checks-passed');assert.equal(checked.counts.deck,40);assert.equal(checked.counts.nanogan,1);
    assert.ok(checked.issues.some(x=>x.id==='synergy.nanogan-cores'));
    support=setSupportToy(support,'nanogan',nano.id,'toy-1577');
    const own=ownershipRequirements(support,{items:[]},catalog);assert.equal(own.find(x=>x.id==='toy-1480').required,1);assert.ok(!own.some(x=>x.id==='toy-1577'));
    assert.ok(validateConstruction(setCardQuantity(support,'nanogan',nano,4),catalog).issues.some(x=>x.id==='zone.nanogan.count'));
    assert.ok(validateConstruction(setSupportToy(support,'deck',geo.id,'toy-1615'),catalog).issues.some(x=>x.id==='support.toy-review'));
    assert.deepEqual(catalog.cards.get('wiki-304209').supportChoices,[]);



});

test('snapshot validation rejects tampering, extra files, and missing required assets', async () => {
    const temporary = await mkdtemp(join(tmpdir(), 'donutcat-snapshot-'));
    try {
        const source = join(temporary, 'public');
        await mkdir(source);
        const release = join(temporary, 'release.json');
        await writeFile(join(source, 'index.html'), 'changed');
        await writeFile(release, JSON.stringify({ schemaVersion: 1, files: { 'index.html': '0'.repeat(64) } }));
        const app = { page: 'fixture', source, release, required: ['index.html'] };
        await assert.rejects(validateStaticApp(app), /checksum mismatch/);
        await writeFile(join(source, 'unexpected.txt'), 'not part of release');
        await assert.rejects(validateStaticApp(app), /file count/);
        await assert.rejects(validateStaticApp({ ...app, required: ['missing.json'] }), /missing/);
    } finally {
        assert.ok(temporary.startsWith(join(tmpdir(), 'donutcat-snapshot-')));
        await rm(temporary, { recursive: true, force: true });
    }
});

test('assembly rejects an internally consistent toy snapshot pinned to a different card catalog', async () => {
    const original = getStaticApps({}).find((entry) => entry.page === 'bakugan-archive');
    const temporary = await mkdtemp(join(tmpdir(), 'donutcat-card-pin-'));
    try {
        const source = join(temporary, 'public');
        await cp(original.source, source, { recursive: true });
        const catalog = JSON.parse(await readFile(join(source, 'data/toys.json'), 'utf8'));
        catalog.cardCatalog.sha256 = '0'.repeat(64);
        for (const profile of catalog.profiles) if (profile.linkEvidence) profile.linkEvidence.cardCatalogSha256 = catalog.cardCatalog.sha256;
        const bytes = `${JSON.stringify(catalog, null, 2)}\n`;
        await writeFile(join(source, 'data/toys.json'), bytes);
        const manifest = JSON.parse(await readFile(original.release, 'utf8'));
        manifest.files['data/toys.json'] = createHash('sha256').update(bytes).digest('hex');
        const release = join(temporary, 'release.json');
        await writeFile(release, JSON.stringify(manifest));
        await assert.rejects(validateStaticApp({ ...original, source, release }), /pinned card catalog/);
    } finally {
        assert.ok(temporary.startsWith(join(tmpdir(), 'donutcat-card-pin-')));
        await rm(temporary, { recursive: true, force: true });
    }
});

test('preview serves standalone paths and keeps the SPA handoff, invalid paths, and source boundary safe', async () => {
    const temporary = await mkdtemp(join(tmpdir(), 'donutcat-preview-'));
    let server;
    try {
        await mkdir(join(temporary, 'baku', 'toy'), { recursive: true });
        await writeFile(join(temporary, 'baku', 'toy', 'index.html'), '<h1>Toy fixture</h1>');
        await writeFile(join(temporary, '404.html'), 'SPA handoff');
        server = createPreviewServer(temporary);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const base = `http://127.0.0.1:${server.address().port}`;
        const redirect = await fetch(`${base}/baku/toy?item=toy-0001`, { redirect: 'manual' });
        assert.equal(redirect.status, 301);
        assert.equal(redirect.headers.get('location'), '/baku/toy/?item=toy-0001');
        assert.match(await (await fetch(`${base}/baku/toy/`)).text(), /Toy fixture/);
        assert.equal((await fetch(`${base}/baku/toy/index.html`)).status, 200);
        assert.equal((await fetch(`${base}/unknown`)).status, 404);
        assert.equal((await fetch(`${base}/%XX`)).status, 400);
        assert.equal((await fetch(`${base}/..%2f..%2fpackage.json`)).status, 404);
    } finally {
        if (server) await new Promise((resolve) => server.close(resolve));
        assert.ok(temporary.startsWith(join(tmpdir(), 'donutcat-preview-')));
        await rm(temporary, { recursive: true, force: true });
    }
});
