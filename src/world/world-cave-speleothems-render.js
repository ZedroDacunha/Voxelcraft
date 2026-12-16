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
    SPELEOTHEM_AO, SPELEOTHEM_ROLE, SPELEOTHEM_TEXTURE, SPELEOTHEM_TEMPLATES,
    speleothemAO, speleothemCellUV,
} from './world-cave-speleothems.js';

// Meio pixel de colchão, como o atlas do mundo (`ATLAS_UV_PAD_PX`): sem ele o
// mipmap puxa a cor da célula vizinha na borda.
export const SPELEOTHEM_UV_PAD_PX = 0.5;

// Oclusão de ambiente assada nos vértices, na **mesma escada do mesher de chunks**
// (`SPELEOTHEM_AO`, quatro degraus de `0,58 + level * 0,14`). São três os lugares
// onde a luz não chega numa formação real: o encaixe na rocha-mãe, a reentrância
// entre dois anéis de deposição e a face que aponta para longe do teto.
//
// Nada de constante inventada aqui: se a raiz escurecesse num valor que o terreno
// nunca produz, o olho lia um degrau na junção entre a formação e a pedra — que é
// exatamente o defeito que este arquivo tem de evitar.
const AO_DISSIPA_ANEL = 0.85;
const AO_DISSIPA_FORMACAO = 0.45;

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
/** Vão em Y (espaço da célula) de um anel do template: 0..altura ou 1-altura..1. */
export function cellYSpan(template, part) {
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
        const pendurada = template.kind === 'stalactite';
        const naRocha = pendurada ? y1 >= 1 - 1e-6 : y0 <= 1e-6;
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
                // `t` é a posição do vértice **dentro do anel**: 0 na borda que
                // encosta no lado da rocha (onde a reentrância fica) e 1 na borda
                // da ponta. `g` é a distância normalizada da rocha-mãe ao longo da
                // formação inteira: 0 na raiz, 1 na ponta.
                const t = pendurada ? 1 - corner.pos[1] : corner.pos[1];
                const cellY = y0 + corner.pos[1] * altura;
                const g = Math.max(0, Math.min(1, (pendurada ? 1 - cellY : cellY) / template.height));

                // Duas naturezas de sombra, tratadas como o mesher trata as suas:
                //
                // 1. **Fenda** — desce degraus da escada conforme o número de
                //    oclusores, do mesmo jeito que os vizinhos opacos descem
                //    `level` em `ambientOcclusionAt`. O plano de rocha-mãe atrás da
                //    raiz conta dois (é uma parede inteira de pedra, não um único
                //    voxel) e leva a raiz a `RECESSO`; a prateleira do anel
                //    seguinte, mais largo, conta um — a reentrância entre anéis de
                //    deposição. As faces enterradas na rocha nem chegam aqui: o
                //    `faceCoberta` as descarta porque o teto/piso já as desenha.
                //    O déficit vale inteiro na borda de contato e **dissipa** ao
                //    longo do anel (`t`) e da formação (`g`), então a junção com a
                //    pedra vizinha é um gradiente — nunca um degrau claro na raiz
                //    nem um anel escuro na ponta.
                let level = 3;
                if (naRocha) level -= 2;
                if (sombra) level -= 1;
                level = Math.max(0, level);
                const dissipa = Math.pow(1 - t, AO_DISSIPA_ANEL) * (1 - AO_DISSIPA_FORMACAO * g);
                const corFenda = level >= 3
                    ? SPELEOTHEM_AO.LIVRE
                    : 1 - (1 - speleothemAO(level)) * dissipa;

                // 2. **Orientação** — a barriga do cone pendurado não vê o teto da
                //    caverna, então escurece um degrau (`PASSO`) por igual, sem
                //    dissipar: é a direção da face, não a distância de uma fenda.
                //    Sem isso a ponta da estalactite lê mais clara que o piso da
                //    estalagmite, que aponta para o vão aberto.
                const viradaParaBaixo = pendurada && face.dir[1] < 0;
                const cor = viradaParaBaixo
                    ? Math.min(corFenda, SPELEOTHEM_AO.PASSO)
                    : corFenda;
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
 * Luz dos espeleotemas — **a mesma função de transferência do terreno**, para a
 * formação nunca destoar da pedra ao lado.
 *
 * O contrato, termo a termo com `configureTorchFlicker` (`world-lighting-effects.js`):
 *
 * | terreno (mesher + shader)                     | espeleotema (aqui)                          |
 * | --------------------------------------------- | ------------------------------------------- |
 * | `color = ao * (0,18 + sky * 0,82)`            | `vColor = color * (0,18 + instanceColor.r)` |
 * | `torchInfluence = local * ao` (por vértice)   | `instanceColor.g * color.r`                 |
 * | `+= albedo * 0,86 * warm(torchInfluence * f)` | igual, com a mesma cintilação `f`           |
 * | albedo capturado antes do `color_fragment`    | igual (`speleoAlbedo`)                      |
 * | `exposure/sunFacing/uTerrainDay` no vértice   | `attachSpeleothemDaylight` (abaixo)         |
 *
 * `instanceColor` chega **normalizado em 0..1** (R = céu, G = bloco) e já com a
 * média de canto que o mesher faz (`averageSpeleothemLight`): o shader aplica a
 * curva uma vez só. Aplicá-la duas — ou pular o `0,18` — é o que fazia a formação
 * destoar da pedra vizinha.
 *
 * Dois cuidados que evitam o "objeto fluorescente":
 *  • o AO entra **dentro** do argumento da curva quente (`local * ao`), como no
 *    `shade[3]` do mesher — e não multiplicando a emissão por fora, que é um
 *    escurecimento linear e deixa a tocha estourar na raiz;
 *  • sem `USE_INSTANCING_COLOR` (instância criada antes da primeira passada de
 *    luz) o difuso cai no piso `ao * 0,18`, nunca no AO puro — que é 4,7× mais
 *    claro que uma face de `STONE` no escuro.
 *
 * O tom quente/frio de sol do terreno entra à parte, por
 * `attachSpeleothemDaylight` — o céu nasce depois dos assets de decoração.
 *
 * A `PointLight` da tocha na mão (`world-point-lights.js`) não passa por aqui:
 * ela entra pelo caminho Lambert normal do material, que é `lights: true`.
 *
 * @param {object} material Material `MeshLambertMaterial` com `vertexColors`.
 */
export function configureSpeleothemLighting(material) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}-speleothem-light-v3-rgb`;
    material.onBeforeCompile = function (shader, renderer) {
        compile?.call(this, shader, renderer);
        shader.uniforms.uSpeleoTorchTime = { value: 0 };
        // O bloco de vértice reproduz o mesher: difuso = ao * (0,18 + céu * 0,82)
        // e influência de tocha = bloco * ao, que é o shade[3] do terreno. Sem luz
        // de instância (formação criada antes da primeira passada de luz) o difuso
        // cai no piso 0,18 do terreno — nunca no AO puro, que brilharia no escuro.
        const vertexBody = `#include <color_vertex>
                vSpeleoTorch = 0.0;
                vSpeleoHue = 1.0;
                vColor.rgb = color * 0.18;
                #ifdef USE_INSTANCING_COLOR
                    vSpeleoTorch = instanceColor.g * color.r;
                    vSpeleoHue = instanceColor.b;
                    vColor.rgb = color * (0.18 + 0.82 * instanceColor.r);
                #endif
                // __SPELEO_DAYLIGHT_SLOT__`;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying float vSpeleoTorch;\nvarying float vSpeleoHue;')
            .replace('#include <color_vertex>', vertexBody);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>',
                `#include <common>\nvarying float vSpeleoTorch;\nvarying float vSpeleoHue;\nuniform float uSpeleoTorchTime;\n${WARM_LIGHT_GLSL}`)
            // O albedo do atlas **antes** da cor de vértice: como no terreno, o
            // escurecimento de céu não pode apagar a resposta à tocha.
            .replace('#include <color_fragment>',
                'vec3 speleoAlbedo = diffuseColor.rgb;\n#include <color_fragment>')
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                float speleoFlicker = 1.0 + vSpeleoTorch * (0.035 * sin(uSpeleoTorchTime * 8.7) + 0.02 * sin(uSpeleoTorchTime * 13.1 + 1.2));
                vec3 speleoWarm = voxelWarmLight(vSpeleoTorch * speleoFlicker);
                float speleoHueStrength = clamp((1.0 - vSpeleoHue) * 2.0, 0.0, 1.0);
                float speleoBlueMix = clamp((vSpeleoHue - 0.2) * 2.5, 0.0, 1.0);
                vec3 speleoRGBHue = mix(vec3(1.0, 0.16, 0.12), vec3(0.16, 0.42, 1.0), speleoBlueMix);
                float speleoPeak = max(max(speleoWarm.r, speleoWarm.g), speleoWarm.b);
                vec3 speleoColored = mix(speleoWarm, speleoRGBHue * speleoPeak, speleoHueStrength);
                totalEmissiveRadiance += speleoAlbedo * (0.86 * speleoColored);`);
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
 *
 * **Calibração da tocha na mão.** O Lambert ilumina com
 * `BRDF_Lambert(diffuseColor) · N⋅L · corDaLuz · atenuação`, e
 * `diffuseColor = albedo × vColor`. Como o albedo sai da mesma pedra do atlas
 * (`STONE`, com as variações de raiz e de anel) e o `vColor` agora é a curva do
 * terreno, a `PointLight` única de `world-point-lights.js` produz na formação o
 * mesmo ganho relativo que produz na parede atrás dela — a proporção é a do
 * material, não uma escolha por malha. `color` fica branco de propósito:
 * qualquer tom ali multiplicaria o albedo e quebraria essa igualdade, e
 * `emissive` fica no zero padrão porque a única emissão permitida é a quente do
 * shader (a mesma do terreno). Sem isso, numa fenda estreita a formação devolvia
 * mais luz que a rocha que a cerca e lia como objeto fluorescente.
 */
export function createSpeleothemMaterial(THREE, texture) {
    const material = new THREE.MeshLambertMaterial({
        map: texture, vertexColors: true, color: 0xffffff, fog: true, side: THREE.FrontSide,
    });
    return configureSpeleothemLighting(material);
}

/**
 * Liga ao material dos espeleotemas o mesmo tom quente/frio de sol que o terreno
 * recebe em `configureTorchFlicker` — as contas são as do motor, e os `uniforms`
 * são **os mesmos objetos** que o céu/água já atualiza, então não existe um
 * segundo relógio para dessincronizar.
 *
 * Passo separado porque o céu nasce depois dos assets de decoração no `World`:
 * chamar uma vez, antes do primeiro `render`, basta. O verde de `vColor` guarda a
 * luminosidade de céu já com AO — o mesmo número que o terreno lê em `color.g`.
 *
 * @returns {object} o próprio material, inalterado quando não há céu.
 */
export function attachSpeleothemDaylight(material, skyUniforms) {
    if (!material || !skyUniforms?.daylight || !skyUniforms?.lightDirection) return material;
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}-speleothem-daylight-v1`;
    material.onBeforeCompile = function (shader, renderer) {
        compile?.call(this, shader, renderer);
        shader.uniforms.uTerrainDay = skyUniforms.daylight;
        shader.uniforms.uTerrainSun = skyUniforms.lightDirection;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>',
                '#include <common>\nuniform float uTerrainDay;\nuniform vec3 uTerrainSun;')
            .replace('// __SPELEO_DAYLIGHT_SLOT__', `
                float speleoExposure = smoothstep(0.18, 0.80, vColor.g) * (1.0 - vSpeleoTorch);
                float speleoSunFacing = clamp(dot(normal, uTerrainSun), 0.0, 1.0);
                vec3 speleoTint = mix(vec3(-0.045, 0.0, 0.095), vec3(0.095, 0.028, -0.045), speleoSunFacing);
                vColor.rgb *= 1.0 + speleoTint * (uTerrainDay * speleoExposure);`);
        material.userData.speleothemShader = shader;
    };
    return material;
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
