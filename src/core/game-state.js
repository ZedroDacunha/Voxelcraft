// ESTADO COMPARTILHADO DO NÚCLEO
// Extraído de src/core/game.js na modularização do núcleo (2026-12-11).
// É a raiz do grafo de módulos do jogo: guarda o estado mutável e as funções
// curtas que mais de um subsistema lê ou escreve (HUD, ações de bloco, render e
// sessão do mundo). Exporta bindings vivos (`let` no topo) — quem importa lê
// sempre o valor atual, sem cópia nem alocação por quadro — e os setters
// `setX` para os pontos que precisam escrever de fora.
import { createAppleModel, createProgressiveAppleModel, DROP_APPLE_SCALE, setAppleBiteStage } from '../../world-apple-model.js';
import { HELD_BED } from '../../world-bed-hand.js';
import { bedHoldsCell, isBedBlock } from '../../world-bed.js';
import { itemRenderMode } from '../../world-block-icons.js';
import { createBreakParticleSystem } from '../../world-break-particles.js';
import { createChatState } from '../../world-chat.js';
import { createWorldClock } from '../../world-clock.js';
import { applyFirstPersonToolPose, FIRST_TOOL_POSE } from '../../world-first-person-tool.js';
import { createWorldGraphicsQuality } from '../../world-graphics-quality.js';
import { floorDiv, idx } from '../../world-grid.js';
import { createHandAnimation } from '../../world-hand-animation.js';
import { vibrationEnabled } from '../../world-haptics.js';
import { createHeldTorch } from '../../world-held-torch.js';
import { markWorldSaved } from '../../world-list-store.js';
import { createMuttonModel, createProgressiveMuttonModel, DROP_MUTTON_SCALE, setMuttonBiteStage } from '../../world-mutton-model.js';
import { raycastVoxels } from '../../world-raycast.js';
import { automaticPixelRatio } from '../../world-render-resolution.js';
import { createWorldSaveCodec, WORLD_SAVE_VERSION } from '../../world-save-codec.js';
import { createWorldSaveManager } from '../../world-save-manager.js';
import { CHUNK_SIZE, DEATH_DROP_TTL, MAX_BREATH, MAX_HEALTH, MAX_HUNGER, PLAYER_INVENTORY_SIZE, START_TIME, WORLD_HEIGHT } from '../../world-save-settings.js';
import { bedRespawnPoint } from '../../world-sleep.js';
import { openDatabase as dbOpen, storeRequest as dbRun } from '../../world-storage.js';
import { createSwordModel } from '../../world-sword-model.js';
import { createTallGrassGeometry } from '../../world-tall-grass.js';
import { createDesertFeatureDisplayGeometry } from '../world/world-desert-render.js';
import { canHarvest } from '../../world-tool-rules.js';
import { findFreeTouchRect, overlappingTouchPieces } from '../../world-touch-collision.js';
import { isTouchDevice } from '../../world-touch-controls.js';
import { compactTouchHotbar } from '../../world-touch-hotbar.js';
import { createTouchImmersive, isPortraitViewport } from '../../world-touch-immersive.js';
import { clampOffsetPx, loadTouchPositions, offsetPixels, TOUCH_EDIT_MARGIN, TOUCH_PIECES } from '../../world-touch-positions.js';
import { createHaptics } from '../audio/haptics.js';
import { Inventory, snapshotInventoryWithTransientStacks } from '../inventory/inventory-model.js';
import { applyFirstPersonAppleGrip, applyFirstPersonMuttonGrip, applyThirdPersonAppleGrip, applyThirdPersonMuttonGrip } from '../player/player-eat-animation.js';
import { createHeldMushrooms, heldMushroomVariant } from '../player/player-held-mushroom.js';
import { playerIntersectsBlock } from '../player/player-physics.js';
import { createSwordSwing } from '../player/player-sword-animation.js';
import { cameraOffsetSign, THIRD_PERSON_DISTANCE, thirdPersonDistance } from '../player/player-third-person.js';
import { BLOCKS, ITEMS, SMELT } from '../world/world-catalog.js';
import { BIOME, DAY_LENGTH, EYE_STAND, H_STAND, PLAYER_RADIUS, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../world/world-constants.js';
import { ID } from '../world/world-catalog.js';
import { readRgbLightCell, sampleVoxelLight } from '../world/world-lighting.js';
import { waterImmersionAt } from '../world/world-water.js';
import { pauseMenuDisplay, shouldShowPauseMenu } from './game-pause-menu.js';
import { createPointerLockRequester, resetInputState } from './game-pointer-lock.js';
import { CREATIVE, SURVIVAL, parseGameMode } from '../../world-creative.js';
import { createTextureTools } from '../textures/texture-atlas.js';
import { createInventoryAssets } from '../inventory/inventory-assets.js';
import { loadGameSettings } from '../../world-game-settings.js';
import { getSharedAudio } from '../../world-audio.js';
import { damageTool as damageToolStack } from '../../world-tool-rules.js';
import { EAT_DURATION } from '../player/player-eat-animation.js';
import { SCREEN_FLASH_SCALE } from '../world/world-lightning-bolt.js';

// ---------------------------------------------------------------------------
// CONFIGURAÇÃO DE BOOT E SINGLETONS COMPARTILHADOS
//
// `game-state.js` é a raiz do grafo: nada importa dele sem que ele já tenha
// sido avaliado. Por isso a configuração lida uma vez (preferências, semente,
// online, pixel ratio) e os objetos que todos os subsistemas desenham/consultam
// (Three, cena, câmeras, renderer, World) vivem AQUI, e não no orquestrador.
// Quem precisa escrever nos singletons usa o `setX` correspondente.
// ---------------------------------------------------------------------------

async function loadThreeModules() {
    // A cópia em vendor/ evita depender de CDN (funciona offline e garante a
    // mesma versão para todos os módulos). Os CDNs continuam como reserva.
    const providers = [
        {
            name: 'cópia local',
            build: '../../vendor/three/three.module.js',
            controls: '../../vendor/three/addons/controls/PointerLockControls.js',
        },
        {
            name: 'unpkg',
            build: 'https://unpkg.com/three@0.160.0/build/three.module.js',
            controls: 'https://unpkg.com/three@0.160.0/examples/jsm/controls/PointerLockControls.js',
        },
        {
            name: 'jsDelivr',
            build: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
            controls: 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/PointerLockControls.js',
        },
    ];
    let lastError = null;
    for (const provider of providers) {
        // Fora do navegador (testes em Node) só a cópia local é tentada: CDN não
        // resolve em file:// e o addon do PointerLockControls importa `three`
        // por nome, que só o importmap da página resolve.
        if (typeof process !== 'undefined' && /^https?:/.test(provider.build)) continue;
        try {
            // Caminho relativo é resolvido a partir DESTE módulo (game-state.js
            // mora em src/core/), não da página — `new URL(..., import.meta.url)`.
            const here = spec => new URL(spec, import.meta.url).href;
            const THREE = await import(here(provider.build));
            // O addon depende do importmap da página; sem ele o jogo ainda roda
            // em modo teclado/toque, então a falha não é fatal.
            const controls = await import(here(provider.controls)).catch(() => ({ PointerLockControls: undefined }));
            return { THREE, PointerLockControls: controls.PointerLockControls };
        } catch (error) {
            lastError = error;
            console.warn(`Falha ao carregar Three.js por ${provider.name}; tentando a próxima opção.`, error);
        }
    }

    const loading = document.getElementById('world-loading');
    loading.hidden = false;
    document.getElementById('world-loading-title').textContent = 'Não foi possível carregar o jogo';
    document.getElementById('world-loading-fill').style.width = '0%';
    document.getElementById('world-loading-detail').textContent = 'As bibliotecas do jogo estão indisponíveis. Verifique sua conexão e recarregue a página.';
    throw lastError || new Error('Não foi possível carregar o Three.js por nenhum CDN.');
}

export const { THREE, PointerLockControls } = await loadThreeModules();
export const textureTools = createTextureTools(THREE);
export const { spritePixels, createAtlasTexture } = textureTools;
export const inventoryAssets = createInventoryAssets(THREE);

// Preferências da tela de opções (localStorage). O menu grava e este módulo
// lê ao ser importado — ou seja, ao entrar em um mundo.
export const GAME_SETTINGS = loadGameSettings();
export const audio = getSharedAudio();
export const RENDER_DISTANCE = GAME_SETTINGS.renderDistance;   // em chunks
export const START_LOAD_RADIUS = 2;   // chunks prontos antes de liberar o jogador
export const REACH = 5;               // alcance de interação (blocos)

// Configuração da geração de terreno: o MESMO objeto usado pelo World (que a
// repassa ao TerrainGenerator e ao worker) e pela semente de depuração.
export const TERRAIN_CONFIG = Object.freeze({
    CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
});

// Mão em primeira pessoa: pose base e as tabelas de item na mão.
export const HAND_BASE = { x: 0.42, y: -0.50, z: -0.25 };
export const EAT_TIME = EAT_DURATION;
export const ACTIVE_WORLD = window.ACTIVE_WORLD;
if (!ACTIVE_WORLD || !Number.isFinite(ACTIVE_WORLD.seed) || !ACTIVE_WORLD.saveKey) {
    throw new Error('Selecione um mundo antes de iniciar o jogo.');
}
export const SEED = ACTIVE_WORLD.seed;
export const online = ACTIVE_WORLD.online;
export const onlineGuest = online && !online.host;
// Nuvens e voo criativo nascem no game.js (dependem de THREE) e chegam aqui
// por setter, para os módulos que já importam o estado. O estado NÃO é dono:
// declarar um `let` aqui criava um segundo binding, e os outros módulos
// liam sempre o do estado — nulo — enquanto o game.js escrevia no seu.
export let contactShadows = null;
export let zombiePopulation = null;
export let leftHeld = false;
export let mouseLeftHeld = false;
export let worldClouds = null;
export let creativeFlight = null;
export function setWorldClouds(valor) { worldClouds = valor; }
export function setContactShadows(valor) { contactShadows = valor; }
export function setZombiePopulation(valor) { zombiePopulation = valor; }
export function setCreativeFlight(valor) { creativeFlight = valor; }
export function setStation(valor) { station = valor; }
export function setFurnaceDirty(valor) { furnaceDirty = valor; }
export function setLeftHeld(valor) { leftHeld = valor; }
export function setMouseLeftHeld(valor) { mouseLeftHeld = valor; }
// Dano na ferramenta em uso. Mora aqui porque a sessão de ações (quebrar bloco,
// bater em criatura) e a UI do inventário precisam da mesma regra, e as duas já
// importam o estado. `updateHotbarUI` chega pelo callbacks do HUD para não criar
// dependência do estado para o HUD.
export let refreshHotbarAfterDamage = () => {};
export function setRefreshHotbarAfterDamage(fn) { refreshHotbarAfterDamage = fn; }
export function damageTool(slotIndex, amount = 1) {
    if (isCreative()) return;
    const result = damageToolStack(inventory.slots[slotIndex], amount);
    if (!result) return;
    if (result.broken) {
        inventory.slots[slotIndex] = null;
        showToast(`${result.name} quebrou!`);
    }
    refreshHotbarAfterDamage();
}

export const FORCED_PIXEL_RATIO = Number(new URLSearchParams(location.search).get('pr')) || null;

// Singletons que o jogo inteiro desenha ou consulta. Nascem nulos e o
// orquestrador os preenche na criação do mundo (via `setX`).
export let camera = null;
export let swimCamera = null;
export let thirdCamera = null;
export let playerModel = null;
export let playerSkeleton = null;
export let firstPersonBody = null;
export let playerArmor = null;
export let playerHeldItem = null;
export let scene = null;
export let renderer = null;
export let controls = null;
export let world = null;
export let creatureSystem = null;
export let sheepSystem = null;
export let fallingLeaves = null;
export let tallGrassMaterial = null;
export let tallGrassMaterials = [];
export let openChests = new Set();
export let look = { yaw: 0, pitch: 0, spikes: 0, maxDelta: 0 };
export const HELD_TOOL_KINDS = new Set(['pickaxe', 'axe', 'shovel', 'shears', 'sword']);
export const HELD_TOOL_ROT = [0.3, -0.55, 0.0];
export const HELD_BLOCK_POS = [0.03, 0.07, -0.04];
export const HELD_BLOCK_ROT = [0.25, 0.7, 0.0];
export let buildSpriteGeo = null;
export let buildCubeGeo = null;
export let buildHeldBedGeo = null;
export let worldSky = null;
export let WaterSystem = null;
export let setSaveIndicator = () => {};

export function setCamera(valor) { camera = valor; }
export function setSwimCamera(valor) { swimCamera = valor; }
export function setThirdCamera(valor) { thirdCamera = valor; }
export function setPlayerModel(valor) { playerModel = valor; }
export function setPlayerSkeleton(valor) { playerSkeleton = valor; }
export function setFirstPersonBody(valor) { firstPersonBody = valor; }
export function setPlayerArmor(valor) { playerArmor = valor; }
export function setPlayerHeldItem(valor) { playerHeldItem = valor; }
export function setScene(valor) { scene = valor; }
export function setRenderer(valor) { renderer = valor; }
export function setControls(valor) { controls = valor; }
export function setWorld(valor) { world = valor; }
export function setCreatureSystem(valor) { creatureSystem = valor; }
export function setSheepSystem(valor) { sheepSystem = valor; }
export function setFallingLeaves(valor) { fallingLeaves = valor; }
export function setTallGrassMaterial(valor) { tallGrassMaterial = valor; }
export function setTallGrassMaterials(valor) { tallGrassMaterials = valor; }
export function setOpenChests(valor) { openChests = valor; }
export function setLook(valor) { look = valor; }
export function setBuildSpriteGeo(valor) { buildSpriteGeo = valor; }
export function setBuildCubeGeo(valor) { buildCubeGeo = valor; }
export function setBuildHeldBedGeo(valor) { buildHeldBedGeo = valor; }
export function setWorldSky(valor) { worldSky = valor; }
export function setWaterSystem(valor) { WaterSystem = valor; }
export function setSetSaveIndicator(valor) { setSaveIndicator = valor; }


let toastTimer = 0;

let optionsStatusTimer = 0;

function showToast(text, ms = 2000) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.display = 'none'; }, ms);
    // A janela de Opções é um <dialog> modal: fica na *top layer* e o #toast
    // apareceria atrás dela — justamente quando o jogador muda uma opção. Com
    // ela aberta, o mesmo aviso vai para a linha de status do diálogo.
    const status = document.getElementById('options-status');
    if (!status) return;
    if (!document.getElementById('options-dialog')?.open) {
        status.textContent = '';
        return;
    }
    status.textContent = text;
    clearTimeout(optionsStatusTimer);
    optionsStatusTimer = setTimeout(() => { status.textContent = ''; }, Math.max(ms, 2600));
}

const furnaces = new Map();

function updateFurnaceBars() {
    const f = station && station.furnace;
    if (!f) return;
    document.getElementById('fur-flame').style.width = (f.burnMax ? f.burn / f.burnMax * 100 : 0) + '%';
    const rec = f.inv.slots[0] && SMELT[f.inv.slots[0].id];
    document.getElementById('fur-prog').style.width = (rec ? Math.min(1, f.cook / rec.time) * 100 : 0) + '%';
}

const chests = new Map();

let applyingOnlineContainer = false;

function onlineContainerPacket(type, key, kind, rev = 0) {
    const [x, y, z] = key.split(',').map(Number);
    const container = type === 'chest' ? chests.get(key) : furnaces.get(key);
    if (!container) return null;
    const packet = {
        kind, type, x, y, z, rev,
        slots: container.inv.slots.map(stack => stack ? { id: stack.id, count: stack.count, damage: stack.damage || 0 } : null),
    };
    if (type === 'furnace') Object.assign(packet, {
        burn: container.burn, burnMax: container.burnMax, cook: container.cook,
    });
    return packet;
}

function publishLocalContainer(type, key) {
    if (!online || applyingOnlineContainer) return;
    const stateKey = { type, ...Object.fromEntries(key.split(',').map((v, i) => [['x', 'y', 'z'][i], Number(v)])) };
    const current = online.state.readContainer(stateKey);
    const packet = onlineContainerPacket(type, key, onlineGuest ? 'container:update' : 'container:update', current?.rev ?? 0);
    if (!packet) return;
    if (onlineGuest && !current) {
        online.send({ ...packet, kind: 'container:request' });
        return;
    }
    if (onlineGuest) { online.send(packet); return; }
    const accepted = online.state.acceptContainer(packet);
    if (accepted) online.send(accepted);
}

function setChestOpen(key, isOpen) {
    const changed = isOpen ? !openChests.has(key) : openChests.has(key);
    if (!changed) return;
    if (isOpen) openChests.add(key); else openChests.delete(key);
    const [x, , z] = key.split(',').map(Number);
    const chunk = world?.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
    if (chunk) world.markChunkDirty(chunk);
}

const spriteMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

const ITEM_SIZE = 0.28;

const itemEntities = [];

const itemGeometryCache = {};

let onlineDropSequence = 0;

function getItemGeometry(itemId) {
    if (itemGeometryCache[itemId]) return itemGeometryCache[itemId];
    const item = ITEMS[itemId];
    const block = item.block != null ? BLOCKS[item.block] : null;
    const geo = itemRenderMode(item) === 'sprite'
        ? buildSpriteGeo(spritePixels(item.sprite.kind, item.sprite.mat), ITEM_SIZE * 1.6 / 16, ITEM_SIZE * 0.25)
        : block?.desertFeature
            ? createDesertFeatureDisplayGeometry({ THREE, feature: block.desertFeature, height: 1, scale: 0.42 })
            : block?.render === 'instanced'
                ? createTallGrassGeometry({ THREE }).scale(0.4, 0.4, 0.4)
                : buildCubeGeo(block.tiles, ITEM_SIZE);
    itemGeometryCache[itemId] = geo;
    return geo;
}

function spawnItemEntity(id, count, pos, vel, delay = 0.5, damage = 0, opts = {}) {
    if (onlineGuest && !opts.remote) {
        online.send({ kind: 'drop:spawn', dropId: `request:${SEED}:${++onlineDropSequence}`,
            itemId: id, count, damage, x: pos.x, y: pos.y, z: pos.z, vx: vel.x, vy: vel.y, vz: vel.z });
        return;
    }
    if (!online && ITEMS[id].maxStack > 1 && !opts.noMerge) {
        for (const e of itemEntities) {
            if (e.id === id && e.pos.distanceToSquared(pos) < 1.0 && e.count + count <= ITEMS[id].maxStack) {
                e.count += count;
                return;
            }
        }
    }
    let mesh;
    if (ITEMS[id].sprite?.kind === 'apple') {
        mesh = createAppleModel(THREE);
        mesh.scale.setScalar(DROP_APPLE_SCALE);
    } else if (ITEMS[id].sprite?.kind === 'mutton') {
        mesh = createMuttonModel(THREE, ITEMS[id].sprite.mat === 'cooked');
        mesh.scale.setScalar(DROP_MUTTON_SCALE);
    } else {
        const block = ITEMS[id].block != null ? BLOCKS[ITEMS[id].block] : null;
        const mat = itemRenderMode(ITEMS[id]) === 'sprite' ? spriteMaterial :
            (block?.desertFeature ? (world.desertFeatureAssets?.materials?.vegetation ?? world.material) :
                (block?.render === 'instanced' ? tallGrassMaterial :
                    (block?.render === 'cutout' ? world.itemCutoutMaterial :
                        (block?.render === 'liquid' ? world.water.material : world.material))));
        mesh = new THREE.Mesh(getItemGeometry(id), mat);
    }
    mesh.position.copy(pos);
    scene.add(mesh);
    const dropId = opts.dropId ?? (online?.host && !opts.remote ? `${SEED}:${++onlineDropSequence}` : null);
    itemEntities.push({ id, count, damage, dropId, pos: pos.clone(), vel: vel.clone(), mesh, age: opts.age || 0, ttl: opts.ttl || 300, delay, onGround: false, phase: Math.random() * 6.28 });
    if (dropId && online?.host && !opts.remote) {
        const packet = { kind: 'drop:spawn', dropId, itemId: id, count, damage, x: pos.x, y: pos.y, z: pos.z,
            vx: vel.x, vy: vel.y, vz: vel.z };
        online.state.registerDrop(packet);
        online.send(packet);
    }
}

const CONTACT_SHADOW_MAX=16;

const voxelLightCell={sky:0,block:0,hue:null,hueStrength:0};

function readObjectLight(x,y,z) {
    if(y<0)return null;
    if(y>=WORLD_HEIGHT){
        voxelLightCell.sky=15; voxelLightCell.block=0; voxelLightCell.packed=0;
        voxelLightCell.hue=null; voxelLightCell.hueStrength=0;
        return voxelLightCell;
    }
    const chunk=world.getChunk(floorDiv(x,CHUNK_SIZE),floorDiv(z,CHUNK_SIZE));
    if(!chunk)return null;
    const i=idx(x-chunk.cx*CHUNK_SIZE,y,z-chunk.cz*CHUNK_SIZE);
    // Uma única leitura alimenta entidades, partículas, jogador e a API RGB:
    // o objeto é reutilizado e o pacote Uint16 viaja junto da matiz legada.
    return readRgbLightCell(chunk,i,voxelLightCell);
}

let blockCrack = null;

const mining = { active: false, x: 0, y: 0, z: 0, progress: 0, cooldown: 0 };

function resetMining() {
    mining.active = false;
    mining.progress = 0;
    blockCrack?.clear();
}

function emitMiningChips(strikes) {
    if (strikes <= 0) return;
    if (!mining.active || mining.progress <= 0 || !currentHit) return;
    const hit = currentHit;
    chipPoint.copy(camera.position).addScaledVector(miningAimDir, hit.dist);
    const held = inventory.slots[selectedSlot];
    const tool = held ? ITEMS[held.id]?.tool : null;
    const block = BLOCKS[hit.type];
    breakParticles.spawnHitChips({
        point: chipPoint,
        nx: hit.nx, ny: hit.ny, nz: hit.nz,
        type: hit.type,
        strikes,
        toolMatch: Boolean(tool && tool.type === block?.tool && canHarvest(hit.type, held)),
    });
}

const chipPoint = new THREE.Vector3();

let handScene, handCamera, handPivot, heldAnchor, handAmbient;

let playerLighting;

let heldMesh = null, heldFlameMesh = null, heldTorchLight = null, heldTorch = null, heldTorchTP = null, heldId = -1;

let heldMushrooms = null;

function heldMushroomModels() {
    return heldMushrooms ??= createHeldMushrooms(THREE, world.caveFeatureAssets, world.material.map);
}

const handAnim = createHandAnimation();

const swordSwing = createSwordSwing();

const heldGeoCache = {};

function refreshHeldItem() {
    const s = inventory.slots[selectedSlot];
    const id = s ? s.id : 0;
    if (id === heldId) return;
    heldId = id;
    if (swordSwing.itemId !== id) swordSwing.itemId = null;
    handAnim.sw = 0;
    if (heldMesh) {
        // O cogumelo é um Group 3D: esconda-o explicitamente ao trocar de slot.
        // A remoção da âncora já o tirava do render, mas deixar `visible = false`
        // evita que uma referência retida (prévia/3ª pessoa) continue exibindo o
        // cogumelo do slot anterior.
        if (heldMesh.userData?.isMushroomModel) heldMesh.visible = false;
        heldAnchor.remove(heldMesh); heldMesh = null;
    }
    if (heldFlameMesh) { heldAnchor.remove(heldFlameMesh); heldFlameMesh = null; }
    if (heldTorch) { heldAnchor.remove(heldTorch.group); heldTorch = null; }
    if (heldTorchTP) { playerHeldItem.anchor.remove(heldTorchTP.group); heldTorchTP = null; }
    heldAnchor.rotation.set(0, 0, 0);
    heldAnchor.position.set(0, 0.03, -0.62);
    heldAnchor.scale.setScalar(1);
    if (!id) return;
    const item = ITEMS[id];
    // A cama vem antes do teste de sprite: o ícone dela é 3D, e na mão ela
    // precisa ser a **peça**, não a figura chata que as ferramentas usam.
    if (item.sprite?.kind === 'bed') {
        const key = 'bed:' + item.sprite.mat;
        if (!heldGeoCache[key]) heldGeoCache[key] = buildHeldBedGeo(item.sprite.mat);
        heldMesh = new THREE.Mesh(heldGeoCache[key], world.material);
        heldMesh.position.set(...HELD_BED.position);
        heldAnchor.rotation.set(...HELD_BED.rotation);
        heldAnchor.add(heldMesh);
        return;
    }
    // Tocha realista 3D: o grupo (graveto + faixas + carvão + chama + fumaça +
    // brasas + halo) é anexado ao anchor da mão e animado pelo updateHeldTorch.
    // Substitui o sprite plano + flame geométrica simples anterior.
    if (item.sprite?.kind === 'torch') {
        if (!heldTorch) heldTorch = createHeldTorch(THREE);
        // O grupo já carrega a pose (posição/rotação/escalar) definida em
        // HELD_TORCH_POSE — o anchor da mão permanece na identidade para não
        // acumular rotação e deitar a tocha.
        heldAnchor.add(heldTorch.group);
        // Instância dedicada para a terceira pessoa (grupo separado, animado
        // pelo mesmo updateHeldTorch). playerHeldItem.update o anexa ao pivô.
        if (!heldTorchTP) heldTorchTP = createHeldTorch(THREE);
        return;
    }
    // Cogumelo luminoso: o MODELO 3D do mundo (raiz, haste, lamelas e chapéu em
    // níveis), não o ícone extrudado. O `Group` fica na identidade e a pose mora
    // na malha filha: a terceira pessoa e a prévia do inventário o clonam e
    // zeram posição/rotação/escala do item, e o clone sai igual nas três vistas.
    // A luz suave da cor dele é a PointLight única de `world-point-lights.js`.
    const mushroom = heldMushroomVariant(item);
    if (mushroom >= 0) {
        // A fábrica monta o nó dinâmico no mesmo `heldAnchor` dos demais itens;
        // updateHand continua sendo o único pipeline de animação da mão.
        heldMesh = heldMushroomModels().mount(heldAnchor, mushroom);
        return;
    }
    if (itemRenderMode(item) === 'sprite') {
        if (HELD_TOOL_KINDS.has(item.sprite.kind)) {
            applyFirstPersonToolPose(heldAnchor);
        }
        if (item.sprite.kind === 'sword') {
            const key = 'sword3d:' + item.sprite.mat;
            if (!heldGeoCache[key]) heldGeoCache[key] = createSwordModel(THREE, item.sprite.mat);
            // O modelo 3D já tem a origem no meio do cabo.
            heldMesh = heldGeoCache[key].clone();
            heldAnchor.add(heldMesh);
            return;
        }
        if (item.sprite.kind === 'apple') {
            heldMesh = createProgressiveAppleModel(THREE);
            applyFirstPersonAppleGrip(heldMesh);
            heldAnchor.add(heldMesh);
            return;
        }
        if (item.sprite.kind === 'mutton') {
            heldMesh = createProgressiveMuttonModel(THREE, item.sprite.mat === 'cooked');
            applyFirstPersonMuttonGrip(heldMesh);
            heldAnchor.add(heldMesh);
            return;
        }
        const px = 0.034;
        const key = 'spr' + id;
        if (!heldGeoCache[key]) {
            // A tocha 3D retorna antes deste caminho de sprites.
            const pixels = spritePixels(item.sprite.kind, item.sprite.mat);
            heldGeoCache[key] = buildSpriteGeo(pixels, px, px);
        }
        heldMesh = new THREE.Mesh(heldGeoCache[key], spriteMaterial);
        const hasHandle = !!item.tool || item.sprite.kind === 'stick';
        if (HELD_TOOL_KINDS.has(item.sprite.kind)) heldMesh.position.set(...FIRST_TOOL_POSE.grip);
        else {
            heldMesh.position.set(hasHandle ? 3.5 * px : 0, hasHandle ? 4.5 * px : 0, 0);
            heldAnchor.rotation.set(...HELD_TOOL_ROT);
        }
    } else {
        const key = 'blk' + id;
        const block = BLOCKS[item.block];
        if (!heldGeoCache[key]) {
            heldGeoCache[key] = block?.desertFeature
                ? createDesertFeatureDisplayGeometry({ THREE, feature: block.desertFeature, height: 1, scale: 0.54 })
                : block?.render === 'instanced'
                    ? createTallGrassGeometry({ THREE }).scale(0.4, 0.4, 0.4)
                    : buildCubeGeo(block.tiles, 0.3);
        }
        const mat = block?.desertFeature ? (world.desertFeatureAssets?.materials?.vegetation ?? world.material) :
            (block?.render === 'instanced' ? tallGrassMaterial :
                (block?.render === 'cutout' ? world.itemCutoutMaterial :
                    (block?.render === 'liquid' ? world.water.material : world.material)));
        heldMesh = new THREE.Mesh(heldGeoCache[key], mat);
        heldMesh.position.set(...HELD_BLOCK_POS);
        heldAnchor.rotation.set(...HELD_BLOCK_ROT);
    }
    heldAnchor.add(heldMesh);
}

const particleHeldLight = { active: false, x: 0, y: 0, z: 0, intensity: 0, distance: 0, decay: 2 };

const particleSceneLights = { hemi: null, sun: null };

function readParticleHeldLight() {
    const light = heldTorchLight;
    if (!light || !(light.intensity > 0)) {
        particleHeldLight.active = false;
        return particleHeldLight;
    }
    particleHeldLight.active = true;
    particleHeldLight.x = light.position.x;
    particleHeldLight.y = light.position.y;
    particleHeldLight.z = light.position.z;
    particleHeldLight.intensity = light.intensity;
    particleHeldLight.distance = light.distance;
    particleHeldLight.decay = light.decay;
    return particleHeldLight;
}

const cursorHeld = { stack: null };

const armorSlots = [null, null, null, null];

const craftInv = new Inventory(9);

let inventoryOpen = false;

let pauseMenuShown = false;

const chat = createChatState();

function syncPauseMenu(overrides = {}) {
    syncTouchUi();
    const state = { locked: playing(), inventoryOpen, dead, chatOpen: chat.open, ...overrides };
    pauseMenuShown = shouldShowPauseMenu(state);
    if (pauseMenuShown) resetInputFlags();
    document.getElementById('menu').style.display = pauseMenuDisplay(state);
    // Pausa de verdade (nem inventário, nem tela de morte): o mundo continua
    // atrás, borrado pelo CSS, e o HUD sai da frente como no Minecraft.
    document.body.classList.toggle('is-paused', pauseMenuShown);
}

const worldClock = createWorldClock({ dayLength: DAY_LENGTH, initialTime: START_TIME });

let hemiLight, sunLight;

const skyFrame={scene:null,camera:null,hemiLight:null,sunLight:null,handAmbient:null,worldTime:0,underwater:false,rainIntensity:0,stormIntensity:0,flash:0,lightning:null};

// O relâmpago da tempestade ([[world-storm.js]]). Fica aqui, e não no game.js,
// porque `updateSky` precisa do clarão **e** do raio no mesmo quadro em que a
// luz é escrita — e o game.js é quem bombeia o tempo para ele.
let stormLightning = null;
// Exportado pelo bloco do fim do arquivo (como os outros setters do estado).
function setStormLightning(system) { stormLightning = system; }

function updateSky() {
    skyFrame.scene=scene;skyFrame.camera=camera;skyFrame.hemiLight=hemiLight;
    skyFrame.sunLight=sunLight;skyFrame.handAmbient=handAmbient;skyFrame.worldTime=worldClock.time;
    skyFrame.underwater=world?.water.headInWater;skyFrame.rainIntensity=world?.rain?.weather.intensity??0;
    skyFrame.stormIntensity=world?.rain?.weather.stormIntensity??0;
    // O clarão já sai do sistema com o conforto aplicado; o raio vai junto para
    // o céu poder trocar o buffer quando um relâmpago novo começa.
    //
    // **Parte 1.3:** o clarão de tela cheia é reduzido por `SCREEN_FLASH_SCALE`.
    // O protagonismo visual agora é o feixe 3D no mundo e a luz pontual no ponto
    // do impacto; um clarão forte por cima disso vira um filtro branco que apaga
    // justamente o raio que deveria ser o herói. O que sobe no céu é o
    // **resíduo** atmosférico — o suficiente para ler "tempestade", não o
    // suficiente para ofuscar. O relógio do relâmpago não muda: o trovão
    // continua chegando no mesmo instante.
    skyFrame.flash=(stormLightning?.flash??0)*SCREEN_FLASH_SCALE;
    skyFrame.lightning=stormLightning?.current??null;
    worldSky.update(skyFrame);
    // Pulso de luz do impacto do raio (Parte 1.3). Soma na luz difusa que o
    // `worldSky.update` acabou de escrever: é **curto** (0,22 s) e **local** por
    // intenção, mas a luz difusa é global — o recorte espacial vem do feixe
    // estar ali e das partículas no ponto, que é o que o jogador lê como "aqui".
    // Não existe PointLight nova: o Three recompilaria todos os materiais.
    if (world?.impactLight?.active) hemiLight.intensity += world.impactLight.level;
    if (world) {
        const water = world.water.surfaceMaterial.uniforms;
        water.horizonColor.value.copy(scene.fog.color);
        water.lightDirection.value.copy(sunLight.position).normalize();
        water.lightColor.value.copy(sunLight.color).multiplyScalar(sunLight.intensity);
        water.daylight.value = worldSky.day;
    }
}

let cameraView = 'first';

const thirdDirection = new THREE.Vector3();

const frontCameraTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

const breakParticles = createBreakParticleSystem({
    THREE,
    getScene: () => scene,
    getBlockColor: type => inventoryAssets.blockColors[type],
    getTerrainMaterial: () => world.material,
    isSolidAt: (x, y, z) => world.isSolidForPhysics(x, y, z),
    getImmersionAt: (x, y, z, halfHeight) => waterImmersionAt(world, x, y, z, halfHeight, WaterSystem),
    // Opção Partículas: desligada, a quebra e o golpe não lançam nada novo.
    enabled: () => GAME_SETTINGS.particles !== 'off',
    // Luz dinâmica dos fragmentos ([[world-particle-lighting.js]]): o voxel em
    // que cada estilhaço/lasca está, a irradiância das luzes da cena e a tocha da
    // mão. O Brilho de Gráficos continua entrando pela gama do renderer, como no
    // resto do mundo.
    readLight: (x, y, z, out) => sampleVoxelLight(x, y, z, readObjectLight, out),
    getSceneLights: () => particleSceneLights,
    getHeldLight: readParticleHeldLight,
    getTime: () => performance.now() * 0.001,
});

const miningAimDir = new THREE.Vector3(0, 0, -1);

let currentHit = null;

const tmpDir = new THREE.Vector3();

const urlParams = new URLSearchParams(location.search);

const touchMode = urlParams.has('touch')
    ? urlParams.get('touch') !== '0'
    : isTouchDevice({
        maxTouchPoints: navigator.maxTouchPoints ?? 0,
        coarsePointer: matchMedia('(pointer: coarse)').matches,
        touchEvent: 'ontouchstart' in window,
    });

let touchActive = false;

// Ponteiro do dedo que está quebrando/atacando. Mora no estado porque o
// `resetInputFlags` daqui o limpa e a entrada (game.js) o escreve.
let touchBreakPointerId = null;

// Inventário aberto: a estação (baú/forno/bancada) que o ocupa, e se o forno
// aberto tem algo a regravar. A UI e a sessão do mundo leem os dois.
export let station = null;
export let furnaceDirty = false;


export function setTouchBreakPointerId(valor) { touchBreakPointerId = valor; }


const touchStandalone = () => Boolean(navigator.standalone) || Boolean(window.matchMedia?.('(display-mode: standalone)').matches);

const touchImmersive = createTouchImmersive({
    doc: document, screen: window.screen, isStandalone: touchStandalone,
});

let touchPortraitHinted = false;

let touchFullscreenHinted = false;

function hintTouchPortrait() {
    const portrait = isPortraitViewport(window.innerWidth, window.innerHeight);
    if (!portrait) { touchPortraitHinted = false; return; }
    if (touchActive && !touchPortraitHinted) {
        touchPortraitHinted = true;
        showToast('Gire o celular para jogar na horizontal', 4000);
    }
}

const touchStick = { pointerId: null, centerX: 0, centerY: 0, x: 0, y: 0 };

const touchLook = {
    pointerId: null,
    lastX: 0,
    lastY: 0,
    startX: 0,
    startY: 0,
    startedAt: 0,
    mode: 'wait',
    holdTimer: 0,
};

let touchAimMode = 'center';

const touchAim = { on: false, x: 0, y: 0, dir: new THREE.Vector3() };

function clearTouchAim() { touchAim.on = false; }

function fingerAimEnabled() { return touchActive && touchAimMode === 'finger'; }

let touchPositions = loadTouchPositions();

let touchEditing = false;

function touchPieceElement(piece) {
    return piece === 'stick'
        ? document.getElementById('touch-stick')
        : document.querySelector(`#touch-ui [data-touch="${piece}"]`);
}

function viewportSize() {
    return { width: window.innerWidth, height: window.innerHeight };
}

function updateTouchHotbar() {
    const ui = document.getElementById('touch-ui');
    if (!ui || ui.hidden || !document.body.classList.contains('touch-mode')) return;
    const pieces = ['stick', 'crouch', 'use', 'break', 'jump'];
    const controls = pieces.map(piece => touchPieceElement(piece)?.getBoundingClientRect());
    const layout = compactTouchHotbar({ width: window.innerWidth, height: window.innerHeight, controls });
    document.body.classList.toggle('touch-hud-compact', Boolean(layout));
    if (layout) document.body.style.setProperty('--touch-hud-slot', `${layout.slot}px`);
    else document.body.style.removeProperty('--touch-hud-slot');
}

function visibleTouchPieces() {
    return TOUCH_PIECES.map(piece => {
        const el = touchPieceElement(piece);
        return { piece, el, rect: el?.getBoundingClientRect() };
    }).filter(entry => entry.rect && entry.rect.width > 0 && entry.rect.height > 0);
}

function touchSafeBounds() {
    const rect = document.getElementById('touch-safe-zone')?.getBoundingClientRect();
    if (!rect?.width || !rect?.height) return { left: TOUCH_EDIT_MARGIN, top: TOUCH_EDIT_MARGIN, right: window.innerWidth - TOUCH_EDIT_MARGIN, bottom: window.innerHeight - TOUCH_EDIT_MARGIN };
    return { left: rect.left + TOUCH_EDIT_MARGIN, top: rect.top + TOUCH_EDIT_MARGIN, right: rect.right - TOUCH_EDIT_MARGIN, bottom: rect.bottom - TOUCH_EDIT_MARGIN };
}

let touchNoRoom = false;

function showTouchCollisionStatus(blocked = false) {
    const entries = visibleTouchPieces();
    const overlapping = overlappingTouchPieces(entries);
    if (touchNoRoom && entries.length && !overlapping.size) {
        const bounds = touchSafeBounds();
        if (entries.every(({ rect }) => rect.left >= bounds.left && rect.top >= bounds.top
            && rect.right <= bounds.right && rect.bottom <= bounds.bottom)) touchNoRoom = false;
    }
    for (const { piece, el } of entries) el.classList.toggle('touch-overlap', touchEditing && overlapping.has(piece));
    const notice = document.getElementById('touch-edit-notice');
    if (notice) {
        notice.hidden = !touchEditing || (!blocked && !touchNoRoom && overlapping.size === 0);
        notice.textContent = blocked ? 'Não sobreponha os controles' : touchNoRoom ? 'Sem espaço: reduza ou mova os controles' : overlapping.size ? 'Controles sobrepostos: mova para separar' : '';
    }
    return overlapping.size > 0;
}

let touchCollisionNotice = '';

function resolveTouchPositions() {
    const ui = document.getElementById('touch-ui');
    if (!ui || ui.hidden) return;
    const placed = [], bounds = touchSafeBounds();
    let moved = false, noRoom = false;
    for (const { el, rect } of visibleTouchPieces()) {
        const free = findFreeTouchRect(rect, bounds, placed);
        if (!free) { noRoom = true; placed.push(rect); continue; }
        const dx = free.left - rect.left, dy = free.top - rect.top;
        if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
            const x = (parseFloat(el.style.getPropertyValue('--touch-dx')) || 0) + dx;
            const y = (parseFloat(el.style.getPropertyValue('--touch-dy')) || 0) + dy;
            el.style.setProperty('--touch-dx', `${x.toFixed(1)}px`);
            el.style.setProperty('--touch-dy', `${y.toFixed(1)}px`);
            moved = true;
        }
        placed.push(el.getBoundingClientRect());
    }
    touchNoRoom = noRoom;
    const overlap = showTouchCollisionStatus();
    const state = overlap ? 'overlap' : touchNoRoom ? 'no-room' : moved ? 'moved' : '';
    if (touchActive && state && state !== touchCollisionNotice) {
        const message = state === 'overlap' ? 'Controles sobrepostos: ajuste as posições'
            : state === 'no-room' ? 'Sem espaço: reduza ou mova os controles'
            : 'Controles ajustados para não se sobrepor';
        showToast(message, 3500);
    }
    touchCollisionNotice = touchActive ? state : '';
}

function applyTouchPositions() {
    const viewport = viewportSize();
    for (const piece of TOUCH_PIECES) {
        const el = touchPieceElement(piece);
        if (!el) continue;
        let offset = offsetPixels(touchPositions[piece], viewport);
        const rect = el.getBoundingClientRect();
        // Posições personalizadas podem sair da tela após a rotação. Limita a
        // posição exibida sem sobrescrever o que o jogador salvou.
        if (rect.width && rect.height) {
            const previousX = parseFloat(el.style.getPropertyValue('--touch-dx')) || 0;
            const previousY = parseFloat(el.style.getPropertyValue('--touch-dy')) || 0;
            offset = clampOffsetPx({ naturalLeft: rect.left - previousX, naturalTop: rect.top - previousY,
                width: rect.width, height: rect.height, offsetX: offset.x, offsetY: offset.y,
                viewportWidth: viewport.width, viewportHeight: viewport.height });
        }
        el.style.setProperty('--touch-dx', `${offset.x.toFixed(1)}px`);
        el.style.setProperty('--touch-dy', `${offset.y.toFixed(1)}px`);
    }
    resolveTouchPositions();
    updateTouchHotbar();
}

function playing() {
    return Boolean(controls?.isLocked) || touchActive;
}

function resetInputFlags() {
    ({ moveForward, moveBackward, moveLeft, moveRight, jumpHeld, swimStrokeLocked,
        isSprinting, wantToCrouch, leftHeld, mouseLeftHeld } =
        resetInputState({ pressedKeys, mining, eat }));
    swordSwing.itemId = null;
    setTouchBreakPointerId(null);
    touchStick.pointerId = null;
    touchStick.x = touchStick.y = 0;
    stopTouchGesture();
    stopHaptics();
    resetMining();
    cancelEating();
    resetTouchStickVisual();
    // Nenhum botão de toque pode ficar desenhado como apertado depois que o
    // dedo saiu, mesmo que a saída tenha vindo de pausa, morte ou inventário.
    for (const button of document.querySelectorAll('.touch-btn.pressed')) {
        button.classList.remove('pressed');
        button.setAttribute('aria-pressed', 'false');
    }
}

function stopTouchGesture() {
    if (touchLook.holdTimer) { clearTimeout(touchLook.holdTimer); touchLook.holdTimer = 0; }
    touchLook.pointerId = null;
    touchLook.mode = 'wait';
    clearTouchAim();
}

function resetTouchStickVisual() {
    const knob = document.getElementById('touch-stick-knob');
    if (knob) knob.style.transform = '';
}

function syncTouchUi() {
    document.body.classList.toggle('touch-aim-finger', fingerAimEnabled());
    const ui = document.getElementById('touch-ui');
    if (!ui) return;
    const visible = touchMode && (touchActive || touchEditing) && !inventoryOpen && !dead;
    if (ui.hidden !== !visible) {
        ui.hidden = !visible;
        if (visible) applyTouchPositions();
    }
    const editBar = document.getElementById('touch-edit-bar');
    if (editBar) editBar.hidden = !touchEditing;
    if (!visible) return;
    // editando, a dica de jogar sai da frente: ali o dedo arrasta peças
    if (touchEditing) return;
    if (ui.dataset.hintShown) return;
    ui.dataset.hintShown = '1';
    setTimeout(() => ui.classList.add('hint-hidden'), 7000);
}

const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');

const MAX_PITCH = Math.PI / 2 - 0.02;

let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false;

let jumpHeld = false, swimStrokeLocked = false, isSprinting = false, wantToCrouch = false, isCrouching = false;

const pressedKeys = new Set();

const player = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    onGround: false,
    height: H_STAND,
    eye: EYE_STAND,
    fallDistance: 0,
};

const spawnPoint = new THREE.Vector3();

let cameraGaitRoll = 0;

let selectedSlot = 0;

const inventory = new Inventory(PLAYER_INVENTORY_SIZE);

let health = MAX_HEALTH, hunger = MAX_HUNGER, saturation = 5, exhaustion = 0;

let breath = MAX_BREATH, breathTimer = 0;

let dead = false;

const haptics = createHaptics({
    touchMode,
    navigator,
    initialOn: vibrationEnabled(GAME_SETTINGS),
});

const { haptic, stopHaptics } = haptics;

const eat = { active: false, progress: 0, slot: -1, id: 0, lastStage: 0 };

const pendingAppleCrumbBites = [];

const perf = { t: 0, frames: 0, sum: 0, worst: 0, avg: 0, worstShown: 0, buildMs: 0, fps: 0, long: 0, lastLong: '—', ctxLost: 0 };

let deviceDpr = window.devicePixelRatio || 1;

let deviceScreenWidth = window.screen?.width || 0;

const gfx = createWorldGraphicsQuality({
    max: automaticPixelRatio({ devicePixelRatio: deviceDpr, screenWidth: deviceScreenWidth,
        fxaa: GAME_SETTINGS.fxaa !== 'off', mode: GAME_SETTINGS.graphics, override: FORCED_PIXEL_RATIO }),
    min: FORCED_PIXEL_RATIO === 1 ? 1 : 0.5,
    notify: showToast,
});

let resolutionMode = GAME_SETTINGS.resolution;

let resolutionFullscreen = false;

function cancelEating() {
    eat.active = false;
    eat.progress = 0;
    eat.lastStage = 0;
    pendingAppleCrumbBites.length = 0;
    if (heldMesh?.userData?.isAppleModel) {
        setAppleBiteStage(heldMesh, 0);
        applyFirstPersonAppleGrip(heldMesh);
    } else if (heldMesh?.userData?.isMuttonModel) {
        setMuttonBiteStage(heldMesh, 0);
        applyFirstPersonMuttonGrip(heldMesh);
    }
    const tpHeld = playerHeldItem?.anchor?.children?.[0];
    if (tpHeld?.userData?.isAppleModel) {
        setAppleBiteStage(tpHeld, 0);
        applyThirdPersonAppleGrip(tpHeld);
    } else if (tpHeld?.userData?.isMuttonModel) {
        setMuttonBiteStage(tpHeld, 0);
        applyThirdPersonMuttonGrip(tpHeld);
    }
}

function intersectsPlayer(bx, by, bz) {
    return playerIntersectsBlock(player.pos, player.height, bx, by, bz, PLAYER_RADIUS);
}

const SAVE_KEY = ACTIVE_WORLD.saveKey;

// Modo do mundo (sobrevivência/criativo). Nasceu em game.js, mas quem troca é o
// `setGameMode` do HUD e quem lê é o render e as ações — por isso mora aqui,
// junto do resto do estado compartilhado.
let gameMode = ACTIVE_WORLD.online ? SURVIVAL : (parseGameMode(ACTIVE_WORLD.gameMode) || SURVIVAL);
const isCreative = () => gameMode === CREATIVE;
export function setGameMode(valor) { gameMode = valor; }

const saveCodec = createWorldSaveCodec({ version: WORLD_SAVE_VERSION });

const saveSnapshotRevisions = new WeakMap();

let worldSaveReady = false;

function buildSave(deferEdits = false) {
    // Assenta os dois tipos granulares antes de serializar as edições.
    if (world.gravity) world.gravity.settleForSave(world);
    // Cursor e grade de craft não existem no formato v1. Projeta os itens
    // para o inventário salvo (ou drops se cheio) sem mexer na UI viva.
    const savedItems = snapshotInventoryWithTransientStacks(inventory.slots,
        [cursorHeld.stack, ...craftInv.slots], itemEntities, player.pos, DEATH_DROP_TTL);
    const snapshot = saveCodec.build({
        seed: SEED,
        gameMode,
        worldTime: worldClock.time,
        world,
        player: { x: player.pos.x, y: player.pos.y, z: player.pos.z, health, hunger, saturation, breath },
        selectedSlot,
        inventory: savedItems.inventory,
        armor: armorSlots,
        drops: savedItems.drops,
        chests,
        furnaces,
        bedSpawn: bedSpawn.valid ? { x: bedSpawn.x, y: bedSpawn.y, z: bedSpawn.z } : null,
    }, { deferEdits });
    if (deferEdits) saveSnapshotRevisions.set(snapshot, new Map(snapshot.edits.map(([key]) => [key, world.editRevisions.get(key) ?? 0])));
    return snapshot;
}

const saveManager = createWorldSaveManager({
    openDatabase: dbOpen,
    storeRequest: dbRun,
    saveKey: SAVE_KEY,
    tabId: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    seed: SEED,
    codec: saveCodec,
    buildSave,
    buildSnapshot: () => buildSave(true),
    onEncoded: (snapshot, edits) => {
        const revisions = saveSnapshotRevisions.get(snapshot);
        for (const [key, flat] of edits) {
            if (revisions?.get(key) === (world.editRevisions.get(key) ?? 0)) world.editCache.set(key, flat);
        }
    },
    worldId: ACTIVE_WORLD.id,
    hasWorld: () => worldSaveReady && Boolean(world) && !onlineGuest,
    onToast: showToast,
    onSaveState: setSaveIndicator,
    onBuildDuration: duration => { perf.buildMs = duration; },
    // Mantém a data do último save nos metadados do mundo: a lista do menu passa
    // a mostrá-la sem abrir o save inteiro.
    onSaved: (data, metadataWritten) => metadataWritten ? undefined : markWorldSaved(ACTIVE_WORLD.id, data?.time)
        .catch(error => console.warn('Falha ao atualizar a data do save nos metadados:', error)),
    onError: error => console.warn('Falha ao salvar:', error),
});

function saveGame(quiet, immediate = false, critical = false) {
    if (!onlineGuest) saveManager.requestSave(quiet, immediate, critical);
}

const sleepEl = document.getElementById('sleep');

const sleep = {
    active: false, t: 0, changed: false, bed: null,
    start: new THREE.Vector3(), lying: new THREE.Vector3(), lookBefore: { yaw: 0, pitch: 0 },
};

const bedSpawn = { x: 0, y: 0, z: 0, valid: false };

function clearBedSpawn() {
    bedSpawn.valid = false;
}

function bedSpawnStanding() {
    return bedSpawn.valid && isBedBlock(world.getBlock(bedSpawn.x, bedSpawn.y, bedSpawn.z));
}

function bedHoldsSpawn(cells) {
    return bedSpawn.valid && bedHoldsCell(cells, bedSpawn);
}

function respawnOrigin() {
    if (bedSpawnStanding()) {
        const p = bedRespawnPoint(bedSpawn);
        if (p) return new THREE.Vector3(p.x, p.y, p.z);
    }
    return spawnPoint;
}

function stopSleep() {
    if (!sleep.active) return;
    sleep.active = false;
    sleep.changed = false;
    if (sleepEl) {
        sleepEl.style.opacity = '0';
        sleepEl.classList.remove('dark');
    }
    look.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, sleep.lookBefore.pitch));
    applyLook();
}

function applyLook() {
    // A microinclinação da passada entra junto do olhar: no passo o horizonte
    // inclina levemente para um lado e para o outro. Como é rolagem em torno do eixo
    // da frente, o ponto para onde se aponta continua o mesmo. Com Balanço da
    // câmera desligado a rolagem é zero e o olhar fica sem esse giro.
    lookEuler.set(look.pitch, look.yaw, GAME_SETTINGS.cameraBob !== 'off' ? cameraGaitRoll : 0, 'YXZ');
    camera.quaternion.setFromEuler(lookEuler);
}

let pointerLockRequester = null;

let pendingLockRequest = null;

function beginTouchPlay() {
    touchActive = true;
    document.body.classList.add('touch-mode');
    syncPauseMenu();
    if (resolutionFullscreen && document.fullscreenElement === document.documentElement) {
        touchImmersive.adoptFullscreen();
        resolutionFullscreen = false;
    }
    // Chamada imediata pelo toque em Jogar: tela cheia exige gesto do usuário.
    touchImmersive.enter().then(({ fullscreen }) => {
        if (!touchActive) return;
        if (isPortraitViewport(window.innerWidth, window.innerHeight)) hintTouchPortrait();
        else if (!fullscreen && !touchStandalone() && !touchFullscreenHinted) {
            touchFullscreenHinted = true;
            showToast('Tela cheia indisponível neste navegador', 3500);
        }
    });
}

function startPlay({ preferMouse = false } = {}) {
    if (!touchMode || preferMouse) {
        return requestLock().then(ok => {
            if (ok) return true;
            if (touchMode) { beginTouchPlay(); return true; }
            syncPauseMenu();
            return false;
        });
    }
    beginTouchPlay();
    return Promise.resolve(true);
}

function requestLock() {
    if (pendingLockRequest) return pendingLockRequest;
    pointerLockRequester ??= createPointerLockRequester({
        element: document.body,
        doc: document,
        warn: (...args) => console.warn(...args),
    });
    pendingLockRequest = pointerLockRequester().finally(() => {
        pendingLockRequest = null;
    });
    return pendingLockRequest;
}

function getWorldRegionStatus(x, z, radius = RENDER_DISTANCE) {
    const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
    const total = (radius * 2 + 1) ** 2;
    let loaded = 0, meshed = 0;
    for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
            const chunk = world.getChunk(cx + dx, cz + dz);
            if (!chunk) continue;
            loaded++;
            if (chunk.mesh) meshed++;
        }
    }
    return { loaded, meshed, total };
}

function isWorldRegionReady(x, z, radius = RENDER_DISTANCE) {
    const status = getWorldRegionStatus(x, z, radius);
    return status.meshed === status.total;
}

async function waitForWorldRegion(x, z, { driveUpdates = true, onProgress = null, radius = RENDER_DISTANCE } = {}) {
    while (!isWorldRegionReady(x, z, radius)) {
        if (driveUpdates) world.update(x, z);
        const status = getWorldRegionStatus(x, z, radius);
        if (onProgress) onProgress(status);
        await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (onProgress) onProgress(getWorldRegionStatus(x, z, radius));
}

const thirdRayAccess={
    getBlock:(x,y,z)=>world.getBlock(x,y,z),
    isIgnoredBlock:(type,x,y,z)=>!world.isSolidForPhysics(x,y,z,type),
};

const thirdRayHit={x:0,y:0,z:0,nx:0,ny:0,nz:0,type:0,dist:0};

function updateThirdPerson() {
    if (cameraView === 'first' || sleep.active) return false;
    camera.getWorldDirection(thirdDirection).multiplyScalar(cameraOffsetSign(cameraView));
    const hit=raycastVoxels(camera.position,thirdDirection,THIRD_PERSON_DISTANCE,thirdRayAccess,thirdRayHit);
    const distance = thirdPersonDistance(hit?.dist);
    thirdCamera.position.copy(camera.position).addScaledVector(thirdDirection, distance);
    thirdCamera.quaternion.copy(camera.quaternion);
    if (cameraView === 'front') thirdCamera.quaternion.multiply(frontCameraTurn);
    if (thirdCamera.fov !== camera.fov || thirdCamera.aspect !== camera.aspect) {
        thirdCamera.fov = camera.fov;
        thirdCamera.aspect = camera.aspect;
        thirdCamera.updateProjectionMatrix();
    }
    thirdCamera.updateMatrixWorld();
    return true;
}

// Escritas vindas de fora: o binding mora aqui e o setter é a porta.
export function setApplyingOnlineContainer(valor) { applyingOnlineContainer = valor; }
export function setBlockCrack(valor) { blockCrack = valor; }
export function setBreath(valor) { breath = valor; }
export function setBreathTimer(valor) { breathTimer = valor; }
export function setCameraGaitRoll(valor) { cameraGaitRoll = valor; }
export function setCameraView(valor) { cameraView = valor; }
export function setPauseMenuShown(valor) { pauseMenuShown = valor; }
export function setCurrentHit(valor) { currentHit = valor; }
export function setDead(valor) { dead = valor; }
export function setDeviceDpr(valor) { deviceDpr = valor; }
export function setDeviceScreenWidth(valor) { deviceScreenWidth = valor; }
export function setExhaustion(valor) { exhaustion = valor; }
export function setHandAmbient(valor) { handAmbient = valor; }
export function setHandCamera(valor) { handCamera = valor; }
export function setHandPivot(valor) { handPivot = valor; }
export function setHandScene(valor) { handScene = valor; }
export function setHealth(valor) { health = valor; }
export function setHeldAnchor(valor) { heldAnchor = valor; }
export function setHeldTorchLight(valor) { heldTorchLight = valor; }
export function setHemiLight(valor) { hemiLight = valor; }
export function setHunger(valor) { hunger = valor; }
export function setInventoryOpen(valor) { inventoryOpen = valor; }
export function setIsCrouching(valor) { isCrouching = valor; }
export function setIsSprinting(valor) { isSprinting = valor; }
export function setJumpHeld(valor) { jumpHeld = valor; }
export function setMoveBackward(valor) { moveBackward = valor; }
export function setMoveForward(valor) { moveForward = valor; }
export function setMoveLeft(valor) { moveLeft = valor; }
export function setMoveRight(valor) { moveRight = valor; }
export function setOnlineDropSequence(valor) { onlineDropSequence = valor; }
export function setPlayerLighting(valor) { playerLighting = valor; }
export function setResolutionFullscreen(valor) { resolutionFullscreen = valor; }
export function setResolutionMode(valor) { resolutionMode = valor; }
export function setSaturation(valor) { saturation = valor; }
export function setSelectedSlot(valor) { selectedSlot = valor; }
export function setSunLight(valor) { sunLight = valor; }
export function setSwimStrokeLocked(valor) { swimStrokeLocked = valor; }
export function setTouchActive(valor) { touchActive = valor; }
export function setTouchAimMode(valor) { touchAimMode = valor; }
export function setTouchEditingState(valor) { touchEditing = valor; }
export function setTouchPositions(valor) { touchPositions = valor; }
export function setWantToCrouch(valor) { wantToCrouch = valor; }
export function setWorldSaveReady(valor) { worldSaveReady = valor; }

export {
    applyingOnlineContainer, applyLook, applyTouchPositions, armorSlots, bedHoldsSpawn, bedSpawn,
    bedSpawnStanding, beginTouchPlay, blockCrack, breakParticles, breath, breathTimer, buildSave,
    cameraGaitRoll, cameraView, cancelEating, chat, chests, chipPoint, clearBedSpawn, clearTouchAim,
    CONTACT_SHADOW_MAX, craftInv, currentHit, cursorHeld, dead, deviceDpr, deviceScreenWidth, eat,
    emitMiningChips, exhaustion, fingerAimEnabled, frontCameraTurn, furnaces, gameMode, getItemGeometry,
    getWorldRegionStatus, gfx, handAmbient, handAnim, handCamera, handPivot, handScene, haptic, haptics, health,
    heldAnchor, heldFlameMesh, heldGeoCache, heldId, heldMesh, heldMushroomModels, heldMushrooms, heldTorch,
    heldTorchLight, heldTorchTP, hemiLight, hintTouchPortrait, hunger, intersectsPlayer, inventory,
    inventoryOpen, isCreative, isCrouching, isSprinting, isWorldRegionReady, ITEM_SIZE, itemEntities,
    itemGeometryCache, jumpHeld, lookEuler, MAX_PITCH, mining, miningAimDir, moveBackward, moveForward,
    moveLeft, moveRight, onlineContainerPacket, onlineDropSequence, optionsStatusTimer, particleHeldLight,
    particleSceneLights, pauseMenuShown, pendingAppleCrumbBites, pendingLockRequest, perf, player,
    playerLighting, playing, pointerLockRequester, pressedKeys, publishLocalContainer, readObjectLight,
    readParticleHeldLight, refreshHeldItem, requestLock, resetInputFlags, resetMining, resetTouchStickVisual,
    resolutionFullscreen, resolutionMode, resolveTouchPositions, respawnOrigin, saturation, SAVE_KEY, saveCodec,
    saveGame, saveManager, saveSnapshotRevisions, selectedSlot, setChestOpen,
    showToast, showTouchCollisionStatus, skyFrame, sleep, sleepEl, spawnItemEntity,
    spawnPoint, spriteMaterial, startPlay, stopHaptics, stopSleep, stopTouchGesture, sunLight, swimStrokeLocked,
    swordSwing, syncPauseMenu, syncTouchUi, thirdDirection, thirdRayAccess, thirdRayHit, tmpDir, toastTimer,
    touchActive, touchAim, touchAimMode, touchBreakPointerId, touchCollisionNotice, touchEditing,
    touchFullscreenHinted, touchImmersive, touchLook, touchMode, touchNoRoom, touchPieceElement,
    touchPortraitHinted, touchPositions, touchSafeBounds, touchStandalone, touchStick, updateFurnaceBars,
    setStormLightning, updateSky, updateThirdPerson, updateTouchHotbar, urlParams, viewportSize, visibleTouchPieces,
    voxelLightCell, waitForWorldRegion, wantToCrouch, worldClock, worldSaveReady,
};
