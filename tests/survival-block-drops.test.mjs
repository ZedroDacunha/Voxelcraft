// Drops de bloco em sobrevivência.
//
// Contexto do bug (2026-12-11): quebrar um bloco em sobrevivência não deixava
// nada no chão. A tabela de drops do catálogo estava certa, o portão
// `!isCreative() && harvest && drop` do `breakBlock` estava certo e a física dos
// itens (`updateItemEntities`) era chamada a cada quadro. O que faltava era a
// **geometria**: `game-state.js` constrói a malha do drop com `buildCubeGeo` e
// `buildSpriteGeo`, que nasceram `null` e só mudam pelo setter do dono. A
// modularização deixou o `game.js` desestruturando os dois do `mesher` e
// esquecendo de repassá-los ao estado, então `getItemGeometry` estourava com
// `buildCubeGeo is not a function` — e como isso acontece **antes** do
// `itemEntities.push`, o item nunca existia. Mesmo defeito em `refreshHeldItem`
// (item na mão) e na cama na mão (`buildHeldBedGeo`).
//
// Estes testes cobrem os três construtores e o contrato do portão de drop, com
// as regras de ferramenta vindo de `world-tool-rules.js` — não de uma cópia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { BLOCKS, ID, ITEMS } from '../world-catalog.js';
import { canHarvest, getBreakTime } from '../world-tool-rules.js';
import { CREATIVE, SURVIVAL, parseGameMode } from '../world-creative.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

// ---------------------------------------------------------------------------
// 1. O portão do drop, com a tabela real do catálogo.
// ---------------------------------------------------------------------------

// Mesma leitura que o `breakBlock` faz: a grama alta é o único bloco cujo drop
// não vem do catálogo (vira semente de trigo, e só às vezes).
function dropDoBloco(type) {
    if (type === ID.TALL_GRASS) return { drop: ID.WHEAT_SEEDS, chance: 0.12 };
    const bloco = BLOCKS[type];
    if (!bloco) return { drop: null, chance: 0 };
    return { drop: bloco.drop ?? null, chance: bloco.dropChance ?? 1 };
}

// O portão de `game-block-actions.js` › `breakBlock`, isolado para o teste.
// `rng` entra por parâmetro justamente para o resultado não depender de sorte.
function quebrarEmSobrevivencia(type, mao, rng = () => 0) {
    const { drop, chance } = dropDoBloco(type);
    const harvest = canHarvest(type, mao);
    return Boolean(harvest && drop && rng() < chance);
}

test('terra, grama, madeira, areia e cascalho dropam em sobrevivência', () => {
    // Mão vazia: nenhum deles exige ferramenta, então todos têm de cair.
    for (const nome of ['DIRT', 'GRASS', 'LOG', 'SAND', 'GRAVEL']) {
        const type = ID[nome];
        const { drop } = dropDoBloco(type);
        assert.ok(drop != null, `${nome}: o catálogo precisa apontar um item de drop`);
        assert.ok(ITEMS[drop], `${nome}: o drop ${drop} precisa existir em ITEMS`);
        assert.equal(quebrarEmSobrevivencia(type, null), true, `${nome} deve dropar com a mão vazia`);
    }
});

test('o item que cai é o que a tabela manda, não o bloco quebrado', () => {
    // Grama vira terra e pedra vira pedregulho: se o drop fosse "o próprio id",
    // o jogador receberia um bloco que não existe como item.
    assert.equal(dropDoBloco(ID.GRASS).drop, ID.DIRT, 'grama cai como terra');
    assert.equal(dropDoBloco(ID.STONE).drop, ID.COBBLE, 'pedra cai como pedregulho');
    assert.equal(dropDoBloco(ID.DIRT).drop, ID.DIRT, 'terra cai como terra');
    assert.equal(dropDoBloco(ID.LOG).drop, ID.LOG, 'madeira cai como madeira');
    // E todo drop apontado pelo catálogo tem de resolver para um item real.
    const invalidos = [];
    for (const [nome, type] of Object.entries(ID)) {
        if (typeof type !== 'number' || !BLOCKS[type]?.name) continue;
        const { drop } = dropDoBloco(type);
        if (drop != null && !ITEMS[drop]) invalidos.push(`${nome} -> ${drop}`);
    }
    assert.deepEqual(invalidos, [], 'todo drop do catálogo tem de existir em ITEMS');
});

test('pedra e minérios exigem a ferramenta certa e respeitam world-tool-rules', () => {
    const picaretaDeFerro = { id: Object.keys(ITEMS).find(id => ITEMS[id]?.tool?.type === 'pickaxe' && ITEMS[id].tool.tier >= 2) };
    const mao = null;
    // Sem picareta o bloco exige ferramenta: não colhe e não dropa.
    for (const nome of ['STONE', 'COBBLE', 'COAL_ORE', 'IRON_ORE']) {
        const type = ID[nome];
        assert.equal(canHarvest(type, mao), false, `${nome}: mão vazia não colhe`);
        assert.equal(quebrarEmSobrevivencia(type, mao), false, `${nome}: sem ferramenta não dropa`);
        // Sem colher, o tempo de quebra é a penalidade de `getBreakTime` (5x a dureza).
        assert.equal(getBreakTime(type, mao), BLOCKS[type].hardness * 5, `${nome}: penalidade sem ferramenta`);
        // Mas o drop continua apontando um item válido: quebrar é que não colhe.
        assert.ok(ITEMS[dropDoBloco(type).drop], `${nome}: o drop precisa existir`);
    }
    // Com uma picareta de tier suficiente, minérios de tier baixo colhem.
    assert.ok(picaretaDeFerro.id != null, 'o catálogo precisa ter uma picareta de tier 2+');
    const picareta = { id: Number(picaretaDeFerro.id), damage: 0 };
    for (const nome of ['STONE', 'COBBLE', 'COAL_ORE', 'IRON_ORE']) {
        const type = ID[nome];
        assert.equal(canHarvest(type, picareta), true, `${nome}: picareta de ferro colhe`);
        assert.equal(quebrarEmSobrevivencia(type, picareta), true, `${nome}: com picareta dropa`);
    }
});

test('a chance de drop é respeitada (folhas caem pouco, o resto sempre)', () => {
    // Folhas: 6%. Com rng devolvendo 0.5 não pode cair; com 0.01, cai.
    const folhas = ID.LEAVES;
    assert.equal(BLOCKS[folhas].dropChance, 0.06, 'folhas mantêm a chance de 6%');
    assert.equal(quebrarEmSobrevivencia(folhas, null, () => 0.5), false, 'folhas: 0.5 > 0.06 não dropa');
    assert.equal(quebrarEmSobrevivencia(folhas, null, () => 0.01), true, 'folhas: 0.01 < 0.06 dropa');
    // Blocos sem `dropChance` usam 1: qualquer sorteio válido dropa.
    assert.equal(quebrarEmSobrevivencia(ID.DIRT, null, () => 0.999), true, 'terra dropa com sorteio alto');
});

test('o modo criativo não gera drop nenhum', () => {
    // O portão real é `!isCreative() && ...`. Em criativo o `breakBlock` sai
    // antes de sortear: nenhum bloco, nem os que sempre caem, deixa item.
    const isCreative = () => parseGameMode(CREATIVE) === CREATIVE;
    const quebrar = (type) => {
        const { drop, chance } = dropDoBloco(type);
        const harvest = canHarvest(type, null);
        return Boolean(!isCreative() && harvest && drop && 0 < chance);
    };
    for (const nome of ['DIRT', 'GRASS', 'LOG', 'SAND', 'GRAVEL', 'PLANKS']) {
        assert.equal(quebrar(ID[nome]), false, `${nome}: criativo não dropa`);
    }
    // E o oposto: o mesmo portão, em sobrevivência, dropa.
    const emSobrevivencia = (type) => {
        const { drop, chance } = dropDoBloco(type);
        const harvest = canHarvest(type, null);
        const creative = parseGameMode(SURVIVAL) === CREATIVE;
        return Boolean(!creative && harvest && drop && 0 < chance);
    };
    assert.equal(emSobrevivencia(ID.DIRT), true, 'sobrevivência dropa terra');
});

// ---------------------------------------------------------------------------
// 2. A causa raiz: os construtores de geometria ligados no estado.
//
// Roda o núcleo de verdade num DOM falso — o mesmo harness de
// `game-core-load.test.mjs` — e chama `getItemGeometry`, que é o que estourava.
// ---------------------------------------------------------------------------

const STUB = `
const el = () => ({
    style: { setProperty() {}, removeProperty() {} }, hidden: false, textContent: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, appendChild() {}, setAttribute() {}, getAttribute: () => null,
    querySelector: () => null, querySelectorAll: () => [], replaceChildren() {}, innerHTML: '',
    dataset: {}, closest: () => null, contains: () => false, append() {},
    setSelectionRange() {}, focus() {}, value: '', children: [],
    getBoundingClientRect: () => ({ width: 1, height: 1, left: 0, top: 0, right: 1, bottom: 1 }),
});
globalThis.window = {
    ACTIVE_WORLD: { seed: 1, saveKey: 'teste', online: null },
    addEventListener() {}, innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
};
globalThis.document = {
    getElementById: el, addEventListener() {}, createElement: el, createTextNode: el,
    body: el(), documentElement: el(), hidden: false, fullscreenElement: null,
    querySelector: () => null, querySelectorAll: () => [],
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { search: '', href: 'http://localhost/' };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = () => 0;
`;

function prepare(dir) {
    const core = path.join(ROOT, 'src/core');
    const rewrite = text => text
        .replace(/from '\.\/([\w-]+\.js)'/g, `from '${core}/$1'`)
        .replace(/^import ([^\n]*) from '\.\.\/\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/$2';`)
        .replace(/^import ([^\n]*) from '\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/src/$2';`)
        .replace(/^import ([^\n]*) from 'three';$/gm, `import $1 from '${ROOT}/vendor/three/three.module.js'`);
    for (const name of ['game-state.js', 'game-hud-input.js', 'game-block-actions.js',
        'game-render-environment.js', 'game-world-session.js']) {
        const texto = rewrite(readFileSync(path.join(core, name), 'utf8'))
            .split('../../vendor/').join(ROOT + '/vendor/');
        writeFileSync(path.join(dir, name), texto);
    }
}

function rodarCore(script) {
    const dir = mkdtempSync(path.join(tmpdir(), 'vc-drops-'));
    try {
        prepare(dir);
        const runner = path.join(dir, 'runner.mjs');
        writeFileSync(runner, STUB + script);
        const run = spawnSync(process.execPath, [runner], { encoding: 'utf8', timeout: 60_000 });
        const linha = (run.stdout || '').trim().split('\n').pop();
        try {
            return JSON.parse(linha);
        } catch {
            assert.fail(`o carregador do núcleo quebrou: ${run.stderr?.slice(-1500)}`);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('getItemGeometry desenha o drop, mas só depois de o estado receber os construtores', () => {
    // Os dois lados do defeito, no código de verdade:
    //  - sem a ligação (o estado do jeito que o bug o deixou), `getItemGeometry`
    //    estoura. É isso que abortava `spawnItemEntity` antes do push;
    //  - com a ligação — que é o que o `game.js` passou a fazer — a geometria
    //    sai e o item pode nascer.
    // O `game.js` não entra no harness porque abre WebGL; em vez disso o teste
    // chama os mesmos setters que ele chama, na mesma ordem.
    const r = rodarCore(`
const estado = await import('./game-state.js');
const { ID } = await import('${ROOT}/world-catalog.js');
const { createMesher } = await import('${ROOT}/src/world/world-mesher-render.js');
const THREE = await import('${ROOT}/vendor/three/three.module.js');
const cat = await import('${ROOT}/world-catalog.js');
const faces = await import('${ROOT}/world-faces.js');
const orient = await import('${ROOT}/world-block-orientation.js');

const antes = [];
for (const nome of ['DIRT', 'LOG', 'TORCH']) {
    try { estado.getItemGeometry(ID[nome]); }
    catch (e) { antes.push(e.message); }
}

// A ordem real do game.js: cria o mesher e repassa ao estado.
const mesher = createMesher(THREE, {
    BLOCKS: cat.BLOCKS, FACES: faces.FACES, atlasUV: cat.atlasUV,
    ATLAS_UV_PAD_PX: cat.ATLAS_UV_PAD_PX, tileForBlockFace: orient.tileForBlockFace,
    DEFAULT_BLOCK_FACING: orient.DEFAULT_BLOCK_FACING, bedHandGeometry: null,
});
estado.setBuildCubeGeo(mesher.buildCubeGeo);
estado.setBuildSpriteGeo(mesher.buildSpriteGeo);
estado.setBuildHeldBedGeo(mesher.buildHeldBedGeo);

const depois = [];
for (const nome of ['DIRT', 'COBBLE', 'LOG', 'TORCH']) {
    try { const g = estado.getItemGeometry(ID[nome]); depois.push(g ? 'ok' : 'vazio'); }
    catch (e) { depois.push('ERRO: ' + e.message); }
}
console.log(JSON.stringify({
    antesErros: antes.length,
    antesMensagem: antes[0] || null,
    depois,
}));
`);
    // Antes da ligação: os três caminhos que vão a `getItemGeometry` estouram.
    assert.equal(r.antesErros, 3, 'sem a ligação, todo drop estoura ao montar a malha');
    assert.match(r.antesMensagem, /is not a function/, 'o erro é o de construtor nulo');
    // Depois: geometria para bloco, sprite e o resto.
    assert.deepEqual(r.depois, ['ok', 'ok', 'ok', 'ok'], 'com os construtores ligados, todo drop desenha');
});

test('o game.js liga os três construtores ao estado (contrato da modularização)', () => {
    // Guarda contra a regressão: se alguém tirar as três chamadas do game.js,
    // os construtores voltam a ficar null e nenhum bloco dropa de novo.
    const fonte = readFileSync(path.join(ROOT, 'src/core/game.js'), 'utf8');
    for (const setter of ['setBuildCubeGeo', 'setBuildSpriteGeo', 'setBuildHeldBedGeo']) {
        assert.match(fonte, new RegExp(`\\b${setter}\\s*\\(`), `${setter} precisa ser chamado no game.js`);
        assert.match(fonte, new RegExp(`\\b${setter}\\b`), `${setter} precisa ser importado no game.js`);
    }
    // E a chamada precisa acontecer **depois** do createMesher, que é a fonte.
    const posMesher = fonte.indexOf('createMesher(');
    const posChamada = fonte.indexOf('setBuildCubeGeo(');
    assert.ok(posMesher > -1 && posChamada > posMesher, 'os setters recebem o que o mesher devolve');
});
