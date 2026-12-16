// Raio físico 3D no mapa — Parte 1.3.
//
// O relâmpago antigo era um template de céu colado na câmera: ao caminhar, ele
// vinha junto e nunca tocava o chão. Os testes aqui perguntam as três coisas que
// separam um efeito de tela de um **evento no mundo**:
//
// 1. O raio tem coordenadas absolutas e não sabe onde a câmera está.
// 2. Ele cai numa coluna real, exposta ao céu, longe o bastante do jogador.
// 3. O que ele faz com o terreno é limitado e nunca destrutivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
    BOLT_MAX_SEGMENTS, BOLT_TRUNK_MAX, BOLT_TOP_MIN, BOLT_TOP_MAX, BOLT_TRUNK_MIN,
    BOLT_PULSE_JITTER, HAS_GLASS_BLOCK, LEAVES_REMOVED, PROTECTED_BLOCKS, SCREEN_FLASH_SCALE,
    SCORCH_NEIGHBORS, STRIKE_CANDIDATES, STRIKE_EFFECT, STRIKE_RADIUS_MAX,
    STRIKE_RADIUS_MIN, STRIKE_SAFE_RADIUS,
    boltPulseAt, buildBoltGeometry, chooseStrikeColumn, createBoltGeometry,
    createBoltPulse, createStrikeColumn, isTreeBlock, startBoltPulse, strikeEffectFor,
} from '../src/world/world-lightning-bolt.js';
import { mulberry32 } from '../world-math.js';
import { ID } from '../world-catalog.js';
import { RAIN_SURFACE_SOLID, RAIN_SURFACE_WATER } from '../src/world/world-rain.js';

const raiz = path.join(import.meta.dirname, '..');
const ler = arquivo => readFileSync(path.join(raiz, arquivo), 'utf8');

const CHUNK = 16;
const GROUND = 64;

/**
 * Mundo de teste em memória.
 *
 * `columnTop(x, z)` diz que bloco termina a coluna — o resto é ar em cima e
 * pedra embaixo. É o mínimo que `readRainCeiling` precisa: `getChunk` com
 * `data`/`maxY` e `getBlock`.
 */
function makeWorld(columnTop) {
    const chunks = new Map();
    const maxY = 128;
    const chunkFor = (cx, cz) => {
        const key = `${cx}|${cz}`;
        let chunk = chunks.get(key);
        if (chunk) return chunk;
        const data = new Uint8Array(CHUNK * CHUNK * (maxY + 1));
        for (let z = 0; z < CHUNK; z++) {
            for (let x = 0; x < CHUNK; x++) {
                const wx = cx * CHUNK + x;
                const wz = cz * CHUNK + z;
                const { y, type } = columnTop(wx, wz);
                for (let yy = 0; yy <= Math.min(y, maxY); yy++) {
                    data[(yy * CHUNK + z) * CHUNK + x] = yy === y ? type : ID.STONE;
                }
            }
        }
        chunk = { maxY, data };
        chunks.set(key, chunk);
        return chunk;
    };
    return {
        getChunk: (cx, cz) => chunkFor(cx, cz),
        getBlock(x, y, z) {
            const chunk = chunkFor(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
            const i = (y * CHUNK + (((z % CHUNK) + CHUNK) % CHUNK)) * CHUNK + (((x % CHUNK) + CHUNK) % CHUNK);
            return chunk.data[i] ?? 0;
        },
    };
}

const chaoPlano = () => ({ y: GROUND, type: ID.GRASS });

// ---------------------------------------------------------------------------
// 1. Geometria em coordenadas absolutas
// ---------------------------------------------------------------------------

test('o raio nasce na coluna atingida e sobe até a nuvem', () => {
    const bolt = createBoltGeometry();
    buildBoltGeometry(bolt, 10, GROUND, -5, mulberry32(7));
    // A base é o **centro** do bloco (+0,5): um raio que nasce na borda parece
    // cair na esquina, e o jogador lê isso como erro.
    assert.equal(bolt.baseX, 10.5);
    assert.equal(bolt.baseY, GROUND + 0.5);
    assert.equal(bolt.baseZ, -4.5);
    // O topo sobe à faixa das nuvens, contada **do impacto**.
    const altura = bolt.topY - bolt.baseY;
    assert.ok(altura >= BOLT_TOP_MIN && altura <= BOLT_TOP_MAX,
        `altura do raio: ${altura.toFixed(1)} blocos`);
    assert.equal(bolt.topY, bolt.baseY + altura);
});

test('o raio encosta no chão: o segmento mais baixo termina na base', () => {
    const bolt = createBoltGeometry();
    buildBoltGeometry(bolt, 0, GROUND, 0, mulberry32(11));
    let maisBaixo = Infinity;
    let indice = -1;
    for (let i = 0; i < bolt.count; i++) {
        if (bolt.trunk[i] && bolt.by[i] < maisBaixo) { maisBaixo = bolt.by[i]; indice = i; }
    }
    assert.ok(indice >= 0, 'há um segmento de tronco');
    // `Float32Array` guarda ~7 dígitos: a comparação é por tolerância, não por
    // identidade de bits (que o teste antigo exigia e o buffer nunca dá).
    const perto = (a, b) => Math.abs(a - b) <= Math.max(1e-4, Math.abs(b) * 1e-6);
    assert.ok(perto(maisBaixo, bolt.baseY), `tronco termina em ${maisBaixo} (base ${bolt.baseY})`);
    // E o alto do tronco chega no topo do raio.
    let maisAlto = -Infinity;
    for (let i = 0; i < bolt.count; i++) if (bolt.trunk[i]) maisAlto = Math.max(maisAlto, bolt.ay[i]);
    assert.ok(perto(maisAlto, bolt.topY), `topo do tronco ${maisAlto} (raio ${bolt.topY})`);
});

test('o raio está em coordenadas de mundo: mover a coluna move o raio', () => {
    // A prova de que não é relativo à câmera: o mesmo sorteio, em colunas
    // diferentes, dá raios deslocados pela diferença exata entre as colunas.
    const a = createBoltGeometry();
    const b = createBoltGeometry();
    buildBoltGeometry(a, 0, GROUND, 0, mulberry32(5));
    buildBoltGeometry(b, 30, GROUND, -20, mulberry32(5));
    assert.equal(b.count, a.count, 'mesmo formato');
    // Diferenças de `Float32Array`: tolerância de 1e-4 basta para «deslocou 30».
    const perto = (valor, alvo, msg) => assert.ok(Math.abs(valor - alvo) < 1e-4, `${msg}: ${valor}`);
    for (let i = 0; i < a.count; i++) {
        perto(b.ax[i] - a.ax[i], 30, `segmento ${i}: X`);
        perto(b.az[i] - a.az[i], -20, `segmento ${i}: Z`);
        perto(b.ay[i], a.ay[i], `segmento ${i}: Y não muda com XZ`);
    }
});

test('o raio é determinístico pela semente', () => {
    const a = createBoltGeometry();
    const b = createBoltGeometry();
    buildBoltGeometry(a, 3, GROUND, 3, mulberry32(99));
    buildBoltGeometry(b, 3, GROUND, 3, mulberry32(99));
    assert.equal(a.count, b.count);
    assert.deepEqual(Array.from(a.ax), Array.from(b.ax));
    assert.deepEqual(Array.from(a.bz), Array.from(b.bz));
    assert.equal(a.topY, b.topY);
    // Semente diferente, raio diferente.
    const c = createBoltGeometry();
    buildBoltGeometry(c, 3, GROUND, 3, mulberry32(100));
    assert.notDeepEqual(Array.from(a.ax), Array.from(c.ax));
});

test('6 a 9 segmentos de tronco, 1 a 3 galhos, e nada passa do buffer', () => {
    for (let seed = 1; seed <= 40; seed++) {
        const bolt = createBoltGeometry();
        buildBoltGeometry(bolt, 0, GROUND, 0, mulberry32(seed));
        let troncos = 0;
        let galhos = 0;
        for (let i = 0; i < bolt.count; i++) (bolt.trunk[i] ? troncos++ : galhos++);
        assert.ok(troncos >= BOLT_TRUNK_MIN && troncos <= BOLT_TRUNK_MAX,
            `seed ${seed}: ${troncos} segmentos de tronco`);
        assert.ok(galhos >= 1 && galhos <= 9, `seed ${seed}: ${galhos} segmentos de galho`);
        assert.ok(bolt.count <= BOLT_MAX_SEGMENTS, `seed ${seed}: ${bolt.count} > buffer`);
    }
});

test('os galhos descem na diagonal e não tocam o chão', () => {
    for (let seed = 1; seed <= 25; seed++) {
        const bolt = createBoltGeometry();
        buildBoltGeometry(bolt, 0, GROUND, 0, mulberry32(seed));
        for (let i = 0; i < bolt.count; i++) {
            if (bolt.trunk[i]) continue;
            // Cada segmento de galho desce: B (a ponta) fica abaixo de A.
            assert.ok(bolt.by[i] < bolt.ay[i], `seed ${seed}: galho ${i} não desce`);
            // E para o lado.
            const dx = bolt.bx[i] - bolt.ax[i];
            const dz = bolt.bz[i] - bolt.az[i];
            assert.ok(Math.hypot(dx, dz) > 0.05, `seed ${seed}: galho ${i} é vertical`);
            // O galho some no ar, acima da base.
            assert.ok(bolt.by[i] > bolt.baseY, `seed ${seed}: galho ${i} encostou no chão`);
        }
    }
});

test('o zigue-zague afina em direção ao solo', () => {
    const bolt = createBoltGeometry();
    buildBoltGeometry(bolt, 0, GROUND, 0, mulberry32(21));
    let base = 0;
    let topo = 0;
    let nBase = 0;
    let nTopo = 0;
    for (let i = 0; i < bolt.count; i++) {
        if (!bolt.trunk[i]) continue;
        if (bolt.by[i] < bolt.baseY + (bolt.topY - bolt.baseY) * 0.4) { base += bolt.width[i]; nBase++; }
        if (bolt.by[i] > bolt.baseY + (bolt.topY - bolt.baseY) * 0.6) { topo += bolt.width[i]; nTopo++; }
    }
    assert.ok(nBase > 0 && nTopo > 0);
    assert.ok(base / nBase > topo / nTopo, 'o raio é mais cheio perto da terra');
    // Os galhos são sempre mais finos que o tronco.
    for (let i = 0; i < bolt.count; i++) {
        if (bolt.trunk[i]) continue;
        assert.ok(bolt.width[i] <= 0.4, 'galho fino');
    }
});

test('a geometria só aloca no disparo, nunca por quadro', () => {
    // `buildBoltGeometry` escreve num objeto pré-alocado e o devolve.
    const bolt = createBoltGeometry();
    const mesmo = buildBoltGeometry(bolt, 1, GROUND, 2, mulberry32(1));
    assert.equal(mesmo, bolt, 'devolve o mesmo objeto, sem cópia');
    // Os buffers têm tamanho fixo e não crescem entre raios.
    const antes = bolt.ax.length;
    for (let seed = 1; seed <= 20; seed++) buildBoltGeometry(bolt, seed, GROUND, 0, mulberry32(seed));
    assert.equal(bolt.ax.length, antes, 'o buffer não cresce');
    assert.equal(bolt.ax.length, BOLT_MAX_SEGMENTS);
});

// ---------------------------------------------------------------------------
// 2. Pulso: piscada em pulsos discretos
// ---------------------------------------------------------------------------

test('o raio pisca em 3 ou 4 pulsos, com apagões de 25 a 45 ms', () => {
    for (let seed = 1; seed <= 30; seed++) {
        const pulse = createBoltPulse();
        startBoltPulse(pulse, mulberry32(seed));
        assert.ok(pulse.count >= 3 && pulse.count <= 4, `seed ${seed}: ${pulse.count} pulsos`);
        assert.ok(pulse.duration >= 0.40 && pulse.duration <= 0.50,
            `seed ${seed}: ${pulse.duration.toFixed(3)} s`);
        // Conta os pulsos e mede **cada apagão** percorrendo o tempo em passos
        // finos. O apagão tem de ficar entre 25 e 45 ms: acima disso o raio
        // parece piscar devagar, abaixo o olho funde os pulsos num borrão.
        const passo = 0.001;
        let ligado = 0;
        let anterior = null;
        let transicoes = 0;
        let inicioApagao = 0;
        let apagoes = 0;
        for (let t = 0; t <= pulse.duration; t += passo) {
            boltPulseAt(pulse, t);
            if (pulse.on) ligado += passo;
            if (anterior !== null && pulse.on !== anterior) {
                transicoes++;
                if (anterior === 1 && pulse.on === 0) inicioApagao = t;
                else {
                    const duracao = t - inicioApagao;
                    apagoes++;
                    assert.ok(duracao >= 0.020 && duracao <= 0.050,
                        `seed ${seed}: apagão de ${(duracao * 1000).toFixed(1)} ms`);
                }
            }
            anterior = pulse.on;
        }
        assert.ok(ligado > 0, `seed ${seed}: o raio acende`);
        assert.ok(ligado < pulse.duration, `seed ${seed}: e também apaga`);
        assert.ok(apagoes >= pulse.count - 1,
            `seed ${seed}: ${apagoes} apagões para ${pulse.count} pulsos`);
        assert.ok(transicoes >= pulse.count * 2 - 2,
            `seed ${seed}: ${transicoes} transições para ${pulse.count} pulsos`);
    }
});

test('o deslocamento lateral troca entre pulsos, e é zero quando aceso', () => {
    const pulse = createBoltPulse();
    startBoltPulse(pulse, mulberry32(4));
    const deslocamentos = new Set();
    for (let t = 0; t <= pulse.duration; t += 0.005) {
        boltPulseAt(pulse, t);
        if (pulse.on) {
            assert.equal(pulse.shift, 0, 'aceso, o raio não sai do lugar');
        } else {
            deslocamentos.add(pulse.shift);
        }
    }
    // Pelo menos dois deslocamentos distintos ao longo dos apagões: é o que dá
    // a sensação de canal se reorganizando.
    assert.ok(deslocamentos.size >= 2, `deslocamentos vistos: ${[...deslocamentos].join(', ')}`);
    for (const shift of deslocamentos) {
        assert.ok(Math.abs(shift) >= BOLT_PULSE_JITTER * 0.99, 'na ordem do jitter');
    }
});

test('dois raios não deslocam para o mesmo lado', () => {
    const a = createBoltPulse();
    const b = createBoltPulse();
    startBoltPulse(a, mulberry32(1));
    startBoltPulse(b, mulberry32(2));
    assert.equal(Math.sign(a.sign), -Math.sign(b.sign), 'o sentido alterna entre raios');
});

// ---------------------------------------------------------------------------
// 3. Seleção do ponto de impacto
// ---------------------------------------------------------------------------

test('o raio natural nunca cai perto demais do jogador', () => {
    // Buffer de segurança: 9 blocos horizontais. O teste varre muitas sementes
    // porque o erro clássico é a média passar e um sorteio azarado furar.
    const world = makeWorld(chaoPlano);
    const out = createStrikeColumn();
    for (let seed = 1; seed <= 120; seed++) {
        const random = mulberry32(seed);
        if (!chooseStrikeColumn(world, 0, 0, random, out)) continue;
        const dx = out.x + 0.5;
        const dz = out.z + 0.5;
        const distancia = Math.hypot(dx, dz);
        assert.ok(distancia >= STRIKE_SAFE_RADIUS,
            `seed ${seed}: raio a ${distancia.toFixed(2)} blocos (< ${STRIKE_SAFE_RADIUS})`);
        // E também não cai longe demais.
        assert.ok(distancia <= STRIKE_RADIUS_MAX + 1.5,
            `seed ${seed}: raio a ${distancia.toFixed(2)} blocos (> ${STRIKE_RADIUS_MAX})`);
    }
});

test('o raio cai numa coluna exposta ao céu, nunca sob telhado ou em caverna', () => {
    // Metade do mundo tem telhado a 8 blocos acima do chão; a outra metade é
    // céu aberto. O raio tem de preferir o aberto — e nunca "atravessar" o
    // telhado para atingir o chão embaixo dele.
    const world = makeWorld((x, z) => (x < 0
        ? { y: GROUND + 8, type: ID.PLANKS }   // telhado de madeira
        : { y: GROUND, type: ID.GRASS }));
    const out = createStrikeColumn();
    let comTelhado = 0;
    let total = 0;
    for (let seed = 1; seed <= 150; seed++) {
        if (!chooseStrikeColumn(world, 0, 0, mulberry32(seed), out)) continue;
        total++;
        // Com telhado, `readRainCeiling` devolve o **topo do telhado**; o raio
        // atinge a madeira (protegida) e não o chão embaixo dela. O que não pode
        // é o raio "entrar" no telhado: o Y tem de ser o do topo do telhado.
        if (out.x < 0) {
            comTelhado++;
            assert.equal(Math.round(out.y), GROUND + 9,
                'atinge o topo do telhado, não o chão debaixo dele');
        } else {
            assert.equal(Math.round(out.y), GROUND + 1, 'no aberto, atinge o chão');
            assert.equal(out.surface, RAIN_SURFACE_SOLID, 'superfície sólida, não água');
        }
    }
    assert.ok(total > 0, 'houve raios');
    // Com sete candidatas, cair sempre sob o telhado seria possível mas
    // improvável; 150 sementes deixam isso muito firme.
    assert.ok(comTelhado < total, 'ao menos parte dos raios cai no aberto');
});

test('o raio prefere o ponto mais alto — picos e copas de árvore', () => {
    // O que conta como "alvo atrativo" é decidido numa função só, e o teste
    // pergunta por ela em vez de duplicar a lista de IDs.
    assert.equal(isTreeBlock(ID.LEAVES), true);
    assert.equal(isTreeBlock(ID.LOG), true);
    assert.equal(isTreeBlock(ID.GRASS), false);
    assert.equal(isTreeBlock(ID.STONE), false);
    // Uma árvore isolada em (16, 0) com copa a 12 blocos acima do chão. Com a
    // árvore na lista de candidatas, ela ganha da grama ao lado.
    const world = makeWorld((x, z) => {
        if (x >= 15 && x <= 17 && z >= -1 && z <= 1) return { y: GROUND + 12, type: ID.LEAVES };
        return { y: GROUND, type: ID.GRASS };
    });
    const out = createStrikeColumn();
    let naCopa = 0;
    let total = 0;
    for (let seed = 1; seed <= 400; seed++) {
        if (!chooseStrikeColumn(world, 0, 0, mulberry32(seed), out)) continue;
        total++;
        if (out.x >= 15 && out.x <= 17 && out.z >= -1 && out.z <= 1) naCopa++;
    }
    assert.ok(total > 0);
    // O bônus de árvore (4) é mais fraco que a altura (12), então quem decide é
    // a altura — e é isso que se quer: o raio procura o mais alto. A árvore só
    // desempata contra um pico da mesma altura.
    assert.ok(naCopa > 0, `o raio nunca caiu na copa (${naCopa}/${total})`);
});

test('o raio sabe quando o alvo é água', () => {
    const world = makeWorld(() => ({ y: GROUND, type: ID.WATER }));
    const out = createStrikeColumn();
    let agua = 0;
    for (let seed = 1; seed <= 60; seed++) {
        if (!chooseStrikeColumn(world, 0, 0, mulberry32(seed), out)) continue;
        if (out.surface === RAIN_SURFACE_WATER) agua++;
    }
    assert.ok(agua > 0, 'a coluna de água é reconhecida');
    assert.equal(strikeEffectFor(ID.WATER), STRIKE_EFFECT.STEAM);
});

test('sem mundo carregado, nenhuma coluna é escolhida', () => {
    // `getChunk` devolvendo `null` é o mundo ainda carregando. Não há coluna —
    // e o raio precisa saber disso em vez de inventar coordenada na origem.
    const semMundo = { getChunk: () => null, getBlock: () => 0 };
    const out = createStrikeColumn();
    assert.equal(chooseStrikeColumn(semMundo, 0, 0, mulberry32(1), out), false);
    assert.equal(out.x, 0, '`out` fica zerado, não com lixo da candidata anterior');
    // E a seleção não aloca: o mesmo `out` serve para todos os sorteios.
    const comChao = makeWorld(chaoPlano);
    assert.equal(chooseStrikeColumn(comChao, 0, 0, mulberry32(2), out), true);
    assert.equal(typeof out.x, 'number');
});

test('a seleção avalia um número fixo de candidatas', () => {
    assert.ok(STRIKE_CANDIDATES >= 6 && STRIKE_CANDIDATES <= 8,
        `${STRIKE_CANDIDATES} candidatas (o pedido é 6 a 8)`);
    assert.ok(STRIKE_RADIUS_MIN >= 12 && STRIKE_RADIUS_MAX <= 68,
        `coroa de ${STRIKE_RADIUS_MIN} a ${STRIKE_RADIUS_MAX} blocos`);
});

// ---------------------------------------------------------------------------
// 4. O que o raio faz com o terreno
// ---------------------------------------------------------------------------

test('grama vira terra, folha some, areia não vira vidro (não há vidro)', () => {
    assert.equal(strikeEffectFor(ID.GRASS), STRIKE_EFFECT.SCORCH);
    assert.equal(strikeEffectFor(ID.LEAVES), STRIKE_EFFECT.LEAF);
    // O jogo não tem bloco de vidro: a areia recebe faísca, não um bloco que o
    // jogador não poderia obter. A decisão está declarada, não escondida.
    assert.equal(HAS_GLASS_BLOCK, false, 'o catálogo não tem GLASS');
    assert.equal(strikeEffectFor(ID.SAND), STRIKE_EFFECT.SPARK);
    assert.equal(SCORCH_NEIGHBORS, 2, 'até dois vizinhos de grama também queimam');
    assert.equal(LEAVES_REMOVED, 2, 'duas folhas por raio');
});

test('construções são blindadas: nenhum bloco valioso vira outra coisa', () => {
    const blindados = [
        ['tábua', ID.PLANKS], ['tronco', ID.LOG], ['mesa', ID.CRAFTING_TABLE],
        ['lã branca', ID.WOOL_BLOCK_WHITE], ['lã cinza', ID.WOOL_BLOCK_GRAY],
        ['lã preta', ID.WOOL_BLOCK_BLACK],
        ['baú', ID.CHEST], ['fornalha', ID.FURNACE],
        ['cama', ID.BED_HEAD], ['pé da cama', ID.BED_FOOT],
        ['porta', ID.WOOD_DOOR], ['porta (base)', ID.WOOD_DOOR_BOTTOM],
        ['tocha', ID.TORCH], ['pedra', ID.STONE], ['terra', ID.DIRT],
    ];
    for (const [nome, id] of blindados) {
        assert.equal(strikeEffectFor(id), STRIKE_EFFECT.SPARK, `${nome} vira faísca, não muda`);
        assert.equal(PROTECTED_BLOCKS.has(id), true, `${nome} está na blindagem`);
    }
    // E a garantia mais forte: nenhum efeito que muda bloco sai de um protegido.
    for (const id of PROTECTED_BLOCKS) {
        const efeito = strikeEffectFor(id);
        assert.ok(efeito === STRIKE_EFFECT.SPARK || efeito === STRIKE_EFFECT.STEAM,
            `bloco protegido ${id} recebeu efeito destrutivo: ${efeito}`);
    }
});

test('nenhum bloco produz fogo', () => {
    // A blindagem não é "não quebra": é "não cria fogo". Varre o catálogo.
    const efeitos = Object.values(STRIKE_EFFECT);
    assert.deepEqual(efeitos.sort(), ['glass', 'leaf', 'none', 'scorch', 'spark', 'steam'].sort());
    assert.equal(efeitos.includes('fire'), false, 'não existe efeito de fogo');
    // O módulo não conhece fogo nem propaga nada.
    const fonte = ler('src/world/world-lightning-bolt.js');
    assert.doesNotMatch(fonte, /\bFIRE\b|\bsetFire\b|\bspreadFire\b/i, 'sem fogo no módulo');
});

// ---------------------------------------------------------------------------
// 5. O raio não é filho da câmera
// ---------------------------------------------------------------------------

test('o renderizador ancora o raio na cena, não na câmera', async () => {
    // Comportamento, não texto: monta o renderizador com o Three real e olha o
    // que ele de fato criou. Um teste de regex passaria com a malha pendurada
    // na câmera desde que a string certa aparecesse em algum comentário.
    const THREE = await import('../vendor/three/three.module.js');
    const { createLightningRenderer } = await import('../src/world/world-lightning-render.js');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    scene.add(camera);
    const renderer = createLightningRenderer({ THREE, scene });
    // O grupo está na cena do mundo e **não** na câmera.
    assert.equal(renderer.group.parent, scene, 'o raio é filho da cena');
    assert.notEqual(renderer.group.parent, camera, 'e não da câmera');
    assert.equal(scene.children.includes(renderer.group), true);

    // Duas camadas com as cores e a mistura da especificação.
    assert.equal(renderer.coreMesh.material.color.getHex(), 0xf4f9ff, 'núcleo #f4f9ff');
    assert.equal(renderer.glowMesh.material.color.getHex(), 0x7fb2ff, 'aura #7fb2ff');
    assert.equal(renderer.glowMesh.material.blending, THREE.AdditiveBlending, 'aura aditiva');
    assert.equal(renderer.glowMesh.material.depthWrite, false, 'aura não escreve profundidade');
    assert.equal(renderer.coreMesh.material.depthWrite, true, 'o núcleo escreve');
    assert.equal(renderer.glowMesh.material.transparent, true);
    assert.equal(renderer.coreMesh.instanceMatrix.usage, THREE.DynamicDrawUsage,
        'buffer dinâmico, sem realocar por raio');

    // A aura é mais larga que o núcleo — é o que faz o halo existir.
    const { BOLT_CORE_MAX_WIDTH, BOLT_GLOW_MAX_WIDTH } = await import('../src/world/world-lightning-bolt.js');
    assert.ok(BOLT_GLOW_MAX_WIDTH > BOLT_CORE_MAX_WIDTH * 2, 'aura bem mais larga');
    // Mantém a rede de segurança do texto para o dia em que o módulo mudar.
    const render = ler('src/world/world-lightning-render.js');
    assert.doesNotMatch(render, /camera\.add\(/, 'nada é adicionado à câmera');
    assert.doesNotMatch(render, /\.position\.copy\(camera/, 'não copia a posição da câmera');
});

test('a matriz da instância fica em coordenadas de mundo', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createLightningRenderer } = await import('../src/world/world-lightning-render.js');
    const { createBoltGeometry, buildBoltGeometry } = await import('../src/world/world-lightning-bolt.js');
    const scene = new THREE.Scene();
    const renderer = createLightningRenderer({ THREE, scene });
    const bolt = createBoltGeometry();
    buildBoltGeometry(bolt, 40, GROUND, -30, mulberry32(6));
    renderer.setBolt(bolt, null);
    assert.equal(renderer.segments, bolt.count);
    // O centro da instância 0 tem de estar perto do raio, não na origem.
    const matrix = new THREE.Matrix4();
    renderer.coreMesh.getMatrixAt(0, matrix);
    const pos = new THREE.Vector3().setFromMatrixPosition(matrix);
    assert.ok(Math.abs(pos.x - 40.5) < 6, `X ${pos.x.toFixed(2)} longe da coluna 40`);
    assert.ok(Math.abs(pos.z + 30.5) < 6, `Z ${pos.z.toFixed(2)} longe da coluna -30`);
    assert.ok(pos.y > GROUND, `Y ${pos.y.toFixed(2)} acima do chão`);
    // E não é a posição da câmera (que nem existe aqui).
    assert.equal(renderer.group.position.x, 0, 'o grupo fica na origem do mundo');
});

test('o pulso desloca o grupo, não a geometria', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createLightningRenderer } = await import('../src/world/world-lightning-render.js');
    const renderer = createLightningRenderer({ THREE, scene: new THREE.Scene() });
    const bolt = createBoltGeometry();
    buildBoltGeometry(bolt, 0, GROUND, 0, mulberry32(2));
    renderer.setBolt(bolt, null);
    renderer.update(true, 0.18, 1);
    assert.ok(Math.abs(renderer.group.position.x - 0.18) < 1e-9, 'deslocou o grupo');
    // A piscada apagada esconde as duas camadas sem reescrever matriz nenhuma.
    renderer.update(false, 0.36, 1);
    assert.equal(renderer.coreMesh.visible, false);
    assert.equal(renderer.glowMesh.visible, false);
});

test('o relâmpago do céu deixou de seguir a câmera', () => {
    // O template antigo posicionava o raio na câmera a cada quadro. Se ele
    // voltar, o raio físico e o template brigam pelo mesmo espaço visual.
    const sky = ler('world-sky.js');
    assert.doesNotMatch(sky, /bolt\.mesh\.position\.copy\(cameraPosition\)/,
        'o raio do céu não é mais colado na câmera');
});

test('o clarão de tela cheia foi reduzido; o feixe é o protagonista', () => {
    // O clarão do céu é montado no `game-state.js` (`skyFrame.flash`): é ali que
    // a intensidade crua viraria "filtro branco" e é ali que a escala entra.
    const estado = ler('src/core/game-state.js');
    assert.match(estado, /SCREEN_FLASH_SCALE/, 'o clarão global usa a escala de redução');
    assert.match(estado, /skyFrame\.flash=\(stormLightning\?\.flash\?\?0\)\*SCREEN_FLASH_SCALE/,
        'a escala é aplicada ao clarão, não só importada');
    assert.ok(SCREEN_FLASH_SCALE <= 0.5, `clarão reduzido a ${SCREEN_FLASH_SCALE}`);
});

// ---------------------------------------------------------------------------
// Regressão do bug de 2026-12-12: `/raio` dava clarão no céu e **nenhum feixe**.
//
// Dois defeitos se somavam e nenhum dos dois aparecia nos testes anteriores:
//
// 1. **Escala dupla.** A geometria do cilindro já vinha com o raio da camada e a
//    matriz da instância escalava pela largura de novo, então a espessura final
//    era `largura²`: o núcleo de 0,24 bloco saía com 0,057 e sumia no mapa.
// 2. **Relógio do pulso acumulado.** O `impactClock` somava desde o início do
//    jogo e só era zerado quando o raio chegava — mas o pulso era lido **antes**
//    do disparo no mesmo quadro. Com o jogador há mais de ~0,4 s no mundo,
//    `clock >= duration` já era verdade e o `clear()` matava o feixe antes de ele
//    existir. Medido: 15/40 quadros visíveis em clima limpo e **0/40** com
//    `stormIntensity = 1`.
//
// O teste abaixo roda o caminho de verdade, na ordem do `game.js`: dreno do raio
// (fora das guardas) → pulso → clima. Ele falha nos dois defeitos e passa na
// correção.

test('o feixe do /raio aparece e sobrevive ao primeiro quadro', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createStormLightningSystem } = await import('../src/world/world-storm.js');
    const { createLightningRenderer } = await import('../src/world/world-lightning-render.js');

    const mundo = makeWorld(() => GROUND);
    let rodadasOk = 0;
    let quadrosVisiveis = 0;
    const RODADAS = 12;

    for (let seed = 1; seed <= RODADAS; seed++) {
        const renderer = createLightningRenderer({ THREE, scene: new THREE.Scene() });
        const storm = createStormLightningSystem({ seed });
        const playerPos = { x: 0, y: GROUND, z: 0 };
        // O jogador está no mundo há 3,3 s — era exatamente isso que estourava o
        // relógio acumulado antes do primeiro pulso.
        let impactClock = 3.3;
        assert.equal(storm.strikeAt(10, GROUND, -5, playerPos, mundo), true, 'o comando dispara');

        let vistos = 0;
        for (let q = 0; q < 60; q++) {
            // 1) Dreno do raio, fora das guardas de clima.
            if (storm.pendingTriggers > 0) {
                for (const t of storm.consumeTriggeredLightnings()) {
                    if (!t.physical) continue;
                    const f = storm.physical;
                    if (!f) continue;
                    renderer.setBolt(f.bolt, f.pulse);
                    impactClock = 0;
                }
            }
            // 2) Pulso: só avança depois que o raio está no buffer.
            if (storm.physical && renderer.segments > 0) {
                impactClock += 1 / 60;
                const p = storm.pulse;
                if (p) {
                    boltPulseAt(p, impactClock);
                    renderer.update(p.on === 1, p.shift, p.on);
                    if (impactClock >= p.duration) {
                        renderer.clear();
                        storm.clearPhysical();
                    }
                }
            }
            // 3) Clima **limpo**: `stormIntensity === 0`, como no `/raio` fora de
            //    tempestade.
            storm.update(1 / 60, 0, playerPos, mundo);
            if (renderer.coreMesh.visible) vistos++;
        }

        assert.ok(renderer.segments > 0 || vistos > 0,
            `seed ${seed}: o feixe nunca chegou ao buffer`);
        if (vistos > 0) rodadasOk++;
        quadrosVisiveis += vistos;
    }

    assert.equal(rodadasOk, RODADAS, 'o feixe aparece em todas as rodadas em clima limpo');
    assert.ok(quadrosVisiveis / RODADAS >= 8,
        `média de ${(quadrosVisiveis / RODADAS).toFixed(1)} quadros visíveis (esperado ~13)`);
});

test('a espessura final é a da especificação, não o quadrado dela', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createLightningRenderer } = await import('../src/world/world-lightning-render.js');
    const { BOLT_CORE_MAX_WIDTH, BOLT_GLOW_MAX_WIDTH } =
        await import('../src/world/world-lightning-bolt.js');

    const renderer = createLightningRenderer({ THREE, scene: new THREE.Scene() });
    const bolt = createBoltGeometry();
    buildBoltGeometry(bolt, 0, GROUND, 0, mulberry32(3));
    renderer.setBolt(bolt, null);

    // Largura final = diâmetro da **unidade** (1) × escala X da instância.
    const largura = (mesh) => {
        const matrix = new THREE.Matrix4();
        mesh.getMatrixAt(0, matrix);
        const escala = new THREE.Vector3();
        const pos = new THREE.Vector3();
        const rot = new THREE.Quaternion();
        matrix.decompose(pos, rot, escala);
        // A geometria é a unidade: diâmetro 1.
        return 1 * escala.x;
    };

    const nucleo = largura(renderer.coreMesh);
    const aura = largura(renderer.glowMesh);
    // Antes da correção: 0,057 (núcleo) e 0,414 (aura).
    assert.ok(nucleo >= 0.16 && nucleo <= 0.30, `núcleo ${nucleo.toFixed(3)} bloco`);
    assert.ok(aura >= 0.42 && aura <= 0.70, `aura ${aura.toFixed(3)} blocos`);
    assert.ok(aura > nucleo * 2, 'a aura continua bem mais larga que o núcleo');
    // E a geometria é a unidade, com raio 0,5 — a origem do bug da escala dupla.
    const raio = renderer.coreMesh.geometry.userData.baseRadius;
    assert.ok(Math.abs(raio - 0.5) < 1e-9,
        `a geometria é unitária (raio ${raio}); a largura vem da instância`);
});

test('o dreno do raio fica fora das guardas de clima e de aba oculta', () => {
    // A causa raiz do §2.1: o `setBolt` vivia dentro do bloco de clima, atrás de
    // `document.hidden` e de `worldRunning`. Um `/raio` em clima limpo dava
    // clarão e nenhum feixe.
    const jogo = ler('src/core/game.js');
    const dreno = jogo.slice(jogo.indexOf('Dreno do raio físico'));
    assert.ok(dreno.length > 0, 'o dreno existe');
    const trecho = dreno.slice(0, dreno.indexOf('Piscada do raio físico'));
    assert.match(trecho, /consumeTriggeredLightnings/, 'o dreno consome a fila');
    assert.match(trecho, /setBolt/, 'e escreve o raio no renderizador');
    assert.match(trecho, /impactClock = 0/, 'o relógio do pulso é zerado no disparo');
    // O pulso só avança depois que o raio está no buffer.
    const pulso = jogo.slice(jogo.indexOf('Piscada do raio físico'));
    assert.match(pulso, /segments > 0/, 'o pulso espera o raio entrar no buffer');
});

test('o /raio projeta ~16 blocos à frente e nunca mira abaixo do chão', () => {
    const entrada = ler('src/core/game-hud-input.js');
    // A projeção no céu: 16 blocos, e o vetor da frente é `(-sin, -cos)`.
    assert.match(entrada, /- Math\.sin\(look\.yaw\) \* 16/, 'a frente é -sin(yaw)');
    assert.match(entrada, /- Math\.cos\(look\.yaw\) \* 16/, 'a frente é -cos(yaw)');
    // A superfície resolvida no chão e o guard de y<=0.
    assert.match(entrada, /readRainCeiling\(world, x, z, null, 0\)/, 'resolve a coluna');
    assert.match(entrada, /Number\.isFinite\(teto\)/, 'coluna vazia/não carregada não vira coordenada');
    assert.match(entrada, /if \(y <= 0\) return false/, 'nunca enterra o raio abaixo do mundo');
    // O comando não consulta a intensidade da tempestade.
    const metodo = entrada.slice(entrada.indexOf('spawnLightning()'));
    const corpo = metodo.slice(0, metodo.indexOf('setWeather'));
    assert.doesNotMatch(corpo, /stormIntensity/, 'o comando não depende da tempestade');
});
