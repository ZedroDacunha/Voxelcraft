// Lado de **render** dos espeleotemas: textura, geometria mesclada e material.
//
// Fica separado de `world-cave-speleothems.js` pelo mesmo motivo de sempre:
// aquele módulo é puro (roda no worker de terreno e no `node --test`) e não pode
// ver THREE nem DOM. Aqui entram as caixas que ele descreve e saem
// `BufferGeometry` + `Texture` + material, prontos para o
// `InstancedBlockManager` — **um draw call por template**.
//
// Três contratos que este arquivo tem de manter:
//
// 1. **Cromático**: a textura nasce de `stonePixel`, o mesmo gerador do tile
//    STONE, então a raiz se funde ao teto/piso.
// 2. **De luz**: o shader replica o terreno (`world-mesher.js` +
//    `world-lighting-effects.js`): difuso `0,18 + céu*0,82`, emissão quente
//    `albedo * AO * 0,86 * voxelWarmLight(luz de bloco)` com a mesma cintilação.
//    Numa caverna sem fonte nenhuma os dois canais zeram e a formação mergulha
//    na mesma escuridão da parede ao lado; a `PointLight` da tocha na mão entra
//    pelo caminho Lambert normal, como entra na pedra.
// 3. **De custo**: geometria estática por template (bake único), textura
//    singleton power-of-two e nenhuma alocação por quadro — o único trabalho
//    por frame é escrever um número num uniform.
import { FACES } from '../../world-faces.js';
import { WARM_LIGHT_GLSL } from '../../world-lighting-effects.js';
import { speleothemPixel } from '../../world-textures.js';
import {
    SPELEOTHEM_ROLE, SPELEOTHEM_TEXTURE, SPELEOTHEM_TEMPLATES, speleothemCellUV,
} from './world-cave-speleothems.js';

// Meio pixel de colchão, como o atlas do mundo (`ATLAS_UV_PAD_PX`): sem ele o
// mipmap puxa a cor da célula vizinha na borda.
export const SPELEOTHEM_UV_PAD_PX = 0.5;

// Oclusão de ambiente assada nos vértices. São os dois lugares onde a luz não
// chega numa formação real: a reentrância entre dois anéis de deposição e o
// encaixe na rocha-mãe. O rasterizador interpola entre os cantos, exatamente
// como o AO do mesher de chunks faz.
const AO_RECESSO = 0.30;
const AO_CONTATO = 0.20;
const AO_MINIMO = 0.52;

/**
 * A textura dos espeleotemas: 128 × 64 (power-of-two, mipmap de verdade), um
 * bake único num cache singleton. Nenhuma instância cria canvas.
 *
 * As duas células que sobram repetem o desenho de `CORPO`: se uma UV cair ali
// por engano, a formação continua parecendo pedra em vez de ficar invisível.
 */
let texturaAssada = null;

export function createSpeleothemTexture(THREE, { maxAnisotropy } = {}) {
    const { CELL, COLUMNS, ROWS } = SPELEOTHEM_TEXTURE;
    const width = CELL * COLUMNS;
    const height = CELL * ROWS;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = false;
    const image = context.createImageData(width, height);
    const totalCells = COLUMNS * ROWS;
    for (let cell = 0; cell < totalCells; cell++) {
        // Papéis além dos seis definidos desenham o corpo (células de sobra).
        const role = cell < SPELEOTHEM_ROLE.COROA + 1 ? cell : SPELEOTHEM_ROLE.CORPO;
        const column = cell % COLUMNS;
        const row = (cell - column) / COLUMNS;
        for (let y = 0; y < CELL; y++) {
            for (let x = 0; x < CELL; x++) {
                const pixel = speleothemPixel(role, x, y);
                const at = ((row * CELL + y) * width + column * CELL + x) * 4;
                image.data[at] = Math.max(0, Math.min(255, Math.round(pixel[0])));
                image.data[at + 1] = Math.max(0, Math.min(255, Math.round(pixel[1])));
                image.data[at + 2] = Math.max(0, Math.min(255, Math.round(pixel[2])));
                image.data[at + 3] = 255;
            }
        }
    }
    context.putImageData(image, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    if (Number.isFinite(maxAnisotropy)) texture.anisotropy = Math.min(8, Math.max(1, Math.floor(maxAnisotropy)));
    if ('colorSpace' in texture && THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}

/** Singleton: o bake acontece uma vez por página. */
export function getSpeleothemTexture(THREE, options) {
    return texturaAssada ??= createSpeleothemTexture(THREE, options);
}

/** Só para teste/dev: libera o bake para a próxima chamada refazer. */
export function resetSpeleothemTextureCache() {
    const anterior = texturaAssada;
    texturaAssada = null;
    return anterior;
}

/**
 * Caixa no espaço local do template → intervalo de Y no espaço da célula.
 *
 * O espaço local tem `y = 0` na rocha-mãe e cresce para longe dela. Para a
 * estalagmite isso já é o +Y do mundo; para a estalactite, a formação pende do
 * teto, então o intervalo é espelhado em torno do topo da célula. As faces são
 * geradas a partir dos limites já no espaço da célula — nada de espelhar malha
 * pronta, que inverteria o enrolamento dos triângulos e viraria as normais.
 */
function cellYSpan(template, part) {
    return template.kind === 'stalactite'
        ? [1 - part.max[1], 1 - part.min[1]]
        : [part.min[1], part.max[1]];
}

/**
 * Existe outro anel que cobre esta face?
 *
 * Dois casos, e os dois são o motivo de a geometria ser mesclada sem lixo:
 * a face encostada na rocha-mãe (o teto/piso já a desenha) e a face entre dois
 * anéis sobrepostos, onde a caixa vizinha é mais larga e engole o plano.
 */
function faceCoberta(boxes, index, dir, template) {
    const alvo = boxes[index];
    const [alvoBase, alvoTopo] = cellYSpan(template, alvo);
    // Face na rocha-mãe: topo da célula na estalactite, base na estalagmite.
    if (dir[1] > 0 && template.kind === 'stalactite' && alvoTopo >= 1 - 1e-6) return true;
    if (dir[1] < 0 && template.kind === 'stalagmite' && alvoBase <= 1e-6) return true;
    const tol = 1 / 16;
    for (let other = 0; other < boxes.length; other++) {
        if (other === index) continue;
        const base = boxes[other];
        const [baseY0, baseY1] = cellYSpan(template, base);
        if (dir[1] !== 0) {
            const plano = dir[1] > 0 ? alvoTopo : alvoBase;
            const cobreY = dir[1] > 0 ? baseY0 <= plano + 1e-6 && baseY1 >= plano - tol : baseY1 >= plano - 1e-6 && baseY0 <= plano + tol;
            if (!cobreY) continue;
        } else if (baseY1 < alvoTopo - 1e-6 || baseY0 > alvoBase + 1e-6) continue;
        // Face lateral só some se o vizinho cobrir a altura **inteira** do anel:
        // os degraus se sobrepõem em meio dezesseis-avo, e descartar uma face
        // parcialmente coberta abriria um buraco na silhueta.
        const eixo = dir[0] !== 0 ? 0 : 2;
        const outroEixo = dir[0] !== 0 ? 2 : 0;
        if (base.min[eixo] > alvo.min[eixo] + 1e-6 || base.max[eixo] < alvo.max[eixo] - 1e-6) continue;
        if (base.min[outroEixo] > alvo.min[outroEixo] + 1e-6 || base.max[outroEixo] < alvo.max[outroEixo] - 1e-6) continue;
        return true;
    }
    return false;
}

/**
 * Há um anel mais largo do lado da rocha-mãe? Se houver, o encontro dos dois é
 * uma reentrância e merece sombra — é o que separa "degraus de deposição" de
 * "bloco escada".
 */
function recesso(boxes, index, template) {
    const alvo = boxes[index];
    const [alvoY0, alvoY1] = cellYSpan(template, alvo);
    // A borda do lado da rocha: em cima na estalactite (ela pende do teto),
    // embaixo na estalagmite.
    const pendurada = template.kind === 'stalactite';
    const borda = pendurada ? alvoY1 : alvoY0;
    const alvoLargura = alvo.max[0] - alvo.min[0];
    for (let other = 0; other < boxes.length; other++) {
        if (other === index) continue;
        const base = boxes[other];
        const [baseY0, baseY1] = cellYSpan(template, base);
        const doLadoDaRocha = pendurada
            ? baseY0 >= borda - 1e-6 && baseY1 > borda
            : baseY1 <= borda + 1e-6 && baseY0 < borda;
        if (!doLadoDaRocha) continue;
        if (base.max[0] - base.min[0] >= alvoLargura - 1e-6) return 1;
    }
    return 0;
}

/**
 * Um template → uma `BufferGeometry` mesclada.
 *
 * Sai com `position`, `normal`, `uv` e `color` (a oclusão assada) e sem nenhuma
 * face interna. A origem é o canto da célula base — x/z centrados na origem, como
 * no resto do jogo, e a instância é colocada em `[wx + 0,5, y, wz + 0,5]`. O `y` é
 * medido no espaço da célula a partir do plano da rocha-mãe: a estalagmite ocupa
 * `0..altura` e a estalactite ocupa `1 - altura..1`, avançando para `y` negativo
 * quando tem mais de um bloco (a continuação do par).
 */
export function createSpeleothemGeometry(THREE, template) {
    const boxes = template.boxes;
    const positions = [], normals = [], uvs = [], colors = [], indices = [];
    const uvCell = {};
    boxes.forEach((part, index) => {
        const [y0, y1] = cellYSpan(template, part);
        const altura = y1 - y0;
        const largura = part.max[0] - part.min[0];
        const profundidade = part.max[2] - part.min[2];
        const sombra = recesso(boxes, index, template);
        const naRocha = template.kind === 'stalactite' ? y1 >= 1 - 1e-6 : y0 <= 1e-6;
        speleothemCellUV(part.role, SPELEOTHEM_UV_PAD_PX, uvCell);
        for (const face of FACES) {
            if (faceCoberta(boxes, index, face.dir, template)) continue;
            const base = positions.length / 3;
            for (const corner of face.corners) {
                positions.push(
                    part.min[0] + corner.pos[0] * largura - 0.5,
                    y0 + corner.pos[1] * altura,
                    part.min[2] + corner.pos[2] * profundidade - 0.5,
                );
                normals.push(face.dir[0], face.dir[1], face.dir[2]);
                uvs.push(uvCell.u0 + corner.uv[0] * uvCell.uWidth, uvCell.v0 + corner.uv[1] * uvCell.vHeight);
                // `corner.pos[1]` é o Y no espaço da célula; o espaço local da
                // formação aponta para longe da rocha, que é o lado oposto na
                // estalactite. `localNorm = 0` é sempre o encaixe na pedra.
                const localNorm = template.kind === 'stalactite' ? 1 - corner.pos[1] : corner.pos[1];
                const ehLateral = face.dir[1] === 0;
                let ao = 1;
                if (ehLateral) {
                    ao -= AO_RECESSO * sombra * (1 - localNorm);
                    if (naRocha) ao -= AO_CONTATO * (1 - localNorm);
                } else if (face.dir[1] < 0 === (template.kind === 'stalagmite')) {
                    // Face virada para a rocha que sobreviveu ao culling (base
                    // da estalagmite vista de baixo, por exemplo): bem escura.
                    ao -= AO_CONTATO * 1.4;
                }
                const cor = Math.max(AO_MINIMO, ao);
                colors.push(cor, cor, cor);
            }
            indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    geometry.name = `speleothem:${template.key}`;
    return geometry;
}

/**
 * Luz dos espeleotemas — o mesmo contrato do terreno, para a formação nunca
 * destoar da pedra ao lado.
 *
 * `instanceColor` carrega R = luz do céu / 15 e G = luz de bloco / 15 (o mesmo
 * empacotamento do capim). O difuso fica `AO * (0,18 + céu * 0,82)`, idêntico ao
 * `base` do mesher; a luz de tochas e cogumelos entra como emissão quente
 * `albedo * AO * 0,86 * voxelWarmLight(bloco)`, com a cintilação de duas senoides
 * do motor. O albedo é capturado **antes** do `color_fragment` (como o terreno
 * faz) para o escurecimento de céu não apagar a resposta à tocha.
 *
 * A `PointLight` da tocha na mão (`world-point-lights.js`) não passa por aqui:
 * ela entra pelo caminho Lambert normal do material, que é `lights: true`.
 */
export function configureSpeleothemLighting(material) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}-speleothem-light-v1`;
    material.onBeforeCompile = function (shader, renderer) {
        compile?.call(this, shader, renderer);
        shader.uniforms.uSpeleoTorchTime = { value: 0 };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>',
                '#include <common>\nvarying float vSpeleoTorch;\nvarying float vSpeleoAO;')
            .replace('#include <color_vertex>', `#include <color_vertex>
                vSpeleoTorch = 0.0;
                vSpeleoAO = color.r;
                #ifdef USE_INSTANCING_COLOR
                    // Mesmo critério do terreno: 0,18 + céu * 0,82.
                    vColor.rgb = color * (0.18 + 0.82 * instanceColor.r);
                    vSpeleoTorch = instanceColor.g;
                #endif`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>',
                `#include <common>\nvarying float vSpeleoTorch;\nvarying float vSpeleoAO;\nuniform float uSpeleoTorchTime;\n${WARM_LIGHT_GLSL}`)
            .replace('#include <color_fragment>',
                'vec3 speleoAlbedo = diffuseColor.rgb;\n#include <color_fragment>')
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                float speleoFlicker = 1.0 + vSpeleoTorch * (0.035 * sin(uSpeleoTorchTime * 8.7) + 0.02 * sin(uSpeleoTorchTime * 13.1 + 1.2));
                totalEmissiveRadiance += speleoAlbedo * vSpeleoAO * (0.86 * voxelWarmLight(vSpeleoTorch * speleoFlicker));`);
        material.userData.speleothemShader = shader;
    };
    return material;
}

/**
 * Material dos espeleotemas.
 *
 * `MeshLambertMaterial` de propósito: é o material do terreno, do recorte e do
 * capim, então responde às mesmas luzes da cena (ambiente, sol/lua e a
 * `PointLight` da tocha na mão) pelo mesmo caminho e pelo mesmo custo. Um
 * `MeshStandardMaterial` aqui trocaria a leitura PBR do mundo inteiro por uma
 * família de malhas — e o projeto pede integração com a pedra existente.
 */
export function createSpeleothemMaterial(THREE, texture) {
    const material = new THREE.MeshLambertMaterial({
        map: texture, vertexColors: true, fog: true, side: THREE.FrontSide,
    });
    return configureSpeleothemLighting(material);
}

/** Cintilação das tochas: um número por quadro, zero alocação. */
export function updateSpeleothemLighting(material, time) {
    const shader = material?.userData?.speleothemShader;
    if (shader) shader.uniforms.uSpeleoTorchTime.value = time;
}

/**
 * Tudo o que o `World` precisa: uma textura (bake único), um material e uma
 * geometria por template — seis no total, três portes de cada família.
 *
 * Contas de GPU: 6 draw calls por região de 4 × 4 chunks para **todas** as
 * formações daquela região, independentemente de quantas centenas existam.
 */
export function createSpeleothemAssets(THREE, { maxAnisotropy } = {}) {
    const texture = getSpeleothemTexture(THREE, { maxAnisotropy });
    const material = createSpeleothemMaterial(THREE, texture);
    const geometries = new Map();
    for (const template of SPELEOTHEM_TEMPLATES) {
        geometries.set(template.key, createSpeleothemGeometry(THREE, template));
    }
    return { texture, material, geometries };
}
