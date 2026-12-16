// Shaders de ambiente (GLSL na GPU): capim/folhagem e água.
//
// Três frentes, todas determinísticas e sem GPU:
//   1. os atributos `aWindWeight` e `aWaterTop` que o mesher escreve;
//   2. a transferência deles pelos Web Workers e o anexo na geometria;
//   3. o encadeamento de `onBeforeCompile` / `customProgramCacheKey`.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { BLOCKS, ID, ATLAS_COLUMNS, ATLAS_ROWS } from '../world-catalog.js';
import { CHUNK_SIZE as S, WORLD_HEIGHT as H } from '../world-save-settings.js';
import { buildChunkMeshBuffers, extractChunkMeshSnapshot, meshResultTransfers } from '../src/world/world-mesher.js';
import {
    configureGrassWindShader, configureWaterShader, environmentUniforms,
    updateEnvironmentUniforms, STORM_WIND_BOOST,
} from '../src/world/world-mesher-render.js';
import { updateChunkGeometry } from '../world-mesh-buffers.js';
import { windSwayAmount } from '../world-wind.js';

// ---------------------------------------------------------- fixture de chunk

const chunk = (cx = 0, cz = 0) => ({
    cx, cz, maxY: 5, revision: 0,
    data: new Uint8Array(S * S * H),
    skyLight: new Uint8Array(S * S * H).fill(15),
    blockLight: new Uint8Array(S * S * H),
});
const put = (c, x, y, z, id) => {
    c.data[x + z * S + y * S * S] = id;
    if (y > c.maxY) c.maxY = y;
};
// Sem vizinhos: o halo vira parede sólida, então os blocos vão para o miolo
// do chunk e todas as faces ficam expostas.
const snapshot = c => extractChunkMeshSnapshot(c, () => undefined);

/** Agrupa os pesos por posição exata do vértice: quem divide aresta tem que
 *  ler o mesmo número, senão a folhagem empilhada rasga no meio. */
function weightsByRow(result) {
    const seen = new Map();
    const rows = new Map();
    for (let i = 0; i < result.vertexCount; i++) {
        const x = result.positions[i * 3], y = result.positions[i * 3 + 1], z = result.positions[i * 3 + 2];
        const weight = result.aWindWeight[i];
        assert.ok(weight === 0 || weight === 1, `peso fora de {0,1}: ${weight}`);
        const key = `${x}|${y}|${z}`;
        if (seen.has(key)) assert.equal(seen.get(key), weight, `aresta ${key} com pesos diferentes`);
        else seen.set(key, weight);
        if (!rows.has(y)) rows.set(y, new Set());
        rows.get(y).add(weight);
    }
    return rows;
}

// ------------------------------------------------- 1. atributos no mesher

test('aWindWeight: 0 na raiz e 1 na ponta de um tufo isolado', () => {
    const c = chunk();
    put(c, 8, 5, 8, ID.LEAVES);
    const result = buildChunkMeshBuffers(snapshot(c));
    assert.ok(result.vertexCount > 0, 'a malha recortada existe');
    assert.equal(result.aWindWeight.length, result.vertexCount, 'um float por vértice');
    const rows = weightsByRow(result);
    assert.equal(rows.get(5).values().next().value, 0, 'base presa ao solo');
    assert.equal(rows.get(6).values().next().value, 1, 'ponta solta');
    assert.ok([...rows.values()].some(set => set.has(0)) && [...rows.values()].some(set => set.has(1)));
});

test('aWindWeight é função da aresta: coluna de dois blocos não rasga', () => {
    const c = chunk();
    put(c, 8, 5, 8, ID.LEAVES);
    put(c, 8, 6, 8, ID.LEAVES);
    const result = buildChunkMeshBuffers(snapshot(c));
    const rows = weightsByRow(result);
    // A aresta em y=6 é topo de um bloco e base do outro: os dois lados
    // leem a mesma célula (folha) e por isso recebem 0 dos dois lados.
    assert.deepEqual([...rows.get(6)], [0], 'emenda interna sem fresta');
    assert.deepEqual([...rows.get(5)], [0], 'raiz da coluna');
    assert.deepEqual([...rows.get(7)], [1], 'só o topo exposto verga');
});

test('aWindWeight fica em 0 fora da malha recortada (pedra e porta)', () => {
    const c = chunk();
    put(c, 4, 5, 4, ID.STONE);
    put(c, 6, 5, 6, ID.WOOD_DOOR_BOTTOM);
    put(c, 6, 6, 6, ID.WOOD_DOOR_TOP);
    const result = buildChunkMeshBuffers(snapshot(c));
    assert.ok(result.vertexCount > 0, 'pedra e porta geram malha');
    for (let i = 0; i < result.vertexCount; i++) {
        const at = `(${result.positions[i * 3]}, ${result.positions[i * 3 + 1]}, ${result.positions[i * 3 + 2]})`;
        assert.equal(result.aWindWeight[i], 0, `só o recorte balança — vértice em ${at}`);
        assert.equal(result.aWaterTop[i], 0, `sem água neste chunk — vértice em ${at}`);
    }
});

test('aWaterTop: 1 só na superfície superior (+Y), 0 nas laterais e na base', () => {
    assert.equal(BLOCKS[ID.WATER].render, 'liquid', 'WATER é o grupo da água');
    const c = chunk();
    put(c, 4, 5, 4, ID.WATER);
    const result = buildChunkMeshBuffers(snapshot(c));
    assert.ok(result.waterIndexCount > 0, 'o grupo de água existe');
    let exposed = 0;
    for (let i = 0; i < result.vertexCount; i++) {
        const isTop = result.normals[i * 3 + 1] === 1;
        assert.equal(result.aWaterTop[i], isTop ? 1 : 0,
            `vértice ${i} (normal.y=${result.normals[i * 3 + 1]})`);
        if (isTop) exposed++;
    }
    assert.equal(exposed, 4, 'um quadro de topo, quatro vértices');
    assert.equal(result.aWaterTop.length, result.vertexCount, 'um float por vértice');
});

// ------------------------------------- 2. workers, pool e geometria

test('os dois buffers entram na lista de Transferable do worker', () => {
    const c = chunk();
    put(c, 8, 5, 8, ID.LEAVES);
    put(c, 4, 5, 4, ID.WATER);
    const result = buildChunkMeshBuffers(snapshot(c));
    const transfer = meshResultTransfers(result);
    assert.equal(transfer.length, new Set(transfer).size, 'sem duplicados');
    assert.ok(transfer.includes(result.aWindWeight.buffer), 'aWindWeight transferível');
    assert.ok(transfer.includes(result.aWaterTop.buffer), 'aWaterTop transferível');
    // O structuredClone com transfer detacha os buffers de origem: é a prova
    // de que eles realmente saem da thread principal.
    const copy = structuredClone(result, { transfer });
    assert.equal(result.aWindWeight.byteLength, 0, 'buffer desanexado da origem');
    assert.equal(result.aWaterTop.byteLength, 0, 'idem para a superfície');
    assert.equal(copy.aWindWeight.length, copy.vertexCount, 'cópia intacta');
    assert.equal(copy.aWaterTop.length, copy.vertexCount);
    assert.ok(copy.aWindWeight.some(value => value === 1), 'o peso da ponta viajou junto');
});

test('a geometria do chunk recebe os dois atributos com 1 componente', () => {
    const c = chunk();
    put(c, 8, 5, 8, ID.LEAVES);
    put(c, 4, 5, 4, ID.WATER);
    const result = buildChunkMeshBuffers(snapshot(c));
    const geometry = updateChunkGeometry(THREE, null, result);
    for (const name of ['aWindWeight', 'aWaterTop']) {
        const attribute = geometry.getAttribute(name);
        assert.ok(attribute, `${name} anexado`);
        assert.equal(attribute.itemSize, 1);
        assert.equal(attribute.count, result.vertexCount);
    }
    // Reaproveita a geometria no remesh: os atributos continuam lá.
    const again = updateChunkGeometry(THREE, geometry, buildChunkMeshBuffers(snapshot(c)));
    assert.equal(again, geometry);
    assert.ok(again.getAttribute('aWindWeight').count > 0);
});

// --------------------------------------------- 3. encadeamento GLSL

function fakeMaterial() {
    const calls = [];
    return {
        calls,
        onBeforeCompile(shader) {
            calls.push('anterior');
            shader.vertexShader += '\n// anterior';
            shader.fragmentShader += '\n// anterior';
        },
        customProgramCacheKey() { return 'base-key'; },
    };
}

test('configureGrassWindShader encadeia o callback e a chave anteriores', () => {
    const material = fakeMaterial();
    configureGrassWindShader(material);
    assert.equal(material.customProgramCacheKey(), 'base-key-grass-wind-glsl-v1');
    assert.equal(material.customProgramCacheKey(), 'base-key-grass-wind-glsl-v1', 'chave estável');
    assert.deepEqual(material.defaultAttributeValues.aWindWeight, [0], 'geometria sem atributo fica neutra');

    const shader = {
        uniforms: {},
        vertexShader: '#include <common>\n#include <begin_vertex>\nvoid main() {}',
        fragmentShader: '#include <common>\nvoid main() {}',
    };
    material.onBeforeCompile(shader, null);
    assert.deepEqual(material.calls, ['anterior'], 'o callback anterior roda antes');
    assert.match(shader.vertexShader, /\/\/ anterior/, 'e o que ele escreveu continua lá');
    assert.match(shader.vertexShader, /attribute float aWindWeight;/);
    assert.match(shader.vertexShader, /uniform float uTime;\nuniform float uWindStrength;/);
    assert.match(shader.vertexShader, /transformed\.x \+= windBend;/);
    assert.match(shader.vertexShader, /transformed\.z \+= windBend \* 0\.6;/);
    assert.match(shader.vertexShader, /modelMatrix\[3\]/, 'fase contínua entre chunks');
    assert.equal(shader.uniforms.uTime, environmentUniforms.uTime, 'uniform compartilhado');
    assert.equal(shader.uniforms.uWindStrength, environmentUniforms.uWindStrength);
});

test('configureWaterShader encadeia e monta a UV presa à célula TILE.WATER', () => {
    const material = fakeMaterial();
    const atlas = { name: 'atlas-de-teste' };
    configureWaterShader(THREE, material, { atlas });
    assert.equal(material.customProgramCacheKey(), 'base-key-water-glsl-v1');
    assert.deepEqual(material.defaultAttributeValues.aWaterTop, [0]);

    const shader = {
        uniforms: {},
        vertexShader: '#include <fog_pars_vertex>\nvoid main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: '#include <common>\nvoid main() { gl_FragColor = vec4(water, alpha); }',
    };
    material.onBeforeCompile(shader, null);
    assert.deepEqual(material.calls, ['anterior']);
    assert.match(shader.vertexShader, /\/\/ anterior/);

    assert.equal(shader.uniforms.uTime, environmentUniforms.uTime);
    assert.equal(shader.uniforms.uWaterAtlas.value, atlas);
    assert.equal(shader.uniforms.uWaterAtlasGrid.value.x, ATLAS_COLUMNS);
    assert.equal(shader.uniforms.uWaterAtlasGrid.value.y, ATLAS_ROWS);
    assert.ok(shader.uniforms.uWaterAtlasCell.value.x >= 0 && shader.uniforms.uWaterAtlasCell.value.x < ATLAS_COLUMNS);
    assert.ok(shader.uniforms.uWaterAtlasCell.value.y >= 0 && shader.uniforms.uWaterAtlasCell.value.y < ATLAS_ROWS);

    assert.match(shader.vertexShader, /attribute float aWaterTop;/);
    assert.match(shader.vertexShader, /varying float vWaterCrest;/);
    assert.match(shader.vertexShader, /aWaterTop \* uWindStrength/, 'só a superfície exposta ondula');
    assert.match(shader.vertexShader, /waterVertex\.y \+= waterCrest \* 0\.5;/);
    assert.match(shader.vertexShader, /#include <fog_pars_vertex>/, 'âncora original preservada');

    assert.match(shader.fragmentShader, /uniform sampler2D uWaterAtlas;/);
    assert.match(shader.fragmentShader, /fract\(waterPosition\.xz/, 'fract() trava a amostra no tile');
    assert.match(shader.fragmentShader, /\/ uWaterAtlasGrid/, 'divide pela grade do atlas');
    assert.match(shader.fragmentShader, /max\(vWaterCrest, 0\.0\)/, 'realce só nas cristas positivas');
    assert.match(shader.fragmentShader, /gl_FragColor = vec4\(water, alpha\);/, 'saída preservada');
});

test('sem atlas o shader da água continua declarando a crista, sem sampler', () => {
    const material = fakeMaterial();
    configureWaterShader(THREE, material);
    const shader = {
        uniforms: {},
        vertexShader: '#include <fog_pars_vertex>\nvoid main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: '#include <common>\nvoid main() { gl_FragColor = vec4(water, alpha); }',
    };
    material.onBeforeCompile(shader, null);
    assert.ok(!('uWaterAtlas' in shader.uniforms));
    assert.ok(!/uWaterAtlas/.test(shader.fragmentShader));
    assert.match(shader.fragmentShader, /max\(vWaterCrest, 0\.0\)/);
});

// ------------------------------------------------ 4. uniforms por quadro

test('updateEnvironmentUniforms escreve só uTime e uWindStrength', () => {
    assert.equal(updateEnvironmentUniforms({ time: 1.5, wind: 0.5 }), environmentUniforms);
    assert.equal(environmentUniforms.uTime.value, 1.5);
    assert.equal(environmentUniforms.uWindStrength.value, windSwayAmount(0.5));

    const tempestade = updateEnvironmentUniforms({ time: 2, wind: 0.5, storm: 1 }).uWindStrength.value;
    assert.equal(tempestade, windSwayAmount(0.5) * (1 + STORM_WIND_BOOST), 'tempestade amplia a amplitude');

    // Efeitos gráficos desligados: o número vai a zero, os objetos de uniforme
    // são os mesmos e nenhuma string de shader muda — logo, nada recompila.
    const desligado = updateEnvironmentUniforms({ time: 3, wind: 1, storm: 1, effects: false });
    assert.equal(desligado.uWindStrength.value, 0, 'efeitos desligados: amplitude zero');
    assert.equal(desligado.uTime.value, 3, 'o tempo segue andando');
    assert.equal(desligado, environmentUniforms, 'mesmos objetos de uniforme (nada recompila)');

    assert.equal(updateEnvironmentUniforms({ time: NaN }).uTime.value, 0, 'tempo inválido vira 0');
    assert.equal(updateEnvironmentUniforms({ time: 4, wind: NaN }).uWindStrength.value, windSwayAmount(0));
    assert.equal(updateEnvironmentUniforms({ time: 4, wind: 9 }).uWindStrength.value, windSwayAmount(1), 'recorta em 1');
});
