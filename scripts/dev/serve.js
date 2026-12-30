import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPages } from './build-pages.js';
import { publicShareFixtureResponse, LIST_FIXTURE_ID, DECK_FIXTURE_ID } from './public-share-fixtures.js';

const contentTypes = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8'
};

function resolveRequest(root, pathname) {
    const decoded = decodeURIComponent(pathname);
    const candidate = normalize(join(root, decoded));
    if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
        return null;
    }
    if (existsSync(candidate) && statSync(candidate).isFile()) {
        return candidate;
    }
    const index = join(candidate, 'index.html');
    if (existsSync(index) && statSync(index).isFile()) {
        return index;
    }
    return null;
}

export function createPreviewServer(root, { disableOnlineAccounts = false, publicShareFixtures = false, reviewFiles = null } = {}) {
    return createServer((request, response) => {
        let file;
        let url;
        try {
            url = new URL(request.url, 'http://localhost');
            if (reviewFiles?.has(url.pathname)) {
                response.writeHead(200, { 'Content-Type': contentTypes[extname(url.pathname)], 'Cache-Control': 'no-store' });
                response.end(reviewFiles.get(url.pathname));
                return;
            }
            if (publicShareFixtures) {
                const fixture = publicShareFixtureResponse(url.pathname, request.method, `http://127.0.0.1:${request.socket.localPort}`);
                if (fixture) {
                    response.writeHead(fixture.status, { 'Content-Type': contentTypes['.json'], 'Cache-Control': 'no-store' });
                    response.end(JSON.stringify(fixture.body));
                    return;
                }
            }
            // Local preview and synthetic browser tests must not use a live
            // production account API just because the built site enables it.
            if (disableOnlineAccounts && url.pathname === '/baku/collection/data/service-config.json') {
                response.writeHead(200, { 'Content-Type': contentTypes['.json'], 'Cache-Control': 'no-store' });
                response.end(JSON.stringify({ schemaVersion: 1, apiOrigin: null }));
                return;
            }
            file = resolveRequest(root, url.pathname);
        } catch {
            response.writeHead(400, { 'Content-Type': 'text/plain' });
            response.end('Invalid request path.');
            return;
        }
        if (file && !url.pathname.endsWith('/') && file.endsWith(`${sep}index.html`) && !url.pathname.endsWith('/index.html')) {
            response.writeHead(301, { Location: `${url.pathname}/${url.search}` });
            response.end();
            return;
        }
        const servedFile = file || join(root, '404.html');
        response.writeHead(file ? 200 : 404, {
            'Content-Type': contentTypes[extname(servedFile)] || 'application/octet-stream',
            'Cache-Control': 'no-store'
        });
        const stream = createReadStream(servedFile);
        stream.on('error', () => response.destroy());
        stream.pipe(response);
    });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const args = process.argv.slice(2);
    if (args.some(arg => !['--record-previews','--share-fixtures'].includes(arg)) || new Set(args).size !== args.length) throw new Error('Expected no arguments, --record-previews, or --share-fixtures.');
    const publicShareFixtures = args.includes('--share-fixtures');
    const root = await buildPages({ recordPreviews: args.includes('--record-previews') || publicShareFixtures });
    const server = createPreviewServer(root, { disableOnlineAccounts: true, publicShareFixtures });
    server.listen(Number(process.env.PORT || (publicShareFixtures ? 8001 : 8000)), '127.0.0.1', () => {
        console.log(`Local preview: http://127.0.0.1:${server.address().port}`);
        if (publicShareFixtures) console.log(`Synthetic list: http://127.0.0.1:${server.address().port}/baku/shared/?id=${LIST_FIXTURE_ID}\nSynthetic deck: http://127.0.0.1:${server.address().port}/baku/deckbuilder/?share=${DECK_FIXTURE_ID}`);
    });
}
