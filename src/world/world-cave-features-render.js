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
import { ATLAS_UV_PAD_PX, atlasUV, LIGHT_SPECTRA } from '../../world-catalog.js';
import { FACES } from '../../world-faces.js';
import { WARM_LIGHT_GLSL } from '../../world-lighting-effects.js';
import { GLOW_MUSHROOM_VARIANTS, glowMushroomBoxes } from './world-cave-features.js';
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
 * Caixas puras (`min`/`max` em 0..1, `tiles` por face) → geometria com UVs do
 * atlas. A origem fica no canto do voxel: x e z centralizados em 0,5, y com a
 * base em 0 — é assim que a instância é posicionada (`wx + 0.5, y, wz + 0.5`).
 */
export function buildCaveBoxesGeometry(THREE, boxes) {
    const positions = [], normals = [], uvs = [], colors = [], indices = [];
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
            if (face.dir[1] === -1 && escondidaPorBaixo) continue;
            const tile = part.tiles[face.kind] ?? part.tiles.side;
            const { u0, v0, uWidth, vHeight } = atlasUV(tile, ATLAS_UV_PAD_PX);
            const base = positions.length / 3;
            for (const corner of face.corners) {
                positions.push(
                    part.min[0] + corner.pos[0] * largura - 0.5,
                    part.min[1] + corner.pos[1] * altura,
                    part.min[2] + corner.pos[2] * profundidade - 0.5,
                );
                normals.push(face.dir[0], face.dir[1], face.dir[2]);
                uvs.push(u0 + corner.uv[0] * uWidth, v0 + corner.uv[1] * vHeight);
                // Branco: quem tinge é o instanceColor (luz) no shader.
                colors.push(1, 1, 1);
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
    return geometry;
}

/** Cogumelo luminoso de uma cor de chapéu (as UVs do tile entram na geometria). */
export function createGlowMushroomGeometry(THREE, variant = 0) {
    return buildCaveBoxesGeometry(THREE, glowMushroomBoxes(variant));
}

/**
 * Luz da decoração: céu escurece a rocha (na caverna ele é zero), luz de bloco
 * aquece e o `glow` mantém o cogumelo aceso mesmo no breu total.
 *
 * `glow` é 0..1 e vem de `CAVE_MUSHROOM_LIGHT / 15` — calibrado para o chapéu
 * brilhar sem estourar (`GUIA-DE-ARTE.md` §13.2).
 */
export function configureCaveFeatureLighting(material, { glow = 0, tint = null } = {}) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    // A matiz entra na chave do programa: vermelho e azul compilam shaders
    // próprios porque o emissivo de cada um é uma cor diferente (e o
    // `useLegacyLights`/`customProgramCacheKey` do three não vê uniforms).
    const tintKey = tint ? tint.join(',') : 'warm';
    material.customProgramCacheKey = () => `${key}-cave-feature-light-v2-${glow.toFixed(3)}-${tintKey}`;
    material.onBeforeCompile = function (shader, renderer) {
        compile?.call(this, shader, renderer);
        shader.uniforms.uCaveGlow = { value: glow };
        // A matiz chega como três floats (não como `THREE.Color`): o módulo não
        // importa THREE, quem cria o material é que tem a instância.
        shader.uniforms.uCaveTint = { value: tint ? [tint[0], tint[1], tint[2]] : [0, 0, 0] };
        shader.uniforms.uCaveTintMix = { value: tint ? 1 : 0 };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>',
                '#include <common>\nvarying float vCaveBlock;')
            .replace('#include <color_vertex>', `#include <color_vertex>
                vCaveBlock = 0.0;
                #ifdef USE_INSTANCING_COLOR
                    // Céu quase ausente na caverna: a rocha some no escuro, como
                    // some a parede ao lado. Nada de branco fixo.
                    vColor.rgb = color * (0.12 + 0.88 * instanceColor.r);
                    vCaveBlock = instanceColor.g;
                #endif`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>',
                `#include <common>\nvarying float vCaveBlock;\nuniform float uCaveGlow;\nuniform vec3 uCaveTint;\nuniform float uCaveTintMix;\n${WARM_LIGHT_GLSL}`)
            .replace('#include <color_fragment>', `
                vec3 caveAlbedo = diffuseColor.rgb * vColor;
                #include <color_fragment>`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                totalEmissiveRadiance += caveAlbedo * (0.86 * voxelWarmLight(vCaveBlock));
                // Brilho próprio do cogumelo, na cor dele: o vermelho Some no
                // rubi e o azul no cobalto, mesmo no breu total — nunca branco.
                vec3 caveGlowTint = mix(vec3(1.0), uCaveTint / max(max(uCaveTint.r, uCaveTint.g), max(uCaveTint.b, 0.0001)), uCaveTintMix);
                totalEmissiveRadiance += caveAlbedo * caveGlowTint * (uCaveGlow * (0.55 + 0.45 * vCaveBlock));`);
        material.userData.caveFeatureShader = shader;
    };
    return material;
}

/** Material da decoração: o mesmo atlas do terreno, corte por opacidade nenhuma. */
export function createCaveFeatureMaterial(THREE, atlas, { glow = 0, tint = null } = {}) {
    const material = new THREE.MeshLambertMaterial({
        map: atlas, vertexColors: true, side: THREE.FrontSide,
    });
    return configureCaveFeatureLighting(material, { glow, tint });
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
 * Contas de draw call: 6 (espeleotemas) + 2 (cogumelos) por lote de 4×4 chunks,
 * independentemente de quantas centenas de formações o lote tenha.
 */
export function createCaveFeatureAssets(THREE, atlas, { mushroomLight = 0, maxAnisotropy } = {}) {
    const glow = Math.max(0, Math.min(1, mushroomLight / 15));
    const speleothems = createSpeleothemAssets(THREE, { maxAnisotropy });
    const geometries = {
        speleothem: speleothems.geometries,
        mushroom: GLOW_MUSHROOM_VARIANTS.map((_, variant) => createGlowMushroomGeometry(THREE, variant)),
    };
    const materials = {
        speleothem: speleothems.material,
        // Um material por cor: o emissivo próprio do chapéu é o espectro do
        // bloco (`LIGHT_SPECTRA`), então o vermelho brilha rubi e o azul cobalto
        // mesmo no breu — dois programas, um draw call cada, nunca branco.
        mushroom: GLOW_MUSHROOM_VARIANTS.map((variant) => createCaveFeatureMaterial(THREE, atlas, {
            glow, tint: LIGHT_SPECTRA[variant.spectrum] ?? null,
        })),
    };
    return { geometries, materials, speleothemTexture: speleothems.texture };
}

/** Cintilação das tochas nos espeleotemas: um uniform por quadro, zero alocação. */
export { updateSpeleothemLighting };
/** Tom de sol do terreno aplicado aos espeleotemas (o céu nasce depois dos assets). */
export { attachSpeleothemDaylight };
