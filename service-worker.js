// Service worker do Voxel Sandbox.
//
// Sem build: este arquivo guarda os arquivos do jogo como estão no repositório.
// A casca (tudo o que o jogo precisa para abrir **e jogar**) é baixada na
// instalação; o resto entra no cache sozinho, no primeiro uso.
//
// De onde vem a lista de arquivos: **do próprio index.html**. O importmap lista
// todos os módulos com o `?v=<hash>` do conteúdo e o HTML lista o CSS, o
// manifest e os ícones — é exatamente a lista de URLs que o navegador vai pedir.
// Ler dali significa não ter uma segunda lista para envelhecer em silêncio
// (era o que acontecia antes: só os poucos arquivos da casca entravam, e o jogo
// em si dependia de ter sido aberto online antes).
//
// Regras:
// - documento → rede primeiro (versão nova chega na hora), cache como rede de
//   segurança;
// - arquivos → cache primeiro, com atualização em segundo plano. Os módulos têm
//   `?v=<hash>` no importmap, então cache nunca entrega código velho;
// - imagens (`assets/`) → mesma regra, com a versão na chave. O `?v=` delas é o
//   hash do próprio arquivo (`asset-versions.js`), então trocar a arte muda a
//   URL e a imagem nova chega na hora;
// - só origem própria: CDN de terceiros não entra no cache do jogo.
//
// Ao mudar a casca ou a estratégia, suba CACHE_VERSION: a ativação apaga as
// versões antigas do cache.

const CACHE_PREFIX = 'voxel-sandbox';
const CACHE_VERSION = 'v85';
const CACHE_NAME = `${CACHE_PREFIX}-${CACHE_VERSION}`;
const OFFLINE_DOCUMENT = './index.html';
const TOOLS_PATH = new URL('./tools/', self.location).pathname;

// O mínimo para não ficar sem nada se o index.html não puder ser lido na
// instalação (rede caindo no meio, por exemplo). O resto vem da página.
const MINIMUM_SHELL = [
    './',
    './index.html',
    './styles.css',
    './inventory.css',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png',
    './icons/favicon-32.png',
    './icons/apple-touch-icon-180.png',
    './menu-panorama.webp',
    './world-menu.js',
    './src/core/game.js',
    // Núcleo modularizado (2026-12-11): game.js só orquestra; o estado
    // compartilhado e os quatro subsistemas precisam estar na casca offline.
    './src/core/game-state.js',
    './src/core/game-hud-input.js',
    './src/core/game-block-actions.js',
    './src/core/game-render-environment.js',
    './src/core/game-world-session.js',
    './src/core/game-suffocation-feedback.js',
    './src/core/worker-coordinator.js',
    './src/world/world-fxaa.js',
    './src/world/world-mesher-worker.js',
    './src/world/world-mesher-pool.js',
    './src/world/world-mesher.js',
    // Tempestade: o módulo puro dos relâmpagos entra no grafo do game.js e é
    // lido pelo céu; sem ele a casca offline perde o raio e o clarão.
    './src/world/world-storm.js',
    // Trovão (Parte 1.2): o módulo puro do atraso/atenuação/fila entra no grafo
    // do game.js e do world-audio.js; sem ele a casca offline fica muda.
    './src/world/world-thunder.js',
    './src/world/world-thunder-shake.js',
    './src/world/world-lightning-bolt.js',
    './src/world/world-lightning-render.js',
    './src/world/world-lightning-impact.js',
    './src/world/world-storm-reaction.js',
    './src/world/world-mesher-render.js',
    './src/world/world-sand-bits.js',
    // Decoração das cavernas: o módulo puro entra no grafo do worker de
    // terreno (via world-terrain.js) e o de render, no do game.js.
    './src/world/world-cave-features.js',
    './src/world/world-cave-features-render.js',
    './src/world/world-cave-speleothems.js',
    './src/world/world-cave-speleothems-render.js',
    // Rachadura de mineração: o módulo de animação entra no grafo do game.js e
    // a folha assada, no dele e no das ferramentas de inspeção.
    './src/world/world-block-crack.js',
    './src/textures/crack-textures.js',
    // Luz dinâmica das partículas de quebra e das lascas de batida: composição
    // pura dos três canais (céu, luz artificial quente, tocha da mão) no grafo
    // do game.js via world-break-particles.js.
    './world-particle-lighting.js',
    './world-break-particles.js',
    // Luz **com cor** (Etapa 2 do cogumelo): o mapa bloco → nível/espectro e a
    // propagação esparsa da matiz. Entram no grafo do game.js pela luz colorida
    // e pelas partículas; sem eles a casca offline perde a cor da caverna.
    './world-light-spectrum.js',
    './world-light-region.js',
    // A API canônica também consulta a luz do item segurado; workers precisam
    // desse módulo na casca, sem importmap.
    './world-point-lights.js',
    './world-save-worker.js',
    './world-terrain-worker.js',
    // Workers não herdam o importmap. Guarde os URLs sem query de todo
    // o grafo de imports (inclusive o gerador do worker Blob de terreno).
    './world-catalog.js',
    './world-minerals.js',
    './world-mineral-blocks.js',
    './world-meats.js',
    './world-save-settings.js',
    './world-faces.js',
    './world-block-orientation.js',
    './world-bed.js',
    './src/world/world-geometry.js',
    './src/world/world-lighting.js',
    './world-water.js',
    './world-water-material.js',
    './world-mesh-buffers.js',
    './world-door.js',
    './world-tree-shapes.js',
    './world-math.js',
    './world-caves.js',
    './world-ore-generation.js',
    './tools/cavernas-preview.html',
    './tools/estalactites-preview.html',
    './tools/pedra-textura-preview.html',
    './tools/pedregulho-textura-preview.html',
    './tools/rachaduras-preview.html',
    './tools/deserto-preview.html',
    './tools/cacto-espinhos-preview.html',
    // O deserto compartilha regras puras com o Worker, geometria instanciada e
    // mapeamento UV das areolas com a sessão do jogo e o preview offline.
    './src/world/world-desert.js',
    './src/world/world-desert-render.js',
    './src/world/world-cactus-spines.js',
    './world-cactus-textures.js',
    './world-terrain.js',
    './world-save-codec.js',
    './world-save-lock.js',
    './world-storage.js',
    './world-list-store.js',
    './world-save-recovery.js',
    './src/inventory/inventory-armor.js',
    './world-creative.js',
    './world-grid.js',
    './world-shader-precompile.js',
    './src/player/player-lighting.js',
    './src/player/crafting-camera.js',
    // Itens 3D sobre o tampo da bancada (Parte 2): o display da grade 3x3
    // entra no grafo do game.js e precisa estar na casca offline.
    './src/player/crafting-table-items.js',
    // Braço direito articulado sobre a bancada (Parte 3).
    './src/player/crafting-table-arm.js',
];

// Imagens que o jogo carrega já dentro do mundo (não aparecem no index.html).
// Ficam guardadas na URL sem versão, como rede de segurança: se a versão do
// arquivo mudar e o jogador estiver sem rede, ainda desenha a textura anterior.
// O teste confere todos os PNGs do capim e as folhas STONE/COBBLE/SANDSTONE/CACTUS nesta lista.
const IMAGES = [
    './assets/tall-grass-short-v2.png',
    './assets/tall-grass-medium-v2.png',
    './assets/tall-grass-tall-v2.png',
    './assets/stone-atlas-v1.png',
    './assets/cobble-atlas-v1.png',
    './assets/sandstone-atlas-v1.png',
    './assets/cactus-atlas-v1.png',
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        const files = new Set([...MINIMUM_SHELL, ...IMAGES]);
        try {
            const page = await fetch(OFFLINE_DOCUMENT, { cache: 'no-store' });
            if (page && page.ok) {
                for (const url of pageFilesFromHtml(await page.clone().text())) files.add(url);
                await cache.put(OFFLINE_DOCUMENT, page);
            }
        } catch (error) {
            // Sem a página, fica o mínimo: o jogo ainda abre e completa o cache
            // no primeiro uso online.
        }
        // Um arquivo novo que ainda não existe não pode travar a instalação
        // inteira: guarda o que der e segue.
        await Promise.all([...files].map((url) => cacheFresh(cache, url)));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(
            names
                .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
                .map((name) => caches.delete(name)),
        );
        await self.clients.claim();
        await dropStaleModules();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    let url;
    try {
        url = new URL(request.url);
    } catch {
        return;
    }
    // Só a própria origem: nada de interceptar CDN, fonte ou analytics.
    if (url.origin !== self.location.origin) return;
    // O próprio service worker nunca sai do cache (senão ele não atualiza).
    if (url.pathname.endsWith('/service-worker.js')) return;

    // O navegador negocia os trechos da música com o servidor (respostas 206).
    if (request.destination === 'audio' && request.headers.has('range')) return;

    // Os previews usam a própria URL no cache, preservando a entrada offline do jogo.
    if (request.mode === 'navigate' && !url.pathname.startsWith(TOOLS_PATH)) {
        event.respondWith(handleDocument(request));
        return;
    }
    event.respondWith(handleAsset(event, request));
});

/**
 * URLs que a página vai pedir, lidas do index.html: o importmap (todos os
 * módulos, com o hash do conteúdo), o `<script type="module">` de entrada, os
 * CSS, o manifest e os ícones.
 *
 * Tudo o que não for caminho relativo do próprio jogo fica de fora (CDN,
 * `three/addons/`, que é prefixo e não arquivo, e o próprio worker).
 */
function pageFilesFromHtml(html) {
    const files = new Set();
    const add = (url) => {
        if (typeof url !== 'string' || !url) return;
        if (url.endsWith('/') || url.startsWith('//') || /^[a-z]+:/i.test(url)) return;
        if (url.includes('service-worker.js')) return;
        files.add(url);
    };

    const map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
    if (map) {
        try {
            const imports = JSON.parse(map[1]).imports ?? {};
            for (const url of Object.values(imports)) add(url);
        } catch (error) {
            // Importmap ilegível não pode derrubar a instalação: fica o mínimo.
        }
    }
    for (const match of html.matchAll(/<(?:script|link)[^>]*(?:src|href)="([^"]+)"/g)) add(match[1]);
    return [...files];
}

/** Limpa as versões antigas dos módulos (URL com `?v=` que não é a de hoje). */
async function dropStaleModules() {
    const cache = await caches.open(CACHE_NAME);
    let html;
    try {
        const page = await cache.match(OFFLINE_DOCUMENT);
        if (!page) return;
        html = await page.text();
    } catch (error) {
        return;
    }

    const current = new Set(pageFilesFromHtml(html).map((url) => new URL(url, self.location).href));
    if (!current.size) return;
    const knownPaths = new Set([...current].map((href) => new URL(href).pathname));

    for (const request of await cache.keys()) {
        const url = new URL(request.url);
        if (!url.searchParams.has('v')) continue;
        if (!knownPaths.has(url.pathname)) continue;
        if (current.has(url.origin + url.pathname + url.search)) continue;
        await cache.delete(request);
    }
}

async function handleDocument(request) {
    const cache = await caches.open(CACHE_NAME);
    try {
        const response = await fetch(request);
        if (response && response.ok) {
            // guarda a página mais recente antes de devolver, para que imports
            // sem query feitos por workers já enxerguem o importmap novo
            await cache.put(OFFLINE_DOCUMENT, response.clone());
        }
        return response;
    } catch {
        const cached = (await cache.match(request)) || (await cache.match(OFFLINE_DOCUMENT));
        if (cached) return cached;
        return new Response(
            '<!DOCTYPE html><meta charset="utf-8"><title>Sem conexão</title>'
            + '<p style="font:16px sans-serif;padding:24px">O jogo ainda não foi guardado neste aparelho. '
            + 'Conecte-se uma vez para poder jogar sem rede.</p>',
            { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
        );
    }
}

/**
 * Guarda um arquivo **do servidor**, não do cache HTTP.
 *
 * `cache.add` aproveitaria a cópia que o navegador já tem — e é justamente ela
 * que fica velha quando alguém troca um PNG mantendo o caminho. `reload` força
 * a resposta real do servidor na hora da instalação.
 */
async function cacheFresh(cache, url) {
    try {
        const response = await fetch(url, { cache: 'reload' });
        if (response && response.ok) await cache.put(url, response);
    } catch (error) {
        // arquivo que não existe (ou rede caindo) não pode derrubar a instalação
    }
}

async function handleAsset(event, request) {
    const cache = await caches.open(CACHE_NAME);
    // A chave é a URL inteira, com o `?v=`: versão nova do arquivo = chave
    // nova = resposta do servidor, nunca a cópia velha.
    const key = request;
    const cached = await cache.match(key);
    // Workers de módulo não herdam import maps. Para imports sem query,
    // resolve apenas a versão presente no HTML da casca atual (não uma
    // versão arbitrária antiga). O cache já contém estes mesmos bytes.
    const url=new URL(request.url);
    if(!url.search&&url.pathname.endsWith('.js')){
        const page=await cache.match(OFFLINE_DOCUMENT);
        if(page){
            const files=pageFilesFromHtml(await page.text());
            const version=files.find(file=>{
                const u=new URL(file,self.location);
                return u.pathname===url.pathname&&u.searchParams.has('v');
            });
            if (version) {
                const hit = await cache.match(version);
                if (hit) return hit;
                try {
                    const fresh = await fetch(version, { cache: 'reload' });
                    if (fresh && fresh.ok) {
                        await cache.put(version, fresh.clone());
                        return fresh;
                    }
                } catch {
                    // offline: tenta o caminho normal abaixo
                }
            }
        }
    }

    const network = fetch(request)
        .then((response) => {
            if (response && response.ok) return storeAsset(cache, key, response);
            return response;
        })
        .catch(() => null);

    if (cached) {
        // atualiza em segundo plano, sem fazer o jogador esperar
        event.waitUntil(network.catch(() => {}));
        return cached;
    }

    const response = await network;
    if (response) return response;
    // Sem rede: uma imagem de outra versão ainda é melhor que chão vazio. Só
    // vale para `assets/` — código velho nunca é servido por engano.
    const previous = await cachedOtherVersion(cache, key);
    if (previous) return previous;
    return new Response('', { status: 504, statusText: 'Sem rede e sem cache' });
}

/** Guarda a resposta e apaga as versões anteriores do mesmo arquivo. */
async function storeAsset(cache, key, response) {
    await cache.put(key, response.clone());
    await forgetOtherVersions(cache, key);
    return response;
}

async function forgetOtherVersions(cache, key) {
    const url = new URL(key.url);
    if (!url.pathname.includes('/assets/')) return;
    for (const old of await cache.keys()) {
        const oldUrl = new URL(old.url);
        if (oldUrl.pathname !== url.pathname || oldUrl.search === url.search) continue;
        await cache.delete(old);
    }
}

/** Cópia guardada do mesmo arquivo em outra versão (rede de segurança). */
async function cachedOtherVersion(cache, key) {
    const url = new URL(key.url);
    if (!url.pathname.includes('/assets/')) return null;
    for (const old of await cache.keys()) {
        const oldUrl = new URL(old.url);
        if (oldUrl.pathname !== url.pathname) continue;
        const hit = await cache.match(old);
        if (hit) return hit;
    }
    return null;
}
