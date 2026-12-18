// Lado de **render** da decoração subterrânea: geometrias e materiais.
//
// Vive separado de `world-cave-features.js` de propósito: aquele módulo é puro
// (roda no worker de terreno e no `node --test`) e não pode ver THREE nem DOM.
// Aqui entram as caixas que ele descreve e saem `BufferGeometry` + material,
// prontos para o `InstancedBlockManager` — um `InstancedMesh` por tipo de malha,
// swap-and-pop ao quebrar/colocar, nenhum `THREE.Mesh` individual.
//
// A iluminação segue o mesmo contrato do capim (`world-tall-grass.js`):
// `instanceColor.r` = luz do céu / 15, `instanceColor.g` = luz de bloco / 15, e
// o shader converte os dois canais em brilho — sem duplicar geometria nem
// material e sem draw call extra. O cogumelo soma um brilho próprio, porque ele
// é a fonte de luz da célula (ver `CAVE_MUSHROOM_LIGHT` em `world-catalog.js`).
// Os espeleotemas vão além: a luz deles é a **média de canto ponderada** das
// células que ocupam, a mesma transferência do mesher (ver
// `world-cave-speleothems-render.js`), para a junção com a pedra não aparecer.
import { ATLAS_UV_PAD_PX, TILE_PX, atlasUV, LIGHT_SPECTRA } from '../../world-catalog.js';
import { FACES } from '../../world-faces.js';
import { tileForBlockFace } from '../../world-block-orientation.js';
import { WARM_LIGHT_GLSL } from '../../world-lighting-effects.js';
import { GLOW_MUSHROOM_SHAPES, GLOW_MUSHROOM_VARIANTS, glowMushroomBoxes } from './world-cave-features.js';
import { GLOW_MUSHROOM_CAP_TOP } from '../../world-textures.js';
import { attachSpeleothemDaylight, createSpeleothemAssets, updateSpeleothemLighting } from './world-cave-speleothems-render.js';

/**
 * A face de baixo de uma caixa está escondida por outra caixa do mesmo modelo?
 *
 * Os degraus da espira afinam para cima, então a face de baixo de cada degrau
 * encosta no topo do degrau anterior e nunca aparece. Desenhá-la custa triângulo
 * e ainda briga pelo mesmo pixel (z-fighting). O topo continua sendo desenhado:
 * é o degrau que se vê em volta da parte mais fina.
 */
function cobertaPorBaixo(boxes, index) {
    const alvo = boxes[index];
    // Os degraus se encaixam em meio dezesseis-avo (o `ENCAIXE` de
    // `world-cave-features.js`, a mesma folga das peças da cama), então os
    // planos não coincidem: a tolerância tem de cobrir esse encaixe.
    const tol = 1 / 16;
    for (let other = 0; other < boxes.length; other++) {
        if (other === index) continue;
        const base = boxes[other];
        if (Math.abs(base.max[1] - alvo.min[1]) > tol) continue;
        if (base.min[0] > alvo.min[0] + 1e-6 || base.max[0] < alvo.max[0] - 1e-6) continue;
        if (base.min[2] > alvo.min[2] + 1e-6 || base.max[2] < alvo.max[2] - 1e-6) continue;
        return true;
    }
    return false;
}

/**
 * Quais eixos do modelo a UV de cada face percorre (e em que sentido).
 *
 * `FACES` descreve a UV de cada canto como uma função do canto (`pos`): na face
 * de cima, por exemplo, `u = 1 - x` e `v = z`. A projeção planar precisa da mesma
 * função, só que medida dentro de **outro volume** — então ela é lida da própria
 * tabela, em vez de repetida à mão (uma segunda cópia envelhece calada).
 */
const eixosDaFace = new WeakMap();
function eixosUV(face) {
    let eixos = eixosDaFace.get(face);
    if (eixos) return eixos;
    const achar = k => {
        for (let axis = 0; axis < 3; axis++) {
            if (face.corners.every(c => c.uv[k] === c.pos[axis])) return { axis, sign: 1 };
            if (face.corners.every(c => c.uv[k] === 1 - c.pos[axis])) return { axis, sign: -1 };
        }
        return null;
    };
    eixos = { u: achar(0), v: achar(1) };
    eixosDaFace.set(face, eixos);
    return eixos;
}

/** UV no centro de um texel do tile (usado nas pontas pixeladas dos espinhos). */
function atlasPixelUv(tile, x, y) {
    const rect = atlasUV(tile);
    const px = Math.max(0, Math.min(TILE_PX - 1, Math.floor(Number(x) || 0)));
    const py = Math.max(0, Math.min(TILE_PX - 1, Math.floor(Number(y) || 0)));
    return [
        rect.u0 + (px + 0.5) / TILE_PX * rect.uWidth,
        rect.v0 + (1 - (py + 0.5) / TILE_PX) * rect.vHeight,
    ];
}

function faceDirectionName(dir) {
    if (dir[0]) return dir[0] > 0 ? '+X' : '-X';
    if (dir[1]) return dir[1] > 0 ? '+Y' : '-Y';
    return dir[2] > 0 ? '+Z' : '-Z';
}

/**
 * A face está **inteira dentro** de outra caixa do mesmo modelo?
 *
 * Cada camada do chapéu é uma cruz de duas caixas que se sobrepõem no meio, e a
 * haste entra nas lamelas: nesses encontros as faces ficam dentro de outra
 * caixa e nunca aparecem. Desenhá-las custa triângulo e, no mesmo plano de outra
 * face, briga pelo pixel. A conta empurra a face um fio para fora e pergunta se
 * ela cabe dentro de alguma outra caixa.
 */
function faceEmbutida(boxes, index, face) {
    const part = boxes[index];
    const eixo = face.dir[0] !== 0 ? 0 : face.dir[1] !== 0 ? 1 : 2;
    const plano = (face.dir[eixo] > 0 ? part.max[eixo] : part.min[eixo]) + face.dir[eixo] * (0.01 / 16);
    const tol = 1e-6;
    for (let other = 0; other < boxes.length; other++) {
        if (other === index) continue;
        const alvo = boxes[other];
        if (plano <= alvo.min[eixo] + tol || plano >= alvo.max[eixo] - tol) continue;
        let cabe = true;
        for (let axis = 0; axis < 3 && cabe; axis++) {
            if (axis === eixo) continue;
            cabe = part.min[axis] >= alvo.min[axis] - tol && part.max[axis] <= alvo.max[axis] + tol;
        }
        if (cabe) return true;
    }
    return false;
}

/**
 * Caixas puras (`min`/`max` em 0..1, `tiles` por face) → geometria com UVs do
 * atlas. A origem fica no canto do voxel: x e z centralizados em 0,5, y com a
 * base em 0 — é assim que a instância é posicionada (`wx + 0.5, y, wz + 0.5`).
 */
export function buildCaveBoxesGeometry(THREE, boxes) {
    const positions = [], normals = [], uvs = [], colors = [], ownLight = [], indices = [];
    boxes.forEach((part, index) => {
        const largura = part.max[0] - part.min[0];
        const altura = part.max[1] - part.min[1];
        const profundidade = part.max[2] - part.min[2];
        // Base em y = 0 é sempre embutida: na pedra do chão (estalagmite,
        // cogumelo) ou, depois do giro de 180°, na pedra do teto (estalactite).
        // Desenhar essa face a deixaria coplanar com a face da pedra — e duas
        // faces no mesmo plano piscam (z-fighting) em cada formação do mundo.
        const escondidaPorBaixo = part.min[1] === 0 || cobertaPorBaixo(boxes, index);
        for (const face of FACES) {
            // Peças pequenas embutidas (ex.: espinhos) não precisam da face de
            // contato com o tronco; desenhá-la só cria uma placa invisível.
            if (face.dir[1] === -1 && (escondidaPorBaixo || part.omitBottom)) continue;
            if (face.dir[1] === 1 && part.omitTop) continue;
            if (faceEmbutida(boxes, index, face)) continue;
            const tile = tileForBlockFace(part.tiles, face.kind, face.dir) ?? part.tiles.side;
            const { u0, v0, uWidth, vHeight } = atlasUV(tile, ATLAS_UV_PAD_PX);
            const pixel = part.uvPixels?.[faceDirectionName(face.dir)] ?? part.uvPixel;
            const pixelUv = Array.isArray(pixel) && pixel.length >= 2
                ? atlasPixelUv(tile, pixel[0], pixel[1])
                : null;
            // Projeção planar: o tile cobre um volume do modelo inteiro (o chapéu,
            // a haste), não a caixa — assim os níveis de uma cúpula compartilham
            // uma textura contínua. Sem volume, o tile cobre a própria caixa.
            const projecao = part.uvVolumes?.[face.kind] ?? null;
            const eixos = projecao ? eixosUV(face) : null;
            const base = positions.length / 3;
            for (const corner of face.corners) {
                const mx = part.min[0] + corner.pos[0] * largura;
                const my = part.min[1] + corner.pos[1] * altura;
                const mz = part.min[2] + corner.pos[2] * profundidade;
                positions.push(mx - 0.5, my, mz - 0.5);
                normals.push(face.dir[0], face.dir[1], face.dir[2]);
                let cu = corner.uv[0], cv = corner.uv[1];
                if (projecao) {
                    const ponto = [mx, my, mz];
                    const dentro = ({ axis, sign }) => {
                        const t = (ponto[axis] - projecao.min[axis]) / (projecao.max[axis] - projecao.min[axis]);
                        const limitado = Math.max(0, Math.min(1, t));
                        return sign > 0 ? limitado : 1 - limitado;
                    };
                    cu = dentro(eixos.u);
                    cv = dentro(eixos.v);
                }
                if (pixelUv) uvs.push(pixelUv[0], pixelUv[1]);
                else uvs.push(u0 + cu * uWidth, v0 + cv * vHeight);
                // Branco: quem tinge é o instanceColor (luz) no shader.
                colors.push(1, 1, 1);
                // Marca de **fonte própria**: 1 no chapéu (ele emite), 0 na haste
                // (ela só reflete o que chega), entre os dois nas lamelas (fonte
                // atenuada pela sombra do chapéu). Atributo separado de propósito
                // — o alfa do `color` ligaria `USE_COLOR_ALPHA` no three e deixaria
                // a haste (alfa 0) transparente. Esta geometria tem 5 atributos; o
                // orçamento de 8 é do mesher do terreno, não dela.
                ownLight.push(part.ownLight === true ? 1 : Number.isFinite(part.ownLight) ? part.ownLight : 0);
            }
            indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('caveOwnLight', new THREE.Float32BufferAttribute(ownLight, 1));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return geometry;
}

/** Luminância linear de uma cor sRGB 0..1 (Rec. 709, a mesma do shader). */
function luminanciaLinear(rgb) {
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** sRGB 0..1 → linear (a decodificação que o three faz no atlas). */
function paraLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Alvo de **luminância linear** do brilho próprio do chapéu, já codificado de
 * volta para sRGB na tela. Medido com o pipeline do three (atlas sRGB → linear →
 * emissivo → saída sRGB), sem nenhum canal encostar no teto de 255:
 *
 * | variante | sRGB no breu | saturação |
 * |---|---:|---:|
 * | vermelho | `[159,21,22]` | 0,87 |
 * | azul | `[34,82,133]` | 0,74 |
 *
 * As duas entregam a **mesma luminância** (0,2 % de desvio na tela); só a cor
 * muda. O alvo é o máximo que o vermelho aceita: a partir de ~0,25 o canal R do
 * chapéu passa de 1 depois do ganho e o `clamp` do shader corta para laranja/branco.
 */
export const MUSHROOM_GLOW_TARGET = 0.20;

/**
 * Ganho do brilho próprio de uma variante: a cor de emissão (espectro
 * normalizado pelo pico) **vezes o albedo do cap** escalada para a luminância da
 * variante bater `MUSHROOM_GLOW_TARGET`.
 *
 * Duas distorções para corrigir de uma vez:
 *
 * 1. A normalização pelo **pico** do espectro é o que impede o branco (nenhum
 *    canal passa de 1 no shader), mas ela ignora a luminância: o vermelho puro
 *    é ~2,7× mais luminoso que o azul puro. Sem o ganho do espectro, o azul
 *    emitia 4× menos que o vermelho no breu (`[33,79,129]` contra `[129,15,16]`).
 * 2. O albedo do cap **não** é neutro e difere por variante — o topo do vermelho
 *    é `[255,89,100]` e o do azul `[159,220,255]`. O ganho garantido só no
 *    espectro deixava a tela desigual: `[208,31,32]` (lum 0,145) contra
 *    `[60,134,212]` (lum 0,228). O albedo entra na conta.
 *
 * `capAlbedo` é o tom mais claro do tile do cap (sRGB 0..1).
 */
export function mushroomGlowGain(spectrum, capAlbedo = null) {
    if (!Array.isArray(spectrum) || spectrum.length < 3) return 1;
    const pico = Math.max(spectrum[0], spectrum[1], spectrum[2]);
    if (!(pico > 0)) return 1;
    // O espectro é **linear** (é multiplicador de luz no resto do motor, ver
    // `LIGHT_SPECTRA`); só o albedo do atlas é sRGB e precisa de decodificação.
    // Decodificar o espectro de novo escurecia os canais médios e deixava o azul
    // ~2× mais claro que o vermelho na tela.
    const hue = spectrum.slice(0, 3).map(c => Math.min(1, Math.max(0, c / pico)));
    const albedo = Array.isArray(capAlbedo) && capAlbedo.length >= 3
        ? capAlbedo.slice(0, 3).map(c => paraLinear(Math.min(1, Math.max(0, c))))
        : [1, 1, 1];
    const luminancia = luminanciaLinear(hue.map((c, i) => c * albedo[i]));
    return luminancia > 0.0001 ? MUSHROOM_GLOW_TARGET / luminancia : 1;
}

/** Cogumelo luminoso de uma cor de chapéu (as UVs do tile entram na geometria).
 * `bud` acrescenta o broto lateral, nas cores que têm um. */
export function createGlowMushroomGeometry(THREE, variant = 0, { bud = false } = {}) {
    return buildCaveBoxesGeometry(THREE, glowMushroomBoxes(variant, { bud }));
}

/**
 * Luz da decoração: céu escurece a rocha (na caverna ele é zero), luz de bloco
 * aquece e o `glow` mantém o cogumelo aceso mesmo no breu total.
 *
 * `glow` é 0..1 e vem de `CAVE_MUSHROOM_LIGHT / 15`.
 *
 * ## O chapéu é a fonte; a haste acompanha o voxel
 *
 * A decoração tem duas partes com papéis diferentes, e a primeira versão somava
 * a mesma curva quente às duas:
 *
 * - **Chapéu** (os três discos do topo): é a fonte de luz. O brilho dele é
 *   **próprio**, tingido pelo espectro, e o termo quente do voxel não entra —
 *   se entrasse, a parede acesa por uma tocha ao lado somava em cima e o chapéu
 *   ia a `[255,81,91]` (estourado no vermelho) e `[145,213,255]` (lavado no azul).
 *   O termo quente **substitui** o próprio, com peso 1, no lugar de somar;
 * - **Haste**: é mineral, não fonte. Ela só reflete o que chega (céu, tocha,
 *   fornalha) — sem brilho próprio. No breu total ela some com a rocha ao lado,
 *   que é o comportamento do `BUG-20261208-iluminacao-estalactites-brilhando`.
 *
 * ## As duas cores entregam a mesma luz
 *
 * Normalizar o brilho próprio pelo **pico** do espectro deixava o azul 4× mais
 * escuro que o vermelho no breu (`[33,79,129]` contra `[129,15,16]`): o pico do
 * vermelho é 1,0 e o do azul também, mas a *luminância* do vermelho puro é
 * muito maior que a de um azul puro. O ganho agora é calibrado para a
 * **luminância** final das duas variantes bater o mesmo alvo (medido em
 * `MUSHROOM_GLOW_TARGET`), então os dois cogumelos iluminam a parede igual e só
 * a cor muda. Valores medidos com o pipeline do three (atlas sRGB → linear →
 * emissivo → saída sRGB):
 *
 * | variante | breu e parede acesa | saturação |
 * |---|---:|---:|
 * | vermelho (topo do chapéu) | `[159,21,22]` | 0,87 |
 * | azul (topo do chapéu) | `[34,82,133]` | 0,74 |
 * | haste, com tocha ao lado | `[188,188,173]` | — | 0,08 |
 * | haste, no breu | `[0,0,0]` | — | — |
 *
 * Nenhum canal chega ao teto de 255, nenhum vira branco (`GUIA-DE-ARTE.md`
 * §13.2) e a saturação fica acima de 0,7 nas duas cores.
 */
export function configureCaveFeatureLighting(material, { glow = 0, tint = null, tintGain = 1 } = {}) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    // A matiz **e o ganho** entram na chave do programa: vermelho e azul compilam
    // shaders próprios porque o emissivo de cada um é uma cor e uma intensidade
    // diferentes (e o `customProgramCacheKey` do three não vê uniforms).
    const tintKey = tint ? tint.join(',') : 'warm';
    material.customProgramCacheKey = () => `${key}-cave-feature-light-v3-${glow.toFixed(3)}-${tintKey}-${tintGain.toFixed(3)}`;
    material.onBeforeCompile = function (shader, renderer) {
        compile?.call(this, shader, renderer);
        shader.uniforms.uCaveGlow = { value: glow };
        // A matiz chega como três floats (não como `THREE.Color`): o módulo não
        // importa THREE, quem cria o material é que tem a instância.
        // Normalizado pelo pico: é a **matiz** que o shader usa, não a energia.
        // A energia fica toda no ganho calibrado por variante.
        const tintPico = tint ? Math.max(tint[0], tint[1], tint[2], 0.0001) : 1;
        shader.uniforms.uCaveTint = { value: tint ? [tint[0] / tintPico, tint[1] / tintPico, tint[2] / tintPico] : [0, 0, 0] };
        shader.uniforms.uCaveTintMix = { value: tint ? 1 : 0 };
        shader.uniforms.uCaveTintGain = { value: tint ? tintGain : 1 };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>',
                '#include <common>\nattribute float caveOwnLight;\nvarying float vCaveBlock;\nvarying float vCaveOwn;')
            .replace('#include <color_vertex>', `#include <color_vertex>
                vCaveBlock = 0.0;
                // A peça é fonte de luz própria? A resposta é por peça e vem no
                // atributo caveOwnLight (o chapéu é 1, a haste é 0): o mesmo
                // material serve às duas sem quebrar o lote instanciado.
                vCaveOwn = caveOwnLight;
                #ifdef USE_INSTANCING_COLOR
                    // Céu quase ausente na caverna: a rocha some no escuro, como
                    // some a parede ao lado. Nada de branco fixo.
                    vColor.rgb = color * (0.12 + 0.88 * instanceColor.r);
                    vCaveBlock = instanceColor.g;
                #endif`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>',
                `#include <common>\nvarying float vCaveBlock;\nvarying float vCaveOwn;\nuniform float uCaveGlow;\nuniform vec3 uCaveTint;\nuniform float uCaveTintMix;\nuniform float uCaveTintGain;\n${WARM_LIGHT_GLSL}`)
            .replace('#include <color_fragment>', `
                vec3 caveAlbedo = diffuseColor.rgb * vColor;
                #include <color_fragment>`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                // Duas transferências, escolhidas por peça (o alfa do atributo de cor):
                //
                //  - CHAPÉU (vCaveOwn = 1): é a fonte. O brilho é o espectro do
                //    bloco, com o ganho calibrado por variante para as duas cores
                //    entregarem a MESMA luminância. O termo quente do voxel não
                //    entra — somar os dois estourava o vermelho e lavava o azul.
                //  - HASTE (vCaveOwn = 0): só reflete o que chega, como a rocha
                //    ao lado. Sem brilho próprio: no breu ela some junto do chão.
                vec3 caveWarm = voxelWarmLight(vCaveBlock) * 0.86;
                // O uniform de matiz já chega normalizado pelo pico,
                // então nenhum canal passa de 1 antes do ganho e o ganho é o
                // único responsável pela intensidade — calibrado por variante.
                vec3 caveOwn = mix(caveWarm, uCaveTint, uCaveTintMix) * (uCaveGlow * uCaveTintGain);
                // O chapéu **não** é modulado pela luz do voxel: ele é a fonte.
                // Modular aqui foi o que estourava — com ganho calibrado no breu,
                // encostar numa tocha multiplicava o próprio por 1,6 e o canal
                // vermelho (albedo 255) batia no teto e virava rosa.
                vec3 caveLight = mix(caveWarm, caveOwn, vCaveOwn);
                totalEmissiveRadiance += caveAlbedo * caveLight;`);
        material.userData.caveFeatureShader = shader;
    };
    return material;
}

/** Material da decoração: o mesmo atlas do terreno, corte por opacidade nenhuma. */
export function createCaveFeatureMaterial(THREE, atlas, { glow = 0, tint = null, tintGain = 1 } = {}) {
    const material = new THREE.MeshLambertMaterial({
        map: atlas, vertexColors: true, side: THREE.FrontSide,
    });
    // `tintGain` **tem** de chegar ao shader: ele é a calibração que iguala a
    // luminância das duas cores. Sem repassar aqui, o `createCaveFeatureAssets`
    // calculava o ganho e o material o descartava — as duas variantes voltavam ao
    // brilho cru do espectro (azul 4× mais escuro que o vermelho).
    return configureCaveFeatureLighting(material, { glow, tint, tintGain });
}

/**
 * Tudo o que o `World` precisa para desenhar a decoração.
 *
 * Os espeleotemas vêm de `world-cave-speleothems-render.js`: **seis** geometrias
 * mescladas (três portes de estalactite, três de estalagmite) com textura e
 * material próprios, porque a morfologia e a luz deles são específicas (anéis de
 * deposição, oclusão assada e resposta fiel à tocha). Os cogumelos continuam no
 * atlas do terreno.
 *
 * Contas de draw call: 6 (espeleotemas) + 3 (cogumelos: vermelho, azul e azul com
 * broto) por lote de 4×4 chunks, independentemente de quantas centenas de
 * formações o lote tenha.
 */
export function createCaveFeatureAssets(THREE, atlas, { mushroomLight = 0, maxAnisotropy } = {}) {
    const glow = Math.max(0, Math.min(1, mushroomLight / 15));
    const speleothems = createSpeleothemAssets(THREE, { maxAnisotropy });
    const geometries = {
        speleothem: speleothems.geometries,
        mushroom: GLOW_MUSHROOM_VARIANTS.map((_, variant) => createGlowMushroomGeometry(THREE, variant)),
        // Variante com broto (só o azul tem): um lote próprio, o mesmo material —
        // um draw call a mais por lote, nenhum programa novo.
        mushroomBud: GLOW_MUSHROOM_VARIANTS.map((_, variant) => (
            GLOW_MUSHROOM_SHAPES[variant]?.bud ? createGlowMushroomGeometry(THREE, variant, { bud: true }) : null
        )),
    };
    const materials = {
        speleothem: speleothems.material,
        // Um material por cor: o emissivo próprio do chapéu é o espectro do
        // bloco (`LIGHT_SPECTRA`), então o vermelho brilha rubi e o azul cobalto
        // mesmo no breu — dois programas, um draw call cada, nunca branco.
        mushroom: GLOW_MUSHROOM_VARIANTS.map((variant) => {
            const tint = LIGHT_SPECTRA[variant.spectrum] ?? null;
            return createCaveFeatureMaterial(THREE, atlas, {
                glow, tint, tintGain: mushroomGlowGain(tint, GLOW_MUSHROOM_CAP_TOP[variant.spectrum]),
            });
        }),
    };
    return { geometries, materials, speleothemTexture: speleothems.texture };
}

/** Cintilação das tochas nos espeleotemas: um uniform por quadro, zero alocação. */
export { updateSpeleothemLighting };
/** Tom de sol do terreno aplicado aos espeleotemas (o céu nasce depois dos assets). */
export { attachSpeleothemDaylight };
