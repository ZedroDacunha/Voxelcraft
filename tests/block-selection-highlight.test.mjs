import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from '../vendor/three/three.module.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';
import {
    configureBlockSelection, updateBlockSelection,
    BLOCK_SELECTION_FILL, BLOCK_SELECTION_EDGE, BLOCK_SELECTION_EDGE_WIDTH, BLOCK_SELECTION_CEILING,
} from '../world-block-selection.js';

// ---------------------------------------------------------------- referência
// O destaque do bloco mirado não é uma caixa desenhada por cima do terreno: é um
// passe de shader no material do próprio chunk (`world-block-selection.js`), que
// pinta de branco só os fragmentos do voxel apontado. Por isso os critérios de
// "sem draw call extra" e "sem alocação no loop" valem para o patch inteiro, e
// `depthWrite`/`transparent`/`polygonOffset` de um material de overlay não se
// aplicam — não existe overlay. O que garante a ausência de Z-fighting é a
// amostra deslocada 0,0001 na direção da normal (`position - normal * 0.0001`),
// que decide de quem é a face na divisa sem inflar a caixa do voxel.
//
// Números de projeto: miolo da face em BLOCK_SELECTION_FILL (0,07 — faixa pedida
// 0,06–0,12) e contorno das arestas em BLOCK_SELECTION_EDGE (0,34 — faixa
// 0,28–0,40) com BLOCK_SELECTION_EDGE_WIDTH (0,04 bloco ≈ 2–4 px) de espessura,
// sempre abaixo do teto de arte 245/255 do GUIA-DE-ARTE §13.2.
const ALBEDO = {
    pedraCaverna: [0.10, 0.10, 0.10],   // pedra no breu, sombra de voxel 0,18
    pedraNoite: [0.25, 0.25, 0.25],
    gramaBloco: [0.35, 0.48, 0.30],
    areiaSol: [0.90, 0.88, 0.80],       // albedo 0,672 sob sol a pino
    laBranca: [0.95, 0.95, 0.95],
    tetoArte: [BLOCK_SELECTION_CEILING, BLOCK_SELECTION_CEILING, BLOCK_SELECTION_CEILING],
};

const CHUNK_SIZE = 16;

// Stub com os includes que os patches do terreno substituem (mesmo formato dos
// testes de areia e de luz do capim).
function stubShader() {
    return {
        uniforms: {},
        vertexShader: '#include <common>\n#include <uv_vertex>\n#include <color_vertex>\n#include <begin_vertex>',
        fragmentShader: '#include <common>\n#include <map_fragment>\n#include <color_fragment>\n#include <colorspace_fragment>',
    };
}

function patchedMaterial(center, options = {}) {
    const material = new THREE.MeshLambertMaterial({ map: new THREE.Texture(), vertexColors: true });
    if (options.torch) configureTorchFlicker(material, null);
    configureBlockSelection(material, center, options.transformed ?? false, options.preserveTint ?? false);
    const shader = stubShader();
    material.onBeforeCompile(shader, null);
    return { material, shader };
}

// Espelho das duas linhas de GLSL injetadas no vertex shader. Cada caso devolve o
// deslocamento do fragmento em relação ao centro do voxel apontado, no espaço de
// mundo — que é o que a máscara `all(lessThan(abs(...), vec3(0.5)))` compara.
function selectionOffset(kind, { center, meshPosition, instancePosition, position, normal, modelMatrix }) {
    if (kind === 'instanced') {
        // vSelectionOffset = modelMatrix[3].xyz - uSelectionCenter + instanceMatrix[3].xyz + vec3(0.0, 0.5, 0.0)
        return meshPosition.clone().sub(center).add(instancePosition).add(new THREE.Vector3(0, 0.5, 0));
    }
    const local = position.clone().sub(normal.clone().multiplyScalar(0.0001));
    if (kind === 'model') {
        // vSelectionOffset = (modelMatrix[3].xyz - uSelectionCenter) + mat3(modelMatrix) * (position - normal * 0.0001)
        return new THREE.Vector3().setFromMatrixPosition(modelMatrix).sub(center)
            .add(local.applyMatrix3(new THREE.Matrix3().setFromMatrix4(modelMatrix)));
    }
    // vSelectionOffset = (modelMatrix[3].xyz - uSelectionCenter) + position - normal * 0.0001
    return meshPosition.clone().sub(center).add(local);
}

const inside = (offset) => Math.abs(offset.x) < 0.5 && Math.abs(offset.y) < 0.5 && Math.abs(offset.z) < 0.5;

// ------------------------------------------------------------------- centro
test('alvo vira o centro do voxel e some do mundo sem hit', () => {
    const center = new THREE.Vector3();
    assert.equal(updateBlockSelection(center, { x: 20, y: 64, z: 35 }), undefined);
    assert.deepEqual(center.toArray(), [20.5, 64.5, 35.5], 'centro do voxel, não o canto');
    updateBlockSelection(center, null);
    assert.deepEqual(center.toArray(), [0, -2, 0], 'y negativo fica fora do mundo');
    updateBlockSelection(center, { x: -3, y: 8, z: -7 });
    assert.deepEqual(center.toArray(), [-2.5, 8.5, -6.5], 'coordenadas negativas também');
});

// ------------------------------------------------------------- faixas de projeto
test('opacidade do preenchimento e do contorno ficam nas faixas de projeto', () => {
    assert.ok(BLOCK_SELECTION_FILL >= 0.06 && BLOCK_SELECTION_FILL <= 0.12,
        `preenchimento ${BLOCK_SELECTION_FILL} fora de 0,06–0,12`);
    assert.ok(BLOCK_SELECTION_FILL <= 0.15, 'o teste de aceite pede preenchimento ≤ 0,15');
    assert.ok(BLOCK_SELECTION_EDGE >= 0.28 && BLOCK_SELECTION_EDGE <= 0.40,
        `contorno ${BLOCK_SELECTION_EDGE} fora de 0,28–0,40`);
    assert.ok(BLOCK_SELECTION_EDGE > BLOCK_SELECTION_FILL * 2,
        'o contorno precisa se destacar do miolo para o alvo continuar legível no breu');
    assert.ok(BLOCK_SELECTION_EDGE_WIDTH > 0 && BLOCK_SELECTION_EDGE_WIDTH <= 0.08,
        `contorno de ${BLOCK_SELECTION_EDGE_WIDTH} bloco não é uma borda fina`);
    assert.ok(BLOCK_SELECTION_CEILING <= 245 / 255 + 1e-12, 'teto de arte do GUIA-DE-ARTE §13.2');
});

// -------------------------------------------------------------------- GLSL
test('o shader usa as constantes, máscara estrita e nenhum overlay', () => {
    const center = new THREE.Vector3();
    const { material, shader } = patchedMaterial(center);
    const fill = BLOCK_SELECTION_FILL.toFixed(2), edge = BLOCK_SELECTION_EDGE.toFixed(2);
    const margin = (0.5 - BLOCK_SELECTION_EDGE_WIDTH).toFixed(4);
    const ramp = (BLOCK_SELECTION_EDGE / BLOCK_SELECTION_EDGE_WIDTH).toFixed(4);
    const ceiling = BLOCK_SELECTION_CEILING.toFixed(4);

    assert.match(shader.fragmentShader,
        new RegExp(`max\\(${fill}, min\\(${edge}, selBand \\* ${ramp}\\)\\)`), 'peso vem das constantes');
    assert.match(shader.fragmentShader, new RegExp(`abs\\(selOffset\\) - vec3\\(${margin}\\)`),
        'espessura do contorno vem das constantes');
    assert.match(shader.fragmentShader, new RegExp(`\\(${ceiling} - selBright\\)`), 'teto de arte no shader');
    assert.match(shader.fragmentShader, /all\(lessThan\(abs\(vSelectionOffset\), vec3\(0\.5\)\)\)/,
        'só o voxel apontado é pintado — os três eixos dentro da célula');
    assert.match(shader.fragmentShader,
        /mix\(gl_FragColor\.rgb, vec3\(1\.0\), blockSelectionWeight\(vSelectionOffset, gl_FragColor\.rgb\)\)/);
    assert.match(shader.vertexShader, /modelMatrix\[3\]\.xyz - uSelectionCenter/,
        'a tradução do chunk entra no deslocamento: a geometria do mesher é local');
    assert.match(shader.vertexShader, /position - normal \* 0\.0001/,
        'a face na divisa pertence ao bloco atrás da normal, sem inflar a caixa');
    assert.match(shader.vertexShader, /instanceMatrix\[3\]\.xyz \+ vec3\(0\.0, 0\.5, 0\.0\)/,
        'a raiz da instância identifica o tufo inteiro, inclusive a ponta levada pelo vento');
    assert.equal(shader.uniforms.uSelectionCenter.value, center, 'o uniform é o centro compartilhado');
    assert.match(material.customProgramCacheKey(), /-block-selection-v3$/, 'fonte nova, chave nova');

    // Nada de malha/material de contorno: o patch só reescreve o shader, então o
    // terreno continua opaco e dono do próprio depth buffer — não existe overlay
    // para ter `depthWrite: false`, e o Z-fighting é resolvido no deslocamento da
    // normal, não com polygonOffset.
    assert.equal(material.transparent, false, 'o terreno continua opaco');
    assert.equal(material.depthWrite, true, 'quem escreve profundidade é o próprio terreno');
    assert.equal(material.side, THREE.FrontSide, 'nenhuma face extra foi ligada');
});

test('capim preserva o tint: ganho de brilho, sem branco por cima', () => {
    const center = new THREE.Vector3();
    const { material, shader } = patchedMaterial(center, { preserveTint: true });
    assert.match(shader.fragmentShader, /gl_FragColor\.rgb \*= 1\.10/);
    assert.doesNotMatch(shader.fragmentShader, /mix\(gl_FragColor\.rgb, vec3\(1\.0\)/,
        'o verde do tufo não pode ser lavado');
    assert.doesNotMatch(shader.fragmentShader, /blockSelectionWeight/);
    assert.match(material.customProgramCacheKey(), /-block-selection-v3-tint$/);
});

test('encadeia com a luz de tocha sem comer o patch anterior', () => {
    const center = new THREE.Vector3();
    const { material, shader } = patchedMaterial(center, { torch: true });
    assert.ok(shader.uniforms.uTorchTime, 'a cintilação sobrevive');
    assert.ok(shader.uniforms.uSelectionCenter);
    assert.match(shader.fragmentShader, /voxelWarmLight/, 'o include da luz continua lá');
    assert.match(material.customProgramCacheKey(), /voxel-torch-flicker/);
    assert.match(material.customProgramCacheKey(), /-block-selection-v3$/);
});

// ------------------------------------------------------------------- números
// Os literais são lidos do GLSL gerado: se alguém mexer numa constante sem mexer
// no shader (ou vice-versa), este teste falha junto.
function weightFromShader(fragmentShader) {
    const margin = Number(/abs\(selOffset\) - vec3\(([0-9.]+)\)/.exec(fragmentShader)[1]);
    const [fill, edge, ramp] = /max\(([0-9.]+), min\(([0-9.]+), selBand \* ([0-9.]+)\)\)/
        .exec(fragmentShader).slice(1).map(Number);
    const ceiling = Number(/\(([0-9.]+) - selBright\)/.exec(fragmentShader)[1]);
    return (offset, color) => {
        const excess = offset.map((value) => Math.max(Math.abs(value) - margin, 0));
        const band = excess[0] + excess[1] + excess[2] - Math.max(...excess);
        const wash = Math.max(fill, Math.min(edge, band * ramp));
        const bright = Math.max(...color);
        return Math.min(wash, Math.max(0, (ceiling - bright) / Math.max(0.0001, 1 - bright)));
    };
}

const mixWhite = (color, weight) => color.map((channel) => channel * (1 - weight) + weight);
const to255 = (color) => color.map((channel) => Math.round(channel * 255));

test('miolo discreto, aresta legível e nenhum canal acima do teto de arte', () => {
    const { shader } = patchedMaterial(new THREE.Vector3());
    const weight = weightFromShader(shader.fragmentShader);
    const mid = ALBEDO.pedraNoite;

    // Miolo da face: só o preenchimento, e ele é o valor pedido (≤ 0,15).
    const face = weight([0, 0, 0.4999], mid);
    assert.ok(Math.abs(face - BLOCK_SELECTION_FILL) < 1e-9, `miolo em ${face}`);
    assert.ok(face <= 0.15);

    // Longe da aresta o contorno ainda não começou: a faixa é fina de verdade.
    const before = 0.5 - BLOCK_SELECTION_EDGE_WIDTH * 1.5;
    assert.ok(Math.abs(weight([0, before, 0.4999], mid) - BLOCK_SELECTION_FILL) < 1e-9);

    // Aresta e canto: o contorno chega à opacidade de projeto e não passa dela.
    const edgeWeight = weight([0, 0.4999, 0.4999], mid);
    const cornerWeight = weight([0.4999, 0.4999, 0.4999], mid);
    for (const [name, value] of [['aresta', edgeWeight], ['canto', cornerWeight]]) {
        assert.ok(value >= 0.28 && value <= 0.40, `${name} em ${value.toFixed(3)}`);
    }

    // Sol a pino × caverna escura: o alvo aparece nos dois, sem estourar a arte.
    for (const [name, color] of Object.entries(ALBEDO)) {
        for (const offset of [[0, 0, 0.4999], [0, 0.4999, 0.4999], [0.4999, 0.4999, 0.4999]]) {
            const lit = mixWhite(color, weight(offset, color));
            for (const channel of to255(lit)) {
                assert.ok(channel <= 245, `${name} estourou o teto de arte: ${to255(lit).join('/')}`);
            }
        }
        const faceLit = to255(mixWhite(color, weight([0, 0, 0.4999], color)));
        const edgeLit = to255(mixWhite(color, weight([0, 0.4999, 0.4999], color)));
        assert.ok(Math.max(...edgeLit) > Math.max(...faceLit) || name === 'tetoArte',
            `${name}: o contorno precisa separar o alvo do fundo (${faceLit} → ${edgeLit})`);
    }

    // No breu o miolo já tira o bloco do preto absoluto, e a aresta o mantém óbvio.
    const caverna = to255(mixWhite(ALBEDO.pedraCaverna, weight([0, 0, 0.4999], ALBEDO.pedraCaverna)));
    const cavernaAresta = to255(mixWhite(ALBEDO.pedraCaverna, weight([0, 0.4999, 0.4999], ALBEDO.pedraCaverna)));
    assert.ok(caverna[0] > 26 && caverna[0] < 90, `caverna miolo ${caverna}`);
    assert.ok(cavernaAresta[0] >= 90 && cavernaAresta[0] <= 140, `caverna aresta ${cavernaAresta}`);
});

// ------------------------------------------------------- hitbox customizada
test('o destaque acompanha chunk, porta, cama, tocha e capim no espaço de mundo', () => {
    const hit = { x: 20, y: 64, z: 35 };
    const center = new THREE.Vector3();
    updateBlockSelection(center, hit);
    const chunkOrigin = new THREE.Vector3(
        Math.floor(hit.x / CHUNK_SIZE) * CHUNK_SIZE, 0, Math.floor(hit.z / CHUNK_SIZE) * CHUNK_SIZE);

    // Chunk: a geometria do mesher é local e a malha é traduzida pela origem.
    const cubeFace = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin,
        position: new THREE.Vector3(hit.x - chunkOrigin.x + 0.5, hit.y + 1, hit.z - chunkOrigin.z + 0.5),
        normal: new THREE.Vector3(0, 1, 0),
    });
    assert.ok(inside(cubeFace), `face de cima do bloco mirado: ${cubeFace.toArray()}`);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [15, 0, 0]]) {
        const vizinho = selectionOffset('chunk', {
            center, meshPosition: chunkOrigin,
            position: new THREE.Vector3(hit.x + dx - chunkOrigin.x + 0.5, hit.y + dy + 1, hit.z + dz - chunkOrigin.z + 0.5),
            normal: new THREE.Vector3(0, 1, 0),
        });
        assert.ok(!inside(vizinho), `vizinho (${dx},${dy},${dz}) não pode ser pintado`);
    }
    // O chunk do lado tem outra origem: o mesmo bloco continua no lugar certo.
    const outroChunk = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin.clone().add(new THREE.Vector3(CHUNK_SIZE, 0, 0)),
        position: new THREE.Vector3(hit.x - chunkOrigin.x - CHUNK_SIZE + 0.5, hit.y + 1, hit.z - chunkOrigin.z + 0.5),
        normal: new THREE.Vector3(0, 1, 0),
    });
    assert.ok(inside(outroChunk), 'a tradução da malha entra na conta');

    // Porta e cama: a caixa não preenche o voxel, mas o painel da célula mirada
    // continua inteiro dentro da máscara (e o da célula vizinha, fora).
    const doorPanel = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin,
        position: new THREE.Vector3(hit.x - chunkOrigin.x + 0.5, hit.y + 0.9, hit.z - chunkOrigin.z + 0.3125),
        normal: new THREE.Vector3(0, 0, -1),
    });
    assert.ok(inside(doorPanel), `painel da porta: ${doorPanel.toArray()}`);
    const doorNeighbour = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin,
        position: new THREE.Vector3(hit.x - chunkOrigin.x + 1.5, hit.y + 0.9, hit.z - chunkOrigin.z + 0.3125),
        normal: new THREE.Vector3(0, 0, -1),
    });
    assert.ok(!inside(doorNeighbour), 'a segunda folha da porta/cama fica de fora');

    // Tocha colocada: modelo com rotação e escala, origem no apoio da célula.
    for (const direction of [[0, 0], [1, 0], [0, 1], [-1, 0]]) {
        const [dx, dz] = direction;
        const pivot = new THREE.Vector3(hit.x + 0.5 - dx * 0.48, hit.y, hit.z + 0.5 - dz * 0.48);
        const wallAngle = Math.atan(0.35);
        const modelMatrix = new THREE.Matrix4().compose(pivot,
            new THREE.Quaternion().setFromEuler(new THREE.Euler(dz * wallAngle, 0, -dx * wallAngle)),
            new THREE.Vector3(1, 1, 1));
        for (const local of [[0, 0.02, 0], [0.05, 0.55, 0], [0, 0.62, 0.04]]) {
            const torch = selectionOffset('model', {
                center, modelMatrix,
                position: new THREE.Vector3(...local), normal: new THREE.Vector3(0, 1, 0),
            });
            assert.ok(inside(torch), `tocha ${direction} em ${local}: ${torch.toArray()}`);
        }
    }
    // A tocha da célula vizinha não é pintada.
    const torchVizinha = selectionOffset('model', {
        center, modelMatrix: new THREE.Matrix4().compose(
            new THREE.Vector3(hit.x + 1.5, hit.y, hit.z + 0.5), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)),
        position: new THREE.Vector3(0, 0.3, 0), normal: new THREE.Vector3(0, 1, 0),
    });
    assert.ok(!inside(torchVizinha));

    // Capim/folhagem instanciada: a raiz decide, então o vento não faz o realce
    // piscar na ponta do tufo.
    const tuft = selectionOffset('instanced', {
        center, meshPosition: new THREE.Vector3(0, 0, 0),
        instancePosition: new THREE.Vector3(hit.x + 0.5, hit.y, hit.z + 0.5),
    });
    assert.deepEqual(tuft.toArray(), [0, 0, 0], 'tufo apontado fica no centro da célula');
    for (const [dx, dy, dz] of [[1, 0, 0], [0, 1, 0], [0, 0, -1]]) {
        const outro = selectionOffset('instanced', {
            center, meshPosition: new THREE.Vector3(0, 0, 0),
            instancePosition: new THREE.Vector3(hit.x + dx + 0.5, hit.y + dy, hit.z + dz + 0.5),
        });
        assert.ok(!inside(outro), `tufo vizinho (${dx},${dy},${dz}) não pode ser pintado`);
    }
});

// ------------------------------------------------- draw calls e alocação
test('zero draw call e zero alocação por quadro: 600 quadros só escrevem no centro', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    const countDrawables = () => {
        const found = [];
        scene.traverse((object) => {
            if (object.isMesh || object.isLineSegments || object.isPoints || object.isSprite) found.push(object);
        });
        return found;
    };

    const center = new THREE.Vector3();
    configureBlockSelection(material, center);
    assert.equal(mesh.material, material, 'o patch não troca o material');
    assert.equal(mesh.geometry, geometry, 'nem a geometria');
    assert.equal(scene.children.length, 1, 'nenhum objeto de destaque entrou na cena');
    assert.deepEqual(countDrawables(), [mesh], 'um draw call a mais seria um overlay');

    let writes = 0;
    const set = center.set.bind(center);
    center.set = (x, y, z) => { writes += 1; return set(x, y, z); };
    for (let frame = 0; frame < 600; frame += 1) {
        updateBlockSelection(center, frame % 60 === 0 ? null : { x: frame % 8, y: 64, z: 3 });
    }
    assert.equal(writes, 600, 'uma escrita por quadro no Vector3 compartilhado');
    assert.deepEqual(center.toArray(), [7.5, 64.5, 3.5], 'o último quadro mandou');

    const shader = stubShader();
    material.onBeforeCompile(shader, null);
    assert.equal(shader.uniforms.uSelectionCenter.value, center,
        'o uniform aponta para o mesmo objeto: nada é criado por quadro');
    assert.deepEqual(countDrawables(), [mesh], 'nenhuma instância nova apareceu nos 600 quadros');
    geometry.dispose();
    material.dispose();
});
