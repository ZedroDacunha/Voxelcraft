/**
 * Itens 3D sobre o tampo da bancada de trabalho (CRAFTING_TABLE).
 *
 * Parte 2 da bancada imersiva: com o painel compacto aberto, os nove
 * quadrantes da grade 3×3 da UI aparecem **em cima do tampo do bloco** no
 * mundo — bloco vira cubo apoiado no tampo, item/ferramenta vira sprite
 * deitado (com a arte de `spritePixels`) e pilhas viram camadas.
 *
 * O módulo é uma fábrica de estado (sem DOM e sem importar Three/estado do
 * jogo): `THREE`, cena, catálogo, construtores de geometria, `spritePixels`,
 * materiais e o gancho de luz (`lightWorldObject`) entram por parâmetro, o
 * mesmo arranjo de `world-mesher.js` e `world-mesher-render.js`. Os materiais
 * recebidos são **clonados** aqui dentro: iluminar o tampo nunca altera os
 * materiais globais do mundo.
 *
 * Coordenadas:
 *  - o grupo raiz fica no centro do tampo: `(tableX + 0.5, tableY + 1.0,
 *    tableZ + 0.5)`;
 *  - o grupo é girado em múltiplos de 90° (`snapCraftingTableYaw`) para que a
 *    coluna 0..2 da UI (esq→dir) e a linha 0..2 (fundo→frente) batam com a
 *    visão do jogador que abriu a bancada;
 *  - `craftingSlotLocalOffset` devolve o centro de cada quadrante no espaço
 *    local (tampo 16×16: ±4.5/16 m = ±0.28125 m), e `getSlotWorldPosition`
 *    entrega o mesmo ponto no mundo — insumo da Parte 3 (braço articulado).
 *
 * Ciclo de vida: `setStation` posiciona/gira o grupo, `syncSlots` (ou
 * `update(dt, slots)` a cada quadro) mantém os quadrantes em dia com a grade
 * real, `clear` esvazia e esconde (sem descartar os caches) e `dispose`
 * devolve todas as geometrias e materiais clonados.
 */

import { sampleRgbLightingAt } from '../world/world-lighting.js';
import { heldTorchWarmthAt } from '../../world-particle-lighting.js';

/** Deslocamento do centro do tampo ao centro do quadrante: 4,5/16 m (0,28125). */
const GRID_CELL = 4.5 / 16;

/** Lado do cubo do bloco sobre o tampo (em metros). */
const CUBE_EDGE = 0.165;

/** Metade do lado do cubo: centro vertical da primeira camada. */
const CUBE_HALF_EDGE = CUBE_EDGE / 2;

/** Folga mínima acima do tampo para o item não z-fightar com o bloco. */
const BASE_LIFT = 0.002;

/** Distância vertical entre camadas de uma pilha de blocos. */
const CUBE_LAYER_STEP = CUBE_EDGE + BASE_LIFT;

/** Tamanho de cada pixel do sprite (mesma unidade dos pixel arts 16×16). */
const SPRITE_PIXEL = 0.015;

/** Altura e passo das camadas de sprites deitados. */
const SPRITE_BASE = 0.010;
const SPRITE_LAYER_STEP = 0.012;

/** Duração e escala inicial do pop-in (ease-out cúbico). */
const POP_DURATION = 0.11;
const POP_START_SCALE = 0.35;

/**
 * Leve ângulo diagonal por quadrante (radianos) — dá vida de "itens jogados
 * sobre a mesa" sem nunca alinhar dois quadrantes iguais. Determinístico: o
 * mesmo slot sempre nasce com a mesma inclinação.
 */
const QUADRANT_TILT = Object.freeze([
    0.32, -0.24, 0.18,
    -0.38, 0.26, -0.20,
    0.40, -0.30, 0.15,
]);

const SLOT_COUNT = 9;
const MATERIAL_KEYS = ['solid', 'cutout', 'liquid', 'tallGrass', 'sprite'];

/**
 * Famílias cuja geometria tem atributo `color` e depende dele para a cor:
 *  - `sprite`: o ícone não usa `map`; o RGB vem todo de `buildSpriteGeo`
 *    (atributo `color`), então `vertexColors` precisa ficar ligado;
 *  - `tallGrass`: `createTallGrassGeometry` grava a tint do capim em `color`.
 * As famílias de cubo (`solid`, `cutout`, `liquid`) usam `buildCubeGeo`, que
 * só gera `position/normal/uv`: ligar `vertexColors` nelas faz o WebGL ler o
 * atributo ausente como preto — foi o que apagou folhas e vidro no tampo.
 */
const VERTEX_COLOR_MATERIALS = new Set(['sprite', 'tallGrass']);

/** Scratch reutilizado por `getSlotWorldPosition` (sem alocar por chamada). */
const _slotScratch = { x: 0, y: 0, z: 0 };

/**
 * Cria um `MeshLambertMaterial` limpo para itens da bancada e miniaturas da
 * mão, copiando apenas propriedades visuais seguras da origem.
 *
 * Nunca copia `onBeforeCompile` nem `customProgramCacheKey` do terreno
 * (`sandConnection`, `torchInfluence`, `lightHue`, `aWindWeight`), garantindo
 * compatibilidade total com `buildCubeGeo` (`position`/`normal`/`uv`) e
 * `buildSpriteGeo` (`position`/`normal`/`color`).
 */
export function createCleanCraftingMaterial(THREE, source = null, { vertexColors = false, tag = '' } = {}) {
    const params = { vertexColors: Boolean(vertexColors) };
    if (source) {
        if (source.map != null) params.map = source.map;
        if (source.alphaTest > 0) params.alphaTest = source.alphaTest;
        if (source.transparent) params.transparent = true;
        if (Number.isFinite(source.opacity)) params.opacity = source.opacity;
        if (typeof source.depthWrite === 'boolean') params.depthWrite = source.depthWrite;
        if (source.side != null) params.side = source.side;
    }
    const material = new THREE.MeshLambertMaterial(params);
    if (source?.color && typeof material.color?.copy === 'function') {
        material.color.copy(source.color);
    }
    material.vertexColors = Boolean(vertexColors);
    material.needsUpdate = true;
    if (tag) material.userData = { craftingTableItemMaterial: tag };
    return material;
}

/**
 * Amostra a luz unificada no voxel de ar imediatamente acima do tampo da
 * bancada (`floor(x), floor(y), floor(z)` → `tableY + 1` quando `y = tableY + 1.15`).
 *
 * Duas correções críticas em relação a `lightWorldObject`:
 *  1. `Math.floor(y) + 0.5` lê 100% do voxel de ar acima da mesa em vez de
 *     misturar 35% do interior sólido da própria `CRAFTING_TABLE` (`0, 0`);
 *  2. NÃO multiplica `sky` por `daylightForObjects(day)` porque os itens usam
 *     `MeshLambertMaterial` na cena — que já recebe `hemiLight`/`sunLight`
 *     moduladas pelo ciclo solar. Assim a luminosidade e matiz batem 1:1 com
 *     o topo da `CRAFTING_TABLE` no dia, crepúsculo, noite e em cavernas.
 *
 * Também compõe a contribuição direta da tocha segurada (`heldLight`) com
 * atenuação física pela distância até `(x, y, z)`.
 */
export function sampleCraftingTableSurfaceLight(x, y, z, read, heldLight = null, out = {}) {
    const ax = Math.floor(x) + 0.5;
    const ay = Math.floor(y) + 0.5;
    const az = Math.floor(z) + 0.5;
    const sample = sampleRgbLightingAt(ax, ay, az, read, out);
    const heldWarmth = heldTorchWarmthAt(heldLight, x, y, z);
    if (heldWarmth > 0) {
        sample.block = 1 - (1 - sample.block) * (1 - heldWarmth);
        const total = sample.block || 1;
        const prevStrength = sample.hueStrength ?? 0;
        sample.hueStrength = Math.max(0, prevStrength * (1 - heldWarmth / total));
    }
    return sample;
}

/**
 * Centro do quadrante `slotIndex` (0..8) no espaço local do tampo.
 *
 * `row = floor(i/3)` cresce do fundo (0) para a frente (2) e `col = i%3`
 * cresce da esquerda (0) para a direita (2) **como o jogador vê**; o grupo
 * raiz girado faz o resto. Escreve em `out` (sem alocar por chamada) e o
 * devolve; sem `out`, cria um objeto novo.
 */
export function craftingSlotLocalOffset(slotIndex, out = {}) {
    const raw = Math.floor(Number(slotIndex) || 0);
    const i = Math.max(0, Math.min(SLOT_COUNT - 1, raw));
    const row = Math.floor(i / 3);
    const col = i % 3;
    out.x = (col - 1) * GRID_CELL;
    out.y = 0;
    out.z = (row - 1) * GRID_CELL;
    return out;
}

/**
 * Rotação Y (em múltiplos exatos de 90°) para a bancada em `(tableX,
 * tableZ)` encarar o jogador em `(playerX, playerZ)`.
 *
 * O grupo girado tem o +Z local apontando para o jogador (frente da grade) e
 * o +X local para a direita dele (coluna 0..2 esq→dir), então a linha 0 fica
 * longe e a linha 2 perto — a mesma leitura da grade 3×3 da UI. Trabalha com
 * a direção do **centro do bloco** até o jogador, arredondada ao quarto de
 * volta mais próximo, e devolve o ângulo em `[0, 2π)`.
 */
export function snapCraftingTableYaw(playerX, playerZ, tableX, tableZ) {
    const dx = Number(playerX) - (Number(tableX) + 0.5);
    const dz = Number(playerZ) - (Number(tableZ) + 0.5);
    if (!Number.isFinite(dx) || !Number.isFinite(dz) || (dx === 0 && dz === 0)) return 0;
    const quarter = Math.PI / 2;
    const snapped = Math.round(Math.atan2(dx, dz) / quarter) * quarter;
    const full = Math.PI * 2;
    return ((snapped % full) + full) % full;
}

/** Quantas camadas a pilha desenha: 1 = 1, 2..15 = 2, 16+ = 3. */
function stackLayers(count) {
    const n = Number(count) || 0;
    if (n <= 1) return 1;
    if (n < 16) return 2;
    return 3;
}

/** Ease-out cúbico do pop-in: rápido no começo, assentando no fim. */
function easeOutCubic(t) {
    const clamped = Math.max(0, Math.min(1, t));
    const inv = 1 - clamped;
    return 1 - inv * inv * inv;
}

/** Assinatura de conteúdo de um slot (id + contagem + dano) para diff barato. */
function slotSignature(slot) {
    if (!slot || slot.id == null) return '';
    return `${slot.id}:${Number(slot.count) || 0}:${slot.damage || 0}`;
}

/**
 * Fábrica do display 3D da bancada.
 *
 * @param {object} deps
 * @param {object} deps.THREE            namespace do Three.js (r160)
 * @param {object} deps.scene            cena onde o grupo raiz entra
 * @param {object} deps.items            catálogo ITEMS (id → definição)
 * @param {object} deps.blocks           catálogo BLOCKS (id → definição)
 * @param {(tiles:object, size:number) => object} deps.buildCubeGeo
 * @param {(pixels:Array, px:number, depth:number) => object} deps.buildSpriteGeo
 * @param {(kind:string, mat:string) => Array|null} deps.spritePixels
 * @param {(opts:{THREE:object, variant?:number}) => object} [deps.createTallGrassGeometry]
 * @param {object} deps.materials        `{ solid, cutout, liquid, tallGrass, sprite }`
 * @param {(root:object, x:number, y:number, z:number) => void} [deps.lightObject]
 */
export function createCraftingTableItemDisplay({
    THREE,
    scene,
    items,
    blocks,
    buildCubeGeo,
    buildSpriteGeo,
    spritePixels,
    createTallGrassGeometry = null,
    materials = {},
    lightObject = null,
} = {}) {
    if (!THREE || !scene) throw new Error('createCraftingTableItemDisplay precisa de THREE e scene');

    const root = new THREE.Group();
    root.name = 'crafting-table-items';
    root.visible = false;

    let station = null;
    let disposed = false;

    // --- materiais limpos e isolados (nunca os globais do mundo) -----------
    const materialClones = new Map();
    const cloneMaterial = (key) => {
        if (materialClones.has(key)) return materialClones.get(key);
        const source = materials?.[key];
        // Nunca clona `onBeforeCompile`/`customProgramCacheKey` do terreno
        // (`sandConnection`, `torchInfluence`, `lightHue`, `aWindWeight`), nem
        // herda `vertexColors: true` em cubos (`buildCubeGeo` só gera
        // `position/normal/uv`: sem atributo `color` o WebGL lê preto).
        const clone = createCleanCraftingMaterial(THREE, source, {
            vertexColors: VERTEX_COLOR_MATERIALS.has(key),
            tag: key,
        });
        materialClones.set(key, clone);
        return clone;
    };
    for (const key of MATERIAL_KEYS) cloneMaterial(key);

    // --- caches de geometria por item ------------------------------------
    // `blk:<id>` para blocos (cubo/capim) e `spr:<id>` para sprites/itens.
    const geometryCache = new Map();

    const blockForItem = (item, id) => {
        if (!item) return null;
        if (!item.sprite) return blocks?.[item.block ?? id] ?? null;
        if (item.sprite.kind === 'block' && item.block != null) return blocks?.[item.block] ?? null;
        return null;
    };

    const geometryForItem = (id, item) => {
        const block = blockForItem(item, id);
        const isBlock = Boolean(block && block.tiles);
        const key = `${isBlock ? 'blk' : 'spr'}:${id}`;
        if (geometryCache.has(key)) return geometryCache.get(key);
        let geometry = null;
        if (isBlock) {
            geometry = block.render === 'instanced' && typeof createTallGrassGeometry === 'function'
                ? createTallGrassGeometry({ THREE }).scale(0.4, 0.4, 0.4)
                : buildCubeGeo(block.tiles, CUBE_EDGE);
        } else if (item?.sprite && typeof spritePixels === 'function' && typeof buildSpriteGeo === 'function') {
            const pixels = spritePixels(item.sprite.kind, item.sprite.mat);
            const px = pixels && pixels.length > 16 ? SPRITE_PIXEL * (16 / pixels.length) : SPRITE_PIXEL;
            geometry = pixels ? buildSpriteGeo(pixels, px, px) : null;
        }
        if (geometry) geometryCache.set(key, geometry);
        return geometry;
    };

    const materialKeyForItem = (block, isBlock) => {
        if (!isBlock) return 'sprite';
        const render = block.render ?? 'opaque';
        if (render === 'instanced') return 'tallGrass';
        if (render === 'cutout') return 'cutout';
        if (render === 'liquid') return 'liquid';
        return 'solid';
    };

    // --- quadrantes -------------------------------------------------------
    const slotGroups = [];
    const slotStacks = [];
    const slotState = [];
    for (let i = 0; i < SLOT_COUNT; i++) {
        const group = new THREE.Group();
        group.name = `crafting-slot-${i}`;
        const offset = craftingSlotLocalOffset(i);
        group.position.set(offset.x, 0, offset.z);
        root.add(group);
        slotGroups.push(group);

        const stack = new THREE.Group();
        stack.visible = false;
        group.add(stack);
        slotStacks.push(stack);

        slotState.push({ signature: null, meshes: [], pop: 1, animating: false });
    }

    function resetSlot(i) {
        const state = slotState[i];
        const stack = slotStacks[i];
        for (const mesh of state.meshes) stack.remove(mesh);
        state.meshes.length = 0;
        state.signature = null;
        state.pop = 1;
        state.animating = false;
        stack.visible = false;
        stack.scale.setScalar(1);
    }

    function findLiveLitMaterial(key, baseClone) {
        if (root.parent !== scene) return null;
        for (let s = 0; s < SLOT_COUNT; s++) {
            const meshes = slotState[s].meshes;
            for (let m = 0; m < meshes.length; m++) {
                const candidate = meshes[m];
                if (candidate.userData?.craftingTableMaterialKey === key
                    && candidate.material
                    && candidate.material !== baseClone) {
                    return candidate.material;
                }
            }
        }
        return null;
    }

    function rebuildSlot(i, slot, signature, animate = true) {
        const state = slotState[i];
        const stack = slotStacks[i];
        for (const mesh of state.meshes) stack.remove(mesh);
        state.meshes.length = 0;
        state.animating = false;
        state.pop = 1;
        stack.scale.setScalar(1);

        const id = slot && slot.id != null ? slot.id : null;
        const item = id != null ? items?.[id] : null;
        const block = item ? blockForItem(item, id) : null;
        const isBlock = Boolean(block && block.tiles);
        const geometry = item ? geometryForItem(id, item) : null;
        if (!item || !geometry) {
            state.signature = signature;
            stack.visible = false;
            return false;
        }

        const matKey = materialKeyForItem(block, isBlock);
        const baseClone = cloneMaterial(matKey);
        const liveLit = findLiveLitMaterial(matKey, baseClone);
        const material = liveLit ?? baseClone;
        const needsRefresh = !liveLit;
        const layers = stackLayers(slot.count);
        for (let layer = 0; layer < layers; layer++) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.userData.craftingTableMaterialKey = matKey;
            // O mini-item vive dentro do tampo (grupo pequeno, filho de um
            // bloco): o culling por esfera do frustum só serve para esconder
            // o item em ângulos rasantes em que ele ainda aparece na tela.
            mesh.frustumCulled = false;
            if (isBlock) {
                // Camadas alinhadas no centro do quadrante; camadas acima
                // recebem leve giro Y determinístico para quebrar rigidez.
                mesh.position.set(0, CUBE_HALF_EDGE + BASE_LIFT + layer * CUBE_LAYER_STEP, 0);
                if (layer > 0) mesh.rotation.y = QUADRANT_TILT[i] * 0.35 * (layer % 2 === 0 ? -1 : 1);
            } else {
                // Sprite deitado (arte no plano XZ) com diagonal própria do
                // quadrante; camadas extras empilham de leve.
                mesh.rotation.x = -Math.PI / 2;
                mesh.rotation.z = QUADRANT_TILT[i] + layer * 0.08;
                mesh.position.set(0, SPRITE_BASE + layer * SPRITE_LAYER_STEP, 0);
            }
            stack.add(mesh);
            state.meshes.push(mesh);
        }
        stack.visible = true;
        stack.scale.setScalar(animate ? POP_START_SCALE : 1);
        state.signature = signature;
        state.pop = animate ? 0 : 1;
        state.animating = animate;
        state.popStart = animate ? POP_START_SCALE : 1;
        return needsRefresh;
    }

    /** Leve amortecimento/pop no item já pousado (ex.: conclusão de receita). */
    function pulseSlot(slotIndex, startScale = 0.84) {
        if (disposed || !station || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= SLOT_COUNT) return api;
        const state = slotState[slotIndex];
        if (state.meshes.length === 0) return api;
        const clamped = Math.max(0.5, Math.min(0.98, Number(startScale) || 0.84));
        state.popStart = clamped;
        state.pop = 0;
        state.animating = true;
        slotStacks[slotIndex].scale.setScalar(clamped);
        return api;
    }

    function applyLight() {
        if (!station || !lightObject || !root.parent) return;
        lightObject(root, station.x + 0.5, station.y + 1.15, station.z + 0.5);
    }

    /**
     * Re-registra o grupo na cena antes de iluminar: `updateCreatureVoxelLighting`
     * clona materiais uma única vez por raiz (e solta as cópias no evento
     * `removed`). Trocar o conteúdo de um quadrante cria malhas novas; sem
     * remover e recolocar a raiz, elas ficariam sem a cópia iluminada.
     */
    function refreshLightingRegistration() {
        if (!root.parent) return;
        root.removeFromParent();
        scene.add(root);
    }

    function setStation(stationData, { playerX = 0, playerZ = 0 } = {}) {
        if (disposed) return api;
        if (!stationData || ![stationData.x, stationData.y, stationData.z].every(Number.isFinite)) {
            clearDisplay();
            return api;
        }
        const previous = station;
        const same = Boolean(previous)
            && previous.x === stationData.x && previous.y === stationData.y && previous.z === stationData.z;
        station = { x: stationData.x, y: stationData.y, z: stationData.z };
        root.position.set(station.x + 0.5, station.y + 1.0, station.z + 0.5);
        root.rotation.set(0, snapCraftingTableYaw(playerX, playerZ, station.x, station.z), 0);
        root.visible = true;
        if (root.parent !== scene) scene.add(root);
        if (!same) for (let i = 0; i < SLOT_COUNT; i++) resetSlot(i);
        applyLight();
        return api;
    }

    /**
     * Sincroniza os nove quadrantes com `slots`.
     *
     * `animate: false` monta os itens já em escala cheia (sem o pop-in): é o
     * caminho da sincronização imediata quando o display nasce com a bancada
     * já aberta — o item precisa aparecer no primeiro quadro, não crescer
     * depois.
     */
    function syncSlots(slots, { animate = true } = {}) {
        if (disposed || !station) return api;
        const source = Array.isArray(slots) ? slots : [];
        let needsLightingRefresh = false;
        for (let i = 0; i < SLOT_COUNT; i++) {
            const slot = source[i] ?? null;
            const signature = slotSignature(slot);
            const state = slotState[i];
            if (state.signature === signature) continue;
            if (rebuildSlot(i, slot, signature, animate !== false)) {
                needsLightingRefresh = true;
            }
        }
        if (needsLightingRefresh) refreshLightingRegistration();
        applyLight();
        return api;
    }

    function update(dt, slots) {
        if (disposed) return api;
        if (slots !== undefined) syncSlots(slots);
        if (!station) return api;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        for (let i = 0; i < SLOT_COUNT; i++) {
            const state = slotState[i];
            if (!state.animating) continue;
            state.pop = Math.min(1, state.pop + step / POP_DURATION);
            const eased = easeOutCubic(state.pop);
            const base = state.popStart ?? POP_START_SCALE;
            slotStacks[i].scale.setScalar(base + (1 - base) * eased);
            if (state.pop >= 1) {
                state.animating = false;
                state.popStart = POP_START_SCALE;
                slotStacks[i].scale.setScalar(1);
            }
        }
        applyLight();
        return api;
    }

    function getSlotWorldPosition(slotIndex, out = {}) {
        const local = craftingSlotLocalOffset(slotIndex, _slotScratch);
        const yaw = root.rotation.y;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        out.x = root.position.x + local.x * cos + local.z * sin;
        out.y = root.position.y;
        out.z = root.position.z - local.x * sin + local.z * cos;
        return out;
    }

    function clearDisplay() {
        if (disposed) return api;
        if (!station && !root.parent && !root.visible) return api;
        for (let i = 0; i < SLOT_COUNT; i++) resetSlot(i);
        root.visible = false;
        if (root.parent) root.removeFromParent();
        station = null;
        return api;
    }

    function dispose() {
        if (disposed) return;
        if (station || root.parent || root.visible) {
            for (let i = 0; i < SLOT_COUNT; i++) resetSlot(i);
            root.visible = false;
            if (root.parent) root.removeFromParent();
            station = null;
        }
        disposed = true;
        for (const geometry of geometryCache.values()) {
            if (geometry && typeof geometry.dispose === 'function') geometry.dispose();
        }
        geometryCache.clear();
        for (const material of materialClones.values()) {
            if (material && typeof material.dispose === 'function') material.dispose();
        }
        materialClones.clear();
        for (const group of slotGroups) root.remove(group);
    }

    const api = {
        root,
        /** Posiciona/gira o grupo no tampo; `null`/inválido limpa o display. */
        setStation,
        /**
         * Sincroniza os nove quadrantes com a grade real `slots` (craftInv).
         * `{ animate: false }` desenha já em escala cheia, sem pop-in.
         */
        syncSlots,
        /**
         * Um quadro do display: sincroniza a grade (se veio), avança o pop-in
         * (~110 ms, escala 0.35→1.0 com ease-out cúbico) e reilumina o tampo.
         */
        update,
        /**
         * Centro do quadrante `slotIndex` no mundo (já com posição e giro do
         * tampo) — alvo do braço articulado da Parte 3. Reutiliza `out` quando
         * fornecido.
         */
        getSlotWorldPosition,
        /** Leve pop de assentamento no item de um quadrante (sem tocar em luz/grade). */
        pulseSlot,
        /** Esvazia os quadrantes e tira o grupo da cena (caches preservados). */
        clear: clearDisplay,
        /** Descarta tudo: geometrias cacheadas, materiais clonados e o grupo. */
        dispose,
    };

    return api;
}

