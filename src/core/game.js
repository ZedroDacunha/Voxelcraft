import { beginAiSensorFrame } from '../entities/ai-sensor-budget.js';
import { createFirstPersonBody } from '../player/player-first-person-body.js';

import { openDatabase as dbOpen, storeRequest as dbRun } from '../../world-storage.js';
import { clamp01, hash2, mulberry32, Noise2D, smoothstep } from '../../world-math.js';
import {
    ATLAS_UV_PAD_PX, BLOCKS, CAVE_MUSHROOM_LIGHT, FUEL, ID, ITEMS, atlasUV, matchRecipe, RECIPES, SMELT,
} from '../world/world-catalog.js';
import { findSpawn, TerrainGenerator } from '../../world-terrain.js';
import { createTerrainWorkerSource } from '../../world-terrain-worker.js';
import { createWaterSystemClass } from '../../world-water.js';
import { waterImmersionAt } from '../world/world-water.js';
import {
    ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX,
    BIOME, DAY_LENGTH, FRAME_BUDGET_MS, GRAVITY, H_CROUCH, H_STAND,
    INVULN_TIME, JUMP_SPEED, PLAYER_RADIUS, SPRINT_MIN_HUNGER,
    SPRINT_SPEED, SKY_COLOR, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
    WATER_LEVEL, WALK_SPEED, CROUCH_SPEED, EYE_STAND, EYE_CROUCH,
} from '../world/world-constants.js';
import { Inventory, snapshotInventoryWithTransientStacks } from '../inventory/inventory-model.js';
import { armorClick, canEquipArmor } from '../inventory/inventory-armor.js';
import { CREATIVE, SURVIVAL, parseGameMode, creativeItems, creativeStack, flightTap } from '../../world-creative.js';
import { damageEquippedArmor } from '../../world-armor-durability.js';
import { armorPoints, armorToughness, damageAfterArmor } from '../../world-armor-protection.js';
import { createPlayerArmor } from '../player/player-armor.js';
import { craftConsume, invCollectSame, invFillRecipe, invLeftClick, invQuickMove, invQuickMoveToCraft, invRightClick, invTouchRightClick, invSwapHotbar, stackable } from '../inventory/inventory-logic.js';
import { craftSlotsAlongSegment, createCraftRightDrag } from '../inventory/inventory-craft-drag.js';
import { stackHtml, updateSlotElement } from '../inventory/inventory-view.js';
import { createRecipeBook } from '../inventory/inventory-recipe-book.js';
import { craftGridTemplateColumns } from '../inventory/inventory-layout.js';
import { keyToSlotAction, nextSlotIndex, slotLabel, statusLabels } from '../inventory/inventory-a11y.js';
import { pauseMenuDisplay, shouldShowPauseMenu } from './game-pause-menu.js';
import { createPointerLockRequester, resetInputState, bindInputFocusReset } from './game-pointer-lock.js';
import { createInventoryAssets } from '../inventory/inventory-assets.js';
import { renderInventoryPlayer } from '../inventory/inventory-player-preview.js';
import { createInventoryPlayerRotation } from '../inventory/inventory-player-rotation.js';
import { createTextureTools } from '../textures/texture-atlas.js';
import { createSuffocationFeedback, suffocationTextures } from './game-suffocation-feedback.js';
import { createBlockCrack } from '../world/world-block-crack.js';
import { createSoundEngine } from '../audio/sound-engine.js';
import { caveAmbienceLevel } from '../../world-ambient-sounds.js';
import { createHaptics } from '../audio/haptics.js';
import { createCreatureSystem } from '../entities/creature-entity.js';
import { createSheepSystem } from '../entities/sheep-entity.js';
import { createZombieVisibilitySystem, createZombiePopulationSystem, updateZombiePopulation, alertZombieBySound } from '../entities/zombie-entity.js';
import { createMesher, configureSandConnection } from '../world/world-mesher-render.js';
import { createMesherPool } from '../world/world-mesher-pool.js';
import { sandConnectionMaskAt, extractChunkMeshSnapshot, buildChunkMeshBuffers, markChunkDirty, createDirtyMeshSelector, createMeshFrameBudget, MAX_MESH_UPLOADS_PER_FRAME, MESH_UPLOAD_BUDGET_MS } from '../world/world-mesher.js';
import { rebuildSkyLightColumn, sampleVoxelLight, samplePlayerLightingAt, smoothPlayerLighting, daylightForObjects, voxelOcclusionWeight } from '../world/world-lighting.js';
import { createPlayerLighting } from '../player/player-lighting.js';
import { createFallingBlocksSystem, resolveFallingBlockEntityOverlap, LANDING_CLEAR, LANDING_STEP } from '../world/world-falling-blocks.js';
import { isGravityBlock } from '../world/world-catalog.js';
import { itemRenderMode } from '../../world-block-icons.js';
import { FACES } from '../../world-faces.js';
import { HELD_BED, bedHandGeometry } from '../../world-bed-hand.js';
import { createWorldSaveCodec, WORLD_SAVE_VERSION } from '../../world-save-codec.js';
import { createWorldSaveLoader } from '../../world-save-loader.js';
import { createWorldSaveManager } from '../../world-save-manager.js';
import { markWorldSaved } from '../../world-list-store.js';
import { furnaceChunk, stepFurnace } from '../../world-furnace-rules.js';
import { furnaceDistance, furnaceSoundFor } from '../../world-furnace-sounds.js';
import { updateChunkGeometry } from '../../world-mesh-buffers.js';
import { createWorldSaveIndicator } from '../../world-save-indicator.js';
import { createWorldClock } from '../../world-clock.js';
import { createPlacedTorches } from '../world/world-placed-torches.js';
import { createWorldRain, readRainCeiling } from '../world/world-rain.js';
import { createWorldClouds, WORLD_CLOUD_CONFIG } from '../../world-clouds.js';
import { createWorldSkySystem } from '../../world-sky.js';
import { createWorldGraphicsQuality } from '../../world-graphics-quality.js';
import { createWorldFXAA } from '../world/world-fxaa.js';
import { precompileWorldShaders } from '../../world-shader-precompile.js';
import { createZombieModel } from '../../world-zombie-model.js';
import { createFrameSamples } from '../../world-performance-samples.js';
import { raycastVoxels } from '../../world-raycast.js';
import { createBreakParticleSystem } from '../../world-break-particles.js';
import { createFallingLeaves } from '../../world-falling-leaves.js';
import { InstancedBlockManager, testInstancedMesh } from '../../world-instanced-manager.js';
import { chunkKey, floorDiv, idx } from '../../world-grid.js';
import { buildLightRegions, propagateBlockLightSpectrum, rebuildLocalBlockLight } from '../../world-light-region.js';
// `blockLightSource` é a fonte única do mapa bloco → nível/espectro, usada na
// semeadora da propagação de cor (`spectrumSourceAt`). A Etapa 2 tinha mais dois
// nomes neste import (`tintWarmLight`, `WARM_COLOR`) que eram só de comentário e
// saíram — junto com eles foi o `blockLightSource`, que **é** usado: o
// `webgl` acusava `blockLightSource is not defined` na primeira edição de bloco
// e o jogo parava antes de desenhar. O teste de higiene pega import não usado,
// não o inverso; por isso a suíte Node ficava verde.
import { blockLightSource } from '../../world-light-spectrum.js';
import { updateCreatureVoxelLighting } from '../../world-creature-base.js';
import {
    CHUNK_SIZE, DEATH_DROP_TTL, MAX_BREATH, MAX_HEALTH, MAX_HUNGER,
    PLAYER_INVENTORY_SIZE, START_TIME, WORLD_HEIGHT,
} from '../../world-save-settings.js';
import { configureBlockSelection, createSelectionGlow, selectionGlowAt, updateBlockSelection } from '../../world-block-selection.js';
import { configureTorchFlicker, updateWorldLightingEffects } from '../../world-lighting-effects.js';
import { FurnaceSmokeSystem } from '../../world-furnace-effects.js';
import { canHarvest, damageTool as damageToolStack, getBreakTime } from '../../world-tool-rules.js';
import { boxOverlapsXZ, woodDoorCollision, woodDoorPart, woodDoorType } from '../../world-door.js';
import {
    bedCells, bedCellsFrom, bedColor, bedHoldsCell, bedOtherCell, bedPart, bedTypeForPart,
    isBedBlock, isBedFoot, supportsBed,
} from '../../world-bed.js';
import { DAWN_TIME, bedRespawnPoint, canSleepAt, sleepPhaseAt } from '../../world-sleep.js';
import { collidesInWorld, movePlayerAxis, playerIntersectsBlock, unstickInWorld, getSuffocatingBlockId, advanceSuffocation } from '../player/player-physics.js';
import { canJumpFrom, createJumpState, updateJumpWindow } from '../player/player-jump.js';
import { createFirstPersonArms } from '../player/player-first-person-arms.js';
import { createPlayerModel } from '../player/player-model.js';
import { zombieFullBlockSupport } from '../../world-zombie-spawn.js';
import { PLAYER_MODEL_HEIGHT } from '../player/player-model.js';
import { advanceSwim, createSwimState, swimFirstPersonPose, swimPose } from '../player/player-swim-animation.js';
import { advanceLocomotion, applyGroundPose, createLocomotion, groundCameraPose, groundPose, rigLocomotion } from '../player/player-locomotion.js';
import { createPlayerHeldItem, applyThirdPersonHeldArmPose } from '../player/player-held-item.js';
import { createHeldMushrooms, heldMushroomVariant } from '../player/player-held-mushroom.js';
import { THIRD_PERSON_BODY_MIN_DISTANCE, THIRD_PERSON_DISTANCE, cameraOffsetSign, nextCameraView, thirdPersonDistance } from '../player/player-third-person.js';
import { ATTACK_COOLDOWN, attackReady } from '../../world-creature.js';
import { createContactShadowSystem } from '../../world-contact-shadows.js';
import { creatureInReach } from '../../world-mob-hit.js';
import { SHEEP_WOOL_ITEMS } from '../../world-sheep.js';
import { createChatState } from '../../world-chat.js';
import { COMMAND_PREFIX, runChatCommand } from '../../world-chat-commands.js';
import { createChatCompleter, visibleSuggestions } from '../../world-chat-completion.js';
import { DUST_COLOR } from '../../world-creature-dust.js';
import { configureWindSway, updateWindSway, windDirectionFor, windStep, windTargetFor } from '../../world-wind.js';
import { advanceHandAnimation, countStrikes, createHandAnimation, handSwingAmount, startPunch } from '../../world-hand-animation.js';
import { pickaxeMiningPose } from '../../world-pickaxe-animation.js';
import { FIRST_TOOL_POSE, applyFirstPersonToolPose } from '../../world-first-person-tool.js';
import { createHeldTorch, updateHeldTorch } from '../../world-held-torch.js';
import { createSwordSwing, beginSwordSwing, swordPose, applyFirstPersonSwordPose, applyThirdPersonSwordPose } from '../player/player-sword-animation.js';
import { createSwordModel } from '../../world-sword-model.js';
import { DROP_APPLE_SCALE, createAppleModel, createProgressiveAppleModel, setAppleBiteStage } from '../../world-apple-model.js';
import { DROP_MUTTON_SCALE, createMuttonModel, createProgressiveMuttonModel, setMuttonBiteStage } from '../../world-mutton-model.js';
import {
    EAT_DURATION,
    sampleEatAnimation,
    eatBitePitch,
    applyFirstPersonAppleGrip,
    applyFirstPersonMuttonGrip,
    applyFirstPersonEatPose,
    applyThirdPersonAppleGrip,
    applyThirdPersonMuttonGrip,
    applyThirdPersonEatPose,
    createAppleCrumbSystem,
} from '../player/player-eat-animation.js';
import { GRASS_STEP_SAMPLES, STEP_MAX_MOVED, stepDistanceThisFrame, stepPitch } from '../../world-step-sounds.js';
import { advanceGait, createGait, gaitPose } from '../../world-gait.js';
import { materialSoundName } from '../../world-block-materials.js';
import { createWaterAudioState, waterSoundFor } from '../../world-water-sounds.js';
import { createHeldPointLight, updateHeldPointLight } from '../../world-point-lights.js';
import { damageSoundFor } from '../../world-damage-sounds.js';
import { createWaterfallSoundState, scanWaterfall, updateWaterfallSound, waterfallGain } from '../../world-waterfall.js';
import {
    TOUCH_HOLD_MS,
    isTouchDevice,
    lookAfterDrag,
    movementFromStick,
    stickVector,
    touchGesture,
    touchLookSensitivity,
} from '../../world-touch-controls.js';
import { createInventoryTouchGesture } from '../inventory/inventory-touch-gesture.js';
import { attackHeld, performTouchTapAttack } from '../../world-touch-tap-attack.js';
import { fingerAimDirection } from '../../world-touch-aim.js';
import { getSharedAudio } from '../../world-audio.js';
import { touchLayoutState, touchStickRadius } from '../../world-touch-layout.js';
import { compactTouchHotbar } from '../../world-touch-hotbar.js';
import { findFreeTouchRect, overlappingTouchPieces, touchMoveAllowed } from '../../world-touch-collision.js';
import { createTouchImmersive, isPortraitViewport } from '../../world-touch-immersive.js';
import { vibrationEnabled } from '../../world-haptics.js';
import {
    TOUCH_EDIT_EVENT, TOUCH_EDIT_MARGIN, TOUCH_PIECES, TOUCH_RESET_EVENT,
    clampOffsetPx, emptyTouchPositions, loadTouchPositions, offsetPercent, offsetPixels,
    saveTouchPositions,
} from '../../world-touch-positions.js';
import { automaticPixelRatio, renderAspect, renderTarget, resolutionLabel, resolutionSize } from '../../world-render-resolution.js';
import { rightClickIntent } from '../../world-interaction-rules.js';
import { applyUiScale, loadGameSettings, onGameSettingsChange } from '../../world-game-settings.js';
import { DEFAULT_INPUT_BINDINGS, loadInputBindings, onInputBindingsChange } from '../../world-input-bindings.js';
import { advanceStarvation, deathTitle, HUNGER_WARNINGS, hungerStage } from '../../world-survival-rules.js';
import {
    BlockFacingStore, DEFAULT_BLOCK_FACING, facingTowardPlayer, isHorizontalFacing,
    tileForBlockFace,
} from '../../world-block-orientation.js';
import {
    TALL_GRASS_VARIANTS, createTallGrassGeometry, createTallGrassMaterial, tallGrassTextureUrl, configureTallGrassLighting, updateTallGrassLighting,
} from '../../world-tall-grass.js';
import { gammaForBrightness, installBrightnessToneMapping } from '../../world-brightness.js';
import {
    canPlantGlowMushroom, glowMushroomPlacement, glowMushroomVariantOfBlock, isCaveFeatureBlock,
    isGlowMushroom, supportsGlowMushroom,
} from '../world/world-cave-features.js';
import {
    averageSpeleothemLight, isSpeleothemExtension, isSpeleothemType, packInstanceLight,
    speleothemBatchKey, speleothemCellWeights, speleothemGrowthDirection, speleothemPartnerCell,
    speleothemRollFromRun, speleothemRunBounds,
} from '../world/world-cave-speleothems.js';
import { attachSpeleothemDaylight, createCaveFeatureAssets, updateSpeleothemLighting } from '../world/world-cave-features-render.js';

async function loadThreeModules() {
    // A cópia em vendor/ evita depender de CDN (funciona offline e garante a
    // mesma versão para todos os módulos). Os CDNs continuam como reserva.
    const providers = [
        {
            name: 'cópia local',
            build: './vendor/three/three.module.js',
            controls: './vendor/three/addons/controls/PointerLockControls.js',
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
        try {
            const [THREE, controls] = await Promise.all([
                import(provider.build),
                import(provider.controls),
            ]);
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

const { THREE, PointerLockControls } = await loadThreeModules();
const { spritePixels, createAtlasTexture } = createTextureTools(THREE);
const inventoryAssets = createInventoryAssets(THREE);

// Construtores de geometria (malhas de bloco, sprites, tocha na mão e chama):
// extraídos para `src/world/world-mesher.js`. A THREE e as tabelas de catálogo
// entram por parâmetro — não há dependência circular com o game.js.
const mesher = createMesher(THREE, {
    BLOCKS, FACES, atlasUV, ATLAS_UV_PAD_PX, tileForBlockFace, DEFAULT_BLOCK_FACING, bedHandGeometry,
});
const { buildCubeGeo, buildSpriteGeo, buildHeldBedGeo } = mesher;

// =====================================================================
// 1. CONFIGURAÇÃO
// =====================================================================
// ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX e SKY_COLOR são
// importados de ../world/world-constants.js.
// Preferências da tela de opções (localStorage). O menu grava e este módulo
// lê ao ser importado — ou seja, ao entrar em um mundo.
const GAME_SETTINGS = loadGameSettings();
const audio = getSharedAudio();
const RENDER_DISTANCE = GAME_SETTINGS.renderDistance;   // em chunks
const START_LOAD_RADIUS = 2;   // chunks prontos antes de liberar o jogador (o resto carrega em jogo)
const REACH = 5;               // alcance de interação (blocos)
const ACTIVE_WORLD = window.ACTIVE_WORLD;
if (!ACTIVE_WORLD || !Number.isFinite(ACTIVE_WORLD.seed) || !ACTIVE_WORLD.saveKey) {
    throw new Error('Selecione um mundo antes de iniciar o jogo.');
}
const SEED = ACTIVE_WORLD.seed;
const online = ACTIVE_WORLD.online;
const onlineGuest = online && !online.host;
let gameMode = online ? SURVIVAL : (parseGameMode(ACTIVE_WORLD.gameMode) || SURVIVAL);
const creativeFlight = { flying: false, lastTap: -Infinity };
const isCreative = () => gameMode === CREATIVE;
const EAT_TIME = EAT_DURATION;
const GPU_PREF = new URLSearchParams(location.search).get('gpu') === 'default' ? 'default' : 'high-performance';
const FORCED_PIXEL_RATIO = Number(new URLSearchParams(location.search).get('pr')) || null;

// Física do jogador
// Constantes de física, sobrevivência, ciclo e terrain são importadas de
// ../world/world-constants.js (extraídas do game.js para módulo dedicado).

// Mão em primeira pessoa
const HAND_BASE = { x: 0.42, y: -0.50, z: -0.25 };
const HELD_TOOL_ROT = [0.3, -0.55, 0.0];
const HELD_BLOCK_ROT = [0.25, 0.7, 0.0];
const HELD_BLOCK_POS = [0.03, 0.07, -0.04];
const HELD_TOOL_KINDS = new Set(['pickaxe', 'axe', 'shovel', 'shears', 'sword']);

// =====================================================================
// 2. SISTEMA DE ÁGUA (catálogo em world-catalog.js)
// =====================================================================
const WaterSystem = createWaterSystemClass({
    THREE, BLOCKS, ID, WORLD_HEIGHT, onSubmersionChange: () => updateBreathUI(),
});



// =====================================================================
// 4. CONFIGURAÇÃO DE GERAÇÃO E ÍNDICES DE CHUNK
// =====================================================================
// BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS e WATER_LEVEL são
// importados de ../world/world-constants.js.
const TERRAIN_CONFIG = Object.freeze({
    CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
});

class Chunk {
    constructor(cx, cz) {
        this.cx = cx;
        this.cz = cz;
        this.data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
        this.skyLight = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
        this.blockLight = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
        // Matiz da luz artificial (Etapa 2 do cogumelo): 3 canais 0..254 por
        // célula, ao lado do nível escalar. Nasce com o mundo e é preenchido no
        // mesmo laço de luz — não há alocação por quadro. Zero = sem cor (o
        // caminho quente âmbar de sempre).
        this.blockLightColor = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT * 3);
        // Um array por chunk, na ordem da última propagação de cor: o `World`
        // troca a lista inteira de uma vez (nunca mexe numa view ao meio).
        this.blockLightColorFlat = this.blockLightColor;
        this.maxY = 0;
        this.revision = 0;
        this.meshVersion = 0;
        this.meshPriority = 0;
        this.mesh = null;
        this.torchModels = null;
        // Marcado quando algum valor de luz realmente muda, para evitar
        // remalhar os 9 chunks vizinhos a cada bloco editado.
        this.lightChanged = false;
    }
}

// As faces do cubo moram em `world-faces.js`: o mesher, as nuvens e a cama na
// mão desenham a mesma caixa e precisam do mesmo canto no mesmo lugar.
const worldClouds = createWorldClouds({ THREE, Noise2D, faces: FACES });
const worldSky = createWorldSkySystem({
    THREE,
    clamp01,
    smoothstep,
    mulberry32,
    clouds: worldClouds,
    skyColor: SKY_COLOR,
    renderDistance: RENDER_DISTANCE,
    chunkSize: CHUNK_SIZE,
});
const openChests = new Set();

class World {
    constructor(scene, seed, decorations = null, decorationGeometries = [], decorationMaterials = []) {
        this.scene = scene;
        this.seed = seed;
        this.decorations = decorations;
        this.decorationGeometries = decorationGeometries;
        this.decorationMaterials = decorationMaterials;
        this.decorationsByChunk = new Map();
        this.generator = new TerrainGenerator(seed, TERRAIN_CONFIG);
        this.chunks = new Map();
        this.lastChunk = null;
        this.chunkLookup = new Array(4).fill(null);
        this.sightRevision = 0;
        // Arrays reaproveitados entre malhas de chunks (ver world-mesh-buffers.js).
        this.meshScratch = {};
        this.sandConnectionMaskAt = sandConnectionMaskAt;
        this.edits = new Map();
        this.blockFacings = new BlockFacingStore();
        this.dirty = new Set();
        this.urgentMesh = null;
        this.meshBudget = createMeshFrameBudget();
        this.meshVisible = chunkVisibleForMeshing;
        this.meshSelector = createDirtyMeshSelector(this.dirty,(c,x,z)=>this.meshEligible(c,x,z),this.meshVisible);
        this.granularMeshHandoffs=new Map();
        this.meshQueue=createMesherPool({
            size:Number(urlParams.get('mesherWorkers'))||undefined,
            eligible:(c,x,z)=>this.meshEligible(c,x,z),
            snapshot:(c,scratch)=>{this.refreshChunkDecorations(c);return this.snapshotChunk(c,scratch);},
            current:c=>this.chunks.get(chunkKey(c.cx,c.cz))===c,
            redirty:c=>{if(c.appliedMeshRevision!==(c.revision??0)){this.dirty.add(c);this.blockedDirtySize=-1;this.meshSelector?.invalidate();}},
            apply:(c,result)=>this.applyChunkMesh(c,result),
        });
        this.blockedDirtySize = -1;
        this.lightDirty = new Set();
        this.localLightDirty = new Map();
        this.localLightScratch = {};
        this.lightSourceChunks = new Set();
        this.lastLightMs = 0;
        this.lastMeshMs = 0;
        // Camas que perderam o chão. O `setBlock` só anota; quem derruba a peça
        // (item, som, ponto de renascimento) é a camada de cima, no laço.
        this.unsupportedBeds = [];
        this.editCache = new Map();
        this.editRevisions = new Map();
        this.genQueue = [];
        this.lastPcx = null;
        this.lastPcz = null;
        this.terrainWorker = null;
        this.terrainWorkerUrl = null;
        this.terrainJobs = new Map();
        this.pendingChunkKeys = new Set();
        this.nextTerrainJobId = 1;
        this.createTerrainWorker();
        const atlas = createAtlasTexture();
        suffocationTextures.bake(atlas.image);
        this.material = new THREE.MeshLambertMaterial({ map: atlas });
        // Decoração subterrânea (estalactites, estalagmites e cogumelos). Uma
        // geometria de espira — a estalactite é a mesma malha girada 180° — e uma
        // geometria por cor de chapéu, todas no atlas do terreno. Entra no
        // `InstancedBlockManager`: um draw call por tipo, swap-and-pop na quebra.
        this.caveFeatureAssets = createCaveFeatureAssets(THREE, atlas, {
            mushroomLight: CAVE_MUSHROOM_LIGHT,
        });
        // As variações de comprimento/cor são sortidas da seed das cavernas: é a
        // mesma que o gerador usou para reservar o vão livre, então o que se vê
        // tem exatamente a altura que foi descontada do pé-direito.
        this.caveSeed = this.generator?.caves?.seed ?? seed;
        this.gravity = createFallingBlocksSystem({
            THREE, BLOCKS, ID, WORLD_HEIGHT, buildCubeGeo, material: this.material,
            playSound: (name, opts) => audio.play(name, opts),
            spawnDrop: (x, y, z, type) => spawnItemEntity(type, 1,
                new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5),
                new THREE.Vector3(0, 0.12, 0), 0.35),
            onLanded: (w, x, y, z) => this.pushEntitiesOutOf(x, y, z),
            onImpact: (w, x, y, z, type, strength) => breakParticles.spawn(x, y, z, type,
                { count: 4 + Math.round(8 * strength), speed: 0.5 + strength, impact: true }),
            onWaterEntry: (w, x, y, z) => breakParticles.spawn(x + 0.5, y, z + 0.5, null,
                { color: 0x9bcbd8, count: 4, spread: 0.45, speed: 0.35 }),
            remesh: (w, x, y, z, done) => this.requestGranularMesh(x,z,done),
            sampleLight: (w, x, y, z, mesh) => {
                const c = this.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
                if (!c) return;
                const i = idx(x - c.cx * CHUNK_SIZE, y, z - c.cz * CHUNK_SIZE);
                const sky = c.skyLight[i] / 15, local = c.blockLight[i] / 15;
                const shade = Math.max(0.18 + sky * 0.82, 0.18 + Math.min(BLOCK_LIGHT_MAX, local * BLOCK_LIGHT_GAIN) * 0.82);
                mesh.material.color.setRGB(shade * (1 + local * 0.2), shade, shade * (1 - local * 0.15));
            },
        });
        this.chunkMaterial = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true });
        this.cutoutMaterial = new THREE.MeshLambertMaterial({
            map: atlas, alphaTest: 0.5, transparent: false, depthWrite: true, vertexColors: true, side: THREE.DoubleSide,
        });
        
        this.placedTorches = createPlacedTorches(THREE, scene, selectionCenter, selectionGlow);
        this.furnaceSmoke = new FurnaceSmokeSystem(THREE, scene);
        this.water = new WaterSystem(atlas);
        // A água e o terreno recebem a mesma direção solar e o mesmo ciclo do céu.
        const skyUniforms = this.water.surfaceMaterial.uniforms;
        this.itemCutoutMaterial = this.cutoutMaterial.clone();
        configureTorchFlicker(this.itemCutoutMaterial, skyUniforms);
        configureTorchFlicker(this.chunkMaterial, skyUniforms);
        configureTorchFlicker(this.cutoutMaterial, skyUniforms);
        // O tom quente/frio de sol que o terreno recebe vale também para as
        // formações: mesma curva, **mesmos objetos de uniform** (por isso o passo
        // separado — os assets de decoração nascem antes do céu). Sem ele, uma
        // estalactite na boca da caverna ficaria neutra ao lado de pedra esquentada.
        attachSpeleothemDaylight(this.caveFeatureAssets?.materials?.speleothem, skyUniforms);
        configureBlockSelection(this.chunkMaterial, selectionCenter, false, false, selectionGlow);
        configureSandConnection(THREE,this.chunkMaterial);
        configureBlockSelection(this.cutoutMaterial, selectionCenter, false, false, selectionGlow);
    }
    rebuildSkyLightColumn(chunk, lx, lz) {
        // A coluna em si mora em `src/world/world-lighting.js` (extraída do
        // game.js para o fatiamento da iluminação); este método só desempenha
        // a função puramente funcional com as tabelas locais.
        rebuildSkyLightColumn(chunk, lx, lz, { WORLD_HEIGHT, ID, BLOCKS, idx, WaterSystem });
    }

    /**
     * O que uma célula emite, para a propagação de **cor**.
     *
     * A fornalha depende do estado (`burn > 0`), então o tipo sozinho não basta;
     * o resto é `blockLightSource` ([[world-light-spectrum.js]]), que é a fonte
     * única do mapa bloco → luz/espectro. A lista de fontes coloridas de um chunk
     * é montada uma vez (`refreshSpectrumSources`) para a passada de cor não
     * varrer 16 mil células procurando cogumelo em chunk que não tem nenhum.
     */
    spectrumSourceAt(chunk, index) {
        const type = chunk.data[index];
        if (type === ID.FURNACE) {
            const y = Math.floor(index / (CHUNK_SIZE * CHUNK_SIZE));
            const lx = index % CHUNK_SIZE;
            const lz = Math.floor(index / CHUNK_SIZE) % CHUNK_SIZE;
            const x = chunk.cx * CHUNK_SIZE + lx, z = chunk.cz * CHUNK_SIZE + lz;
            return blockLightSource(type, { burning: furnaces.get(`${x},${y},${z}`)?.burn > 0 });
        }
        return blockLightSource(type);
    }

    /**
     * Índices das células emissivas de um chunk — a lista curta que a passada de
     * cor semeia, em vez de varrer 16 mil células por função de catálogo.
     *
     * A lista é montada uma vez por chunk e invalidada quando o bloco muda
     * (`chunk.spectrumSources = undefined` em `setBlock`). Tochas de parede,
     * fornalha (o estado `burn` é lido na hora), lanterna e os dois cogumelos
     * entram; nada mais.
     */
    spectrumSourcesOf(chunk) {
        if (!chunk) return null;
        if (chunk.spectrumSources !== undefined) return chunk.spectrumSources;
        let list = null;
        for (let i = 0; i < chunk.data.length; i++) {
            const block = BLOCKS[chunk.data[i]];
            if (!block || !(block.light > 0)) continue;
            (list ??= []).push(i);
        }
        if (list) chunk.coloredSpectrum = list.some(i => BLOCKS[chunk.data[i]]?.lightSpectrum);
        chunk.spectrumSources = list;
        return list;
    }

    /** O chunk tem fonte **colorida** (cogumelo)? Só ele justifica a passada. */
    refreshSpectrumSources(chunk) {
        if (!chunk) return false;
        this.spectrumSourcesOf(chunk);
        return chunk.coloredSpectrum === true;
    }

    /**
     * Propaga a **cor** da luz artificial pela região e grava nos chunks.
     *
     * O nível já está propagado (`propagateLightChannel`); esta passada só
     * distribui a matiz. Os acumuladores são **esparsos** (só as células que a
     * luz colorida alcança), então o custo é o volume do cogumelo — algumas
     * centenas de células — e não os 147 mil voxels da região. A saída é escrita
     * direto no `blockLightColor` de cada chunk, sem cópia intermediária.
     *
     * `writable` (um `Set`/`Map` de chunks) diz **quem pode ser reescrito**: os
     * demais da região só emprestam fontes e oclusão. A cor de um chunk só é
     * certa quando todas as fontes que o alcançam estão na região; o halo do
     * relight de bloco não tem essa garantia (as fontes de fora dele não estão na
     * lista), então apagá-lo e refazê-lo cortava a cor na borda externa.
     *
     * `emitters` falso (nenhum chunk da região tem fonte de luz) só limpa o que
     * restou de uma passada anterior. Devolve os chunks gravados cuja cor mudou.
     */
    propagateSpectrum(region, writable = null, emitters = true) {
        const colors = this.spectrumScratch ??= {};
        const colorOut = colors.out ??= [];
        colorOut.length = region.length;
        for (let i = 0; i < region.length; i++) {
            colorOut[i] = !writable || writable.has(region[i]) ? region[i].blockLightColor : null;
        }
        colors.emitters = emitters && region.some(part => this.refreshSpectrumSources(part));
        const options = colors.options ??= {
            emission: (type, chunk, index) => this.spectrumSourceAt(chunk, index),
            sourcesOf: (chunk) => (colors.emitters ? this.spectrumSourcesOf(chunk) : null),
            blocks: BLOCKS,
            chunkSize: CHUNK_SIZE,
            leavesId: ID.LEAVES,
        };
        options.waterIds ??= WaterSystem.waterIds ?? null;
        const kernel = colors.kernel ??= {};
        propagateBlockLightSpectrum(region, colorOut, { ...options, scratch: kernel });
        return kernel.changedChunks.map(index => region[index]);
    }

    rebuildSkyLight(chunk) {
        // O alvo continua sendo o anel imediato, mas a luz de blocos usa um halo
        // externo para não perder emissores que ainda alcançam a borda do alvo.
        const { target: region, block: blockRegion } = buildLightRegions({
            cx: chunk.cx,
            cz: chunk.cz,
            radius: 1,
            chunkSize: CHUNK_SIZE,
            maxLight: 15,
            getChunk: (cx, cz) => this.getChunk(cx, cz),
        });
        if (!region.length) return;

        const regionIndex = new Map(region.map((part, i) => [part, i]));
        const blockRegionIndex = new Map(blockRegion.map((part, i) => [part, i]));
        const hasBlockEmitter = blockRegion.some(part => this.lightSourceChunks.has(chunkKey(part.cx, part.cz)));
        const hasExternalBlockEmitter = blockRegion.some(part =>
            !regionIndex.has(part) && this.lightSourceChunks.has(chunkKey(part.cx, part.cz)),
        );
        const blockLightRegion = hasExternalBlockEmitter ? blockRegion : region;
        const blockLightRegionIndex = hasExternalBlockEmitter ? blockRegionIndex : regionIndex;
        const savedBlock = new Map();
        for (const part of blockLightRegion) {
            if(hasBlockEmitter){
                savedBlock.set(part,{values:part.blockLight,changed:part.lightChanged});
                part.blockLight=part.blockLightScratch??=new Uint8Array(part.data.length);
                part.blockLight.fill(0);
            }
            part.lightChanged=false;
        }
        for (const part of region) {
            this.lightDirty.delete(part);
            for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                for (let lz = 0; lz < CHUNK_SIZE; lz++) this.rebuildSkyLightColumn(part, lx, lz);
            }
        }
        this.propagateLightChannel(region, regionIndex, 'skyLight', false);
        const skyChanged=new Set(region.filter(part=>part.lightChanged));
        for(const part of blockLightRegion)part.lightChanged=false;
        if (hasBlockEmitter) this.propagateLightChannel(blockLightRegion, blockLightRegionIndex, 'blockLight', true);
        for(const part of blockLightRegion){
            if(!hasBlockEmitter){
                const differs=part.blockLight.some(level=>level!==0);
                if(differs)part.blockLight.fill(0);
                part.lightChanged=differs||skyChanged.has(part);
                continue;
            }
            const saved=savedBlock.get(part), next=part.blockLight;
            part.blockLight=saved.values;
            part.blockLightScratch=next;
            if(!regionIndex.has(part)){part.lightChanged=saved.changed;continue;}
            let differs=false;
            for(let i=0;i<next.length;i++)if(next[i]!==part.blockLight[i]){differs=true;break;}
            if(differs)part.blockLight.set(next);
            part.lightChanged=differs||skyChanged.has(part);
        }
        // Cor da luz artificial: lê as fontes da mesma região do canal de bloco,
        // sem tocar no nível (o BFS acima já o propagou), e **grava só no alvo**
        // (`regionIndex`): os chunks do halo emprestam fontes, mas as fontes de
        // fora do halo não estão aqui, então a cor deles não se refaz daqui.
        // Sem **fonte colorida** na região o kernel só apaga o rastro de uma
        // passada anterior (cogumelo coberto por um bloco, por exemplo) — num mundo
        // de tochas e fornalhas a luz delas é idêntica, byte a byte. Um chunk cuja
        // cor mudou é remalhado mesmo que o nível escalar não tenha mudado.
        for (const part of this.propagateSpectrum(blockLightRegion, regionIndex, hasBlockEmitter)) {
            part.lightChanged = true;
        }
        for (const part of region) if (part.lightChanged) {
            this.markChunkDirty(part);
            // A decoração relê a luz na hora, sem esperar a malha ser refeita:
            // estalactite e cogumelo acompanham a parede vizinha no mesmo quadro.
            this.refreshDecorationLight(part);
            // A luz na borda é lida também pelas oito malhas vizinhas.
            if(this.meshQueue)for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
                if(dx||dz)this.remeshIfReady(part.cx+dx,part.cz+dz);
            }
        }
    }

    /** `color` marca a edição de uma fonte **colorida** (cogumelo): a cor muda
     * mesmo quando o nível escalar não muda, e a fila não pode esquecer isso se a
     * mesma célula for editada duas vezes antes do quadro de luz. */
    queueLocalLight(x,y,z,color=false) {
        const key=`${x},${y},${z}`;
        this.localLightDirty.set(key,{x,y,z,color:color||this.localLightDirty.get(key)?.color===true});
    }

    rebuildLocalLight({x,y,z,color=false}) {
        const changed = new Set();
        const locate = (bx,by,bz) => {
            if(by<0||by>=WORLD_HEIGHT)return null;
            return this.getChunk(floorDiv(bx,CHUNK_SIZE),floorDiv(bz,CHUNK_SIZE));
        };
        const cellIndex=(c,bx,by,bz)=>idx(bx-c.cx*CHUNK_SIZE,by,bz-c.cz*CHUNK_SIZE);
        const result=rebuildLocalBlockLight({
            x,y,z,scratch:this.localLightScratch??={},
            read:(bx,by,bz)=>{
                const c=locate(bx,by,bz);if(!c)return null;
                const i=cellIndex(c,bx,by,bz);
                return {type:c.data[i],light:c.blockLight[i]};
            },
            emission:(type,bx,by,bz)=>type===ID.FURNACE
                ? (furnaces.get(`${bx},${by},${bz}`)?.burn>0?ACTIVE_FURNACE_LIGHT:0)
                : (BLOCKS[type]?.light??0),
            attenuation:type=>type===ID.LEAVES||WaterSystem.isBlock(type)?2:
                (type===0||BLOCKS[type]?.solid===false?1:0),
            write:(bx,by,bz,value)=>{
                const c=locate(bx,by,bz);if(!c)return;
                c.blockLight[cellIndex(c,bx,by,bz)]=value;
                changed.add(c);
                // Apenas vizinhos cujo halo de um voxel contém a célula.
                const lx=bx-c.cx*CHUNK_SIZE,lz=bz-c.cz*CHUNK_SIZE;
                const dx=lx===0?-1:lx===CHUNK_SIZE-1?1:0;
                const dz=lz===0?-1:lz===CHUNK_SIZE-1?1:0;
                if(dx)changed.add(this.getChunk(c.cx+dx,c.cz));
                if(dz)changed.add(this.getChunk(c.cx,c.cz+dz));
                if(dx&&dz)changed.add(this.getChunk(c.cx+dx,c.cz+dz));
            },
        });
        // Cor da luz local. Roda quando o nível mudou **ou** quando a edição foi de
        // uma fonte colorida: o cogumelo posto dentro da luz de uma tocha não muda
        // nível nenhum (`changed` vazio) e mesmo assim ganha, ou perde, a cor.
        if (changed.size || color) for (const c of this.propagateSpectrumAround(x, z)) changed.add(c);
        for(const c of changed)if(c){
            this.markChunkDirty(c,1);
            // Tocha/cogumelo colocado ou quebrado: a luz local mudou, então as
            // formações daquele chunk têm de responder junto (projeto §3.1).
            this.refreshDecorationLight(c);
        }
        return result;
    }

    /**
     * A passada de cor de uma edição emissiva em `(x, z)`.
     *
     * O que muda com a edição é a cor num raio igual ao **alcance da maior fonte
     * colorida** (o nível do cogumelo): esses são os chunks reescritos. As fontes
     * que podem alcançá-los estão no máximo um chunk além (o alcance é bem menor
     * que um chunk), então a leitura é essa caixa mais um anel — e só chunks
     * **carregados** entram. O kernel resolve as divisas por coordenada, então a
     * forma e a ordem dessa lista não importam e um chunk ausente simplesmente
     * bloqueia a luz, como no canal de nível.
     *
     * Duas falhas antigas moravam aqui: só os chunks cujo **nível** mudou eram
     * relidos (cogumelo dentro da luz de uma tocha nascia sem cor, e quebrar não
     * limpava), e os chunks vizinhos que não mudaram eram tratados como vazios,
     * então a cor de um cogumelo do chunk ao lado sumia ao editar uma tocha.
     *
     * Devolve os chunks gravados — a malha de um lê a borda do outro — quando a
     * cor de algum deles mudou, e uma lista vazia quando nada mudou.
     */
    propagateSpectrumAround(x, z) {
        const reach = this.spectrumReach ??= Math.max(1, ...Object.values(BLOCKS).map(block => (block?.lightSpectrum ? block.light ?? 0 : 0)));
        const x0 = floorDiv(x - reach, CHUNK_SIZE), x1 = floorDiv(x + reach, CHUNK_SIZE);
        const z0 = floorDiv(z - reach, CHUNK_SIZE), z1 = floorDiv(z + reach, CHUNK_SIZE);
        const region = [], writable = new Set();
        for (let cx = x0 - 1; cx <= x1 + 1; cx++) for (let cz = z0 - 1; cz <= z1 + 1; cz++) {
            const chunk = this.getChunk(cx, cz);
            if (!chunk) continue;
            region.push(chunk);
            if (cx >= x0 && cx <= x1 && cz >= z0 && cz <= z1) writable.add(chunk);
        }
        if (!writable.size) return [];
        return this.propagateSpectrum(region, writable).length ? [...writable] : [];
    }

    propagateLightChannel(region, regionIndex, channel, seedEmitters) {
        const volume = CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT;
        const buckets = Array.from({ length: 16 }, () => []);
        const directions = [[1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]];
        let hasEmitter = false;
        const canSeedSky = (chunk, lx, y, lz, level) => {
            for (const [dx, dy, dz] of directions) {
                const ny = y + dy;
                if (ny < 0 || ny >= WORLD_HEIGHT) continue;
                let nx = lx + dx, nz = lz + dz;
                let cx = chunk.cx, cz = chunk.cz;
                if (nx < 0) { cx--; nx += CHUNK_SIZE; } else if (nx >= CHUNK_SIZE) { cx++; nx -= CHUNK_SIZE; }
                if (nz < 0) { cz--; nz += CHUNK_SIZE; } else if (nz >= CHUNK_SIZE) { cz++; nz -= CHUNK_SIZE; }
                const target = this.getChunk(cx, cz);
                if (regionIndex.get(target) === undefined) continue;
                if (level - 1 > target[channel][idx(nx, ny, nz)]) return true;
            }
            return false;
        };
        for (let chunkIndex = 0; chunkIndex < region.length; chunkIndex++) {
            const chunk = region[chunkIndex];
            const lightMap = chunk[channel];
            for (let i = 0; i < lightMap.length; i++) {
                let emission = 0;
                if (seedEmitters) {
                    emission = BLOCKS[chunk.data[i]]?.light ?? 0;
                    if (chunk.data[i] === ID.FURNACE) {
                        const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
                        const lx = i % CHUNK_SIZE;
                        const lz = Math.floor(i / CHUNK_SIZE) % CHUNK_SIZE;
                        const x = chunk.cx * CHUNK_SIZE + lx, z = chunk.cz * CHUNK_SIZE + lz;
                        if (furnaces.get(`${x},${y},${z}`)?.burn > 0) emission = ACTIVE_FURNACE_LIGHT;
                    }
                    if (emission > lightMap[i]) {
                        lightMap[i] = emission;
                        chunk.lightChanged = true;
                    }
                    if (emission > 0) hasEmitter = true;
                }
                const level = lightMap[i];
                if (level > 1 && (seedEmitters ? emission > 0 : canSeedSky(
                    chunk, i % CHUNK_SIZE,
                    Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE)),
                    Math.floor(i / CHUNK_SIZE) % CHUNK_SIZE, level
                ))) buckets[level].push(chunkIndex * volume + i);
            }
        }
        if (seedEmitters && !hasEmitter) return;
        const spread = (sourceLevel, sourceChunk, nx, y, nz) => {
            if (y < 0 || y >= WORLD_HEIGHT) return;
            let cx = sourceChunk.cx, cz = sourceChunk.cz;
            if (nx < 0) { cx--; nx += CHUNK_SIZE; } else if (nx >= CHUNK_SIZE) { cx++; nx -= CHUNK_SIZE; }
            if (nz < 0) { cz--; nz += CHUNK_SIZE; } else if (nz >= CHUNK_SIZE) { cz++; nz -= CHUNK_SIZE; }
            const target = this.getChunk(cx, cz);
            const targetChunkIndex = regionIndex.get(target);
            if (targetChunkIndex === undefined) return;
            const targetIndex = idx(nx, y, nz);
            const type = target.data[targetIndex], block = BLOCKS[type];
            if (type !== 0 && block?.solid !== false && type !== ID.LEAVES && !WaterSystem.isBlock(type)) return;
            const attenuation = type === ID.LEAVES ? 2 : WaterSystem.isBlock(type) ? 2 : 1;
            const candidate = sourceLevel - attenuation, targetLight = target[channel];
            if (candidate <= targetLight[targetIndex]) return;
            targetLight[targetIndex] = candidate;
            target.lightChanged = true;
            if (candidate > 1) buckets[candidate].push(targetChunkIndex * volume + targetIndex);
        };
        for (let level = 15; level > 1; level--) {
            const queue = buckets[level];
            for (let cursor = 0; cursor < queue.length; cursor++) {
                const node = queue[cursor], chunkIndex = Math.floor(node / volume), i = node - chunkIndex * volume;
                const chunk = region[chunkIndex];
                if (chunk[channel][i] !== level) continue;
                const lx = i % CHUNK_SIZE, lz = Math.floor(i / CHUNK_SIZE) % CHUNK_SIZE;
                const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
                spread(level, chunk, lx + 1, y, lz); spread(level, chunk, lx - 1, y, lz);
                spread(level, chunk, lx, y + 1, lz); spread(level, chunk, lx, y - 1, lz);
                spread(level, chunk, lx, y, lz + 1); spread(level, chunk, lx, y, lz - 1);
            }
        }
    }
    createTerrainWorker() {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') return;
        const workerSource = createTerrainWorkerSource({ CHUNK_SIZE, WORLD_HEIGHT, TERRAIN_CONFIG });

        try {
            this.terrainWorkerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
            this.terrainWorker = new Worker(this.terrainWorkerUrl);
            this.terrainWorker.onmessage = event => this.receiveTerrainChunk(event.data);
            this.terrainWorker.onerror = event => this.failTerrainWorker(event);
            this.terrainWorker.onmessageerror = event => this.failTerrainWorker(event);
        } catch (error) {
            this.failTerrainWorker(error);
        }
    }

    failTerrainWorker(error) {
        if (error && typeof error.preventDefault === 'function') error.preventDefault();
        if (this.terrainWorker) this.terrainWorker.terminate();
        this.terrainWorker = null;
        if (this.terrainWorkerUrl) URL.revokeObjectURL(this.terrainWorkerUrl);
        this.terrainWorkerUrl = null;
        this.terrainJobs.clear();
        this.pendingChunkKeys.clear();
        this.genQueue.length = 0;
        this.lastPcx = this.lastPcz = null;
        console.warn('Web Worker do terreno indisponível; usando geração por etapas na thread principal.', error);
    }

    receiveTerrainChunk(result) {
        const job = this.terrainJobs.get(result?.jobId);
        if (!job) return;
        this.terrainJobs.delete(result.jobId);
        this.pendingChunkKeys.delete(job.key);
        const expectedBytes = CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT;
        if (result.cx !== job.cx || result.cz !== job.cz || !(result.data instanceof ArrayBuffer) ||
            result.data.byteLength !== expectedBytes || !Number.isInteger(result.maxY) ||
            result.maxY < 0 || result.maxY >= WORLD_HEIGHT) {
            this.failTerrainWorker(new Error('Resposta inválida ao gerar chunk.'));
            return;
        }
        if (this.lastPcx !== null && Math.max(Math.abs(job.cx - this.lastPcx), Math.abs(job.cz - this.lastPcz)) > RENDER_DISTANCE + 1) return;
        const chunk = new Chunk(job.cx, job.cz);
        chunk.data = new Uint8Array(result.data);
        chunk.maxY = result.maxY;
        this.finishGeneratedChunk(chunk);
    }

    requestTerrainChunk(cx, cz) {
        const key = chunkKey(cx, cz);
        if (!this.terrainWorker || this.pendingChunkKeys.has(key) || this.getChunk(cx, cz)) return;
        const jobId = this.nextTerrainJobId++;
        this.pendingChunkKeys.add(key);
        this.terrainJobs.set(jobId, { cx, cz, key });
        try {
            this.terrainWorker.postMessage({ jobId, cx, cz, seed: this.seed });
        } catch (error) {
            this.failTerrainWorker(error);
        }
    }
    getChunk(cx, cz) {
        const last = this.lastChunk;
        if (last && last.cx === cx && last.cz === cz) return last;
        const slot=(cx&1)+((cz&1)<<1),cached=this.chunkLookup?.[slot];
        if(cached&&cached.cx===cx&&cached.cz===cz){this.lastChunk=cached;return cached;}
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (chunk) {this.lastChunk = chunk;if(this.chunkLookup)this.chunkLookup[slot]=chunk;}
        return chunk;
    }

    refreshLightSourceChunk(cx, cz, chunk = this.getChunk(cx, cz)) {
        const key = chunkKey(cx, cz);
        if (!chunk) { this.lightSourceChunks.delete(key); return; }
        for (let i = 0; i < chunk.data.length; i++) {
            const type = chunk.data[i];
            if (BLOCKS[type]?.light > 0) { this.lightSourceChunks.add(key); return; }
            if (type === ID.FURNACE) {
                const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
                const lx = i % CHUNK_SIZE;
                const lz = Math.floor(i / CHUNK_SIZE) % CHUNK_SIZE;
                const x = cx * CHUNK_SIZE + lx, z = cz * CHUNK_SIZE + lz;
                if (furnaces.get(`${x},${y},${z}`)?.burn > 0) {
                    this.lightSourceChunks.add(key);
                    return;
                }
            }
        }
        this.lightSourceChunks.delete(key);
    }

    getBlock(x, y, z) {
        if (y < 0 || y >= WORLD_HEIGHT) return 0;
        const chunk = this.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
        if (!chunk) return 0;
        return chunk.data[idx(x - chunk.cx * CHUNK_SIZE, y, z - chunk.cz * CHUNK_SIZE)];
    }

    getBlockFacing(x, y, z) {
        return this.blockFacings.get(x, y, z);
    }

    // Caixa fina de colisão do painel da porta, fechada ou aberta. Sem isso o
    // jogador parava na borda do voxel (porta fechada) ou atravessava o painel
    // que estava vendo (porta aberta).
    doorCollisionBox(x, y, z, type) {
        const local = woodDoorCollision(woodDoorPart(type), this.getBlockFacing(x, y, z));
        if (!local) return null;
        return {
            minX: x + local.minX, maxX: x + local.maxX,
            minZ: z + local.minZ, maxZ: z + local.maxZ,
        };
    }

    isSolidForPhysics(x, y, z, knownType = null) {
        if (y < 0) return true;
        if (y >= WORLD_HEIGHT) return false;
        const chunk = this.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
        if (!chunk) return true;
        const type = knownType ?? chunk.data[idx(x - chunk.cx * CHUNK_SIZE, y, z - chunk.cz * CHUNK_SIZE)];
        return type !== 0 && (BLOCKS[type]?.solid ?? true);
    }

    rememberEdit(cx, cz, index, type) {
        const key = chunkKey(cx, cz);
        let edits = this.edits.get(key);
        if (!edits) { edits = new Map(); this.edits.set(key, edits); }
        edits.set(index, type);
        this.editCache.delete(key);
        this.editRevisions?.set(key, (this.editRevisions.get(key) ?? 0) + 1);
        this.onSaveDirty?.();
    }

    applyOnlineBlock({ x, y, z, type, facing }) {
        const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
        if (this.getChunk(cx, cz)) {
            if (this.getBlock(x, y, z) !== type || this.getBlockFacing(x, y, z) !== facing) {
                this.setBlock(x, y, z, type, facing, true);
            }
        } else {
            // O colega pode construir fora da nossa distância de renderização.
            this.rememberEdit(cx, cz, idx(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE), type);
            if (BLOCKS[type]?.tiles.front !== undefined || BLOCKS[type]?.render === 'bed') this.blockFacings.set(x, y, z, facing);
            else this.blockFacings.delete(x, y, z);
        }
        const key = `${x},${y},${z}`;
        if (type !== ID.CHEST) chests.delete(key);
        if (type !== ID.FURNACE) furnaces.delete(key);
    }

    setBlock(x, y, z, type, facing = null, fromPeer = false) {
        if (y < 0 || y >= WORLD_HEIGHT) return false;
        const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
        const chunk = this.getChunk(cx, cz);
        if (!chunk) return false;
        const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
        const i = idx(lx, y, lz);
        const oldType = chunk.data[i];
        chunk.data[i] = type;
        if (oldType !== type) {
            this.sightRevision++;
            this.rain?.ceilings.invalidate(x, z);
            if (type === ID.TALL_GRASS) chunk.tallGrassCount++;
            else if (oldType === ID.TALL_GRASS) chunk.tallGrassCount--;
            // Decoração de caverna: o contador deixa `refreshChunkDecorations`
            // pular a varredura inteira quando o chunk não tem nenhuma.
            if (isCaveFeatureBlock(type, ID)) chunk.caveFeatureCount = (chunk.caveFeatureCount ?? 0) + 1;
            else if (isCaveFeatureBlock(oldType, ID)) chunk.caveFeatureCount = (chunk.caveFeatureCount ?? 0) - 1;
        }
        // Blocos com frente **e** a cama guardam a direção: a cama não tem face
        // frontal, mas gira inteira — sem isto as duas metades voltavam para o
        // sul (e o travesseiro ia parar no lado errado).
        if (BLOCKS[type]?.tiles.front !== undefined || BLOCKS[type]?.render === 'bed') {
            const nextFacing = isHorizontalFacing(facing) ? facing : this.blockFacings.get(x, y, z);
            this.blockFacings.set(x, y, z, nextFacing);
        } else this.blockFacings.delete(x, y, z);
        if ((BLOCKS[oldType]?.light ?? 0) !== (BLOCKS[type]?.light ?? 0) || oldType === ID.FURNACE || type === ID.FURNACE) {
            this.refreshLightSourceChunk(cx, cz, chunk);
        }
        // A lista curta de fontes de **cor** do chunk é cache: qualquer edição
        // que troque o tipo de uma célula pode pôr ou tirar um cogumelo dela, e
        // uma lista velha faria a passada de cor semear uma célula que já não
        // emite (ou perder a recém-colocada). Um `undefined` é barato — a lista
        // só é remontada no próximo `spectrumSourcesOf`, e só se ele acontecer.
        if (oldType !== type) chunk.spectrumSources = undefined;
        if (this.gravity && !onlineGuest && oldType !== type) {
            if (isGravityBlock(type)) this.gravity.scheduleGravityCheck(this, x, y, z);
            if (!this.gravity.isSolidSupport(type)) this.gravity.scheduleGravityCheck(this, x, y + 1, z);
            if (type === 0 || !this.gravity.isSolidSupport(type)) {
                this.gravity.scheduleGravityCheck(this, x - 1, y, z);
                this.gravity.scheduleGravityCheck(this, x + 1, y, z);
                this.gravity.scheduleGravityCheck(this, x, y, z - 1);
                this.gravity.scheduleGravityCheck(this, x, y, z + 1);
            }
        }
        if (type !== oldType && (type === 0 || BLOCKS[type]?.solid === false) && y + 1 < WORLD_HEIGHT) {
            // A cama **desaba**. A célula daqui pra cima perdeu o
            // apoio, e a cama não fica no ar: entra na fila para o laço do jogo
            // tirar as duas metades, soltar o item e esquecer o renascimento.
            const acima = this.getBlock(x, y + 1, z);
            if (isBedBlock(acima)) this.unsupportedBeds.push({ x, y: y + 1, z, type: acima });
        }
        // Quem vai pelo caminho **barato** do `rebuildLocalLight` são só as
        // fontes soltas no ar — a tocha e os dois cogumelos (não sólidos). O
        // resto (lanterna de mofim, qualquer bloco sólido emissivo e qualquer
        // troca que envolva sólido) continua no relight completo de
        // `rebuildSkyLight`, exatamente como antes da Etapa 2: aquele caminho
        // também acerta o céu e a vizinhança.
        //
        // Isto é o `torchEdit` de sempre com o cogumelo no lugar do `render ===
        // 'torch'`: o cogumelo usa `render: 'instanced'`, mas é a mesma coisa —
        // um emissor solto de 6 níveis que o kernel local cobre com folga.
        const localEmitter = typeProto => typeProto === 0 ||
            BLOCKS[typeProto]?.render === 'torch' || isGlowMushroom(typeProto, ID);
        if (oldType !== type && localEmitter(oldType) && localEmitter(type)) {
            // Colocar ou quebrar um cogumelo muda a **cor** mesmo quando o nível
            // não muda (a tocha ao lado já iluminava a célula): a fila precisa saber.
            this.queueLocalLight(x,y,z,Boolean(BLOCKS[oldType]?.lightSpectrum || BLOCKS[type]?.lightSpectrum));
        } else this.lightDirty.add(chunk);
        if (type !== 0 && y > chunk.maxY) chunk.maxY = y;

        this.rememberEdit(cx, cz, i, type);
        if (online && !fromPeer) online.send({ kind: 'block', x, y, z, type, facing: this.getBlockFacing(x, y, z) });

        // Edições de voxel têm prioridade; vizinhos ficam na fila normal.
        this.markChunkDirty(chunk,1);
        const edgeX = lx === 0 ? -1 : lx === CHUNK_SIZE - 1 ? 1 : 0;
        const edgeZ = lz === 0 ? -1 : lz === CHUNK_SIZE - 1 ? 1 : 0;
        if (edgeX) this.remeshIfReady(cx + edgeX, cz);
        if (edgeZ) this.remeshIfReady(cx, cz + edgeZ);
        if (edgeX && edgeZ) this.remeshIfReady(cx + edgeX, cz + edgeZ);
        // A alteração de areia é visualmente atômica também nas diagonais.
        // A queda usa a mesma rotina; chunks já atualizados saem de dirty.
        if(!this.meshQueue && this.sandConnectionMaskAt && oldType!==type && (oldType===ID.SAND||type===ID.SAND)) this.remeshGranular(x,z);
        return true;
    }

    /**
     * As camas que perderam o apoio desde a última vez. Devolve `null` quando não
     * há nada (o caso comum) para o laço não alocar array todo quadro.
     */
    takeUnsupportedBeds() {
        if (!this.unsupportedBeds.length) return null;
        const perdidas = this.unsupportedBeds;
        this.unsupportedBeds = [];
        return perdidas;
    }

    // Handoff: o mesh dinâmico só troca de visibilidade quando a revisão
    // estática correspondente chega. Também funciona no fallback orçado.
    requestGranularMesh(x,z,done) {
        const c=this.getChunk(floorDiv(x,CHUNK_SIZE),floorDiv(z,CHUNK_SIZE));
        if(!this.meshQueue){this.remeshGranular(x,z);return false;}
        if(!c?.mesh)return false;
        if(c.appliedMeshRevision===(c.revision??0))return false;
        c.meshPriority=Math.max(c.meshPriority??0,1);
        if(!this.meshQueue.enqueue(c,1)){this.dirty.add(c);this.blockedDirtySize=-1;this.meshSelector?.invalidate();}
        let pending=this.granularMeshHandoffs.get(c);
        if(!pending){pending=[];this.granularMeshHandoffs.set(c,pending);}
        pending.push({revision:c.revision??0,done});
        return true;
    }

    finishGranularHandoffs(chunk,revision,visible=true) {
        const pending=this.granularMeshHandoffs?.get(chunk);
        if(!pending)return;
        let count=0;
        for(const item of pending){
            if(item.revision<=revision)item.done?.(visible);
            else pending[count++]=item;
        }
        pending.length=count;
        if(!count)this.granularMeshHandoffs.delete(chunk);
    }

    // Caminho imediato legado para fixtures e clientes sem fila instalada.
    remeshGranular(x, z) {
        const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
        const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
        const chunk = this.getChunk(cx, cz);
        if (chunk?.mesh && this.dirty.has(chunk)) this.meshChunk(chunk);
        const dx = lx === 0 ? -1 : lx === CHUNK_SIZE - 1 ? 1 : 0;
        const dz = lz === 0 ? -1 : lz === CHUNK_SIZE - 1 ? 1 : 0;
        if (dx) { const c = this.getChunk(cx + dx, cz); if (c?.mesh && this.dirty.has(c)) this.meshChunk(c); }
        if (dz) { const c = this.getChunk(cx, cz + dz); if (c?.mesh && this.dirty.has(c)) this.meshChunk(c); }
        if (dx && dz) { const c = this.getChunk(cx + dx, cz + dz); if (c?.mesh && this.dirty.has(c)) this.meshChunk(c); }
    }

    pushEntitiesOutOf(x, y, z) {
        if (!dead) {
            const result=resolveFallingBlockEntityOverlap(this,x,y,z,player.pos,player.height,PLAYER_RADIUS);
            if(result===LANDING_STEP){
                player.vel.y=Math.max(0,player.vel.y);player.fallDistance=0;player.onGround=true;
            }
        }
        creatureSystem?.resolveFallingBlock(x,y,z);
        sheepSystem?.resolveFallingBlock(x,y,z);
        if(zombiePopulation)for(const zombie of zombiePopulation.entities){
            const s=zombie.state;
            if(s.dying||Math.abs(s.x-x-.5)>2||Math.abs(s.z-z-.5)>2)continue;
            const result=resolveFallingBlockEntityOverlap(this,x,y,z,s,1.8,.3);
            if(result===LANDING_CLEAR)continue;
            s.granularAffected=true;s.jump=null;s.knock=null;
            s.visualY=s.y;s.visualStepOffsetY=0;
            zombie.model.root.position.set(s.x,s.y,s.z);
        }
    }

    remeshIfReady(cx, cz) {
        const c = this.getChunk(cx, cz);
        if (c) this.markChunkDirty(c);
    }

    generateChunk(cx, cz) {
        if (this.terrainWorker) {
            this.requestTerrainChunk(cx, cz);
            return;
        }
        this.generateChunkSync(cx, cz);
    }

    generateChunkSync(cx, cz) {
        const chunk = new Chunk(cx, cz);
        this.generator.fill(chunk);
        this.finishGeneratedChunk(chunk);
    }

    finishGeneratedChunk(chunk) {
        const key = chunkKey(chunk.cx, chunk.cz);
        const ed = this.edits.get(key);
        if (ed) {
            for (const [i, t] of ed) {
                chunk.data[i] = t;
                const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
                const lx = i % CHUNK_SIZE;
                const lz = Math.floor(i / CHUNK_SIZE) % CHUNK_SIZE;
                const x = chunk.cx * CHUNK_SIZE + lx, z = chunk.cz * CHUNK_SIZE + lz;
                if (t !== 0) {
                    if (y > chunk.maxY) chunk.maxY = y;
                }
            }
        }
        // Vale também para o worker: conta uma vez, já com as edições do save.
        // Uma passada só para o capim e para a decoração de caverna — os dois
        // contadores existem para a varredura de instâncias ser pulada à toa.
        chunk.tallGrassCount = 0;
        chunk.caveFeatureCount = 0;
        for (let i = 0; i < chunk.data.length; i++) {
            const counted = chunk.data[i];
            if (counted === ID.TALL_GRASS) chunk.tallGrassCount++;
            else if (isCaveFeatureBlock(counted, ID)) chunk.caveFeatureCount++;
        }
        this.blockedDirtySize = -1;
        this.chunks.set(key, chunk);
        if(this.chunkLookup)this.chunkLookup[(chunk.cx&1)+((chunk.cz&1)<<1)]=chunk;
        // Apenas edições persistidas, nunca voxels naturais gerados pelo worker.
        if (this.gravity && ed && !onlineGuest) for (const [i, t] of ed) {
            const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
            const x = chunk.cx * CHUNK_SIZE + i % CHUNK_SIZE;
            const z = chunk.cz * CHUNK_SIZE + Math.floor(i / CHUNK_SIZE) % CHUNK_SIZE;
            if (isGravityBlock(t)) this.gravity.scheduleGravityCheck(this, x, y, z);
            if (!this.gravity.isSolidSupport(t)) this.gravity.scheduleGravityCheck(this, x, y + 1, z);
        }
        this.rain?.ceilings.invalidateChunk(chunk.cx, chunk.cz);
        this.sightRevision++;
        this.lastChunk = chunk;
        // Toda fonte de luz do chunk, não só as que vieram de uma edição salva.
        // `lightSourceChunks` é o que habilita o relight de **bloco**: sem a
        // marca, `rebuildSkyLight` pulava a propagação inteira (`hasBlockEmitter`
        // falso) e um chunk de caverna recém-gerado com tocha e cogumelo ficava
        // com `blockLight` e `blockLightColor` zerados até o jogador quebrar
        // algo por perto. O terreno já nasce com as fontes da Etapa 2; a marca
        // tem de nascer junto.
        this.refreshLightSourceChunk(chunk.cx, chunk.cz, chunk);
        this.lightDirty.add(chunk);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            this.remeshIfReady(chunk.cx + dx, chunk.cz + dz);
        }
        // O vizinho pode ter um emissor cuja luz alcança a borda deste chunk
        // (o halo do `BUG-20261031-luz-fronteira`). Se ele já estava carregado,
        // a borda nova precisa do relight; o orçamento por quadro absorve.
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            if (dx || dz) {
                const neighbor = this.getChunk(chunk.cx + dx, chunk.cz + dz);
                if (neighbor) this.lightDirty.add(neighbor);
            }
        }
    }

    snapshotChunk(chunk, scratch=null) {
        this.snapshotGetChunk??=((cx,cz)=>this.getChunk(cx,cz));
        const options=this.snapshotOptions??={
            getFacing:(x,y,z)=>this.getBlockFacing(x,y,z),
            isBurning:(x,y,z)=>furnaces.get(`${x},${y},${z}`)?.burn>0,
            isChestOpen:(x,y,z)=>openChests.has(`${x},${y},${z}`),scratch:null,
        };
        options.scratch=scratch;
        return extractChunkMeshSnapshot(chunk,this.snapshotGetChunk,options);
    }

    markChunkDirty(chunk,priority=0) {
        markChunkDirty(this.dirty,chunk,priority);
        if(this.meshQueue?.enqueue(chunk,priority))this.dirty.delete(chunk);
        this.blockedDirtySize=-1;this.meshSelector?.invalidate();
    }

    prioritizePlayerMesh(x,z) {
        const c=this.getChunk(floorDiv(x,CHUNK_SIZE),floorDiv(z,CHUNK_SIZE));
        if(c){this.markChunkDirty(c,2);this.urgentMesh=c;}
    }

    meshChunk(chunk) {
        this.blockedDirtySize=-1;
        this.dirty.delete(chunk);
        this.refreshChunkDecorations(chunk);
        const scratch=this.meshScratch??={};
        const result=buildChunkMeshBuffers(this.snapshotChunk(chunk,scratch.snapshot??={}),scratch,true);
        this.applyChunkMesh(chunk,result);
        // Decorações podem corrigir voxels durante o build. O snapshot já
        // inclui essas correções; não repetir a mesma revisão.
        if(chunk.revision===result.revision)this.dirty.delete(chunk);
    }

    applyChunkMesh(chunk,result) {
        // O mapa é a autoridade, não o cache de getChunk nem só a coordenada.
        // Rejeita antes de alocar qualquer geometria/instância na GPU.
        if(this.chunks.get(chunkKey(chunk.cx,chunk.cz))!==chunk)return false;
        chunk.meshPriority=0;
        chunk.appliedMeshRevision=result.revision;
        if(result.torchCells||chunk.torchModels)this.placedTorches.sync(chunk,result.torchCells);
        if(!result.vertexCount){
            if(chunk.mesh){this.scene.remove(chunk.mesh);chunk.mesh.geometry.dispose();chunk.mesh=null;}
            this.finishGranularHandoffs(chunk,result.revision);
            return;
        }
        const geo=updateChunkGeometry(THREE,chunk.mesh?.geometry,result);
        if(chunk.mesh){chunk.mesh.geometry=geo;this.finishGranularHandoffs(chunk,result.revision);return;}
        const mesh=new THREE.Mesh(geo,[this.chunkMaterial,this.cutoutMaterial,this.water.surfaceMaterial]);
        mesh.position.set(chunk.cx*CHUNK_SIZE,0,chunk.cz*CHUNK_SIZE);
        mesh.matrixAutoUpdate=false;mesh.updateMatrix();
        this.scene.add(mesh);chunk.mesh=mesh;
        this.finishGranularHandoffs(chunk,result.revision);
    }

    refreshChunkDecorations(chunk) {
        if (!this.decorations) return;
        const key = chunkKey(chunk.cx, chunk.cz);
        const previous = this.decorationsByChunk.get(key);
        const caveFeatures = chunk.caveFeatureCount ?? 0;
        if (chunk.tallGrassCount === 0 && caveFeatures === 0 && !previous?.length) return;
        for (const { type, id } of previous ?? []) {
            this.decorations.removeInstance(type, id);
        }

        const instanceIds = [];
        const batchX = floorDiv(chunk.cx, 4), batchZ = floorDiv(chunk.cz, 4);
        const ox = chunk.cx * CHUNK_SIZE, oz = chunk.cz * CHUNK_SIZE;
        const scanTop = chunk.tallGrassCount === 0 && caveFeatures === 0 ? -1 : chunk.maxY;
        for (let y = 0; y <= scanTop; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const cellType = chunk.data[idx(lx, y, lz)];
                    // Estalactite, estalagmite e cogumelo vão para o lote
                    // instanciado; o capim mantém o caminho dele logo abaixo.
                    if (isCaveFeatureBlock(cellType, ID)) {
                        if (!this.caveFeatureSupported(chunk, lx, y, lz, cellType)) {
                            // Minerou a pedra que segurava a formação: ela vai
                            // junto, em vez de ficar pendurada no vazio.
                            this.setBlock(ox + lx, y, oz + lz, 0);
                            continue;
                        }
                        // A continuação do par não vira instância: a malha da
                        // base já atravessa as duas células. Ela continua no mundo
                        // para o save, para a mira e para a quebra em par.
                        if (isSpeleothemExtension(cellType, ID)) continue;
                        const feature = this.addCaveFeatureInstance(chunk, lx, y, lz, cellType, batchX, batchZ);
                        if (feature) instanceIds.push(feature);
                        continue;
                    }
                    if (cellType !== ID.TALL_GRASS) continue;
                    const wx = ox + lx, wz = oz + lz;
                    let supportY = y - 1;
                    const hasSolidSupport = level => {
                        const type = level >= 0 ? chunk.data[idx(lx, level, lz)] : 0;
                        return type !== 0 && (BLOCKS[type]?.solid ?? true);
                    };
                    while (supportY >= 0 && y - supportY <= 3 && !hasSolidSupport(supportY)) supportY--;
                    if (supportY < 0 || y - supportY > 3) {
                        // Sem piso próximo, a planta é inválida e não deve ficar suspensa.
                        this.setBlock(wx, y, wz, 0);
                        continue;
                    }
                    const groundedY = supportY + 1;
                    if (groundedY !== y) {
                        // Corrige posições antigas que ficaram até dois blocos acima do piso.
                        const targetType = chunk.data[idx(lx, groundedY, lz)];
                        this.setBlock(wx, y, wz, 0);
                        if (targetType === 0) this.setBlock(wx, groundedY, wz, ID.TALL_GRASS);
                        continue;
                    }
                    const rotation = hash2(wz, wx, this.seed + 907) * Math.PI * 2;
                    const scale = 0.45 + hash2(wx, wz, this.seed + 919) * 0.85;
                    const variant = Math.min(2, Math.floor(hash2(wx, wz, this.seed + 929) * 3));
                    const type = `tall-grass-${variant}@${batchX},${batchZ}`;
                    if (!this.decorations.hasType(type)) {
                        this.decorations.registerType(type, this.decorationGeometries[variant], this.decorationMaterials[variant], { maxCapacity: 256 });
                    }
                    const id = this.decorations.addInstance(
                        type, [wx + 0.5, y, wz + 0.5], [0, rotation, 0], scale,
                        [(chunk.skyLight?.[idx(lx,y,lz)]??0)/15,(chunk.blockLight?.[idx(lx,y,lz)]??0)/15,1],
                    );
                    // `lightCells` é o que permite reiluminar a instância no lugar
                    // quando uma tocha ou um cogumelo muda a luz da vizinhança.
                    instanceIds.push({ type, id, lightCells: [idx(lx, y, lz)] });
                }
            }
        }
        const batchTypes = new Set(instanceIds.map(({ type }) => type));
        for (const { type } of previous ?? []) batchTypes.add(type);
        for (const type of batchTypes) {
            if (this.decorations.hasType(type)) this.decorations.computeBounds(type);
        }
        this.decorationsByChunk.set(key, instanceIds);
    }

    /**
     * A formação ainda tem onde se segurar?
     *
     * Estalactite pendura do teto, estalagmite e cogumelo apoiam no chão. Quando
     * o jogador minera a pedra, a decoração não pode ficar flutuando no vazio —
     * o mesmo critério que o capim usa para se remover.
     */
    caveFeatureSupported(chunk, lx, y, lz, type) {
        // A continuação do par (ponta de estalactite, topo de estalagmite) se
        // segura na **base**: se a base caiu, a metade que sobrou cai junto.
        if (isSpeleothemExtension(type, ID)) {
            const base = speleothemPartnerCell(type, 0, y, 0, ID);
            if (base.y < 0 || base.y >= WORLD_HEIGHT) return false;
            return chunk.data[idx(lx, base.y, lz)] === base.partner;
        }
        const supportY = type === ID.STALACTITE ? y + 1 : y - 1;
        if (supportY < 0 || supportY >= WORLD_HEIGHT) return false;
        const support = chunk.data[idx(lx, supportY, lz)];
        if (support === 0) return false;
        if (isGlowMushroom(type, ID)) return supportsGlowMushroom(support, ID);
        return BLOCKS[support]?.solid !== false;
    }

    /**
     * Uma instância de decoração de caverna no lote instanciado.
     *
     * Os espeleotemas têm **seis** templates (três portes de estalactite, três de
     * estalagmite) e cada um é um `InstancedMesh` próprio: um draw call por porte
     * e por lote de 4×4 chunks, com rotação Y discreta (0/90/180/270°) e
     * micro-escala sortidas da mesma seed que o gerador usou — então o que se vê
     * tem exatamente a altura que foi descontada do pé-direito.
     *
     * A estalactite já vem pendurada na própria geometria (o espaço local dela tem
     * `y = 0` no teto), então nenhuma instância gira em X.
     *
     * `instanceColor` empacota a luz como o capim faz: R = céu/15, G = luz de
     * bloco/15. A diferença está em **como** esses níveis são obtidos: para o
     * cogumelo, uma célula só; para a formação, a média de canto ponderada das
     * células que ela ocupa (`speleothemLightFor`) — o mesmo número que o mesher
     * dá à pedra vizinha. Na caverna o céu é zero e quem segura a visibilidade é
     * a tocha; sem nenhuma fonte, os dois canais zeram e a formação some na mesma
     * escuridão da parede ao lado.
     */
    addCaveFeatureInstance(chunk, lx, y, lz, type, batchX, batchZ) {
        const assets = this.caveFeatureAssets;
        if (!assets || !this.decorations) return null;
        const wx = chunk.cx * CHUNK_SIZE + lx, wz = chunk.cz * CHUNK_SIZE + lz;
        const cell = idx(lx, y, lz);
        const seed = this.caveSeed;
        const lightOf = (cells) => {
            let sky = 0, block = 0;
            for (const index of cells) {
                const cellSky = chunk.skyLight?.[index] ?? 0;
                const cellBlock = chunk.blockLight?.[index] ?? 0;
                if (cellSky > sky) sky = cellSky;
                if (cellBlock > block) block = cellBlock;
            }
            return packInstanceLight(sky, block, this.decorationLightScratch ??= [0, 0, 1]);
        };
        const mushroomVariant = glowMushroomVariantOfBlock(type);
        if (mushroomVariant >= 0) {
            // A cor é a do **bloco** (o gerador já a escolheu pelo bolsão da
            // âncora), não um sorteio novo por célula: um aglomerado de 3 sai
            // todo vermelho ou todo azul, como nasceu.
            const variant = mushroomVariant;
            // Aparência por coordenada (deslocamento, giro, escala e broto):
            // hash puro de `(x, y, z)` e da seed, para o aglomerado não parecer
            // carimbo. O broto é um lote próprio (a mesma cor, outra geometria).
            const look = glowMushroomPlacement(wx, y, wz, seed, variant);
            const budGeometry = look.bud ? assets.geometries.mushroomBud?.[variant] : null;
            const batch = `cave-mushroom-${variant}${budGeometry ? 'b' : ''}@${batchX},${batchZ}`;
            if (!this.decorations.hasType(batch)) {
                this.decorations.registerType(batch, budGeometry ?? assets.geometries.mushroom[variant],
                    assets.materials.mushroom[variant], { maxCapacity: 256 });
            }
            const id = this.decorations.addInstance(batch, [wx + 0.5 + look.dx, y, wz + 0.5 + look.dz],
                [0, look.rotation, 0], look.scale, lightOf([cell]));
            return { type: batch, id, lightCells: [cell] };
        }

        const hanging = type === ID.STALACTITE;
        const roll = this.speleothemRollFor(chunk, lx, y, lz, type, hanging);
        if (!roll) return null;
        const batch = speleothemBatchKey(roll.template, batchX, batchZ);
        if (!this.decorations.hasType(batch)) {
            this.decorations.registerType(batch, assets.geometries.speleothem.get(roll.template.key),
                assets.materials.speleothem, { maxCapacity: 256 });
        }
        // Células que a formação ocupa: a base e, quando ela tem mais de um bloco
        // de altura, a continuação do par. As duas contam para a luz.
        const lightCells = [cell];
        for (const level of roll.levels) {
            const index = idx(lx, level, lz);
            if (index !== cell) lightCells.push(index);
        }
        // `lightLevels`/`lightWeights` são a amostragem ponderada: o porte colunar
        // atravessa duas células e cada uma vota pela altura que a formação tem
        // dentro dela. `wx`/`wz` vão junto para o relight não precisar desfazer o
        // índice da célula.
        const lightLevels = roll.levels;
        const lightWeights = speleothemCellWeights(roll);
        const id = this.decorations.addInstance(batch, [wx + 0.5, y, wz + 0.5],
            [0, roll.quadrant * Math.PI * 0.5, 0], roll.scale,
            this.speleothemLightFor(chunk, wx, wz, lightLevels, lightWeights));
        return { type: batch, id, lightCells, lightLevels, lightWeights, wx, wz };
    }

    /**
     * Recupera o sorteio que o gerador fez para esta formação.
     *
     * O worker devolve só `chunk.data`, então o porte não viaja: ele é
     * **reconstituído** aqui com as mesmas funções puras e os mesmos hashes de
     * `placeSpeleothems`, a partir da corrida de ar em volta da célula
     * (`speleothemRunBounds`). Caverna intacta dá o mesmo template, a mesma
     * rotação e a mesma escala — bit a bit.
     *
     * Se o jogador construiu dentro da corrida e o pé-direito encolheu, o porte
     * rebaixa; o que não pode acontecer é a malha discordar das células que o
     * mundo guarda, então o número de células vem do mundo e o porte é ajustado a
     * ele (`levels`).
     */
    speleothemRollFor(chunk, lx, y, lz, type, hanging) {
        const kind = hanging ? 'stalactite' : 'stalagmite';
        const wx = chunk.cx * CHUNK_SIZE + lx, wz = chunk.cz * CHUNK_SIZE + lz;
        const cellAt = (level) => (level < 0 || level >= WORLD_HEIGHT ? -1 : chunk.data[idx(lx, level, lz)]);
        const run = speleothemRunBounds(cellAt, y, ID, {
            ceilLimit: WORLD_HEIGHT - 1,
            alsoFree: (cellType) => isGlowMushroom(cellType, ID),
        });
        // A continuação do par existe no mundo? É ela quem fecha o porte.
        const partnerY = y + speleothemGrowthDirection(type, ID);
        const extensao = hanging ? ID.STALACTITE_TIP : ID.STALAGMITE_TOP;
        const temPar = partnerY >= 0 && partnerY < WORLD_HEIGHT && cellAt(partnerY) === extensao;
        const roll = speleothemRollFromRun(kind, wx, y, wz, this.caveSeed, run.headroom, { hasExtension: temPar });
        const levels = [y];
        if (roll.cells > 1 && temPar) levels.push(partnerY);
        return { ...roll, levels };
    }

    /**
     * Reilumina as decorações de um chunk **no lugar**.
     *
     * Entra em ação sempre que a luz da região muda (tocha colocada ou quebrada,
     * cogumelo plantado, chunk reiluminado pelo céu): cada instância relê
     * `skyLight`/`blockLight` das células que ocupa e recebe a cor nova. Não
     * remove nem recria nada — são três floats por instância, e o custo some
     * quando o chunk não tem decoração.
     *
     * Capim e cogumelo ocupam uma célula: o nível dela basta. Espeleotema ocupa
     * até duas e tem volume, então refaz a média de canto ponderada — senão uma
     * tocha acesa a três blocos atualizaria a pedra vizinha e deixaria a formação
     * com a luz antiga, que é como nasce um degrau de brilho na junção.
     */
    refreshDecorationLight(chunk) {
        if (!this.decorations) return 0;
        const entries = this.decorationsByChunk.get(chunkKey(chunk.cx, chunk.cz));
        if (!entries?.length) return 0;
        const scratch = this.decorationLightScratch ??= [0, 0, 1];
        let updated = 0;
        for (const entry of entries) {
            if (entry.lightLevels?.length) {
                this.speleothemLightFor(chunk, entry.wx, entry.wz, entry.lightLevels, entry.lightWeights, scratch);
            } else {
                const cells = entry.lightCells;
                if (!cells?.length) continue;
                let sky = 0, block = 0;
                for (const index of cells) {
                    const cellSky = chunk.skyLight?.[index] ?? 0;
                    const cellBlock = chunk.blockLight?.[index] ?? 0;
                    if (cellSky > sky) sky = cellSky;
                    if (cellBlock > block) block = cellBlock;
                }
                packInstanceLight(sky, block, scratch);
            }
            if (this.decorations.updateInstanceColor(entry.type, entry.id, scratch)) updated++;
        }
        return updated;
    }

    /**
     * A luz de uma formação, amostrada **como o mesher amostra a de um vértice**.
     *
     * Para cada célula ocupada, lê os quatro vizinhos do plano horizontal (célula,
     * dois lados e diagonal) e faz a mesma `averageCornerLight` do terreno; as
     * células entram com o peso da altura que a formação tem dentro de cada uma.
     * O resultado passa por `packInstanceLight` e cai no `instanceColor`.
     *
     * Três detalhes que importam para a junção com a pedra:
     *  • a amostragem cruza a divisa de chunk (`getChunk` do vizinho), porque uma
     *    formação encostada na borda tem metade dos vizinhos do outro lado; o chunk
     *    dono entra por parâmetro — na primeira passada de decoração ele ainda pode
     *    não estar no mapa de chunks;
     *  • chunk ainda não carregado devolve `null` e a amostra repete o centro —
     *    contar zero afundaria a formação no escuro só por estar na borda;
     *  • um único objeto de trabalho e um único vizinho memoizado por chamada: são
     *    até oito amostras por instância e o relight roda para o chunk inteiro.
     */
    speleothemLightFor(chunk, wx, wz, levels, weights, out = this.decorationLightScratch ??= [0, 0, 1]) {
        const sample = this.decorationSampleScratch ??= { sky: 0, block: 0, occlusion: 0, tint: { r: 1, g: 1, b: 1, strength: 0 } };
        const memo = this.decorationChunkMemo ??= { key: null, chunk: null };
        const read = (x, y, z) => {
            if (y < 0 || y >= WORLD_HEIGHT) return null;
            const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
            let owner;
            if (cx === chunk.cx && cz === chunk.cz) owner = chunk;
            else {
                const key = cx * 1e6 + cz;
                if (memo.key === key) owner = memo.chunk;
                else {
                    owner = this.getChunk(cx, cz) ?? null;
                    memo.key = key;
                    memo.chunk = owner;
                }
                if (!owner) return null;
            }
            const index = idx(x - owner.cx * CHUNK_SIZE, y, z - owner.cz * CHUNK_SIZE);
            sample.sky = owner.skyLight?.[index] ?? 0;
            sample.block = owner.blockLight?.[index] ?? 0;
            sample.occlusion = voxelOcclusionWeight(BLOCKS[owner.data[index]]);
            const colors=owner.blockLightColor, base=index*3;
            const r=colors?.[base]??0,g=colors?.[base+1]??0,b=colors?.[base+2]??0,peak=Math.max(r,g,b);
            if(peak>0&&sample.block>0){sample.tint.r=r/peak;sample.tint.g=g/peak;sample.tint.b=b/peak;sample.tint.strength=(peak-Math.min(r,g,b))/peak;}else sample.tint.strength=0;
            return sample;
        };
        const average = averageSpeleothemLight({ read, x: wx, z: wz, levels, weights });
        return packInstanceLight(average.sky, average.block, out, average.hue ? {r:average.hue[0],g:average.hue[1],b:average.hue[2],strength:average.hueStrength} : null);
    }

    /** Luz do céu numa célula do mundo (0 se o chunk não está carregado). */
    skyLightAt(x, y, z) {
        if (y < 0 || y >= WORLD_HEIGHT) return 0;
        const chunk = this.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
        if (!chunk) return 0;
        return chunk.skyLight[idx(x - chunk.cx * CHUNK_SIZE, y, z - chunk.cz * CHUNK_SIZE)];
    }

    rebuildGenQueue(pcx, pcz) {
        const R = RENDER_DISTANCE + 1;
        const list = [];
        for (let dx = -R; dx <= R; dx++) {
            for (let dz = -R; dz <= R; dz++) {
                const cx = pcx + dx, cz = pcz + dz;
                if (!this.getChunk(cx, cz) && !this.pendingChunkKeys.has(chunkKey(cx, cz))) list.push({ cx, cz, d: dx * dx + dz * dz });
            }
        }
        list.sort((a, b) => a.d - b.d);
        this.genQueue = list;
    }

    unloadFar(pcx, pcz) {
        for (const [key, c] of this.chunks) {
            if (Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)) > RENDER_DISTANCE + 2) {
                if (this.gravity?._falling.some(b => floorDiv(b.x, CHUNK_SIZE) === c.cx && floorDiv(b.z, CHUNK_SIZE) === c.cz)) this.gravity.settleForSave(this);
                if (c.torchModels) this.placedTorches.remove(c);
                if (c.mesh) {
                    this.scene.remove(c.mesh);
                    c.mesh.geometry.dispose();
                    c.mesh=null;
                }
                for (const { type, id } of this.decorationsByChunk.get(key) ?? []) {
                    this.decorations?.removeInstance(type, id);
                    if (this.decorations?.getCount(type) === 0) this.decorations.unregisterType(type);
                }
                this.decorationsByChunk.delete(key);
                this.blockedDirtySize = -1;
                this.dirty.delete(c);
                this.finishGranularHandoffs(c,Infinity,false);
                this.lightDirty.delete(c);
                this.lightSourceChunks.delete(key);
                if (this.lastChunk === c) this.lastChunk = null;
                if(this.chunkLookup?.[(c.cx&1)+((c.cz&1)<<1)]===c)this.chunkLookup[(c.cx&1)+((c.cz&1)<<1)]=null;
                if(this.urgentMesh===c)this.urgentMesh=null;
                this.meshSelector?.invalidate();
                this.chunks.delete(key);
                this.meshQueue?.cancelChunk(c);
                this.rain?.ceilings.invalidateChunk(c.cx, c.cz);
                this.sightRevision++;
                for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
                    if (dx === 0 && dz === 0) continue;
                    const neighbor = this.getChunk(c.cx + dx, c.cz + dz);
                    if (neighbor) {
                        this.lightDirty.add(neighbor);
                        this.markChunkDirty(neighbor);
                    }
                }
            }
        }
    }

    hasAllNeighbors(c) {
        return this.getChunk(c.cx + 1, c.cz) && this.getChunk(c.cx - 1, c.cz) &&
               this.getChunk(c.cx, c.cz + 1) && this.getChunk(c.cx, c.cz - 1);
    }

    meshEligible(c,pcx,pcz) {
        if(c.meshPriority>=2)return true;
        const distance=Math.max(Math.abs(c.cx-pcx),Math.abs(c.cz-pcz));
        const existingPriority=c.meshPriority>=1&&c.mesh;
        return (distance<=RENDER_DISTANCE||existingPriority)&&(existingPriority||this.hasAllNeighbors(c));
    }
    update(px, pz, budgets, dt = 0) {
        if (this.gravity && !onlineGuest) this.gravity.update(this, dt);
        const unlimited = budgets?.gen === Infinity;
        const t0 = performance.now();
        const genDeadline = t0 + FRAME_BUDGET_MS * 0.45;
        const torchTime = t0 * 0.001;
        const flickerMaterials=this.flickerMaterials??=[this.chunkMaterial,this.cutoutMaterial,this.itemCutoutMaterial];
        updateWorldLightingEffects(null, flickerMaterials, torchTime);
        // A mesma cintilação das tochas nos espeleotemas: um uniform por quadro,
        // nenhuma alocação e nenhum draw call extra.
        updateSpeleothemLighting(this.caveFeatureAssets?.materials?.speleothem, torchTime);
        const pcx = floorDiv(px, CHUNK_SIZE), pcz = floorDiv(pz, CHUNK_SIZE);

        if (pcx !== this.lastPcx || pcz !== this.lastPcz) {
            this.lastPcx = pcx; this.lastPcz = pcz;
            this.blockedDirtySize = -1;this.meshSelector?.invalidate();
            this.rebuildGenQueue(pcx, pcz);
            this.unloadFar(pcx, pcz);
        }

        let genCount = 0;
        while (this.genQueue.length && (unlimited || genCount === 0 || performance.now() < genDeadline)) {
            const c = this.genQueue.shift();
            if (!this.getChunk(c.cx, c.cz) && !this.pendingChunkKeys.has(chunkKey(c.cx, c.cz))) { this.generateChunk(c.cx, c.cz); genCount++; }
        }
        this.frameGen = genCount; this.frameMesh = 0;
        // Agrupa alterações do mesmo chunk e limita o custo da propagação por quadro.
        let lightCount = 0;
        this.lastLightMs = 0;
        // Edições emissivas recebem o orçamento primeiro; não esperam geração.
        for (const [key,cell] of this.localLightDirty) {
            this.localLightDirty.delete(key);
            const lightStart=performance.now();
            this.rebuildLocalLight(cell);
            this.lastLightMs+=performance.now()-lightStart;
            if(++lightCount>=1&&!unlimited)break;
        }
        for (const chunk of this.lightDirty) {
            if(lightCount>=1&&!unlimited)break;
            this.lightDirty.delete(chunk);
            const lightStart = performance.now();
            this.rebuildSkyLight(chunk);
            this.lastLightMs += performance.now() - lightStart;
            if (++lightCount >= 1 && !unlimited) break;
        }

        const meshStart=performance.now();
        const budget=this.meshBudget??=createMeshFrameBudget();
        budget.begin(unlimited);
        const urgent=this.urgentMesh;
        this.urgentMesh=null;
        // Worker disponível: interação segue a prioridade alta, não o CPU local.
        // A exceção síncrona de uma edição existe apenas no fallback.
        if(!this.meshQueue?.available&&urgent&&this.dirty.has(urgent)&&budget.takeUrgent()){
            this.meshChunk(urgent);this.frameMesh++;
            this.meshSelector?.invalidate();
        }
        if(this.meshQueue?.available){
            const uploaded=this.meshQueue.drain(pcx,pcz,MAX_MESH_UPLOADS_PER_FRAME,
                Math.min(MESH_UPLOAD_BUDGET_MS,budget.remaining),this.meshVisible);
            this.frameMesh+=uploaded;budget.consume(uploaded);
            // Slots de CPU independentes do teto de uploads.
            this.meshQueue.pump(pcx,pcz,budget.deadline,this.meshVisible);
        }
        if(!this.meshQueue?.available&&this.dirty.size&&this.dirty.size!==this.blockedDirtySize){
            const selector=this.meshSelector??=createDirtyMeshSelector(this.dirty,(c,x,z)=>this.meshEligible(c,x,z),this.meshVisible);
            while(this.dirty.size&&budget.canStart()){
                const c=selector.next(pcx,pcz,budget.deadline);
                if(!c){if(selector.exhausted)this.blockedDirtySize=this.dirty.size;break;}
                if(!budget.canStart())break;
                this.meshChunk(c);this.frameMesh++;
                selector.invalidate();budget.consume();
            }
        }
        this.lastMeshMs=performance.now()-meshStart;
        this.meshPending=this.dirty.size+(this.meshQueue?.pending??0);
    }
}

// =====================================================================
// 5A. CRIATURAS PASSIVAS — Mofim (e ovelha, logo abaixo)
// =====================================================================
// A lógica do bicho vive em world-creature.js / world-sheep.js; a ligação com
// o jogo (áudio, catálogo, qualidade, vento, spân de item) concentra-se em
// src/entities/. O estado mutável do jogo entra por getters, sem dependência
// circular.
const CreatureSystem = createCreatureSystem({
    THREE, ID, BLOCKS, CHUNK_SIZE, floorDiv, hash2,
    audio, spawnItemEntity,
    getParticlesSetting: () => GAME_SETTINGS.particles,
    getGfxMode: () => gfx.mode,
    getWind: () => ({
        x: windDirection.x,
        z: windDirection.z,
        level: windState.level,
        time: windState.time,
    }),
});

// =====================================================================
// 5A-2. CRIATURAS DE DIA — Ovelha
// =====================================================================
// Modelo, nascimento no pasto e passeio vivem em world-sheep.js; a ligação com
// o jogo (balido, morte com lã/carne) concentra-se em src/entities/.
const SheepSystem = createSheepSystem({
    THREE, ID, BLOCKS, CHUNK_SIZE, floorDiv, hash2,
    audio, spawnItemEntity,
    getParticlesSetting: () => GAME_SETTINGS.particles,
    getGfxMode: () => gfx.mode,
    getCreatureDust: () => creatureSystem?.dust,
});

// =====================================================================
// 5B. INVENTÁRIO E FERRAMENTAS
// =====================================================================
function damageTool(slotIndex, amount = 1) {
    if (isCreative()) return;
    const result = damageToolStack(inventory.slots[slotIndex], amount);
    if (!result) return;
    if (result.broken) {
        inventory.slots[slotIndex] = null;
        showToast(`${result.name} quebrou!`);
    }
    updateHotbarUI();
}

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

const setSaveIndicator = createWorldSaveIndicator(
    document.getElementById('save-indicator'),
    document.getElementById('save-indicator-text'),
);

const furnaces = new Map();
// Vazio compartilhado: com Partículas desligadas a fumaça dos fornos recebe
// este mapa — os que já estão no ar terminam sozinhos, nenhum novo nasce.
const NO_FURNACES = new Map();
let station = null;
let furnaceDirty = false;

// Fornos em chunks carregados são simulados; os que ficaram para trás ficam
// congelados (combustível e preparo param), como no Minecraft. Assim o custo
// por quadro acompanha o que está perto do jogador, não o total do save.
function updateFurnaces(dt) {
    for (const [key, f] of furnaces) {
        const coords = furnaceChunk(f, key, CHUNK_SIZE);
        const chunk = coords ? world?.getChunk(coords.cx, coords.cz) : null;
        if (!chunk) continue;

        if (onlineGuest) continue;
        const { changed, litChanged, smelted } = stepFurnace(f, dt);
        if (changed && online?.host && station?.furnace === f && performance.now() >= nextFurnaceSyncAt) {
            nextFurnaceSyncAt = performance.now() + 250;
            publishLocalContainer('furnace', [...furnaces].find(([, value]) => value === f)?.[0]);
        }
        if (changed && station && station.furnace === f) furnaceDirty = true;
        if (litChanged || smelted) {
            const sound = furnaceSoundFor({
                lit: f.burn > 0,
                litChanged,
                smelted,
                distance: furnaceDistance(key, player.pos),
            });
            if (sound) audio.play(sound.name, { gainScale: sound.gainScale });
        }
        if (litChanged) {
            world.refreshLightSourceChunk(chunk.cx, chunk.cz, chunk);
            const [x,y,z]=key.split(',').map(Number);
            world.queueLocalLight(x,y,z);
            world.markChunkDirty(chunk,1);
        }
    }
}

function updateFurnaceBars() {
    const f = station && station.furnace;
    if (!f) return;
    document.getElementById('fur-flame').style.width = (f.burnMax ? f.burn / f.burnMax * 100 : 0) + '%';
    const rec = f.inv.slots[0] && SMELT[f.inv.slots[0].id];
    document.getElementById('fur-prog').style.width = (rec ? Math.min(1, f.cook / rec.time) * 100 : 0) + '%';
}

function spillFurnace(x, y, z) {
    const key = `${x},${y},${z}`, f = furnaces.get(key);
    if (!f) return;
    for (const s of f.inv.slots) if (s) {
        spawnItemEntity(s.id, s.count, new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5),
            new THREE.Vector3((Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2), 0.5, s.damage || 0);
    }
    furnaces.delete(key);
}

const chests = new Map();
let applyingOnlineContainer = false;
let nextFurnaceSyncAt = 0;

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

function applyOnlineContainer(packet) {
    if (!online || packet.type === 'chest' && world.getBlock(packet.x, packet.y, packet.z) !== ID.CHEST ||
        packet.type === 'furnace' && world.getBlock(packet.x, packet.y, packet.z) !== ID.FURNACE) return;
    const key = `${packet.x},${packet.y},${packet.z}`;
    let container = packet.type === 'chest' ? chests.get(key) : furnaces.get(key);
    if (!container) {
        container = packet.type === 'chest' ? { inv: new Inventory(27) }
            : { inv: new Inventory(3), burn: 0, burnMax: 0, cook: 0 };
        (packet.type === 'chest' ? chests : furnaces).set(key, container);
    }
    applyingOnlineContainer = true;
    try {
        container.inv.slots.splice(0, container.inv.slots.length,
            ...packet.slots.map(stack => stack ? { ...stack } : null));
        if (packet.type === 'furnace') {
            container.burn = packet.burn;
            container.burnMax = packet.burnMax;
            container.cook = packet.cook;
            furnaceDirty = true;
        }
        if (station && (packet.type === 'chest' && station.chest === container ||
            packet.type === 'furnace' && station.furnace === container)) renderInventory();
    } finally { applyingOnlineContainer = false; }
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

function spillChest(x, y, z) {
    const key = `${x},${y},${z}`, c = chests.get(key);
    setChestOpen(key, false);
    if (!c) return;
    for (const st of c.inv.slots) if (st) {
        spawnItemEntity(st.id, st.count, new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5),
            new THREE.Vector3((Math.random() - 0.5) * 3, 3 + Math.random() * 2, (Math.random() - 0.5) * 3), 0.5, st.damage || 0);
    }
    chests.delete(key);
}

function openStation(type, hit) {
    if (type === 'crafting') { openInventory({ type }); return; }
    if (type === 'chest') {
        const ckey = `${hit.x},${hit.y},${hit.z}`;
        let c = chests.get(ckey);
        if (!c) { c = { inv: new Inventory(27) }; chests.set(ckey, c); }
        setChestOpen(ckey, true);
        openInventory({ type, chest: c, chestKey: ckey });
        return;
    }
    const key = `${hit.x},${hit.y},${hit.z}`;
    let f = furnaces.get(key);
    if (!f) { f = { inv: new Inventory(3), burn: 0, burnMax: 0, cook: 0 }; furnaces.set(key, f); }
    openInventory({ type, furnace: f, furnaceKey: key });
}

function otherDoorHalf(x, y, z, type) {
    const part = woodDoorPart(type);
    if (!part) return null;
    return { x, y: y + (part.half === 'bottom' ? 1 : -1), z, part };
}

// A outra metade da cama. Quebrar qualquer uma das duas derruba o par e
// devolve **uma** cama — o mesmo contrato da porta.
function otherBedHalf(x, y, z, type) {
    const part = bedPart(type);
    if (!part) return null;
    const { x: ox, z: oz } = bedOtherCell(x, z, part, world.getBlockFacing(x, y, z));
    return { x: ox, y, z: oz, part };
}

/** As células da cama a partir de qualquer metade, ambas no mesmo `y`. */
function bedCellsAt(x, y, z, type) {
    const part = bedPart(type);
    if (!part) return null;
    const { foot, head } = bedCellsFrom(x, z, part, world.getBlockFacing(x, y, z));
    return [foot, head].map(cell => ({ x: cell.x, y, z: cell.z }));
}

/**
 * As células que a cama ocupa a partir de uma metade — uma ou duas.
 *
 * Vem daqui a remoção em par (quebrar uma metade derruba a outra) e a conta do
 * ponto de renascimento, que pode estar em qualquer das duas.
 */
function bedPair(x, y, z, type) {
    if (!isBedBlock(type)) return null;
    return bedCellsAt(x, y, z, type);
}

// O painel colide nos dois estados; se o jogador estiver onde o painel vai
// ficar, a porta não muda de estado para não prender ninguém dentro dela.
function doorWouldHitPlayer(x, y, z, type) {
    const box = world.doorCollisionBox(x, y, z, type);
    if (!box) return false;
    const p = player.pos;
    return boxOverlapsXZ(box, p.x - PLAYER_RADIUS, p.x + PLAYER_RADIUS, p.z - PLAYER_RADIUS, p.z + PLAYER_RADIUS)
        && p.y < y + 1 && p.y + player.height > y;
}

function toggleWoodDoor(hit) {
    const type = world.getBlock(hit.x, hit.y, hit.z);
    const part = woodDoorPart(type);
    if (!part) return false;
    const open = !part.open;
    const halves = [{ x: hit.x, y: hit.y, z: hit.z, part }, otherDoorHalf(hit.x, hit.y, hit.z, type)];
    const targetType = woodDoorType('bottom', open);
    if (halves.some(half => half && doorWouldHitPlayer(half.x, half.y, half.z, targetType))) {
        showToast(open ? 'Saia do vão da porta para abri-la' : 'Saia do vão da porta para fechá-la');
        return false;
    }
    for (const half of halves) {
        if (!half) continue;
        const current = world.getBlock(half.x, half.y, half.z);
        const currentPart = woodDoorPart(current);
        if (!currentPart) continue;
        world.setBlock(half.x, half.y, half.z, woodDoorType(currentPart.half, open));
    }
    // Só chega aqui se a porta realmente mudou de estado (as recusas saem antes).
    audio.play(open ? 'door-open' : 'door-close', { rate: stepPitch() });
    if(!isCreative())alertZombieBySound(zombiePopulation,hit.x+.5,hit.y+.5,hit.z+.5,'door');
    startPunch(handAnim);
    return true;
}

// Coloca as duas metades da porta (base + topo) de uma vez. A base precisa de
// apoio sólido e as duas células devem estar livres.
function placeWoodDoor(px, py, pz, facing) {
    const topY = py + 1;
    if (py <= 0 || topY >= WORLD_HEIGHT) return false;
    const supportType = world.getBlock(px, py - 1, pz);
    if (!(BLOCKS[supportType]?.solid ?? false) || BLOCKS[supportType]?.render === 'door') return false;
    const topType = world.getBlock(px, topY, pz);
    if (topType !== 0 && BLOCKS[topType]?.solid !== false) return false;
    if (intersectsPlayer(px, py, pz) || intersectsPlayer(px, topY, pz)) return false;
    if (!world.setBlock(px, py, pz, ID.WOOD_DOOR_BOTTOM, facing)) return false;
    if (!world.setBlock(px, topY, pz, ID.WOOD_DOOR_TOP, facing)) {
        world.setBlock(px, py, pz, 0);
        return false;
    }
    return true;
}

// A cama: duas células lado a lado, cada uma com a sua metade e a mesma
// direção. A célula clicada recebe os pés; a cabeceira vai para o lado oposto ao
// jogador. Se lá estiver ocupado, a cama vira (a cabeceira passa para o lado do
// jogador), como no jogo original — e se nenhum dos dois lados couber, não
// coloca nada.
function bedCellFree(x, y, z) {
    if (y < 0 || y >= WORLD_HEIGHT) return false;
    const type = world.getBlock(x, y, z);
    if (type !== 0 && BLOCKS[type]?.solid !== false) return false;
    return supportsBed(world.getBlock(x, y - 1, z));
}

function placeBed(px, py, pz, facing, footType = ID.BED_FOOT) {
    // A cor sai do item: o bloco dos pés diz de que cama ele é, e a cabeceira é
    // a metade do mesmo par. Sem isso uma cama preta viraria branca ao colocar.
    const headType = bedTypeForPart('head', bedColor(footType));
    const oposta = { north: 'south', south: 'north', east: 'west', west: 'east' }[facing] ?? 'north';
    for (const dir of [facing, oposta]) {
        const { head } = bedCells(px, pz, dir);
        if (!bedCellFree(px, py, pz) || !bedCellFree(head.x, py, head.z)) continue;
        if (intersectsPlayer(px, py, pz) || intersectsPlayer(head.x, py, head.z)) return false;
        if (!world.setBlock(px, py, pz, footType, dir)) return false;
        if (!world.setBlock(head.x, py, head.z, headType, dir)) {
            world.setBlock(px, py, pz, 0);
            return false;
        }
        return true;
    }
    return false;
}

// waterImmersionAt é importado de ../world/world-water.js (extraído do game.js
// para o fatiamento do subsistema de água). A WaterSystem entra por parâmetro.

// buildCubeGeo, buildSpriteGeo e buildHeldBedGeo são desempenados pelo mesher
// de `src/world/world-mesher.js` (const `mesher`).

const spriteMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

const ITEM_SIZE = 0.28;
const itemEntities = [];
const itemGeometryCache = {};
let onlineDropSequence = 0;
const pendingDropPickups = new Set();

const _pickupCenter = new THREE.Vector3();
const _pickupRay = new THREE.Vector3();

function getItemGeometry(itemId) {
    if (itemGeometryCache[itemId]) return itemGeometryCache[itemId];
    const item = ITEMS[itemId];
    const block = item.block != null ? BLOCKS[item.block] : null;
    const geo = itemRenderMode(item) === 'sprite'
        ? buildSpriteGeo(spritePixels(item.sprite.kind, item.sprite.mat), ITEM_SIZE * 1.6 / 16, ITEM_SIZE * 0.25)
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
            (block?.render === 'instanced' ? tallGrassMaterial :
                (block?.render === 'cutout' ? world.itemCutoutMaterial :
                    (block?.render === 'liquid' ? world.water.material : world.material)));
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

function removeItemEntity(i) {
    if (itemEntities[i].dropId) pendingDropPickups.delete(itemEntities[i].dropId);
    scene.remove(itemEntities[i].mesh);
    itemEntities.splice(i, 1);
}

// Sombras de contato: blobs escuros no chão sob as criaturas terrestres
// e sob o jogador em terceira pessoa. O Mofim flutua e não toca o chão,
// então não ganha blob; o jogador mergulhado também não (a água cobre).
const CONTACT_SHADOW_MAX=16;
const shadowTargets=Array.from({length:CONTACT_SHADOW_MAX},()=>({x:0,y:0,z:0,radius:0,opacity:0}));
let shadowTargetCount=0;
function addShadowTarget(x,y,z,radius,opacity){
    if(shadowTargetCount>=CONTACT_SHADOW_MAX)return;
    const target=shadowTargets[shadowTargetCount++];
    target.x=x;target.y=y;target.z=z;target.radius=radius;target.opacity=opacity;
}
function updateContactShadows() {
    if(!contactShadows)return;
    shadowTargetCount=0;
    if(cameraView!=='first'&&!sleep.active&&!world.water.headInWater)
        addShadowTarget(player.pos.x,player.pos.y,player.pos.z,0.85,0.45);
    if(sheepSystem)for(const e of sheepSystem.entities){
        if(!e.dying)addShadowTarget(e.x,e.y,e.z,0.75*(e.sizeScale??1),0.4);
    }
    if(zombiePopulation)for(const z of zombiePopulation.entities){
        if(!z.state.dying)addShadowTarget(z.state.x,z.state.y,z.state.z,0.8,0.42);
    }
    contactShadows.update(shadowTargets,shadowTargetCount);
}

const sampledObjectLight={sky:0,block:0,hue:null,hueStrength:0};
const voxelLightCell={sky:0,block:0,hue:null,hueStrength:0};
const voxelLightHue=[1,1,1];
function readObjectLight(x,y,z) {
    if(y<0)return null;
    if(y>=WORLD_HEIGHT){voxelLightCell.sky=15;voxelLightCell.block=0;voxelLightCell.hue=null;voxelLightCell.hueStrength=0;return voxelLightCell;}
    const chunk=world.getChunk(floorDiv(x,CHUNK_SIZE),floorDiv(z,CHUNK_SIZE));
    if(!chunk)return null;
    const i=idx(x-chunk.cx*CHUNK_SIZE,y,z-chunk.cz*CHUNK_SIZE);
    voxelLightCell.sky=chunk.skyLight[i];voxelLightCell.block=chunk.blockLight[i];
    // Matiz da luz artificial (Etapa 2): três canais 0..1 e a força, no mesmo
    // objeto reutilizado. Sem cogumelo na célula os campos são nulos/zero — o
    // consumidor cai no âmbar de sempre sem alocar nada.
    const cor = chunk.blockLightColor;
    if (cor && chunk.blockLight[i] > 0) {
        const base = i * 3, r = cor[base], g = cor[base + 1], b = cor[base + 2];
        if (r || g || b) {
            const peak = Math.max(r, g, b) || 1;
            voxelLightHue[0] = r / peak; voxelLightHue[1] = g / peak; voxelLightHue[2] = b / peak;
            voxelLightCell.hue = voxelLightHue;
            voxelLightCell.hueStrength = (peak - Math.min(r, g, b)) / peak;
        } else { voxelLightCell.hue = null; voxelLightCell.hueStrength = 0; }
    } else { voxelLightCell.hue = null; voxelLightCell.hueStrength = 0; }
    return voxelLightCell;
}
function lightWorldObject(root,x,y,z) {
    sampleVoxelLight(x,y,z,readObjectLight,sampledObjectLight);
    sampledObjectLight.sky*=daylightForObjects(worldSky.day);
    updateCreatureVoxelLighting(THREE,root,sampledObjectLight);
}
function updateCreatureLightsFromVoxels() {
    if(creatureSystem)for(const e of creatureSystem.entities)lightWorldObject(e.group,e.x,(e.visualY??e.y)+0.55,e.z);
    if(sheepSystem)for(const e of sheepSystem.entities)lightWorldObject(e.group,e.x,(e.visualY??e.y)+0.55,e.z);
    if(zombiePopulation)for(const z of zombiePopulation.entities){
        lightWorldObject(z.model.root,z.state.x,z.state.y+0.9,z.state.z);
    }
}

function updateItemEntities(dt) {
    const half = ITEM_SIZE / 2;
    _pickupCenter.set(player.pos.x, player.pos.y + 0.9, player.pos.z);

    for (let i = itemEntities.length - 1; i >= 0; i--) {
        const e = itemEntities[i];
        const loaded = !!world.getChunk(floorDiv(e.pos.x, CHUNK_SIZE), floorDiv(e.pos.z, CHUNK_SIZE));
        if (!loaded) {
            // Mantém qualquer drop enquanto o chunk está descarregado; o TTL pausa fora da área carregada.
            e.mesh.visible = false;
            continue;
        }
        e.mesh.visible = true;
        e.age += dt;
        if (e.age > e.ttl) { removeItemEntity(i); continue; }

        if (world.isSolidForPhysics(Math.floor(e.pos.x), Math.floor(e.pos.y), Math.floor(e.pos.z))) {
            e.pos.y = Math.floor(e.pos.y) + 1 + half;
        }

        const immersion = waterImmersionAt(world, e.pos.x, e.pos.y, e.pos.z, half, WaterSystem);
        e.vel.y = Math.max(e.vel.y - 22 * dt + 24 * immersion * dt, -30);
        const nx = e.pos.x + e.vel.x * dt;
        if (world.isSolidForPhysics(Math.floor(nx), Math.floor(e.pos.y), Math.floor(e.pos.z))) e.vel.x = 0; else e.pos.x = nx;
        const nz = e.pos.z + e.vel.z * dt;
        if (world.isSolidForPhysics(Math.floor(e.pos.x), Math.floor(e.pos.y), Math.floor(nz))) e.vel.z = 0; else e.pos.z = nz;
        const ny = e.pos.y + e.vel.y * dt;
        if (world.isSolidForPhysics(Math.floor(e.pos.x), Math.floor(ny - half), Math.floor(e.pos.z))) {
            if (e.vel.y < 0) { e.pos.y = Math.floor(ny - half) + 1 + half; e.onGround = true; }
            e.vel.y = 0;
        } else {
            e.pos.y = ny;
            e.onGround = false;
        }
        const friction = Math.min(1, (e.onGround ? 6 : 0.5) * dt);
        e.vel.x -= e.vel.x * friction;
        e.vel.z -= e.vel.z * friction;
        if (immersion > 0) {
            const waterDrag = Math.exp(-4.2 * immersion * dt);
            e.vel.x *= waterDrag;
            e.vel.z *= waterDrag;
            e.vel.y *= Math.exp(-1.2 * immersion * dt);
        }

        if (e.age >= e.delay && inventory.canAdd(e.id)) {
            const dx = _pickupCenter.x - e.pos.x, dy = _pickupCenter.y - e.pos.y, dz = _pickupCenter.z - e.pos.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            const d = Math.sqrt(d2);
            const blocked = d > 0.001 && raycastVoxels(
                e.pos,
                _pickupRay.set(dx / d, dy / d, dz / d),
                Math.max(0, d - 0.05),
                WORLD_RAYCAST_ACCESS
            );
            if (!blocked && d2 < 0.36) {
                if (onlineGuest) {
                    if (e.dropId && !pendingDropPickups.has(e.dropId)) {
                        pendingDropPickups.add(e.dropId);
                        online.send({ kind: 'drop:pickup', dropId: e.dropId });
                    }
                } else {
                    if (online && e.dropId && !online.state.collectDrop(e.dropId)) { removeItemEntity(i); continue; }
                    const originalCount = e.count;
                    const left = inventory.add(e.id, originalCount, 0, inventory.slots.length, e.damage);
                    updateHotbarUI();
                    if (online && e.dropId) {
                        online.send({ kind: 'drop:remove', dropId: e.dropId,
                            itemId: e.id, count: originalCount - left, damage: e.damage, collector: 'host' });
                        online.state.removeDrop(e.dropId);
                    }
                    if (left === 0) { removeItemEntity(i); continue; }
                    if (online) {
                        removeItemEntity(i);
                        spawnItemEntity(e.id, left, e.pos, e.vel, 0, e.damage);
                        continue;
                    }
                    e.count = left;
                }
            } else if (!blocked && d2 < 2.25) {
                e.pos.x += dx / d * 6 * dt; e.pos.y += dy / d * 6 * dt; e.pos.z += dz / d * 6 * dt;
                e.vel.set(0, 0, 0);
            }
        }

        const item = ITEMS[e.id];
        const dropHalfH = item.sprite?.kind === 'apple'
            ? DROP_APPLE_SCALE / 2
            : itemRenderMode(item) === 'sprite' ? (ITEM_SIZE * 1.6) / 2 : ITEM_SIZE / 2;
        e.mesh.position.set(e.pos.x, e.pos.y - half + dropHalfH + Math.sin(e.age * 3 + e.phase) * 0.04, e.pos.z);
        e.mesh.rotation.y = e.age * 1.5 + e.phase;
        lightWorldObject(e.mesh,e.mesh.position.x,e.mesh.position.y,e.mesh.position.z);
    }
}

function dropSelectedItem() {
    if (!playing()) return;
    const s = inventory.slots[selectedSlot];
    if (!s) return;
    const id = s.id, damage = s.damage || 0;
    inventory.removeOne(selectedSlot);
    camera.getWorldDirection(tmpDir);
    const pos = camera.position.clone().addScaledVector(tmpDir, 0.5);
    pos.y -= 0.2;
    const vel = tmpDir.clone().multiplyScalar(5);
    vel.y += 2;
    spawnItemEntity(id, 1, pos, vel, 1.5, damage);
    updateHotbarUI();
}

let blockCrack = null;

/**
 * Monta o decalque de rachadura da mineração.
 *
 * A arte (dez estágios assados uma vez) mora em `src/textures/crack-textures.js`
 * e a animação em `src/world/world-block-crack.js`; aqui entra só o que é do
 * jogo: a luz do voxel mirado, a orientação de cama/porta, o `roll` das
 * formações de caverna e as lascas de cada golpe.
 */
function createCrackAssets() {
    blockCrack = createBlockCrack({
        THREE,
        getScene: () => scene,
        readLight: (x, y, z, out) => sampleVoxelLight(x, y, z, readObjectLight, out),
        daylight: () => daylightForObjects(worldSky.day),
        blockFacing: (x, y, z) => world.getBlockFacing(x, y, z),
        speleothemRoll: (x, y, z, type) => speleothemRollForCrack(x, y, z, type),
    });
}

/**
 * O mesmo `roll` que o render das cavernas usa para instanciar a formação — o
 * decalque precisa da geometria **exata** do cone (template, micro-escala e vão
 * em Y), senão a rachadura flutua em volta da estalactite.
 */
function speleothemRollForCrack(x, y, z, type) {
    if (!isSpeleothemType(type, ID)) return null;
    let baseY = y, baseType = type;
    if (isSpeleothemExtension(type, ID)) {
        const partner = speleothemPartnerCell(type, x, y, z, ID);
        baseY = partner.y;
        baseType = partner.partner;
    }
    const chunk = world.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
    if (!chunk) return null;
    return {
        roll: world.speleothemRollFor(chunk, x - chunk.cx * CHUNK_SIZE, baseY, z - chunk.cz * CHUNK_SIZE,
            baseType, baseType === ID.STALACTITE),
        baseY,
    };
}

const mining = { active: false, x: 0, y: 0, z: 0, progress: 0, cooldown: 0 };
// Quando o braço deu o último golpe em bicho (segundos). É a cadência **do
// jogador**, e não de cada bicho: um swing, um golpe.
let lastAttackAt = -Infinity;

function resetMining() {
    mining.active = false;
    mining.progress = 0;
    blockCrack?.clear();
}

function breakBlock(x, y, z) {
    const type = world.getBlock(x, y, z);
    if (!type) return;
    const held = inventory.slots[selectedSlot];
    const harvest = canHarvest(type, held);
    const drop = type === ID.TALL_GRASS ? ID.WHEAT_SEEDS : BLOCKS[type].drop;
    const dropChance = type === ID.TALL_GRASS ? 0.12 : (BLOCKS[type].dropChance ?? 1);
    if (type === ID.FURNACE) {
        if (onlineGuest) furnaces.delete(`${x},${y},${z}`);
        else spillFurnace(x, y, z);
    }
    if (type === ID.CHEST) {
        if (onlineGuest) { setChestOpen(`${x},${y},${z}`, false); chests.delete(`${x},${y},${z}`); }
        else spillChest(x, y, z);
    }
    const doorHalf = otherDoorHalf(x, y, z, type);
    if (doorHalf && woodDoorPart(world.getBlock(doorHalf.x, doorHalf.y, doorHalf.z))) {
        world.setBlock(doorHalf.x, doorHalf.y, doorHalf.z, 0);
    }
    // Espeleotema alto: a formação ocupa duas células (base + continuação) e as
    // duas caem juntas, o mesmo contrato da porta e da cama. A célula quebrada sai
    // pelo caminho normal logo abaixo (com água, partículas e som); aqui só a
    // outra metade, e só se ela ainda for parte do par.
    const speleoHalf = speleothemPartnerCell(type, x, y, z, ID);
    if (speleoHalf && world.getBlock(speleoHalf.x, speleoHalf.y, speleoHalf.z) === speleoHalf.partner) {
        world.setBlock(speleoHalf.x, speleoHalf.y, speleoHalf.z, 0);
    }
    // Cama: quebrar uma metade leva a outra junto (e cai uma cama só, porque o
    // `drop` das duas metades é o item da cama). O ponto de renascimento é
    // conferido **antes** de derrubar a outra metade — a célula salva é sempre a
    // dos pés, então quebrar a cabeceira apagava o apoio antes da conferência e
    // o renascimento continuava apontando para uma cama que não existia mais.
    const bedHalves = bedPair(x, y, z, type);
    if (bedHalves) {
        const eraSpawn = bedHoldsSpawn(bedHalves);
        for (const metade of bedHalves) {
            // A célula quebrada sai depois, pelo caminho normal (com água e
            // partículas); aqui só a **outra** metade, e só se ainda for cama.
            if (metade.x === x && metade.y === y && metade.z === z) continue;
            if (!isBedBlock(world.getBlock(metade.x, metade.y, metade.z))) continue;
            world.setBlock(metade.x, metade.y, metade.z, 0);
        }
        if (eraSpawn) {
            clearBedSpawn();
            showToast('Seu ponto de renascimento voltou ao início do mundo');
        }
    }
    // A célula fica vazia; a água em volta escorre para dentro como fluxo
    // (nunca como fonte). Ver `world-water.js` › `onBlockBroken()`.
    world.water.onBlockBroken(world, x, y, z);
    world.prioritizePlayerMesh?.(x,z);
    breakParticles.spawn(x, y, z, type);
    if (!isCreative() && harvest && drop && Math.random() < dropChance) {
        spawnItemEntity(
            drop, 1,
            new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5),
            new THREE.Vector3((Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2)
        );
    }
    damageTool(selectedSlot, 1);
    addExhaustion(0.005);
    // Quebra instantânea (grama alta) dura um quadro: o laço de mineração não
    // chega a aparecer, então o golpe é o que mostra o braço batendo.
    startPunch(handAnim);
    // Tom variando a cada golpe (mesma faixa dos passos): sem isso dois blocos
    // iguais seguidos soam como um clique repetido.
    const breakSound = materialSoundName(type, 'break');
    if (breakSound) audio.play(breakSound, { rate: stepPitch() });
    if(!isCreative())alertZombieBySound(zombiePopulation,x+.5,y+.5,z+.5,'break');
    haptic('break');
}

/**
 * Folga do bloco na mira para o golpe em bicho.
 *
 * O limite continua valendo (não dá para bater em quem está atrás de uma
 * parede), mas com um dedo de folga: mirando no lombo do bicho a linha segue e
 * encontra o chão logo **atrás** dele, e sem folga o bloco "na frente" comia o
 * clique — era por isso que o golpe parecia não fazer nada.
 */
const MOB_HIT_BLOCK_SLACK = 0.75;

/**
 * Lascas no ponto do golpe: a cor do bicho (a lã da ovelha, o pó do Mofim) e um
 * estouro mais junto e mais curto que o de um bloco quebrado.
 */
function mobHitPuff(entity, count = 6) {
    if (!entity) return;
    const color = entity.woolMaterial?.color?.getHex?.() ?? DUST_COLOR;
    const y = (Number.isFinite(entity.visualY) ? entity.visualY : entity.y)
        + (Number.isFinite(entity.bodyOffset) ? entity.bodyOffset : 0.45);
    breakParticles.spawn(entity.x, y, entity.z, null, { color, count, spread: 0.35, speed: 0.65 });
}

// Golpe em bicho. A mira é a da câmera e o alcance é curto: se acertou, o bicho
// se assusta e o bloco que estava atrás dele não é minerado neste quadro (senão
// o golpe viraria uma mineração silenciosa do cenário).
const attackAim={maxDistance:Infinity},zombieAttackAim={maxDistance:Infinity},zombieAttackStates=[];
function strikeCreature(options) {
    if (!leftHeld && !options?.tap) return false;
    // Ataque usa a mesma direção que selecionou o bloco, inclusive pelo dedo.
    if (fingerAimEnabled() && touchAim.on) creatureAim.copy(touchAim.dir);
    else camera.getWorldDirection(creatureAim);
    // O bloco na mira limita o alcance do golpe — com a folga de
    // `MOB_HIT_BLOCK_SLACK`, para o bicho encostado no chão não perder o clique.
    const aim=attackAim;aim.maxDistance=currentHit?currentHit.dist+MOB_HIT_BLOCK_SLACK:Infinity;
    zombieAttackStates.length=0;
    if(zombiePopulation)for(const zombie of zombiePopulation.entities)zombieAttackStates.push(zombie.state);
    zombieAttackAim.maxDistance=currentHit?currentHit.dist:Infinity;
    const zombieTarget=creatureInReach(zombieAttackStates,camera.position,creatureAim,zombieAttackAim);
    // Cadência **do braço**: um golpe a cada `ATTACK_COOLDOWN`, com qualquer
    // bicho. Enquanto o braço não volta, o quadro continua sendo do combate —
    // apontar para um bicho nunca vira mineração do bloco atrás dele.
    const agora = performance.now() * 0.001;
    const bichoNaMira = Boolean(
        creatureInReach(sheepSystem.entities, camera.position, creatureAim, aim)
        || creatureInReach(creatureSystem.entities, camera.position, creatureAim, aim)
        || zombieTarget,
    );
    if (bichoNaMira && !attackReady(lastAttackAt, agora)) return true;
    const heldItem = ITEMS[inventory.slots[selectedSlot]?.id];
    if (heldItem?.tool?.type === 'sword') beginSwordSwing(swordSwing, inventory.slots[selectedSlot].id, agora);
    const hitDamage = heldItem?.tool?.damage ?? 1;
    // Tesoura na mão: o clique **tosquia** a ovelha em vez de bater. Sem ovelha
    // com lã na mira, o clique segue o caminho normal (o golpe, ou minerar).
    if (heldItem?.tool?.type === 'shears') {
        const shorn = sheepSystem.shearAt(camera.position, creatureAim, aim);
        if (shorn) {
            const woolId = ID[SHEEP_WOOL_ITEMS[shorn.coat]];
            spawnItemEntity(woolId, shorn.count,
                new THREE.Vector3(shorn.entity.x, shorn.entity.visualY + 0.55, shorn.entity.z),
                new THREE.Vector3(0, 0.5, 0), 0.25);
            // Tosquiar gasta a tesoura, mas não cansa o jogador como minerar.
            damageTool(selectedSlot, 1);
            audio.play('shear', { gainScale: 0.9, rate: stepPitch() });
            startPunch(handAnim);
            resetMining();
            haptic('punch');
            return true;
        }
    }
    // Zumbi experimental usa a mesma cadência e mira, sem atravessar blocos.
    if (zombieTarget) {
        let zombie;
        for(const candidate of zombiePopulation.entities)if(candidate.state===zombieTarget){zombie=candidate;break;}
        const hit = zombie.hit(hitDamage, player.pos);
        if (!hit) return true;
        lastAttackAt = agora;
        if (heldItem?.tool?.type === 'sword') damageTool(selectedSlot, 1);
        mobHitPuff(hit.entity, hit.killed ? 12 : 6);
        audio.play('mob-hit', { gainScale: .85, rate: hit.killed ? .78 : 1 });
        startPunch(handAnim); resetMining(); haptic('punch');
        return true;
    }
    // Golpe na ovelha: tira vida, pisca o corpo, empurra e ela corre para
    // longe levando o bando. O `onDeath` solta a lã e a carne.
    const golpe = sheepSystem.hitAt(camera.position, creatureAim, { ...aim, damage: hitDamage });
    if (golpe) {
        lastAttackAt = agora;
        if (heldItem?.tool?.type === 'sword') damageTool(selectedSlot, 1);
        mobHitPuff(golpe.entity, golpe.killed ? 12 : 6);
        audio.play('mob-hit', { gainScale: 0.85, rate: golpe.killed ? 0.78 : 1 });
        if (!golpe.killed) {
            // Balido de susto: o mesmo som de perto, mais agudo e mais baixo.
            audio.play('sheep-bleat-near', { gainScale: 0.55, rate: 1.24, pitchScale:golpe.entity.isBaby?1+.45*(1-golpe.entity.growthProgress):1 });
        }
        startPunch(handAnim);
        resetMining();
        haptic('punch');
        return true;
    }
    if (!creatureInReach(creatureSystem.entities, camera.position, creatureAim, aim)) return false;
    // Só rouba o quadro da mineração quando o golpe realmente acontece; no
    // cooldown, minerar continua normalmente.
    const mofim = creatureSystem.hitFrom(camera.position, creatureAim, { ...aim, damage: hitDamage });
    if (!mofim) return false;
    lastAttackAt = agora;
    if (heldItem?.tool?.type === 'sword') damageTool(selectedSlot, 1);
    // Impacto do golpe: lascas na cor do pó dele e o baque que faltava no som.
    mobHitPuff(mofim.entity, mofim.killed ? 12 : 6);
    audio.play('mob-hit', { gainScale: 0.85, rate: mofim.killed ? 0.78 : 1 });
    startPunch(handAnim);
    resetMining();
    haptic('punch');
    return true;
}

function updateMining(dt, options) {
    const tap=options?.tap??false;
    mining.cooldown = Math.max(0, mining.cooldown - dt);
    if ((!leftHeld && !tap) || !currentHit) { resetMining(); return; }

    if (currentHit.y === 0 && !isCreative()) {
        mining.progress = 0;
        blockCrack?.clear();
        return;
    }
    if (mining.cooldown > 0) return;
    if (isCreative()) {
        breakBlock(currentHit.x, currentHit.y, currentHit.z);
        resetMining(); mining.cooldown = 0.2;
        return;
    }

    if (currentHit.type === ID.TALL_GRASS) {
        breakBlock(currentHit.x, currentHit.y, currentHit.z);
        resetMining();
        // Mesmo intervalo de uma quebra normal: segurando o botão a grama cai
        // no ritmo do braço (antes o botão era solto e o braço parava na hora).
        mining.cooldown = 0.2;
        return;
    }

    if (!mining.active || mining.x !== currentHit.x || mining.y !== currentHit.y || mining.z !== currentHit.z) {
        mining.active = true;
        mining.x = currentHit.x; mining.y = currentHit.y; mining.z = currentHit.z;
        mining.progress = 0;
    }

    mining.progress += dt / getBreakTime(currentHit.type, inventory.slots[selectedSlot]);

    if (mining.progress >= 1) {
        breakBlock(mining.x, mining.y, mining.z);
        resetMining();
        mining.cooldown = 0.2;
        return;
    }
    blockCrack?.setTarget(currentHit);
    blockCrack?.setProgress(mining.progress);
}

/**
 * Lascas da batida de mineração, no instante discreto do golpe.
 *
 * É o **único** ponto que emite farelo por batida: o som (`playMiningHits`) e o
 * pulso da rachadura (`blockCrack.strike`) saem do mesmo `countStrikes`, e o
 * `world-block-crack.js` não emite nada — golpe nenhum lasca duas vezes. Se o
 * bloco caiu neste mesmo quadro, `updateMining` já zerou o progresso e a
 * quebra soltou a explosão completa: aqui não nasce nada.
 *
 * A luz não vem daqui: o pool amostra `skyLight`/`blockLight` exatamente no
 * ponto de nascimento de cada lasca — `hit.point` deslocado na normal, do lado
 * de fora da face — e a refaz a cada quadro enquanto ela voa.
 */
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

/**
 * Fecha o quadro da rachadura: pulso, luz e opacidade avançam aqui, uma vez por
 * quadro, e o decalque some **imediatamente** quando a mineração interrompe —
 * soltar o botão, abrir inventário/chat, dormir ou morrer.
 */
function updateCrackVisual(dt) {
    if (!blockCrack) return;
    const miningNow = leftHeld && mining.active && mining.progress > 0
        && !inventoryOpen && !chat.open && !dead && !sleep.active && playing();
    if (!miningNow) blockCrack.clear();
    blockCrack.update(dt);
}

function selectedItemText() {
    const s = inventory.slots[selectedSlot];
    if (!s) return 'mão vazia';
    const it = ITEMS[s.id];
    let t = `${it.name} x${s.count}`;
    if (it.maxDurability) t += ` (durabilidade ${it.maxDurability - (s.damage || 0)}/${it.maxDurability})`;
    return t;
}

function selectSlot(n) {
    if (n === selectedSlot) return;
    selectedSlot = n;
    resetMining();
    updateHotbarUI();
}

function initGameplayAssets() {
    inventoryAssets.initialize(world.material.map.image);
    createCrackAssets();
    buildInventoryUI();
    buildRecipeList();
    
    
    updateHotbarUI();
}

// =====================================================================
// 5C. MÃO EM PRIMEIRA PESSOA
// =====================================================================
let handScene, handCamera, handPivot, heldAnchor, handAmbient;
let playerLighting;
const playerLight={sky:0,block:0,hue:null,hueStrength:0}, playerLightTarget={sky:0,block:0,hue:null,hueStrength:0}, playerLightScratch={sky:0,block:0,hue:[1,1,1],hueStrength:0};
let heldMesh = null, heldFlameMesh = null, heldTorchLight = null, heldTorch = null, heldTorchTP = null, heldId = -1;
// Os cogumelos da mão: a geometria é a do mundo (`world.caveFeatureAssets`, sem
// cópia) e só os dois materiais são próprios. Criados na primeira vez que são
// pedidos — o aquecimento de shaders os pede ao carregar, para equipar não travar.
let heldMushrooms = null;
function heldMushroomModels() {
    return heldMushrooms ??= createHeldMushrooms(THREE, world.caveFeatureAssets, world.material.map);
}
let firstPersonArms;
const handAnim = createHandAnimation();
const swordSwing = createSwordSwing();
let heldSwordPose = null;
let currentEatPose = sampleEatAnimation(0);
let firstPersonCrumbs = null;
let thirdPersonCrumbs = null;
const _fpCrumbOrigin = new THREE.Vector3();
const _tpMouthWorld = new THREE.Vector3();
const _tpAppleWorld = new THREE.Vector3();
const heldGeoCache = {};

function createHand() {
    handScene = new THREE.Scene();
    handCamera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 5);
    handAmbient = new THREE.AmbientLight(0xffffff, 0.75);
    handScene.add(handAmbient);
    heldTorchLight = createHeldPointLight(THREE, scene);
    const dl = new THREE.DirectionalLight(0xffffff, 0.5);
    dl.position.set(0.5, 1, 0.8);
    handScene.add(dl);

    firstPersonArms = createFirstPersonArms(THREE, playerModel, locomotionRig);
    handPivot = firstPersonArms.right;
    heldAnchor = new THREE.Group();
    heldAnchor.position.set(0, 0.03, -0.62);
    firstPersonArms.grip.add(heldAnchor);
    handScene.add(handCamera);
    handCamera.add(firstPersonArms.left, handPivot);
    firstPersonCrumbs = createAppleCrumbSystem(THREE, handCamera, {
        sizeMin: 0.011,
        sizeSpan: 0.006,
        gravity: -2.35,
        spread: 1,
    });
}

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
        heldMesh = heldMushroomModels().build(mushroom);
        heldAnchor.add(heldMesh);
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
            heldGeoCache[key] = block?.render === 'instanced'
                ? createTallGrassGeometry({ THREE }).scale(0.4, 0.4, 0.4)
                : buildCubeGeo(block.tiles, 0.3);
        }
        const mat = block?.render === 'instanced' ? tallGrassMaterial :
            (block?.render === 'cutout' ? world.itemCutoutMaterial :
                (block?.render === 'liquid' ? world.water.material : world.material));
        heldMesh = new THREE.Mesh(heldGeoCache[key], mat);
        heldMesh.position.set(...HELD_BLOCK_POS);
        heldAnchor.rotation.set(...HELD_BLOCK_ROT);
    }
    heldAnchor.add(heldMesh);
}

function updateHand(dt) {
    refreshHeldItem();
    const item = ITEMS[heldId];
    playerHeldItem.update(heldId, heldMesh, heldFlameMesh,
        Boolean(item && item.sprite?.kind !== 'bed' && itemRenderMode(item) === 'sprite'),
        Boolean(item && HELD_TOOL_KINDS.has(item.sprite?.kind)),
        heldTorchTP);
    playerLighting.syncHeld(heldId,heldAnchor,playerHeldItem.anchor);
    updateHeldTorchLight();
    const miningNow = Boolean(leftHeld && currentHit && currentHit.y !== 0);
    const phaseBefore = handAnim.phase;
    advanceHandAnimation(handAnim, dt, { mining: miningNow });
    if (miningNow) {
        const strikes = countStrikes(phaseBefore, handAnim.phase);
        playMiningHits(strikes);
        if (strikes > 0) blockCrack?.strike(strikes);
        emitMiningChips(strikes);
    }
    const { swing, dip } = handSwingAmount(handAnim);
    const hasSword = item?.tool?.type === 'sword';
    const armSwing = hasSword ? 0 : swing;
    const now = performance.now() * .001;
    // Animação da tocha realista na mão (fogo, fumaça, brasas, halo, carvão,
    // faixas e luz). A chama apaga debaixo d'água (mesmo da luz do heldTorchLight).
    if (heldTorch) {
        updateHeldTorch(heldTorch, performance.now(), dt, !(world?.water?.headInWater));
    }
    if (heldTorchTP) {
        updateHeldTorch(heldTorchTP, performance.now(), dt, !(world?.water?.headInWater));
    }
    heldSwordPose = hasSword ? swordPose(swordSwing, now) : null;
    const pickaxe = pickaxeMiningPose(item?.tool?.type, handAnim);
    const heldToolKind = ITEMS[heldId]?.sprite?.kind;
    if (HELD_TOOL_KINDS.has(heldToolKind)) {
        applyFirstPersonToolPose(heldAnchor);
    }

    currentEatPose = eat.active ? sampleEatAnimation(eat.progress) : sampleEatAnimation(0);
    handAnim.eat = currentEatPose.lift;
    const armSwingWhileEating = armSwing * (1 - 0.85 * currentEatPose.lift);

    // O braço lê a **mesma fase** do som e da câmera: no passo ele desce junto
    // com o corpo e vai e vem de lado no mesmo compasso. Antes era um cronômetro
    // à parte, que podia sair fora de fase do barulho dos pés.
    const gaitNow = gaitPose(gait);
    const swim = swimFirstPersonPose(swimState);
    // Os braços seguem a passada mesmo com o balanço da câmera desligado.
    const ground = groundPose(locomotion, gaitNow.phase, gaitNow.amplitude);
    const busy = Math.max(currentEatPose.lift, swing, heldSwordPose?.cut ?? 0, heldSwordPose?.prepare ?? 0);
    const rightWeight = (heldMesh ? 0.70 : 1) * (1 - 0.75 * busy);
    const swordAttacking = hasSword && swordSwing.itemId === heldId && now - swordSwing.startedAt < ATTACK_COOLDOWN;
    const acting = miningNow || handAnim.punch > 0 || swordAttacking || eat.active;
    firstPersonArms.pose(ground, swim.walkWeight, { dt, acting, rightWeight });
    const left = firstPersonArms.left;
    const shoulderX = HAND_BASE.x * Math.min(1, handCamera.aspect);
    left.position.set(-shoulderX - swim.handX, HAND_BASE.y - 0.055 - swim.handY, HAND_BASE.z - swim.handZ);
    left.rotation.set(0.22 - swim.handPitch, -0.25, 0);
    const ba = (GAME_SETTINGS.cameraBob !== 'off' ? gaitNow.amplitude : 0) * swim.walkWeight;
    handPivot.position.set(
        shoulderX + gaitNow.handX * 0.012 * ba + swim.handX,
        HAND_BASE.y + gaitNow.handY * 0.010 * ba + swim.handY - dip - 0.05 * armSwingWhileEating + 0.07 * pickaxe.lift - 0.04 * pickaxe.strike,
        HAND_BASE.z + swim.handZ - 0.12 * armSwingWhileEating);
    handPivot.rotation.set(
        0.35 - 0.9 * armSwingWhileEating + gaitNow.handX * 0.02 * ba + swim.handPitch + 0.5 * pickaxe.lift - 0.2 * pickaxe.strike,
        0.25,
        0);
    if (heldSwordPose) applyFirstPersonSwordPose(handPivot, heldAnchor, heldSwordPose);
    setAppleBiteStage(heldMesh, currentEatPose.stage);
    setMuttonBiteStage(heldMesh, currentEatPose.stage);
    applyFirstPersonEatPose(handPivot, heldMesh, currentEatPose);
    if (firstPersonCrumbs) {
        if (cameraView === 'first' && pendingAppleCrumbBites.length > 0 && heldMesh) {
            handCamera.updateMatrixWorld(true);
            const crumbTarget = heldMesh.getObjectByName?.('biteTarget') || heldMesh;
            crumbTarget.getWorldPosition(_fpCrumbOrigin);
            handCamera.worldToLocal(_fpCrumbOrigin);
            _fpCrumbOrigin.y += 0.02;
            _fpCrumbOrigin.z += 0.035;
            for (const ev of pendingAppleCrumbBites) {
                if (GAME_SETTINGS.particles !== 'off') firstPersonCrumbs.burst(_fpCrumbOrigin, ev.bite, 1, ev.kind);
            }
            pendingAppleCrumbBites.length = 0;
        }
        firstPersonCrumbs.update(dt);
    }
    handPivot.scale.setScalar(1);
}

function updatePlayerVoxelLight(dt, firstPerson) {
    samplePlayerLightingAt(player.pos.x,player.pos.y,player.pos.z,player.height,player.eye,
        worldSky.day,firstPerson,readObjectLight,playerLightTarget,playerLightScratch);
    smoothPlayerLighting(playerLight,playerLightTarget,dt);
    playerLight.hue=playerLightTarget.hue; playerLight.hueStrength=playerLightTarget.hueStrength;
    playerLighting.update(playerLight,heldTorchLight?.intensity??0);
}

function updateHeldTorchLight() {
    if (!heldTorchLight || !camera || !world?.water) return;
    updateHeldPointLight(heldTorchLight,camera,inventory.slots[selectedSlot]?.id,
        world.water.headInWater,performance.now()*0.001);
}

// Retrato reutilizado da tocha segurada para as partículas de quebra e as lascas
// de batida ([[world-particle-lighting.js]]): a mesma PointLight que ilumina o
// mundo — posição já no espaço do mundo, candela já tremulante, corte e
// decaimento já calibrados — lida sem alocar nada por quadro. Mergulhada ou
// guardada, `intensity` é 0 e a contribuição some sozinha.
const particleHeldLight = { active: false, x: 0, y: 0, z: 0, intensity: 0, distance: 0, decay: 2 };
// As luzes da cena que o céu pilota (`world-sky.js`): as partículas desenham com
// `MeshBasicMaterial`, que não recebe luz nenhuma, então é daqui que sai a
// irradiância do dia/crepúsculo/noite — já com chuva, tempestade e mergulho
// aplicados, porque são as mesmas luzes que o terreno Lambert recebe. Preenchido
// quando as luzes são criadas, lido a cada quadro sem alocar nada.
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

// =====================================================================
// 5D. TELA DE INVENTÁRIO
// =====================================================================
const cursorHeld = { stack: null };
const armorSlots = [null, null, null, null];
let armorSlotEls = [], armorPlaceholders = [];
let inventoryTouchGesture = null;
let inventoryPlayerRotation = null;
const craftInv = new Inventory(9);
let craftN = 2;
const craftRightDrag = createCraftRightDrag({ craftInv, cursor: cursorHeld, gridSize: () => craftN });
let craftDragPoint = null;

function cancelCraftRightDrag() {
    craftRightDrag.cancel();
    craftDragPoint = null;
}

function handleOutputClick(e) {
    const r = matchRecipe(craftInv, craftN);
    if (!r) return;
    const c = cursorHeld.stack;
    if (e.shiftKey && !c) {
        for (let guard = 0; guard < 64; guard++) {
            const rr = matchRecipe(craftInv, craftN);
            if (!rr || inventory.spaceFor(rr.id) < rr.count) break;
            craftConsume(craftInv, craftN);
            inventory.add(rr.id, rr.count);
        }
        return;
    }
    if (!c) {
        craftConsume(craftInv, craftN);
        cursorHeld.stack = { id: r.id, count: r.count };
    } else if (c.id === r.id && stackable(c.id) && c.count + r.count <= ITEMS[c.id].maxStack) {
        craftConsume(craftInv, craftN);
        c.count += r.count;
    }
}

function furnaceClick(e, i) {
    const f = station.furnace, c = cursorHeld.stack;
    if (e.button !== 0 && e.button !== 2) return;
    if (i === 2) {
        const s = f.inv.slots[2];
        if (!s) return;
        if (e.shiftKey && !c) invQuickMove(f.inv, 2, inventory, 0, 36);
        else if (!c) { if (e.button === 2) invRightClick(f.inv, 2, cursorHeld); else invLeftClick(f.inv, 2, cursorHeld); }
        else if (c.id === s.id && stackable(c.id)) {
            const n = Math.min(ITEMS[c.id].maxStack - c.count, s.count);
            c.count += n; s.count -= n;
            if (s.count <= 0) f.inv.slots[2] = null;
        }
        return;
    }
    if (c && !(i === 0 ? SMELT[c.id] : FUEL[c.id])) return;
    if (e.shiftKey && !c) invQuickMove(f.inv, i, inventory, 0, 36);
    else if (e.button === 2) {
        if (e.touch) {
            if (!invTouchRightClick(f.inv, i, cursorHeld)) return;
        } else invRightClick(f.inv, i, cursorHeld);
    } else invLeftClick(f.inv, i, cursorHeld);
    if (i === 0) f.cook = 0;
}

function quickToFurnace(i) {
    const s = inventory.slots[i];
    if (!s) return;
    const dst = SMELT[s.id] ? 0 : FUEL[s.id] ? 1 : -1;
    if (dst < 0) return;
    invQuickMove(inventory, i, station.furnace.inv, dst, dst + 1);
    if (dst === 0) station.furnace.cook = 0;
}

let inventoryOpen = false;
let inventoryUnlockPending = false;
let invHover = null;
let invLastClick = { time: 0, key: '' };
const invMouse = { x: 0, y: 0, seen: false };
let invSlotEls = [], craftSlotEls = [], furnaceSlotEls = [], chestSlotEls = [], outSlotEl = null;
let craftResult = null;
let recipeBook = null;

let pauseMenuShown = false;

// =====================================================================
// 4B. CHAT (tecla T)
// =====================================================================
// O estado (log, rascunho, histórico do ↑) vive em world-chat.js e os comandos
// em world-chat-commands.js; aqui ficam o DOM, o teclado e o que cada comando
// faz no jogo. Texto sem barra é fala; com barra, comando.
const chat = createChatState();
// Abrir o chat solta o mouse para digitar. Esse `unlock` não é pausa — mesma
// ideia do `inventoryUnlockPending`, com o mesmo prazo de carência.
let chatUnlockPending = false;
let chatRenderSignature = '';
// Tab: a lista de candidatos vem do catálogo de verdade (itens, blocos, ids).
const chatCompleter = createChatCompleter({ catalog: { ITEMS, BLOCKS, ID } });

function chatNow() {
    return performance.now() * 0.001;
}

function chatInputElement() {
    return document.getElementById('chat-input');
}

/**
 * Abre o chat. `text` já vem preenchido com `/` quando o jogador aperta a barra
 * — é o atalho do Minecraft para comando.
 */
function openChat(text = '') {
    if (chat.open || inventoryOpen || dead || !playing()) return;
    resetInputFlags();
    const draft = chat.openChat({ text });
    const form = document.getElementById('chat-form');
    const input = chatInputElement();
    if (form) form.hidden = false;
    if (input) {
        input.value = draft;
        // Foco é o que abre o teclado virtual do celular.
        input.focus({ preventScroll: true });
        try { input.setSelectionRange(draft.length, draft.length); } catch { /* input sem seleção */ }
    }
    if (!touchMode) {
        chatUnlockPending = true;
        controls.unlock();
        setTimeout(() => { chatUnlockPending = false; }, 300);
    }
    chatCompleter.reset();
    syncPauseMenu();
    renderChat();
    renderChatSuggest();
}

function closeChat({ relock = true } = {}) {
    if (!chat.open) return;
    chat.close();
    const form = document.getElementById('chat-form');
    const input = chatInputElement();
    if (form) form.hidden = true;
    if (input) {
        input.value = '';
        input.blur();
    }
    chatCompleter.reset();
    renderChatSuggest();
    renderChat();
    if (!touchMode && relock) {
        startPlay({ preferMouse: lastPointerKind === 'mouse' });
        return;
    }
    syncPauseMenu();
}

/**
 * O que cada comando pode fazer no jogo. É a única ponte entre o módulo de
 * comandos (puro) e o mundo de verdade.
 */
function chatCommandContext() {
    return {
        getPosition: () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z }),
        teleport(x, y, z) {
            if (![x, y, z].every(value => Number.isFinite(value))) return false;
            if (y < 0 || y > WORLD_HEIGHT - 2) return false;
            player.pos.set(x, y, z);
            player.vel.set(0, 0, 0);
            player.fallDistance = 0;
            camera.position.set(x, y + player.eye, z);
            clearSuffocationFeedback();
            syncSuffocationFeedback(camera.position);
            return true;
        },
        setWeather(mode) {
            if (onlineGuest) online.send({ kind: 'weather', mode });
            else world.rain.weather.set(mode);
        },
        setTime(fraction) {
            worldClock.time = fraction;
            updateSky();
            return worldClock.time;
        },
        // "minutos" é do relógio do jogo: um dia inteiro são 1440 minutos.
        addTime(minutes) {
            worldClock.advance((minutes * DAY_LENGTH) / 1440);
            updateSky();
            return worldClock.time;
        },
        giveItem(id, count) {
            const leftover = inventory.add(id, count, 0, inventory.slots.length);
            updateHotbarUI();
            return count - Math.max(0, leftover || 0);
        },
        clearInventory() {
            let removed = 0;
            for (let i = 0; i < inventory.slots.length; i++) {
                if (!inventory.slots[i]) continue;
                inventory.slots[i] = null;
                removed++;
            }
            updateHotbarUI();
            return removed;
        },
        setGameMode(mode) {
            if (online || !parseGameMode(mode)) return false;
            gameMode = parseGameMode(mode);
            creativeFlight.flying = false; creativeFlight.lastTap = -Infinity;
            player.vel.y = 0; player.fallDistance = 0;
            document.getElementById('survival-hud').style.display = isCreative() ? 'none' : '';
            saveGame(true, true);
            return true;
        },
        killPlayer() {
            invuln = 0;
            takeDamage(999, 'kill');
        },
        getSeed: () => world.seed,
    };
}

/** Enter: manda a linha (fala ou comando) e fecha o chat. */
function submitChat() {
    const text = chat.send();
    const input = chatInputElement();
    if (input) input.value = '';
    if (!text) { closeChat(); return; }
    const at = chatNow();
    if (text.startsWith(COMMAND_PREFIX)) {
        // O comando digitado fica no log, como no Minecraft: sem isso o jogador
        // não tem como reler o que pediu.
        chat.add(text, { kind: 'input', at });
        const result = runChatCommand(text, chatCommandContext(), { ITEMS, BLOCKS, ID });
        for (const line of result.messages) chat.add(line, { kind: result.ok ? 'system' : 'error', at });
    } else {
        online?.send({ kind: 'chat', text });
        chat.add(`Jogador: ${text}`, { kind: 'say', at });
    }
    chatRenderSignature = '';
    closeChat();
}

/**
 * Desenha o log. Chamado todo quadro: mexer no DOM só quando o texto visível
 * muda (ou quando a linha mais velha apaga) é o que mantém isso barato.
 */
function renderChat() {
    const log = document.getElementById('chat-log');
    if (!log) return;
    const lines = chat.visible(chatNow());
    const signature = `${chat.open ? '1' : '0'}|${lines.map(line => `${line.kind}#${line.text}`).join('\n')}`;
    if (signature === chatRenderSignature) return;
    chatRenderSignature = signature;
    const items = lines.map(line => {
        const item = document.createElement('li');
        item.className = `chat-line ${line.kind}`;
        item.textContent = line.text;
        return item;
    });
    log.replaceChildren(...items);
}

/**
 * A lista de pré-seleção: os candidatos do Tab para o pedaço que está sendo
 * digitado, com o escolhido destacado. Some sozinha quando não há o que sugerir.
 */
function renderChatSuggest() {
    const list = document.getElementById('chat-suggest');
    const input = chatInputElement();
    if (!list || !input) return;
    if (!chat.open) {
        list.hidden = true;
        list.replaceChildren();
        return;
    }
    const state = chatCompleter.suggest(input.value);
    const windowed = visibleSuggestions(state.matches, state.activeIndex);
    if (!windowed.items.length) {
        list.hidden = true;
        list.replaceChildren();
        return;
    }
    const items = windowed.items.map((match, offset) => {
        const index = windowed.offset + offset;
        const item = document.createElement('li');
        item.className = index === state.activeIndex ? 'chat-suggestion active' : 'chat-suggestion';
        item.dataset.index = String(index);
        const value = document.createElement('span');
        value.className = 'chat-suggestion-value';
        value.textContent = match.value;
        item.append(value);
        if (match.hint) {
            const hint = document.createElement('span');
            hint.className = 'chat-suggestion-hint';
            hint.textContent = match.hint;
            item.append(hint);
        }
        return item;
    });
    const restantes = windowed.total - windowed.items.length;
    if (restantes > 0) {
        const more = document.createElement('li');
        more.className = 'chat-suggestion-more';
        more.textContent = `+${restantes} — Tab percorre todas`;
        items.push(more);
    }
    list.hidden = false;
    list.replaceChildren(...items);
}

/** Tab (ou Shift+Tab): põe o próximo candidato na linha, no lugar do pedaço. */
function completeChat(backwards = false) {
    const input = chatInputElement();
    if (!input) return;
    const result = chatCompleter.complete(input.value, { backwards });
    if (result.text !== input.value) {
        input.value = result.text;
        chat.setDraft(result.text);
    }
    try { input.setSelectionRange(input.value.length, input.value.length); } catch { /* sem seleção */ }
    renderChatSuggest();
}

/** Tocar/clicar num nome da lista insere aquele candidato. */
function pickChatSuggestion(index) {
    const input = chatInputElement();
    if (!input) return;
    const state = chatCompleter.suggest(input.value);
    const match = state.matches[index];
    if (!match) return;
    const next = state.base + match.insert;
    input.value = next;
    chat.setDraft(next);
    chatCompleter.reset();
    try { input.setSelectionRange(next.length, next.length); } catch { /* sem seleção */ }
    renderChatSuggest();
}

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

function throwStack(id, count, damage = 0) {
    camera.getWorldDirection(tmpDir);
    const pos = camera.position.clone().addScaledVector(tmpDir, 0.6);
    pos.y -= 0.2;
    const vel = tmpDir.clone().multiplyScalar(5);
    vel.y += 2;
    spawnItemEntity(id, count, pos, vel, 1.5, damage);
}

function buildInventoryUI() {
    const main = document.getElementById('inv-main');
    const bar = document.getElementById('inv-hotbar');
    const craft = document.getElementById('inv-craft');
    const out = document.getElementById('inv-out');
    invSlotEls = new Array(36);
    craftSlotEls = new Array(9);
    furnaceSlotEls = new Array(3);
    const make = (name, i, parent) => {
        const el = document.createElement('div');
        el.className = 'islot';
        el.dataset.inv = name;
        el.dataset.index = i;
        // Acessibilidade: cada slot é uma célula de grade com nome em texto e
        // alcançável pelo teclado (um slot por grade fica no Tab, os demais são
        // alcançados com as setas).
        el.setAttribute('role', 'gridcell');
        el.setAttribute('aria-label', 'Vazio');
        el.tabIndex = -1;
        parent.appendChild(el);
        return el;
    };
    for (let i = 9; i < 36; i++) invSlotEls[i] = make('main', i, main);
    for (let i = 0; i < 9; i++) invSlotEls[i] = make('main', i, bar);
    for (let i = 0; i < 9; i++) craftSlotEls[i] = make('craft', i, craft);
    armorSlotEls = [...document.querySelectorAll('#inv-armor .islot')];
    armorPlaceholders = armorSlotEls.map(el => el.innerHTML);
    outSlotEl = make('out', 0, out);
    outSlotEl.classList.add('out');
    furnaceSlotEls[0] = make('furnace', 0, document.getElementById('fur-in'));
    furnaceSlotEls[1] = make('furnace', 1, document.getElementById('fur-fuel'));
    furnaceSlotEls[2] = make('furnace', 2, document.getElementById('fur-out'));
    furnaceSlotEls[2].classList.add('out');
    const chestEl = document.getElementById('inv-chest');
    chestSlotEls = new Array(27);
    for (let i = 0; i < 27; i++) chestSlotEls[i] = make('chest', i, chestEl);

    document.getElementById('recipe-book-toggle').addEventListener('click', () => {
        setRecipeBookOpen(document.getElementById('recipe-book').hidden === true);
    });
    document.getElementById('recipe-book-close').addEventListener('click', () => setRecipeBookOpen(false));
    document.getElementById('inv-close').addEventListener('click', () => {
        // Pede antes de qualquer await: este clique é o gesto exigido pela API.
        restoreTouchFullscreen();
        closeInventory(true);
    });

    const markGrid = (el, columns, label) => {
        if (!el) return;
        el.setAttribute('role', 'grid');
        el.setAttribute('aria-label', label);
        el.dataset.columns = String(columns);
    };
    markGrid(main, 9, 'Inventário');
    markGrid(bar, 9, 'Barra rápida');
    markGrid(craft, 2, 'Grade de criação');
    markGrid(out, 1, 'Resultado da criação');
    markGrid(chestEl, 9, 'Baú');
    markGrid(document.getElementById('fur-in'), 1, 'Forno: entrada');
    markGrid(document.getElementById('fur-fuel'), 1, 'Forno: combustível');
    markGrid(document.getElementById('fur-out'), 1, 'Forno: resultado');
    // HUD: a hotbar continua sem foco (o mouse está travado no jogo), mas cada
    // casinha ganha nome para leitores de tela.
    for (let i = 0; i < 9; i++) document.getElementById(`slot-${i}`)?.setAttribute('role', 'img');
    resetRovingTabIndex();

    document.getElementById('creative-search').addEventListener('input', renderCreativeCatalog);
    const overlay = document.getElementById('inventory');
    const playerCanvas = document.getElementById('inv-player');
    inventoryPlayerRotation = createInventoryPlayerRotation({ canvas: playerCanvas, render: angle => {
        try {
            refreshHeldItem();
            const heldInfo = ITEMS[heldId];
            // A prévia tem iluminação de estúdio; neutraliza apenas o uniforme
            // dos itens compartilhados durante esta renderização síncrona.
            const previewLight=playerLighting.uniform.value;
            const previousSky=previewLight.x,previousBlock=previewLight.y;
            previewLight.set(1,0);
            try { renderInventoryPlayer({
                THREE,
                renderer,
                canvas: playerCanvas,
                angle,
                armor: armorSlots,
                heldItem: heldId && heldMesh ? {
                    id: heldId,
                    mesh: heldMesh,
                    flame: heldFlameMesh,
                    isSprite: Boolean(heldInfo && heldInfo.sprite?.kind !== 'bed' && itemRenderMode(heldInfo) === 'sprite'),
                    isTool: Boolean(heldInfo && HELD_TOOL_KINDS.has(heldInfo.sprite?.kind)),
                } : null,
            }); } finally { previewLight.set(previousSky,previousBlock); }
        }
        catch (error) {
            playerCanvas.hidden = true;
            inventoryPlayerRotation?.close();
            console.warn('Não foi possível desenhar o personagem no inventário:', error);
        }
    } });
    window.addEventListener('blur', () => inventoryPlayerRotation.cancel());
    document.addEventListener('visibilitychange', () => { if (document.hidden) inventoryPlayerRotation.cancel(); });
    inventoryTouchGesture = createInventoryTouchGesture({ activate: (slot, button) => {
        if (!inventoryOpen || !overlay.contains(slot)) return;
        invMouse.seen = false;
        haptic('button');
        activateSlot(slot, { button, touch: true });
    } });
    overlay.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' || !inventoryOpen) return;
        const slot = event.target.closest?.('.islot');
        if (slot && overlay.contains(slot)) {
            // Impede a sequência sintética de mouse; rolar cancela pelo movimento.
            event.preventDefault();
            inventoryTouchGesture.start({ pointerId: event.pointerId, x: event.clientX, y: event.clientY, slot });
        } else if (!event.target.closest?.('#inv-panel')) {
            // Não jogar fora uma pilha por um toque acidental no fundo.
            event.preventDefault();
        }
    });
    document.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') inventoryTouchGesture.move({ pointerId: event.pointerId, x: event.clientX, y: event.clientY });
    });
    document.addEventListener('pointerup', event => {
        if (event.pointerType !== 'touch') return;
        const slot = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.islot');
        inventoryTouchGesture.end({ pointerId: event.pointerId, slot });
    });
    document.addEventListener('pointercancel', event => inventoryTouchGesture.pointerCancel(event.pointerId));
    window.addEventListener('blur', () => inventoryTouchGesture.cancel());
    document.addEventListener('visibilitychange', () => { if (document.hidden) inventoryTouchGesture.cancel(); });
    overlay.addEventListener('mousedown', onInventoryMouseDown);
    overlay.addEventListener('mousemove', onInventoryMouseMove);
    document.addEventListener('mousemove', onCraftDragMove);
    document.addEventListener('mouseup', event => { if (event.button === 2) cancelCraftRightDrag(); });
    window.addEventListener('blur', cancelCraftRightDrag);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelCraftRightDrag(); });
    overlay.addEventListener('keydown', onInventoryKeyDown);
}

/** Um único slot de cada grade fica no Tab; os outros são alcançados com setas. */
function resetRovingTabIndex() {
    for (const gridEl of document.querySelectorAll('#inventory [role="grid"]')) {
        focusableSlots(gridEl).forEach((slot, i) => { slot.tabIndex = i === 0 ? 0 : -1; });
    }
}

function focusableSlots(gridEl) {
    return [...gridEl.querySelectorAll('.islot')].filter(slot => slot.style.display !== 'none');
}

function focusSlot(el) {
    const gridEl = el.closest('[role="grid"]');
    if (gridEl) for (const slot of gridEl.querySelectorAll('.islot')) slot.tabIndex = -1;
    el.tabIndex = 0;
    el.focus();
}

function onInventoryKeyDown(event) {
    if (event.target.closest?.('button, input, textarea, select')) return;
    const el = event.target.closest?.('.islot');
    if (!el) return;
    const gridEl = el.closest('[role="grid"]');
    const slots = gridEl ? focusableSlots(gridEl) : [el];
    const target = nextSlotIndex({
        index: slots.indexOf(el),
        total: slots.length,
        columns: Number(gridEl?.dataset.columns) || 1,
        key: event.key,
    });
    if (target !== null) {
        event.preventDefault();
        focusSlot(slots[target]);
        return;
    }
    const action = keyToSlotAction(event.key, { shiftKey: event.shiftKey });
    if (!action) return;
    event.preventDefault();
    // Feedback visual para quem usa teclado: a pilha segurada e a dica do item
    // aparecem ao lado do slot focado, como se o mouse estivesse em cima dele.
    const rect = el.getBoundingClientRect();
    invMouse.x = rect.left + rect.width / 2;
    invMouse.y = rect.top + rect.height / 2;
    invMouse.seen = true;
    activateSlot(el, action);
    focusSlot(el);
}

function buildRecipeList() {
    recipeBook = createRecipeBook({
        root: document.getElementById('inv-recipes'),
        search: document.getElementById('recipe-search'),
        empty: document.getElementById('recipe-empty'),
        recipes: RECIPES,
        smelting: SMELT,
        fuels: FUEL,
        items: ITEMS,
        getAvailableCount: id => [...inventory.slots, ...craftInv.slots]
            .reduce((total, stack) => total + (stack?.id === id ? stack.count : 0), 0),
        onSelectCrafting: recipe => {
            const result = invFillRecipe(inventory, craftInv, recipe, craftN);
            if (result.ok) {
                renderInventory();
                return { ok: true, message: 'Ingredientes colocados na grade de criação.' };
            }
            const messages = {
                'requires-table': 'Esta receita precisa de uma bancada 3×3.',
                'inventory-full': 'Libere espaço para guardar os itens que já estão na grade.',
                'missing-items': 'Faltam ingredientes no inventário.',
            };
            return { ok: false, message: messages[result.reason] ?? 'Não foi possível preparar esta receita.' };
        },
    });
}

function setRecipeBookOpen(isOpen) {
    const panel = document.getElementById('recipe-book');
    const toggle = document.getElementById('recipe-book-toggle');
    panel.hidden = !isOpen;
    toggle.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) document.getElementById('recipe-search').focus();
}

function hoveredStack() {
    if (!invHover) return null;
    if (invHover.inv === 'creative') return creativeStack(invHover.i, true);
    if (invHover.inv === 'armor') return armorSlots[invHover.i];
    if (invHover.inv === 'main') return inventory.slots[invHover.i];
    if (invHover.inv === 'craft') return craftInv.slots[invHover.i];
    if (invHover.inv === 'chest') return station && station.chest ? station.chest.inv.slots[invHover.i] : null;
    if (invHover.inv === 'furnace') return station && station.furnace ? station.furnace.inv.slots[invHover.i] : null;
    return craftResult;
}

function updateInventoryFloaters() {
    const cursorEl = document.getElementById('inv-cursor');
    const tip = document.getElementById('inv-tooltip');
    if (cursorHeld.stack && invMouse.seen) {
        cursorEl.innerHTML = stackHtml(cursorHeld.stack);
        cursorEl.style.left = (invMouse.x - 15) + 'px';
        cursorEl.style.top = (invMouse.y - 15) + 'px';
        cursorEl.style.display = 'block';
    } else {
        cursorEl.style.display = 'none';
    }
    const hovered = hoveredStack();
    if (hovered && !cursorHeld.stack && invMouse.seen) {
        const it = ITEMS[hovered.id];
        let text = it.name + (hovered.count > 1 ? ` (x${hovered.count})` : '');
        if (it.maxDurability) text += `\nDurabilidade: ${it.maxDurability - (hovered.damage || 0)}/${it.maxDurability}`;
        if (it.food) text += `\nRecupera ${it.food.hunger} de fome`;
        if (FUEL[hovered.id]) text += `\nCombustível: ${FUEL[hovered.id]}s`;
        tip.textContent = text;
        tip.style.left = (invMouse.x + 14) + 'px';
        tip.style.top = (invMouse.y + 14) + 'px';
        tip.style.display = 'block';
    } else {
        tip.style.display = 'none';
    }
}

function renderCreativeCatalog() {
    const grid = document.getElementById('creative-items');
    const query = document.getElementById('creative-search').value;
    grid.replaceChildren();
    for (const id of creativeItems(query)) {
        const el = document.createElement('div');
        el.className = 'islot'; el.dataset.inv = 'creative'; el.dataset.index = id;
        el.setAttribute('role', 'gridcell'); el.setAttribute('aria-label', ITEMS[id].name);
        el.tabIndex = grid.children.length ? -1 : 0;
        el.innerHTML = stackHtml({ id, count: 1 });
        grid.appendChild(el);
    }
}

function applyInventoryLayout() {
    const catalogue = document.getElementById('creative-catalog');
    catalogue.hidden = !isCreative() || Boolean(station);
    if (!catalogue.hidden) renderCreativeCatalog();
    const isFurnace = !!station && station.type === 'furnace';
    const isChest = !!station && station.type === 'chest';
    document.getElementById('craft-row').style.display = (isFurnace || isChest) ? 'none' : 'flex';
    document.getElementById('inv-player').hidden = Boolean(station);
    document.getElementById('inv-armor').hidden = Boolean(station);
    document.getElementById('furnace-row').style.display = isFurnace ? 'flex' : 'none';
    document.getElementById('chest-row').style.display = isChest ? 'block' : 'none';
    document.getElementById('inv-title').textContent =
        isFurnace ? 'Forno' : isChest ? 'Baú' : station ? 'Bancada de criação (3×3)' : 'Inventário (criação 2×2)';
    document.getElementById('recipe-book-toggle').hidden = isFurnace || isChest;
    document.getElementById('inv-craft').style.gridTemplateColumns = craftGridTemplateColumns(craftN);
    craftSlotEls.forEach((el, i) => { el.style.display = i < craftN * craftN ? '' : 'none'; });
    document.getElementById('inv-craft').dataset.columns = String(craftN);
    resetRovingTabIndex();
}

// Conteúdo visual + nome acessível do slot (o rótulo só é regravado quando
// muda, para não acordar leitores de tela à toa).
function refreshSlot(el, stack) {
    updateSlotElement(el, stack);
    const label = slotLabel(stack);
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
}

function renderInventoryTouchHeld() {
    const indicator = document.getElementById('inv-touch-held');
    if (!indicator) return;
    const stack = cursorHeld.stack;
    indicator.hidden = !touchMode || !inventoryOpen || !stack;
    if (!indicator.hidden) indicator.textContent = `Segurando: ${ITEMS[stack.id].name} × ${stack.count}`;
}

function renderInventory() {
    saveManager.markDirty();
    for (let i = 0; i < armorSlotEls.length; i++) {
        const el = armorSlotEls[i], stack = armorSlots[i];
        refreshSlot(el, stack);
        if (!stack) el.innerHTML = armorPlaceholders[i];
        el.setAttribute('aria-label', `${['Capacete', 'Peitoral', 'Calças', 'Botas'][i]}: ${stack ? ITEMS[stack.id].name : 'vazio'}`);
    }
    for (let i = 0; i < 36; i++) {
        const el = invSlotEls[i];
        refreshSlot(el, inventory.slots[i]);
        el.classList.toggle('sel', i === selectedSlot);
    }
    if (station && station.type === 'chest') {
        for (let i = 0; i < 27; i++) refreshSlot(chestSlotEls[i], station.chest.inv.slots[i]);
        craftResult = null;
    } else if (station && station.type === 'furnace') {
        for (let i = 0; i < 3; i++) refreshSlot(furnaceSlotEls[i], station.furnace.inv.slots[i]);
        craftResult = null;
        updateFurnaceBars();
    } else {
        for (let i = 0; i < craftN * craftN; i++) refreshSlot(craftSlotEls[i], craftInv.slots[i]);
        craftResult = matchRecipe(craftInv, craftN);
        refreshSlot(outSlotEl, craftResult);
    }
    updateInventoryFloaters();
    renderInventoryTouchHeld();
    updateHotbarUI();
    if (station && (station.type === 'chest' || station.type === 'furnace'))
        publishLocalContainer(station.type, station.type === 'chest' ? station.chestKey : station.furnaceKey);
    recipeBook?.refreshAvailability();
    if (inventoryOpen && !station && (inventory.slots[selectedSlot]?.id || 0) !== heldId) {
        inventoryPlayerRotation?.refresh();
    }
}

function onInventoryMouseMove(e) {
    invMouse.x = e.clientX; invMouse.y = e.clientY; invMouse.seen = true;
    const el = e.target.closest('.islot');
    invHover = el ? { inv: el.dataset.inv, i: Number(el.dataset.index) } : null;
    updateInventoryFloaters();
}

function onCraftDragMove(e) {
    if (!craftRightDrag.active) return;
    if (!inventoryOpen || !(e.buttons & 2) || (station && station.type !== 'crafting')) {
        cancelCraftRightDrag();
        return;
    }
    const point = { x: e.clientX, y: e.clientY };
    const slots = craftSlotEls.slice(0, craftN * craftN).map((el, index) => {
        const rect = el.getBoundingClientRect();
        return { index, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    });
    const indices = craftSlotsAlongSegment(craftDragPoint, point, slots);
    craftDragPoint = point;
    let changed = false;
    for (const index of indices) changed = craftRightDrag.visit(index) || changed;
    if (changed) renderInventory();
    if (!cursorHeld.stack) cancelCraftRightDrag();
}

function onInventoryMouseDown(e) {
    cancelCraftRightDrag();
    if (e.target.closest('button, input, textarea, select')) return;
    e.preventDefault();
    invMouse.x = e.clientX; invMouse.y = e.clientY; invMouse.seen = true;
    const el = e.target.closest('.islot');

    if (!el) {
        if (e.target.closest('#inv-panel')) {
            if (e.button === 2 && (!station || station.type === 'crafting') && craftRightDrag.start()) {
                craftDragPoint = { x: e.clientX, y: e.clientY };
            }
            return;
        }
        const c = cursorHeld.stack;
        if (c) {
            const dmg = c.damage || 0;
            if (e.button === 0) { throwStack(c.id, c.count, dmg); cursorHeld.stack = null; }
            else if (e.button === 2) { throwStack(c.id, 1, dmg); c.count--; if (c.count <= 0) cursorHeld.stack = null; }
            renderInventory();
        }
        return;
    }

    if (e.button === 2 && el.dataset.inv === 'craft' && craftRightDrag.start(Number(el.dataset.index))) {
        craftDragPoint = { x: e.clientX, y: e.clientY };
        invHover = { inv: 'craft', i: Number(el.dataset.index) };
        renderInventory();
        if (!cursorHeld.stack) cancelCraftRightDrag();
        return;
    }
    activateSlot(el, { button: e.button, shiftKey: e.shiftKey });
}

// Uma ativação de slot — vem do mouse ou da tecla Enter/Espaço (ver
// `onInventoryKeyDown`). Recebe só `button`/`shiftKey` para não depender de um
// evento de ponteiro.
function activateSlot(el, { button = 0, shiftKey = false, touch = false } = {}) {
    const name = el.dataset.inv, i = Number(el.dataset.index);
    invHover = { inv: name, i };
    if (touch) invLastClick = { time: 0, key: '' };

    if (name === 'creative') {
        if (!isCreative() || station || cursorHeld.stack) return;
        const stack = creativeStack(i, button === 2);
        if (!stack) return;
        if (shiftKey) inventory.add(stack.id, stack.count);
        else cursorHeld.stack = stack;
        renderInventory();
        return;
    }

    if (name === 'armor') {
        let changed = false;
        if (shiftKey && !cursorHeld.stack && armorSlots[i]) {
            const stack = armorSlots[i];
            if (inventory.add(stack.id, stack.count, 0, inventory.slots.length, stack.damage || 0) === 0) { armorSlots[i] = null; changed = true; }
        } else if (button === 0 || button === 2) changed = armorClick(armorSlots, i, cursorHeld);
        if (changed) { playerArmor?.setEquipment(armorSlots); inventoryPlayerRotation?.refresh(); updateArmorUI(); }
        renderInventory();
        return;
    }

    if (name === 'out') {
        if (button === 0 || button === 2) handleOutputClick({ button, shiftKey });
        renderInventory();
        return;
    }
    if (name === 'furnace') {
        if (station && station.furnace) furnaceClick({ button, shiftKey, touch }, i);
        renderInventory();
        return;
    }

    const target = name === 'craft' ? craftInv : name === 'chest' ? station.chest.inv : inventory;
    const key = name + i;
    if (button === 0) {
        const now = performance.now();
        if (shiftKey && !cursorHeld.stack) {
            if (name === 'main' && station && station.type === 'furnace') quickToFurnace(i);
            else if (name === 'main' && station && station.type === 'chest') invQuickMove(inventory, i, station.chest.inv, 0, 27);
            else if (name === 'main' && !station && inventory.slots[i] && [0,1,2,3].some(index => !armorSlots[index] && canEquipArmor(index, inventory.slots[i]))) {
                const index = [0,1,2,3].find(index => !armorSlots[index] && canEquipArmor(index, inventory.slots[i]));
                armorSlots[index] = inventory.slots[i]; inventory.slots[i] = null;
                playerArmor?.setEquipment(armorSlots); inventoryPlayerRotation?.refresh(); updateArmorUI();
            }
            else if (name === 'main' && !station && ITEMS[inventory.slots[i]?.id]?.armorSlot) { /* slot já ocupado */ }
            else if (name === 'main') invQuickMoveToCraft(inventory, craftInv, i, craftN);
            else if (name === 'chest') invQuickMove(station.chest.inv, i, inventory, 0, 36);
            else invQuickMove(craftInv, i, inventory, 0, 36);
        }
        else if (!touch && cursorHeld.stack && invLastClick.key === key && now - invLastClick.time < 350) invCollectSame(target, cursorHeld);
        else invLeftClick(target, i, cursorHeld);
        invLastClick = touch ? { time: 0, key: '' } : { time: now, key };
    } else if (button === 2) {
        if (touch) invTouchRightClick(target, i, cursorHeld);
        else invRightClick(target, i, cursorHeld);
    }
    renderInventory();
}

function openInventory(st = null, { focusFirst = false } = {}) {
    if (!playing() || inventoryOpen) return;
    resetInputFlags();
    setRecipeBookOpen(false);
    station = st;
    craftN = st && st.type === 'crafting' ? 3 : 2;
    inventoryOpen = true;
    invHover = null;
    invMouse.seen = false;
    invLastClick = { time: 0, key: '' };
    applyInventoryLayout();
    document.getElementById('inventory').style.display = 'flex';
    if (!station) inventoryPlayerRotation.open();
    renderInventory();
    // Aberto pelo teclado: o foco entra direto no primeiro slot do inventário,
    // em vez de começar fora da grade.
    if (focusFirst) {
        const first = document.querySelector('#inv-main .islot');
        if (first) focusSlot(first);
    }
    inventoryUnlockPending = true;
    controls.unlock();
    setTimeout(() => { inventoryUnlockPending = false; }, 300);
    syncTouchUi();
}

function giveBack(s) {
    if (!s) return;
    const left = inventory.add(s.id, s.count, 0, inventory.slots.length, s.damage || 0);
    if (left > 0) throwStack(s.id, left, s.damage || 0);
}

function closeInventory(relock) {
    if (!inventoryOpen) return;
    inventoryTouchGesture?.cancel();
    cancelCraftRightDrag();
    inventoryPlayerRotation?.close();
    inventoryOpen = false;
    renderInventoryTouchHeld();
    const panel = document.getElementById('inventory');
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    setRecipeBookOpen(false);

    if (station && station.type === 'chest') setChestOpen(station.chestKey, false);

    giveBack(cursorHeld.stack);
    cursorHeld.stack = null;
    for (let i = 0; i < 9; i++) { giveBack(craftInv.slots[i]); craftInv.slots[i] = null; }
    station = null;
    furnaceDirty = false;
    craftN = 2;

    document.getElementById('inventory').style.display = 'none';
    document.getElementById('inv-cursor').style.display = 'none';
    document.getElementById('inv-tooltip').style.display = 'none';
    updateHotbarUI();
    saveGame(true);

    syncTouchUi();
    // No toque não há lock para reaver: o menu já fica escondido por playing().
    if (touchMode) {
        syncPauseMenu();
        return;
    }
    syncPauseMenu({ locked: false });
    if (relock) {
        requestLock().then(ok => {
            if (!ok) syncPauseMenu({ locked: false });
        });
    }
}

function handleInventoryKey(event) {
    if (event.target.closest('input, textarea, select') && event.code !== 'Escape') return;
    if (event.code === 'Escape' && !document.getElementById('recipe-book').hidden) {
        event.preventDefault(); event.stopPropagation(); setRecipeBookOpen(false); return;
    }
    if (event.code === 'KeyE') { event.preventDefault(); if (!event.repeat) closeInventory(true); return; }
    if (event.code === 'Escape') { event.preventDefault(); event.stopPropagation(); closeInventory(true); return; }
    if (!invHover || invHover.inv === 'out' || invHover.inv === 'furnace' || cursorHeld.stack) return;
    if (event.code.startsWith('Digit')) {
        const n = parseInt(event.key);
        if (n >= 1 && n <= 9 && invHover.inv === 'main') { invSwapHotbar(inventory, invHover.i, n - 1); renderInventory(); }
        else if (n >= 1 && n <= 9 && invHover.inv === 'chest' && station && station.chest) {
            const cs = station.chest.inv.slots;
            [cs[invHover.i], inventory.slots[n - 1]] = [inventory.slots[n - 1], cs[invHover.i]];
            renderInventory();
        }
    } else if (event.code === 'KeyQ') {
        const inv = invHover.inv === 'main' ? inventory : invHover.inv === 'chest' ? station.chest.inv : craftInv;
        const s = inv.slots[invHover.i];
        if (s) {
            throwStack(s.id, 1, s.damage || 0);
            inv.removeOne(invHover.i);
            renderInventory();
        }
    }
}

// =====================================================================
// 5E. CICLO DE DIA E NOITE
// =====================================================================
const worldClock = createWorldClock({ dayLength: DAY_LENGTH, initialTime: START_TIME });
let hemiLight, sunLight;

function updateWorldClock(dt) {
    worldClock.advance(dt);
}

const skyFrame={scene:null,camera:null,hemiLight:null,sunLight:null,handAmbient:null,worldTime:0,underwater:false,rainIntensity:0};
function updateSky() {
    skyFrame.scene=scene;skyFrame.camera=camera;skyFrame.hemiLight=hemiLight;
    skyFrame.sunLight=sunLight;skyFrame.handAmbient=handAmbient;skyFrame.worldTime=worldClock.time;
    skyFrame.underwater=world?.water.headInWater;skyFrame.rainIntensity=world?.rain?.weather.intensity??0;
    worldSky.update(skyFrame);
    if (world) {
        const water = world.water.surfaceMaterial.uniforms;
        water.horizonColor.value.copy(scene.fog.color);
        water.lightDirection.value.copy(sunLight.position).normalize();
        water.lightColor.value.copy(sunLight.color).multiplyScalar(sunLight.intensity);
        water.daylight.value = worldSky.day;
    }
}

// =====================================================================
// 5E2. AMBIENTE (VENTO E GRILOS)
// =====================================================================
// O ambiente não é trilha: são fases curtas e espaçadas (silêncio, vento,
// grilos, às vezes os dois). A descoberta do que existe no lugar/hora, a
// aplicação com fade e o som dos passos/batidas concentram-se no motor de áudio
// (src/audio/sound-engine.js). A criação do motor e do controlador de vibração
// acontece logo abaixo da definição de `dead` (todos os estados que ele lê já
// existem; o que ainda não existe entra por getter).

// ---------------------------------------------------------------------
// Vento visível: o capim balança com o mesmo vento que se ouve.
// A intensidade vem da fase do ambiente (já multiplicada pela altitude), com
// rampa — sem isso o capim pararia de um quadro para o outro no fim da fase.
// Pausa, menu e aba escondida congelam o vento em vez de zerá-lo.
const windState = { time: 0, level: 0 };
let caveSoundLevel = -1;

/** O som depende da iluminação efetiva do voxel, não apenas da altitude. */
function updateCaveAmbience() {
    let level = 0;
    if (world && playing() && !dead && !document.hidden && !world.water?.headInWater) {
        const p = player.pos;
        const x = Math.floor(p.x);
        const y = Math.floor(p.y + player.eye);
        const z = Math.floor(p.z);
        if (y >= 0 && y < WORLD_HEIGHT) {
            const chunk = world.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
            if (chunk) {
                const sky = chunk.skyLight[idx(x - chunk.cx * CHUNK_SIZE, y, z - chunk.cz * CHUNK_SIZE)];
                const surface = world.generator.heightAt(x, z);
                level = caveAmbienceLevel({
                    skyLight: sky, playerY: p.y, surfaceY: surface,
                    submerged: Boolean(world.water?.headInWater),
                });
            }
        }
    }
    // Quantização reduz agendamentos WebAudio sem tornar o fade perceptível.
    const quantized = Math.round(level * 8) / 8;
    if (Math.abs(quantized - caveSoundLevel) < 0.12) return;
    caveSoundLevel = quantized;
    audio.setCaveLevel(quantized);
}
// Direção do vento do mundo; preenchida em init() (o pó e o capim leem daqui).
let windDirection = { x: 1, z: 0 };

function updateGrassWind(dt) {
    if (!playing() || dead || document.hidden) return;
    windState.time += dt;
    windState.level = windStep(windState.level, windTargetFor(soundEngine.getAmbientLevels()), dt);
    updateWindSway(tallGrassMaterials, windState.time, windState.level);
    updateTallGrassLighting(tallGrassMaterials,windState.time);
}

// =====================================================================
// 5E3. CACHOEIRA (O ÚNICO LAÇO QUE DEPENDE DO LUGAR)
// =====================================================================
// Vento e grilos são fases sorteadas; cachoeira é geografia: existe onde há
// água caindo e o volume é a distância. A busca em volta do jogador roda ~3x por
// segundo (alguns milhares de leituras de bloco) e o ganho entra por fade, com
// histerese para não piscar quando o jogador anda na borda do alcance.
const waterfallState = createWaterfallSoundState();
let waterfallTarget = 0;
let waterfallApplied = 0;
let waterfallScanAt = 0;

function updateWaterfall(dt) {
    if (!world || !playing() || dead || document.hidden) {
        waterfallTarget = 0;
    } else {
        const now = performance.now() * 0.001;
        if (now >= waterfallScanAt) {
            waterfallScanAt = now + 0.35;
            waterfallTarget = waterfallGain(scanWaterfall(world, player.pos));
        }
    }
    const step = updateWaterfallSound(waterfallState, waterfallTarget, dt);
    // Mesma economia do ambiente: só reescreve o grafo quando o ganho muda de
    // verdade (um `setTargetAtTime` por quadro reiniciaria o fade sem parar).
    if (step.action === 'stop' || Math.abs(step.gain - waterfallApplied) >= 0.01) {
        waterfallApplied = step.gain;
        audio.setWaterfallLevel(step.gain);
    }
}

// =====================================================================
// 5F. NUVENS VOXEL
// =====================================================================
// =====================================================================
// 6. ESTADO GERAL
// =====================================================================
let zombiePopulation = null;
let zombieVisibility;
let contactShadows = null;
let camera, swimCamera, thirdCamera, playerModel, firstPersonBody, playerArmor, playerHeldItem, scene, renderer, controls, world, creatureSystem, sheepSystem, fallingLeaves, tallGrassMaterial, tallGrassMaterials = [];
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
const targetRayHit={x:0,y:0,z:0,nx:0,ny:0,nz:0,type:0,dist:0};
// A direção de mira do último `updateTarget`, nos dois modos (mouse ou toque):
// é ela que leva o `dist` do raycast ao ponto exato de contato sobre a face —
// a origem das lascas de cada batida.
const miningAimDir = new THREE.Vector3(0, 0, -1);
const WORLD_RAYCAST_ACCESS = {
    getBlock: (x, y, z) => world.getBlock(x, y, z),
    isIgnoredBlock: type => WaterSystem.isBlock(type),
};
const meshFrustum=new THREE.Frustum(),meshViewProjection=new THREE.Matrix4(),meshChunkBox=new THREE.Box3();
function chunkVisibleForMeshing(chunk){
    const x=chunk.cx*CHUNK_SIZE,z=chunk.cz*CHUNK_SIZE;
    meshChunkBox.min.set(x,0,z);meshChunkBox.max.set(x+CHUNK_SIZE,(chunk.maxY??WORLD_HEIGHT-1)+1,z+CHUNK_SIZE);
    return meshFrustum.intersectsBox(meshChunkBox);
}
const selectionCenter = new THREE.Vector3(0, -2, 0);
// Brilho do lugar onde está o bloco mirado (0 no breu, 1 sob sol): é ele que
// atenua a tinta e a opacidade do destaque, para o voxel apontado não parecer
// aceso dentro de uma caverna fechada ([[world-block-selection.js]]). Estado
// compartilhado por todos os materiais patched — uma escrita por quadro.
const selectionGlow = createSelectionGlow();
const selectionLightSample = { sky: 0, block: 0 };
let currentHit = null;
const tmpDir = new THREE.Vector3();
const creatureAim = new THREE.Vector3();
const yawEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const look = { yaw: 0, pitch: 0, spikes: 0, maxDelta: 0 };

// =====================================================================
// 4F. TOQUE (SEM POINTER LOCK)
// =====================================================================
// No desktop o jogo começa quando o mouse é capturado; no toque não existe
// pointer lock, então `touchActive` faz o papel de "estou jogando". Um único
// `playing()` decide o que antes era `controls.isLocked`, para não haver duas
// verdades espalhadas pelo arquivo.
const urlParams = new URLSearchParams(location.search);
const touchMode = urlParams.has('touch')
    ? urlParams.get('touch') !== '0'
    : isTouchDevice({
        maxTouchPoints: navigator.maxTouchPoints ?? 0,
        coarsePointer: matchMedia('(pointer: coarse)').matches,
        touchEvent: 'ontouchstart' in window,
    });
let touchActive = false;
const touchStandalone = () => Boolean(navigator.standalone) || Boolean(window.matchMedia?.('(display-mode: standalone)').matches);
const touchImmersive = createTouchImmersive({
    doc: document, screen: window.screen, isStandalone: touchStandalone,
});
let touchPortraitHinted = false;
let touchFullscreenHinted = false;
// Reaproveita um gesto explícito de voltar ao jogo, sem reconquistar a tela
// cheia sozinha após o navegador ou o usuário a ter encerrado.
function restoreTouchFullscreen() {
    if (!touchActive || document.fullscreenElement || touchStandalone()) return;
    touchImmersive.enter().then(() => { if (touchActive) hintTouchPortrait(); });
}
function hintTouchPortrait() {
    const portrait = isPortraitViewport(window.innerWidth, window.innerHeight);
    if (!portrait) { touchPortraitHinted = false; return; }
    if (touchActive && !touchPortraitHinted) {
        touchPortraitHinted = true;
        showToast('Gire o celular para jogar na horizontal', 4000);
    }
}
window.addEventListener('resize', hintTouchPortrait);
// Último tipo de ponteiro usado: decide se "Jogar" pede lock ou vira toque.
let lastPointerKind = 'touch';
if (touchMode) {
    document.body.classList.add('touch-mode');
    const touchHint = document.getElementById('menu-touch-hint');
    if (touchHint) touchHint.style.display = 'block';
}
// Estado do joystick: onde o dedo começou e onde está agora.
const touchStick = { pointerId: null, centerX: 0, centerY: 0, x: 0, y: 0 };
// Arrasto de olhar: um dedo na tela (fora dos controles) gira a câmera. O mesmo
// dedo, se ficar parado, vira toque curto (golpear) ou segurar (cavar) — ver
// `touchGesture()` em world-touch-controls.js.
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
// O modo sem mira só mantém o ponto enquanto um gesto está ativo.
let touchAimMode = 'center';
const touchAim = { on: false, x: 0, y: 0, dir: new THREE.Vector3() };
const touchRaycaster = new THREE.Raycaster();
const touchNdc = new THREE.Vector2();
function clearTouchAim() { touchAim.on = false; }
function fingerAimEnabled() { return touchActive && touchAimMode === 'finger'; }
function setFingerAim(x, y) { touchAim.x = x; touchAim.y = y; touchAim.on = true; }

// Layout de toque vindo das opções: multiplicador de tamanho (CSS
// `--touch-scale`, que o joystick, os botões e a hotbar leem) e o lado em que
// ficam os controles. É aplicado em `applyGameSettings`, que roda no começo e a
// cada mudança — mexer no ESC muda na hora.
let touchScale = 1;

// Quanto o dedo gira por pixel arrastado: a base de world-touch-controls.js
// multiplicada pela opção "Sensibilidade do olhar" (80% de fábrica). É lida a
// cada mudança de opção, então mexer no ESC gira na hora, sem recarregar.
let touchLookScale = touchLookSensitivity(GAME_SETTINGS);

// --- posição livre dos controles ------------------------------------------
// Cada peça guarda um deslocamento em % da tela (world-touch-positions.js). O
// CSS recebe o deslocamento em `--touch-dx/--touch-dy`, somado ao lugar natural
// da grade: quem nunca arrastou nada vê o layout de sempre.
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

// Mede os controles de verdade, inclusive escala, canhoto e posições livres.
// Se não houver espaço para nove casas tocáveis, conserva o HUD elevado.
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

// Arrasto de uma peça no modo de edição. O retângulo "natural" (sem
// deslocamento) é medido uma vez no começo: é a partir dele que o clamp sabe
// quanto a peça ainda pode andar antes de sair da tela.
const touchDrag = { pointerId: null, piece: null, el: null, rect: null, natural: null, start: null, offset: null };

function beginPieceDrag(event, piece, el) {
    if (!touchEditing) return false;
    if (touchDrag.pointerId !== null) return false;
    event.preventDefault();
    event.stopPropagation();
    const offset = { x: parseFloat(el.style.getPropertyValue('--touch-dx')) || 0,
        y: parseFloat(el.style.getPropertyValue('--touch-dy')) || 0 };
    const rect = el.getBoundingClientRect();
    touchDrag.pointerId = event.pointerId;
    touchDrag.piece = piece;
    touchDrag.el = el;
    touchDrag.rect = { width: rect.width, height: rect.height };
    touchDrag.natural = { left: rect.left - offset.x, top: rect.top - offset.y };
    touchDrag.start = { x: event.clientX, y: event.clientY };
    touchDrag.offset = offset;
    el.classList.add('dragging');
    el.setPointerCapture?.(event.pointerId);
    return true;
}

function movePieceDrag(event) {
    if (touchDrag.pointerId === null || event.pointerId !== touchDrag.pointerId) return;
    event.preventDefault();
    const viewport = viewportSize();
    const bounds = touchSafeBounds();
    const next = clampOffsetPx({
        naturalLeft: touchDrag.natural.left - bounds.left,
        naturalTop: touchDrag.natural.top - bounds.top,
        width: touchDrag.rect.width,
        height: touchDrag.rect.height,
        offsetX: touchDrag.offset.x + (event.clientX - touchDrag.start.x),
        offsetY: touchDrag.offset.y + (event.clientY - touchDrag.start.y),
        viewportWidth: bounds.right - bounds.left,
        viewportHeight: bounds.bottom - bounds.top,
        margin: 0,
    });
    const current = touchDrag.el.getBoundingClientRect();
    const left = touchDrag.natural.left + next.x, top = touchDrag.natural.top + next.y;
    const candidate = { left, top, right: left + touchDrag.rect.width, bottom: top + touchDrag.rect.height };
    const others = visibleTouchPieces().filter(entry => entry.piece !== touchDrag.piece).map(entry => entry.rect);
    if (!touchMoveAllowed(current, candidate, others)) {
        touchDrag.el.classList.add('touch-blocked');
        showTouchCollisionStatus(true);
        return;
    }
    touchDrag.el.classList.remove('touch-blocked');
    touchPositions[touchDrag.piece] = offsetPercent(next, viewport);
    touchDrag.el?.style.setProperty('--touch-dx', `${next.x.toFixed(1)}px`);
    touchDrag.el?.style.setProperty('--touch-dy', `${next.y.toFixed(1)}px`);
    showTouchCollisionStatus();
    updateTouchHotbar();
}

function endPieceDrag(event) {
    if (touchDrag.pointerId === null) return;
    if (event && event.pointerId !== touchDrag.pointerId) return;
    touchDrag.el?.classList.remove('dragging', 'touch-blocked');
    touchDrag.pointerId = null;
    touchDrag.piece = null;
    touchDrag.el = null;
    showTouchCollisionStatus();
    // grava a cada solta: se o navegador fechar, o que ficou arrastado ficou
    touchPositions = saveTouchPositions(touchPositions);
}

// Modo de edição: o mundo fica pausado atrás (borrado), a hotbar sai da frente e
// os controles viram peças arrastáveis. Quem entra é a tela de opções, pelo
// evento TOUCH_EDIT_EVENT.
function setTouchEditing(on) {
    if (!touchMode || touchEditing === on) return;
    // O modo de edição é da pausa: entrar com o mundo correndo deixaria o jogo
    // rodando atrás de peças arrastáveis (e o jogador parado sem saber por quê).
    if (on && playing()) return;
    touchEditing = on;
    document.body.classList.toggle('touch-editing', on);
    endPieceDrag();
    resetInputFlags();
    if (on) applyTouchPositions();
    syncPauseMenu();
    showTouchCollisionStatus();
}

function applyTouchLayout(settings = GAME_SETTINGS) {
    const state = touchLayoutState(settings);
    touchScale = state.size;
    touchAimMode = settings.touchAimMode === 'finger' ? 'finger' : 'center';
    if (!fingerAimEnabled()) clearTouchAim();
    document.body.classList.toggle('touch-aim-finger', fingerAimEnabled());
    const hint = document.getElementById('touch-hint');
    if (hint) hint.textContent = touchAimMode === 'finger'
        ? 'Arraste para olhar · toque ou segure no alvo · mão para usar'
        : 'Arraste para olhar · toque para golpear · segure para cavar pela mira · mão para usar';
    const menuHint = document.getElementById('menu-touch-hint');
    if (menuHint) menuHint.textContent = touchAimMode === 'finger'
        ? 'No toque: joystick à esquerda; arraste para olhar, toque ou segure no alvo. Use o botão da mão para usar ou colocar.'
        : 'No toque: joystick à esquerda; arraste para olhar, toque para golpear e segure para cavar pela mira central. Use o botão da mão para usar ou colocar.';
    document.body.classList.toggle('touch-left', state.lefty);
    document.body.classList.toggle('touch-right', !state.lefty);
    document.body.style.setProperty('--touch-scale', String(state.size));
    haptics.setHapticOn(vibrationEnabled(settings));
    touchLookScale = touchLookSensitivity(settings);
}

function playing() {
    return Boolean(controls?.isLocked) || touchActive;
}

// Zera os mesmos botões lógicos que o teclado controla. Usado ao sair do jogo,
// pausar, abrir inventário e morrer — em qualquer caminho ninguém fica andando
// sozinho com um dedo que já saiu da tela.
function resetInputFlags() {
    ({ moveForward, moveBackward, moveLeft, moveRight, jumpHeld, swimStrokeLocked,
        isSprinting, wantToCrouch, leftHeld, mouseLeftHeld } =
        resetInputState({ pressedKeys, mining, eat }));
    swordSwing.itemId = null;
    touchBreakPointerId = null;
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

// A UI de toque só aparece quando o jogador está de fato jogando por toque —
// menu de pausa, inventário e tela de morte continuam sendo telas de dedo, mas
// sem joystick por cima.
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
const MAX_EVENT_DELTA = 350;
const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const LOOK_SPEED = 0.002;
// A sensibilidade é lida a cada movimento (a tela de opções pode mudá-la com o
// jogo rodando), então fica numa variável, não numa constante.
let LOOK_SENSITIVITY = GAME_SETTINGS.sensitivity;
const MAX_PITCH = Math.PI / 2 - 0.02;
// Deitado na cama o olhar sobe para o céu: é o ângulo da cabeça no travesseiro.
const LIE_PITCH = 1.15;

let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false;
let jumpHeld = false, swimStrokeLocked = false, isSprinting = false, wantToCrouch = false, isCrouching = false;
const pressedKeys = new Set();
let inputBindings = loadInputBindings();
const bindingCode = (action) => inputBindings[action] || DEFAULT_INPUT_BINDINGS[action];
onInputBindingsChange((next) => {
    inputBindings = next;
    // Evita tecla presa quando o bind muda no meio do jogo.
    resetInputFlags();
});

const player = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    onGround: false,
    height: H_STAND,
    eye: EYE_STAND,
    fallDistance: 0,
};
const spawnPoint = new THREE.Vector3();

// A passada: uma fase só para o som do passo, o braço e o balanço da visão.
const gait = createGait();
const locomotion = createLocomotion();
let locomotionRig;
const swimState = createSwimState();
let cameraGaitRoll = 0;
const cameraRight = new THREE.Vector3();
// Janela do pulo tardio (coyote time): ver player-jump.js.
const jumpState = createJumpState();
const waterAudio = createWaterAudioState();
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {audio.setRainLevel(0, false);clearSuffocationFeedback();}
});
// O `nextGrassStep` (escolha do arquivo de grama) vive no motor de áudio
// (src/audio/sound-engine.js); aqui só se pré-carregam os arquivos.
void audio.preload(GRASS_STEP_SAMPLES);

let selectedSlot = 0;
const inventory = new Inventory(PLAYER_INVENTORY_SIZE);
let leftHeld = false;
let mouseLeftHeld = false;
let touchBreakPointerId = null;
function syncAttackHeld() {
    leftHeld = attackHeld({ mouse: mouseLeftHeld, button: touchBreakPointerId !== null, gesture: touchLook.mode === 'hold' });
}

// Status
let health = MAX_HEALTH, hunger = MAX_HUNGER, saturation = 5, exhaustion = 0;
let breath = MAX_BREATH, breathTimer = 0;
let regenTimer = 0, starveTimer = 0, invuln = 0, hurtFlash = 0;
let dead = false;

// Vibração: só no modo toque, só com a opção ligada e só onde o aparelho sabe
// vibrar (o Safari do iPhone não sabe). A síntese dos padrões e a ligação com
// o aparelho concentram-se em src/audio/haptics.js; aqui só se cria o
// controlador e se desentam as funções que o jogo chama no ponto de cada
// acontecimento.
const haptics = createHaptics({
    touchMode,
    navigator,
    initialOn: vibrationEnabled(GAME_SETTINGS),
});
const { haptic, stopHaptics } = haptics;

// Motor de áudio: ambiente (vento/gritos), batida de mineração e passos. Todo
// estado mutável do jogo entra por getter (audio, player, world, mira, fase),
// então o motor não depende de `game.js` e não há dependência circular.
const soundEngine = createSoundEngine({
    getAudio: () => audio,
    getPlayer: () => player,
    getWorld: () => world,
    getCurrentHit: () => currentHit,
    ID,
    getDay: () => worldSky.day,
    WATER_LEVEL,
    playing,
    isDead: () => dead,
    isHidden: () => document.hidden,
    isSprinting: () => isSprinting,
    isCrouching: () => isCrouching,
    haptic,
});
const { applyAmbientLevels, updateAmbient, playMiningHits, playFootsteps } = soundEngine;

let hungerStageShown = 'ok';
const eat = { active: false, progress: 0, slot: -1, id: 0, lastStage: 0 };
const pendingAppleCrumbBites = [];
const hurtEl = document.getElementById('hurt');
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const suffocationFeedback=createSuffocationFeedback({overlay:document.getElementById('suffocation-overlay'),audio});
function clearSuffocationFeedback(){
    suffocationFeedback.clear();player.suffocationTimer=0;
    hurtEl.style.opacity=GAME_SETTINGS.hurtFlash==='off'?'0':String(hurtFlash);
}
function syncSuffocationFeedback(visualEye){
    if(dead||document.hidden||!worldSaveReady){suffocationFeedback.clear();return;}
    const p=player.pos,eyeY=p.y+player.eye;
    const id=getSuffocatingBlockId(world,visualEye.x,visualEye.y,visualEye.z);
    const headId=getSuffocatingBlockId(world,p.x,eyeY,p.z);
    const blockId=id??headId;
    if(blockId===null){suffocationFeedback.clear();return;}
    // Luz da célula opaca costuma ser zero; considera a vizinhança imediata.
    const x=Math.floor(id!==null?visualEye.x:p.x),y=Math.floor(id!==null?visualEye.y:eyeY),z=Math.floor(id!==null?visualEye.z:p.z);
    let light=0;
    for(let i=0;i<7;i++){
        const sample=readObjectLight(x+(i===1?1:i===2?-1:0),y+(i===3?1:i===4?-1:0),z+(i===5?1:i===6?-1:0));
        if(sample)light=Math.max(light,sample.block,sample.sky*worldSky.day);
    }
    suffocationFeedback.setBlock(blockId,light/15,headId!==null);
}
const deathEl = document.getElementById('death');

let prevTime = performance.now();
const perf = { t: 0, frames: 0, sum: 0, worst: 0, avg: 0, worstShown: 0, buildMs: 0, fps: 0, long: 0, lastLong: '—', ctxLost: 0 };
let deviceDpr = window.devicePixelRatio || 1;
let deviceScreenWidth = window.screen?.width || 0;
let fxaa;
const gfx = createWorldGraphicsQuality({
    max: automaticPixelRatio({ devicePixelRatio: deviceDpr, screenWidth: deviceScreenWidth,
        fxaa: GAME_SETTINGS.fxaa !== 'off', mode: GAME_SETTINGS.graphics, override: FORCED_PIXEL_RATIO }),
    min: FORCED_PIXEL_RATIO === 1 ? 1 : 0.5,
    notify: showToast,
});
const cycleQuality = () => gfx.cycle();
document.addEventListener('visibilitychange', () => {
    gfx.resetTiming();
    perf.t = 0; perf.frames = 0; perf.sum = 0; perf.worst = 0;
});

// Resolução de renderização (world-render-resolution.js). "Janela (nativa)"
// devolve o canvas ao tamanho da tela com a escala de qualidade; uma resolução
// fixa desenha exatamente aqueles pixels e o CSS estica a imagem para a tela
// toda. O navegador não deixa a página mudar a resolução do sistema — o que dá
// para escolher é onde o jogo desenha.
let resolutionMode = GAME_SETTINGS.resolution;
// Tela cheia pedida pela resolução (e não pelo jogador): só saímos dela quando
// formos nós que entramos, para não derrubar um F11 escolhido à mão.
let resolutionFullscreen = false;
// O pedido de tela cheia é assíncrono; arrastar a barra dispara um por degrau,
// e sem esta trava cada passo empilharia outro pedido.
let resolutionFullscreenPending = false;

// A tela de opções grava em world-game-settings e avisa; aqui só se aplica o
// que dá para aplicar sem recarregar o mundo. A distância de render fica de
// fora de propósito: mudar chunks ao vivo é outro assunto (vale no próximo).
const QUALITY_FROM_SETTING = { auto: 'auto', max: 'max', 0.75: 0.75, 0.5: 0.5 };

// Aplica a resolução escolhida no renderer. Em "Janela" é o caminho de sempre
// (tamanho da tela × escala de qualidade); numa resolução fixa o buffer tem
// exatamente aqueles pixels, `pixelRatio` 1, e o CSS estica para a tela toda —
// o mesmo que trocar a resolução num jogo de PC, só que dentro do canvas.
// Maior buffer que a GPU do aparelho aceita. Pedir mais não deixa a imagem
// melhor: o navegador recusa e o resultado fica indefinido.
function deviceRenderLimit() {
    const max = Number(renderer?.capabilities?.maxTextureSize);
    return max > 0 ? max : undefined;
}

function refreshDprLimit() {
    deviceDpr = window.devicePixelRatio || 1;
    deviceScreenWidth = window.screen?.width || 0;
    gfx.setMax(automaticPixelRatio({ devicePixelRatio: deviceDpr, screenWidth: deviceScreenWidth,
        fxaa: GAME_SETTINGS.fxaa !== 'off', mode: gfx.mode,
        headroom: gfx.headroom, override: FORCED_PIXEL_RATIO }));
}

function syncFXAA() {
    fxaa?.setEnabled(GAME_SETTINGS.fxaa !== 'off' && gfx.fxaaAllowed);
}

let appliedRenderTarget = null;
function applyRenderResolution({ buffer = true } = {}) {
    refreshDprLimit();
    if (!renderer) return;
    const target = renderTarget(resolutionMode, {
        width: window.innerWidth,
        height: window.innerHeight,
        scale: gfx.scale,
        limit: deviceRenderLimit(),
        lockedPixelRatio: FORCED_PIXEL_RATIO === 1 ? 1 : null,
    });
    const canvasEl = renderer.domElement;
    const sizeChanged = buffer && (!appliedRenderTarget || appliedRenderTarget.auto !== target.auto ||
        appliedRenderTarget.width !== target.width || appliedRenderTarget.height !== target.height);
    const ratioChanged = buffer && renderer.getPixelRatio() !== target.pixelRatio;
    if (ratioChanged) renderer.setPixelRatio(target.pixelRatio);
    if (target.auto) {
        canvasEl.style.removeProperty('display');
        if (sizeChanged) renderer.setSize(target.width, target.height);
    } else {
        // `updateStyle = false`: o tamanho do buffer é nosso, o CSS também
        if (sizeChanged) renderer.setSize(target.width, target.height, false);
        canvasEl.style.display = 'block';
        canvasEl.style.width = `${window.innerWidth}px`;
        canvasEl.style.height = `${window.innerHeight}px`;
    }
    // a câmera enxerga a proporção do buffer; o esticamento vem depois, no CSS
    const aspect = renderAspect(target);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    if (thirdCamera) { thirdCamera.aspect = aspect; thirdCamera.updateProjectionMatrix(); }
    // a mão é desenhada noutra cena; ela precisa da mesma proporção
    if (handCamera) {
        handCamera.aspect = aspect;
        handCamera.updateProjectionMatrix();
    }
    if (buffer) {
        appliedRenderTarget = target;
        gfx.consumePending();
    }
    syncFXAA();
    if (sizeChanged || ratioChanged) fxaa?.resize();
}

// O navegador não muda a resolução da janela, mas deixa a página ocupar a tela
// toda — então escolher uma resolução fixa pede tela cheia. Só aqui, num clique
// do jogador (o navegador exige gesto) e só quando a escolha muda de verdade.
function requestResolutionFullscreen(value) {
    const fixed = resolutionSize(value) !== null;
    try {
        if (fixed && !document.fullscreenElement && !resolutionFullscreenPending) {
            resolutionFullscreen = true;
            resolutionFullscreenPending = true;
            const request = document.documentElement.requestFullscreen?.();
            if (request && typeof request.then === 'function') {
                request.then(
                    () => { resolutionFullscreenPending = false; },
                    () => { resolutionFullscreenPending = false; resolutionFullscreen = false; },
                );
            } else {
                resolutionFullscreenPending = false;
                resolutionFullscreen = false;
            }
        } else if (!fixed && resolutionFullscreen && document.fullscreenElement) {
            resolutionFullscreen = false;
            document.exitFullscreen?.()?.catch?.(() => {});
        }
    } catch {
        // Safari de iPhone não tem requestFullscreen: a resolução vale, a tela cheia não
        resolutionFullscreen = false;
    }
}

document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) resolutionFullscreen = false;
    touchImmersive.onFullscreenChange();
});

// O aviso diz o tamanho que foi aplicado de verdade: num aparelho que não
// aceita 4K, o jogo desenha no teto da GPU e a mensagem conta isso.
function resolutionMessage(value) {
    if (resolutionSize(value) === null) return `Resolução: ${resolutionLabel(value)}`;
    const target = renderTarget(value, { limit: deviceRenderLimit() });
    const applied = `${target.width}×${target.height}`;
    return target.clamped ? `Resolução: ${applied} (limite do aparelho)` : `Resolução: ${applied}`;
}

let appliedRenderDistance = GAME_SETTINGS.renderDistance;
function applyGameSettings(settings, { quiet = false } = {}) {
    GAME_SETTINGS.sensitivity = settings.sensitivity;
    GAME_SETTINGS.fov = settings.fov;
    GAME_SETTINGS.volume = settings.volume;
    GAME_SETTINGS.uiScale = settings.uiScale;
    // Brilho: o expoente da gama vai direto para o uniform que o renderer já
    // manda a todos os materiais — trocar de valor é só isso.
    GAME_SETTINGS.brightness = settings.brightness;
    if (renderer) renderer.toneMappingExposure = gammaForBrightness(settings.brightness);
    // Efeitos: os cinco on/off entram no snapshot que o laço de animação lê a
    // cada quadro; as nuvens levam a notícia na hora (a malha pode já estar na
    // cena, e o valor persiste para quando o próximo mundo carregar).
    GAME_SETTINGS.fxaa = settings.fxaa;
    GAME_SETTINGS.particles = settings.particles;
    if (settings.particles === 'off') {
        world?.rain?.splashes.clear();
        creatureSystem?.dust.clear();
    }
    GAME_SETTINGS.clouds = settings.clouds;
    GAME_SETTINGS.leaves = settings.leaves;
    GAME_SETTINGS.cameraBob = settings.cameraBob;
    GAME_SETTINGS.hurtFlash = settings.hurtFlash;
    worldClouds.setVisible(settings.clouds !== 'off');
    applyUiScale(settings);
    // Toque: lado e tamanho dos controles valem na hora, inclusive com o dedo
    // já no joystick (o raio é lido a cada movimento).
    applyTouchLayout(settings);
    LOOK_SENSITIVITY = settings.sensitivity;
    audio.setVolume?.(settings.volume);
    const mode = QUALITY_FROM_SETTING[settings.graphics];
    if (mode !== undefined && gfx.mode !== mode) gfx.setMode(mode, { quiet });
    // Resolução de renderização: vale na hora, e numa resolução fixa pede tela
    // cheia (esticar para a janela pequena não é o que o jogador escolheu).
    const resolutionChanged = settings.resolution !== resolutionMode;
    if (resolutionChanged) gfx.resetTiming();
    resolutionMode = settings.resolution;
    GAME_SETTINGS.resolution = settings.resolution;
    applyRenderResolution();
    if (resolutionChanged) {
        requestResolutionFullscreen(resolutionMode);
        if (!quiet) showToast(resolutionMessage(resolutionMode), 3000);
    }
    // A distância de render é a única que não muda com o mundo rodando. Em vez
    // de escrever isso na tela o tempo todo, avisa no momento em que muda.
    if (settings.renderDistance !== appliedRenderDistance) {
        appliedRenderDistance = settings.renderDistance;
        if (!quiet) showToast('Distância de render vale ao entrar no próximo mundo');
    }
}
applyGameSettings(GAME_SETTINGS, { quiet: true });
onGameSettingsChange(settings => applyGameSettings(settings));
applyTouchPositions();

// A tela de opções mora em outro módulo (world-menu.js): o pedido de edição e o
// "Restaurar padrões" chegam aqui por evento no documento.
document.addEventListener(TOUCH_EDIT_EVENT, () => setTouchEditing(true));
document.addEventListener(TOUCH_RESET_EVENT, () => {
    touchPositions = loadTouchPositions();
    applyTouchPositions();
});
// Girar o celular muda a relação % ↔ px: reaplica em vez de deixar a peça torta.
window.addEventListener('resize', () => endPieceDrag());
window.addEventListener('resize', applyTouchPositions);

// =====================================================================
// 7. HUD E STATUS DE SOBREVIVÊNCIA
// =====================================================================
const uiShown = { h: -1, f: -1, b: -1, armor: -1, breathVisible: null };
const survivalIcons = { hearts: [], food: [], bubbles: [], armor: [] };

function ensureSurvivalIcons(bar, cache, className) {
    if (cache.length) return;
    for (let i = 0; i < 10; i++) {
        const icon = document.createElement('div');
        icon.className = className;
        bar.appendChild(icon);
        cache.push(icon);
    }
}

function updateSurvivalIcons(cache, kind, value) {
    for (let i = 0; i < 10; i++) {
        const state = value >= (i + 1) * 2 ? '' : value >= i * 2 + 1 ? 'half' : 'empty-stat';
        const className = state ? `${kind} ${state}` : kind;
        if (cache[i].className !== className) cache[i].className = className;
    }
}

function updateBreathUI() {
    const breathBar = document.getElementById('breath-bar');
    if (!breathBar) return;
    const visible = !(breath >= MAX_BREATH && !world.water.headInWater);
    if (uiShown.breathVisible !== visible) {
        breathBar.style.display = visible ? 'flex' : 'none';
        uiShown.breathVisible = visible;
    }
    setAriaLabel(breathBar, statusLabels({
        health, hunger, breath, maxHealth: MAX_HEALTH, maxHunger: MAX_HUNGER, maxBreath: MAX_BREATH,
    }).breath);
    if (!visible || uiShown.b === breath) return;
    ensureSurvivalIcons(breathBar, survivalIcons.bubbles, 'bubble');
    for (let i = 0; i < 10; i++) {
        const className = breath > i * 2 ? 'bubble' : 'bubble empty-stat';
        if (survivalIcons.bubbles[i].className !== className) survivalIcons.bubbles[i].className = className;
    }
    uiShown.b = breath;
}

function updateArmorUI() {
    const bar = document.getElementById('armor-bar');
    if (!bar) return;
    const points = armorPoints(armorSlots);
    bar.hidden = points === 0;
    setAriaLabel(bar, `Armadura: ${points} de 20`);
    if (points > 0 && points !== uiShown.armor) {
        ensureSurvivalIcons(bar, survivalIcons.armor, 'armor-stat');
        updateSurvivalIcons(survivalIcons.armor, 'armor-stat', points);
    }
    uiShown.armor = points;
}

function updateSurvivalUI() {
    document.getElementById('survival-hud').style.display = isCreative() ? 'none' : '';
    const healthBar = document.getElementById('health-bar');
    const hungerBar = document.getElementById('hunger-bar');
    if (!healthBar || !hungerBar) return;
    updateBreathUI();
    updateArmorUI();
    if (health !== uiShown.h) {
        ensureSurvivalIcons(healthBar, survivalIcons.hearts, 'heart');
        updateSurvivalIcons(survivalIcons.hearts, 'heart', Math.ceil(health));
        uiShown.h = health;
    }
    if (hunger !== uiShown.f) {
        ensureSurvivalIcons(hungerBar, survivalIcons.food, 'food');
        updateSurvivalIcons(survivalIcons.food, 'food', hunger);
        uiShown.f = hunger;
    }
    const labels = statusLabels({
        health, hunger, breath, maxHealth: MAX_HEALTH, maxHunger: MAX_HUNGER, maxBreath: MAX_BREATH,
    });
    setAriaLabel(healthBar, labels.health);
    setAriaLabel(hungerBar, labels.hunger);
    syncHungerWarning();
}

// As barras são só ícones na tela; o rótulo em texto é o que chega ao leitor de
// tela (e serve de legenda para quem usa zoom alto).
function setAriaLabel(el, label) {
    if (el && el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
}

// A barra de fome pulsa (e fica vermelha quando zera) e um aviso aparece na
// primeira vez que a fome entra em cada faixa — antes nada acontecia na tela.
function syncHungerWarning() {
    const stage = hungerStage(hunger);
    const bar = document.getElementById('hunger-bar');
    if (bar) {
        bar.classList.toggle('low', stage === 'low');
        bar.classList.toggle('starving', stage === 'empty');
    }
    if (stage === hungerStageShown) return;
    hungerStageShown = stage;
    if (stage !== 'ok') showToast(HUNGER_WARNINGS[stage]);
}

const hotbarEls = [], hotbarHtml = new Array(9).fill('');
function updateHotbarUI() {
    saveManager.markDirty();
    for (let i = 0; i < 9; i++) {
        const slot = hotbarEls[i] || (hotbarEls[i] = document.getElementById(`slot-${i}`));
        slot.classList.toggle('active', i === selectedSlot);
        const html = `<span class="slot-number">${i + 1}</span>` + stackHtml(inventory.slots[i]);
        if (html !== hotbarHtml[i]) { slot.innerHTML = html; hotbarHtml[i] = html; }
        setAriaLabel(slot, `${i + 1}: ${slotLabel(inventory.slots[i])}${i === selectedSlot ? ' (selecionado)' : ''}`);
    }
}

function addExhaustion(x) { if (!isCreative()) exhaustion += x; }

function resetStats() {
    health = MAX_HEALTH; hunger = MAX_HUNGER; saturation = 5; exhaustion = 0;
    breath = MAX_BREATH; breathTimer = 0;
    regenTimer = 0; starveTimer = 0; hurtFlash = 0;
    clearSuffocationFeedback();
    hungerStageShown = 'ok';
    updateSurvivalUI();
}

function takeDamage(amount, source = 'generic') {
    if (dead || amount <= 0 || (isCreative() && source !== 'kill')) return;
    if (invuln > 0 && source !== 'starve' && source !== 'drown' && source !== 'suffocation') return;
    // A peça que quebra ainda protege contra o golpe que a quebrou.
    const reducedDamage = damageAfterArmor(amount, armorPoints(armorSlots), source, armorToughness(armorSlots));
    const brokenArmor = damageEquippedArmor(armorSlots, amount, source);
    if (brokenArmor.length) {
        playerArmor?.setEquipment(armorSlots);
        inventoryPlayerRotation?.refresh();
        showToast(brokenArmor.length === 1 ? `${brokenArmor[0]} quebrou!` : 'Peças de armadura quebraram!');
    }
    if (inventoryOpen) renderInventory();
    health = Math.max(0, health - reducedDamage);
    invuln = INVULN_TIME;
    if(source!=='suffocation')hurtFlash = 1;
    addExhaustion(0.1);
    updateSurvivalUI();
    // Som único para ferimento, queda, fome e afogamento; a morte tem o seu.
    // Dano bloqueado por invulnerabilidade sai antes, sem som.
    const sound = damageSoundFor({ damage: amount, dead: health <= 0 });
    if(source==='suffocation'){
        const id=getSuffocatingBlockId(world,player.pos.x,player.pos.y+player.eye,player.pos.z);
        suffocationFeedback.tick(sound,stepPitch(),id,GAME_SETTINGS,reducedMotion.matches);
    }else if (sound) audio.play(sound.name, { gainScale: sound.gainScale, rate: stepPitch() });
    haptic('hurt');
    if (health <= 0) die(source);
}

function die(source = 'generic') {
    if (inventoryOpen) closeInventory(false);
    if (chat.open) closeChat({ relock: false });
    dead = true;
    touchActive = false;
    resetInputFlags();
    creativeFlight.flying = false; creativeFlight.lastTap = -Infinity;
    cancelEating();
    // Morrer dormindo (um bicho pode chegar) não pode deixar a tela preta.
    stopSleep();
    const dx = Math.floor(player.pos.x), dy = Math.floor(player.pos.y), dz = Math.floor(player.pos.z);
    const origin = new THREE.Vector3(player.pos.x, player.pos.y + 0.8, player.pos.z);
    let lost = 0;
    inventory.slots.forEach((st, i) => {
        if (!st) return;
        inventory.slots[i] = null;
        lost += st.count;
        spawnItemEntity(st.id, st.count, origin,
            new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 3, (Math.random() - 0.5) * 5),
            1.5, st.damage || 0, { ttl: DEATH_DROP_TTL, noMerge: true });
    });

    armorSlots.forEach((st, i) => {
        if (!st) return;
        armorSlots[i] = null; lost += st.count;
        spawnItemEntity(st.id, st.count, origin,
            new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 3, (Math.random() - 0.5) * 5),
            1.5, st.damage || 0, { ttl: DEATH_DROP_TTL, noMerge: true });
    });
    playerArmor?.setEquipment(armorSlots);
    resetStats();
    invuln = 2;
    // Cama do último sonho (se ela ainda está de pé) ou o ponto de partida.
    const spawnAt = respawnOrigin();
    player.pos.copy(spawnAt);
    world.water.updateSubmersion(world, player);
    player.vel.set(0, 0, 0);
    player.fallDistance = 0;
    world.update(spawnAt.x, spawnAt.z);
    camera.position.set(player.pos.x, player.pos.y + player.eye, player.pos.z);
    updateHotbarUI();
    updateSurvivalUI();

    document.getElementById('death-cause').textContent = deathTitle(source);
    document.getElementById('death-info').textContent = lost
        ? `Seus ${lost} itens caíram em X ${dx}, Y ${dy}, Z ${dz}. Volte lá para recuperá-los antes que sumem (10 min).`
        : 'Você não tinha itens.';
    const btn = document.getElementById('btn-respawn');
    btn.disabled = true;
    btn.textContent = 'Preparando...';
    waitForWorldRegion(spawnAt.x, spawnAt.z, { driveUpdates: false })
        .then(() => new Promise(resolve => setTimeout(resolve, 1200)))
        .then(() => {
            if (dead) {
                btn.disabled = false; btn.textContent = 'Renascer';
                // Só leva o foco para o botão se o jogador ainda estiver na tela
                // de morte (não rouba o foco de quem já navegou para outro lugar).
                if (deathEl.contains(document.activeElement) || document.activeElement === document.body) btn.focus();
            }
        })
        .catch(error => console.error('Falha ao preparar o respawn:', error));
    deathEl.style.display = 'flex';
    deathEl.focus();
    syncPauseMenu();
    controls.unlock();
    saveGame(true, true);
}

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

function updateEating(dt) {
    if (!eat.active) return;
    const st = inventory.slots[selectedSlot];
    const food = st && ITEMS[st.id].food;
    if (!food || selectedSlot !== eat.slot || st.id !== eat.id || hunger >= MAX_HUNGER) { cancelEating(); return; }
    eat.progress += dt / EAT_TIME;
    const eatSprite = ITEMS[eat.id]?.sprite;
    const isApple = eatSprite?.kind === 'apple';
    const isMutton = eatSprite?.kind === 'mutton';
    const crumbKind = isApple ? 'apple' : (isMutton ? (eatSprite.mat === 'cooked' ? 'mutton-cooked' : 'mutton-raw') : null);
    const sample = sampleEatAnimation(Math.min(0.9999, eat.progress));
    if (sample.stage > eat.lastStage) {
        for (let s = eat.lastStage + 1; s <= sample.stage; s++) {
            audio.play(isApple ? 'eat-crunch' : 'eat-chew', { rate: eatBitePitch(s) });
            if (crumbKind) pendingAppleCrumbBites.push({ bite: s, kind: crumbKind });
        }
        eat.lastStage = sample.stage;
    }
    if (eat.progress >= 1) {
        audio.play('eat-swallow', { rate: 0.98 + Math.random() * 0.06 });
        hunger = Math.min(MAX_HUNGER, hunger + food.hunger);
        saturation = Math.min(hunger, saturation + food.sat);
        inventory.removeOne(selectedSlot);
        updateHotbarUI();
        updateSurvivalUI();
        cancelEating();
    }
}

function updateSurvival(dt) {
    invuln = Math.max(0, invuln - dt);
    if (isCreative() || dead) { player.suffocationTimer=0; return; }

    const suffocation=advanceSuffocation(player,dt,
        getSuffocatingBlockId(world,player.pos.x,player.pos.y+player.eye,player.pos.z)!==null);
    if(suffocation)takeDamage(suffocation,'suffocation');
    if(dead)return;

    // --- Lógica de Fôlego e Afogamento ---
    if (world.water.headInWater) {
        breathTimer += dt;
        if (breathTimer >= 1.5) { // 1.5s por cada bolha consumida
            breathTimer = 0;
            breath--;
            if (breath <= 0) {
                breath = 0;
                takeDamage(1, 'drown');
            }
            updateBreathUI();
        }
    } else if (breath < MAX_BREATH) {
        breathTimer += dt;
        if (breathTimer >= 0.2) { // Recupera rápido fora d'água
            breathTimer = 0;
            breath++;
            updateBreathUI();
        }
    } else {
        if (breathTimer !== 0) {
            breathTimer = 0;
            updateBreathUI();
        }
    }

    if (exhaustion >= 4) {
        exhaustion -= 4;
        if (saturation > 0) saturation = Math.max(0, saturation - 1);
        else if (hunger > 0) { hunger--; updateSurvivalUI(); }
    }
    if (hunger >= 18 && health < MAX_HEALTH) {
        const fast = hunger >= MAX_HUNGER && saturation > 0;
        regenTimer += dt;
        if (regenTimer >= (fast ? 0.5 : 4)) {
            regenTimer = 0;
            health++;
            addExhaustion(fast ? 1.5 : 3);
            updateSurvivalUI();
        }
        starveTimer = 0;
    } else {
        regenTimer = 0;
        const starve = advanceStarvation({ hunger, timer: starveTimer, dt });
        starveTimer = starve.timer;
        if (starve.damage > 0) takeDamage(starve.damage, 'starve');
    }
}

const debugEl = document.getElementById('debug');
const debugFrameSamples = createFrameSamples();
document.addEventListener('visibilitychange', () => {
    if (document.hidden) debugFrameSamples.record(0, false);
});
let debugVisible = false, fpsFrames = 0, fpsTime = 0, fps = 0;
const debugOption = document.getElementById('opt-debug');
function setDebugVisible(visible) {
    if (debugVisible === visible) return;
    debugVisible = visible;
    debugFrameSamples.reset();
    debugEl.style.display = visible ? 'block' : 'none';
    document.body.classList.toggle('debug-visible', visible);
    debugOption?.setAttribute('aria-pressed', String(visible));
    const value = document.getElementById('opt-debug-value');
    if (value) value.textContent = visible ? 'Ligado' : 'Desligado';
}
debugOption?.addEventListener('click', () => setDebugVisible(!debugVisible));
function updateDebug(rawDt) {
    fpsFrames++; fpsTime += rawDt;
    if (fpsTime < 0.25) return;
    fps = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
    if (!debugVisible) return;
    const frameSample = debugFrameSamples.summary();
    const meshStats=world.meshQueue?.stats;
    const meshText=meshStats?`Mesher workers: ${meshStats.busy}/${meshStats.workers} ocupados | HIGH ${meshStats.high} (+${meshStats.highReady} prontas) | NORMAL ${meshStats.normal} (+${meshStats.normalReady} prontas) | obsoletas ${meshStats.stale} | média ${meshStats.averageMs.toFixed(1)} ms`:'Mesher síncrono';
    const sampleText = frameSample ? `${frameSample.frames} quadros / ${frameSample.seconds.toFixed(1)} s | FPS médio ${frameSample.fps.toFixed(1)} | p95 ${frameSample.p95.toFixed(1)} ms | >50 ms: ${frameSample.slow}` : 'aguardando quadros';
    if (document.body.classList.contains('touch-mode')) {
        debugEl.textContent = `Diagnóstico | FPS: ${fps}
${sampleText}
Filas: geração ${world.genQueue.length} | malha ${world.meshPending??world.dirty.size} | GLSL ${renderer.info.programs?.length??0}
${meshText}
CPU ${perf.avg.toFixed(1)} ms | malha ${world.lastMeshMs.toFixed(1)} ms | luz ${world.lastLightMs.toFixed(1)} ms
Escala ${gfx.scale.toFixed(2)} (${gfx.auto ? 'auto' : 'manual'})`;
        return;
    }
    const p = player.pos;
    const target = currentHit
        ? `${BLOCKS[currentHit.type].name} (${currentHit.x}, ${currentHit.y}, ${currentHit.z})`
        : '—';
    const tt = currentHit ? getBreakTime(currentHit.type, inventory.slots[selectedSlot]).toFixed(2) + 's' : '—';
    debugEl.textContent =
`Voxel Sandbox — Parte 11 (Mares)
Amostra recente: ${sampleText}
FPS: ${fps} | Água: ${world.water.headInWater ? 'Mergulhado' : (world.water.feetInWater ? 'Cintura' : 'Não')}
Nuvens: ${worldClouds.cells} células (de ${WORLD_CLOUD_CONFIG.gridSize * WORLD_CLOUD_CONFIG.gridSize}) | altura ${WORLD_CLOUD_CONFIG.height}
Seed: ${SEED}
XYZ: ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)}
Chunk: ${floorDiv(p.x, CHUNK_SIZE)}, ${floorDiv(p.z, CHUNK_SIZE)}
Chunks: ${world.chunks.size} | fila geração: ${world.genQueue.length} | fila malha: ${world.meshPending??world.dirty.size} | programas GLSL: ${renderer.info.programs?.length??0}
${meshText}
No chão: ${player.onGround}
Hora do mundo: ${worldClock.format()} (tempo ${worldClock.time.toFixed(3)}) | sol ${worldSky.elevation.toFixed(2)} | luz do dia ${worldSky.day.toFixed(2)}
Alvo: ${target} | tempo p/ quebrar: ${tt}
Mineração: ${Math.round(mining.progress * 100)}% | Drops no mundo: ${itemEntities.length} | Fornos: ${furnaces.size} | Baús: ${chests.size}
Item na mão: ${selectedItemText()}
Vida ${health} | Fome ${hunger} | Fôlego ${breath} | Saturação ${saturation.toFixed(1)} | Exaustão ${exhaustion.toFixed(2)}
CPU/quadro: média ${perf.avg.toFixed(1)} ms | pior ${perf.worstShown.toFixed(1)} ms | mesherMs ${world.lastMeshMs.toFixed(1)} ms | luz ${world.lastLightMs.toFixed(1)} ms | último save: ${perf.buildMs.toFixed(1)} ms
Última pausa >60 ms: ${perf.lastLong}
Desenho: ${renderer.info.render.calls} chamadas | ${(renderer.info.render.triangles / 1000).toFixed(0)}k triângulos | escala de render ${gfx.scale.toFixed(2)} (${gfx.auto ? 'auto' : 'manual'}) · resolução ${resolutionLabel(resolutionMode)} · F4 muda`;
}

// =====================================================================
// 8. COLISÃO (AABB x VOXELS)
// =====================================================================
// O corpo do jogador é sempre o mesmo raio/altura: os wrappers abaixo só
// completam os argumentos que a simulação carrega junto (mundo e estado atual).
function collides(x, y, z, height) {
    return collidesInWorld(world, x, y, z, height, PLAYER_RADIUS);
}

function unstickPlayer() {
    return unstickInWorld(world, player.pos, player.height, PLAYER_RADIUS);
}

const moveAxisOptions={keepOnGround:false};
function moveAxis(axis, amount, keepOnGround = false) {
    moveAxisOptions.keepOnGround=keepOnGround;
    return movePlayerAxis(world, player.pos, axis, amount, player.height, PLAYER_RADIUS, moveAxisOptions);
}

function intersectsPlayer(bx, by, bz) {
    return playerIntersectsBlock(player.pos, player.height, bx, by, bz, PLAYER_RADIUS);
}

// =====================================================================
// 9. RAYCAST POR VOXELS (DDA)
// =====================================================================
function updateTarget() {
    if (fingerAimEnabled() && touchAim.on) {
        const rect = renderer.domElement.getBoundingClientRect();
        const third = cameraView !== 'first' && !sleep.active && updateThirdPerson();
        fingerAimDirection({ x: touchAim.x, y: touchAim.y, rect,
            viewCamera: third ? thirdCamera : camera, eye: camera.position,
            raycaster: touchRaycaster, ndc: touchNdc, direction: touchAim.dir,
            third, reach: REACH, cameraDistance: THIRD_PERSON_DISTANCE,
            raycast: (origin, direction, distance) => raycastVoxels(origin, direction, distance, WORLD_RAYCAST_ACCESS) });
        miningAimDir.copy(touchAim.dir);
        currentHit = raycastVoxels(camera.position, touchAim.dir, REACH, WORLD_RAYCAST_ACCESS,targetRayHit);
    } else {
        camera.getWorldDirection(tmpDir);
        currentHit = raycastVoxels(camera.position, tmpDir, REACH, WORLD_RAYCAST_ACCESS,targetRayHit);
        miningAimDir.copy(tmpDir);
    }
    const showTarget = !fingerAimEnabled() || touchAim.on || touchBreakPointerId !== null;
    const target = showTarget ? currentHit : null;
    updateBlockSelection(selectionCenter, target);
    updateSelectionGlow(target);
}

// Brilho local do alvo, uma vez por quadro e sem alocar: a luz do **ar encostado
// na face mirada** (a célula sólida em si quase sempre guarda 0), o fator solar do
// céu e a tocha segurada pela atenuação de distância. Sem alvo, o destaque some
// junto com o centro fora do mundo e o brilho volta ao piso escuro.
function updateSelectionGlow(hit) {
    if (!hit) { selectionGlow.value = 0; return; }
    sampleVoxelLight(hit.x + hit.nx + 0.5, hit.y + hit.ny + 0.5, hit.z + hit.nz + 0.5,
        readObjectLight, selectionLightSample);
    selectionGlow.value = selectionGlowAt(selectionLightSample, worldSky.day,
        readParticleHeldLight(), hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
}

// =====================================================================
// 10. FÍSICA E MOVIMENTAÇÃO (Com Água)
// =====================================================================
function updatePhysics(dt) {
    const p = player.pos;

    world.water.updateSubmersion(world, player);
    const inWater = world.water.headInWater || world.water.feetInWater;
    // Splash/saída/mergulho: só a transição soa, sem laço contínuo de água.
    const waterSound = waterSoundFor(waterAudio, {
        inWater,
        headInWater: world.water.headInWater,
        fallSpeed: player.vel.y,
    });
    if (waterSound) audio.play(waterSound.name, { gainScale: waterSound.gainScale, rate: stepPitch() });
    const atWaterSurface = world.water.feetInWater && !world.water.headInWater;
    const wantsDive = inWater && wantToCrouch;
    const wantsCrouch = !creativeFlight.flying && !inWater && wantToCrouch;

    if (wantsCrouch && !isCrouching) {
        isCrouching = true;
        player.height = H_CROUCH;
    } else if (!wantsCrouch && isCrouching && !collides(p.x, p.y, p.z, H_STAND)) {
        isCrouching = false;
        player.height = H_STAND;
    }

    const sprintNow = isSprinting && (isCreative() || hunger >= SPRINT_MIN_HUNGER);
    // Reduz velocidade geral se estiver na água
    let speed = isCrouching ? CROUCH_SPEED : (sprintNow ? SPRINT_SPEED : WALK_SPEED);
    if (inWater && !creativeFlight.flying) speed *= 0.5;
    if (creativeFlight.flying) speed = sprintNow ? 10 : 6;

    const yaw = look.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw),  rz = -Math.sin(yaw);
    let ix = Number(moveRight) - Number(moveLeft);
    let iz = Number(moveForward) - Number(moveBackward);
    const hasInput = ix !== 0 || iz !== 0;
    if (hasInput) { const len = Math.hypot(ix, iz); ix /= len; iz /= len; }
    const tx = (rx * ix + fx * iz) * speed;
    const tz = (rz * ix + fz * iz) * speed;

    // Atrito/Desaceleração
    if (player.onGround || hasInput || inWater || creativeFlight.flying) {
        // Atrito maior na água se não tiver no chão (5) para nadar suavemente, chão normal (14), ar (3)
        const frictionBase = player.onGround ? 14 : (inWater ? 5 : 3);
        const k = 1 - Math.exp(-frictionBase * dt);
        player.vel.x += (tx - player.vel.x) * k;
        player.vel.z += (tz - player.vel.z) * k;
    }

    // Pulo e Gravidade com Natação
    let jumpedNow = false;
    if (creativeFlight.flying) {
        player.vel.y = (Number(jumpHeld) - Number(wantToCrouch)) * 5;
        player.fallDistance = 0;
    } else if (inWater) {
        if (wantsDive) {
            player.vel.y = Math.max(player.vel.y - 12.0 * dt, -3.2);
        } else if (atWaterSurface && jumpHeld && !swimStrokeLocked) {
            player.vel.y = Math.max(player.vel.y, 3.2);
            swimStrokeLocked = true;
            audio.play('swim-stroke', { rate: stepPitch() });
        } else if (world.water.headInWater && jumpHeld && !swimStrokeLocked) {
            player.vel.y += 15.0 * dt;
            if (player.vel.y > 4.0) player.vel.y = 4.0; // Velocidade terminal subindo
            audio.play('swim-stroke', { rate: stepPitch() });
        }
        player.vel.y *= Math.exp(-5.0 * dt); // Arrasto estável mesmo com variação no FPS
        player.vel.y -= (GRAVITY * 0.1) * dt;    // Gravidade muito fraca (simula peso d'água)
    } else {
        // `onGround` aqui é o apoio do quadro anterior: por isso a janela do
        // pulo tardio também vale (sair da borda e apertar logo depois).
        if (jumpHeld && !swimStrokeLocked && !isCrouching && canJumpFrom(jumpState, { onGround: player.onGround })) {
            player.vel.y = JUMP_SPEED;
            player.onGround = false;
            jumpedNow = true;
            addExhaustion(sprintNow ? 0.2 : 0.05);
        }
        player.vel.y = Math.max(player.vel.y - GRAVITY * dt, -60);
    }

    const sprintFov = sprintNow && moveForward && !isCrouching && !inWater;
    const targetFOV = GAME_SETTINGS.fov + (sprintFov ? 10 : 0);
    if (Math.abs(camera.fov - targetFOV) > 0.1) {
        camera.fov += (targetFOV - camera.fov) * Math.min(1, 10 * dt);
        camera.updateProjectionMatrix();
    }

    // Agachado e apoiado no chão, o corpo não sai andando pelo vazio: dá para
    // espiar a beirada (e chegar perto do Mofim sem assustar) sem cair.
    const guardEdge = isCrouching && player.onGround && !inWater && !creativeFlight.flying;
    if (moveAxis('x', player.vel.x * dt, guardEdge)) player.vel.x = 0;
    if (moveAxis('z', player.vel.z * dt, guardEdge)) player.vel.z = 0;

    const yBefore = p.y;
    const blockedY = moveAxis('y', player.vel.y * dt);
    const dy = p.y - yBefore;
    player.onGround = false;

    // Detecta água atravessada no passo, mesmo se o jogador cair até o chão no mesmo frame.
    let crossedWater = inWater;
    if (!crossedWater && dy < 0) {
        const minX = Math.floor(p.x - PLAYER_RADIUS), maxX = Math.floor(p.x + PLAYER_RADIUS);
        const minZ = Math.floor(p.z - PLAYER_RADIUS), maxZ = Math.floor(p.z + PLAYER_RADIUS);
        const minY = Math.floor(p.y), maxY = Math.floor(yBefore + player.height);
        for (let y = minY; y <= maxY && !crossedWater; y++) {
            for (let x = minX; x <= maxX && !crossedWater; x++) {
                for (let z = minZ; z <= maxZ; z++) {
                    if (WaterSystem.isBlock(world.getBlock(x, y, z))) { crossedWater = true; break; }
                }
            }
        }
    }

    if (crossedWater) {
        player.fallDistance = 0;
    } else if (dy < 0) {
        player.fallDistance += -dy;
    } else if (dy > 0) {
        player.fallDistance = 0;
    }

    if (blockedY) {
        if (player.vel.y < 0) {
            player.onGround = true;
            if (creativeFlight.flying) creativeFlight.flying = false;
            if (!crossedWater && player.fallDistance > 3) takeDamage(Math.floor(player.fallDistance - 3), 'fall');
            player.fallDistance = 0;
        }
        player.vel.y = 0;
    }

    // Com o apoio do quadro já resolvido, a janela do pulo tardio é recarregada
    // (no chão), fechada (pulou / nadando) ou escorrida (no ar).
    updateJumpWindow(jumpState, { dt, onGround: player.onGround, jumped: jumpedNow, inWater });

    // A passada anda primeiro: o balanço deste quadro é o mesmo que decide se o
    // passo soa agora.
    const passos = updateGait(dt, inWater);

    const targetEye = isCrouching ? EYE_CROUCH : EYE_STAND;
    player.eye += (targetEye - player.eye) * Math.min(1, 15 * dt);
    const gaitNow = gaitPose(gait);
    const pose = cameraView === 'first' && !inWater
        ? groundCameraPose(locomotion, gaitNow.phase, gaitNow.amplitude)
        : gaitNow;
    cameraGaitRoll = pose.roll;
    camera.position.set(p.x, p.y + player.eye, p.z);
    // Balanço da câmera desligado (opção Efeitos): a câmera fica firme na
    // altura do olho — a rolagem da passada e a mão também ficam.
    if (pose.amplitude > 0 && GAME_SETTINGS.cameraBob !== 'off') {
        // O vai e vem é para os **lados da câmera**, não para os lados do mundo:
        // olhando para o norte, o corpo continua balançando nas laterais de quem
        // anda.
        cameraRight.set(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
        camera.position.addScaledVector(cameraRight, pose.sway);
        camera.position.y += pose.bobY;
    }
    // A rolagem do balanço é do olhar: reaplica o quatérnio com ela.
    applyLook();

    const hzSpeed = Math.hypot(player.vel.x, player.vel.z);
    if ((player.onGround || inWater) && hzSpeed > 0.1 && sprintNow && !isCrouching) {
        addExhaustion(hzSpeed * dt * 0.1);
    }

    playFootsteps(passos);
}

// A batida de cada golpe (playMiningHits) e o som dos passos (playFootsteps)
// vivem no motor de áudio (src/audio/sound-engine.js); a passada em si —
// fase, amplitude e quantos passos soam no quadro — é do jogo.

// Onde os pés estão agora, para medir quanto se andou no quadro.
const footPos = { x: null, z: null };

// Avança a passada (fase, amplitude e passos) a partir do deslocamento real e
// devolve quantos passos **soam** neste quadro. O balanço da visão vale também
// nadando; o som do passo não — a água tem som próprio.
function updateGait(dt, inWater) {
    const p = player.pos;
    if (footPos.x === null) {
        footPos.x = p.x;
        footPos.z = p.z;
        return 0;
    }
    // Distância percorrida neste quadro (não a velocidade: empurrar uma parede
    // mantém a velocidade alta com o corpo parado).
    const raw = Math.hypot(p.x - footPos.x, p.z - footPos.z);
    footPos.x = p.x;
    footPos.z = p.z;
    // Respawn e carregamento são teleporte, não caminhada.
    const moved = raw <= STEP_MAX_MOVED ? raw : 0;
    const passos = advanceGait(gait, {
        distance: moved,
        dt,
        onGround: player.onGround,
        inWater,
        sprinting: isSprinting,
        crouching: isCrouching,
    });
    advanceLocomotion(locomotion, passos, isSprinting && hunger >= SPRINT_MIN_HUNGER && !isCrouching && !inWater, dt);
    const pisa = stepDistanceThisFrame({ moved, dt, onGround: player.onGround, inWater });
    return pisa > 0 ? passos : 0;
}

// =====================================================================
// 10B. SALVAMENTO (IndexedDB, um registro por seed)
// =====================================================================
const SAVE_KEY = ACTIVE_WORLD.saveKey;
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

const loadGame = createWorldSaveLoader({
    saveManager,
    world: ACTIVE_WORLD,
    getHref: () => window.location.href,
    replaceUrl: url => window.history.replaceState(window.history.state, '', url),
    confirmReset: message => window.confirm(message),
    onError: error => console.warn('Reset de save bloqueado para proteger o mundo:', error),
});

// =====================================================================
// 10C. A CAMA: DORMIR E RENASCER NELA
// =====================================================================
// Dormir é uma sequência curta e mandona: o jogador deita (a câmera desce até o
// travesseiro e olha para cima), a tela escurece, a noite passa de uma vez e ele
// acorda **em pé em cima da cama**, que passa a ser o ponto de renascimento.
// `world-sleep.js` guarda a conta (quem pode dormir, quanto tempo cada fase
// dura, onde o corpo aparece); aqui é só a ligação com o jogo.
const sleepEl = document.getElementById('sleep');
const sleep = {
    active: false, t: 0, changed: false, bed: null,
    start: new THREE.Vector3(), lying: new THREE.Vector3(), lookBefore: { yaw: 0, pitch: 0 },
};
// A célula da cama onde o jogador dormiu: é para lá que ele volta ao morrer.
const bedSpawn = { x: 0, y: 0, z: 0, valid: false };

function setBedSpawn(cell) {
    bedSpawn.x = cell.x; bedSpawn.y = cell.y; bedSpawn.z = cell.z;
    bedSpawn.valid = true;
}

function clearBedSpawn() {
    bedSpawn.valid = false;
}

/** A cama ainda está lá? Cama quebrada não pode continuar puxando o jogador. */
function bedSpawnStanding() {
    return bedSpawn.valid && isBedBlock(world.getBlock(bedSpawn.x, bedSpawn.y, bedSpawn.z));
}

/**
 * Alguma destas células é a que guarda o renascimento?
 *
 * A pergunta é feita **sem** olhar o mundo: quem chama já sabe que a cama está de
 * pé, e olhar o mundo aqui dava errado — quebrar a cabeceira derrubava a outra
 * metade (a dos pés, que é a célula salva) antes desta conferência, e o
 * renascimento ficava apontando para uma cama que não existia mais, calado.
 */
function bedHoldsSpawn(cells) {
    return bedSpawn.valid && bedHoldsCell(cells, bedSpawn);
}

/**
 * A cama perdeu o chão e desaba.
 *
 * As duas metades somem, cai **uma** cama no chão (o item das duas metades é o
 * mesmo) e, se era ela que guardava o renascimento, o jogador volta a nascer no
 * ponto de partida do mundo — com aviso, porque perder o ponto em silêncio é pior
 * que a cama no chão.
 */
function dropBedWhenUnsupported(cell) {
    // O apoio pode ter voltado entre o aviso e este quadro (areia que caiu, água
    // que secou). Quem manda é o mundo agora, não o evento: com chão de novo, a
    // cama fica onde está.
    if (supportsBed(world.getBlock(cell.x, cell.y - 1, cell.z))) return;
    const type = world.getBlock(cell.x, cell.y, cell.z);
    const halves = bedPair(cell.x, cell.y, cell.z, type);
    if (!halves) return;
    const eraSpawn = bedHoldsSpawn(halves);
    for (const metade of halves) {
        if (isBedBlock(world.getBlock(metade.x, metade.y, metade.z))) {
            world.setBlock(metade.x, metade.y, metade.z, 0);
        }
    }
    breakParticles.spawn(cell.x, cell.y, cell.z, type);
    const drop = BLOCKS[type].drop;
    if (drop) {
        spawnItemEntity(drop, 1,
            new THREE.Vector3(cell.x + 0.5, cell.y + 0.55, cell.z + 0.5),
            new THREE.Vector3(0, 0.45, 0));
    }
    const som = materialSoundName(type, 'break');
    if (som) audio.play(som, { rate: stepPitch() });
    if (eraSpawn) {
        clearBedSpawn();
        showToast('Sua cama desabou: o ponto de renascimento voltou ao início do mundo');
    }
}

/**
 * Onde o corpo aparece ao renascer: em cima do colchão, se a cama do último
 * sonho ainda existir; senão, o ponto de partida do mundo.
 */
function respawnOrigin() {
    if (bedSpawnStanding()) {
        const p = bedRespawnPoint(bedSpawn);
        if (p) return new THREE.Vector3(p.x, p.y, p.z);
    }
    return spawnPoint;
}

function trySleep(hit) {
    if (!hit || !isBedBlock(hit.type) || sleep.active || dead) return false;
    // O céu é quem diz a hora: `worldSky.day` já é a luz do dia usada por tudo
    // (bichos, som ambiente). Dormir só vale com a noite fechada.
    if (!canSleepAt(1 - worldSky.day)) {
        showToast('Só dá para dormir à noite');
        return true;
    }
    const facing = world.getBlockFacing(hit.x, hit.y, hit.z);
    const part = bedPart(hit.type);
    // A cabeceira é onde fica o travesseiro: é ali que a cabeça do jogador
    // deita. A célula guardada como ponto de renascimento é sempre a dos pés,
    // para a cama não mudar de lugar se ele dormir pela outra metade.
    const head = part === 'head' ? { x: hit.x, z: hit.z } : bedOtherCell(hit.x, hit.z, part, facing);
    const foot = part === 'foot' ? { x: hit.x, z: hit.z } : bedOtherCell(hit.x, hit.z, part, facing);
    sleep.active = true;
    sleep.t = 0;
    sleep.changed = false;
    sleep.bed = { x: foot.x, y: hit.y, z: foot.z, facing };
    sleep.start.copy(camera.position);
    sleep.lookBefore = { yaw: look.yaw, pitch: look.pitch };
    sleep.lying.set(head.x + 0.5, hit.y + 0.62, head.z + 0.5);
    if (inventoryOpen) closeInventory(false);
    cancelEating();
    resetInputFlags();
    audio.play('place-wool', { gainScale: 0.5, rate: 0.9 });
    haptic('place');
    return true;
}

/**
 * A noite passa no instante em que a tela fica preta: o relógio pula para o
 * amanhecer e o corpo é levado para cima da cama, com a cama registrada como
 * ponto de renascimento.
 */
function wakeUpAtDawn() {
    worldClock.time = DAWN_TIME;
    updateSky();
    const bed = sleep.bed;
    if (bed) {
        setBedSpawn(bed);
        const p = bedRespawnPoint(bed);
        if (p) {
            player.pos.set(p.x, p.y, p.z);
            player.vel.set(0, 0, 0);
            player.fallDistance = 0;
            player.onGround = true;
            world.water.updateSubmersion(world, player);
            world.update(p.x, p.z);
            camera.position.set(p.x, p.y + player.eye, p.z);
        }
    }
    resetInputFlags();
}

/**
 * Corta a dormida sem cerimônia (morte ou saída do mundo): a tela volta, a
 * câmera volta para o olho do jogador e nada é salvo.
 */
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

function finishSleep() {
    sleep.active = false;
    sleep.changed = false;
    if (sleepEl) {
        sleepEl.style.opacity = '0';
        sleepEl.classList.remove('dark');
    }
    // O olhar volta para onde o jogador estava olhando antes de deitar.
    look.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, sleep.lookBefore.pitch));
    applyLook();
    saveGame(true);
    showToast('Bom dia! A cama agora é o seu ponto de renascimento');
}

/** Um quadro da dormida: tela, câmera e a virada da noite. */
function updateSleep(dt) {
    sleep.t += dt;
    const st = sleepPhaseAt(sleep.t);
    if (sleepEl) {
        sleepEl.style.opacity = st.fade.toFixed(3);
        sleepEl.classList.toggle('dark', st.phase === 'sleep' && st.fade > 0.9);
    }
    if (st.changed && !sleep.changed) {
        sleep.changed = true;
        wakeUpAtDawn();
    }
    if (st.phase === 'lie') {
        // Deita: a câmera desce até o travesseiro enquanto a tela fecha.
        camera.position.lerpVectors(sleep.start, sleep.lying, st.fade);
        look.pitch = sleep.lookBefore.pitch + (LIE_PITCH - sleep.lookBefore.pitch) * st.fade;
        applyLook();
    } else if (st.phase === 'sleep') {
        camera.position.copy(sleep.lying);
        look.pitch = LIE_PITCH;
        applyLook();
    } else if (st.phase === 'wake') {
        // Já em pé na cama: o olhar sobe do travesseiro de volta ao normal.
        camera.position.set(player.pos.x, player.pos.y + player.eye, player.pos.z);
        look.pitch = LIE_PITCH + (sleep.lookBefore.pitch - LIE_PITCH) * (1 - st.fade);
        applyLook();
    }
    if (st.done) finishSleep();
}

// =====================================================================
// 11. INICIALIZAÇÃO
// =====================================================================
function applyLook() {
    // A microinclinação da passada entra junto do olhar: no passo o horizonte
    // inclina levemente para um lado e para o outro. Como é rolagem em torno do eixo
    // da frente, o ponto para onde se aponta continua o mesmo. Com Balanço da
    // câmera desligado a rolagem é zero e o olhar fica sem esse giro.
    lookEuler.set(look.pitch, look.yaw, GAME_SETTINGS.cameraBob !== 'off' ? cameraGaitRoll : 0, 'YXZ');
    camera.quaternion.setFromEuler(lookEuler);
}

function onLookMove(e) {
    if (!controls || !controls.isLocked) return;
    e.stopImmediatePropagation();
    const mx = e.movementX || 0, my = e.movementY || 0;
    const big = Math.max(Math.abs(mx), Math.abs(my));
    if (big > look.maxDelta) look.maxDelta = big;
    if (big > MAX_EVENT_DELTA) { look.spikes++; return; }
    look.yaw -= mx * LOOK_SPEED * LOOK_SENSITIVITY;
    look.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, look.pitch - my * LOOK_SPEED * LOOK_SENSITIVITY));
    applyLook();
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

// Caminho único de "começar a jogar": toque entra direto, mouse pede lock.
//
// `preferMouse` existe para o notebook com tela de toque: se o jogador apertou
// Jogar com o mouse, ele quer o mouse capturado; se tocou com o dedo, quer o
// joystick. Se o lock falhar mesmo assim, cai no toque em vez de ficar parado.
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

function pauseTouchPlay() {
    if (!touchActive) return;
    touchActive = false;
    resetInputFlags();
    syncPauseMenu();
    saveGame(true);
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

function setWorldLoadProgress(status) {
    const percent = Math.min(100, Math.floor(status.meshed / status.total * 100));
    document.getElementById('world-loading-title').textContent = `Gerando mundo... ${percent}%`;
    document.getElementById('world-loading-fill').style.width = `${percent}%`;
    document.getElementById('world-loading-detail').textContent = `Preparando as áreas próximas: ${status.meshed} de ${status.total}. O restante continua carregando durante o jogo.`;
}

function isWorldRegionReady(x, z, radius = RENDER_DISTANCE) {
    const status = getWorldRegionStatus(x, z, radius);
    return status.meshed === status.total;
}

// radius menor no início: entrega os chunks próximos ao jogador e deixa o
// restante do raio de renderização terminar de chegar em segundo plano.
async function waitForWorldRegion(x, z, { driveUpdates = true, onProgress = null, radius = RENDER_DISTANCE } = {}) {
    while (!isWorldRegionReady(x, z, radius)) {
        if (driveUpdates) world.update(x, z);
        const status = getWorldRegionStatus(x, z, radius);
        if (onProgress) onProgress(status);
        await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (onProgress) onProgress(getWorldRegionStatus(x, z, radius));
}

function showWorldLoadError(error) {
    clearSuffocationFeedback();
    online?.close();
    console.error('Falha ao preparar o mundo:', error);
    document.getElementById('world-loading-title').textContent = 'Não foi possível carregar o mundo';
    document.getElementById('world-loading-detail').textContent = 'Recarregue a página para tentar novamente.';
    const backButton = document.getElementById('btn-load-error-back');
    backButton.hidden = false;
    backButton.addEventListener('click', () => location.reload(), { once: true });
}
async function init() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(SKY_COLOR);
    const viewDist = RENDER_DISTANCE * CHUNK_SIZE;
    scene.fog = new THREE.Fog(SKY_COLOR, viewDist * 0.55, viewDist * 0.95);

    hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
    scene.add(hemiLight);
    sunLight = new THREE.DirectionalLight(0xffffff, 0.6);
    sunLight.position.set(10, 20, 10);
    scene.add(sunLight);
    particleSceneLights.hemi = hemiLight;
    particleSceneLights.sun = sunLight;

    camera = new THREE.PerspectiveCamera(GAME_SETTINGS.fov, window.innerWidth / window.innerHeight, 0.05, 300);
    scene.add(camera);
    swimCamera = camera.clone(false);
    thirdCamera = new THREE.PerspectiveCamera(GAME_SETTINGS.fov, camera.aspect, 0.05, 300);
    playerModel = createPlayerModel(THREE);
    playerArmor = createPlayerArmor(THREE, playerModel, PLAYER_MODEL_HEIGHT/32);
    playerLighting = createPlayerLighting(THREE);
    // Antes de clonar braços: todos os materiais de roupa e armadura são os mesmos.
    playerLighting.prepareModel(playerModel.root);
    playerHeldItem = createPlayerHeldItem(THREE, playerModel.rightArm);
    locomotionRig = rigLocomotion(THREE, playerModel);
    firstPersonBody = createFirstPersonBody(playerModel);
    playerModel.root.visible = false;
    scene.add(playerModel.root);
    thirdPersonCrumbs = createAppleCrumbSystem(THREE, scene, {
        sizeMin: 0.015,
        sizeSpan: 0.009,
        gravity: -3.2,
        spread: 1.25,
    });

    createHand();
    worldSky.create(scene);
    worldClouds.create(scene, SEED);

    // Brilho: a gama mora no ponto de extensão CustomToneMapping do three e é
    // instalada aqui, antes do primeiro material do mundo compilar. O expoente
    // viaja no uniform toneMappingExposure que o renderer já manda a todos —
    // nenhum uniform novo, nenhum passe de render extra.
    installBrightnessToneMapping(THREE.ShaderChunk);
    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: GPU_PREF });
    renderer.toneMapping = THREE.CustomToneMapping;
    renderer.toneMappingExposure = gammaForBrightness(GAME_SETTINGS.brightness);
    renderer.autoClear = false;
    renderer.info.autoReset = false;
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(renderer.domElement);
    fxaa = createWorldFXAA(THREE, renderer);
    saveManager.bindPageLifecycle(window, document);
    window.addEventListener('pagehide', event => {
        clearSuffocationFeedback();
        if(event.persisted)return; // BFCache mantém a sessão para pageshow.
        fxaa.dispose();world?.meshQueue?.dispose();playerLighting?.dispose();
        world?.terrainWorker?.terminate();
        if(world?.terrainWorkerUrl)URL.revokeObjectURL(world.terrainWorkerUrl);
    });
    window.addEventListener('pageshow', () => applyRenderResolution());
    // já nasce com a resolução escolhida nas opções (Janela = tamanho da tela)
    applyRenderResolution();
    renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); perf.ctxLost++; showToast('Contexto WebGL perdido (driver/GPU)'); });
    renderer.domElement.addEventListener('webglcontextrestored', () => showToast('Contexto WebGL restaurado'));
    window.addEventListener('resize', () => {
        // Resolução fixa: o buffer continua do mesmo tamanho, só a imagem
        // esticada acompanha a janela (e a tela cheia entra/sai por aqui).
        if (resolutionSize(resolutionMode)) {
            // o buffer continua do mesmo tamanho; só a imagem esticada muda
            applyRenderResolution({ buffer: false });
            return;
        }
        applyRenderResolution();
    });

    const decorations = new InstancedBlockManager(THREE, scene, { maxCapacity: 2000 });
    // O capim usa PNGs de verdade (não o atlas). A versão na URL é o hash do
    // próprio arquivo, carimbado por `npm run stamp` — trocar a arte muda a URL
    // e nenhum cache consegue devolver o desenho antigo.
    const grassTextureOptions = {
        maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
        mipmaps: renderer.capabilities.isWebGL2,
    };
    const grassTextures = await Promise.all(TALL_GRASS_VARIANTS.map(variant =>
        new THREE.TextureLoader().loadAsync(tallGrassTextureUrl(variant.file)),
    ));
    tallGrassMaterials = grassTextures.map(texture => createTallGrassMaterial(THREE, texture, grassTextureOptions));
    // Vento: uma direção por mundo, sortida da semente. O capim balança com o
    // que se ouve — a intensidade é atualizada todo quadro em updateGrassWind.
    windDirection = windDirectionFor(SEED);
    tallGrassMaterial = tallGrassMaterials[1].clone();
    for (const material of tallGrassMaterials) {
        configureWindSway(material, { direction: windDirection });
        configureTallGrassLighting(material);
        configureBlockSelection(material, selectionCenter, false, true, selectionGlow);
    }
    const grassGeometries = TALL_GRASS_VARIANTS.map((_, variant) => createTallGrassGeometry({ THREE, variant }));
    window.testInstancedMesh = () => testInstancedMesh(THREE, renderer);

    world = new World(scene, SEED, decorations, grassGeometries, tallGrassMaterials);
    world.rain = createWorldRain({ scene, seed: SEED, readCeiling: (x, z, kinds, slot) => readRainCeiling(world, x, z, kinds, slot) });
    fallingLeaves = createFallingLeaves({
        THREE, scene,
        // getBlock trata chunk ausente como ar; partículas não podem atravessá-lo.
        readBlock: (x, y, z) => {
            if (y < 0) return ID.STONE;
            if (y >= WORLD_HEIGHT) return 0;
            if (!world.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE))) return null;
            return world.getBlock(x, y, z);
        },
        // readLight: iluminação real do ambiente no ponto da folha — céu bloqueado
        // por árvores/blocos (skyLight) e luz de tochas (blockLight). A folha caindo
        // acompanha a cena, em vez de usar só o fator de dia/noite.
        readLight: (x, y, z) => {
            // A folha cai em coordenadas fracionárias; a luz é por voxel inteiro,
            // então arredonda para o voxel que contém o ponto (evita índice fracionário
            // que faria skyLight/blockLight voltarem undefined -> cor NaN = preto).
            const lx = Math.floor(x), ly = Math.floor(y), lz = Math.floor(z);
            if (ly < 0 || ly >= WORLD_HEIGHT) return null;
            const chunk = world.getChunk(floorDiv(lx, CHUNK_SIZE), floorDiv(lz, CHUNK_SIZE));
            if (!chunk) return null;
            const i = idx(lx - chunk.cx * CHUNK_SIZE, ly, lz - chunk.cz * CHUNK_SIZE);
            return { sky: chunk.skyLight[i], block: chunk.blockLight[i] };
        },
    });
    creatureSystem = new CreatureSystem(world);
    sheepSystem = new SheepSystem(world);
    // Sombras de contato: blobs escuros no chão sob as criaturas terrestres e
    // sob o jogador em terceira pessoa. Pool fixo, criado junto com o mundo.
    contactShadows = createContactShadowSystem({ THREE, scene, max: CONTACT_SHADOW_MAX });
    const save = onlineGuest ? null : await loadGame();
    world.onSaveDirty = () => saveManager.markDirty();
    if (save) {
        gameMode = online ? SURVIVAL : save.gameMode;
        world.edits = save.edits;
        world.blockFacings = new BlockFacingStore(save.blockFacings);
        inventory.slots = save.inventory;
        armorSlots.splice(0, armorSlots.length, ...save.armor);
        playerArmor.setEquipment(armorSlots);
        selectedSlot = save.selectedSlot;
        health = save.player.health;
        hunger = save.player.hunger;
        saturation = save.player.saturation;
        breath = save.player.breath;
        worldClock.time = save.worldTime;
        for (const [key, furnace] of save.furnaces) {
            const inv = new Inventory(3);
            inv.slots = furnace.slots;
            furnaces.set(key, { ...furnace, inv });
        }
        for (const [key, chest] of save.chests) {
            const inv = new Inventory(27);
            inv.slots = chest.slots;
            chests.set(key, { inv });
        }
        for (const e of save.drops) {
            spawnItemEntity(e.id, e.count, new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(), 0, e.damage,
                { age: e.age, ttl: e.ttl, noMerge: true });
        }
    }
    const sp = findSpawn(world.generator, TERRAIN_CONFIG);
    spawnPoint.set(sp.x, sp.y, sp.z);
    // A cama do save só continua valendo se ainda estiver de pé no mundo — o
    // jogador pode tê-la quebrado (ou o mundo pode ter mudado).
    if (save?.bedSpawn && isBedBlock(world.getBlock(save.bedSpawn.x, save.bedSpawn.y, save.bedSpawn.z))) {
        setBedSpawn(save.bedSpawn);
    } else {
        clearBedSpawn();
    }
    const savedPositionIsInWorld = save && save.player.y >= 0 && save.player.y < WORLD_HEIGHT + 4;
    const recoveredSavedPosition = !!save && !savedPositionIsInWorld;
    if (recoveredSavedPosition) console.warn('Posição do jogador fora do mundo; mantendo o restante do save e recuperando no ponto inicial.');
    const start = savedPositionIsInWorld ? save.player : spawnPoint;
    await waitForWorldRegion(start.x, start.z, { driveUpdates: true, onProgress: setWorldLoadProgress, radius: START_LOAD_RADIUS });
    player.pos.set(start.x + (onlineGuest ? 1.5 : 0), start.y, start.z);
    if (!unstickPlayer()) {
        for (let guard = 0; guard < 70 && collides(player.pos.x, player.pos.y, player.pos.z, player.height); guard++) player.pos.y += 1;
    }
    camera.position.set(player.pos.x, player.pos.y + player.eye, player.pos.z);
    
    // Zumbis locais: população pequena enquanto a malha detalhada é avaliada.
    // Multiplayer ainda não compartilha entidades hostis, portanto fica desativado nele.
    if (!online) {
        // A população de zumbis (criação, remoção, lógica de spawn) concentra-se
        // em src/entities/zombie-entity.js; `canStand` fica aqui porque o URL de
        // teste de inspeção também o usa.
        const canOccupy = (x, y, z) => {
            for (const dx of [-0.3, 0.3]) for (const dz of [-0.3, 0.3]) {
                if (!world.getChunk(floorDiv(Math.floor(x + dx), CHUNK_SIZE), floorDiv(Math.floor(z + dz), CHUNK_SIZE))) return false;
            }
            return !collidesInWorld(world, x, y, z, 1.8, 0.3);
        };
        const canStand = (x, y, z) => {
            for (const dx of [-0.29, 0.29]) for (const dz of [-0.29, 0.29]) {
                const bx = Math.floor(x + dx), bz = Math.floor(z + dz), by = Math.floor(y - 0.05);
                if (!world.getChunk(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE))) return false;
                const id = world.getBlock(bx, by, bz);
                if (!zombieFullBlockSupport(id, BLOCKS)) return false;
            }
            return canOccupy(x, y, z);
        };
        zombieVisibility = createZombieVisibilitySystem({ THREE, world });
        zombiePopulation = createZombiePopulationSystem({
            THREE, scene, world, ID, BLOCKS, CHUNK_SIZE, WORLD_HEIGHT,
            floorDiv, idx, WaterSystem, collidesInWorld, takeDamage,
            onGroan:(s,kind)=>{
                const gain=Math.max(0,1-Math.hypot(s.x-player.pos.x,s.y-player.pos.y,s.z-player.pos.z)/18);
                if(gain>.05)audio.play('zombie-groan',{gainScale:gain*(kind==='horde'?1:.55),rate:kind==='horde'?.92:.75});
            },
            onDoorKnock:(x,y,z)=>{
                const gain=Math.max(0,1-Math.hypot(x-player.pos.x,y-player.pos.y,z-player.pos.z)/16);
                if(gain>.05)audio.play('hit-wood',{gainScale:gain,rate:.86});
            },
        });
        // URL especial continua permitindo um exemplar perto para inspeção.
        if (urlParams.get('zumbiTeste') === '1') {
            let position = null;
            for (const [dx, dz] of [[0,-4],[4,0],[-4,0],[0,4],[3,-3],[-3,-3],[3,3],[-3,3]]) {
                for (const dy of [0, 1, -1, 2, -2]) {
                    const p = { x: Math.floor(player.pos.x + dx) + .5, y: Math.floor(player.pos.y) + dy, z: Math.floor(player.pos.z + dz) + .5 };
                    if (canStand(p.x, p.y, p.z)) { position = p; break; }
                }
                if (position) break;
            }
            if (position) zombiePopulation.add(position);
            else console.warn('Zumbi de teste: não há chão seguro próximo ao jogador.');
        }
    }

    initGameplayAssets();
    updateSky();
    document.getElementById('world-loading-title').textContent = 'Compilando shaders...';
    document.getElementById('world-loading-detail').textContent = 'Preparando os materiais da GPU.';
    // Objetos reais, inclusive os pools invisíveis, e amostras de factories
    // preguiçosas. Não inserimos criaturas ou luzes na cena de jogo.
    const warmMofim = creatureSystem.createModel().group;
    const warmSheep = sheepSystem.createModel().group;
    const warmZombie = online ? null : createZombieModel(THREE).root;
    for(const root of [warmMofim,warmSheep,warmZombie]) if(root)
        updateCreatureVoxelLighting(THREE,root,{sky:1,block:0});
    const warmTorch = createHeldTorch(THREE).group;
    const warmObjects = [warmMofim,warmSheep,warmZombie,warmTorch].filter(Boolean);
    const commonMaterials = [world.material,world.itemCutoutMaterial,world.water.material,spriteMaterial,tallGrassMaterial,
        ...breakParticles.warmupMaterials()];
    const heldWarmMaterials=playerLighting.warmupMaterials([...commonMaterials,...heldMushroomModels().materials]);
    const extras = [...warmObjects,...commonMaterials,...heldWarmMaterials,world.chunkMaterial,world.cutoutMaterial,world.water.surfaceMaterial,
        ...tallGrassMaterials.map((material,i)=>({material,geometry:grassGeometries[i],isInstancedMesh:true,instanceColor:true}))];
    refreshHeldItem();
    const warmItem=ITEMS[heldId];
    playerHeldItem.update(heldId,heldMesh,heldFlameMesh,
        Boolean(warmItem && warmItem.sprite?.kind !== 'bed' && itemRenderMode(warmItem) === 'sprite'),
        Boolean(warmItem && HELD_TOOL_KINDS.has(warmItem.sprite?.kind)),heldTorchTP);
    playerLighting.syncHeld(heldId,heldAnchor,playerHeldItem.anchor);
    playerLighting.prepareModel(warmTorch);
    updateHeldTorchLight();
    updatePlayerVoxelLight(1,cameraView==='first');
    // Aquece FXAA e ambos os destinos mesmo se a preferência inicial for off.
    const restoreFXAA=!fxaa.enabled;
    if(restoreFXAA)fxaa.setEnabled(true);
    const handExtras=[warmTorch,...commonMaterials,...heldWarmMaterials];
    const passes=[{scene,camera,extras},{scene:handScene,camera:handCamera,extras:handExtras}];
    if(fxaa.enabled)passes.push({scene,camera,extras,target:fxaa.renderTarget},
        {scene:handScene,camera:handCamera,extras:handExtras,target:fxaa.renderTarget});
    try {
        await precompileWorldShaders(THREE,renderer,{passes,onProgress:count=>{
            document.getElementById('world-loading-detail').textContent = `Preparando materiais da GPU: ${count}`;
        }});
        fxaa.warmup();
    } catch(error) {
        console.warn('Pré-compilação indisponível; o renderer compilará quando necessário.',error);
    } finally { if(restoreFXAA)syncFXAA(); }
    prevTime=performance.now();

    document.addEventListener('mousemove', onLookMove, true);
    controls = new PointerLockControls(camera, document.body);
    const unbindInputFocus = bindInputFocusReset({ win: window, doc: document,
        lockElement: document.body, reset: resetInputFlags });
    window.addEventListener('pagehide', function removeInputFocus(event) {
        if (event.persisted) return;
        unbindInputFocus();
        window.removeEventListener('pagehide', removeInputFocus);
    });
    const menu = document.getElementById('menu');
    const btnPlay = document.getElementById('btn-play');

    btnPlay.addEventListener('click', () => {
        startPlay({ preferMouse: lastPointerKind === 'mouse' });
    });
    // "Opções…" abre a mesma tela do menu de fora, agora com o jogo pausado
    // atrás. O que dá para aplicar na hora (sensibilidade, visão, volume e
    // gráficos) muda na hora; a distância de render vale no próximo mundo.
    const optionsDialog = document.getElementById('options-dialog');
    document.getElementById('btn-menu-options')?.addEventListener('click', () => {
        if (!optionsDialog) return;
        resetInputFlags();
        // o cartão de pausa sai de cena enquanto as opções estão abertas: duas
        // janelas empilhadas pareciam uma atravessando a outra
        document.body.classList.add('options-open');
        optionsDialog.showModal();
    });
    optionsDialog?.addEventListener('close', () => {
        document.body.classList.remove('options-open');
    });
    const btnWorlds = document.getElementById('btn-worlds');
    if (onlineGuest) btnWorlds.textContent = 'Sair da partida online';
    btnWorlds.addEventListener('click', async () => {
        if (onlineGuest) { clearSuffocationFeedback();online.leave(); location.reload(); return; }
        btnWorlds.disabled = true;
        btnWorlds.textContent = 'Salvando mundo...';
        const saved = await saveManager.flushAndRelease(false);
        if (!saved) {
            const leaveWithoutSaving = confirm(
                'Não foi possível salvar este mundo. Se sair agora, as alterações desde o último save serão perdidas. Deseja sair sem salvar?'
            );
            if (leaveWithoutSaving) {
                await saveManager.release();
                await touchImmersive.release();
                clearSuffocationFeedback();
                location.reload();
                return;
            }
            btnWorlds.disabled = false;
            btnWorlds.textContent = 'Voltar à seleção de mundos';
            return;
        }
        await touchImmersive.release();
        clearSuffocationFeedback();
        location.reload();
    });
    // Chat: Enter envia, Esc fecha sem enviar, ↑/↓ voltam o que já foi enviado.
    document.getElementById('chat-close').addEventListener('click', () => {
        restoreTouchFullscreen();
        closeChat();
    });
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    if (chatForm && chatInput) {
        chatForm.addEventListener('submit', (event) => {
            event.preventDefault();
            restoreTouchFullscreen();
            submitChat();
        });
        chatInput.addEventListener('input', () => {
            chat.setDraft(chatInput.value);
            // Digitou: a volta do Tab recomeça do primeiro candidato.
            chatCompleter.reset();
            renderChatSuggest();
        });
        // A lista é clicável (e tocável no celular). `mousedown` com
        // preventDefault mantém o foco na linha em vez de roubá-lo para a lista.
        document.getElementById('chat-suggest')?.addEventListener('mousedown', (event) => {
            const item = event.target.closest?.('.chat-suggestion');
            if (!item) return;
            event.preventDefault();
            pickChatSuggestion(Number(item.dataset.index));
        });
        chatInput.addEventListener('keydown', (event) => {
            if (event.key === 'Tab') {
                event.preventDefault();
                completeChat(event.shiftKey);
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                closeChat();
                return;
            }
            if (event.key === 'Enter') {
                event.preventDefault();
                restoreTouchFullscreen();
                submitChat();
                return;
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                chatInput.value = chat.recall(event.key === 'ArrowUp' ? -1 : 1);
                chat.setDraft(chatInput.value);
                try { chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length); } catch { /* sem seleção */ }
            }
        });
    }

    controls.addEventListener('lock', () => syncPauseMenu({ locked: true }));
    renderer.domElement.addEventListener('click', () => {
        // Com o chat aberto, clicar na tela não pode recapturar o mouse no meio
        // da digitação.
        if (!playing() && !inventoryOpen && !dead && !chat.open && menu.style.display === 'none') {
            startPlay({ preferMouse: lastPointerKind === 'mouse' });
        }
    });
    document.getElementById('btn-respawn').addEventListener('click', () => {
        clearSuffocationFeedback();
        dead = false;
        deathEl.style.display = 'none';
        syncPauseMenu();
        startPlay();
    });
    controls.addEventListener('unlock', () => {
        const inventoryExit = inventoryOpen || inventoryUnlockPending;
        inventoryUnlockPending = false;
        syncPauseMenu({ locked: false });
        resetInputFlags();
        saveGame(true);
        if (inventoryExit) return;
        // Soltar o mouse para digitar no chat também não é pausa: o mundo segue.
        if (chat.open || chatUnlockPending) return;
        btnPlay.disabled = true;
        const originalText = btnPlay.innerText;
        btnPlay.innerText = 'Aguarde...';
        btnPlay.style.background = '#888888';
        btnPlay.style.cursor = 'not-allowed';
        setTimeout(() => {
            btnPlay.disabled = false;
            btnPlay.innerText = originalText;
            btnPlay.style.background = '';
            btnPlay.style.cursor = 'pointer';
        }, 1300);
    });

    function pressJump() {
        if (flightTap(creativeFlight, performance.now() / 1000, isCreative())) {
            player.vel.y = 0; player.fallDistance = 0;
            showToast(creativeFlight.flying ? 'Voando' : 'Voo desligado');
        }
    }

    document.addEventListener('keydown', (event) => {
        // Com o chat aberto, o teclado é dele (inclusive o T que abriu).
        if (chat.open) return;
        if (inventoryOpen) { handleInventoryKey(event); return; }
        if (!controls.isLocked || dead || document.hidden || document.querySelector('dialog[open]')) return;
        const code = event.code;
        // Autorepeat de uma tecla que ficou fisicamente apertada durante blur
        // não deve ressuscitar o movimento sem uma nova pressão.
        if (event.repeat && !pressedKeys.has(code)) return;
        pressedKeys.add(code);
        if (code === bindingCode('forward')) { moveForward = true; return; }
        if (code === bindingCode('left')) { moveLeft = true; return; }
        if (code === bindingCode('back')) { moveBackward = true; return; }
        if (code === bindingCode('right')) { moveRight = true; return; }
        if (code === bindingCode('jump')) { if (!event.repeat) pressJump(); jumpHeld = true; return; }
        if (code === bindingCode('drop')) { dropSelectedItem(); return; }
        if (code === bindingCode('toggleThirdPerson')) { if (!event.repeat) toggleThirdPerson(); return; }
        if (code === bindingCode('inventory')) { if (!event.repeat) openInventory(null, { focusFirst: true }); return; }
        // T abre o chat vazio; a barra abre já com o `/`, para comando.
        if (code === bindingCode('chat')) { if (!event.repeat) { event.preventDefault(); openChat(); } return; }
        if (code === bindingCode('command')) { if (!event.repeat) { event.preventDefault(); openChat(COMMAND_PREFIX); } return; }
        if (code === bindingCode('sprint') || ((bindingCode('sprint') === 'ShiftLeft' || bindingCode('sprint') === 'ShiftRight') && (code === 'ShiftLeft' || code === 'ShiftRight'))) { isSprinting = true; return; }
        if (code === bindingCode('crouch')) { wantToCrouch = true; return; }
        if (code === 'F4') { event.preventDefault(); cycleQuality(); return; }
        if (code === 'F3') {
            event.preventDefault();
            setDebugVisible(!debugVisible);
            return;
        }
        if (code.startsWith('Digit')) {
            const num = parseInt(event.key);
            if (num >= 1 && num <= 9) selectSlot(num - 1);
        }
    });

    document.addEventListener('keyup', (event) => {
        const code = event.code;
        pressedKeys.delete(code);
        if (code === bindingCode('forward')) { moveForward = false; return; }
        if (code === bindingCode('left')) { moveLeft = false; return; }
        if (code === bindingCode('back')) { moveBackward = false; return; }
        if (code === bindingCode('right')) { moveRight = false; return; }
        if (code === bindingCode('jump')) { jumpHeld = false; swimStrokeLocked = false; return; }
        if (code === bindingCode('sprint') || ((bindingCode('sprint') === 'ShiftLeft' || bindingCode('sprint') === 'ShiftRight') && (code === 'ShiftLeft' || code === 'ShiftRight'))) {
            isSprinting = pressedKeys.has(bindingCode('sprint')) ||
                ((bindingCode('sprint') === 'ShiftLeft' || bindingCode('sprint') === 'ShiftRight') &&
                    (pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight')));
            return;
        }
        if (code === bindingCode('crouch')) { wantToCrouch = false; return; }
    });

    document.addEventListener('wheel', (event) => {
        if (!controls.isLocked) return;
        selectSlot((selectedSlot + (event.deltaY > 0 ? 1 : 8)) % 9);
    });

    document.addEventListener('pointerdown', (event) => {
        lastPointerKind = event.pointerType || 'mouse';
    }, true);

    document.addEventListener('contextmenu', (e) => e.preventDefault());

    // Ação do "usar": o botão direito do mouse e o botão Usar do toque precisam
    // fazer exatamente a mesma coisa — estação, porta, comida ou colocar bloco.
    function useHeldItem({ sneaking = false } = {}) {
        // Dormindo, a mão não usa nada: o clique na cama já virou a dormida.
        if (sleep.active) return;
        updateTarget();

        const held = inventory.slots[selectedSlot];
        const station = currentHit && BLOCKS[currentHit.type].station;
        const door = Boolean(currentHit && woodDoorPart(currentHit.type));
        const bed = Boolean(currentHit && isBedBlock(currentHit.type));
        const food = Boolean(held && ITEMS[held.id].food);
        const intent = rightClickIntent({ sneaking, station, door, bed, food });

        if (intent === 'station') { openStation(station, currentHit); return; }
        if (intent === 'door') { toggleWoodDoor(currentHit); return; }
        if (intent === 'bed') { trySleep(currentHit); return; }
        // Comer funciona mirando para qualquer lugar (inclusive um bloco).
        if (intent === 'eat') {
            if (isCreative()) return;
            if (hunger < MAX_HUNGER) {
                eat.active = true;
                eat.progress = 0;
                eat.lastStage = 0;
                eat.slot = selectedSlot;
                eat.id = held.id;
                pendingAppleCrumbBites.length = 0;
            }
            else showToast('Você não está com fome');
            return;
        }

        if (!currentHit) return;
        const type = held ? (ITEMS[held.id].block || 0) : 0;
        const { nx, ny, nz } = currentHit;
        if (type === 0 || (nx === 0 && ny === 0 && nz === 0)) return;
        const px = currentHit.x + nx, py = currentHit.y + ny, pz = currentHit.z + nz;
        if (py < 0 || py >= WORLD_HEIGHT) return;
        let placedType = type;
        if (type === ID.TORCH) {
            const supportType = nx !== 0 || nz !== 0 ? world.getBlock(px - nx, py, pz - nz) : world.getBlock(px, py - 1, pz);
            if (!BLOCKS[supportType]?.solid || ny < 0) return;
            if (nx > 0) placedType = ID.TORCH_WALL_XP;
            else if (nx < 0) placedType = ID.TORCH_WALL_XN;
            else if (nz > 0) placedType = ID.TORCH_WALL_ZP;
            else if (nz < 0) placedType = ID.TORCH_WALL_ZN;
        }

        // Se a posição para colocar o bloco contiver água, o bloco irá substituí-la normalmente!
        const blockAtTarget = world.getBlock(px, py, pz);
        if (isGlowMushroom(type, ID)) {
            // Replantio: o cogumelo é criatura de caverna. Pega em pedra ou terra
            // (grama, pedregulho e cascalho contam) e só no escuro — com luz do
            // céu ele não vinga, então ninguém ilumina o jardim com ele.
            if (!canPlantGlowMushroom({
                support: world.getBlock(px, py - 1, pz),
                skyLight: world.skyLightAt(px, py, pz),
                below: WaterSystem.isBlock(blockAtTarget) ? 0 : blockAtTarget,
            }, ID)) {
                showToast('O cogumelo precisa de pedra ou terra, no escuro');
                return;
            }
        }
        if (blockAtTarget !== 0 && !WaterSystem.isBlock(blockAtTarget) && BLOCKS[blockAtTarget]?.solid !== false) return;

        if (intersectsPlayer(px, py, pz)) return;
        // A cama tem frente própria mesmo sem face frontal: a cabeceira foge do
        // jogador, então a direção é a do jogador **para** o bloco.
        const facing = isBedFoot(placedType)
            ? facingTowardPlayer(player.pos.x, player.pos.z, px + 0.5, pz + 0.5)
            : BLOCKS[placedType]?.tiles.front !== undefined
                ? facingTowardPlayer(px + 0.5, pz + 0.5, player.pos.x, player.pos.z)
                : null;
        const placed = placedType === ID.WOOD_DOOR_BOTTOM
            ? placeWoodDoor(px, py, pz, facing)
            : isBedFoot(placedType)
                ? placeBed(px, py, pz, facing, placedType)
                : world.setBlock(px, py, pz, placedType, facing);
        if (placed) {
            world.prioritizePlayerMesh?.(px,pz);
            if (!isCreative()) inventory.removeOne(selectedSlot);
            updateHotbarUI();
            startPunch(handAnim);
            const placeSound = materialSoundName(placedType, 'place');
            if (placeSound) audio.play(placeSound, { rate: stepPitch() });
            if(!isCreative())alertZombieBySound(zombiePopulation,px+.5,py+.5,pz+.5,'place');
            haptic('place');
        } else if (placedType === ID.WOOD_DOOR_BOTTOM) {
            showToast('A porta precisa de apoio sólido e de dois blocos livres');
        } else if (isBedFoot(placedType)) {
            showToast('A cama precisa de dois blocos livres e de apoio embaixo');
        }
    }

    document.addEventListener('mousedown', (event) => {
        if (!playing() || inventoryOpen || chat.open || dead || document.hidden || document.querySelector('dialog[open]')) return;
        if (event.button === 0) {
            mouseLeftHeld = true;
            syncAttackHeld();
            // Também mostra o corte se o clique no ar começar e acabar entre quadros.
            const id = inventory.slots[selectedSlot]?.id;
            if (!sleep.active && ITEMS[id]?.tool?.type === 'sword') beginSwordSwing(swordSwing, id, performance.now() * .001);
            return;
        }
        if (event.button !== 2) return;
        useHeldItem({ sneaking: event.shiftKey || wantToCrouch });
    });

    document.addEventListener('mouseup', (event) => {
        if (event.button === 0) { mouseLeftHeld = false; syncAttackHeld(); }
        if (event.button === 2) cancelEating();
    });

    // --- controles de toque ---------------------------------------------
    // Um dedo no joystick move (mesmos botões do WASD), um dedo arrastando na
    // tela olha (mesmo `look` do mouse) e os botões da direita fazem o resto.
    function setupTouchControls() {
        const ui = document.getElementById('touch-ui');
        const stick = document.getElementById('touch-stick');
        const knob = document.getElementById('touch-stick-knob');
        const canvas = renderer.domElement;
        if (!ui || !stick || !knob) return;

        function applyStick(dx, dy) {
            // O raio cresce com o tamanho escolhido nas opções: empurrar "até o
            // fim" tem de ser o mesmo gesto proporcional no joystick pequeno e
            // no grande.
            const radius = touchStickRadius(touchScale);
            const vector = stickVector(dx, dy, radius);
            touchStick.x = vector.x;
            touchStick.y = vector.y;
            const move = movementFromStick(vector);
            moveForward = move.forward;
            moveBackward = move.backward;
            moveLeft = move.left;
            moveRight = move.right;
            isSprinting = move.sprint;
            knob.style.transform =
                `translate(${(vector.x * radius).toFixed(1)}px, ${(vector.y * radius).toFixed(1)}px)`;
        }

        function releaseStick() {
            touchStick.pointerId = null;
            touchStick.x = touchStick.y = 0;
            moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
            resetTouchStickVisual();
        }

        stick.addEventListener('pointerdown', (event) => {
            if (touchEditing) return; // editando, o dedo move a peça, não o jogador
            if (!playing() || inventoryOpen || chat.open || dead || document.hidden || touchStick.pointerId !== null) return;
            event.preventDefault();
            touchStick.pointerId = event.pointerId;
            // o centro é onde o dedo encostou: um toque no meio do disco não anda
            touchStick.centerX = event.clientX;
            touchStick.centerY = event.clientY;
            stick.setPointerCapture?.(event.pointerId);
            applyStick(0, 0);
        });
        stick.addEventListener('pointermove', (event) => {
            if (event.pointerId !== touchStick.pointerId) return;
            event.preventDefault();
            applyStick(event.clientX - touchStick.centerX, event.clientY - touchStick.centerY);
        });
        for (const type of ['pointerup', 'pointercancel']) {
            stick.addEventListener(type, (event) => {
                if (event.pointerId !== touchStick.pointerId) return;
                releaseStick();
            });
        }

        // Arrastar olha; toque curto golpeia; segurar minera. No modo sem
        // mira, o alvo é o ponto tocado; no outro, é sempre o centro.
        function gestureAt(event, released = false) {
            return touchGesture({
                dx: event.clientX - touchLook.startX,
                dy: event.clientY - touchLook.startY,
                elapsed: performance.now() - touchLook.startedAt,
                released,
            });
        }

        function startBreaking() {
            touchLook.mode = 'hold';
            if (fingerAimEnabled()) setFingerAim(touchLook.lastX, touchLook.lastY);
            syncAttackHeld();
            pressButton('break', true);
        }

        function endGesture() {
            if (touchLook.holdTimer) { clearTimeout(touchLook.holdTimer); touchLook.holdTimer = 0; }
            const wasHolding = touchLook.mode === 'hold';
            touchLook.pointerId = null;
            touchLook.mode = 'wait';
            syncAttackHeld();
            if (wasHolding) pressButton('break', touchBreakPointerId !== null);
            clearTouchAim();
            updateTarget();
        }

        canvas.addEventListener('pointerdown', (event) => {
            if (touchEditing) return; // o fundo não faz nada enquanto se arrasta peças
            if (!playing() || inventoryOpen || chat.open || dead || document.hidden || event.pointerType === 'mouse' || touchLook.pointerId !== null) return;
            event.preventDefault();
            touchLook.pointerId = event.pointerId;
            touchLook.lastX = touchLook.startX = event.clientX;
            touchLook.lastY = touchLook.startY = event.clientY;
            touchLook.startedAt = performance.now();
            touchLook.mode = 'wait';
            canvas.setPointerCapture?.(event.pointerId);
            // O relógio não pode depender de `pointermove`: um dedo parado não
            // gera evento nenhum, e sem este timer segurar nunca viraria cavar.
            touchLook.holdTimer = setTimeout(() => {
                if (playing() && touchLook.pointerId === event.pointerId && touchLook.mode === 'wait') startBreaking();
            }, TOUCH_HOLD_MS);
        });
        canvas.addEventListener('pointermove', (event) => {
            if (event.pointerId !== touchLook.pointerId) return;
            event.preventDefault();
            if (touchLook.mode === 'hold' && fingerAimEnabled()) {
                touchLook.lastX = event.clientX; touchLook.lastY = event.clientY;
                setFingerAim(event.clientX, event.clientY);
                return;
            }
            // Depois de iniciar a mineração, arrastar continua girando a câmera
            // sem soltar a ação: a mira central segue a direção do olhar.
            if (touchLook.mode !== 'hold' && gestureAt(event) === 'look') touchLook.mode = 'look';
            if (touchLook.mode !== 'look' && touchLook.mode !== 'hold') return;
            const next = lookAfterDrag(look, event.clientX - touchLook.lastX, event.clientY - touchLook.lastY, {
                sensitivity: touchLookScale,
                maxPitch: MAX_PITCH,
            });
            touchLook.lastX = event.clientX;
            touchLook.lastY = event.clientY;
            look.yaw = next.yaw;
            look.pitch = next.pitch;
            applyLook();
        });
        canvas.addEventListener('pointerup', (event) => {
            if (event.pointerId !== touchLook.pointerId) return;
            const gesture = gestureAt(event, true);
            if (touchLook.mode === 'wait' && gesture === 'tap' && playing() && !sleep.active) {
                if (fingerAimEnabled()) setFingerAim(event.clientX, event.clientY);
                performTouchTapAttack({ updateTarget, strikeCreature, updateMining,
                    punch: () => startPunch(handAnim) });
            }
            endGesture();
        });
        canvas.addEventListener('pointercancel', (event) => {
            if (event.pointerId === touchLook.pointerId) endGesture();
        });

        // Botões de ação.
        function pressButton(id, pressed) {
            const button = ui.querySelector(`[data-touch="${id}"]`);
            if (!button) return;
            button.classList.toggle('pressed', pressed);
            button.setAttribute('aria-pressed', String(pressed));
        }
        for (const button of ui.querySelectorAll('[data-touch]')) {
            const id = button.dataset.touch;
            const hold = id === 'jump' || id === 'break';
            button.addEventListener('pointerdown', (event) => {
                event.preventDefault();
                if (touchEditing) return; // editando, o botão é peça e não ação
                if (!playing() || inventoryOpen || chat.open || dead || document.hidden) return;
                haptic('button');
                button.setPointerCapture?.(event.pointerId);
                if (id === 'jump') { pressJump(); jumpHeld = true; pressButton(id, true); return; }
                if (id === 'break') {
                    if (touchBreakPointerId !== null) return;
                    touchBreakPointerId = event.pointerId;
                    syncAttackHeld(); pressButton(id, true); return;
                }
                if (id === 'use') useHeldItem({ sneaking: wantToCrouch });
                else if (id === 'crouch') {
                    wantToCrouch = !wantToCrouch;
                    pressButton(id, wantToCrouch);
                } else if (id === 'inventory') openInventory(null);
                else if (id === 'chat') openChat();
                else if (id === 'camera') toggleThirdPerson();
                else if (id === 'pause') pauseTouchPlay();
            });
            if (!hold) continue;
            for (const type of (id === 'jump' ? ['pointerup', 'pointercancel', 'pointerleave'] : ['pointerup', 'pointercancel', 'lostpointercapture'])) {
                button.addEventListener(type, (event) => {
                    if (id === 'jump') { jumpHeld = false; swimStrokeLocked = false; }
                    else {
                        if (event.pointerId !== touchBreakPointerId) return;
                        touchBreakPointerId = null;
                        syncAttackHeld();
                        pressButton(id, touchLook.mode === 'hold');
                        return;
                    }
                    pressButton(id, false);
                });
            }
        }

        // --- modo de edição: cada peça arrasta para onde o jogador quiser ---
        // Fora do modo de edição `beginPieceDrag` devolve false na hora: os
        // mesmos elementos continuam sendo joystick e botões de ação.
        for (const piece of TOUCH_PIECES) {
            const el = touchPieceElement(piece);
            if (!el) continue;
            el.addEventListener('pointerdown', (event) => beginPieceDrag(event, piece, el));
        }
        document.addEventListener('pointermove', movePieceDrag, { passive: false });
        document.addEventListener('pointerup', endPieceDrag);
        document.addEventListener('pointercancel', endPieceDrag);

        document.getElementById('btn-touch-positions-done')?.addEventListener('click', () => setTouchEditing(false));
        document.getElementById('btn-touch-positions-reset')?.addEventListener('click', () => {
            touchPositions = emptyTouchPositions();
            touchPositions = saveTouchPositions(touchPositions);
            applyTouchPositions();
        });

        // Hotbar: no toque não existe roda do mouse, então cada casa é um botão.
        for (let i = 0; i < 9; i++) {
            const slot = document.getElementById(`slot-${i}`);
            slot?.addEventListener('pointerdown', (event) => {
                if (!playing() || inventoryOpen) return;
                event.preventDefault();
                selectSlot(i);
            });
        }
    }

    if (touchMode) setupTouchControls();
    if (debugOption) debugOption.hidden = false;

    setInterval(() => { if (saveManager.hasDirtyState() && (playing() || online?.host)) saveGame(true); }, 30000);
    // O flush de ciclo de vida é registrado no manager antes dos recursos GPU.

    if (new URLSearchParams(location.search).has('debug')) {
        window.dbg = {
            position: () => player.pos.toArray(),
            fallingLeaves: () => ({ count: fallingLeaves.count, trees: fallingLeaves.treeCount }),
            peerPosition: () => peerAvatar?.root.visible ? peerAvatar.root.position.toArray() : null,
            damage: (n = 1) => { invuln = 0; takeDamage(n); },
            kill: () => { invuln = 0; takeDamage(999, 'kill'); },
            hunger: (n) => { hunger = n; updateSurvivalUI(); },
            saturation: (n) => { saturation = n; },
            exhaust: (n) => addExhaustion(n),
            give: (id, n = 1) => { inventory.add(id, n); updateHotbarUI(); },
            time: (t) => { worldClock.time = t; updateSky(); },
            // Ajuda a testar portas e blocos sem precisar mirar com o mouse.
            blockAt: (x, y, z) => world.getBlock(x, y, z),
            performance: () => ({mesherMs:world.lastMeshMs,meshPending:world.meshPending??world.dirty.size,programs:renderer.info.programs?.length??0}),
            meshWorker: () => world.meshQueue.stats,
            meshVersionAt: (x,z) => {
                const c=world.getChunk(floorDiv(x,CHUNK_SIZE),floorDiv(z,CHUNK_SIZE));
                return c?{version:c.meshVersion,applied:c.appliedMeshRevision??-1}:null;
            },
            pointLights: () => {
                let count=0, active=0;
                scene.traverse(object=>{
                    if(object.isPointLight){count++;if(object.intensity>0)active++;}
                });
                return {count,active};
            },
            lightAt: (x, y, z) => {
                const chunk = world.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
                if (!chunk || y < 0 || y >= WORLD_HEIGHT) return null;
                const i = idx(x - chunk.cx * CHUNK_SIZE, y, z - chunk.cz * CHUNK_SIZE);
                return { sky: chunk.skyLight[i], block: chunk.blockLight[i] };
            },
            rebuildLight: (cx, cz) => {
                const chunk = world.getChunk(cx, cz);
                if (!chunk) return false;
                world.rebuildSkyLight(chunk);
                return true;
            },
            setBlock: (id, x, y, z) => world.setBlock(x, y, z, id),
            toggleDoor: (x, y, z) => toggleWoodDoor({ x, y, z }),
            placeDoorAt: (x, y, z, facing = 'south') =>
                placeWoodDoor(x, y, z, facing) ? world.getBlock(x, y, z) : 0,
        };
    }

    worldSaveReady = true;
    if (!save || recoveredSavedPosition) saveManager.markDirty();
    if (online) startOnlinePlay();
    updateSurvivalUI();
    document.getElementById('btn-play').disabled = false;
    document.getElementById('world-loading').hidden = true;
    if (recoveredSavedPosition) showToast('Posição recuperada no ponto inicial; seu mundo foi preservado.');
}

function toggleThirdPerson() {
    cameraView = nextCameraView(cameraView);
    if (touchLook.mode !== 'hold') clearTouchAim();
    document.body.classList.toggle('camera-front', cameraView === 'front');
    showToast({ first: 'Primeira pessoa', rear: 'Terceira pessoa — costas', front: 'Terceira pessoa — frente' }[cameraView]);
}

function updatePlayerBody(firstPerson) {
    firstPersonBody.setFirstPerson(firstPerson);
    const yaw = look.yaw + Math.PI;
    const gaitNow = gaitPose(gait);
    const ground = groundPose(locomotion, gaitNow.phase, gaitNow.amplitude);
    const pose = swimPose(swimState, { yaw, height: player.height, punch: heldSwordPose ? 0 : handSwingAmount(handAnim).swing });
    // Rotação visual em torno do meio do corpo; posição física continua intacta.
    playerModel.root.position.set(player.pos.x + pose.offsetX, player.pos.y + pose.offsetY, player.pos.z + pose.offsetZ);
    playerModel.root.rotation.set(pose.tilt, yaw, 0, 'YXZ');
    playerModel.root.scale.y = player.height / H_STAND;
    playerModel.leftLeg.rotation.x = pose.leftLeg;
    playerModel.rightLeg.rotation.x = pose.rightLeg;
    playerModel.leftArm.rotation.x = pose.leftArm;
    const pickaxe = pickaxeMiningPose(ITEMS[heldId]?.tool?.type, handAnim);
    playerModel.rightArm.rotation.x = pose.rightArm - 0.65 * pickaxe.lift + 0.4 * pickaxe.strike;
    playerModel.torso.rotation.x = 0;
    playerModel.head.rotation.y = 0;
    applyGroundPose(playerModel, locomotionRig, ground, 1 - swimState.blend);
    if (firstPerson) {
        playerArmor.sync();
        firstPersonBody.align(player.pos, yaw, 1 - swimState.blend);
        return;
    }
    const tpHeldMesh = playerHeldItem.anchor.children[0] ?? null;
    applyThirdPersonHeldArmPose(playerModel, locomotionRig, Boolean(tpHeldMesh), ground, 1 - swimState.blend);
    playerModel.rightArm.rotation.y = 0;
    playerModel.rightArm.rotation.z = 0;
    locomotionRig.elbows[1].rotation.z = 0;
    if (heldSwordPose) applyThirdPersonSwordPose(playerModel, locomotionRig, heldSwordPose, 1 - swimState.blend);
    setAppleBiteStage(tpHeldMesh, currentEatPose.stage);
    setMuttonBiteStage(tpHeldMesh, currentEatPose.stage);
    applyThirdPersonEatPose(playerModel, locomotionRig, tpHeldMesh, currentEatPose, 1 - swimState.blend);
    if (pendingAppleCrumbBites.length > 0 && thirdPersonCrumbs && tpHeldMesh) {
        playerModel.root.updateMatrixWorld(true);
        const mouthObj = playerModel.head.getObjectByName('mouth') || playerModel.head;
        mouthObj.getWorldPosition(_tpMouthWorld);
        const crumbTarget = tpHeldMesh.getObjectByName?.('biteTarget') || tpHeldMesh;
        crumbTarget.getWorldPosition(_tpAppleWorld);
        _tpMouthWorld.lerp(_tpAppleWorld, 0.58);
        for (const ev of pendingAppleCrumbBites) {
            if (GAME_SETTINGS.particles !== 'off') thirdPersonCrumbs.burst(_tpMouthWorld, ev.bite, 1, ev.kind);
        }
        pendingAppleCrumbBites.length = 0;
    }
    playerArmor.sync();
}

// A câmera de interação permanece nos olhos. A câmera visual fica na linha
// do olhar: atrás ou na frente, conforme a vista escolhida.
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

let peerAvatar, peerPose, nextPoseAt = 0;
function startOnlinePlay() {
    peerAvatar = createPlayerModel(THREE);
    peerAvatar.root.visible = false;
    scene.add(peerAvatar.root);
    function disconnected() {
        peerAvatar.root.visible = false;
        peerPose = null;
        if (onlineGuest) {
            if (document.pointerLockElement) document.exitPointerLock();
            const ended = document.getElementById('online-ended');
            ended.oncancel = event => event.preventDefault();
            document.getElementById('online-leave').onclick = () => location.reload();
            touchActive = false;
            resetInputFlags();
            ended.showModal();
        } else {
            saveGame(true, true);
            showToast('O colega saiu da partida.', 4500);
        }
    }
    window.addEventListener('online-room-closed', disconnected, { once: true });
    if (!online.connected) { disconnected(); return; }
    online.receive(packet => {
        if (packet.kind === 'block') {
            if (packet.type === 0) {
                const previousType = world.getBlock(packet.x, packet.y, packet.z);
                if (online.host && previousType === ID.CHEST) spillChest(packet.x, packet.y, packet.z);
                else if (onlineGuest && previousType === ID.CHEST) {
                    setChestOpen(`${packet.x},${packet.y},${packet.z}`, false);
                    chests.delete(`${packet.x},${packet.y},${packet.z}`);
                }
                if (online.host && previousType === ID.FURNACE) spillFurnace(packet.x, packet.y, packet.z);
                else if (onlineGuest && previousType === ID.FURNACE) furnaces.delete(`${packet.x},${packet.y},${packet.z}`);
            }
            world.applyOnlineBlock(packet);
            // O anfitrião ordena as edições, inclusive quando ambos mexem na mesma célula.
            if (online.host) online.send(packet);
        } else if (packet.kind === 'drop:spawn' && online.host && packet.dropId.startsWith('request:')) {
            const dropId = `${SEED}:${++onlineDropSequence}`;
            const accepted = { ...packet, dropId };
            online.state.registerDrop(accepted);
            spawnItemEntity(packet.itemId, packet.count,
                new THREE.Vector3(packet.x, packet.y, packet.z),
                new THREE.Vector3(packet.vx, packet.vy, packet.vz), 0.5, packet.damage || 0, { dropId, remote: true, noMerge: true });
            online.send(accepted);
        } else if (packet.kind === 'drop:spawn' && onlineGuest) {
            if (online.state.registerDrop(packet)) spawnItemEntity(packet.itemId, packet.count,
                new THREE.Vector3(packet.x, packet.y, packet.z),
                new THREE.Vector3(packet.vx, packet.vy, packet.vz), 0.5, packet.damage || 0,
                { dropId: packet.dropId, remote: true, noMerge: true });
        } else if (packet.kind === 'drop:pickup' && online.host) {
            const index = itemEntities.findIndex(entity => entity.dropId === packet.dropId);
            if (index >= 0 && online.state.collectDrop(packet.dropId)) {
                const entity = itemEntities[index];
                online.send({ kind: 'drop:remove', dropId: entity.dropId, itemId: entity.id,
                    count: entity.count, damage: entity.damage, collector: 'guest' });
                online.state.removeDrop(packet.dropId);
                removeItemEntity(index);
            }
        } else if (packet.kind === 'drop:remove' && onlineGuest) {
            const index = itemEntities.findIndex(entity => entity.dropId === packet.dropId);
            if (index >= 0) {
                const entity = itemEntities[index];
                if (packet.collector === 'guest' && pendingDropPickups.has(packet.dropId)) {
                    const left = inventory.add(packet.itemId ?? entity.id, packet.count ?? entity.count,
                        0, inventory.slots.length, packet.damage ?? entity.damage);
                    updateHotbarUI();
                    if (left > 0) online.send({ kind: 'drop:spawn', dropId: `request:${SEED}:${++onlineDropSequence}`,
                        itemId: entity.id, count: left, damage: entity.damage, x: entity.pos.x, y: entity.pos.y, z: entity.pos.z,
                        vx: 0, vy: 1, vz: 0 });
                }
                online.state.removeDrop(packet.dropId);
                removeItemEntity(index);
            }
        } else if (packet.kind === 'container:request' && online.host) {
            const key = `${packet.x},${packet.y},${packet.z}`;
            if (packet.type === 'chest' && !chests.has(key)) chests.set(key, { inv: new Inventory(27) });
            if (packet.type === 'furnace' && !furnaces.has(key)) furnaces.set(key, { inv: new Inventory(3), burn: 0, burnMax: 0, cook: 0 });
            const current = online.state.readContainer(packet);
            let snapshot = onlineContainerPacket(packet.type, key, 'container:sync', current?.rev ?? 0);
            if (!snapshot) {
                const initial = onlineContainerPacket(packet.type, key, 'container:update', 0);
                const accepted = initial && online.state.acceptContainer(initial);
                snapshot = accepted;
            }
            if (snapshot) online.send(snapshot);
        } else if (packet.kind === 'container:update' && online.host) {
            const accepted = online.state.acceptContainer(packet);
            if (accepted) { applyOnlineContainer(accepted); online.send(accepted); }
            else {
                const current = online.state.readContainer(packet);
                if (current) online.send(current);
            }
        } else if (packet.kind === 'container:sync' && onlineGuest) {
            online.state.acceptContainer(packet);
            applyOnlineContainer(packet);
        } else if (packet.kind === 'weather' && online.host) {
            world.rain.weather.set(packet.mode);
        } else if (packet.kind === 'chat') {
            chat.add(`Colega: ${packet.text}`, { kind: 'say', at: chatNow() });
        } else if (packet.kind === 'pose') {
            peerPose = packet;
            if (!peerAvatar.root.visible) peerAvatar.root.position.set(packet.x, packet.y, packet.z);
            peerAvatar.root.visible = true;
            if (onlineGuest) {
                worldClock.time = packet.clock;
                if (packet.rain !== undefined) world.rain.weather.follow(packet.rain);
            }
        }
    });
}

function updateOnlinePlay(now, dt) {
    if (!online.connected) return;
    if (now >= nextPoseAt) {
        nextPoseAt = now + 100;
        online.send({ kind: 'pose', x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: look.yaw, clock: worldClock.time, rain: world.rain.weather.intensity });
    }
    if (!peerPose) return;
    const body = peerAvatar.root;
    body.position.lerp(peerPose, 1 - Math.exp(-18 * dt));
    body.rotation.y = peerPose.yaw + Math.PI;
}

function sheepSkyLight(x,y,z){return readObjectLight(x,y,z)?.sky??0;}
const mobFramePlayer={pos:null,vel:null,crouching:false},mofimFrame={night:0},sheepFrame={day:0,heldItemId:0,rainIntensity:0,zombies:null,skyLight:sheepSkyLight};
const zombieFrame={zombiePopulation:null,eyeTarget:null,canSee:null,player:null,now:0,sightRevision:0,dead:false,creative:false,PLAYER_RADIUS,crouching:false,running:false,torch:false,light:15,sheep:null};
const swimFrame={dt:0,feetInWater:false,headInWater:false,onGround:false,gaitAmplitude:0};
const leavesFrame={player:null,camera:null,wind:0,quality:0,light:0};
const adaptFrame={lockScale:false};
const spawnZombies=urlParams.get('zumbiTeste')!=='1';
function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const rawDt = (now - prevTime) / 1000;
    prevTime = now;
    const dt = Math.min(rawDt, 0.05);
    applyLook();

    // Com o chat aberto o mundo continua rodando (como no Minecraft): o sol
    // anda, a água corre, os bichos vivem. Só o jogador é que fica parado,
    // porque o mouse está solto e as teclas vão para a linha de digitação.
    const worldRunning = playing() || chat.open;
    // Tempo do mundo, jogador, drops e fornalhas também mudam sem editar voxel.
    if (worldRunning || inventoryOpen || sleep.active) saveManager.markDirty();
    debugFrameSamples.record(rawDt * 1000, debugVisible && worldRunning && !document.hidden);
    if (worldRunning) {
        // Dormindo, o corpo fica parado: quem manda na câmera é `updateSleep`,
        // e o jogador não anda, não cava e não come.
        if (!sleep.active) updatePhysics(dt);
        // O Mofim é bicho de noite: o céu diz a hora (1 = noite fechada) e ele
        // aparece ao anoitecer / vai embora ao amanhecer.
        mobFramePlayer.pos=player.pos;mobFramePlayer.vel=player.vel;mobFramePlayer.crouching=isCrouching;
        mofimFrame.night=1-worldSky.day;
        creatureSystem.update(dt,mobFramePlayer,true,mofimFrame);
        // A ovelha é o contrário: de dia ela está no pasto (`worldSky.day` perto
        // de 1). Mansa, mas desconfiada: o jogador chegando rápido (e não
        // agachado) faz o bando parar e encarar.
        sheepFrame.day=worldSky.day;sheepFrame.heldItemId=inventory.slots[selectedSlot]?.id??0;
        beginAiSensorFrame(Math.floor(now));
        sheepFrame.rainIntensity=world.rain?.weather.intensity??0;
        sheepFrame.zombies=zombiePopulation?.entities??null;
        sheepSystem.update(dt,mobFramePlayer,true,sheepFrame);
        if (zombiePopulation) {
            // A visão, a mira e o passo de cada zumbi concentram-se em
            // src/entities/zombie-entity.js (updateZombiePopulation).
            zombieFrame.zombiePopulation=zombiePopulation;zombieFrame.eyeTarget=zombieVisibility.eyeTarget;
            zombieFrame.canSee=zombieVisibility.canSee;zombieFrame.player=player;zombieFrame.now=now;
            zombieFrame.sightRevision=world.sightRevision;zombieFrame.dead=dead;zombieFrame.creative=isCreative();
            zombieFrame.crouching=isCrouching;
            zombieFrame.running=isSprinting&&!isCrouching&&player.onGround&&Math.hypot(player.vel.x,player.vel.z)>2.2;
            zombieFrame.torch=inventory.slots[selectedSlot]?.id===ID.TORCH;
            const light=readObjectLight(Math.floor(player.pos.x),Math.floor(player.pos.y+player.eye),Math.floor(player.pos.z));
            zombieFrame.light=Math.max(light?.block??0,(light?.sky??0)*worldSky.day);
            zombieFrame.sheep=sheepSystem.entities;
            updateZombiePopulation(zombieFrame,dt,worldSky.day,spawnZombies);
        }
        updateCreatureLightsFromVoxels();
        updateContactShadows();
        updateSurvival(dt);
        updateItemEntities(dt);
        breakParticles.update(dt);
        if (thirdPersonCrumbs) thirdPersonCrumbs.update(dt);
    }
    // A dormida anda mesmo com o jogador parado: ela é quem mexe na câmera.
    if (sleep.active) updateSleep(dt);
    // Mirar, cavar e comer são do mouse: com o chat aberto não há mouse no jogo.
    if (playing() && !sleep.active && !inventoryOpen && !chat.open && !dead && !document.hidden) {
        updateTarget();
        if (!strikeCreature()) updateMining(dt);
        updateEating(dt);
    }
    world.water.updateSubmersion(world, player);
    // Avança uma vez por quadro, inclusive em primeira pessoa; a câmera de
    // toque pode chamar updateThirdPerson mais de uma vez no mesmo quadro.
    if (sleep.active || dead) {
        swimState.blend = 0;
        swimState.phase = 0;
    } else if (worldRunning) {
        swimFrame.dt=dt;swimFrame.feetInWater=world.water.feetInWater;swimFrame.headInWater=world.water.headInWater;
        swimFrame.onGround=player.onGround;swimFrame.gaitAmplitude=gait.amplitude;
        advanceSwim(swimState,swimFrame);
    }
    world.water.update(world, dt, now);

    if (worldRunning || inventoryOpen) {
        updateWorldClock(dt);
        if (!document.hidden) world.rain.weather.step(dt);
        updateFurnaces(dt);
        world.furnaceSmoke.update(dt, GAME_SETTINGS.particles === 'off' ? NO_FURNACES : furnaces, world, player.pos);
        if (inventoryOpen && station && station.type === 'furnace') {
            if (furnaceDirty) { furnaceDirty = false; renderInventory(); }
            else updateFurnaceBars();
        }
    }
    updateSky();

    
    // Override da visão embaixo d'água
    if (world.water.headInWater) {
        scene.fog.color.setHex(0x113366);
        scene.fog.near = 0.1;
        scene.fog.far = 15;
        scene.background.setHex(0x113366); 
    }
    
    if (worldRunning || inventoryOpen) worldClouds.update(dt, camera);
    else worldClouds.update(0, camera);
    // O chat desenha todo quadro, mas só mexe no DOM quando o texto muda (o que
    // inclui a linha que apaga sozinha).
    renderChat();
    updateHand(dt);
    updateCrackVisual(dt);
    updateAmbient(dt);
    updateCaveAmbience();
    updateGrassWind(dt);
    updateWaterfall(dt);
    // Flash de dano desligado (opção Efeitos): o vermelho nunca aparece; a
    // contagem segue para o caso de religarem no meio da pancada.
    hurtFlash = Math.max(0,hurtFlash-dt*2);
    const meshCamera=cameraView==='first'||sleep.active?camera:thirdCamera;
    meshCamera.updateMatrixWorld();
    meshFrustum.setFromProjectionMatrix(meshViewProjection.multiplyMatrices(meshCamera.projectionMatrix,meshCamera.matrixWorldInverse));
    world.update(player.pos.x, player.pos.z, undefined, dt);
    world.placedTorches.update(now);
    // Cama que perdeu o chão (o jogador cavou embaixo dela) desaba: as duas
    // metades somem, cai o item e o renascimento que ela guardava se perde.
    const camasSemApoio = world.takeUnsupportedBeds();
    if (camasSemApoio) for (const perdida of camasSemApoio) dropBedWhenUnsupported(perdida);
    updateDebug(rawDt);

    // Com resolução fixa quem manda é ela: a escala automática fica guardada
    // para quando o jogador voltar para "Janela (nativa)".
    const monitorChanged = (window.devicePixelRatio || 1) !== deviceDpr ||
        (window.screen?.width || 0) !== deviceScreenWidth;
    const pendingScale = gfx.consumePending();
    if (monitorChanged || pendingScale !== null) {
        if (!resolutionSize(resolutionMode)) applyRenderResolution();
        else { refreshDprLimit(); gfx.consumePending(); syncFXAA(); }
    }
    renderer.info.reset();
    if (online) updateOnlinePlay(now, dt);
    const thirdViewActive = updateThirdPerson();
    playerModel.root.visible = thirdViewActive
        ? thirdCamera.position.distanceToSquared(camera.position) >= THIRD_PERSON_BODY_MIN_DISTANCE ** 2
        : look.pitch < 0 && !sleep.active && !dead && !pauseMenuShown;
    if (thirdViewActive || playerModel.root.visible) updatePlayerBody(!thirdViewActive);
    updatePlayerVoxelLight(dt,!thirdViewActive);
    let visualCamera = thirdViewActive?thirdCamera:camera;
    if (!thirdViewActive && !sleep.active && (swimState.blend > 0 || currentEatPose.camNod > 0)) {
        // Só a imagem balança. A câmera original continua nos olhos e é usada
        // por mira, alcance, interação e controles; sem rotação do horizonte.
        swimCamera.copy(camera, false);
        if (swimState.blend > 0) swimCamera.position.y += swimFirstPersonPose(swimState).cameraY;
        if (currentEatPose.camNod > 0) swimCamera.rotateX(-currentEatPose.camNod);
        swimCamera.updateMatrixWorld();
        visualCamera = swimCamera;
    }
    // Depois da gravidade e mineração, antes de pintar o quadro.
    syncSuffocationFeedback(visualCamera.position);
    suffocationFeedback.advance(dt,GAME_SETTINGS,reducedMotion.matches);
    hurtEl.style.opacity = GAME_SETTINGS.hurtFlash === 'off' ? '0' : String(Math.max(hurtFlash,suffocationFeedback.flash));
    const jolt=suffocationFeedback.jolt;
    if(!sleep.active&&(jolt.pitch!==0||jolt.roll!==0)){
        if(visualCamera!==swimCamera)swimCamera.copy(visualCamera,false);
        swimCamera.rotateX(jolt.pitch);swimCamera.rotateZ(jolt.roll);
        swimCamera.updateMatrixWorld();visualCamera=swimCamera;
    }
    if (worldRunning && !dead && !document.hidden) {
        const quality = typeof gfx.mode === 'number' ? gfx.mode : gfx.scale;
        // Folhas desligadas: qualidade 0 é o modo "sem folhas" do sistema —
        // as que estão no ar são apagadas no próprio quadro.
        leavesFrame.player=player.pos;leavesFrame.camera=thirdViewActive?thirdCamera:visualCamera;
        leavesFrame.wind=windState.level;leavesFrame.quality=GAME_SETTINGS.leaves==='off'?0:quality;
        leavesFrame.light=0.45+0.55*worldSky.day;
        fallingLeaves.update(dt,leavesFrame);
    }
    const rain = world.rain;
    const intensity = rain.weather.intensity;
    const eye = camera.position;
    const rainQuality = GAME_SETTINGS.particles === 'off' ? 0
        : gfx.mode === 'max' ? Infinity : typeof gfx.mode === 'number' ? gfx.mode : gfx.scale;
    if ((worldRunning || inventoryOpen || !rainQuality) && !document.hidden) {
        const slope = 0.035 + 0.19 * windState.level;
        rain.update(dt, eye, rainQuality, intensity, worldSky.day, slope * windDirection.x, slope * windDirection.z);
    }
    let sheltered = false;
    if (intensity > 0 && worldRunning) {
        rain.ceilings.center(eye.x, eye.z);
        sheltered = rain.ceilings.get(Math.floor(eye.x), Math.floor(eye.z)) > eye.y;
    }
    audio.setRainLevel(worldRunning && !dead && !document.hidden ? intensity : 0, sheltered);
    fxaa.begin();
    renderer.clear();
    renderer.render(scene, visualCamera);
    renderer.clearDepth();
    // Pausado, a mão sai do quadro: o fundo do menu é o mundo, sem um braço
    // atravessado na frente.
    if (!pauseMenuShown && !sleep.active && !thirdViewActive) renderer.render(handScene, handCamera);
    fxaa.end();

    const cpu = performance.now() - now;
    perf.sum += cpu; perf.frames++; perf.t += rawDt;
    if (cpu > perf.worst) perf.worst = cpu;
    if (rawDt > 0.06) {
        perf.long++;
        perf.lastLong = `${(rawDt * 1000).toFixed(0)} ms (CPU ${cpu.toFixed(0)} ms, chunks gerados ${world.frameGen ?? 0}, malhas ${world.frameMesh ?? 0}, malha ${world.lastMeshMs?.toFixed(1) ?? '0'} ms, luz ${world.lastLightMs?.toFixed(1) ?? '0'} ms, salvando: ${saveManager.isSaving ? 'sim' : 'não'})`;
    }
    if (perf.t >= 1) {
        perf.avg = perf.sum / perf.frames; perf.worstShown = perf.worst;
        perf.fps = perf.frames / perf.t;
        const fxaaWasAllowed = gfx.fxaaAllowed;
        const hadHeadroom = gfx.headroom;
        adaptFrame.lockScale=FORCED_PIXEL_RATIO===1||resolutionSize(resolutionMode)!==null;
        gfx.adapt(perf.fps, perf.avg, document.hidden, perf.t, adaptFrame);
        if (hadHeadroom !== gfx.headroom) refreshDprLimit();
        // Em um aparelho no piso, o FXAA pode mudar sem mudar o buffer.
        if (fxaaWasAllowed !== gfx.fxaaAllowed) syncFXAA();
        perf.t = 0; perf.frames = 0; perf.sum = 0; perf.worst = 0;
    }
}

document.getElementById('world-loading').hidden = false;
init().then(animate).catch(showWorldLoadError);
