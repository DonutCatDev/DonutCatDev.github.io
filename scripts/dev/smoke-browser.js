// Optional browser QA with an installed Chromium browser and Node's native CDP client.
// No downloaded browser, packages, persistent browser profile, or external data writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPages } from './build-pages.js';
import { createPreviewServer } from './serve.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const candidates = [process.env.BROWSER_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean);
let executable;
for (const candidate of candidates) { try { await access(candidate); executable = candidate; break; } catch { /* Try the next installed browser. */ } }
if (!executable) throw new Error('Set BROWSER_PATH to an installed Chromium browser.');
const root = await buildPages();
const server = createPreviewServer(root, { disableOnlineAccounts: true });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'donutcat-browser-'));
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
let socket;
let sequence = 0;
const pending = new Map();
const errors = [];
let intercept;
let checks = 0;
let browserFailure;
browser.on('error', (error) => { browserFailure = error; });

async function until(action, description, timeout = 15000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        if (browserFailure) throw browserFailure;
        // Chromium can discard the previous execution context between navigation and its first readiness poll.
        let value;
        try { value = await action(); }
        catch (error) {
            if (error.message !== 'Inspected target navigated or closed') throw error;
        }
        if (value) return value;
        await pause(80);
    }
    throw new Error(`Timed out: ${description}`);
}
function call(method, params = {}) {
    const id = ++sequence;
    if (process.env.SMOKE_DEBUG) console.log('CDP send', id, method);
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
        pending.set(id, { resolve: (value) => { clearTimeout(timeout); resolve(value); }, reject: (error) => { clearTimeout(timeout); reject(error); } });
        socket.send(JSON.stringify({ id, method, params }));
    });
}
async function evaluate(expression) {
    const response = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
        .catch(error => { throw new Error(error.message, { cause: error }); });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result.value;
}
async function navigate(path, ready) {
    const previousOrigin = await evaluate('performance.timeOrigin');
    await call('Page.navigate', { url: `${origin}${path}` });
    await until(() => evaluate(`performance.timeOrigin !== ${previousOrigin} && location.pathname === ${JSON.stringify(new URL(path, origin).pathname)} && (${ready || "Boolean(document.querySelector('h1'))"})`), `navigation to ${path}`);
}
function passed(message) { checks++; console.log(`PASS ${message}`); }
async function readyCatalog() { await until(() => evaluate("document.querySelector('.result-summary')?.textContent.includes('of 1853 variants') && !document.querySelector('.search-panel').hidden"), 'catalog loaded'); }
async function readyCollection() { await until(() => evaluate("Boolean(document.querySelector('#inventory-result-count')) && document.querySelector('.collection-manager').textContent.includes('catalog items.')"), 'collection catalogs loaded'); }
async function choose(key, value) { await evaluate(`(() => { const control = document.getElementById(${JSON.stringify(`toy-${key}`)}); control.value = ${JSON.stringify(value)}; control.dispatchEvent(new Event('change', { bubbles: true })); })()`); }
async function archiveTheme() {
    await until(() => evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() === '#040b1b'"), 'archive stylesheet loaded');
    return evaluate(`(() => {
        const read = (selector, properties) => {
            const style = getComputedStyle(document.querySelector(selector));
            return Object.fromEntries(properties.map(property => [property, style.getPropertyValue(property)]));
        };
        return {
            body: read('body', ['font-family', 'font-size', 'color', 'background-color', 'background-image']),
            heading: read('.hero h1', ['font-size', 'font-weight', 'letter-spacing', 'color']),
            brand: read('.brand-mark', ['background-image', 'border-radius']),
            search: read('.search-shell', ['background-color', 'border-radius', 'border-color']),
            primary: read('.primary-button', ['color', 'background-color', 'border-radius']),
            dialog: read('.card-dialog', ['color', 'background-color', 'border-radius'])
        };
    })()`);
}

try {
    const port = await until(async () => { try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; } catch { return null; } }, 'browser debugging port');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, 'open');
    socket.addEventListener('message', ({ data }) => {
        if (process.env.SMOKE_DEBUG) console.log('CDP receive', String(data).slice(0, 250));
        const message = JSON.parse(data);
        if (message.id) {
            const task = pending.get(message.id); pending.delete(message.id);
            if (message.error) task?.reject(new Error(message.error.message));
            else task?.resolve(message.result);
        }
        if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
        if (message.method === 'Fetch.requestPaused') {
            Promise.resolve(intercept?.(message.params)).catch((error) => errors.push(error.message));
        }
    });
    await call('Page.enable');
    await call('Page.bringToFront');
    await call('Runtime.enable');
    await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

    for (const path of ['/', '/bey', '/bey/prizing-calculator', '/bey/dmvbx-topcut-data', '/foam', '/foam/fps-energy', '/printing', '/printing/print-filament-grid', '/not-a-route']) {
        await navigate(path);
        assert.equal(await evaluate("document.querySelectorAll('main h1').length"), 1);
        assert.ok(await evaluate("document.querySelector('link[rel=canonical]').href.startsWith('https://donutcat.org/')"));
        passed(`direct refresh and single heading: ${path}`);
    }
    await call('Page.navigate', { url: `${origin}/bey/dmvbx-topcut-data-2` });
    await until(() => evaluate("location.pathname === '/bey/dmvbx-topcut-data' && Boolean(document.querySelector('h1'))"), 'alias destination');
    assert.equal(await evaluate('location.pathname'), '/bey/dmvbx-topcut-data');
    passed('legacy alias canonicalizes');
    const suiteRoutes=['/bakugan/','/baku/bakugan_card_archive/','/baku/bakugan-archive/','/baku/collection/','/baku/deckbuilder/','/baku/shared/','/baku/account-help/'];
    for(const path of suiteRoutes){
        await navigate(path);
        assert.deepEqual(await evaluate("[...document.querySelectorAll('.bakugan-navigation a')].map(a=>a.getAttribute('href'))"),suiteRoutes);
        assert.equal(await evaluate("document.querySelector('.bakugan-navigation [aria-current=page]').getAttribute('href')"),path);
        assert.equal(await evaluate("document.querySelector('.bakugan-brand').getAttribute('href')"),'/bakugan/');
        await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
        assert.ok(await evaluate("document.querySelector('.bakugan-header').getBoundingClientRect().right<=innerWidth&&[...document.querySelectorAll('.bakugan-navigation a')].every(a=>a.getBoundingClientRect().right<=innerWidth)"),`Header fits ${path} on mobile`);
        await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    }
    await call('Page.navigate',{url:`${origin}/baku`});await until(()=>evaluate("location.pathname==='/bakugan/'&&Boolean(document.querySelector('.hub-grid'))"),'legacy /baku redirects to new canonical hub');
    passed('all seven Bakugan pages share complete navigation and current page state at narrow and wide widths; legacy hub redirects');
    await navigate('/baku/bakugan_card_archive/', "Boolean(document.querySelector('.search-shell'))");
    const cardTheme = await archiveTheme();
    const sharedStyles = await (await fetch(`${origin}/styles/bakugan-archive.css`)).text();
    assert.equal(sharedStyles, await (await fetch(`${origin}/baku/bakugan_card_archive/styles/main.css`)).text());
    await navigate('/baku/bakugan_card_archive/?sort=checklist&imageStatus=Image+missing&view=images',
        "Boolean(document.querySelector('#card-grid .image-placeholder'))");
    assert.equal(await evaluate("document.querySelector('#sort').value"), 'checklist');
    assert.equal(await evaluate("document.querySelector('#filter-imageStatus').value"), 'Image missing');
    assert.equal(await evaluate("document.querySelectorAll('#card-grid img').length"), 0);
    await evaluate("document.querySelector('#active-filters button').click()");
    await until(() => evaluate("!new URLSearchParams(location.search).has('imageStatus')"), 'image filter cleared');
    assert.equal(await evaluate("new URLSearchParams(location.search).get('sort')"), 'checklist');
    passed('card checklist retains its sort while a linked missing-image filter is cleared');
    await navigate('/baku/bakugan_card_archive/?cardSeries=1-48n&sort=checklist',
        "document.querySelector('#series-coverage')?.textContent.includes('45 of 48')");
    assert.match(await evaluate("document.querySelector('#series-coverage').innerText"), /33, 34, 35.*\(3\) are excluded/);
    assert.equal(await evaluate("document.querySelector('#filter-cardSeries').value"), '1-48n');
    passed('linked numbered series separates missing positions from excluded suffixes');
    await navigate('/');
    await evaluate("document.querySelector('nav a[href=\"/bakugan/\"]').click()");
    await until(()=>evaluate("location.pathname==='/bakugan/'&&Boolean(document.querySelector('.hub-grid'))"),'main nav loads standalone Bakugan hub');
    assert.equal(await evaluate("document.querySelectorAll('.hub-tool').length"),4);
    assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()"),'#040b1b');
    assert.equal(await evaluate("document.querySelector('meta[property=\"og:image\"]').content"),'https://donutcat.org/content/bakugan-social/hub.png');
    assert.equal(await evaluate("Boolean(document.querySelector('#app'))"),false);
    const hubOutput=join(import.meta.dirname,'..','..','test-results');await mkdir(hubOutput,{recursive:true});
    const hubDesktop=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(join(hubOutput,'bakugan-hub-desktop.png'),Buffer.from(hubDesktop.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    const hubMobile=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(join(hubOutput,'bakugan-hub-mobile.png'),Buffer.from(hubMobile.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate("document.querySelector('.hub-grid a[href=\"/baku/bakugan-archive/\"]').click()");
    await readyCatalog();
    assert.equal(await evaluate('location.pathname'), '/baku/bakugan-archive/');
    assert.equal(await evaluate("document.querySelectorAll('.toy-tile').length"), 12);
    assert.equal(await evaluate("document.querySelector('meta[name=robots]').content"), 'noindex,follow');
    assert.equal(await evaluate("document.querySelector('h1').textContent"), 'Bakugan Toy Archive');
    await evaluate('setTimeout(() => history.back(), 0)');
    await until(() => evaluate("location.pathname === '/bakugan/' && document.querySelector('.hub-grid')"), 'Back restores standalone hub');
    await evaluate('history.forward()'); await readyCatalog();
    assert.equal(await evaluate("document.querySelectorAll('script[src$=\"bootstrap.js\"]').length"), 1);
    passed('hub navigation loads standalone pilot and metadata');
    assert.deepEqual(await archiveTheme(), cardTheme);
    passed('card and toy archives share the same baseline stylesheet and computed theme');
    await choose('generation', 'G1');
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^791 of 1853 variants/);
    await evaluate("document.getElementById('toy-query').value = 'Delta Dragonoid'; document.querySelector('.search-panel').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))");
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^20 of 1853 variants/);
    await choose('faction', 'Pyrus');
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^9 of 1853 variants/);
    await choose('treatment', 'Pearl');
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    await evaluate("document.querySelector('[data-item]').click()");
    assert.equal(await evaluate("document.querySelector('dialog').open"), true);
    assert.equal(await evaluate('document.activeElement.id'), 'toy-detail-heading');
    assert.match(await evaluate("document.querySelector('#toy-detail-heading').textContent"), /560 G/);
    await until(() => evaluate("Boolean(document.querySelector('dialog .record-share-controls a'))"), 'toy record share controls');
    assert.equal(await evaluate("document.querySelector('dialog .record-share-controls a').pathname"), '/baku/toy/toy-0004/');
    assert.equal(await evaluate("document.querySelector('dialog a[target=_blank]').rel"), 'noopener noreferrer');
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Catalog facts reviewed against the captured revision/);
    assert.equal(await evaluate("document.querySelector('dialog a[href*=\"Template\"]').href.includes('B1_Delta_Dragonoid_Bakulog')"), true);
    assert.equal(await evaluate("document.querySelector('dialog a[href*=oldid]').href.includes('oldid=849669')"), true);
    assert.equal(await evaluate("Boolean(document.querySelector('dialog a[href*=\"oldid=858181\"]'))"), true);
    assert.match(await evaluate("document.querySelector('.coverage').textContent"), /1853 reviewed against captured revisions/);
    assert.match(await evaluate("document.querySelector('.coverage').textContent"), /766 documented product records.*1109 of 1853 variants with matched product releases/);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await until(() => evaluate("!document.querySelector('dialog').open"), 'Escape closes details');
    assert.equal(await evaluate('document.activeElement.dataset.item'), 'toy-0004');
    await evaluate('setTimeout(() => history.back(), 0)');
    await until(() => evaluate("document.querySelector('dialog').open"), 'Back restores details');
    await evaluate('history.forward()');
    await until(() => evaluate("!document.querySelector('dialog').open"), 'Forward closes details');
    passed('intersecting filters, keyboard dialog, Back/Forward, safe source links');
    await navigate('/baku/bakugan-archive/?generation=G1&q=Preyas&edition=28+mm+%28B1%29'); await readyCatalog();
    assert.equal(await evaluate("document.querySelector('details.variant-overflow').open"), false);
    await evaluate("document.querySelector('details.variant-overflow summary').focus()");
    assert.equal(await evaluate('document.activeElement.tagName'), 'SUMMARY');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
    await until(() => evaluate("document.querySelector('details.variant-overflow').open"), 'keyboard opens native model disclosure');
    await evaluate("document.querySelector('[data-item=toy-0742]').click()");
    assert.match(await evaluate("document.querySelector('#toy-detail-heading').textContent"), /Gacha\.BAKU/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Source attribute \/ shell colorHaos/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Listed attribute wheelAquos \/ Subterra \/ Ventus/);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await until(() => evaluate("!document.querySelector('dialog').open"), 'Escape closes an overflow variant detail');
    assert.equal(await evaluate('document.activeElement.dataset.item'), 'toy-0742');
    assert.equal(await evaluate("document.querySelector('details.variant-overflow').open"), true);
    await navigate('/baku/bakugan-archive/?item=toy-0688', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /BakuNeon/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-PowerNot recorded/);
    await evaluate("document.querySelector('dialog .dialog-close').click()");
    await navigate('/baku/bakugan-archive/?generation=G1&q=Preyas+G-Power+wheel&faction=Ventus&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1621]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /G-Power wheel: 450 \/ 520 \/ 660 G/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-PowerNot recorded/);
    assert.equal(await evaluate("document.querySelector('dialog').textContent.includes('Listed attribute wheel')"), false);
    await navigate('/baku/bakugan-archive/?item=toy-1622', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /G-Power wheel: 550 \/ 680 \/ unknown G/);
    await evaluate("document.querySelector('dialog .dialog-close').click()");
    passed('legacy physical distinctions, shell and wheel attributes, unknown power, and accessible model disclosure');
    await navigate('/baku/bakugan-archive/?faction=unknown&treatment=Clear&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^17 of 1853 variants/);
    assert.equal(await evaluate("document.getElementById('toy-faction').value"),'unknown');
    await call('Page.reload'); await readyCatalog();
    assert.equal(await evaluate("document.getElementById('toy-faction').value"),'unknown');
    // Expansion can move Siege onto the second filtered page.
    if (!await evaluate("Boolean(document.querySelector('[data-item=toy-1626]'))")) await evaluate("document.querySelector('.paging button:last-child').click()");
    await evaluate("document.querySelector('[data-item=toy-1626]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Attribute \/ factionAttribute unknown/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-Power550 G/);
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1626\"]').textContent"), /Attribute unknown.*Siege/);
    await navigate('/baku/toy/toy-1626/');
    assert.match(await evaluate("document.querySelector('main h1').textContent"), /Attribute unknown Siege/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/?item=toy-1630', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-PowerNot recorded/);
    await evaluate("document.querySelector('dialog .dialog-close').click()");
    passed('unknown-attribute filter, refresh, Clear detail, collection handoff and static permalink at 320px');
    await navigate('/baku/bakugan-archive/?generation=G1&q=Serpent&edition=28+mm+%28B1%29'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^18 of 1853 variants/);
    await choose('faction','Pyrus'); await choose('treatment','Pearl');
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^2 of 1853 variants/);
    await navigate('/baku/bakugan-archive/?item=toy-1634', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Early Japanese version/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-Power310 G/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.href.includes('oldid=864881')&&a.href.includes('Serpenoid'))"));
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1634\"]').textContent"), /Serpenoid.*310 G.*Early Japanese version/);
    await navigate('/baku/toy/toy-1634/'); assert.match(await evaluate("document.querySelector('main h1').textContent"), /Pyrus Serpenoid/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('inline Serpenoid source, Japanese alias, treatment filters, collection handoff and static share link');
    await navigate('/baku/bakugan-archive/?generation=G1&q=Preyas+II&edition=B2&treatment=Special+Attack&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^6 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1699]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Two-sided printed G-Powers: 460 \/ 360 G/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-PowerNot recorded/);
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1699\"]').textContent"), /Preyas II.*460 \/ 360 G/);
    await navigate('/baku/toy/toy-1699/'); assert.match(await evaluate("document.querySelector('main h1').textContent"), /Aquos Preyas II/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/?q=Limulus+BCV-02&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1656]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Exploding Brawler Edition/);
    await navigate('/baku/bakugan-archive/?faction=unknown&q=Harpus&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^2 of 1853 variants/);
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('named legacy tables preserve two-sided pairs, exact package search and unknown-attribute Clear specimens');
    await navigate('/baku/bakugan-archive/?q=Dan%27s+Kit&generation=G1&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^3 of 1853 variants/);
    assert.equal(await evaluate("Boolean(document.querySelector('[data-item=toy-0779]'))"),false);
    await evaluate("document.querySelector('[data-item=toy-0780]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Dan's Kit.*Sega Toys Brawler Kits/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Only reviewed cataloged contents/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.textContent==='Package evidence'&&a.href.includes('oldid=868694')&&a.rel==='noopener noreferrer')"));
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await navigate('/baku/bakugan-archive/?item=toy-0576', "Boolean(document.querySelector('dialog')?.open)");
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.textContent==='Package evidence'&&a.href.includes('oldid=868694'))"));
    await navigate('/baku/bakugan-archive/?item=toy-0815', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Julie's Kit/);
    assert.equal(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.textContent==='Package evidence'&&a.href.includes('oldid=868694'))"),false);
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('Sega Toys package evidence distinguishes 310 G Saurus versions and partial Julie kit proof');
    await navigate('/baku/bakugan-archive/?q=Hydranoid&treatment=Translucent&view=variants'); await readyCatalog();
    await evaluate("document.querySelector('[data-item=toy-1705]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Darkus Hydranoid.*500 G/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.textContent==='Package evidence'&&a.href.includes('oldid=856811'))"));
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await navigate('/baku/bakugan-archive/?item=toy-1710', "Boolean(document.querySelector('dialog')?.open)");
    assert.equal(await evaluate("document.querySelector('dialog .toy-photo a').href"), 'https://bakugan.wiki/wiki/File:Pearl_Subterra_Monarus.jpg');
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-PowerNot recorded/);
    await navigate('/baku/bakugan-archive/?item=toy-1714', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Evil Twin.*680 G/);
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1714\"]').textContent"), /Evil Twin/);
    await navigate('/baku/toy/toy-1717/');
    assert.match(await evaluate("document.querySelector('main h1').textContent"), /Attribute unknown Oberus/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('article-backed physical variants, source evidence, unknown power, collection and permalink at 320px');
    await navigate('/baku/bakugan-archive/?kind=Dual+Attribute&faction=Subterra&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^4 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1718]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Listed attribute orderHaos \/ Subterra/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /special-form construction rules are not modeled/);
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await navigate('/baku/bakugan-archive/?item=toy-1726', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Deka \(100 mm\)/);
    await navigate('/baku/bakugan-archive/?item=toy-1728', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Secondary attributesHaos \/ Darkus/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-PowerNot applicable/);
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1728\"]').textContent"), /Secondary: Haos \/ Darkus/);
    await navigate('/baku/toy/toy-1719/');
    assert.match(await evaluate("document.querySelector('main h1').textContent"), /Subterra \/ Haos Naga/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('ordered dual attributes, Deka size, Trap secondary attributes, collection and permalink at 320px');
    await navigate('/baku/bakugan-archive/?treatment=Bronze+Attack&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^7 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1734]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Bronze Attack Storm Skyress/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-Power630 G/);
    await navigate('/baku/bakugan-archive/?q=Apollonir&kind=Dual+Attribute&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1751]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Listed attribute orderPyrus \/ Haos/);
    await navigate('/baku/bakugan-archive/?q=Flash+Dragonoid&treatment=BakuDouble-Strike&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^5 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1756]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Separate printed G-Powers: 700 \+ 50 G/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Single printed G-PowerNot recorded/);
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1756\"]').textContent"), /700 \+ 50 G/);
    await navigate('/baku/toy/toy-1759/');
    assert.match(await evaluate("document.querySelector('main').textContent"), /extra power not documented/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('Bronze Attack exact pack, Apollonir dual identity, Double-Strike separate printed powers and mobile collection handoff');
    await navigate('/baku/bakugan-archive/?item=toy-1763', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Plastic replacement for Heavy Metal part/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.textContent==='Package evidence'&&a.href.includes('oldid=856811'))"));
    await navigate('/baku/bakugan-archive/?q=Elfin&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^9 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1775]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Listed attribute wheelAquos \/ Ventus \/ Darkus/);
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1775\"]').textContent"), /Wheel: Aquos \/ Ventus \/ Darkus/);
    await navigate('/baku/toy/toy-1776/');
    assert.match(await evaluate("document.querySelector('main').textContent"), /550 \/ 510 \/ 650 G/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/?item=toy-1803', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Listed attribute orderPyrus \/ Aquos/);
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('four named tables, Alpha package proof, Elfin wheel collection and static preview, Frosch dual identity');
    await navigate('/baku/bakugan-archive/?generation=G1&q=Helix+Dragonoid'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^10 of 1853 variants/);
    assert.equal(await evaluate("document.querySelectorAll('.toy-tile').length"),1);
    await navigate('/baku/bakugan-archive/?treatment=BakuCamo&faction=Ventus&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-1804]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Attribute \/ factionVentus/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Black shell with light\/dark green camouflage/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.href.includes('oldid=856291'))&&Array.from(document.querySelectorAll('dialog a')).some(a=>a.href.includes('oldid=859809'))"));
    await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1804\"]').textContent"), /Ventus.*Camo/);
    await navigate('/baku/toy/toy-1832/');
    assert.match(await evaluate("document.querySelector('main h1').textContent"), /Attribute unknown Cosmic Ingram/);
    assert.match(await evaluate("document.querySelector('main').textContent"), /Baku-Legacy rework/);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/?q=Baku-Legacy&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^34 of 1853 variants/);
    await navigate('/baku/bakugan-archive/?item=toy-1823', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Baku-Legacy Aquos Neo Dragonoid/);
    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    passed('treatment wave identities group by existing model, preserve faction and captured sources, and support mobile exact handoffs');
    await evaluate("document.querySelector('.secondary').click(); const query = document.getElementById('toy-query'); query.value = '<img src=x onerror=window.injected=true>'; query.dispatchEvent(new Event('input', { bubbles: true }))");
    await until(() => evaluate("document.querySelector('.result-summary').textContent.startsWith('0 of')"), 'empty search');
    assert.equal(await evaluate('Boolean(window.injected)'), false);
    assert.equal(await evaluate("document.querySelector('.empty-state h2').textContent"), 'No Bakugan in this corner.');
    await evaluate("document.querySelector('.secondary').click()");
    await choose('view', 'variants');
    assert.equal(await evaluate("document.querySelectorAll('.toy-tile').length"), 12);
    await evaluate("document.querySelector('.paging button:last-child').click()");
    assert.equal(await evaluate("new URLSearchParams(location.search).get('page')"), '2');
    await call('Page.reload'); await readyCatalog();
    assert.equal(await evaluate("document.querySelector('.paging span').textContent"), 'Page 2 of 155');
    passed('safe URL/search text, empty state, pagination and direct refresh');
    await navigate('/baku/bakugan-archive/?item=toy-0043', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate('document.title'), /Aquos Hydorous/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Shield \+ Shield/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Format legality has not been checked/);
    assert.equal(await evaluate("document.querySelector('dialog a[href*=bakugan_card_archive]').getAttribute('href')"), '/baku/bakugan_card_archive/?q=wiki-279791&card=wiki-279791');
    await evaluate("document.querySelector('dialog a[href*=bakugan_card_archive]').click()");
    await until(() => evaluate("document.querySelectorAll('#card-grid .card-result').length === 1"), 'exact matched card printing');
    assert.equal(await evaluate("new URLSearchParams(location.search).get('q')"), 'wiki-279791');
    await until(() => evaluate("Boolean(document.querySelector('#card-dialog[open] .matched-toy[data-variant-id=toy-0043]'))"), 'reverse Hydorous link');
    assert.match(await evaluate("document.querySelector('#card-dialog').textContent"), /Shield, Shield/);
    assert.match(await evaluate("document.querySelector('#card-dialog').textContent"), /Hydorous Ultra/);
    await until(() => evaluate("Boolean(document.querySelector('#card-dialog .record-share-controls a'))"), 'card record share controls');
    assert.equal(await evaluate("document.querySelector('#card-dialog .record-share-controls a').pathname"), '/baku/card/wiki-279791/');
    await evaluate('setTimeout(() => history.back(), 0)');
    await until(() => evaluate("location.pathname === '/baku/bakugan-archive/' && Boolean(document.querySelector('dialog')?.open)"), 'Back restores toy details');
    passed('reviewed paired cores and exact Character Card link survive cross-archive navigation');
    for (const [id, file] of [
        ['toy-0006', 'B1_Aquos_Delta_Dragonoid_350_Gs.jpg'],
        ['toy-0013', 'B1_Darkus_Delta_Dragonoid_370_Gs.jpg'],
        ['toy-0589', 'Pearl_Pyrus_Robotallion.jpg'],
        ['toy-0057', 'Pyrus_Dragonoid_BAA_(Open).png'],
        ['toy-1365', 'BLE_Aquos_Ventus_Garganoid_x_Webam_(Open).png']
    ]) {
        await navigate('/baku/bakugan-archive/?item=' + id, "Boolean(document.querySelector('dialog[open] .toy-photo figcaption'))");
        const source = await evaluate("document.querySelector('dialog .toy-photo a').href");
        assert.equal(decodeURIComponent(source), 'https://bakugan.wiki/wiki/File:' + file);
    }
    await navigate('/baku/bakugan-archive/?item=toy-0009', "Boolean(document.querySelector('dialog[open] .toy-photo figcaption'))");
    assert.match(await evaluate("document.querySelector('dialog .toy-photo figcaption').textContent"), /BakuColle/);
    assert.equal(await evaluate("document.querySelector('dialog .toy-photo a').href"), 'http://bakucolle.com/archives/6816923.html');
    await navigate('/baku/bakugan-archive/?item=toy-1823', "Boolean(document.querySelector('dialog[open] .toy-photo figcaption'))");
    assert.equal(await evaluate("document.querySelector('dialog .toy-photo a').href"), 'http://bakucolle.com/archives/20336441.html');
    assert.match(await evaluate("document.querySelector('dialog .toy-photo figcaption a:last-of-type').href"), /\/e4c4779b\.jpg$/);
    await navigate('/baku/bakugan-archive/?item=toy-0588', "Boolean(document.querySelector('dialog[open]'))");
    assert.equal(await evaluate("document.querySelector('dialog .toy-photo')"), null);
    passed('exact Wiki photos distinguish series and Fusion releases and stay off the other Robotallion power');
    await navigate('/baku/bakugan-archive/?item=toy-1297', "document.querySelectorAll('dialog .toy-character-link').length === 2");
    assert.match(await evaluate("document.querySelector('dialog .toy-photo figcaption').textContent"), /The Bakugan Wiki/);
    assert.equal(await evaluate("new URL(document.querySelector('dialog .toy-photo a').href).hostname"), 'bakugan.wiki');
    await evaluate("document.querySelector('dialog .toy-character-link[data-card-id=wiki-297756]').click()");
    await until(() => evaluate("Boolean(document.querySelector('#card-dialog[open] .matched-toy[data-variant-id=toy-1297]'))"), 'Fusion front links to physical variant');
    assert.match(await evaluate("document.querySelector('#card-dialog .matched-toy').textContent"), /The Bakugan Wiki/);
    const flip = "document.querySelector('#card-dialog .fusion-flip')";
    assert.equal(await evaluate(flip + '.dataset.targetId'), 'wiki-297755');
    await evaluate(flip + '.click()');
    assert.equal(await evaluate("new URLSearchParams(location.search).get('card')"), 'wiki-297755');
    assert.equal(await evaluate(flip + '.dataset.targetId'), 'wiki-297756');
    assert.equal(await evaluate("document.querySelector('#card-dialog .matched-toy').dataset.variantId"), 'toy-1297');
    await evaluate("document.querySelector('#card-dialog .matched-toy').click()");
    await until(() => evaluate("location.pathname === '/baku/bakugan-archive/' && new URLSearchParams(location.search).get('item') === 'toy-1297' && document.querySelector('dialog')?.open"), 'Fusion back returns to same physical variant');
    passed('both Fusion faces and exact toy links round-trip without changing physical variant');
    for (const path of ['/baku/card/wiki-279791/','/baku/toy/toy-0043/']) {
        await call('Emulation.setDeviceMetricsOverride', {width:320,height:800,deviceScaleFactor:1,mobile:false});
        await navigate(path);
        assert.equal(await evaluate("document.querySelectorAll('main h1').length"),1);
        assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
        assert.ok(await evaluate("document.querySelector('main .record-action').href.includes('/baku/')"));
        passed(`record permalink and narrow layout: ${path}`);
    }
    await call('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/bakugan-archive/?item=missing', "Boolean(document.querySelector('.notice') && !document.querySelector('.notice').hidden)");
    assert.equal(await evaluate("document.querySelector('dialog').open"), false);
    passed('direct variant links and unknown item recovery');

    await navigate('/baku/bakugan-archive/?q=Haos+Howlkor+Ultra+Starter+Set&series=Battle+Planet&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^3 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-0033]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Haos Howlkor Ultra Starter Set/);
    await navigate('/baku/bakugan-archive/?item=toy-0006', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /No packages have been matched/);
    passed('product search finds shared package contents and unmatched variants explain the gap');

    await navigate('/baku/bakugan-archive/?item=toy-0049', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Base Character Card link pending review/);
    assert.equal(await evaluate("document.querySelector('dialog').textContent.includes('Source-listed B-Power')"), false);
    await navigate('/baku/bakugan-archive/?item=toy-0055', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /1000/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Not yet verified/);
    passed('special treatments retain distinct variants and honest gameplay evidence');
    await navigate('/baku/bakugan-archive/?q=Gear+Up+Pack&treatment=Hexagonal&faction=Ventus&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-0098]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Gear Up Pack \(Hexagonal\)/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Base Character Card link pending review/);
    assert.equal(await evaluate("document.querySelector('dialog').textContent.includes('Source-listed B-Power')"), false);
    await navigate('/baku/bakugan-archive/?item=toy-0097', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Baku-Gear Solo \(Translucent\)/);
    passed('treated variants have independent package search, direct links, and pending gameplay evidence');
    await navigate('/baku/bakugan-archive/?series=Armored+Alliance'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^266 of 1853 variants/);
    assert.equal(await evaluate("document.querySelectorAll('.toy-tile').length"), 12);
    await call('Page.reload'); await readyCatalog();
    assert.equal(await evaluate("document.getElementById('toy-series').value"), 'Armored Alliance');
    await navigate('/baku/bakugan-archive/?item=toy-0065', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('#toy-detail-heading').textContent"), /Armored Alliance/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Fist \+ Fist/);
    assert.equal(await evaluate("document.querySelector('dialog a[href*=bakugan_card_archive]').getAttribute('href')"), '/baku/bakugan_card_archive/?q=wiki-291159&card=wiki-291159');
    passed('series filter and refresh distinguish season-specific variants and exact card links');

    await navigate('/baku/bakugan-archive/?series=Armored+Alliance&q=Batrix&edition=Ultra&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^5 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-0383]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Translucent/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Base Character Card link pending review/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Batrix Ultra \/ Darkus Ramparian Ultra Baku-Gear Pack/);
    await navigate('/baku/bakugan-archive/?series=Battle+Planet&q=Phaedrus&edition=Ultra&faction=Darkus&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    assert.match(await evaluate("document.querySelector('.toy-tile').textContent"), /Diamond/);
    passed('bulk-capture cross-source release evidence and Diamond-only exclusion remain searchable');

    await navigate('/baku/bakugan-archive/?q=Darkus+Hydorous+Ultra+Aurelus+Garganoid+Ultra+Battle+Pack&series=Battle+Planet&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^5 of 1853 variants/);
    await navigate('/baku/bakugan-archive/?q=Pyrus+Pegatrix+Ultra+Baku-Gear+Solo&series=Armored+Alliance&kind=Bakugan&view=variants'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.result-summary').textContent"), /^1 of 1853 variants/);
    await evaluate("document.querySelector('[data-item=toy-0436]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Translucent/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Format legality has not been checked/);
    passed('shared pack grouping and late gear-solo correction resolve to the exact collectible variants');

    await call('Fetch.enable', { patterns: [{ urlPattern: '*data/toys.json*', requestStage: 'Request' }] });
    intercept = ({ requestId }) => call('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    await navigate('/baku/bakugan-archive/', "Boolean(document.querySelector('#catalog > button') && !document.querySelector('#catalog > button').hidden)");
    await call('Fetch.disable'); intercept = null;
    await evaluate("document.querySelector('#catalog > button').click()");
    await readyCatalog();
    passed('network failure and working retry');
    await call('Fetch.enable', { patterns: [{ urlPattern: '*data/toys.json*', requestStage: 'Request' }] });
    intercept = ({ requestId }) => call('Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from('{bad-json').toString('base64') });
    await navigate('/baku/bakugan-archive/', "Boolean(document.querySelector('#catalog > button') && !document.querySelector('#catalog > button').hidden)");
    passed('malformed catalog recovery');
    const empty = JSON.parse(await readFile(join(root, 'baku/bakugan-archive/data/toys.json'), 'utf8'));
    empty.models = []; empty.variants = []; empty.profiles = []; empty.sources = [];
    empty.cardPrintings = []; empty.fusionProfiles = []; empty.supportCardLinks = []; empty.cardCatalog = null; empty.releases = [];
    intercept = ({ requestId }) => call('Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from(JSON.stringify(empty)).toString('base64') });
    await navigate('/baku/bakugan-archive/', "Boolean(document.querySelector('.empty-state'))");
    assert.equal(await evaluate("document.querySelector('.empty-state h2').textContent"), 'The catalog is empty.');
    await call('Fetch.disable'); intercept = null;
    passed('valid empty catalog state');

    // Keep synthetic gallery counts independent of the current production photos.
    const evidenceFixture = JSON.parse(await readFile(join(root, 'baku/bakugan-archive/data/toys.json'), 'utf8'));
    for (const variant of evidenceFixture.variants) variant.evidence = { sourceId: variant.evidence.sourceId, locator: variant.evidence.locator, reviewStatus: 'source-transcribed' };
    for (const variant of evidenceFixture.variants) { variant.releaseIds = []; variant.image = null; }
    evidenceFixture.releases = [];
    for (const profile of evidenceFixture.profiles) { profile.compatibility = 'unverified'; profile.bakuCores = null; profile.cardPrintingIds = []; delete profile.linkEvidence; }
    evidenceFixture.cardPrintings = []; evidenceFixture.fusionProfiles = []; evidenceFixture.supportCardLinks = []; evidenceFixture.cardCatalog = null;
    const sourceFixture = evidenceFixture.sources.find((source) => source.id === evidenceFixture.variants[0].evidence.sourceId);
    Object.assign(sourceFixture, { revision: 202, pageId: 101, sourceTimestamp: '2026-11-20T12:00:00Z', capturedAt: '2026-11-22T12:00:00Z', captureMethod: 'browser-api', sourceSha256: 'a'.repeat(64) });
    Object.assign(evidenceFixture.variants[0].evidence, { reviewStatus: 'revision-reviewed', sourceRevision: 202, sourceSha256: 'a'.repeat(64), reviewer: 'Synthetic browser fixture', reviewedAt: '2026-11-22' });
    evidenceFixture.variants[0].image = { url: `${origin}/smoke-photo.svg`, sourceUrl: `${origin}/photo-source`, rightsUrl: `${origin}/photo-rights`, credit: 'Synthetic photographer', rights: 'Test fixture only', view: 'open', width: 80, height: 60 };
    let failPhoto = false;
    await call('Fetch.enable', { patterns: [{ urlPattern: '*data/toys.json*', requestStage: 'Request' }, { urlPattern: '*smoke-photo.svg*', requestStage: 'Request' }] });
    intercept = ({ requestId, request }) => {
        if (request.url.includes('/smoke-photo.svg')) return failPhoto
            ? call('Fetch.failRequest', { requestId, errorReason: 'Failed' })
            : call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }], body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="navy"/></svg>').toString('base64') });
        return call('Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from(JSON.stringify(evidenceFixture)).toString('base64') });
    };
    await navigate('/baku/bakugan-archive/?item=toy-0001', "Boolean(document.querySelector('dialog')?.open)");
    await until(() => evaluate("Boolean(document.querySelector('dialog img')?.naturalWidth)"), 'reviewed photo loaded');
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Catalog facts reviewed against the captured revision/);
    assert.equal(await evaluate("document.querySelector('dialog a[href*=oldid]').href.includes('oldid=202')"), true);
    assert.match(await evaluate("document.querySelector('dialog figcaption').textContent"), /Synthetic photographer/);
    assert.ok(await evaluate("[...document.querySelectorAll('dialog a[target=_blank]')].every(link => link.rel === 'noopener noreferrer')"));
    passed('captured-revision status, photo dimensions, credit and safe source/rights links');
    await navigate('/baku/bakugan-archive/?item=toy-0002', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /facts have not yet been reviewed/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Source revision 202/);
    passed('captured tables still show pending status for unreviewed variants');
    await navigate('/baku/bakugan-archive/?item=toy-0043', "Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Not yet verified/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Not yet recorded/);
    assert.equal(await evaluate("Boolean(document.querySelector('dialog a[href*=bakugan_card_archive]'))"), false);
    passed('unmatched profiles retain unknown cores and pending card compatibility');
    await navigate('/baku/bakugan-archive/?q=Delta+Dragonoid'); await readyCatalog();
    assert.match(await evaluate("document.querySelector('.toy-photo figcaption').textContent"), /Example variant: Pyrus Delta Dragonoid/);
    await choose('faction', 'Aquos');
    assert.equal(await evaluate("document.querySelectorAll('.toy-photo').length"), 0);
    passed('mold photos identify an example variant and respect faction filters');
    failPhoto = true;
    evidenceFixture.variants[0].image.url += '?broken=1';
    await navigate('/baku/bakugan-archive/?item=toy-0001', "Boolean(document.querySelector('dialog')?.open)");
    await until(() => evaluate("Boolean(document.querySelector('dialog .toy-photo .image-placeholder'))"), 'failed photo fallback');
    assert.match(await evaluate("document.querySelector('dialog figcaption').textContent"), /Synthetic photographer/);
    await call('Fetch.disable'); intercept = null;
    passed('failed identification photo keeps its fallback and attribution');

    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    await evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))");
    for (let index = 0; index < 3; index++) {
        await evaluate("(async () => { const module = await import('./scripts/app.js'); window.smokeCleanup = module.mount(document.getElementById('catalog')); })()");
        await readyCatalog();
        await evaluate("window.smokeCleanup(); document.title = 'Cleanup sentinel'; window.dispatchEvent(new PopStateEvent('popstate'))");
        assert.equal(await evaluate("document.getElementById('catalog').childElementCount"), 0);
        assert.equal(await evaluate('document.title'), 'Cleanup sentinel');
    }
    passed('three mount/cleanup cycles leave no reacting listeners or content');

    // Synthetic legacy collection in this isolated browser profile only.
    await navigate('/bakugan/');
    const legacyKey = 'bakugan-card-archive.collection.v1', sharedKey = 'bakugan-suite.inventory.v2';
    const legacy = JSON.stringify({ schemaVersion: 1, items: { 'wiki-279791': { quantity: 5, name: 'Aquos Hydorous Ultra' }, 'wiki-99999999': { quantity: 2, name: 'Unmatched fixture' } } });
    await evaluate(`localStorage.setItem(${JSON.stringify(legacyKey)}, ${JSON.stringify(legacy)}); localStorage.removeItem(${JSON.stringify(sharedKey)})`);
    await evaluate("document.querySelector('.hub-grid a[href=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.equal(await evaluate('location.pathname'), '/baku/collection/');
    assert.equal(await evaluate("document.querySelector('h1').textContent"), 'Bakugan Collection Manager');
    assert.equal(await evaluate("document.querySelector('meta[name=robots]').content"), 'noindex,follow');
    assert.deepEqual(await archiveTheme(), cardTheme);
    assert.match(await evaluate("document.querySelector('[aria-label=\"Local storage and migration\"]').textContent"), /2 legacy card entries, 7 owned copies.*1 unmatched/);
    assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(sharedKey)})`), null);
    await evaluate("document.querySelector('[data-action=activate]').click()");
    await until(() => evaluate(`Boolean(localStorage.getItem(${JSON.stringify(sharedKey)}))`), 'explicit shared migration');
    assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(legacyKey)})`), legacy);
    assert.equal(await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).items.length`), 2);
    passed('collection manager route, shared theme, migration preview, activation and original legacy preservation');

    await navigate('/baku/collection/?kind=toy&item=toy-0001'); await readyCollection();
    assert.match(await evaluate("document.querySelector('#inventory-scope').innerText"), /Toy variants owned: 0 of 1/);
    assert.match(await evaluate("document.querySelector('#inventory-result-count').textContent"), /^1 matching items/);
    await evaluate("(() => { const f=document.querySelector('form[data-form=quantities]'); f.elements.owned.value='2'; f.elements.wanted.value='3'; f.elements.offered.value='1'; f.elements.notes.value='Private fixture note'; f.requestSubmit(); })()");
    const sharedItem = (key) => `JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).items.find(item => item.key === ${JSON.stringify(key)})`;
    await until(() => evaluate(`${sharedItem('toy:toy-0001')}?.owned === 2`), 'toy ownership saved');
    assert.deepEqual(await evaluate(`(() => { const i=${sharedItem('toy:toy-0001')}; return [i.owned,i.wanted,i.offered,i.notes]; })()`), [2, 3, 1, 'Private fixture note']);
    for (const [index, name] of ['Trade binder', 'Wishlist binder'].entries()) {
        await evaluate(`(() => { const f=document.querySelector('form[data-form=create-binder]'); f.elements.name.value=${JSON.stringify(name)}; f.requestSubmit(); })()`);
        await until(() => evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders.length === ${index + 1}`), 'binder created');
        await until(() => evaluate("!document.querySelector('[data-action=add-member]').disabled"), 'binder controls ready');
        await evaluate(`(() => { const f=document.querySelector('form[data-form=quantities]'); f.elements.binderTarget.value=JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders[${index}].id; f.querySelector('[data-action=add-member]').click(); })()`);
        await until(() => evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders[${index}].entries.includes('toy:toy-0001')`), 'binder membership saved');
    }
    assert.equal(await evaluate(`${sharedItem('toy:toy-0001')}.owned`), 2);
    await evaluate("document.getElementById('inventory-status').value='offered'; document.getElementById('inventory-status').dispatchEvent(new Event('change',{bubbles:true}))");
    assert.match(await evaluate("document.querySelector('#inventory-result-count').textContent"), /^1 matching items/);
    await call('Page.reload'); await readyCollection();
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"), '2');
    assert.equal(await evaluate("document.getElementById('inventory-status').value"),'offered','Collection history restores the filter on actual reload');
    assert.equal(await evaluate("document.getElementById('inventory-search').value"),'toy-0001');
    assert.match(await evaluate("document.querySelector('#inventory-scope').innerText"), /Toy variants owned: 1 of 1/);
    await evaluate("document.getElementById('inventory-status').value='missing'; document.getElementById('inventory-status').dispatchEvent(new Event('change',{bubbles:true}))");
    assert.match(await evaluate("document.querySelector('#inventory-result-count').textContent"), /^0 matching items/);
    assert.match(await evaluate("document.querySelector('#inventory-scope').innerText"), /Toy variants owned: 1 of 1/);
    passed('collection progress counts distinct variants across lists even with no matching rows');
    passed('independent toy ownership, wants, trade offers and multiple binder memberships persist on refresh');

    await navigate('/baku/collection/?kind=card&item=wiki-279791'); await readyCollection();
    await evaluate("(() => { const f=document.querySelector('form[data-form=quantities]'); f.elements.wanted.value='2'; f.elements.offered.value='2'; f.requestSubmit(); })()");
    await until(() => evaluate(`${sharedItem('card:wiki-279791')}?.offered === 2`), 'card offers saved');
    await navigate('/baku/bakugan_card_archive/?q=wiki-279791', "document.querySelectorAll('#card-grid .card-result').length === 1");
    assert.match(await evaluate("document.getElementById('collection-summary').textContent"), /Shared inventory/);
    await evaluate("document.querySelector('#card-grid .card-result').click()");
    await evaluate("(() => { const f=document.querySelector('#card-dialog .collection-edit'); f.querySelector('input').value='6'; f.requestSubmit(); })()");
    await until(() => evaluate(`${sharedItem('card:wiki-279791')}?.owned === 6`), 'card archive shared ownership saved');
    assert.deepEqual(await evaluate(`(() => {const i=${sharedItem('card:wiki-279791')};return [i.owned,i.wanted,i.offered]})()`), [6, 2, 2]);
    assert.equal(await evaluate(`${sharedItem('toy:toy-0001')}.owned`), 2);
    assert.equal(await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders.length`), 2);
    assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(legacyKey)})`), legacy);
    await evaluate("(() => { const f=document.querySelector('#card-dialog .collection-edit'); f.querySelector('input').value='1'; f.requestSubmit(); })()");
    await until(() => evaluate("document.querySelector('#card-dialog .collection-edit-note').textContent.includes('Offered quantity cannot exceed owned')"), 'card ownership cannot invalidate offers');
    assert.equal(await evaluate(`${sharedItem('card:wiki-279791')}.owned`), 6);
    passed('Card Archive adopts shared ownership without erasing toys, wants, offers, binders or legacy backup');

    await navigate('/baku/bakugan-archive/?item=toy-0001', "Boolean(document.querySelector('dialog')?.open)");
    assert.equal(await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').getAttribute('href')"), '/baku/collection/?kind=toy&item=toy-0001');
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()"); await readyCollection();
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"), '2');
    await evaluate('setTimeout(() => history.back(), 0)'); await until(() => evaluate("location.pathname === '/baku/bakugan-archive/' && Boolean(document.querySelector('dialog')?.open)"), 'Back restores exact toy variant');
    passed('exact toy variant handoff and Back navigation preserve shared quantities');

    await navigate('/baku/collection/?kind=toy&item=toy-0001'); await readyCollection();
    const beforeImport = await evaluate(`localStorage.getItem(${JSON.stringify(sharedKey)})`);
    await evaluate(`(() => { const data=JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})); const item=data.items.find(v=>v.key==='toy:toy-0001'); item.owned=1;item.wanted=4;item.offered=0; const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(data)],'synthetic.json',{type:'application/json'}));const input=document.getElementById('inventory-import-file');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await until(() => evaluate("Boolean(document.querySelector('dialog[open] #inventory-import-heading'))"), 'backup preview');
    assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(sharedKey)})`), beforeImport);
    await evaluate("document.querySelector('[data-action=confirm-import]').click()");
    await until(() => evaluate(`${sharedItem('toy:toy-0001')}?.wanted === 4`), 'maximum merge applied');
    assert.deepEqual(await evaluate(`(() => {const i=${sharedItem('toy:toy-0001')};return [i.owned,i.wanted,i.offered,i.notes]})()`), [2, 4, 1, 'Private fixture note']);
    passed('backup preview does not mutate inventory; confirmed merge uses maximum quantities');

    await navigate('/baku/collection/'); await readyCollection();
    const selectionCount = () => evaluate("document.querySelector('.inventory-selection-count').textContent");
    await evaluate("document.querySelector('[data-action=select-page]').click()");
    assert.match(await selectionCount(), /^24 selected/);
    await evaluate("document.querySelector('[data-action=next]').click()");
    assert.match(await selectionCount(), /^24 selected/);
    await evaluate("document.querySelector('[data-action=select-page]').click()");
    assert.match(await selectionCount(), /^48 selected/);
    await evaluate("document.querySelector('[data-action=select-all]').click()");
    assert.ok(await evaluate("(() => {const m=document.querySelector('.inventory-selection-count').textContent.match(/([\\d,]+) selected of ([\\d,]+)/); return m[1]===m[2] && Number(m[1].replaceAll(',',''))>48})()"));
    await evaluate("document.getElementById('inventory-view').value='gallery';document.getElementById('inventory-view').dispatchEvent(new Event('change',{bubbles:true}))");
    assert.ok(await evaluate("[...document.querySelectorAll('[data-select-key]')].every(input=>input.checked)"));
    await evaluate("document.getElementById('inventory-status').value='owned';document.getElementById('inventory-status').dispatchEvent(new Event('change',{bubbles:true}))");
    assert.match(await selectionCount(), /^0 selected of 3/);
    passed('bulk selection persists across pages and layouts, supports all matches, and resets on scope changes');

    const setBulk = (field, mode, amount) => evaluate(`(() => {const form=document.querySelector('form[data-form=bulk]');form.elements.operation.value=${JSON.stringify(field)};form.elements.operation.dispatchEvent(new Event('change',{bubbles:true}));form.elements.mode.value=${JSON.stringify(mode)};form.elements.amount.value=${JSON.stringify(String(amount))};form.requestSubmit()})()`);
    const rawInventory = () => evaluate(`localStorage.getItem(${JSON.stringify(sharedKey)})`);
    await evaluate("document.querySelector('[data-action=select-all]').click()");
    const beforeBulk = await rawInventory();
    await setBulk('owned', 'set', 0);
    assert.match(await evaluate("document.getElementById('inventory-notice').textContent"), /offered quantity cannot exceed owned/);
    assert.equal(await rawInventory(), beforeBulk);
    await setBulk('wanted', 'increase', 1);
    await until(() => evaluate("Boolean(document.querySelector('dialog[open] #bulk-preview-heading'))"), 'bulk preview shown');
    assert.match(await evaluate("document.querySelector('dialog[open]').textContent"), /3 of 3 selected items will change/);
    assert.equal(await rawInventory(), beforeBulk);
    await evaluate("document.querySelector('dialog[open] [data-action=cancel-bulk]').click()");
    assert.equal(await rawInventory(), beforeBulk);
    await setBulk('wanted', 'increase', 1);
    await evaluate(`(() => {const key=${JSON.stringify(sharedKey)}, oldValue=localStorage.getItem(key), changed=JSON.parse(oldValue);changed.revision++;const newValue=JSON.stringify(changed);localStorage.setItem(key,newValue);window.dispatchEvent(new StorageEvent('storage',{key,oldValue,newValue}));})()`);
    const updated = await rawInventory();
    await evaluate("document.querySelector('[data-action=confirm-bulk]').click()");
    assert.match(await evaluate("document.getElementById('inventory-notice').textContent"), /changed after the bulk preview/);
    assert.equal(await rawInventory(), updated);
    await setBulk('wanted', 'increase', 1);
    await evaluate(`(() => {const key=${JSON.stringify(sharedKey)},changed=JSON.parse(localStorage.getItem(key));changed.revision++;localStorage.setItem(key,JSON.stringify(changed));})()`);
    const intervening = await rawInventory();
    await evaluate("document.querySelector('[data-action=confirm-bulk]').click()");
    await until(() => evaluate("Boolean(document.querySelector('dialog[open] [role=alert]'))"), 'transaction conflict visible in preview');
    assert.match(await evaluate("document.querySelector('dialog[open] [role=alert]').textContent"), /changed in another tab/);
    assert.equal(await rawInventory(), intervening);
    await evaluate("document.querySelector('dialog[open] [data-action=cancel-bulk]').click()");
    await setBulk('wanted', 'increase', 1);
    await evaluate("document.querySelector('[data-action=confirm-bulk]').click()");
    await until(() => evaluate(`${sharedItem('toy:toy-0001')}?.wanted === 5 && !document.querySelector('dialog[open]')`), 'bulk quantity saved');
    assert.equal(await evaluate(`${sharedItem('card:wiki-279791')}.wanted`), 3);
    assert.equal(await evaluate(`${sharedItem('card:wiki-99999999')}.wanted`), 1);
    assert.equal(await evaluate(`${sharedItem('toy:toy-0001')}.notes`), 'Private fixture note');
    assert.match(await selectionCount(), /^0 selected/);
    passed('bulk preview is non-mutating, rejects excess offers and stale previews, and commits all selected changes together');

    await evaluate("document.querySelector('[data-action=select-all]').click()");
    await evaluate(`(() => {const f=document.querySelector('form[data-form=bulk]');f.elements.operation.value='add';f.elements.operation.dispatchEvent(new Event('change',{bubbles:true}));f.elements.binder.value=JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders[0].id;f.elements.binder.dispatchEvent(new Event('change',{bubbles:true}));f.requestSubmit()})()`);
    assert.match(await evaluate("document.querySelector('dialog[open]').textContent"), /2 of 3 selected items will change/);
    await evaluate("document.querySelector('[data-action=confirm-bulk]').click()");
    await until(() => evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders[0].entries.length === 3 && !document.querySelector('dialog[open]')`), 'bulk binder add saved');
    await evaluate("document.querySelector('.binder-cover [data-action=open-binder]').click()");
    assert.equal(await evaluate("document.querySelector('.inventory-results').dataset.view"), 'gallery');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.collection-manager .search-shell')).position"), 'static');
    assert.match(await evaluate("document.querySelector('.binder-cover[data-selected=true]').textContent"), /3 entries · 10 owned/);
    assert.equal(await evaluate("document.querySelector('.inventory-results article').dataset.key"), 'toy:toy-0001');
    await evaluate("document.querySelector('.inventory-results article [data-action=move-down]').click()");
    await until(() => evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders[0].entries[1] === 'toy:toy-0001' && document.querySelector('.inventory-results article:nth-child(2)').dataset.key === 'toy:toy-0001'`), 'gallery order persisted');
    await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-0001\"] [data-action=remove-member]').click()");
    await until(() => evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders[0].entries.length === 2`), 'gallery removal saved');
    assert.equal(await evaluate(`${sharedItem('toy:toy-0001')}.owned`), 2);
    assert.equal(await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sharedKey)})).binders[1].entries[0]`), 'toy:toy-0001');
    passed('visual binder covers, ordered gallery and bulk membership preserve inventory and other binders');

    await navigate('/baku/bakugan-archive/'); await readyCatalog();
    await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 800, deviceScaleFactor: 1, mobile: true });
    await call('Page.reload'); await readyCatalog();
    assert.equal(await evaluate("document.querySelector('.filter-details').open"), false);
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    assert.equal(await evaluate("getComputedStyle(document.documentElement).scrollBehavior"), 'auto');
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    assert.equal(await evaluate("matchMedia('(forced-colors: active)').matches"), true);
    await call('Emulation.setEmulatedMedia', { features: [] });
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const output = join(import.meta.dirname, '..', '..', 'test-results');
    await mkdir(output, { recursive: true });
    const screenshot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, 'toy-pilot-mobile.png'), Buffer.from(screenshot.data, 'base64'));
    await navigate('/baku/bakugan-archive/?item=toy-0043', "Boolean(document.querySelector('dialog')?.open)");
    assert.ok(await evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth + 1"));
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Shield \+ Shield/);
    await evaluate("document.querySelector('dialog a[href*=bakugan_card_archive]').scrollIntoView({ block: 'center' })");
    assert.ok(await evaluate("(() => { const rect = document.querySelector('dialog a[href*=bakugan_card_archive]').getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; })()"));
    const mobileProfile = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, 'toy-pilot-mobile-profile.png'), Buffer.from(mobileProfile.data, 'base64'));
    passed('320px profile dialog retains paired cores and readable card links without horizontal scrolling');
    await navigate('/baku/bakugan-archive/?item=toy-0742', "Boolean(document.querySelector('dialog')?.open)");
    assert.ok(await evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth + 1"));
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /Listed attribute wheelAquos \/ Subterra \/ Ventus/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"), /S\/S\/B2-TX mark/);
    passed('320px legacy detail preserves wheel and physical-mark text without horizontal scrolling');
    await navigate('/baku/collection/?kind=toy&item=toy-0001'); await readyCollection();
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"), '2');
    const collectionMobile = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, 'collection-mobile.png'), Buffer.from(collectionMobile.data, 'base64'));
    passed('320px shared collection layout and quantity editor remain usable');
    await evaluate("document.querySelector('.binder-cover [data-action=open-binder]').click()");
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    await evaluate("document.querySelector('[data-action=select-all]').click()");
    await setBulk('wanted', 'set', 2);
    assert.ok(await evaluate("document.querySelector('dialog[open]').scrollWidth <= document.querySelector('dialog[open]').clientWidth + 1"));
    const bulkMobile = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, 'collection-bulk-mobile.png'), Buffer.from(bulkMobile.data, 'base64'));
    await evaluate("document.querySelector('dialog[open] [data-action=cancel-bulk]').click()");
    passed('320px visual binder and bulk preview fit the viewport');
    await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('.binder-shelf').scrollIntoView({block:'center',behavior:'instant'});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    const binderDesktop = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, 'collection-binders-desktop.png'), Buffer.from(binderDesktop.data, 'base64'));
    await evaluate("document.querySelector('.inventory-results').scrollIntoView({block:'center',behavior:'instant'});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    const galleryDesktop = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, 'collection-gallery-desktop.png'), Buffer.from(galleryDesktop.data, 'base64'));
    await navigate('/baku/bakugan-archive/?item=toy-0742', "Boolean(document.querySelector('dialog')?.open)"); await readyCatalog();
    const desktop = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(output, 'toy-pilot-desktop.png'), Buffer.from(desktop.data, 'base64'));
    passed('320px layout, reduced motion, forced colors, desktop/mobile screenshots');

    // Account frontend fixture: all network responses are intercepted inside
    // the isolated browser profile. The real Worker is tested separately.
    await navigate('/baku/shared/');
    await until(() => evaluate("document.querySelector('#shared-list').textContent.includes('not configured yet')"), 'disabled share reader');
    assert.equal(await evaluate("document.querySelector('meta[name=robots]').content"), 'noindex,follow');
    assert.equal(await evaluate("document.querySelector('link[rel=canonical]').href"), 'https://donutcat.org/baku/shared/');
    assert.equal((await fetch(`${origin}/baku/collection/shared/`)).status, 404);
    passed('canonical static share route is noindex and safely disabled before service configuration');

    const alice = '11111111-1111-4111-8111-111111111111', bob = '22222222-2222-4222-8222-222222222222', shareId = '33333333-3333-4333-8333-333333333333';
    let signedIn = alice, loseReceipt = true, losePublicationReceipt = true, writes = [], publicationWrites = [], publications = new Map(), sessionCalls = 0, holdNextSession = false, releaseSession = null, sessionUnavailable = false, deletionRequests = 0;
    const heads = new Map([[alice,{revision:0,inventory:null}], [bob,{revision:1,inventory:{schemaVersion:2,revision:0,items:[{kind:'toy',id:'toy-b-private',key:'toy:toy-b-private',snapshot:{name:'BOB ONLY FIXTURE'},owned:1,wanted:0,offered:0,notes:'BOB PRIVATE NOTE'}],binders:[]}}]]);
    const receipts = new Map(), scopeEntries = (doc, scope) => {
        const byKey = new Map(doc.items.map(item => [item.key,item]));
        const source = scope.binderId ? doc.binders.find(binder=>binder.id===scope.binderId).entries.map(key=>byKey.get(key)) : doc.items;
        return source.filter(item=>item[scope.quantityField]>0).map(item=>({kind:item.kind,id:item.id,name:item.snapshot.name,...(item.snapshot.set ? {set:item.snapshot.set}:{}),...(item.snapshot.serial?{serial:item.snapshot.serial}:{}),quantity:item[scope.quantityField]}));
    };
    intercept = async ({ requestId, request }) => {
        const path = new URL(request.url).pathname;
        const respond = (value, responseCode=200) => call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}], body:Buffer.from(JSON.stringify(value)).toString('base64') });
        if(path.endsWith('/data/service-config.json'))return respond({schemaVersion:1,apiOrigin:origin,accessMode:'pilot'});
        if(path==='/v1/session'){
            if(sessionUnavailable){sessionCalls++;return respond({error:'UNAVAILABLE'},503);}
            sessionCalls++;const result=signedIn?{signedIn:true,accountId:signedIn}:{signedIn:false};
            if(holdNextSession){holdNextSession=false;await new Promise(resolve=>{releaseSession=resolve;});releaseSession=null;try{return await respond(result);}catch{return;}}
            return respond(result);
        }
        if(path.startsWith('/v1/shared/')){const p=publications.get(path.split('/').at(-1));return respond(p&&!p.revoked?p.view:null);}
        if(!signedIn)return respond({error:'AUTH_REQUIRED'},401);
        const asserted=Object.entries(request.headers).find(([key])=>key.toLowerCase()==='x-bakugan-account')?.[1];
        if(asserted!==signedIn)return respond({error:'ACCOUNT_CHANGED'},409);
        const head=heads.get(signedIn), body=request.postData?JSON.parse(request.postData):null;
        if(path==='/v1/inventory'&&request.method==='GET')return respond(head);
        if(path==='/v1/account/delete'&&request.method==='POST'){
            deletionRequests++;assert.deepEqual(body,{confirmation:'DELETE'});heads.delete(signedIn);signedIn=null;return respond({signedIn:false});
        }
        if(path==='/v1/inventory'&&request.method==='POST'){
            writes.push({account:signedIn,...structuredClone(body)});
            const prior=receipts.get(signedIn);if(prior?.id===body.mutationId)return respond({status:'replayed',revision:head.revision});
            if(body.expectedRevision!==head.revision)return respond({status:'conflict',revision:head.revision});
            const revision=head.revision+1;heads.set(signedIn,{revision,inventory:structuredClone(body.inventory)});receipts.set(signedIn,{id:body.mutationId});
            if(loseReceipt){loseReceipt=false;return respond({error:'UNAVAILABLE'},503);}
            return respond({status:'saved',revision});
        }
        if(path==='/v1/shares/preview')return body.expectedRevision===head.revision?respond({status:'preview',revision:head.revision,title:body.title,quantityField:body.quantityField,entries:scopeEntries(head.inventory,body)}):respond({status:'conflict',revision:head.revision});
        if(path==='/v1/shares'&&request.method==='POST'){
            publicationWrites.push(structuredClone(body));
            if(publicationWrites.length===2)return respond({error:'RATE_LIMITED'},429);
            const previous=publications.get(shareId);if(previous?.requestId===body.requestId)return respond({status:'replayed',id:shareId});
            if(body.expectedRevision!==head.revision)return respond({status:'conflict',revision:head.revision});
            const view={id:shareId,title:body.title,quantityField:body.quantityField,createdAt:'2026-11-26T00:00:00Z',entries:scopeEntries(head.inventory,body)};
            publications.set(shareId,{owner:signedIn,view,sourceRevision:head.revision,revoked:false,requestId:body.requestId});
            if(losePublicationReceipt){losePublicationReceipt=false;return respond({error:'UNAVAILABLE'},503);}
            return respond({status:'created',id:shareId});
        }
        if(path==='/v1/shares'&&request.method==='GET')return respond([...publications.values()].filter(p=>p.owner===signedIn&&!p.revoked).map(p=>({id:p.view.id,title:p.view.title,quantityField:p.view.quantityField,createdAt:p.view.createdAt,sourceRevision:p.sourceRevision,entryCount:p.view.entries.length})));
        if(path.endsWith('/revoke')){const p=publications.get(path.split('/')[3]);if(p?.owner===signedIn){p.revoked=true;return respond(true);}return respond(false);}
        if(path==='/v1/auth/logout'){signedIn=null;return respond({signedIn:false});}
        return respond({error:'NOT_FOUND'},404);
    };
    await call('Fetch.enable',{patterns:[{urlPattern:'*data/service-config.json*',requestStage:'Request'},{urlPattern:`${origin}/v1/*`,requestStage:'Request'}]});
    const accountButton = action => evaluate(`document.querySelector('.collection-account-panel [data-action=${JSON.stringify(action)}]')?.click()`);
    const accountText = () => evaluate("document.querySelector('.collection-account-panel').textContent");
    const readyAccount = async () => { await until(()=>evaluate("Boolean(document.querySelector('[aria-label=\"Account draft status\"]')) && !document.querySelector('.collection-workspace').hidden"),'account workspace visible'); await readyCollection(); };
    await navigate('/baku/collection/?kind=toy&item=toy-0001'); await readyCollection();
    const guestBefore = await rawInventory();
    await until(()=>evaluate("Boolean(document.querySelector('[data-action=open-account]'))"),'signed-in guest controls');
    assert.match(await accountText(),/invite-only pilot/);
    assert.equal(writes.length,0); assert.equal(heads.get(alice).revision,0);
    await accountButton('open-account'); await readyAccount();
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"),'0');
    await pause(1200);
    await evaluate("(() => {const input=document.querySelector('form[data-form=quantities] input[name=owned]');input.value='4';input.dispatchEvent(new Event('input',{bubbles:true}));input.scrollIntoView({block:'center',behavior:'instant'});input.focus({preventScroll:true});window.collectionFocusFixture={input,editor:document.querySelector('.collection-workspace'),y:scrollY,origin:performance.timeOrigin}})()");
    holdNextSession=true;await evaluate("window.dispatchEvent(new Event('focus'))");await until(()=>Boolean(releaseSession),'delayed focus session check');
    const focusUnchanged="(() => {const x=window.collectionFocusFixture;return x.editor===document.querySelector('.collection-workspace')&&!x.editor.hidden&&x.input===document.querySelector('form[data-form=quantities] input[name=owned]')&&x.input.value==='4'&&document.activeElement===x.input&&Math.abs(scrollY-x.y)<2&&performance.timeOrigin===x.origin})()";
    assert.equal(await evaluate(focusUnchanged),true,'Focus revalidation must not collapse or replace an active editor');
    releaseSession();await until(()=>releaseSession===null,'focus session reply');await pause(150);assert.equal(await evaluate(focusUnchanged),true,'Same-account reply preserves the editor, draft, focus and scroll position');
    const priorViewport=await evaluate('Math.round(scrollY)');assert.ok(priorViewport>128);
    // A top reset on return to the same document, without a reload or UI remount.
    await evaluate("window.dispatchEvent(new Event('blur'));window.scrollTo({top:0,behavior:'instant'});window.dispatchEvent(new Event('focus'))");
    await until(()=>evaluate("document.querySelector('[data-collection-recovery]').dataset.scrollRecovered==='true'"),'focus top reset recovered');
    await pause(100);
    assert.ok(Math.abs(await evaluate('scrollY')-priorViewport)<40,`previous viewport restored: expected ${priorViewport}, actual ${await evaluate('scrollY')}`);
    assert.equal(await evaluate("window.collectionFocusFixture.input===document.querySelector('form[data-form=quantities] input[name=owned]')&&window.collectionFocusFixture.input.value==='4'&&performance.timeOrigin===window.collectionFocusFixture.origin"),true);
    await evaluate("window.dispatchEvent(new Event('blur'));window.scrollTo({top:0,behavior:'instant'});window.dispatchEvent(new WheelEvent('wheel',{deltaY:-100}));window.dispatchEvent(new Event('focus'))");
    await pause(500);assert.equal(await evaluate('scrollY'),0,'intentional scroll cancels viewport recovery');
    await evaluate(`window.scrollTo({top:${priorViewport},behavior:'instant'})`);
    passed('idle-style top reset is recovered within the existing document, and intentional scrolling is not overridden');
    const backgroundTab=await call('Target.createTarget',{url:'about:blank'});
    try {
        await evaluate("window.collectionVisibilityFixture={editor:document.querySelector('.collection-workspace'),panel:document.querySelector('.account-sync-state')}");
        await call('Target.activateTarget',{targetId:backgroundTab.targetId});
        await until(()=>evaluate('document.hidden'),'actual background tab visibility',4000);
        assert.equal(await evaluate("!window.collectionVisibilityFixture.editor.hidden&&!window.collectionVisibilityFixture.editor.inert"),true,'Routine backgrounding must not hide the editor');
        holdNextSession=true;
        await call('Page.bringToFront');
        await until(()=>Boolean(releaseSession),'delayed foreground session verification');
        assert.equal(await evaluate("!document.hidden&&!window.collectionVisibilityFixture.editor.hidden&&!window.collectionVisibilityFixture.editor.inert&&window.collectionVisibilityFixture.panel===document.querySelector('.account-sync-state')"),true,'No blank screen or account panel replacement while checking the same session');
        releaseSession();await until(()=>releaseSession===null,'foreground session reply');await pause(150);
        assert.equal(await evaluate("!window.collectionVisibilityFixture.editor.hidden&&window.collectionVisibilityFixture.panel===document.querySelector('.account-sync-state')"),true,'Same-account response leaves DOM intact');
        await until(()=>evaluate(`Math.abs(scrollY-${priorViewport})<80`),'actual tab return retained viewport');
        assert.equal(await evaluate("window.collectionFocusFixture.input===document.querySelector('form[data-form=quantities] input[name=owned]')&&window.collectionFocusFixture.input.value==='4'&&performance.timeOrigin===window.collectionFocusFixture.origin"),true);
        passed('actual browser background/foreground transition retains the account document and viewport without hiding or rebuilding during a delayed session check');
    } finally {await call('Target.closeTarget',{targetId:backgroundTab.targetId});await call('Page.bringToFront');}
    await pause(1200);sessionUnavailable=true;await evaluate("window.dispatchEvent(new Event('focus'))");
    await until(()=>evaluate("document.querySelector('.collection-workspace').hidden&&document.querySelector('.collection-workspace').inert&&Boolean(document.querySelector('[data-action=check-session]:not([disabled])'))"),'failed session check hides private workspace');
    sessionUnavailable=false;await accountButton('check-session');await readyAccount();assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"),'4');
    passed('failed session verification hides private content, and a successful retry recovers the unchanged form');
    await accountButton('discard-forms');await readyAccount();assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"),'0');
    passed('slow same-account focus revalidation does not refresh, hide, scroll or lose unsaved collection input');
    await accountButton('copy-guest'); assert.match(await evaluate("document.querySelector('dialog[open]').textContent"),/Guest: .* Account draft:/);
    assert.equal(writes.length,0); await accountButton('confirm-account-dialog'); await readyAccount();
    assert.match(await accountText(),/Unsynced account draft/); assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"),'2');
    assert.equal(await rawInventory(),guestBefore); assert.equal(writes.length,0);
    await evaluate("(() => {window.inventoryMessages=[];window.inventoryMessageChannel=new BroadcastChannel('bakugan-suite.account.v1');window.inventoryMessageChannel.onmessage=e=>window.inventoryMessages.push(e.data)})()");
    await accountButton('sync'); await until(()=>evaluate("document.querySelector('.collection-account-panel').textContent.includes('save result is uncertain')"),'uncertain account receipt');
    assert.equal(writes.length,1); assert.equal(heads.get(alice).revision,1);
    assert.deepEqual(await evaluate('window.inventoryMessages'),[]);
    await accountButton('sync'); await until(()=>evaluate("document.querySelector('.account-sync-state')?.textContent.includes('server revision 1')"),'replayed account receipt');
    await until(()=>evaluate("window.inventoryMessages.includes('inventory-saved')"),'confirmed inventory notification');
    await evaluate('window.inventoryMessageChannel.close()');
    assert.deepEqual(writes[0],writes[1]); assert.equal(await rawInventory(),guestBefore);
    passed('sign-in never uploads guest data; explicit adoption and exact sync retry preserve the independent guest inventory');

    const accountDocumentOrigin=await evaluate('performance.timeOrigin');
    await evaluate("(() => {const f=document.querySelector('form[data-form=quantities]');f.elements.owned.value='3';f.querySelector('button[type=submit]').click()})()");
    await until(()=>evaluate("document.querySelector('.account-sync-state')?.textContent.includes('Unsynced')"),'account edit draft');
    assert.equal(await evaluate('performance.timeOrigin'),accountDocumentOrigin,'Native Save button must not navigate the document');
    const incoming=structuredClone(heads.get(alice));incoming.revision++;incoming.inventory.items.find(item=>item.key==='toy:toy-0001').owned=6;incoming.inventory.items.find(item=>item.key==='toy:toy-0001').notes='ALICE PRIVATE ONLY';heads.set(alice,incoming);
    await accountButton('sync');await until(()=>evaluate("Boolean(document.querySelector('[data-action=resolve-conflict]'))"),'conflict loaded');
    await accountButton('resolve-conflict');assert.match(await evaluate("document.querySelector('dialog[open]').textContent"),/Remote revision 2/);
    await evaluate("(() => {const s=document.querySelector('dialog[open] select');s.value='merge';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
    await accountButton('confirm-account-dialog');await readyAccount();
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"),'6');assert.equal(heads.get(alice).revision,2);
    await accountButton('sync');await until(()=>evaluate("document.querySelector('.account-sync-state')?.textContent.includes('server revision 3')"),'resolved account synced');
    assert.equal(heads.get(alice).inventory.items.find(item=>item.key==='toy:toy-0001').notes,'ALICE PRIVATE ONLY');assert.equal(await rawInventory(),guestBefore);
    passed('conflict retains the account draft and explicit maximum-merge preview does not auto-overwrite the remote version');

    // A genuine document reload models browser tab discard, with the browser's
    // discard flag injected only in this isolated test document.
    await evaluate("(() => {const view=document.getElementById('inventory-view');view.value='list';view.dispatchEvent(new Event('change',{bubbles:true}));const filter=document.getElementById('inventory-status');filter.value='owned';filter.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('form[data-form=quantities]').scrollIntoView({block:'center',behavior:'instant'});})()");
    await until(()=>evaluate("history.state?.collectionResume?.y>0"),'account resume scroll saved');
    const resumeBefore=await evaluate('history.state.collectionResume'),reloadOrigin=await evaluate('performance.timeOrigin');
    assert.deepEqual(Object.keys(resumeBefore).sort(),['tag','unsynced','y']);assert.equal(resumeBefore.unsynced,false);assert.doesNotMatch(JSON.stringify(resumeBefore),new RegExp(alice));
    const discardFixture=await call('Page.addScriptToEvaluateOnNewDocument',{source:"Object.defineProperty(document,'wasDiscarded',{value:true,configurable:true});"});
    await call('Page.reload');await until(()=>evaluate(`performance.timeOrigin!==${reloadOrigin}`),'discarded document replaced');await readyAccount();
    await until(()=>evaluate("document.querySelector('[data-collection-recovery]')?.dataset.discarded==='true' && document.querySelector('.collection-account-panel').textContent.includes('Reopened your saved account')"),'discard detected and account resumed');
    await until(()=>evaluate(`Math.abs(scrollY-${resumeBefore.y})<20`),'saved scroll restored after catalog load');
    assert.equal(await evaluate("document.getElementById('inventory-view').value"),'list');assert.equal(await evaluate("document.getElementById('inventory-status').value"),'owned');
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"),'6');assert.equal(await rawInventory(),guestBefore);
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:discardFixture.identifier});
    passed('browser reload/discard restores the matching verified account, saved inventory, filters and scroll without caching private drafts');

    await evaluate("(() => {const f=document.querySelector('[data-account-form=share]');f.elements['share-field'].value='offered';f.elements['share-title'].value='Trade <img src=x onerror=alert(1)>';f.requestSubmit()})()");
    await until(()=>evaluate("document.querySelector('dialog[open] #account-dialog-title')?.textContent==='Preview unlisted publication'"),'server publication preview');
    assert.equal(publications.size,0);assert.match(await evaluate("document.querySelector('dialog[open]').textContent"),/Trade <img src=x/);
    await accountButton('confirm-account-dialog');await until(()=>evaluate("Boolean(document.querySelector('dialog[open] [data-publication-error]')) && !document.querySelector('dialog[open] [data-action=confirm-account-dialog]').disabled"),'uncertain share receipt visible');
    assert.equal(publications.size,1);
    await accountButton('confirm-account-dialog');await until(()=>evaluate("document.querySelector('dialog[open] [data-publication-error]')?.textContent.includes('Wait about a minute')&&!document.querySelector('dialog[open] [data-action=confirm-account-dialog]').disabled"),'rate-limited publication keeps pending receipt');
    await accountButton('confirm-account-dialog');await until(()=>evaluate("Boolean(document.querySelector('.account-share-link a'))"),'published link displayed');
    assert.deepEqual(publicationWrites[0],publicationWrites[1]);assert.deepEqual(publicationWrites[0],publicationWrites[2]);
    assert.equal(publications.size,1);assert.doesNotMatch(JSON.stringify(publications.get(shareId).view),/ALICE PRIVATE|Private fixture note/);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate("document.querySelector('.collection-account-panel').scrollIntoView({block:'start',behavior:'instant'})");
    const accountScreenshot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,'collection-account-desktop.png'),Buffer.from(accountScreenshot.data,'base64'));
    await evaluate("document.querySelector('.account-share-link a').click()");
    await until(()=>evaluate("location.pathname==='/baku/shared/' && document.querySelector('.shared-entry')"),'anonymous shared list read');
    assert.match(await evaluate("document.querySelector('[aria-label=\"Published list\"] h2').textContent"),/Trade <img src=x/);
    assert.equal(await evaluate("document.querySelectorAll('.shared-reader img[onerror]').length"),0);
    assert.doesNotMatch(await evaluate("document.querySelector('.shared-reader').textContent"),/ALICE PRIVATE|Private fixture note/);
    await until(()=>evaluate("Boolean(document.querySelector('.snapshot-share-panel textarea'))"),'published list Discord summary');
    const listDiscordSummary=await evaluate("document.querySelector('.snapshot-share-panel textarea').value");
    assert.match(listDiscordSummary,/Bakugan Trade list/);assert.ok(listDiscordSummary.endsWith(`${origin}/baku/shared/?id=${shareId}`));
    assert.ok(listDiscordSummary.length<=1900);assert.doesNotMatch(listDiscordSummary,/ALICE PRIVATE|Private fixture note|<img/);
    await evaluate("(() => {const f=document.querySelector('[aria-label=\"Open shared link\"]');f.elements.link.value='44444444-4444-4444-8444-444444444444';f.requestSubmit()})()");
    await until(()=>evaluate("document.querySelector('#shared-list').textContent.includes('List unavailable')"),'unknown share link recovery');
    assert.equal(await evaluate("Boolean(document.querySelector('.snapshot-share-panel'))"),false);
    await evaluate('setTimeout(() => history.back(), 0)');await until(()=>evaluate("Boolean(document.querySelector('.shared-entry'))"),'Back restores previous shared snapshot');
    await evaluate('history.forward()');await until(()=>evaluate("document.querySelector('#shared-list').textContent.includes('List unavailable')"),'Forward restores unavailable share');
    await evaluate('setTimeout(() => history.back(), 0)');await until(()=>evaluate("Boolean(document.querySelector('.shared-entry'))"),'Back restores valid snapshot again');
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('[aria-label=\"Published list\"]').scrollIntoView({block:'start',behavior:'instant'})");
    const sharedScreenshot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,'collection-shared-mobile.png'),Buffer.from(sharedScreenshot.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    passed('explicit share preview and publish produce a safe anonymous read-only list, including 320px layout');

    await navigate('/baku/collection/?kind=toy&item=toy-0001');await readyCollection();await until(()=>evaluate("Boolean(document.querySelector('[data-action=open-account]'))"),'account controls after navigation');
    await accountButton('open-account');await readyAccount();await accountButton('load-shares');await until(()=>evaluate("Boolean(document.querySelector('[data-action=revoke-share]'))"),'active share listed');
    await accountButton('revoke-share');await accountButton('confirm-account-dialog');await until(()=>publications.get(shareId).revoked,'share revoked');
    await until(()=>evaluate("!document.querySelector('dialog[open]')"),'revocation dialog closed');
    await navigate(`/baku/shared/?id=${shareId}`);await until(()=>evaluate("document.querySelector('#shared-list').textContent.includes('List unavailable')"),'revoked reader unavailable');
    assert.equal(await evaluate("Boolean(document.querySelector('.snapshot-share-panel'))"),false);
    passed('owner revocation removes the public snapshot from future reads');

    await navigate('/baku/collection/?kind=toy&item=toy-0001');await readyCollection();await until(()=>evaluate("Boolean(document.querySelector('[data-action=open-account]'))"),'account controls');await accountButton('open-account');await readyAccount();
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] textarea').value"),'ALICE PRIVATE ONLY');
    await pause(1200);holdNextSession=true;await evaluate("window.dispatchEvent(new Event('focus'))");await until(()=>Boolean(releaseSession),'old account session request in flight');
    const releaseOldSession=releaseSession;
    signedIn=bob;holdNextSession=true;await evaluate("(() => {const c=new BroadcastChannel('bakugan-suite.account.v1');c.postMessage('session-changed');c.close()})()");
    await until(()=>Boolean(releaseSession)&&releaseSession!==releaseOldSession,'new identity verification in flight');
    assert.equal(await evaluate("document.querySelector('.collection-workspace').hidden&&document.querySelector('.collection-workspace').inert"),true,'An explicit identity change still suspends private content immediately');
    releaseSession();
    await until(()=>evaluate("Boolean(document.querySelector('[aria-label=\"Local storage and migration\"]')) && Boolean(document.querySelector('[data-action=open-account]'))"),'account change resets guest workspace');
    releaseOldSession();await pause(150);
    assert.equal(await rawInventory(),guestBefore); assert.equal(await evaluate("[...document.querySelectorAll('textarea')].some(t=>t.value==='ALICE PRIVATE ONLY')"),false);
    await accountButton('open-account');await readyAccount();
    assert.equal(await evaluate("document.querySelector('form[data-form=quantities] input[name=owned]').value"),'0');
    await evaluate("(() => {const f=document.querySelector('form[data-form=quantities]');f.elements.owned.value='1';f.requestSubmit()})()");
    await until(()=>evaluate("document.querySelector('.account-sync-state')?.textContent.includes('Unsynced')"),'second account draft');
    const savedAlice=JSON.stringify(heads.get(alice));signedIn=alice;await accountButton('sync');
    await until(()=>evaluate("Boolean(document.querySelector('[aria-label=\"Local storage and migration\"]')) && Boolean(document.querySelector('[data-action=open-account]'))"),'stale account mutation rejected');
    assert.equal(JSON.stringify(heads.get(alice)),savedAlice);assert.equal(await rawInventory(),guestBefore);
    assert.ok(sessionCalls>2);
    await accountButton('open-account');await readyAccount();await until(()=>evaluate("Boolean(history.state?.collectionResume)"),'resume marker before changed account reload');
    signedIn=bob;const changedReloadOrigin=await evaluate('performance.timeOrigin');await call('Page.reload');await until(()=>evaluate(`performance.timeOrigin!==${changedReloadOrigin}`),'reload after account changed');
    await until(()=>evaluate("Boolean(document.querySelector('[aria-label=\"Local storage and migration\"]'))&&Boolean(document.querySelector('[data-action=open-account]'))&&!history.state?.collectionResume"),'different account does not auto resume');
    assert.equal(await evaluate("[...document.querySelectorAll('textarea')].some(t=>t.value==='ALICE PRIVATE ONLY')"),false);
    await accountButton('sign-out');await until(()=>evaluate("document.querySelector('.collection-account-panel').textContent.includes('Sign in with Discord')"),'signed out');
    passed('account switching and stale-session mutation assertions clear the prior private workspace without altering guest data');
    signedIn=bob;await navigate('/baku/collection/');await until(()=>evaluate("Boolean(document.querySelector('[data-action=export-saved-account]:not([disabled])'))"),'saved inventory backup available');
    await evaluate("(() => {const original=URL.createObjectURL; URL.createObjectURL=blob=>{window.testBackup=blob.text();return original.call(URL,blob)};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!this.download)click.call(this)}})()");
    await accountButton('export-saved-account');await until(()=>evaluate("Boolean(window.testBackup)"),'saved inventory download');
    const recoveredInventoryBackup=await evaluate('window.testBackup');
    assert.deepEqual(JSON.parse(recoveredInventoryBackup),heads.get(bob).inventory);
    await accountButton('delete-account');await until(()=>evaluate("Boolean(document.querySelector('dialog[open] input'))"),'delete confirmation');
    await accountButton('confirm-account-dialog');assert.equal(deletionRequests,0);
    await accountButton('close-account-dialog');assert.equal(deletionRequests,0);
    await accountButton('delete-account');await evaluate("document.querySelector('dialog[open] input').value='DELETE'");await accountButton('confirm-account-dialog');
    await until(()=>evaluate("document.querySelector('.collection-account-panel').textContent.includes('Online account deleted')"),'account deletion receipt');
    assert.equal(deletionRequests,1);assert.equal(heads.has(bob),false);assert.equal(JSON.stringify(heads.get(alice)),savedAlice);assert.equal(await rawInventory(),guestBefore);
    passed('saved inventory backup is private and import-compatible; explicit account deletion leaves guest data and the other account intact');
    await call('Fetch.disable');intercept=null;

    // Deckbuilder uses the actual pinned catalogs and the same isolated guest
    // inventory. The saved library is synthetic and exists only in this profile.
    await navigate('/bakugan/');await evaluate("document.querySelector('.hub-grid a[href=\"/baku/deckbuilder/\"]').click()");
    await until(()=>evaluate("location.pathname==='/baku/deckbuilder/' && document.querySelector('[aria-label=\"Catalog status\"]')?.textContent.includes('1,853 toy variants')"),'deckbuilder catalog loaded');
    assert.equal(await evaluate("document.querySelector('h1').textContent"),'Bakugan Deckbuilder');assert.equal(await evaluate("document.querySelector('meta[name=robots]').content"),'noindex,follow');
    const deckKey='bakugan-suite.decks.v1';const savedLibrary=()=>evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(deckKey)}))`);
    const activeDeck=async()=>{const lib=await savedLibrary();return lib?.decks.find(deck=>deck.id===lib.activeId);};
    const deckState=()=>evaluate("document.querySelector('.deck-check-status')?.dataset.state");
    const deckButton=action=>evaluate(`document.querySelector('#deckbuilder [data-action=${JSON.stringify(action)}]')?.click()`);
    const deckSave=async action=>{const before=(await savedLibrary())?.revision||0;await action();await until(async()=>((await savedLibrary())?.revision||0)>before,'deck autosave');await until(()=>evaluate("!document.querySelector('[data-form=create] button').disabled"),'deck save controls ready');};
    const createDeckUI=(title,profile)=>deckSave(()=>evaluate(`(() => {const f=document.querySelector('form[data-form=create]');f.elements.title.value=${JSON.stringify(title)};f.elements.format.value=${JSON.stringify(profile)};f.requestSubmit()})()`));
    const browseDeck=async zone=>evaluate(`(() => {const s=document.getElementById('deck-add-zone');s.value=${JSON.stringify(zone)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    async function addDeckItem(id) {
        const button = `document.querySelector('.deck-results button[data-id=${JSON.stringify(id)}]')`;
        await evaluate(`(() => {const q=document.getElementById('deck-search');q.value=${JSON.stringify(id)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
        await until(() => evaluate(`${button}?.disabled === false`), `available deck result for ${id}`);
        await deckSave(() => evaluate(`${button}.click()`));
    }
    await createDeckUI('G1 browser fixture','g1-nv-basic-v1');assert.deepEqual(await archiveTheme(),cardTheme);
    await browseDeck('team');for(const id of ['toy-0001','toy-0002','toy-0001'])await addDeckItem(id);
    await browseDeck('gate');for(const id of ['wiki-901','wiki-854','wiki-7905'])await addDeckItem(id);
    await browseDeck('ability');for(const id of ['wiki-866','wiki-293938','wiki-307937'])await addDeckItem(id);
    assert.equal(await deckState(),'checks-passed');assert.equal((await activeDeck()).team.length,3);assert.equal((await activeDeck()).cards.length,6);
    assert.match(await evaluate("document.querySelector('[aria-label=\"Deck analysis\"]').textContent"),/Gate card printed attribute bonuses/);assert.match(await evaluate("document.querySelector('[aria-label=\"Collection comparison\"]').textContent"),/Exact printing and variant quantities/);
    assert.equal(await rawInventory(),guestBefore);
    await deckSave(()=>evaluate("document.querySelector('[data-action=increase-card][data-id=\"wiki-901\"]').click()"));assert.equal(await deckState(),'incomplete');assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/1 Gold frame/);
    await deckSave(()=>evaluate("document.querySelector('[data-action=decrease-card][data-id=\"wiki-901\"]').click()"));assert.equal(await deckState(),'checks-passed');
    await call('Page.reload');await until(()=>evaluate("document.querySelector('[aria-label=\"Catalog status\"]')?.textContent.includes('1,853 toy variants') && document.querySelector('.deck-check-status')"),'G1 saved reload');assert.equal(await deckState(),'checks-passed');
    passed('G1 draft saves exact physical variants and frame zones, checks Gate/Ability colors, restores on refresh and never writes inventory');
    await browseDeck('team');
    for(const id of ['toy-1718','toy-1726','toy-1728']){
      await evaluate(`(() => {const q=document.getElementById('deck-search');q.value=${JSON.stringify(id)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      assert.match(await evaluate("document.querySelector('.deck-results').textContent"), /G1 special-form variant/);
      assert.equal(await evaluate("document.querySelectorAll('.deck-results button[data-id]').length"),0);
    }
    assert.equal(await deckState(),'checks-passed');
    passed('G1 special-form searches explain excluded team choices without altering the draft');
    await deckSave(()=>evaluate("document.querySelector('[data-action=remove-team][data-index=\"2\"]').click()"));
    await addDeckItem('toy-1775');assert.equal(await deckState(),'unverified');
    assert.match(await evaluate("document.querySelector('.deck-issues').textContent"), /shell attribute is not a confirmed fixed battle attribute/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('.deck-boost-table tbody tr')).every(row=>row.lastElementChild.textContent==='Unknown')"));
    await deckSave(()=>evaluate("document.querySelector('[data-action=remove-team][data-index=\"2\"]').click()"));
    await addDeckItem('toy-0001');assert.equal(await deckState(),'checks-passed');
    passed('attribute wheel draft preserves identity and keeps Gate boosts unknown');

    await createDeckUI('G2 browser fixture','g2-bp-tcg-v1');await browseDeck('team');for(const id of ['toy-0019','toy-0020','toy-0043'])await addDeckItem(id);
    const searchTeam=async query=>evaluate(`(() => {const q=document.getElementById('deck-search');q.value=${JSON.stringify(query)};q.dispatchEvent(new Event('input',{bubbles:true}));return document.querySelector('.deck-results').textContent})()`);
    const beforeCoverageSearch=await savedLibrary();const tretorous=await searchTeam('Tretorous');assert.match(tretorous,/19 matching toy variant\(s\) exist in the Toy Archive outside this format/);assert.match(tretorous,/Armored Alliance/);
    for(const query of ['Warrior Whale','Serpillious']){const outside=await searchTeam(query);assert.match(outside,/matching toy variant\(s\) exist in the Toy Archive outside this format/);assert.match(outside,/All seasons/);}const missing=await searchTeam('Nova Pharol');assert.match(missing,/matching G2 Character printing\(s\)/);assert.match(missing,/no matching physical toy variant is cataloged yet/);
    assert.deepEqual(await savedLibrary(),beforeCoverageSearch);
    passed('Team searches distinguish later format exclusions from actual physical catalog gaps without changing the draft');
    assert.match(await evaluate("document.querySelector('[aria-label=Team]').textContent"),/Shield \+ Shield/);
    await deckSave(()=>deckButton('auto-cores'));assert.deepEqual((await activeDeck()).cores,{Fist:2,'Flaming Fist':1,Shield:3,'Magic Shield':0,Helix:0});
    await browseDeck('deck');await addDeckItem('wiki-279263');
    await deckSave(()=>evaluate("(() => {const f=document.querySelector('form[data-form=quantity][data-id=\"wiki-279263\"]');f.elements.quantity.value='4';f.requestSubmit()})()"));assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/above the three-copy limit/);
    await addDeckItem('wiki-286601');assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/shares no faction with the selected team/);
    assert.equal(await rawInventory(),guestBefore);
    passed('G2 exact Character profiles preserve repeated cores, auto-fill the matching multiset and flag copy/faction violations');

    const validG2=await activeDeck();validG2.id='deck-import-fixture';validG2.title='G2 imported 40-card fixture';
    const ids=['wiki-282358','wiki-282359','wiki-282397','wiki-279662','wiki-279663','wiki-282360','wiki-279622','wiki-279623','wiki-279624','wiki-279625','wiki-279626','wiki-282361','wiki-279366','wiki-282398'];
    const sourceCards=JSON.parse(await readFile(join(root,'baku','bakugan_card_archive','data','cards.json'),'utf8')).cards;
    validG2.cards=ids.map((id,index)=>({zone:'deck',id,name:sourceCards.find(card=>card.id===id).name,quantity:index===13?1:3}));
    const beforeDeckImport=await savedLibrary();await evaluate(`(() => {const t=new DataTransfer();t.items.add(new File([${JSON.stringify(JSON.stringify({schemaVersion:1,deck:validG2}))}],'fixture.json',{type:'application/json'}));const input=document.getElementById('deck-import-file');input.files=t.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await until(()=>evaluate("document.querySelector('dialog[open] #deck-dialog-title')?.textContent==='Preview deck import'"),'deck import preview');assert.deepEqual(await savedLibrary(),beforeDeckImport);
    await deckSave(()=>deckButton('confirm-dialog'));await until(()=>evaluate("!document.querySelector('dialog[open]')"),'import closed');assert.equal(await deckState(),'checks-passed');assert.equal((await activeDeck()).cards.reduce((n,c)=>n+c.quantity,0),40);assert.equal((await savedLibrary()).decks.length,3);
    assert.match(await evaluate("document.querySelector('[aria-label=\"Deck analysis\"]').textContent"),/Energy curve/);
    await evaluate("document.querySelector('[aria-label=\"Team\"]').scrollIntoView({block:'start',behavior:'instant'})");
    const deckDesktop=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,'deckbuilder-g2-desktop.png'),Buffer.from(deckDesktop.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('[aria-label=\"BakuCores\"]').scrollIntoView({block:'start',behavior:'instant'})");const deckMobile=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,'deckbuilder-g2-mobile.png'),Buffer.from(deckMobile.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    const beforeSwitch=await activeDeck();await evaluate("(() => {const f=document.querySelector('form[data-form=format]');f.elements.format.value='g1-nv-basic-v1';f.requestSubmit()})()");assert.match(await evaluate("document.querySelector('dialog[open]').textContent"),/All team members, cards and core selections are retained/);
    await deckSave(()=>deckButton('confirm-dialog'));assert.equal((await activeDeck()).formatId,'g1-nv-basic-v1');assert.deepEqual((await activeDeck()).cards,beforeSwitch.cards);assert.deepEqual((await activeDeck()).team,beforeSwitch.team);assert.deepEqual((await activeDeck()).cores,beforeSwitch.cores);assert.equal(await deckState(),'incomplete');
    assert.equal(await rawInventory(),guestBefore);
    passed('40-card G2 draft import checks pass, energy curve and 320px layout work, format switch preserves incompatible entries');
    await createDeckUI('G1 Big Game browser fixture','g1-nv-big-game-v1');
    await browseDeck('team');for(const id of ['toy-0001','toy-0002','toy-0001','toy-0002','toy-0001','toy-0002'])await addDeckItem(id);
    await browseDeck('gate');for(const id of ['wiki-901','wiki-854','wiki-7905','wiki-916','wiki-1614','wiki-8055'])await addDeckItem(id);
    await browseDeck('ability');for(const id of ['wiki-866','wiki-293938','wiki-307937','wiki-844','wiki-889','wiki-860'])await addDeckItem(id);
    assert.equal(await deckState(),'checks-passed');assert.equal(await evaluate("document.querySelectorAll('.deck-boost-table thead th').length"),7);
    await deckSave(()=>evaluate("document.querySelector('[data-action=increase-card][data-id=\"wiki-901\"]').click()"));assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/Big Game requires unique cards/);
    await deckSave(()=>evaluate("document.querySelector('[data-action=decrease-card][data-id=\"wiki-901\"]').click()"));assert.equal(await deckState(),'checks-passed');
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('[aria-label=\"Deck analysis\"]').scrollIntoView({block:'start',behavior:'instant'})");const bigMobile=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,'deckbuilder-big-game-mobile.png'),Buffer.from(bigMobile.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    passed('Big Game six-toy, twelve-card deck verifies frame counts and duplicate rules, with a scrollable mobile boost table');
    await createDeckUI('G2 expanded browser fixture','g2-bp-aa-tcg-v1');await browseDeck('team');for(const id of ['toy-0057','toy-0020','toy-0043'])await addDeckItem(id);
    assert.match(await searchTeam('Tretorous'),/Tretorous/);assert.equal(await evaluate("document.querySelectorAll('.deck-results [data-action=add-toy]').length"),8);
    await deckSave(()=>deckButton('auto-cores'));assert.deepEqual((await activeDeck()).cores,{Fist:3,'Flaming Fist':0,Shield:3,'Magic Shield':0,Helix:0});
    await browseDeck('deck');await addDeckItem('wiki-291286');assert.match(await evaluate("document.querySelector('[aria-label=\"Deck analysis\"]').textContent"),/1Baku-Gear Card/);
    assert.ok(!(await evaluate("document.querySelector('.deck-issues').textContent")).includes('shares no faction'));
    assert.equal(await rawInventory(),guestBefore);
    passed('Expanded G2 pool browses reviewed Armored Alliance toys and Gear, matches cores and shows role counts');
    await createDeckUI('G2 later-season fixture','g2-all-seasons-single-faction-v1');await browseDeck('team');
    for(const [query,count] of [['Warrior Whale',9],['Serpillious',6],['Tretorous',12]]){assert.match(await searchTeam(query),new RegExp(query));assert.equal(await evaluate("document.querySelectorAll('.deck-results [data-action=add-toy]').length"),count);}
    for(const id of ['toy-1099','toy-1101','toy-1109'])await addDeckItem(id);
    assert.deepEqual((await activeDeck()).team.map(entry=>entry.cardId),['wiki-304160','wiki-300559','wiki-305297']);
    await deckSave(()=>deckButton('auto-cores'));assert.deepEqual((await activeDeck()).cores,{Fist:2,'Flaming Fist':1,Shield:2,'Magic Shield':1,Helix:0});
    await addDeckItem('toy-1096');assert.equal((await activeDeck()).team.at(-1).profileId,null);
    await deckSave(()=>evaluate("(() => {const s=document.querySelector('[data-team-index=\"3\"]');s.value='profile-1090|wiki-302480';s.dispatchEvent(new Event('change',{bubbles:true}))})()"));assert.equal((await activeDeck()).team.at(-1).cardId,'wiki-302480');
    assert.match(await evaluate("document.querySelector('[aria-label=Team]').textContent"),/400 B · 5 damage/);assert.equal(await rawInventory(),guestBefore);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    passed('All-season G2 profile finds all three reported Bakugan and supports explicit alternate package Character choices');
    await createDeckUI('G2 Legends browser fixture','g2-all-seasons-single-faction-v1');await browseDeck('team');
    assert.equal(await evaluate("document.querySelector('#deck-series option[value=Legends]')?.textContent"),'Legends');
    for(const id of ['toy-1216','toy-1246','toy-1101'])await addDeckItem(id);
    assert.deepEqual((await activeDeck()).team.map(entry=>entry.cardId),['wiki-304622','wiki-305214','wiki-300559']);
    await deckSave(()=>deckButton('auto-cores'));assert.deepEqual((await activeDeck()).cores,{Fist:0,'Flaming Fist':3,Shield:0,'Magic Shield':1,Helix:2});
    const beforeFusionSearch=await savedLibrary();assert.match(await searchTeam('Dragonoid x Tretorous'),/7 matching Fusion variant\(s\).*this format excludes Fusion/);
    assert.equal(await evaluate("document.querySelectorAll('.deck-results [data-action=add-toy]').length"),0);assert.deepEqual(await savedLibrary(),beforeFusionSearch);assert.equal(await rawInventory(),guestBefore);
    passed('Legends Character pairs and exact core symbols are usable; Fusion toys explain their unsupported deck scope without changing drafts');


    for(const query of ['Dark Sledge','Stardox','Siphon']){assert.match(await searchTeam(query),/physical support piece\(s\).*not ordinary team slots/);assert.equal(await evaluate("document.querySelectorAll('.deck-results [data-action=add-toy]').length"),0);}
    assert.deepEqual(await savedLibrary(),beforeFusionSearch);assert.equal(await rawInventory(),guestBefore);
    passed('Physical Gear, Geogan and Nanogan are not ordinary team choices');


    await createDeckUI('G2 Fusion browser fixture','g2-all-seasons-fusion-v1');await browseDeck('team');
    for(const id of ['toy-1300','toy-0019','toy-0025'])await addDeckItem(id);
    assert.equal((await activeDeck()).team[0].cardId,'wiki-293557');
    assert.match(await evaluate("document.querySelector('[aria-label=Team]').textContent"),/Unfused starting faction: Pyrus.*Fused: Pyrus \/ Darkus.*1000 B/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('[aria-label=Team] a')).some(a=>a.textContent==='View fused Character face'&&a.href.includes('wiki-293556'))"));
    await deckSave(()=>deckButton('auto-cores'));assert.deepEqual((await activeDeck()).cores,{Fist:1,'Flaming Fist':3,Shield:0,'Magic Shield':2,Helix:0});
    await browseDeck('deck');await addDeckItem('wiki-303615');assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/requires starting team faction\(s\): Darkus/);
    await deckSave(()=>evaluate("document.querySelector('[data-action=remove-team][data-index=\"2\"]').click()"));await browseDeck('team');await addDeckItem('toy-0023');
    assert.doesNotMatch(await evaluate("document.querySelector('.deck-issues').textContent"),/requires starting team faction/);
    await deckSave(()=>deckButton('auto-cores'));assert.equal((await activeDeck()).cores.Shield,1);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await call('Page.reload');await until(()=>evaluate("document.querySelector('[aria-label=Team]')?.textContent.includes('Unfused starting faction: Pyrus')"),'Fusion draft reload');
    assert.equal(await rawInventory(),guestBefore);passed('Fusion profile saves front/back selection and starting cores, checks both factions, reloads and fits 320px');

    for(const faction of ['Pyrus','Darkus']){await navigate(`/baku/bakugan-archive/?series=Legends&faction=${faction}&q=Dragonoid+x+Tretorous&view=variants`);await readyCatalog();assert.ok(await evaluate("Boolean(document.querySelector('[data-item=toy-1351]'))"));}
    await evaluate("document.querySelector('[data-item=toy-1351]').click()");assert.match(await evaluate("document.querySelector('dialog').textContent"),/Physical Fusion factionsPyrus \/ Darkus/);assert.match(await evaluate("document.querySelector('dialog').textContent"),/Both faces matched to the captured source row/);assert.match(await evaluate("document.querySelector('dialog').textContent"),/Starting factionPyrus/);assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.href.includes('wiki-304074'))&&Array.from(document.querySelectorAll('dialog a')).some(a=>a.href.includes('wiki-304075'))"));
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));assert.ok(await evaluate("document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1"));
    await evaluate("document.querySelector('dialog a[href*=\"/baku/collection/\"]').click()");await readyCollection();assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1351\"]').textContent"),/Pyrus \/ Darkus.*Fusion/);assert.equal(await rawInventory(),guestBefore);
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    passed('Fusion physical variants match either faction, open their exact source and collection entry, retain both symbols, and fit 320px');

    for(const [query,id,kind] of [['Stardox','toy-1483','Geogan'],['Siphon','toy-1524','Nanogan']]){
        await navigate('/baku/bakugan-archive/?kind='+kind+'&q='+query+'&view=variants');await readyCatalog();assert.ok(await evaluate("Boolean(document.querySelector('[data-item="+id+"]'))"));
    }
    await navigate('/baku/bakugan-archive/?kind=Baku-Gear&faction=Aurelus&q=Aurelian+Accelerator&view=variants');await readyCatalog();
    assert.equal(await evaluate("document.querySelector('#toy-kind').value"),'Baku-Gear');
    await evaluate("document.querySelector('[data-item=toy-1441]').click()");
    assert.match(await evaluate("document.querySelector('dialog').textContent"),/Physical Gear factionsPyrus \/ Aurelus/);
    assert.match(await evaluate("document.querySelector('dialog').textContent"),/Physical Baku-Gear accessory/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(link=>link.textContent==='Package evidence'&&link.href.includes('oldid='))"));
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));assert.ok(await evaluate("document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1"));
    await evaluate("Array.from(document.querySelectorAll('dialog a')).find(link=>link.href.includes('/baku/collection/')).click()");await readyCollection();
    assert.match(await evaluate("document.querySelector('.inventory-results article[data-key=\"toy:toy-1441\"]').textContent"),/Pyrus \/ Aurelus.*Baku-Gear/);assert.equal(await rawInventory(),guestBefore);
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    passed('Support type filters, exact Gear factions, captured package evidence and collection handoff work at 320px');


    await navigate('/baku/deckbuilder/');await until(()=>evaluate("document.querySelector('[aria-label=\"Catalog status\"]')?.textContent.includes('1,853 toy variants')"),'manual Character catalog loaded');
    await createDeckUI('Manual Character browser fixture','g2-all-seasons-fusion-v1');await browseDeck('team');
    const filterPairing = value => evaluate(`(() => {
        const select = document.querySelector('#deck-pairing');
        select.value = ${JSON.stringify(value)};
        select.dispatchEvent(new Event('change', {bubbles:true}));
        return document.querySelectorAll('.deck-results [data-action=add-toy]').length;
    })()`);
    await searchTeam('toy-1206');
    assert.equal(await filterPairing('verified'), 0);
    assert.equal(await filterPairing('manual'), 1);
    await evaluate("document.querySelector('.deck-results details summary').click()");
    assert.match(await evaluate("document.querySelector('.deck-results details[open] a').href"), /wiki-301882/);
    await searchTeam('toy-1016');
    assert.equal(await filterPairing('none'), 1);
    await filterPairing('');
    assert.equal((await activeDeck()).team.length, 0);
    passed('pairing filters and Character preview leave the team unchanged');
    for(const id of ['toy-0019','toy-0020','toy-1206'])await addDeckItem(id);
    assert.equal((await activeDeck()).team[2].cardId,null);
    const charSelect="document.querySelector('[data-team-index=\"2\"]')";
    assert.equal(await evaluate(charSelect+'.disabled'),false);assert.match(await evaluate(charSelect+'.textContent'),/Manual review: Platinum Warrior Whale/);
    await deckSave(()=>evaluate("(() => {const s="+charSelect+";s.value='manual-wiki-301882|wiki-301882';s.dispatchEvent(new Event('change',{bubbles:true}))})()"));
    assert.equal((await activeDeck()).team[2].profileId,'manual-wiki-301882');assert.doesNotMatch(await evaluate(charSelect+'.textContent'),/wiki-302730/);assert.match(await evaluate("document.querySelector('[aria-label=Team]').textContent"),/1000 B.*1 damage.*Flaming Fist \+ Shield/);
    assert.match(await evaluate("document.querySelector('[aria-label=Team]').textContent"),/Manually selected Character.*not archive-verified/);
    await deckSave(()=>deckButton('auto-cores'));assert.equal((await activeDeck()).cores['Flaming Fist'],2);
    assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/team.character-review/);
    await call('Page.reload');await until(()=>evaluate(charSelect+"?.value==='manual-wiki-301882|wiki-301882'"),'manual Character restored on reload');
    await browseDeck('team');await addDeckItem('toy-1016');
    assert.equal(await evaluate("document.querySelector('[data-team-index=\"3\"]').disabled"),true);
    assert.match(await evaluate("document.querySelector('[aria-label=Team]').textContent"),/No verified pairing or matching candidate/);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert.equal(await rawInventory(),guestBefore);await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    passed('Diamond Platinum Warrior Whale offers the correct EV Character, preserves manual selection and cores, restores on reload and explains absent candidates');


    await createDeckUI('G2 support browser fixture','g2-all-seasons-support-v1');await browseDeck('team');
    for(const id of ['toy-0019','toy-0020','toy-0043'])await addDeckItem(id);await deckSave(()=>deckButton('auto-cores'));
    await browseDeck('deck');await addDeckItem('wiki-294853');
    assert.equal((await activeDeck()).cards.find(x=>x.id==='wiki-294853').supportToyId,'toy-1480');
    const geoSelect="document.querySelector('[data-support-id=wiki-294853]')";
    assert.match(await evaluate(geoSelect+'.textContent'),/Package linked:.*Arcleon.*Manual review:/);
    assert.match(await evaluate("document.querySelector('[aria-label=\"Collection comparison\"]').textContent"),/Arcleon/);
    await deckSave(()=>evaluate("(() => {const s="+geoSelect+";s.value='toy-1615';s.dispatchEvent(new Event('change',{bubbles:true}))})()"));
    assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/support.toy-review/);
    await deckSave(()=>evaluate("(() => {const s="+geoSelect+";s.value='toy-1480';s.dispatchEvent(new Event('change',{bubbles:true}))})()"));
    await browseDeck('nanogan');await addDeckItem('wiki-305258');assert.equal((await activeDeck()).cards.find(x=>x.id==='wiki-305258').zone,'nanogan');
    assert.equal((await activeDeck()).cards.find(x=>x.id==='wiki-305258').supportToyId,undefined);
    assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/synergy.nanogan-cores/);
    await deckSave(()=>evaluate("(() => {const s=document.querySelector('[data-support-id=wiki-305258]');s.value='toy-1577';s.dispatchEvent(new Event('change',{bubbles:true}))})()"));
    await deckSave(()=>evaluate("(() => {const f=document.querySelector('form[data-form=quantity][data-id=wiki-305258]');f.elements.quantity.value='4';f.requestSubmit()})()"));
    assert.match(await evaluate("document.querySelector('.deck-issues').textContent"),/Nanogan zone allows up to 3 cards; currently 4/);
    assert.equal((await activeDeck()).cards.filter(x=>x.zone==='deck').reduce((n,x)=>n+x.quantity,0),1);
    await deckSave(()=>evaluate("(() => {const f=document.querySelector('form[data-form=quantity][data-id=wiki-305258]');f.elements.quantity.value='1';f.requestSubmit()})()"));
    assert.doesNotMatch(await evaluate("document.querySelector('.deck-issues').textContent"),/zone.nanogan.count/);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await call('Page.reload');await until(()=>evaluate("document.querySelector('[data-support-id=wiki-305258]')?.value==='toy-1577'"),'support selection restored');
    assert.equal(await rawInventory(),guestBefore);
    passed('Geogan main-deck pairing, optional Nanogan zone and physical choice, core advisory, count limit and reload work at 320px');
    await navigate('/baku/bakugan-archive/?item=toy-1480',"Boolean(document.querySelector('dialog')?.open)");
    assert.match(await evaluate("document.querySelector('dialog').textContent"),/Package-listed Geogan Card/);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog a')).some(a=>a.href.includes('wiki-294853'))"));
    passed('Toy Archive exposes exact package-listed support card printing');

    const deckGuestBefore=await savedLibrary(),deckShareId='44444444-4444-4444-8444-444444444444';
    let deckOwner=alice,deckHead={revision:0,library:null},deckPublication=null,deckWrites=[],deckPublishes=[],deckReceiptLost=true,deckShareReceiptLost=true;
    const inventoryRow=(kind,id,owned)=>({kind,id,key:kind+':'+id,snapshot:{name:'Account-only fixture'},owned,wanted:0,offered:0,notes:'PRIVATE NOTE NEVER RENDERED'});
    let deckInventory={revision:8,inventory:{schemaVersion:2,revision:1,items:[inventoryRow('toy','toy-1480',6),inventoryRow('card','wiki-294853',7)],binders:[]}},inventoryReads=0,inventoryFailure=false;
    const projection=body=>{const {id,...deck}=deckHead.library.decks.find(d=>d.id===body.deckId);return deck;};
    intercept=async({requestId,request})=>{
        const path=new URL(request.url).pathname;
        const respond=(value,responseCode=200)=>call('Fetch.fulfillRequest',{requestId,responseCode,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}],body:Buffer.from(JSON.stringify(value)).toString('base64')});
        if(path.endsWith('/data/service-config.json'))return respond({schemaVersion:1,apiOrigin:origin,accessMode:'pilot'});
        if(path==='/v1/session')return respond(deckOwner?{signedIn:true,accountId:deckOwner}:{signedIn:false});
        if(path==='/v1/shared-decks/'+deckShareId)return respond(deckPublication&&!deckPublication.revoked?deckPublication.view:null);
        const asserted=Object.entries(request.headers).find(([key])=>key.toLowerCase()==='x-bakugan-account')?.[1];
        if(asserted!==deckOwner)return respond({error:'ACCOUNT_CHANGED'},409);
        const body=request.postData?JSON.parse(request.postData):null;
        if(path==='/v1/inventory'&&request.method==='GET'){inventoryReads++;return inventoryFailure?respond({error:'UNAVAILABLE'},503):respond(deckOwner===alice?deckInventory:{revision:0,inventory:null});}
        if(path==='/v1/decks'&&request.method==='GET')return respond(deckOwner===alice?deckHead:{revision:0,library:null});
        if(path==='/v1/decks'){
            deckWrites.push(body);
            if(deckWrites.length>1&&body.mutationId===deckWrites[0].mutationId)return respond({status:'replayed',revision:deckHead.revision});
            if(body.expectedRevision!==deckHead.revision)return respond({status:'conflict',revision:deckHead.revision});
            deckHead={revision:deckHead.revision+1,library:body.library};
            if(deckReceiptLost){deckReceiptLost=false;return respond({error:'UNAVAILABLE'},503);}
            return respond({status:'saved',revision:deckHead.revision});
        }
        if(path==='/v1/deck-shares/preview')return respond({status:'preview',revision:deckHead.revision,deck:projection(body)});
        if(path==='/v1/deck-shares'&&request.method==='POST'){
            deckPublishes.push(body);
            if(deckPublishes.length===2)return respond({error:'RATE_LIMITED'},429);
            if(deckPublication?.requestId===body.requestId)return respond({status:'replayed',id:deckShareId});
            deckPublication={requestId:body.requestId,view:{id:deckShareId,createdAt:'2026-11-27T00:00:00Z',deck:projection(body)},revoked:false};
            if(deckShareReceiptLost){deckShareReceiptLost=false;return respond({error:'UNAVAILABLE'},503);}
            return respond({status:'created',id:deckShareId});
        }
        if(path==='/v1/deck-shares')return respond(deckOwner===alice&&deckPublication&&!deckPublication.revoked?[{id:deckShareId,title:deckPublication.view.deck.title,formatId:deckPublication.view.deck.formatId,createdAt:deckPublication.view.createdAt,sourceRevision:deckHead.revision}]:[]);
        if(path==='/v1/deck-shares/'+deckShareId+'/revoke'){deckPublication.revoked=true;return respond(true);}
        return respond({error:'NOT_FOUND'},404);
    };
    await call('Fetch.enable',{patterns:[{urlPattern:'*data/service-config.json*',requestStage:'Request'},{urlPattern:`${origin}/v1/*`,requestStage:'Request'}]});
    const deckAccountButton=action=>evaluate(`document.querySelector('.deck-account-panel [data-action=${JSON.stringify(action)}]')?.click()`);
    const waitDeckAccountButton=action=>until(()=>evaluate(`Boolean(document.querySelector('.deck-account-panel [data-action=${JSON.stringify(action)}]:not([disabled])'))`),'deck account '+action);
    await navigate('/baku/deckbuilder/');await waitDeckAccountButton('account-open');assert.equal(deckWrites.length,0);
    assert.match(await evaluate("document.querySelector('.deck-account-panel').textContent"),/invite-only pilot/);
    assert.equal(inventoryReads,0);
    await waitDeckAccountButton('account-export-saved');await evaluate("(() => {const original=URL.createObjectURL;URL.createObjectURL=blob=>{window.testDeckBackup=blob.text();return original.call(URL,blob)};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!this.download)click.call(this)}})()");
    await deckAccountButton('account-export-saved');await until(()=>evaluate("Boolean(window.testDeckBackup)"),'saved deck backup');
    assert.deepEqual(JSON.parse(await evaluate('window.testDeckBackup')),deckHead.library??{schemaVersion:1,revision:0,activeId:null,decks:[]});
    await deckAccountButton('account-open');await waitDeckAccountButton('account-copy');
    await deckAccountButton('account-copy');await waitDeckAccountButton('account-confirm');await deckAccountButton('account-confirm');
    await waitDeckAccountButton('account-sync');assert.equal(deckWrites.length,0);assert.deepEqual(await savedLibrary(),deckGuestBefore);
    const comparison=()=>evaluate("document.querySelector('[aria-label=\"Collection comparison\"]').textContent");
    const badge=(kind,id)=>evaluate(`document.querySelector('[data-owned-kind=${kind}][data-owned-id=${id}]')?.textContent`);
    await until(async()=>/server revision 8/.test(await comparison())&&/7$/.test(await badge('card','wiki-294853')),'account collection badge and revision');
    assert.match(await badge('toy','toy-1480'),/6$/);
    assert.match(await comparison(),/Unsynced Collection Manager changes are not included/);
    assert.equal(await evaluate("document.body.textContent.includes('PRIVATE NOTE NEVER RENDERED')"),false);
    assert.match(await evaluate("document.querySelector('label:has(#deck-owned)').textContent"),/saved account collection/);
    const notifyInventory=()=>evaluate("(() => {const c=new BroadcastChannel('bakugan-suite.account.v1');c.postMessage('inventory-saved');c.close()})()");
    deckInventory={...deckInventory,revision:9,inventory:{...deckInventory.inventory,items:[inventoryRow('card','wiki-294853',2)]}};
    await notifyInventory();await until(async()=>/server revision 9/.test(await comparison())&&/2$/.test(await badge('card','wiki-294853')),'collection sync updates deck ownership');
    assert.match(await badge('toy','toy-1480'),/0$/);
    inventoryFailure=true;await evaluate("document.querySelector('[data-action=refresh-ownership]').click()");
    await until(async()=>/could not be loaded/.test(await comparison()),'account collection failure');
    assert.equal(await badge('card','wiki-294853'),'');assert.equal(await badge('toy','toy-1480'),'');
    assert.equal(await evaluate("document.querySelector('#deck-owned').disabled"),true);assert.equal(await evaluate("Boolean(document.querySelector('[data-action=export-missing]'))"),false);
    inventoryFailure=false;deckInventory={revision:0,inventory:null};await evaluate("document.querySelector('[data-action=refresh-ownership]').click()");
    await until(async()=>/no saved inventory yet/.test(await comparison()),'confirmed empty account has zero ownership');
    assert.match(await badge('card','wiki-294853'),/0$/);assert.equal(await evaluate("document.querySelector('#deck-owned').disabled"),false);
    assert.equal(await rawInventory(),guestBefore);assert.deepEqual(await savedLibrary(),deckGuestBefore);
    passed('account deck ownership uses only saved account quantities, updates after confirmed collection sync, and distinguishes unavailable from empty inventory');
    await deckAccountButton('account-sync');await until(()=>evaluate("document.querySelector('.deck-account-state')?.textContent.includes('uncertain')"),'uncertain deck save');
    await deckAccountButton('account-sync');await until(()=>evaluate("document.querySelector('.deck-account-state')?.textContent.includes('Synced account revision 1')"),'deck receipt replay');
    assert.deepEqual(deckWrites[0],deckWrites[1]);assert.deepEqual(await savedLibrary(),deckGuestBefore);
    assert.equal(deckHead.library.decks.length,deckGuestBefore.decks.length);assert.ok(deckHead.library.decks.every(d=>!deckGuestBefore.decks.some(g=>g.id===d.id)));
    await evaluate('window.testDeckBackup=null');await waitDeckAccountButton('account-export-saved');await deckAccountButton('account-export-saved');
    await until(()=>evaluate('Boolean(window.testDeckBackup)'),'nonempty saved deck backup');const recoveredDeckBackup=await evaluate('window.testDeckBackup');
    assert.deepEqual(JSON.parse(recoveredDeckBackup),deckHead.library);
    await evaluate("document.querySelector('form[data-account-form=share]').requestSubmit()");
    await until(()=>evaluate("Boolean(document.querySelector('dialog[open] [aria-label=\"Published deck snapshot\"]'))"),'deck publication preview');
    await deckAccountButton('account-confirm');await waitDeckAccountButton('account-retry-publish');await deckAccountButton('account-retry-publish');await waitDeckAccountButton('account-confirm');await deckAccountButton('account-confirm');
    await waitDeckAccountButton('account-retry-publish');await until(()=>evaluate("document.querySelector('.deck-account-panel').textContent.includes('Wait about a minute')"),'deck throttle retry notice');
    await deckAccountButton('account-retry-publish');await waitDeckAccountButton('account-confirm');await deckAccountButton('account-confirm');
    await waitDeckAccountButton('account-revoke');assert.deepEqual(deckPublishes[0],deckPublishes[1]);assert.deepEqual(deckPublishes[0],deckPublishes[2]);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await navigate('/baku/deckbuilder/?share='+deckShareId);await until(()=>evaluate("Boolean(document.querySelector('[aria-label=\"Published deck snapshot\"]'))"),'anonymous deck snapshot');
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Published deck snapshot\"] h2').textContent"),deckPublication.view.deck.title);
    await until(()=>evaluate("Boolean(document.querySelector('.snapshot-share-panel textarea'))"),'published deck Discord summary');
    const deckDiscordSummary=await evaluate("document.querySelector('.snapshot-share-panel textarea').value");
    assert.match(deckDiscordSummary,/Bakugan deck/);assert.ok(deckDiscordSummary.endsWith(`${origin}/baku/deckbuilder/?share=${deckShareId}`));
    assert.ok(deckDiscordSummary.length<=1900);
    assert.equal(await evaluate("Boolean(document.querySelector('.deck-account-panel,form[data-form=create]'))"),false);
    assert.equal(await evaluate("document.querySelector('meta[name=robots]').content"),'noindex,follow');assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await navigate('/baku/deckbuilder/');await waitDeckAccountButton('account-open');await deckAccountButton('account-open');await waitDeckAccountButton('account-shares');await deckAccountButton('account-shares');await waitDeckAccountButton('account-revoke');await deckAccountButton('account-revoke');await waitDeckAccountButton('account-confirm');await deckAccountButton('account-confirm');
    await until(()=>deckPublication.revoked,'revoked deck');await until(()=>evaluate("!document.querySelector('dialog[open]')"),'revocation complete');
    deckOwner=bob;await evaluate("(() => {const c=new BroadcastChannel('bakugan-suite.account.v1');c.postMessage('session-changed');c.close()})()");
    await waitDeckAccountButton('account-open');await deckAccountButton('account-open');await until(()=>evaluate("document.querySelector('.deck-account-state')?.textContent.includes('No saved account deck library')"),'new account empty');
    assert.equal(await evaluate("Boolean(document.querySelector('#deck-library-select'))"),false);assert.deepEqual(await savedLibrary(),deckGuestBefore);
    await until(()=>evaluate("document.querySelector('[aria-label=\"Catalog status\"]').textContent.includes('no saved inventory yet')"),'new account inventory isolated');
    assert.equal(await rawInventory(),guestBefore);
    await navigate('/baku/deckbuilder/?share='+deckShareId);await until(()=>evaluate("document.querySelector('#deckbuilder').textContent.includes('Shared deck is unavailable')"),'revoked deck unavailable');
    assert.equal(await evaluate("Boolean(document.querySelector('.snapshot-share-panel'))"),false);
    await call('Fetch.disable');intercept=null;
    passed('deck accounts preserve guest data, retry exact mutations, publish only selected snapshots, revoke and isolate account switches at mobile and desktop widths');

    // Account-aware archive controls use the same inventory contract, never the guest key.
    let archiveOwner=alice,archiveReads=0,archiveWrites=[],archiveLoseReceipt=true,archiveLastMutation=null;
    let archiveHead={revision:10,inventory:{schemaVersion:2,revision:4,items:[{...inventoryRow('card','wiki-279791',8),wanted:2,offered:2},{...inventoryRow('toy','toy-0001',4),wanted:3,offered:2}],binders:[{id:'binder-archive',name:'Account-only binder',entries:['card:wiki-279791','toy:toy-0001']}]}};
    intercept=async({requestId,request})=>{
        const path=new URL(request.url).pathname;
        const respond=(value,responseCode=200)=>call('Fetch.fulfillRequest',{requestId,responseCode,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}],body:Buffer.from(JSON.stringify(value)).toString('base64')});
        if(path.endsWith('/data/service-config.json'))return respond({schemaVersion:1,apiOrigin:origin,accessMode:'pilot'});
        if(path==='/v1/session')return respond(archiveOwner?{signedIn:true,accountId:archiveOwner}:{signedIn:false});
        const asserted=Object.entries(request.headers).find(([key])=>key.toLowerCase()==='x-bakugan-account')?.[1];
        if(asserted!==archiveOwner)return respond({error:'ACCOUNT_CHANGED'},409);
        if(path==='/v1/inventory'&&request.method==='GET'){archiveReads++;return respond(archiveOwner===alice?archiveHead:{revision:0,inventory:null});}
        if(path==='/v1/inventory'&&request.method==='POST'){
            const body=JSON.parse(request.postData);archiveWrites.push(body);
            if(archiveLastMutation===body.mutationId)return respond({status:'replayed',revision:archiveHead.revision});
            if(body.expectedRevision!==archiveHead.revision)return respond({status:'conflict',revision:archiveHead.revision});
            archiveHead={revision:archiveHead.revision+1,inventory:body.inventory};archiveLastMutation=body.mutationId;
            if(archiveLoseReceipt){archiveLoseReceipt=false;return respond({error:'UNAVAILABLE'},503);}
            return respond({status:'saved',revision:archiveHead.revision});
        }
        return respond({error:'NOT_FOUND'},404);
    };
    await call('Fetch.enable',{patterns:[{urlPattern:'*data/service-config.json*',requestStage:'Request'},{urlPattern:`${origin}/v1/*`,requestStage:'Request'}]});
    const archiveButton=action=>evaluate(`document.querySelector('dialog[open] .archive-account-record [data-action=${JSON.stringify(action)}]')?.click()`);
    const archiveReady=()=>until(()=>evaluate("Boolean(document.querySelector('dialog[open] form[data-archive-account-form]'))"),'archive account form');
    const waitArchiveAction=action=>until(()=>evaluate(`Boolean(document.querySelector('dialog[open] .archive-account-record [data-action=${JSON.stringify(action)}]:not([disabled])'))`),'archive account '+action);
    const archiveValues=()=>evaluate("Array.from(document.querySelector('dialog[open] form[data-archive-account-form]').querySelectorAll('input')).map(i=>i.value)");
    const archiveSubmit=(owned,wanted,offered)=>evaluate(`(() => {const f=document.querySelector('dialog[open] form[data-archive-account-form]');for(const [key,value] of Object.entries(${JSON.stringify({owned,wanted,offered})})){f.elements[key].value=value;f.elements[key].dispatchEvent(new Event('input',{bubbles:true}));}f.requestSubmit()})()`);
    await navigate('/baku/bakugan_card_archive/?q=wiki-279791');await until(()=>evaluate("document.querySelectorAll('#card-grid .card-result').length===1"),'archive exact card');
    await evaluate("document.querySelector('#card-grid .card-result').click()");await waitArchiveAction('archive-open');
    assert.equal(archiveReads,0);assert.equal(archiveWrites.length,0);
    await archiveButton('archive-open');await archiveReady();assert.deepEqual(await archiveValues(),['8','2','2']);
    assert.match(await evaluate("document.querySelector('[data-archive-account-item=wiki-279791]').textContent"),/Account owned: 8/);
    const guestCardQuantity=await evaluate("document.querySelector('#card-dialog .collection-edit input').value");assert.notEqual(guestCardQuantity,'8');
    await archiveSubmit(9,5,3);await waitArchiveAction('archive-retry');assert.equal(archiveHead.revision,11);
    await archiveButton('archive-retry');await archiveReady();assert.deepEqual(archiveWrites[0],archiveWrites[1]);assert.deepEqual(await archiveValues(),['9','5','3']);
    assert.equal(await evaluate("document.querySelector('#card-dialog .collection-edit input').value"),guestCardQuantity);
    assert.equal(archiveHead.inventory.items[0].notes,'PRIVATE NOTE NEVER RENDERED');assert.equal(archiveHead.inventory.items[1].owned,4);
    assert.equal(await rawInventory(),guestBefore);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await navigate('/baku/bakugan-archive/?item=toy-0001&q=toy-0001&view=variants',"Boolean(document.querySelector('dialog')?.open)");await waitArchiveAction('archive-open');
    await archiveButton('archive-open');await archiveReady();assert.deepEqual(await archiveValues(),['4','3','2']);
    assert.match(await evaluate("document.querySelector('[data-archive-account-item=toy-0001]').textContent"),/Account owned: 4/);
    await archiveSubmit(1,3,2);await until(()=>evaluate("document.querySelector('dialog[open] .archive-account-record').textContent.includes('Offered quantity cannot exceed owned')"),'archive invalid offer');assert.equal(archiveWrites.length,2);
    // Another device modifies the saved toy while the archive is open.
    archiveHead.revision++;archiveHead.inventory.items[1].owned=6;
    await archiveSubmit(5,3,2);await waitArchiveAction('archive-discard');assert.equal(archiveHead.inventory.items[1].owned,6);
    await archiveButton('archive-discard');await archiveReady();assert.deepEqual(await archiveValues(),['6','3','2']);
    await archiveSubmit(7,1,2);await archiveReady();await until(()=>evaluate("document.querySelector('dialog[open] .archive-account-record').textContent.includes('Account quantities saved at revision 13')"),'toy account save');
    assert.equal(archiveHead.inventory.items[0].owned,9);assert.equal(archiveHead.inventory.items[1].owned,7);assert.equal(archiveHead.inventory.binders[0].entries.length,2);
    assert.equal(await rawInventory(),guestBefore);assert.equal(await evaluate("document.body.textContent.includes('PRIVATE NOTE NEVER RENDERED')"),false);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    archiveOwner=bob;await evaluate("(() => {const c=new BroadcastChannel('bakugan-suite.account.v1');c.postMessage('session-changed');c.close()})()");await waitArchiveAction('archive-open');
    assert.equal(await evaluate("document.querySelector('[data-archive-account-item=toy-0001]').textContent"),'');
    await archiveButton('archive-open');await archiveReady();assert.deepEqual(await archiveValues(),['0','0','0']);assert.equal(await rawInventory(),guestBefore);
    archiveOwner=null;await evaluate("(() => {const c=new BroadcastChannel('bakugan-suite.account.v1');c.postMessage('session-changed');c.close()})()");
    await until(()=>evaluate("document.body.textContent.includes('Online accounts are invite-only during the pilot')"),'archive pilot sign-in notice');
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await call('Fetch.disable');intercept=null;
    passed('Card and Toy Archive online quantity edits preserve guest data and unrelated records, retry exact writes, recover conflicts, validate trade counts and isolate switched accounts');

    // Round-trip the real downloaded synthetic account backups into guest
    // workspaces only after all earlier isolation checks have completed.
    await navigate('/baku/account-help/');assert.equal(await evaluate("document.querySelector('h1').textContent"),'Account help and privacy');
    assert.equal(await evaluate("document.querySelector('#support').parentElement.querySelector('a[href^=mailto]').getAttribute('href')"),'mailto:bakugan-support@donutcat.org');
    assert.equal(await evaluate("document.querySelector('link[rel=canonical]').href"),'https://donutcat.org/baku/account-help/');
    assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()"),'#040b1b');
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await evaluate("document.querySelector('a[href=\"/baku/collection/\"]').click()");await readyCollection();
    await evaluate(`(() => {const t=new DataTransfer();t.items.add(new File([${JSON.stringify(recoveredInventoryBackup)}],'saved-inventory.json',{type:'application/json'}));const input=document.getElementById('inventory-import-file');input.files=t.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await until(()=>evaluate("Boolean(document.querySelector('dialog[open] #inventory-import-heading'))"),'saved inventory recovery preview');
    assert.equal(await rawInventory(),guestBefore);await evaluate("document.querySelector('[data-action=confirm-import]').click()");
    await until(()=>evaluate(`${sharedItem('toy:toy-b-private')}?.notes==='BOB PRIVATE NOTE'`),'saved inventory restored to guest');
    assert.deepEqual(await evaluate(sharedItem('toy:toy-b-private')),JSON.parse(recoveredInventoryBackup).items[0]);
    await navigate('/baku/deckbuilder/');await until(()=>evaluate("Boolean(document.querySelector('#deck-import-file'))"),'deck recovery ready');
    const beforeRecovery=await savedLibrary();
    await evaluate(`(() => {const t=new DataTransfer();t.items.add(new File([${JSON.stringify(recoveredDeckBackup)}],'saved-decks.json',{type:'application/json'}));const input=document.getElementById('deck-import-file');input.files=t.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await until(()=>evaluate("document.querySelector('dialog[open] #deck-dialog-title')?.textContent==='Preview deck import'"),'saved deck recovery preview');
    assert.deepEqual(await savedLibrary(),beforeRecovery);await deckSave(()=>deckButton('confirm-dialog'));
    const restoredLibrary=await savedLibrary(), sourceLibrary=JSON.parse(recoveredDeckBackup);
    assert.equal(restoredLibrary.decks.length,beforeRecovery.decks.length+sourceLibrary.decks.length);
    for(const source of sourceLibrary.decks){const {id,...expected}=source;assert.ok(restoredLibrary.decks.slice(beforeRecovery.decks.length).some(({id:copyId,...copy})=>copyId!==id&&JSON.stringify(copy)===JSON.stringify(expected)));}
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    passed('shared-theme account help and mobile recovery; downloaded online inventory and deck backups import through confirmed guest previews');

    assert.deepEqual(errors, [], 'No unhandled browser exceptions');
    console.log(`Browser smoke passed: ${checks} checks. Screenshots: test-results/toy-pilot-{mobile,desktop}.png`);
} finally {
    socket?.close();
    for (const task of pending.values()) task.reject(new Error('Browser smoke ended.'));
    pending.clear();
    if (browser.exitCode === null) {
        const exited = once(browser, 'exit'); browser.kill();
        await Promise.race([exited, pause(3000)]);
    }
    await new Promise((resolve) => server.close(resolve));
    assert.ok(profile.startsWith(join(tmpdir(), 'donutcat-browser-')));
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
