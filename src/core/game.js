import { beginAiSensorFrame } from '../entities/ai-sensor-budget.js';
import { createFirstPersonBody } from '../player/player-first-person-body.js';
import { createCleanCraftingMaterial, createCraftingTableItemDisplay, sampleCraftingTableSurfaceLight } from '../player/crafting-table-items.js';
import { computeArmPreviewTransform, createCraftingTableArm } from '../player/crafting-table-arm.js';


import { clamp01, hash2, mulberry32, Noise2D, smoothstep } from '../../world-math.js';
import { ATLAS_UV_PAD_PX, BLOCKS, ID, ITEMS, atlasUV } from '../world/world-catalog.js';
import { findSpawn } from '../../world-terrain.js';

import { createWaterSystemClass } from '../../world-water.js';
import { waterImmersionAt } from '../world/world-water.js';
import { ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX, BIOME, H_STAND, SKY_COLOR, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../world/world-constants.js';
import { Inventory } from '../inventory/inventory-model.js';

import { SURVIVAL, flightTap } from '../../world-creative.js';


import { createPlayerArmor } from '../player/player-armor.js';







import { bindInputFocusReset } from './game-pointer-lock.js';









import { createCreatureSystem } from '../entities/creature-entity.js';
import { createSheepSystem } from '../entities/sheep-entity.js';
import { createZombieVisibilitySystem, createZombiePopulationSystem, updateZombiePopulation, alertZombieBySound } from '../entities/zombie-entity.js';
import { createMesher } from '../world/world-mesher-render.js';



import { createPlayerLighting } from '../player/player-lighting.js';


import { itemRenderMode } from '../../world-block-icons.js';
import { FACES } from '../../world-faces.js';
import { bedHandGeometry } from '../../world-bed-hand.js';







import { createWorldSaveIndicator } from '../../world-save-indicator.js';


import { createWorldRain, readRainCeiling } from '../world/world-rain.js';
import { createStormLightningSystem } from '../world/world-storm.js';
import {
    armStormReaction, consumeStormReaction, createStormReaction,
} from '../world/world-storm-reaction.js';
import { createThunderQueue, thunderProfileFor } from '../world/world-thunder.js';
import { PROTECTED_BLOCKS, boltPulseAt } from '../world/world-lightning-bolt.js';
import { RAIN_SURFACE_WATER } from '../world/world-rain.js';
import { createLightningRenderer } from '../world/world-lightning-render.js';
import {
    IMPACT_SMOKE, IMPACT_SPARKS, SMOKE_COLOR, SPARK_COLOR,
    advanceImpactLight, createImpactLight, createImpactPlan,
    planImpact, resetImpactLight, triggerImpactLight,
} from '../world/world-lightning-impact.js';
import {
    advanceThunderShake, armThunderShake, createThunderShake, resetThunderShake, thunderShakeVisible,
} from '../world/world-thunder-shake.js';
import { createWorldClouds } from '../../world-clouds.js';
import { createWorldSkySystem } from '../../world-sky.js';

import { createWorldFXAA } from '../world/world-fxaa.js';
import { precompileWorldShaders } from '../../world-shader-precompile.js';
import { createZombieModel } from '../../world-zombie-model.js';



import { createFallingLeaves } from '../../world-falling-leaves.js';
import { sampleVoxelLight } from '../world/world-lighting.js';
import { InstancedBlockManager, testInstancedMesh } from '../../world-instanced-manager.js';
import { floorDiv, idx } from '../../world-grid.js';

// `blockLightSource` é a fonte única do mapa bloco → nível/espectro, usada na
// semeadora da propagação de cor (`spectrumSourceAt`). A Etapa 2 tinha mais dois
// nomes neste import (`tintWarmLight`, `WARM_COLOR`) que eram só de comentário e
// saíram — junto com eles foi o `blockLightSource`, que **é** usado: o
// `webgl` acusava `blockLightSource is not defined` na primeira edição de bloco
// e o jogo parava antes de desenhar. O teste de higiene pega import não usado,
// não o inverso; por isso a suíte Node ficava verde.
import { updateCreatureVoxelLighting } from '../../world-creature-base.js';
import { CHUNK_SIZE, MAX_HUNGER, WORLD_HEIGHT } from '../../world-save-settings.js';
import { configureBlockSelection } from '../../world-block-selection.js';



import { woodDoorPart } from '../../world-door.js';
import { isBedBlock, isBedFoot } from '../../world-bed.js';

import { collidesInWorld } from '../player/player-physics.js';


import { createPlayerModel } from '../player/player-model.js';
import { zombieFullBlockSupport } from '../../world-zombie-spawn.js';
import { PLAYER_MODEL_HEIGHT } from '../player/player-model.js';
import { advanceSwim, swimFirstPersonPose } from '../player/player-swim-animation.js';
import { rigLocomotion } from '../player/player-locomotion.js';
import { createPlayerSkeleton } from '../player/player-skeleton.js';
import { createPlayerHeldItem } from '../player/player-held-item.js';

import { THIRD_PERSON_BODY_MIN_DISTANCE } from '../player/player-third-person.js';

import { createContactShadowSystem } from '../../world-contact-shadows.js';



import { COMMAND_PREFIX } from '../../world-chat-commands.js';


import { configureWindSway, windDirectionFor } from '../../world-wind.js';
import { countStrikes, startPunch } from '../../world-hand-animation.js';


import { createHeldTorch } from '../../world-held-torch.js';
import { beginSwordSwing } from '../player/player-sword-animation.js';



import { createAppleCrumbSystem } from '../player/player-eat-animation.js';
import { GRASS_STEP_SAMPLES, stepPitch } from '../../world-step-sounds.js';

import { materialSoundName } from '../../world-block-materials.js';




import { TOUCH_HOLD_MS, lookAfterDrag, movementFromStick, stickVector, touchGesture } from '../../world-touch-controls.js';

import { attackHeld, performTouchTapAttack } from '../../world-touch-tap-attack.js';


import { touchStickRadius } from '../../world-touch-layout.js';




import { TOUCH_EDIT_EVENT, TOUCH_PIECES, TOUCH_RESET_EVENT, emptyTouchPositions, loadTouchPositions, saveTouchPositions } from '../../world-touch-positions.js';
import { renderTarget, resolutionSize } from '../../world-render-resolution.js';
import { rightClickIntent } from '../../world-interaction-rules.js';
import { onGameSettingsChange } from '../../world-game-settings.js';
import { onInputBindingsChange } from '../../world-input-bindings.js';

import { BlockFacingStore, DEFAULT_BLOCK_FACING, facingTowardPlayer, tileForBlockFace } from '../../world-block-orientation.js';
import { TALL_GRASS_VARIANTS, createTallGrassGeometry, createTallGrassMaterial, tallGrassTextureUrl, configureTallGrassLighting } from '../../world-tall-grass.js';
import { gammaForBrightness, installBrightnessToneMapping } from '../../world-brightness.js';
import { canPlantGlowMushroom, isGlowMushroom } from '../world/world-cave-features.js';
import { createDesertFeatureDisplayGeometry } from '../world/world-desert-render.js';



// Módulos do núcleo extraídos de game.js (modularização de 2026-12-11).
// O estado mutável compartilhado vive em game-state.js; as ações de bloco, o HUD
// e a entrada, o render/ambiente e a sessão do mundo importam dele e daqui.
import {
    CONTACT_SHADOW_MAX, MAX_PITCH, applyLook, applyTouchPositions, armorSlots, breakParticles, cameraView,
    cancelEating, chat, chests, clearBedSpawn, clearTouchAim, craftInv, currentHit, deviceDpr, deviceScreenWidth, eat,
    fingerAimEnabled, furnaces, gfx, handAnim, handCamera, handScene, haptic, heldAnchor, heldFlameMesh, heldId,
    heldMesh, heldMushroomModels, heldTorchTP, hintTouchPortrait, intersectsPlayer, inventory, inventoryOpen,
    isCrouching, particleSceneLights, pauseMenuShown, pendingAppleCrumbBites, perf, player, playing, pressedKeys,
    readParticleHeldLight,
    readObjectLight, refreshHeldItem, resetInputFlags, resetMining, resetTouchStickVisual, resolutionMode,
    saveGame, saveManager, showToast, sleep, spawnItemEntity, spawnPoint, spriteMaterial, startPlay, station as panelStation, swordSwing,
    syncPauseMenu, touchEditing, touchImmersive, touchLook, touchMode, touchPieceElement, touchStick,
    updateFurnaceBars, updateSky, updateThirdPerson, urlParams, waitForWorldRegion, worldClock, gameMode,
    isCreative, setGameMode, setTouchBreakPointerId, touchBreakPointerId, THREE, PointerLockControls,
    inventoryAssets, GAME_SETTINGS, audio, RENDER_DISTANCE, START_LOAD_RADIUS, SEED, online, onlineGuest,
    FORCED_PIXEL_RATIO, HELD_TOOL_KINDS, camera, swimCamera, thirdCamera, playerModel, playerArmor, playerHeldItem,
    scene, renderer, controls, world, creatureSystem, sheepSystem, fallingLeaves, tallGrassMaterial,
    tallGrassMaterials, textureTools, look, setWorldSky, setWaterSystem, setScene, setCamera, setSwimCamera, setThirdCamera,
    setPlayerModel, setPlayerSkeleton, setPlayerArmor, setPlayerHeldItem, setFirstPersonBody, setRenderer, setTallGrassMaterials,
    setTallGrassMaterial, setWorld, setFallingLeaves, setCreatureSystem, setSheepSystem, setControls,
    setSaveIndicator, selectedSlot, hemiLight, sunLight, playerLighting, worldSky, TERRAIN_CONFIG, WaterSystem,
    zombiePopulation, setZombiePopulation, setContactShadows, setLeftHeld, mouseLeftHeld, setMouseLeftHeld,
    setWorldClouds, setCreativeFlight,
    dead, hunger, wantToCrouch, isSprinting, touchPositions, furnaceDirty,
    setFurnaceDirty
} from './game-state.js';
import { setBreath, setBuildCubeGeo, setBuildHeldBedGeo, setBuildSpriteGeo, setDead, setHealth, setHemiLight, setStormLightning, setHunger, setIsSprinting, setJumpHeld, setMoveBackward, setMoveForward, setMoveLeft, setMoveRight, setPlayerLighting, setResolutionFullscreen, setSaturation, setSelectedSlot, setSunLight, setSwimStrokeLocked, setTouchPositions, setWantToCrouch, setWorldSaveReady } from './game-state.js';
import {
    adaptFrame, advancePlayerVisualPose, applyGameSettings, applyRenderResolution, createHand, currentEatPose, cycleQuality, firstPersonArms, leavesFrame, mobFramePlayer, mofimFrame, refreshDprLimit, sheepFrame, spawnZombies, swimFrame, syncFXAA, toggleThirdPerson, updateCaveAmbience, updateGrassWind, updateHand, updateHeldTorchLight, updatePlayerBody, updatePlayerVoxelLight, updateWaterfall, updateWorldClock, windState, zombieFrame,
} from './game-render-environment.js';
import { setFxaa, setPrevTime, setThirdPersonCrumbs, setWindDirection, fxaa, prevTime, thirdPersonCrumbs, windDirection } from './game-render-environment.js';
import {
    addExhaustion, beginPieceDrag, bindingCode, buildInventoryUI, buildRecipeList, chatCompleter, chatUnlockPending, clearSuffocationFeedback, closeChat, completeChat, deathEl, debugFrameSamples, debugOption, debugVisible, endPieceDrag, handleInventoryKey, hurtEl, movePieceDrag, openChat, openInventory, pickChatSuggestion, reducedMotion, renderChat, renderChatSuggest, renderInventory, restoreTouchFullscreen, setDebugVisible, setFingerAim, setTouchEditing, submitChat, suffocationFeedback, syncSuffocationFeedback, takeDamage, touchLookScale, touchScale, updateAmbient, updateBreathUI, updateDebug, updateEating, updateHotbarUI, updateSurvival, updateSurvivalUI,
} from './game-hud-input.js';
import { getWorkerCoordinator } from './worker-coordinator.js';
import { setHurtFlash, setInputBindings, setInventoryUnlockPending, setInvuln, setLastPointerKind,
    hurtFlash, inventoryUnlockPending, lastPointerKind } from './game-hud-input.js';
import { isCraftingTableOpen } from './game-hud-input.js';
import { getCraftingTableStation, playCraftingTableSound, setCraftingGridChangeHandler, updateCraftingTableLook } from './game-hud-input.js';
import {
    NO_FURNACES, createCrackAssets, dropSelectedItem, meshFrustum, meshViewProjection, openStation, placeBed, placeWoodDoor, selectionCenter, selectionGlow, strikeCreature, toggleWoodDoor, updateContactShadows, updateCrackVisual, updateCreatureLightsFromVoxels, updateFurnaces, updateItemEntities, updateMining, updateTarget,
} from './game-block-actions.js';
import {
    World, collides, dropBedWhenUnsupported, gait, loadGame, locomotionRig, onLookMove, pauseTouchPlay, peerAvatar, setBedSpawn, setWorldLoadProgress, showWorldLoadError, startOnlinePlay, swimState, trySleep, unstickPlayer, updateOnlinePlay, updatePhysics, updateSleep,
} from './game-world-session.js';
import { setLocomotionRig } from './game-world-session.js';


// Construtores de geometria (malhas de bloco, sprites, tocha na mão e chama):
// extraídos para `src/world/world-mesher.js`. A THREE e as tabelas de catálogo
// entram por parâmetro — não há dependência circular com o game.js.
const mesher = createMesher(THREE, {
    BLOCKS, FACES, atlasUV, ATLAS_UV_PAD_PX, tileForBlockFace, DEFAULT_BLOCK_FACING, bedHandGeometry,
});
const { buildCubeGeo, buildSpriteGeo, buildHeldBedGeo } = mesher;

// Itens 3D sobre o tampo da bancada (Parte 2 da bancada imersiva): o display
// vive entre o mesher (geometrias), o estado (materiais/grade) e a cena. A
// criação fica preguiçosa porque os materiais do mundo (`world.material`,
// `world.itemCutoutMaterial`, `world.water.material`) só existem depois que a
// sessão do mundo montou o `World`.
let craftingTableItems = null;
let craftingTableItemsStation = null;

// Retratos reutilizados da luz do tampo da bancada e do braço (zero alocação por quadro).
const sampledTableLight = { sky: 0, block: 0, rgb: [0, 0, 0], packed: 0, hue: null, hueStrength: 0 };
const armLightState = {
    sky: 1, block: 0, hue: null, hueStrength: 0,
    hemiSky: null, hemiGround: null, hemiIntensity: 1,
    sunColor: null, sunIntensity: 0, sunDir: null,
};

function lightCraftingTableObject(root, x, y, z) {
    sampleCraftingTableSurfaceLight(x, y, z, readObjectLight, readParticleHeldLight(), sampledTableLight);
    updateCreatureVoxelLighting(THREE, root, sampledTableLight);
}

function initCraftingTableItems() {
    if (craftingTableItems) return craftingTableItems;
    if (!world) return null;
    craftingTableItems = createCraftingTableItemDisplay({
        THREE, scene, items: ITEMS, blocks: BLOCKS,
        buildCubeGeo, buildSpriteGeo,
        spritePixels: textureTools.spritePixels,
        createTallGrassGeometry,
        materials: {
            solid: world.material,
            cutout: world.itemCutoutMaterial,
            liquid: world.water.material,
            tallGrass: tallGrassMaterial,
            sprite: spriteMaterial,
        },
        lightObject: lightCraftingTableObject,
    });
    setCraftingGridChangeHandler(handleCraftingGridChange);
    // Bancada que já estava aberta quando o display nasceu (o mundo pode ter
    // sido montado no meio da sessão com o painel aberto): posiciona a
    // estação e desenha a grade na hora, sem esperar a próxima mudança nem o
    // pop-in — o item precisa estar no tampo já no primeiro quadro.
    if (isCraftingTableOpen() && inventoryOpen) {
        const activeStation = getCraftingTableStation();
        if (activeStation && world?.getBlock(activeStation.x, activeStation.y, activeStation.z) === ID.CRAFTING_TABLE) {
            setCraftingTableItemsStation(activeStation);
            craftingTableItems.syncSlots(craftInv.slots, { animate: false });
        }
    }
    return craftingTableItems;
}

function setCraftingTableItemsStation(station) {
    if (!craftingTableItems || !station) return false;
    const previous = craftingTableItemsStation;
    if (previous && previous.x === station.x && previous.y === station.y && previous.z === station.z) return false;
    craftingTableItems.setStation(station, { playerX: player.pos.x, playerZ: player.pos.z });
    craftingTableItemsStation = { x: station.x, y: station.y, z: station.z };
    return true;
}

function clearCraftingTableItems() {
    craftingTableItems?.clear();
    craftingTableItemsStation = null;
}

// Braço direito articulado sobre a bancada (Parte 3 da bancada imersiva):
// reutiliza diretamente `playerModel.rightArm` e `locomotionRig.elbows[1]`,
// sem geometrias substitutas nem escalonamento dinâmico.
let craftingTableArm = null;
let craftingTableArmFailed = false;

function createArmItemPreview(item) {
    if (!item || item.id == null || !world) return null;
    const def = ITEMS[item.id];
    if (!def) return null;
    const block = !def.sprite
        ? (BLOCKS[def.block ?? item.id] ?? null)
        : (def.sprite.kind === 'block' && def.block != null ? (BLOCKS[def.block] ?? null) : null);
    const isBlock = Boolean(block && block.tiles);
    let geometry = null;
    let sourceMat = spriteMaterial;
    let usesVertexColors = true;
    if (isBlock) {
        if (block.desertFeature) {
            geometry = createDesertFeatureDisplayGeometry({
                THREE, feature: block.desertFeature, height: 1, scale: 0.22,
            });
            sourceMat = world.desertFeatureAssets?.materials?.vegetation ?? world.material;
            usesVertexColors = true;
        } else if (block.render === 'instanced' && typeof createTallGrassGeometry === 'function') {
            geometry = createTallGrassGeometry({ THREE }).scale(0.32, 0.32, 0.32);
            sourceMat = tallGrassMaterial;
            usesVertexColors = true;
        } else {
            geometry = buildCubeGeo(block.tiles, 0.13);
            sourceMat = block.render === 'cutout' ? world.itemCutoutMaterial
                : block.render === 'liquid' ? world.water.material : world.material;
            usesVertexColors = false;
        }
    } else if (def.sprite) {
        const pixels = textureTools.spritePixels(def.sprite.kind, def.sprite.mat);
        if (!pixels) return null;
        const px = pixels.length > 16 ? 0.012 * (16 / pixels.length) : 0.012;
        geometry = buildSpriteGeo(pixels, px, px);
        sourceMat = spriteMaterial;
        usesVertexColors = true;
    }
    if (!geometry) return null;
    const material = createCleanCraftingMaterial(THREE, sourceMat, {
        vertexColors: usesVertexColors,
        tag: 'crafting-arm-preview',
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    let previewCategory = 'flat';
    if (isBlock) {
        previewCategory = (block.render === 'instanced' || block.render === 'cutout') ? 'plant' : 'block';
    } else if (HELD_TOOL_KINDS.has(def.sprite?.kind) || Boolean(def.tool)) {
        previewCategory = 'tool';
    }
    const transform = computeArmPreviewTransform(previewCategory);
    mesh.position.set(transform.position[0], transform.position[1], transform.position[2]);
    mesh.rotation.set(transform.rotation[0], transform.rotation[1], transform.rotation[2]);
    mesh.userData.previewCategory = transform.category;
    return mesh;
}

function initCraftingTableArm() {
    if (craftingTableArm || craftingTableArmFailed) return craftingTableArm;
    const display = initCraftingTableItems();
    if (!display || !playerModel?.rightArm || !locomotionRig?.elbows?.[1]) return null;
    craftingTableArm = createCraftingTableArm({
        THREE,
        playerModel,
        elbow: locomotionRig.elbows[1],
        getSlotWorldPosition: display.getSlotWorldPosition,
        createItemPreview: createArmItemPreview,
        playerArmor,
        heldItemAnchor: playerHeldItem?.anchor ?? null,
        onContact(event) {
            if (!event) return;
            playCraftingTableSound?.(event.type);
            if (event.type === 'craft' || event.type === 'place') {
                display.pulseSlot?.(event.slot, event.type === 'craft' ? 0.78 : 0.88);
            }
        },
    });
    return craftingTableArm;
}

function updateCraftingTableArm(dt, thirdViewActive) {
    if (craftingTableArmFailed) return;
    try {
        const arm = initCraftingTableArm();
        if (!arm) return;
        const station = isCraftingTableOpen() && inventoryOpen && !pauseMenuShown && !dead
            ? getCraftingTableStation() : null;
        const active = Boolean(station)
            && world?.getBlock(station.x, station.y, station.z) === ID.CRAFTING_TABLE;
        if (!active) {
            arm.clear(thirdViewActive);
            return;
        }
        const showFirstPersonBody = !thirdViewActive && look.pitch < 0 && !sleep.active && !dead && !pauseMenuShown;
        if (!thirdViewActive && arm.isActive()) {
            const crouchDrop = H_STAND - player.height;
            if (!showFirstPersonBody) {
                playerModel.root.position.set(player.pos.x, player.pos.y - crouchDrop, player.pos.z);
                playerModel.root.rotation.set(0, look.yaw + Math.PI, 0, 'YXZ');
            } else {
                playerModel.root.position.y = player.pos.y - crouchDrop;
            }
        }
        let light = null;
        if (arm.isActive()) {
            sampleCraftingTableSurfaceLight(
                station.x + 0.5, station.y + 1.15, station.z + 0.5,
                readObjectLight, readParticleHeldLight(), sampledTableLight,
            );
            armLightState.sky = sampledTableLight.sky;
            armLightState.block = sampledTableLight.block;
            armLightState.hue = sampledTableLight.hue;
            armLightState.hueStrength = sampledTableLight.hueStrength;
            armLightState.hemiSky = hemiLight?.color ?? null;
            armLightState.hemiGround = hemiLight?.groundColor ?? null;
            armLightState.hemiIntensity = hemiLight?.intensity ?? 1;
            armLightState.sunColor = sunLight?.color ?? null;
            armLightState.sunIntensity = sunLight?.intensity ?? 0;
            armLightState.sunDir = sunLight?.position ?? null;
            light = armLightState;
        }
        arm.update(dt, {
            thirdViewActive,
            showFirstPersonBody,
            light,
        });
    } catch (error) {
        craftingTableArmFailed = true;
        console.error('Braço articulado da bancada desativado após falha:', error);
        try { craftingTableArm?.clear(thirdViewActive); } catch { /* sem braço para limpar */ }
    }
}

function handleCraftingGridChange(change) {
    const display = initCraftingTableItems();
    if (!display) return;
    if (!change || change.action === 'close' || !change.station) {
        clearCraftingTableItems();
        craftingTableArm?.clear(cameraView !== 'first');
        return;
    }
    setCraftingTableItemsStation(change.station);
    if (Array.isArray(change.slots)) display.syncSlots(change.slots);
    if (!craftingTableArmFailed) {
        try { initCraftingTableArm()?.enqueueChange(change); }
        catch (error) {
            craftingTableArmFailed = true;
            console.error('Braço articulado da bancada desativado após falha:', error);
        }
    }
}

// O display 3D é cosmético e roda no topo de `animate()`, antes do `renderer.render`.
// Uma exceção aqui abortaria o quadro inteiro (mundo "congelado"): foi exatamente
// como um ReferenceError em `animate()` escondeu o mundo e os itens da bancada.
// Por isso ele nunca pode derrubar o loop: falhou, desliga o display e loga uma vez.
let craftingTableItemsFailed = false;
function updateCraftingTableItems(dt) {
    if (craftingTableItemsFailed) return;
    try {
        updateCraftingTableItemsUnsafe(dt);
    } catch (error) {
        craftingTableItemsFailed = true;
        console.error('Itens 3D da bancada desativados após falha:', error);
        try { clearCraftingTableItems(); } catch { /* sem display para limpar */ }
    }
}

function updateCraftingTableItemsUnsafe(dt) {
    const display = initCraftingTableItems();
    if (!display) return;
    const station = isCraftingTableOpen() && inventoryOpen && !pauseMenuShown && !dead
        ? getCraftingTableStation() : null;
    // O bloco pode ter sido quebrado/trocado com o painel aberto: sem a
    // bancada no mundo o display some na hora, sem esperar o fechamento.
    const active = Boolean(station)
        && world?.getBlock(station.x, station.y, station.z) === ID.CRAFTING_TABLE;
    if (!active) {
        clearCraftingTableItems();
        return;
    }
    setCraftingTableItemsStation(station);
    display.update(dt, craftInv.slots);
}

// O relâmpago é lido em dois lugares (o passo do tempo aqui e o desenho no
// `updateSky`, via estado). `currentStorm()` devolve o sistema criado ao entrar
// no mundo, ou `null` antes disso — quem chama trata os dois casos.
const currentStorm = () => (typeof world !== 'undefined' && world ? world.storm ?? null : null);

// Conforto visual: `suave` corta o pico do clarão pela metade. O relógio do
// relâmpago não muda — só o brilho —, então o trovão da Parte 1.2 continua
// sincronizado com o raio para todo mundo.
function stormComfort() {
    return GAME_SETTINGS.lightningFlash === 'suave' ? 0.5 : 1;
}

/**
 * O jogador está sob teto neste instante?
 *
 * Reaproveita o mapa de teto da chuva ([[world-rain.js]] › `ceilings`), que já
 * acompanha a posição e é invalidado por edições de bloco. Assim "abrigado" tem
 * um significado só no projeto: o mesmo que abafa a chuva abafa o trovão.
 */
function rainShelteredForThunder() {
    if (!world?.rain || dead || !(playing() || chat.open || (inventoryOpen && !pauseMenuShown))) return false;
    const eye = camera.position;
    world.rain.ceilings.center(eye.x, eye.z);
    // O teto precisa estar **acima** da cabeça; dentro de uma caverna o valor é
    // +Infinity e o teste responde "abrigado", como na chuva.
    return world.rain.ceilings.get(Math.floor(eye.x), Math.floor(eye.z)) > eye.y;
}

// Fila dos trovões agendados ([[world-thunder.js]]). Vive no módulo porque
// `updateSky` e o laço do jogo leem o mesmo relógio; o `game.js` é quem bombeia.
let thunderQueue = null;
function setThunderQueue(queue) { thunderQueue = queue; }

// Relógio do trovão: segundos acumulados de jogo. Não usa `performance.now()`
// porque o trovão é agendado em tempo de **jogo** — pausar não pode adiantar o
// som, e um quadro longo não pode fazê-lo pular.
let thunderClock = 0;

// Micro-tremor de câmera do trovão ([[world-thunder-shake.js]]). Uma instância
// pré-alocada, como o jolt de dano: o laço de render só lê `pitch`/`roll` e
// nunca cria nada. Puramente visual — a posição do jogador, a mira do raycast e
// o olhar por mouse/toque não sabem que ele existe.
const thunderShake = createThunderShake();
// Distância do último raio que ainda não armaram o tremor (ver o laço abaixo).
let thunderShakePending = -1;

/**
 * Reação a um relâmpago que saiu da fila do `world-storm.js`.
 *
 * Agenda o trovão (com o perfil do ambiente), acorda a fauna na direção do
 * impacto e deixa o tremor pendente para o quadro seguinte. O relógio do trovão
 * é o `thunderClock`, somado no quadro do clima — aqui só se usa o valor atual.
 *
 * Existe como função para o dreno do raio físico (fora das guardas de clima) e o
 * relâmpago natural usarem exatamente o mesmo caminho, sem duplicar agendamento.
 */
function scheduleLightningReaction(trigger, playerPos, now) {
    const profile = thunderProfileFor(trigger.distance, {
        sheltered: rainShelteredForThunder(),
        intensity: trigger.intensity,
    });
    thunderQueue?.schedule(thunderClock, trigger.distance, trigger.intensity, profile);
    // A fauna reage ao impacto. O azimute é o do céu, então o ponto no chão é o
    // do raio projetado na direção dele.
    const reaction = world?.stormReaction;
    if (reaction) {
        armStormReaction(reaction, {
            boltX: playerPos.x + Math.cos(trigger.azimuth) * trigger.distance,
            boltZ: playerPos.z + Math.sin(trigger.azimuth) * trigger.distance,
            at: now,
        });
    }
    // Tremor: o chão sacode **no clarão**, não quando o som chega (que é o que o
    // trovão já faz sozinho). Fica pendente para o quadro seguinte, onde
    // `document.hidden` e as configurações já foram consultadas — armar aqui, no
    // meio do agendamento, poderia gastar o tremor num quadro invisível.
    thunderShakePending = trigger.distance;
}

// Vizinhos de um bloco, para o plano de impacto. Pré-alocado: o raio raramente
// cai, mas se cair em grama o plano precisa dos quatro lados sem alocar.
const impactNeighbors = [
    { x: 0, y: 0, z: 0, type: 0 },
    { x: 0, y: 0, z: 0, type: 0 },
    { x: 0, y: 0, z: 0, type: 0 },
    { x: 0, y: 0, z: 0, type: 0 },
];
const IMPACT_NEIGHBORS = 4;

/**
 * Executa o impacto físico de um raio que atingiu o chão.
 *
 * Quatro canais, nesta ordem — e a ordem importa:
 *
 * 1. **Luz** primeiro, porque é o que o jogador vê no mesmo quadro do clarão.
 * 2. **Partículas** (faísca e fumaça), respeitando a opção do menu.
 * 3. **Som**: o estalo elétrico do ponto de impacto, separado do trovão que
 *    chega depois pela fila da 1.2.
 * 4. **Terreno** por último: se algo falhar, o mundo já teve o efeito visual.
 *
 * O terreno passa pela opção *Impacto do raio no terreno* (Efeitos). Desligada,
 * os três primeiros canais continuam — é uma opção de **destruição**, não de
 * feedback — e nenhum voxel muda.
 */
function applyLightningImpact(strike) {
    if (!world || !strike) return;
    const cx = strike.x;
    const cy = strike.y;
    const cz = strike.z;

    // 1. Pulso de luz curto e forte no ponto de impacto. Não há `PointLight`
    // nova: o nível do pulso soma na luz **difusa** da cena em `updateSky`
    // ([[game-state.js]]). O recorte de "no chão, ali" vem do feixe e das
    // partículas; a luz difusa é global por construção.
    if (world.impactLight) triggerImpactLight(world.impactLight, cx, cy + 0.5, cz);

    // 2. Faíscas alaranjadas e fumaça escura. `enabled` já está ligado à opção
    // Partículas dentro do sistema — aqui só se pede.
    const tipo = world.getBlock(Math.floor(strike.strikeX), Math.floor(strike.strikeY), Math.floor(strike.strikeZ));
    breakParticles?.spawn?.(cx, cy + 0.4, cz, tipo, {
        color: SPARK_COLOR, count: IMPACT_SPARKS, spread: 1.4, speed: 2.2, impact: true,
    });
    breakParticles?.spawn?.(cx, cy + 0.8, cz, null, {
        color: SMOKE_COLOR, count: IMPACT_SMOKE, spread: 0.9, speed: 0.5, impact: true,
    });

    // 3. Estalo elétrico no ponto. `playLightningCrackle` existe em
    // world-audio.js; ele respeita volume e pausa como o resto do áudio.
    audio.playLightningCrackle?.({
        distance: Math.hypot(cx - player.pos.x, cy - player.pos.y, cz - player.pos.z),
        seed: Math.round(cx * 7 + cz * 13),
    });

    // 4. Terreno. Só com a opção ligada.
    if (GAME_SETTINGS.lightningTerrainImpact === 'off') return;
    // A coluna é lida para o plano: grama queima, folha some, protegido não muda.
    const bx = Math.floor(strike.strikeX);
    const by = Math.floor(strike.strikeY);
    const bz = Math.floor(strike.strikeZ);
    // Água não altera bloco: o plano recebe 0 (`NONE`/ar) e só o vapor acontece.
    const planned = strike.surface === RAIN_SURFACE_WATER ? 0 : tipo;
    for (let i = 0; i < IMPACT_NEIGHBORS; i++) {
        const n = impactNeighbors[i];
        const dx = i === 0 ? 1 : i === 1 ? -1 : 0;
        const dz = i === 2 ? 1 : i === 3 ? -1 : 0;
        n.x = bx + dx;
        n.y = by;
        n.z = bz + dz;
        n.type = world.getBlock(n.x, n.y, n.z);
    }
    const plan = planImpact(world.impactPlan, bx, by, bz, planned, impactNeighbors);
    for (let i = 0; i < plan.count; i++) {
        const entry = plan.entries[i];
        const atual = world.getBlock(entry.x, entry.y, entry.z);
        // Cinto e suspensório: mesmo com o plano filtrado, um bloco protegido
        // que apareça aqui não muda. A blindagem não depende de uma camada só.
        if (PROTECTED_BLOCKS.has(atual)) continue;
        world.setBlock(entry.x, entry.y, entry.z, entry.type);
        // Areia acima do que mudou pode precisar cair: a checagem de gravidade
        // é a mesma do resto do jogo ([[world-falling-blocks.js]]).
        world.gravity?.scheduleGravityCheck?.(world, entry.x, entry.y + 1, entry.z);
    }
}

/**
 * Cancela tudo que o trovão deixou agendado: a fila de som e o tremor.
 *
 * Chamado ao sair do mundo, trocar de save, morrer e ao respawnar. Sair do mundo
 * recarrega a página hoje, mas limpar aqui é o que garante o contrato se esse
 * caminho mudar — e o respawn **não** recarrega, então é ele que importa no dia
 * a dia: um trovão agendado não pode ribombar depois de o jogador já ter voltado
 * à vida, e a câmera não pode continuar tremendo.
 */
function clearThunderSchedule() {
    thunderQueue?.clear();
    thunderShakePending = -1;
    resetThunderShake(thunderShake);
    // O raio físico também some na saída/respawn: um pulso de luz de 0,22 s não
    // pode sobreviver a um mundo recarregado, e o feixe não pode ficar cravado
    // no ar de uma partida que acabou.
    if (world?.impactLight) resetImpactLight(world.impactLight);
    world?.lightningRenderer?.clear();
    world?.storm?.clearPhysical();
}
// O `game-state.js` monta a geometria dos drops (`getItemGeometry`) e dos itens
// na mão (`refreshHeldItem`) com estes dois construtores. Eles moram no estado
// — que é importado pelos outros módulos — por isso entram por setter, e não
// pelo retorno do `createMesher`: sem esta ligação os dois ficam `null` e
// `spawnItemEntity` estoura com `buildCubeGeo is not a function` antes de
// empilhar o item, então nenhum bloco quebrado dropa na sobrevivência.
setBuildCubeGeo(buildCubeGeo);
setBuildSpriteGeo(buildSpriteGeo);
setBuildHeldBedGeo(buildHeldBedGeo);

// =====================================================================
// 1. CONFIGURAÇÃO
// =====================================================================
// ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX e SKY_COLOR são
// importados de ../world/world-constants.js.
// Preferências da tela de opções (localStorage). O menu grava e este módulo
// lê ao ser importado — ou seja, ao entrar em um mundo.
const creativeFlight = { flying: false, lastTap: -Infinity };
setCreativeFlight(creativeFlight);
const GPU_PREF = new URLSearchParams(location.search).get('gpu') === 'default' ? 'default' : 'high-performance';

// Física do jogador
// Constantes de física, sobrevivência, ciclo e terrain são importadas de
// ../world/world-constants.js (extraídas do game.js para módulo dedicado).

// Mão em primeira pessoa

// =====================================================================
// 2. SISTEMA DE ÁGUA (catálogo em world-catalog.js)
// =====================================================================
setWaterSystem(createWaterSystemClass({
    THREE, BLOCKS, ID, WORLD_HEIGHT, onSubmersionChange: () => updateBreathUI(),
}));

// =====================================================================
// 4. CONFIGURAÇÃO DE GERAÇÃO E ÍNDICES DE CHUNK
// =====================================================================
// BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS e WATER_LEVEL são
// importados de ../world/world-constants.js.


// As faces do cubo moram em `world-faces.js`: o mesher, as nuvens e a cama na
// mão desenham a mesma caixa e precisam do mesmo canto no mesmo lugar.
const worldClouds = createWorldClouds({ THREE, Noise2D, faces: FACES });
setWorldClouds(worldClouds);
setWorldSky(createWorldSkySystem({
    THREE,
    clamp01,
    smoothstep,
    mulberry32,
    clouds: worldClouds,
    skyColor: SKY_COLOR,
    renderDistance: RENDER_DISTANCE,
    chunkSize: CHUNK_SIZE,
}));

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


setSaveIndicator(createWorldSaveIndicator(
    document.getElementById('save-indicator'),
    document.getElementById('save-indicator-text'),
));


// Vazio compartilhado: com Partículas desligadas a fumaça dos fornos recebe
// este mapa — os que já estão no ar terminam sozinhos, nenhum novo nasce.


// Fornos em chunks carregados são simulados; os que ficaram para trás ficam
// congelados (combustível e preparo param), como no Minecraft. Assim o custo
// por quadro acompanha o que está perto do jogador, não o total do save.


// A outra metade da cama. Quebrar qualquer uma das duas derruba o par e
// devolve **uma** cama — o mesmo contrato da porta.


/** As células da cama a partir de qualquer metade, ambas no mesmo `y`. */


/**
 * As células que a cama ocupa a partir de uma metade — uma ou duas.
 *
 * Vem daqui a remoção em par (quebrar uma metade derruba a outra) e a conta do
 * ponto de renascimento, que pode estar em qualquer das duas.
 */


// O painel colide nos dois estados; se o jogador estiver onde o painel vai
// ficar, a porta não muda de estado para não prender ninguém dentro dela.


// Coloca as duas metades da porta (base + topo) de uma vez. A base precisa de
// apoio sólido e as duas células devem estar livres.


// A cama: duas células lado a lado, cada uma com a sua metade e a mesma
// direção. A célula clicada recebe os pés; a cabeceira vai para o lado oposto ao
// jogador. Se lá estiver ocupado, a cama vira (a cabeceira passa para o lado do
// jogador), como no jogo original — e se nenhum dos dois lados couber, não
// coloca nada.


// waterImmersionAt é importado de ../world/world-water.js (extraído do game.js
// para o fatiamento do subsistema de água). A WaterSystem entra por parâmetro.

// buildCubeGeo, buildSpriteGeo e buildHeldBedGeo são desempenados pelo mesher
// de `src/world/world-mesher.js` (const `mesher`).


// Sombras de contato: blobs escuros no chão sob as criaturas terrestres
// e sob o jogador em terceira pessoa. O Mofim flutua e não toca o chão,
// então não ganha blob; o jogador mergulhado também não (a água cobre).


/**
 * Monta o decalque de rachadura da mineração.
 *
 * A arte (dez estágios assados uma vez) mora em `src/textures/crack-textures.js`
 * e a animação em `src/world/world-block-crack.js`; aqui entra só o que é do
 * jogo: a luz do voxel mirado, a orientação de cama/porta, o `roll` das
 * formações de caverna e as lascas de cada golpe.
 */


/**
 * O mesmo `roll` que o render das cavernas usa para instanciar a formação — o
 * decalque precisa da geometria **exata** do cone (template, micro-escala e vão
 * em Y), senão a rachadura flutua em volta da estalactite.
 */


// Quando o braço deu o último golpe em bicho (segundos). É a cadência **do
// jogador**, e não de cada bicho: um swing, um golpe.


/**
 * Folga do bloco na mira para o golpe em bicho.
 *
 * O limite continua valendo (não dá para bater em quem está atrás de uma
 * parede), mas com um dedo de folga: mirando no lombo do bicho a linha segue e
 * encontra o chão logo **atrás** dele, e sem folga o bloco "na frente" comia o
 * clique — era por isso que o golpe parecia não fazer nada.
 */


/**
 * Lascas no ponto do golpe: a cor do bicho (a lã da ovelha, o pó do Mofim) e um
 * estouro mais junto e mais curto que o de um bloco quebrado.
 */


// Golpe em bicho. A mira é a da câmera e o alcance é curto: se acertou, o bicho
// se assusta e o bloco que estava atrás dele não é minerado neste quadro (senão
// o golpe viraria uma mineração silenciosa do cenário).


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


/**
 * Fecha o quadro da rachadura: pulso, luz e opacidade avançam aqui, uma vez por
 * quadro, e o decalque some **imediatamente** quando a mineração interrompe —
 * soltar o botão, abrir inventário/chat, dormir ou morrer.
 */


function selectSlot(n) {
    if (n === selectedSlot) return;
    setSelectedSlot(n);
    resetMining();
    updateHotbarUI();
}

function initGameplayAssets() {
    inventoryAssets.initialize(world.material.map.image);
    createCrackAssets();
    buildInventoryUI();
    buildRecipeList();
    initCraftingTableItems();
    initCraftingTableArm();
    
    
    updateHotbarUI();
}

// =====================================================================
// 5C. MÃO EM PRIMEIRA PESSOA
// =====================================================================


// Os cogumelos da mão: a geometria é a do mundo (`world.caveFeatureAssets`, sem
// cópia) e só os dois materiais são próprios. Criados na primeira vez que são
// pedidos — o aquecimento de shaders os pede ao carregar, para equipar não travar.


// Retrato reutilizado da tocha segurada para as partículas de quebra e as lascas
// de batida ([[world-particle-lighting.js]]): a mesma PointLight que ilumina o
// mundo — posição já no espaço do mundo, candela já tremulante, corte e
// decaimento já calibrados — lida sem alocar nada por quadro. Mergulhada ou
// guardada, `intensity` é 0 e a contribuição some sozinha.

// As luzes da cena que o céu pilota (`world-sky.js`): as partículas desenham com
// `MeshBasicMaterial`, que não recebe luz nenhuma, então é daqui que sai a
// irradiância do dia/crepúsculo/noite — já com chuva, tempestade e mergulho
// aplicados, porque são as mesmas luzes que o terreno Lambert recebe. Preenchido
// quando as luzes são criadas, lido a cada quadro sem alocar nada.

// =====================================================================
// 5D. TELA DE INVENTÁRIO
// =====================================================================

// =====================================================================
// 4B. CHAT (tecla T)
// =====================================================================
// O estado (log, rascunho, histórico do ↑) vive em world-chat.js e os comandos
// em world-chat-commands.js; aqui ficam o DOM, o teclado e o que cada comando
// faz no jogo. Texto sem barra é fala; com barra, comando.

// Abrir o chat solta o mouse para digitar. Esse `unlock` não é pausa — mesma
// ideia do `inventoryUnlockPending`, com o mesmo prazo de carência.


// Tab: a lista de candidatos vem do catálogo de verdade (itens, blocos, ids).


/**
 * Abre o chat. `text` já vem preenchido com `/` quando o jogador aperta a barra
 * — é o atalho do Minecraft para comando.
 */


/**
 * O que cada comando pode fazer no jogo. É a única ponte entre o módulo de
 * comandos (puro) e o mundo de verdade.
 */


/** Enter: manda a linha (fala ou comando) e fecha o chat. */


/**
 * Desenha o log. Chamado todo quadro: mexer no DOM só quando o texto visível
 * muda (ou quando a linha mais velha apaga) é o que mantém isso barato.
 */


/**
 * A lista de pré-seleção: os candidatos do Tab para o pedaço que está sendo
 * digitado, com o escolhido destacado. Some sozinha quando não há o que sugerir.
 */


/** Tab (ou Shift+Tab): põe o próximo candidato na linha, no lugar do pedaço. */


/** Tocar/clicar num nome da lista insere aquele candidato. */


/** Um único slot de cada grade fica no Tab; os outros são alcançados com setas. */


// Conteúdo visual + nome acessível do slot (o rótulo só é regravado quando
// muda, para não acordar leitores de tela à toa).


// Uma ativação de slot — vem do mouse ou da tecla Enter/Espaço (ver
// `onInventoryKeyDown`). Recebe só `button`/`shiftKey` para não depender de um
// evento de ponteiro.

// =====================================================================
// 5E. CICLO DE DIA E NOITE
// =====================================================================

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


/** O som depende da iluminação efetiva do voxel, não apenas da altitude. */

// Direção do vento do mundo; preenchida em init() (o pó e o capim leem daqui).

// =====================================================================
// 5E3. CACHOEIRA (O ÚNICO LAÇO QUE DEPENDE DO LUGAR)
// =====================================================================
// Vento e grilos são fases sorteadas; cachoeira é geografia: existe onde há
// água caindo e o volume é a distância. A busca em volta do jogador roda ~3x por
// segundo (alguns milhares de leituras de bloco) e o ganho entra por fade, com
// histerese para não piscar quando o jogador anda na borda do alcance.

// =====================================================================
// 5F. NUVENS VOXEL
// =====================================================================
// =====================================================================
// 6. ESTADO GERAL
// =====================================================================
let zombieVisibility;


// A direção de mira do último `updateTarget`, nos dois modos (mouse ou toque):
// é ela que leva o `dist` do raycast ao ponto exato de contato sobre a face —
// a origem das lascas de cada batida.


// Brilho do lugar onde está o bloco mirado (0 no breu, 1 sob sol): é ele que
// atenua a tinta e a opacidade do destaque, para o voxel apontado não parecer
// aceso dentro de uma caverna fechada ([[world-block-selection.js]]). Estado
// compartilhado por todos os materiais patched — uma escrita por quadro.


const yawEuler = new THREE.Euler(0, 0, 0, 'YXZ');

// =====================================================================
// 4F. TOQUE (SEM POINTER LOCK)
// =====================================================================
// No desktop o jogo começa quando o mouse é capturado; no toque não existe
// pointer lock, então `touchActive` faz o papel de "estou jogando". Um único
// `playing()` decide o que antes era `controls.isLocked`, para não haver duas
// verdades espalhadas pelo arquivo.


// Reaproveita um gesto explícito de voltar ao jogo, sem reconquistar a tela
// cheia sozinha após o navegador ou o usuário a ter encerrado.


window.addEventListener('resize', hintTouchPortrait);
// Último tipo de ponteiro usado: decide se "Jogar" pede lock ou vira toque.

if (touchMode) {
    document.body.classList.add('touch-mode');
    const touchHint = document.getElementById('menu-touch-hint');
    if (touchHint) touchHint.style.display = 'block';
}
// Estado do joystick: onde o dedo começou e onde está agora.

// Arrasto de olhar: um dedo na tela (fora dos controles) gira a câmera. O mesmo
// dedo, se ficar parado, vira toque curto (golpear) ou segurar (cavar) — ver
// `touchGesture()` em world-touch-controls.js.

// O modo sem mira só mantém o ponto enquanto um gesto está ativo.


// Layout de toque vindo das opções: multiplicador de tamanho (CSS
// `--touch-scale`, que o joystick, os botões e a hotbar leem) e o lado em que
// ficam os controles. É aplicado em `applyGameSettings`, que roda no começo e a
// cada mudança — mexer no ESC muda na hora.


// Quanto o dedo gira por pixel arrastado: a base de world-touch-controls.js
// multiplicada pela opção "Sensibilidade do olhar" (80% de fábrica). É lida a
// cada mudança de opção, então mexer no ESC gira na hora, sem recarregar.


// --- posição livre dos controles ------------------------------------------
// Cada peça guarda um deslocamento em % da tela (world-touch-positions.js). O
// CSS recebe o deslocamento em `--touch-dx/--touch-dy`, somado ao lugar natural
// da grade: quem nunca arrastou nada vê o layout de sempre.


// Mede os controles de verdade, inclusive escala, canhoto e posições livres.
// Se não houver espaço para nove casas tocáveis, conserva o HUD elevado.


// Arrasto de uma peça no modo de edição. O retângulo "natural" (sem
// deslocamento) é medido uma vez no começo: é a partir dele que o clamp sabe
// quanto a peça ainda pode andar antes de sair da tela.


// Modo de edição: o mundo fica pausado atrás (borrado), a hotbar sai da frente e
// os controles viram peças arrastáveis. Quem entra é a tela de opções, pelo
// evento TOUCH_EDIT_EVENT.


// Zera os mesmos botões lógicos que o teclado controla. Usado ao sair do jogo,
// pausar, abrir inventário e morrer — em qualquer caminho ninguém fica andando
// sozinho com um dedo que já saiu da tela.


// A UI de toque só aparece quando o jogador está de fato jogando por toque —
// menu de pausa, inventário e tela de morte continuam sendo telas de dedo, mas
// sem joystick por cima.


// A sensibilidade é lida a cada movimento (a tela de opções pode mudá-la com o
// jogo rodando), então fica numa variável, não numa constante.


// Deitado na cama o olhar sobe para o céu: é o ângulo da cabeça no travesseiro.


onInputBindingsChange((next) => {
    setInputBindings(next);
    // Evita tecla presa quando o bind muda no meio do jogo.
    resetInputFlags();
});


// A passada: uma fase só para o som do passo, o braço e o balanço da visão.


// Janela do pulo tardio (coyote time): ver player-jump.js.


document.addEventListener('visibilitychange', () => {
    if (document.hidden) {audio.setRainLevel(0, false);clearSuffocationFeedback();}
});
// O `nextGrassStep` (escolha do arquivo de grama) vive no motor de áudio
// (src/audio/sound-engine.js); aqui só se pré-carregam os arquivos.
void audio.preload(GRASS_STEP_SAMPLES);


function syncAttackHeld() {
    setLeftHeld(attackHeld({ mouse: mouseLeftHeld, button: touchBreakPointerId !== null, gesture: touchLook.mode === 'hold' }));
}

// Status


// Vibração: só no modo toque, só com a opção ligada e só onde o aparelho sabe
// vibrar (o Safari do iPhone não sabe). A síntese dos padrões e a ligação com
// o aparelho concentram-se em src/audio/haptics.js; aqui só se cria o
// controlador e se desentam as funções que o jogo chama no ponto de cada
// acontecimento.


// Motor de áudio: ambiente (vento/gritos), batida de mineração e passos. Todo
// estado mutável do jogo entra por getter (audio, player, world, mira, fase),
// então o motor não depende de `game.js` e não há dependência circular.


document.addEventListener('visibilitychange', () => {
    gfx.resetTiming();
    perf.t = 0; perf.frames = 0; perf.sum = 0; perf.worst = 0;
});

// Resolução de renderização (world-render-resolution.js). "Janela (nativa)"
// devolve o canvas ao tamanho da tela com a escala de qualidade; uma resolução
// fixa desenha exatamente aqueles pixels e o CSS estica a imagem para a tela
// toda. O navegador não deixa a página mudar a resolução do sistema — o que dá
// para escolher é onde o jogo desenha.

// Tela cheia pedida pela resolução (e não pelo jogador): só saímos dela quando
// formos nós que entramos, para não derrubar um F11 escolhido à mão.

// O pedido de tela cheia é assíncrono; arrastar a barra dispara um por degrau,
// e sem esta trava cada passo empilharia outro pedido.


// A tela de opções grava em world-game-settings e avisa; aqui só se aplica o
// que dá para aplicar sem recarregar o mundo. A distância de render fica de
// fora de propósito: mudar chunks ao vivo é outro assunto (vale no próximo).


// Aplica a resolução escolhida no renderer. Em "Janela" é o caminho de sempre
// (tamanho da tela × escala de qualidade); numa resolução fixa o buffer tem
// exatamente aqueles pixels, `pixelRatio` 1, e o CSS estica para a tela toda —
// o mesmo que trocar a resolução num jogo de PC, só que dentro do canvas.
// Maior buffer que a GPU do aparelho aceita. Pedir mais não deixa a imagem
// melhor: o navegador recusa e o resultado fica indefinido.


// O navegador não muda a resolução da janela, mas deixa a página ocupar a tela
// toda — então escolher uma resolução fixa pede tela cheia. Só aqui, num clique
// do jogador (o navegador exige gesto) e só quando a escolha muda de verdade.


document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) setResolutionFullscreen(false);
    touchImmersive.onFullscreenChange();
});

// O aviso diz o tamanho que foi aplicado de verdade: num aparelho que não
// aceita 4K, o jogo desenha no teto da GPU e a mensagem conta isso.


applyGameSettings(GAME_SETTINGS, { quiet: true });
onGameSettingsChange(settings => applyGameSettings(settings));
applyTouchPositions();

// A tela de opções mora em outro módulo (world-menu.js): o pedido de edição e o
// "Restaurar padrões" chegam aqui por evento no documento.
document.addEventListener(TOUCH_EDIT_EVENT, () => setTouchEditing(true));
document.addEventListener(TOUCH_RESET_EVENT, () => {
    setTouchPositions(loadTouchPositions());
    applyTouchPositions();
});
// Girar o celular muda a relação % ↔ px: reaplica em vez de deixar a peça torta.
window.addEventListener('resize', () => endPieceDrag());
window.addEventListener('resize', applyTouchPositions);

// =====================================================================
// 7. HUD E STATUS DE SOBREVIVÊNCIA
// =====================================================================


// As barras são só ícones na tela; o rótulo em texto é o que chega ao leitor de
// tela (e serve de legenda para quem usa zoom alto).


// A barra de fome pulsa (e fica vermelha quando zera) e um aviso aparece na
// primeira vez que a fome entra em cada faixa — antes nada acontecia na tela.


document.addEventListener('visibilitychange', () => {
    if (document.hidden) debugFrameSamples.record(0, false);
});


debugOption?.addEventListener('click', () => setDebugVisible(!debugVisible));

// =====================================================================
// 8. COLISÃO (AABB x VOXELS)
// =====================================================================
// O corpo do jogador é sempre o mesmo raio/altura: os wrappers abaixo só
// completam os argumentos que a simulação carrega junto (mundo e estado atual).

// =====================================================================
// 9. RAYCAST POR VOXELS (DDA)
// =====================================================================


// Brilho local do alvo, uma vez por quadro e sem alocar: a luz do **ar encostado
// na face mirada** (a célula sólida em si quase sempre guarda 0), o fator solar do
// céu e a tocha segurada pela atenuação de distância. Sem alvo, o destaque some
// junto com o centro fora do mundo e o brilho volta ao piso escuro.

// =====================================================================
// 10. FÍSICA E MOVIMENTAÇÃO (Com Água)
// =====================================================================


// A batida de cada golpe (playMiningHits) e o som dos passos (playFootsteps)
// vivem no motor de áudio (src/audio/sound-engine.js); a passada em si —
// fase, amplitude e quantos passos soam no quadro — é do jogo.

// Onde os pés estão agora, para medir quanto se andou no quadro.


// Avança a passada (fase, amplitude e passos) a partir do deslocamento real e
// devolve quantos passos **soam** neste quadro. O balanço da visão vale também
// nadando; o som do passo não — a água tem som próprio.

// =====================================================================
// 10B. SALVAMENTO (IndexedDB, um registro por seed)
// =====================================================================

// =====================================================================
// 10C. A CAMA: DORMIR E RENASCER NELA
// =====================================================================
// Dormir é uma sequência curta e mandona: o jogador deita (a câmera desce até o
// travesseiro e olha para cima), a tela escurece, a noite passa de uma vez e ele
// acorda **em pé em cima da cama**, que passa a ser o ponto de renascimento.
// `world-sleep.js` guarda a conta (quem pode dormir, quanto tempo cada fase
// dura, onde o corpo aparece); aqui é só a ligação com o jogo.


// A célula da cama onde o jogador dormiu: é para lá que ele volta ao morrer.


/** A cama ainda está lá? Cama quebrada não pode continuar puxando o jogador. */


/**
 * Alguma destas células é a que guarda o renascimento?
 *
 * A pergunta é feita **sem** olhar o mundo: quem chama já sabe que a cama está de
 * pé, e olhar o mundo aqui dava errado — quebrar a cabeceira derrubava a outra
 * metade (a dos pés, que é a célula salva) antes desta conferência, e o
 * renascimento ficava apontando para uma cama que não existia mais, calado.
 */


/**
 * A cama perdeu o chão e desaba.
 *
 * As duas metades somem, cai **uma** cama no chão (o item das duas metades é o
 * mesmo) e, se era ela que guardava o renascimento, o jogador volta a nascer no
 * ponto de partida do mundo — com aviso, porque perder o ponto em silêncio é pior
 * que a cama no chão.
 */


/**
 * Onde o corpo aparece ao renascer: em cima do colchão, se a cama do último
 * sonho ainda existir; senão, o ponto de partida do mundo.
 */


/**
 * A noite passa no instante em que a tela fica preta: o relógio pula para o
 * amanhecer e o corpo é levado para cima da cama, com a cama registrada como
 * ponto de renascimento.
 */


/**
 * Corta a dormida sem cerimônia (morte ou saída do mundo): a tela volta, a
 * câmera volta para o olho do jogador e nada é salvo.
 */


/** Um quadro da dormida: tela, câmera e a virada da noite. */

// =====================================================================
// 11. INICIALIZAÇÃO
// =====================================================================


// Caminho único de "começar a jogar": toque entra direto, mouse pede lock.
//
// `preferMouse` existe para o notebook com tela de toque: se o jogador apertou
// Jogar com o mouse, ele quer o mouse capturado; se tocou com o dedo, quer o
// joystick. Se o lock falhar mesmo assim, cai no toque em vez de ficar parado.


// radius menor no início: entrega os chunks próximos ao jogador e deixa o
// restante do raio de renderização terminar de chegar em segundo plano.


async function init() {
    setScene(new THREE.Scene());
    scene.background = new THREE.Color(SKY_COLOR);
    const viewDist = RENDER_DISTANCE * CHUNK_SIZE;
    scene.fog = new THREE.Fog(SKY_COLOR, viewDist * 0.55, viewDist * 0.95);

    setHemiLight(new THREE.HemisphereLight(0xffffff, 0x444444, 0.8));
    scene.add(hemiLight);
    setSunLight(new THREE.DirectionalLight(0xffffff, 0.6));
    sunLight.position.set(10, 20, 10);
    scene.add(sunLight);
    particleSceneLights.hemi = hemiLight;
    particleSceneLights.sun = sunLight;

    setCamera(new THREE.PerspectiveCamera(GAME_SETTINGS.fov, window.innerWidth / window.innerHeight, 0.05, 300));
    scene.add(camera);
    setSwimCamera(camera.clone(false));
    setThirdCamera(new THREE.PerspectiveCamera(GAME_SETTINGS.fov, camera.aspect, 0.05, 300));
    setPlayerModel(createPlayerModel(THREE));
    setPlayerArmor(createPlayerArmor(THREE, playerModel, PLAYER_MODEL_HEIGHT/32));
    setPlayerLighting(createPlayerLighting(THREE));
    // Antes de clonar braços: todos os materiais de roupa e armadura são os mesmos.
    playerLighting.prepareModel(playerModel.root);
    setPlayerHeldItem(createPlayerHeldItem(THREE, playerModel.rightArm));
    setLocomotionRig(rigLocomotion(THREE, playerModel));
    const playerSkeleton = createPlayerSkeleton(playerModel, locomotionRig);
    setPlayerSkeleton(playerSkeleton);
    setFirstPersonBody(createFirstPersonBody(playerModel));
    playerModel.root.visible = false;
    scene.add(playerModel.root);
    setThirdPersonCrumbs(createAppleCrumbSystem(THREE, scene, {
        sizeMin: 0.015,
        sizeSpan: 0.009,
        gravity: -3.2,
        spread: 1.25,
    }));

    createHand();
    worldSky.create(scene);
    worldClouds.create(scene, SEED);

    // Brilho: a gama mora no ponto de extensão CustomToneMapping do three e é
    // instalada aqui, antes do primeiro material do mundo compilar. O expoente
    // viaja no uniform toneMappingExposure que o renderer já manda a todos —
    // nenhum uniform novo, nenhum passe de render extra.
    installBrightnessToneMapping(THREE.ShaderChunk);
    setRenderer(new THREE.WebGLRenderer({ antialias: false, powerPreference: GPU_PREF }));
    renderer.toneMapping = THREE.CustomToneMapping;
    renderer.toneMappingExposure = gammaForBrightness(GAME_SETTINGS.brightness);
    renderer.autoClear = false;
    renderer.info.autoReset = false;
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(renderer.domElement);
    setFxaa(createWorldFXAA(THREE, renderer));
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
    setTallGrassMaterials(grassTextures.map(texture => createTallGrassMaterial(THREE, texture, grassTextureOptions)));
    // Vento: uma direção por mundo, sortida da semente. O capim balança com o
    // que se ouve — a intensidade é atualizada todo quadro em updateGrassWind.
    setWindDirection(windDirectionFor(SEED));
    setTallGrassMaterial(tallGrassMaterials[1].clone());
    for (const material of tallGrassMaterials) {
        configureWindSway(material, { direction: windDirection });
        configureTallGrassLighting(material);
        configureBlockSelection(material, selectionCenter, false, true, selectionGlow);
    }
    const grassGeometries = TALL_GRASS_VARIANTS.map((_, variant) => createTallGrassGeometry({ THREE, variant }));
    window.testInstancedMesh = () => testInstancedMesh(THREE, renderer);

    setWorld(new World(scene, SEED, decorations, grassGeometries, tallGrassMaterials));
    world.rain = createWorldRain({ scene, seed: SEED, readCeiling: (x, z, kinds, slot) => readRainCeiling(world, x, z, kinds, slot) });
    // Relâmpagos: sistema puro, alimentado por quadro e lido pelo céu via
    // `updateSky` ([[game-state.js]]). A semente é a do mundo, então dois mundos
    // iguais têm os mesmos relâmpagos — e o teste sabe o que esperar.
    const stormSystem = createStormLightningSystem({ seed: SEED, comfort: stormComfort() });
    setStormLightning(stormSystem);
    world.storm = stormSystem;
    // Raio físico 3D (Parte 1.3). O renderizador entra na **cena do mundo**, não
    // na câmera: o raio fica cravado na coluna atingida e ganha paralaxe real
    // com árvores e montanhas quando o jogador anda.
    world.lightningRenderer = createLightningRenderer({ THREE, scene });
    // Pulso de luz do impacto: **sem** `PointLight` nova. O jogo tem uma só (a
    // do item na mão) e o Three recompila todos os materiais quando muda a
    // quantidade de luzes. O pulso soma na luz difusa que o clarão do céu já
    // move — ver [[world-lightning-impact.js]].
    world.impactLight = createImpactLight();
    world.impactPlan = createImpactPlan();
    // O pulso da piscada corrente: `world.storm.pulse` é do sistema puro, e o
    // relógio dele corre aqui no laço, no mesmo dt do resto.
    world.impactClock = 0;
    // Fila do trovão ([[world-thunder.js]]) e a reação da fauna. O relâmpago
    // cai **agora** e o som chega depois; a fauna reage ao impacto, não ao som
    // — é o que dá a sensação de que o raio caiu "ali".
    setThunderQueue(createThunderQueue());
    world.stormReaction = createStormReaction();
    setFallingLeaves(createFallingLeaves({
        THREE, scene,
        // getBlock trata chunk ausente como ar; partículas não podem atravessá-lo.
        readBlock: (x, y, z) => {
            if (y < 0) return ID.STONE;
            if (y >= WORLD_HEIGHT) return 0;
            if (!world.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE))) return null;
            return world.getBlock(x, y, z);
        },
        // Iluminação do voxel no ponto da folha, pela **mesma API canônica** dos
        // estilhaços de bloco (`world-particle-lighting.js`).
        //
        // Antes daqui a leitura era crua (`{ sky: chunk.skyLight[i], block:
        // chunk.blockLight[i] }`) e isso trazia três defeitos:
        //
        // 1. **Nível cru em vez de normalizado.** `chunk.blockLight[i]` vai de 0
        //    a 15, mas `particleLightInto` -> `lightLevelOrZero` rejeita qualquer
        //    valor acima de 1 e devolve **0**. Uma tocha colocada com nível 12
        //    apagava a folha por completo em vez de iluminá-la.
        // 2. **Sem matiz.** O `hue`/`hueStrength` vinha do `blockLightColor` do
        //    chunk e era descartado, então cogumelo luminoso não tingia a folha
        //    enquanto tingia a lasca de pedra ao lado.
        // 3. **Sem interpolação.** A folha pegava o voxel inteiro; as partículas
        //    interpolam os oito cantos, e a folha atravessava a fronteira da luz
        //    em degrau.
        //
        // `sampleVoxelLight` resolve os três de uma vez: é a mesma amostragem
        // trilinear que o terreno, o jogador e as partículas usam.
        readLight: (x, y, z, out) => sampleVoxelLight(x, y, z, readObjectLight, out),
        // Luz RGB da folha: as **luzes reais da cena** (hemi + sol, já com o
        // ciclo do dia, a chuva e o mergulho) e a tocha da mão. São os mesmos
        // retratos que os estilhaços de bloco usam, então a folha e o caco ao
        // lado dela leem exatamente a mesma luz.
        getSceneLights: () => particleSceneLights,
        getHeldLight: readParticleHeldLight,
        getTime: () => performance.now() * 0.001,
    }));
    setCreatureSystem(new CreatureSystem(world));
    setSheepSystem(new SheepSystem(world));
    // Sombras de contato: blobs escuros no chão sob as criaturas terrestres e
    // sob o jogador em terceira pessoa. Pool fixo, criado junto com o mundo.
    setContactShadows(createContactShadowSystem({ THREE, scene, max: CONTACT_SHADOW_MAX }));
    const save = onlineGuest ? null : await loadGame();
    world.onSaveDirty = () => saveManager.markDirty();
    if (save) {
        setGameMode(online ? SURVIVAL : save.gameMode);
        world.edits = save.edits;
        world.blockFacings = new BlockFacingStore(save.blockFacings);
        inventory.slots = save.inventory;
        armorSlots.splice(0, armorSlots.length, ...save.armor);
        playerArmor.setEquipment(armorSlots);
        setSelectedSlot(save.selectedSlot);
        setHealth(save.player.health);
        setHunger(save.player.hunger);
        setSaturation(save.player.saturation);
        setBreath(save.player.breath);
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
        setZombiePopulation(createZombiePopulationSystem({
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
        }));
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
    setPrevTime(performance.now());

    document.addEventListener('mousemove', onLookMove, true);
    setControls(new PointerLockControls(camera, document.body));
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
        if (onlineGuest) { clearSuffocationFeedback();clearThunderSchedule();online.leave(); location.reload(); return; }
        btnWorlds.disabled = true;
        btnWorlds.textContent = 'Salvando mundo...';
        const saved = await saveManager.flushAndRelease(false);
        if (!saved) {
            const leaveWithoutSaving = confirm(
                'Não foi possível salvar este mundo. Se sair agora, as alterações desde o último save serão perdidas. Deseja sair sem salvar?'
            );
            if (leaveWithoutSaving) {
                await saveManager.release();
                // Cancela som e tremor antes de soltar o controle de toque: a
                // sequência `release() -> clearSuffocationFeedback() -> reload()`
                // é um invariante que o teste de imersão garante (soltar a tela
                // cheia antes de recarregar), e nada deve entrar no meio dela.
                clearThunderSchedule();
                await touchImmersive.release();
                clearSuffocationFeedback();
                location.reload();
                return;
            }
            btnWorlds.disabled = false;
            btnWorlds.textContent = 'Voltar à seleção de mundos';
            return;
        }
        clearThunderSchedule();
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
        clearThunderSchedule();
        setDead(false);
        deathEl.style.display = 'none';
        syncPauseMenu();
        startPlay();
    });
    controls.addEventListener('unlock', () => {
        const inventoryExit = inventoryOpen || inventoryUnlockPending;
        setInventoryUnlockPending(false);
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
        if (inventoryOpen) {
            if (isCraftingTableOpen()
                && !event.target?.closest?.('input, textarea, select')
                && event.code === bindingCode('toggleThirdPerson')
                && !event.repeat) {
                toggleThirdPerson();
                return;
            }
            handleInventoryKey(event);
            return;
        }
        if (!controls.isLocked || dead || document.hidden || document.querySelector('dialog[open]')) return;
        const code = event.code;
        // Autorepeat de uma tecla que ficou fisicamente apertada durante blur
        // não deve ressuscitar o movimento sem uma nova pressão.
        if (event.repeat && !pressedKeys.has(code)) return;
        pressedKeys.add(code);
        if (code === bindingCode('forward')) { setMoveForward(true); return; }
        if (code === bindingCode('left')) { setMoveLeft(true); return; }
        if (code === bindingCode('back')) { setMoveBackward(true); return; }
        if (code === bindingCode('right')) { setMoveRight(true); return; }
        if (code === bindingCode('jump')) { if (!event.repeat) pressJump(); setJumpHeld(true); return; }
        if (code === bindingCode('drop')) { dropSelectedItem(); return; }
        if (code === bindingCode('toggleThirdPerson')) { if (!event.repeat) toggleThirdPerson(); return; }
        if (code === bindingCode('inventory')) {
            if (!event.repeat) {
                const craftingHit = !isCrouching && currentHit && world?.getBlock(currentHit.x, currentHit.y, currentHit.z) === ID.CRAFTING_TABLE
                    ? { type: 'crafting', x: currentHit.x, y: currentHit.y, z: currentHit.z }
                    : null;
                if (craftingHit) openInventory(craftingHit, { focusFirst: true });
                else openInventory(null, { focusFirst: true });
            }
            return;
        }
        // T abre o chat vazio; a barra abre já com o `/`, para comando.
        if (code === bindingCode('chat')) { if (!event.repeat) { event.preventDefault(); openChat(); } return; }
        if (code === bindingCode('command')) { if (!event.repeat) { event.preventDefault(); openChat(COMMAND_PREFIX); } return; }
        if (code === bindingCode('sprint') || ((bindingCode('sprint') === 'ShiftLeft' || bindingCode('sprint') === 'ShiftRight') && (code === 'ShiftLeft' || code === 'ShiftRight'))) { setIsSprinting(true); return; }
        if (code === bindingCode('crouch')) { setWantToCrouch(true); return; }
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
        if (code === bindingCode('forward')) { setMoveForward(false); return; }
        if (code === bindingCode('left')) { setMoveLeft(false); return; }
        if (code === bindingCode('back')) { setMoveBackward(false); return; }
        if (code === bindingCode('right')) { setMoveRight(false); return; }
        if (code === bindingCode('jump')) { setJumpHeld(false); setSwimStrokeLocked(false); return; }
        if (code === bindingCode('sprint') || ((bindingCode('sprint') === 'ShiftLeft' || bindingCode('sprint') === 'ShiftRight') && (code === 'ShiftLeft' || code === 'ShiftRight'))) {
            setIsSprinting(pressedKeys.has(bindingCode('sprint')) ||
                ((bindingCode('sprint') === 'ShiftLeft' || bindingCode('sprint') === 'ShiftRight') &&
                    (pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight'))));
            return;
        }
        if (code === bindingCode('crouch')) { setWantToCrouch(false); return; }
    });

    document.addEventListener('wheel', (event) => {
        if (!controls.isLocked) return;
        selectSlot((selectedSlot + (event.deltaY > 0 ? 1 : 8)) % 9);
    });

    document.addEventListener('pointerdown', (event) => {
        setLastPointerKind(event.pointerType || 'mouse');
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
            setMouseLeftHeld(true);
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
        if (event.button === 0) { setMouseLeftHeld(false); syncAttackHeld(); }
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
            setMoveForward(move.forward);
            setMoveBackward(move.backward);
            setMoveLeft(move.left);
            setMoveRight(move.right);
            setIsSprinting(move.sprint);
            knob.style.transform =
                `translate(${(vector.x * radius).toFixed(1)}px, ${(vector.y * radius).toFixed(1)}px)`;
        }

        function releaseStick() {
            touchStick.pointerId = null;
            touchStick.x = touchStick.y = 0;
            setMoveForward(false);
            setMoveBackward(false);
            setMoveLeft(false);
            setMoveRight(false);
            setIsSprinting(false);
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
                if (id === 'jump') { pressJump(); setJumpHeld(true); pressButton(id, true); return; }
                if (id === 'break') {
                    if (touchBreakPointerId !== null) return;
                    setTouchBreakPointerId(event.pointerId);
                    syncAttackHeld(); pressButton(id, true); return;
                }
                if (id === 'use') useHeldItem({ sneaking: wantToCrouch });
                else if (id === 'crouch') {
                    setWantToCrouch(!wantToCrouch);
                    pressButton(id, wantToCrouch);
                } else if (id === 'inventory') {
                    const craftingHit = !isCrouching && currentHit && world?.getBlock(currentHit.x, currentHit.y, currentHit.z) === ID.CRAFTING_TABLE
                        ? { type: 'crafting', x: currentHit.x, y: currentHit.y, z: currentHit.z }
                        : null;
                    openInventory(craftingHit);
                }
                else if (id === 'chat') openChat();
                else if (id === 'camera') toggleThirdPerson();
                else if (id === 'pause') pauseTouchPlay();
            });
            if (!hold) continue;
            for (const type of (id === 'jump' ? ['pointerup', 'pointercancel', 'pointerleave'] : ['pointerup', 'pointercancel', 'lostpointercapture'])) {
                button.addEventListener(type, (event) => {
                    if (id === 'jump') { setJumpHeld(false); setSwimStrokeLocked(false); }
                    else {
                        if (event.pointerId !== touchBreakPointerId) return;
                        setTouchBreakPointerId(null);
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
            setTouchPositions(emptyTouchPositions());
            setTouchPositions(saveTouchPositions(touchPositions));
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
            damage: (n = 1) => { setInvuln(0); takeDamage(n); },
            kill: () => { setInvuln(0); takeDamage(999, 'kill'); },
            hunger: (n) => { setHunger(n); updateSurvivalUI(); },
            saturation: (n) => { setSaturation(n); },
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

    setWorldSaveReady(true);
    if (!save || recoveredSavedPosition) saveManager.markDirty();
    if (online) startOnlinePlay();
    updateSurvivalUI();
    document.getElementById('btn-play').disabled = false;
    document.getElementById('world-loading').hidden = true;
    if (recoveredSavedPosition) showToast('Posição recuperada no ponto inicial; seu mundo foi preservado.');
}


// A câmera de interação permanece nos olhos. A câmera visual fica na linha
// do olhar: atrás ou na frente, conforme a vista escolhida.


function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const rawDt = (now - prevTime) / 1000;
    setPrevTime(now);
    const dt = Math.min(rawDt, 0.05);
    applyLook();

    // Com o chat aberto o mundo continua rodando (como no Minecraft): o sol
    // anda, a água corre, os bichos vivem. Só o jogador é que fica parado,
    // porque o mouse está solto e as teclas vão para a linha de digitação.
    const inventoryWorldActive = Boolean(inventoryOpen && !pauseMenuShown && !dead);
    const worldRunning = !pauseMenuShown && !dead && (playing() || chat.open || inventoryWorldActive);
    const ambientWorldRunning = worldRunning;
    // Olhar da bancada: o yaw/pitch gira suave para o tampo ao abrir e volta
    // ao ponto de origem ao fechar (~150 ms); nunca toca em camera.position.
    updateCraftingTableLook(dt);
    // Itens 3D do tampo da bancada: sincroniza a grade 3x3, o pop-in e a luz
    // enquanto o painel compacto está aberto; fora dele (ou sem a bancada no
    // mundo) o display é limpo na hora.
    updateCraftingTableItems(dt);
    // Tempo do mundo, jogador, drops e fornalhas também mudam sem editar voxel.
    if (worldRunning || inventoryOpen || sleep.active) saveManager.markDirty();
    debugFrameSamples.record(rawDt * 1000, debugVisible && worldRunning && !document.hidden);
    // O coordenador usa o tempo real do quadro (sem o corte de 0,05 s): um
    // engasgo de 40 ms é exatamente o que precisa reduzir a vazão, e o corte
    // esconderia o problema. A chamada é uma média móvel de duas multiplicações.
    getWorkerCoordinator().notifyFrameTime(rawDt * 1000);
    if (worldRunning) {
        // Dormindo, o corpo fica parado: quem manda na câmera é `updateSleep`,
        // e o jogador não anda, não cava e não come.
        if (!sleep.active) updatePhysics(dt);
    }
    if (ambientWorldRunning) {
        // O Mofim é bicho de noite: o céu diz a hora (1 = noite fechada) e ele
        // aparece ao anoitecer / vai embora ao amanhecer.
        mobFramePlayer.pos=player.pos;mobFramePlayer.vel=player.vel;mobFramePlayer.crouching=isCrouching;
        mofimFrame.night=1-worldSky.day;
        mofimFrame.storm=world.stormReaction;
        creatureSystem.update(dt,mobFramePlayer,true,mofimFrame);
        // A ovelha é o contrário: de dia ela está no pasto (`worldSky.day` perto
        // de 1). Mansa, mas desconfiada: o jogador chegando rápido (e não
        // agachado) faz o bando parar e encarar.
        sheepFrame.day=worldSky.day;sheepFrame.heldItemId=inventory.slots[selectedSlot]?.id??0;
        beginAiSensorFrame(Math.floor(now));
        sheepFrame.rainIntensity=world.rain?.weather.intensity??0;
        sheepFrame.zombies=zombiePopulation?.entities??null;
        sheepFrame.storm=world.stormReaction;
        sheepSystem.update(dt,mobFramePlayer,true,sheepFrame);
        // Zumbi: não foge, investiga. O trovão entra como um som mais longo que
        // os outros (`storm` na tabela de raios), então alcança mais longe — e
        // o `alertZombieBySound` já respeita sol, alvo visto e recarga, que é o
        // "protegido do sol / sem alvo prioritário" do pedido.
        if (world.stormReaction?.active) {
            alertZombieBySound(zombiePopulation, world.stormReaction.boltX, player.pos.y,
                world.stormReaction.boltZ, 'storm');
        }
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
        // Os três já viram o impacto neste quadro: reação consumida, e o
        // próximo relâmpago arma uma nova.
        if (world.stormReaction) consumeStormReaction(world.stormReaction);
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
    advancePlayerVisualPose(dt);
    if (worldRunning) world.water.update(world, dt, now);
    // Luz do impacto do raio: envelope curto (0,22 s), avançado no mesmo dt.
    if (world.impactLight) advanceImpactLight(world.impactLight, dt);
    // Dreno do raio físico: um raio que entrou na fila do `world-storm.js` é
    // escrito no renderizador **aqui**, fora das guardas de clima e de
    // `document.hidden`. Um `/raio` em clima limpo, ou com a aba em segundo
    // plano por um instante, não pode perder o feixe: quem manda é a fila.
    //
    // A ordem importa: drena **antes** do pulso, para o quadro do disparo já ter
    // `segments > 0` e o pulso começar do zero no mesmo quadro.
    if (world.storm && world.storm.pendingTriggers > 0) {
        const novos = world.storm.consumeTriggeredLightnings();
        for (let i = 0; i < novos.length; i++) {
            const trigger = novos[i];
            if (trigger.physical) {
                const fisico = world.storm.physical;
                if (fisico) {
                    world.lightningRenderer?.setBolt(fisico.bolt, fisico.pulse);
                    world.impactClock = 0;
                    applyLightningImpact({
                        x: fisico.x, y: fisico.y, z: fisico.z,
                        strikeX: fisico.strikeX, strikeY: fisico.strikeY, strikeZ: fisico.strikeZ,
                        surface: fisico.surface,
                    });
                }
            }
            // O trovão, a fauna e o tremor são agendados aqui também: a fila é
            // uma só, e quem drena precisa fazer as quatro coisas. Antes de
            // 1.3.1 isso tudo vivia no bloco de clima, e o raio físico do comando
            // morria quando a intensidade da tempestade era zero.
            scheduleLightningReaction(trigger, player.pos, now);
        }
    }
    // Piscada do raio físico: pulsos discretos ao longo de ~0,4 s. O pisca é
    // lido como `on`/`shift` (números) e o renderizador só mexe no grupo e nas
    // opacidades — nenhuma matriz é reescrita e nada é alocado.
    //
    // O relógio do pulso é **por raio**: avança e é zerado no `setBolt`, abaixo.
    // Antes de 1.3.1 ele acumulava desde o início do jogo e o pulso era lido com
    // o valor antigo — com o jogador no mundo há mais de ~0,4 s,
    // `clock >= duration` já era verdade no primeiro quadro e o `clear()` matava
    // o feixe antes de ele existir. Era o bug do `/raio` sem raio visível.
    if (world.lightningRenderer && world.storm?.physical) {
        const pulso = world.storm.pulse;
        // Só avança se este raio já foi para o buffer (`segments > 0`). O quadro
        // do disparo escreve o raio no consumo, abaixo; neste quadro o pulso
        // ainda é do raio anterior e não deve ser lido.
        if (world.lightningRenderer.segments > 0) {
            world.impactClock += dt;
            boltPulseAt(pulso, world.impactClock);
            world.lightningRenderer.update(pulso.on === 1, pulso.shift, pulso.on);
            if (world.impactClock >= pulso.duration) {
                // O raio físico terminou: esconde as camadas e some com o alvo,
                // para o próximo relâmpago começar do zero em vez de piscar um
                // resto.
                world.lightningRenderer.clear();
                world.storm.clearPhysical();
            }
        }
    }

    // Trovões que venceram neste quadro. O relógio do trovão anda mesmo com o
    // jogo rodando (não com o menu aberto): um trovão agendado antes da pausa
    // toca quando o jogador volta, não três segundos depois de ele voltar.
    if (thunderQueue && worldRunning && !dead && !document.hidden) {
        const due = thunderQueue.advance(thunderClock);
        for (let i = 0; i < due; i++) {
            const entry = thunderQueue.ready(i);
            audio.playThunder({
                distance: entry.distance,
                intensity: entry.intensity,
                sheltered: entry.sheltered,
                seed: Math.round(entry.at * 1000) + entry.distance,
            });
        }
        thunderQueue.consume(due);
    }
    if (worldRunning) {
        updateWorldClock(dt);
        if (!document.hidden) {
            world.rain.weather.step(dt);
            // O relâmpago precisa do mesmo dt do clima: ele agenda em segundos
            // de jogo e o clarão dura um quarto de segundo — um quadro perdido
            // apareceria como um pisca cortado.
            // A origem é o jogador: o raio procura uma coluna real em volta dele
            // (12 a 68 blocos, nunca a menos de 9) e atinge o terreno. Sem o
            // mundo aqui, cairia no template de céu da 1.1.
            currentStorm()?.update(dt, world.rain.weather.stormIntensity, player.pos, world);
            // Relâmpago novo -> agenda o trovão e arma a reação da fauna. O
            // `sheltered` é resolvido **agora**, no instante do clarão: é o
            // abrigo de quem ouve quando o som chega ao mundo, não o de três
            // segundos depois.
            thunderClock += dt;
            // Céu limpo zera a fila: um trovão agendado para daqui a 3 s não
            // pode tocar depois de `/clima limpo` (pareceria bug, e é).
            if (thunderQueue && world.rain.weather.stormIntensity === 0) thunderQueue.clear();
        }
        updateFurnaces(dt);
        world.furnaceSmoke.update(dt, GAME_SETTINGS.particles === 'off' ? NO_FURNACES : furnaces, world, player.pos);
        if (inventoryOpen && panelStation && panelStation.type === 'furnace') {
            if (furnaceDirty) { setFurnaceDirty(false); renderInventory(); }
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
    
    if (worldRunning) worldClouds.update(dt, camera);
    else worldClouds.update(0, camera);
    // O chat desenha todo quadro, mas só mexe no DOM quando o texto muda (o que
    // inclui a linha que apaga sozinha).
    renderChat();
    updateHand(dt);
    updateCrackVisual(dt);
    updateAmbient(dt, ambientWorldRunning);
    updateCaveAmbience(dt, ambientWorldRunning);
    // Vento e água do terreno rodam na GPU: este passo só anda `uTime` e
    // grava `uWindStrength` (ver `updateEnvironmentUniforms`). Não há laço de
    // vértice na CPU aqui — nem para o capim, nem para a superfície da água.
    updateGrassWind(dt, ambientWorldRunning);
    updateWaterfall(dt, ambientWorldRunning);
    // Flash de dano desligado (opção Efeitos): o vermelho nunca aparece; a
    // contagem segue para o caso de religarem no meio da pancada.
    setHurtFlash(Math.max(0,hurtFlash-dt*2));
    const meshCamera=cameraView==='first'||sleep.active?camera:thirdCamera;
    meshCamera.updateMatrixWorld();
    meshFrustum.setFromProjectionMatrix(meshViewProjection.multiplyMatrices(meshCamera.projectionMatrix,meshCamera.matrixWorldInverse));
    world.update(player.pos.x, player.pos.z, undefined, dt);
    if (worldRunning) world.placedTorches.update(now);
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
    // A bancada não move a câmera: a vista é sempre a 1ª pessoa de onde o
    // jogador interagiu (ou a 3ª pessoa escolhida por ele).
    const thirdViewActive = updateThirdPerson();
    playerModel.root.visible = thirdViewActive
        ? thirdCamera.position.distanceToSquared(camera.position) >= THIRD_PERSON_BODY_MIN_DISTANCE ** 2
        : look.pitch < 0 && !sleep.active && !dead && !pauseMenuShown;
    const firstPersonBodyView = !thirdViewActive;
    if (thirdViewActive || playerModel.root.visible) updatePlayerBody(firstPersonBodyView);
    updatePlayerVoxelLight(dt, firstPersonBodyView);
    updateCraftingTableArm(dt, thirdViewActive);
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
    // Micro-tremor do trovão: o mesmo caminho do jolt de dano — gira a **câmera
    // visual** (pitch e roll), então a posição do jogador, a mira do raycast e o
    // olhar por mouse/toque ficam intactos. Só roda com o mundo jogando: em pausa,
    // morte ou carregamento o tremor é zerado na hora, sem esperar o envelope.
    const shakeOn = GAME_SETTINGS.cameraBob !== 'off' && !reducedMotion.matches
        && !pauseMenuShown && !dead && playing() && !sleep.active;
    if (!shakeOn) {
        // O raio que caiu com o balanço desligado não fica "na manga": quando o
        // jogador religar a opção, o tremor não pode aparecer do nada.
        thunderShakePending = -1;
        // Zerar é barato (seis escritas) e garante que ao despausar não reapareça
        // um resíduo do último quadro antes da pausa.
        if (thunderShake.active) resetThunderShake(thunderShake);
    } else {
        // Raio que caiu neste quadro (agendado no bloco da tempestade, acima):
        // arma agora, com o abrigo lido aqui — o mesmo que abafa o trovão.
        if (thunderShakePending >= 0) {
            armThunderShake(thunderShake, thunderShakePending, {
                sheltered: rainShelteredForThunder(),
            });
            thunderShakePending = -1;
        }
        advanceThunderShake(thunderShake, dt);
        if (thunderShakeVisible(thunderShake)) {
            if(visualCamera!==swimCamera)swimCamera.copy(visualCamera,false);
            swimCamera.rotateX(thunderShake.pitch);swimCamera.rotateZ(thunderShake.roll);
            swimCamera.updateMatrixWorld();visualCamera=swimCamera;
        }
    }
    if (ambientWorldRunning && !dead && !document.hidden) {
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
    if ((worldRunning || !rainQuality) && !document.hidden) {
        const slope = 0.035 + 0.19 * windState.level;
        rain.update(dt, eye, rainQuality, intensity, worldSky.day, slope * windDirection.x, slope * windDirection.z,
            rain.weather.stormIntensity);
    }
    let sheltered = false;
    if (intensity > 0 && ambientWorldRunning) {
        rain.ceilings.center(eye.x, eye.z);
        sheltered = rain.ceilings.get(Math.floor(eye.x), Math.floor(eye.z)) > eye.y;
    }
    audio.setRainLevel(ambientWorldRunning && !dead && !document.hidden ? intensity : 0, sheltered);
    const craftingTableShowing = isCraftingTableOpen() && inventoryOpen;
    if (craftingTableShowing) {
        selectionCenter.set(0, -2, 0);
        selectionGlow.value = 0;
    }
    fxaa.begin();
    renderer.clear();
    renderer.render(scene, visualCamera);
    // Pausado a mão sai; na bancada aberta os dois braços ficam visíveis igual à
    // 1ª pessoa (sem item segurado nem clone esquerdo duplicado durante o alcance).
    const hideHeldForTable = Boolean(craftingTableShowing && heldAnchor);
    const hideLeftForArm = Boolean(craftingTableArm?.isActive() && firstPersonArms?.left);
    const prevHeldVis = hideHeldForTable ? heldAnchor.visible : true;
    const prevLeftVis = hideLeftForArm ? firstPersonArms.left.visible : true;
    if (hideHeldForTable) heldAnchor.visible = false;
    if (hideLeftForArm) firstPersonArms.left.visible = false;
    renderer.clearDepth();
    if (!pauseMenuShown && !sleep.active && !thirdViewActive) renderer.render(handScene, handCamera);
    fxaa.end();
    if (hideHeldForTable) heldAnchor.visible = prevHeldVis;
    if (hideLeftForArm) firstPersonArms.left.visible = prevLeftVis;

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
