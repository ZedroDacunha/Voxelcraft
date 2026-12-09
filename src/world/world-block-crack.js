// Animação e integração da rachadura de mineração.
//
// O desenho vem de `src/textures/crack-textures.js` (dez quadros assados uma
// vez); aqui mora o que acontece **durante** a mineração:
//
// - a caixa do decalque se ajusta à **hitbox real** do bloco (cubo, cama,
//   porta, estalactite/estalagmite) em vez de ser sempre um cubo 1,003;
// - o estágio discreto (qual dos dez quadros) anda junto com uma curva
//   **contínua** de opacidade em `miningProgress`, para não haver salto seco
//   entre quadros;
// - cada golpe do braço (`countStrikes`) dá um micro-pulso: reforço transitório
//   de opacidade e micro-escala amortecidos em ~90 ms, mais 2–3 lascas
//   (`world-break-particles.js`) saindo da face atingida;
// - cor e brilho acompanham `skyLight`+`blockLight` do voxel mirado pela mesma
//   fórmula dos blocos em queda — rachadura não brilha no breu, esquenta junto
//   da tocha e azula com a noite;
// - e nada disso aloca por quadro: geometria, textura, arrays e objetos de luz
//   nascem uma vez; o laço só escreve números neles.
//
// Blocos sem volume para rachar (tocha, flor, muda, cogumelo, água) não
// recebem decalque: o retorno deles vem das lascas, do som e do braço. Um cubo
// de rachadura flutuando em volta de um cabo de tocha lê como defeito.

import { BLOCKS, ID } from '../../world-catalog.js';
import { DEFAULT_BLOCK_FACING } from '../../world-block-orientation.js';
import { clamp01, hash3, smoothstep } from '../../world-math.js';
import { BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX } from './world-constants.js';
import { cachedBlockShapes } from './world-mesher.js';
import { isAirLikeVegetation, smoothPlayerLighting } from './world-lighting.js';
import { isSpeleothemType } from './world-cave-speleothems.js';
import { cellYSpan } from './world-cave-speleothems-render.js';
import { CRACK_STAGES, getCrackTexture } from '../textures/crack-textures.js';

/** Seed da rotação discreta de UV por (bloco, face). */
const CRACK_ROTATION_SEED = 4121;

/**
 * Números de projeto da animação. Os testes leem daqui — nada decorado.
 *
 * - `opacityFloor`/`opacityCeiling`: a faixa da curva contínua de opacidade;
 * - `opacityBlend`: quanto da curva é *ease* (o resto é linear) — é o que tira
 *   o salto entre estágios discretos;
 * - `pulseSeconds`: constante de tempo do pulso de impacto (~90 ms);
 * - `pulseBoost`/`pulseScale`: o reforço de opacidade e a micro-escala do pulso;
 * - `overlayInset`: quanto a caixa passa da hitbox (meio milímetro por lado);
 * - `polygonOffset`: o viés de profundidade que põe o decalque à frente da face
 *   do bloco **e da moldura clara do destaque de seleção** desenhada nela —
 *   com −3/−3 as pontas perto das arestas não perdem o contraste para o branco;
 * - `renderOrder`: dentro do passe transparente, o decalque compõe depois do
 *   céu/nuvem e antes da chuva — nunca atrás de outra camada transparente;
 * - `lightCeiling`: o decalque nunca estoura o teto de arte do GUIA-DE-ARTE.
 */
export const CRACK_TUNING = Object.freeze({
    opacityFloor: 0.34,
    opacityCeiling: 0.96,
    opacityBlend: 0.45,
    pulseBoost: 0.55,
    pulseSeconds: 0.09,
    pulseScale: 0.022,
    overlayInset: 0.004,
    polygonOffset: -3,
    renderOrder: 2,
    lightCeiling: 1.0,
    chipCount: 2,
    chipOffset: 0.06,
    chipSpread: 0.18,
    chipSpeed: 0.55,
});

/** Ordem das faces na `BoxGeometry` do THREE: +X, -X, +Y, -Y, +Z, -Z. */
export const CRACK_FACE_NORMALS = Object.freeze([
    Object.freeze([1, 0, 0]), Object.freeze([-1, 0, 0]),
    Object.freeze([0, 1, 0]), Object.freeze([0, -1, 0]),
    Object.freeze([0, 0, 1]), Object.freeze([0, 0, -1]),
]);

/** Estágio discreto (0..9) para um progresso 0..1. */
export function crackStageFor(progress) {
    const p = clamp01(progress);
    return Math.min(CRACK_STAGES - 1, Math.max(0, Math.floor(p * CRACK_STAGES)));
}

/**
 * Opacidade contínua do decalque.
 *
 * Mistura um *ease* com o linear para a curva subir sem degrau entre os dez
 * estágios, e soma o pulso de impacto como reforço transitório que caminha até
 * o teto — bater no bloco deixa a fratura mais funda por um instante.
 * Monótona em `progress` para um mesmo pulso.
 */
export function crackOpacity(progress, pulse = 0) {
    const p = clamp01(progress);
    const { opacityFloor, opacityCeiling, opacityBlend, pulseBoost } = CRACK_TUNING;
    const curve = opacityBlend * smoothstep(0, 1, p) + (1 - opacityBlend) * p;
    const base = opacityFloor + (opacityCeiling - opacityFloor) * curve;
    const boost = pulseBoost * clamp01(pulse);
    return Math.min(opacityCeiling, base + (opacityCeiling - base) * boost);
}

/**
 * Rotação discreta de UV (0, 90, 180 ou 270 graus) de uma face do decalque,
 * derivada só de `(x, y, z)` e do índice da face: dois blocos vizinhos não
 * mostram a mesma fratura na mesma orientação, e o mesmo bloco mostra sempre a
 * mesma — determinístico, sem sorteio por quadro.
 */
export function crackFaceRotation(x, y, z, face) {
    return Math.floor(hash3(x, y, z, CRACK_ROTATION_SEED + face * 977) * 4) % 4;
}

/**
 * Cor do decalque sob a luz do voxel, na mesma fórmula dos blocos em queda
 * (`shade` a partir de `skyLight`/`blockLight` normalizados, calor de tocha no
 * vermelho e frio no azul). Escreve em `out` — nenhuma alocação por quadro.
 * O brilho é cortado em `lightCeiling`: perto da tocha o decalque esquenta,
 * mas não estoura o branco.
 */
export function crackShadeInto(sky, block, out) {
    const local = clamp01(block);
    const raw = Math.max(
        0.18 + clamp01(sky) * 0.82,
        0.18 + Math.min(BLOCK_LIGHT_MAX, local * BLOCK_LIGHT_GAIN) * 0.82,
    );
    const warm = 1 + local * 0.2;
    const cool = 1 - local * 0.15;
    const peak = raw * warm;
    const scale = peak > CRACK_TUNING.lightCeiling ? CRACK_TUNING.lightCeiling / peak : 1;
    out.r = raw * warm * scale;
    out.g = raw * scale;
    out.b = raw * cool * scale;
    return out;
}

/**
 * Como o decalque cobre este tipo de bloco:
 *
 * - `hide`: sem volume para rachar (tocha, flor, muda, cogumelo, água);
 * - `shapes`: a hitbox real vem das caixas do render (cama, porta);
 * - `speleothem`: o cone da formação, do mesmo `roll` que o render usa;
 * - `cube`: o bloco cheio (pedra, terra, minério, folha, fornalha, baú…).
 */
export function crackShapeMode(type) {
    const block = BLOCKS[type];
    if (!block) return 'hide';
    if (isSpeleothemType(type, ID)) return 'speleothem';
    const render = block.render ?? 'opaque';
    if (render === 'torch' || render === 'liquid') return 'hide';
    if (isAirLikeVegetation(block)) return 'hide';
    if (render === 'bed' || render === 'door') return 'shapes';
    return 'cube';
}

/**
 * Monta o decalque de rachadura de uma sessão.
 *
 * - `readLight(x, y, z, out)`: preenche `{ sky, block }` normalizados em 0..1
 *   (`sampleVoxelLight` com o `read` do jogo);
 * - `daylight()`: o fator solar do dia (`daylightForObjects`);
 * - `blockFacing(x, y, z)`: a orientação de cama/porta guardada no mundo;
 * - `speleothemRoll(x, y, z, type)`: `{ roll, baseY }` do render das cavernas;
 * - `spawnChips(origin, direction, type, count)`: as lascas de cada golpe.
 */
export function createBlockCrack({
    THREE,
    getScene,
    readLight = null,
    daylight = () => 1,
    blockFacing = () => DEFAULT_BLOCK_FACING,
    speleothemRoll = null,
    spawnChips = null,
}) {
    const texture = getCrackTexture(THREE);
    texture.repeat.set(1 / CRACK_STAGES, 1);
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const baseUV = Float32Array.from(geometry.attributes.uv.array);
    const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: CRACK_TUNING.polygonOffset,
        polygonOffsetUnits: CRACK_TUNING.polygonOffset,
    });
    material.opacity = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'BlockCrackOverlay';
    mesh.visible = false;
    mesh.frustumCulled = false;
    // À frente da moldura de seleção: o branco do destaque é do passe opaco do
    // terreno, então o decalque (transparente, com viés de profundidade −3)
    // compõe por cima dele — as pontas não são lavadas pela moldura clara.
    mesh.renderOrder = CRACK_TUNING.renderOrder;
    getScene?.()?.add(mesh);

    // Estado e rascunhos: tudo nasce aqui, uma vez. O laço só escreve.
    const target = { x: 0, y: 0, z: 0, type: 0, nx: 0, ny: 0, nz: 1 };
    const box = { minX: 0, minY: 0, minZ: 0, maxX: 1, maxY: 1, maxZ: 1 };
    const lightTarget = { sky: 1, block: 0 };
    const lightSmooth = { sky: 1, block: 0 };
    const shadeOut = { r: 1, g: 1, b: 1 };
    const chipOrigin = [0, 0, 0];
    const chipDirection = [0, 0, 0];
    let boxReady = false;
    let stage = -1;
    let progress = 0;
    let pulse = 0;
    let strikes = 0;
    let keyX = NaN, keyY = NaN, keyZ = NaN, keyType = -1;

    function cubeBox(x, y, z, out) {
        out.minX = x; out.maxX = x + 1;
        out.minY = y; out.maxY = y + 1;
        out.minZ = z; out.maxZ = z + 1;
        return true;
    }

    /** União das caixas de cama/porta no espaço da célula → mundo. */
    function shapesBox(x, y, z, type, out) {
        const block = BLOCKS[type];
        const shapes = cachedBlockShapes(type, blockFacing(x, y, z) || DEFAULT_BLOCK_FACING, block.render);
        if (!shapes || shapes.length === 0) return cubeBox(x, y, z, out);
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (const shape of shapes) {
            minX = Math.min(minX, shape.min[0]); maxX = Math.max(maxX, shape.max[0]);
            minY = Math.min(minY, shape.min[1]); maxY = Math.max(maxY, shape.max[1]);
            minZ = Math.min(minZ, shape.min[2]); maxZ = Math.max(maxZ, shape.max[2]);
        }
        out.minX = x + minX; out.maxX = x + maxX;
        out.minY = y + minY; out.maxY = y + maxY;
        out.minZ = z + minZ; out.maxZ = z + maxZ;
        return true;
    }

    /**
     * O cone da formação, do mesmo `roll` que o render instancia: meia-largura
     * do anel mais largo e vão em Y escalados pela micro-variação sorteada. A
     * formação de dois blocos atravessa a célula do par — o decalque cobre o
     * cone inteiro, do plano da rocha-mãe até a ponta.
     */
    function speleothemBox(x, z, found, out) {
        const roll = found?.roll;
        const template = roll?.template;
        if (!template || !Array.isArray(template.boxes) || template.boxes.length === 0) return false;
        const scaleX = roll.scale?.[0] ?? 1;
        const scaleY = roll.scale?.[1] ?? 1;
        let half = 0, y0 = Infinity, y1 = -Infinity;
        for (const part of template.boxes) {
            half = Math.max(half, (part.max[0] - part.min[0]) * 0.5 * scaleX);
            const span = cellYSpan(template, part);
            y0 = Math.min(y0, span[0] * scaleY);
            y1 = Math.max(y1, span[1] * scaleY);
        }
        const baseY = found.baseY;
        out.minX = x + 0.5 - half; out.maxX = x + 0.5 + half;
        out.minZ = z + 0.5 - half; out.maxZ = z + 0.5 + half;
        out.minY = baseY + y0; out.maxY = baseY + y1;
        return true;
    }

    function resolveBox(x, y, z, type, out) {
        switch (crackShapeMode(type)) {
            case 'hide': return false;
            case 'shapes': return shapesBox(x, y, z, type, out);
            case 'speleothem': {
                const found = speleothemRoll ? speleothemRoll(x, y, z, type) : null;
                return found ? speleothemBox(x, z, found, out) : cubeBox(x, y, z, out);
            }
            default: return cubeBox(x, y, z, out);
        }
    }

    /**
     * Rotação discreta de UV por face. Escreve **dentro** do atributo existente
     * (nenhuma alocação) e só roda quando o alvo muda de célula.
     */
    function writeFaceUV(x, y, z) {
        const uv = geometry.attributes.uv;
        for (let face = 0; face < CRACK_FACE_NORMALS.length; face++) {
            const rotation = crackFaceRotation(x, y, z, face);
            for (let corner = 0; corner < 4; corner++) {
                const i = face * 4 + corner;
                const a = baseUV[i * 2], b = baseUV[i * 2 + 1];
                let u = a, v = b;
                if (rotation === 1) { u = 1 - b; v = a; }
                else if (rotation === 2) { u = 1 - a; v = 1 - b; }
                else if (rotation === 3) { u = b; v = 1 - a; }
                uv.setXY(i, u, v);
            }
        }
        uv.needsUpdate = true;
    }

    /** Mira o decalque num alvo de raycast (`{x,y,z,type,nx,ny,nz}`). */
    function setTarget(hit) {
        if (!hit) { clear(); return; }
        const sameCell = hit.x === keyX && hit.y === keyY && hit.z === keyZ && hit.type === keyType;
        const sameFace = sameCell && hit.nx === target.nx && hit.ny === target.ny && hit.nz === target.nz;
        if (sameFace) return;
        if (!sameCell) {
            boxReady = resolveBox(hit.x, hit.y, hit.z, hit.type, box);
            keyX = hit.x; keyY = hit.y; keyZ = hit.z; keyType = hit.type;
            if (!boxReady) { clear(); return; }
        }
        target.x = hit.x; target.y = hit.y; target.z = hit.z; target.type = hit.type;
        target.nx = hit.nx || 0; target.ny = hit.ny || 0; target.nz = hit.nz || 0;
        if (target.nx === 0 && target.ny === 0 && target.nz === 0) target.nz = 1;
        writeFaceUV(hit.x, hit.y, hit.z);
    }

    function setProgress(value) {
        progress = value > 0 ? value : 0;
    }

    /**
     * Um golpe do braço: pulso de opacidade/escala e 2–3 lascas saindo da face
     * atingida. `count` vem de `countStrikes` (no máximo 2 por quadro).
     */
    function strike(count = 1) {
        if (!boxReady || progress <= 0) return;
        pulse = Math.min(1.5, pulse + count);
        if (!spawnChips) return;
        const reach = 0.5 + CRACK_TUNING.chipOffset;
        chipOrigin[0] = target.x + 0.5 + target.nx * reach;
        chipOrigin[1] = target.y + 0.5 + target.ny * reach;
        chipOrigin[2] = target.z + 0.5 + target.nz * reach;
        chipDirection[0] = target.nx;
        chipDirection[1] = target.ny;
        chipDirection[2] = target.nz;
        spawnChips(chipOrigin, chipDirection, target.type, CRACK_TUNING.chipCount + strikes);
        strikes = (strikes + 1) % 2;
    }

    /** Some já: soltou o botão, trocou de bloco, quebrou, abriu inventário. */
    function clear() {
        progress = 0;
        pulse = 0;
        stage = -1;
        boxReady = false;
        keyX = NaN; keyY = NaN; keyZ = NaN; keyType = -1;
        mesh.visible = false;
        material.opacity = 0;
    }

    /** Avança pulso, luz e escrita final. Sem alocação nenhuma aqui dentro. */
    function update(dt) {
        if (!boxReady || progress <= 0) {
            if (mesh.visible) { mesh.visible = false; material.opacity = 0; }
            return;
        }
        if (pulse > 0) {
            pulse *= Math.exp(-Math.max(0, dt) / CRACK_TUNING.pulseSeconds);
            if (pulse < 0.002) pulse = 0;
        }
        if (readLight) {
            readLight(
                target.x + 0.5 + target.nx * 0.55,
                target.y + 0.5 + target.ny * 0.55,
                target.z + 0.5 + target.nz * 0.55,
                lightTarget,
            );
            lightTarget.sky *= daylight();
            // Mesma constante de tempo da luz do jogador (τ = 100 ms).
            smoothPlayerLighting(lightSmooth, lightTarget, dt);
        }
        crackShadeInto(lightSmooth.sky, lightSmooth.block, shadeOut);
        material.color.setRGB(shadeOut.r, shadeOut.g, shadeOut.b);

        const nextStage = crackStageFor(progress);
        if (nextStage !== stage) {
            stage = nextStage;
            texture.offset.x = stage / CRACK_STAGES;
        }
        material.opacity = crackOpacity(progress, pulse);

        const inset = CRACK_TUNING.overlayInset;
        const boost = 1 + CRACK_TUNING.pulseScale * clamp01(pulse);
        mesh.position.set(
            (box.minX + box.maxX) * 0.5,
            (box.minY + box.maxY) * 0.5,
            (box.minZ + box.maxZ) * 0.5,
        );
        mesh.scale.set(
            (box.maxX - box.minX + inset * 2) * boost,
            (box.maxY - box.minY + inset * 2) * boost,
            (box.maxZ - box.minZ + inset * 2) * boost,
        );
        mesh.visible = true;
    }

    return {
        mesh,
        material,
        setTarget,
        setProgress,
        strike,
        clear,
        update,
        get progress() { return progress; },
        get pulse() { return pulse; },
        get stage() { return stage; },
        get visible() { return mesh.visible; },
        get box() { return box; },
        get boxReady() { return boxReady; },
    };
}
