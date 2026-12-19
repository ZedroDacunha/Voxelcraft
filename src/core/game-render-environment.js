// CÂMERA, CÉU, AMBIENTE E RENDER
// Extraído de src/core/game.js na modularização do núcleo.
// Reúne câmera em 1ª/3ª pessoa (gait bobbing, FOV dinâmico, sufocamento), céu,
// ciclo do dia/noite, luzes, nuvens e chuva, áudio de ambiente/cachoeira, a
// qualidade/resolução automática e o render com FXAA (world-fxaa.js).
import { caveFactor, createCaveFactorState, createDripState, DRIP_SPELEOTHEM_RADIUS, sampleCaveSurroundings, stepCaveFactor, stepDrips } from '../../world-ambient-sounds.js';
import { setAppleBiteStage } from '../../world-apple-model.js';
import { itemRenderMode } from '../../world-block-icons.js';
import { gammaForBrightness } from '../../world-brightness.js';
import { ATTACK_COOLDOWN } from '../../world-creature.js';
import { applyFirstPersonToolPose } from '../../world-first-person-tool.js';
import { gaitPose } from '../../world-gait.js';
import { applyUiScale } from '../../world-game-settings.js';
import { floorDiv, idx } from '../../world-grid.js';
import { advanceHandAnimation, countStrikes, handSwingAmount } from '../../world-hand-animation.js';
import { updateHeldTorch } from '../../world-held-torch.js';
import { setMuttonBiteStage } from '../../world-mutton-model.js';
import { pickaxeMiningPose } from '../../world-pickaxe-animation.js';
import { createHeldPointLight, updateHeldPointLight } from '../../world-point-lights.js';
import { automaticPixelRatio, renderAspect, renderTarget, resolutionLabel, resolutionSize } from '../../world-render-resolution.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';
import { updateTallGrassLighting } from '../../world-tall-grass.js';
import { createWaterfallSoundState, scanWaterfall, updateWaterfallSound, waterfallGain } from '../../world-waterfall.js';
import { updateWindSway, windStep, windTargetFor } from '../../world-wind.js';
import { updateEnvironmentUniforms } from '../world/world-mesher-render.js';
import { applyFirstPersonEatPose, applyThirdPersonEatPose, createAppleCrumbSystem, sampleEatAnimation } from '../player/player-eat-animation.js';
import { createFirstPersonArms } from '../player/player-first-person-arms.js';
import { applyThirdPersonHeldArmPose } from '../player/player-held-item.js';
import { applyCrouchPoseWeight, crouchPoseWeight } from '../player/player-crouch-pose.js';
import { advancePlayerPoseSmoothing, applyGroundPose, createPlayerPoseSmoothing, groundPose, playerPoseSmoothingPose } from '../player/player-locomotion.js';
import { applyPlayerPose, compensatePlayerFeet, resetPlayerPose } from '../player/player-skeleton.js';
import { swimFirstPersonPose, swimPose } from '../player/player-swim-animation.js';
import { applyFirstPersonSwordPose, applyThirdPersonSwordPose, swordPose } from '../player/player-sword-animation.js';
import { nextCameraView } from '../player/player-third-person.js';
import { ID as BLOCK_ID, ITEMS } from '../world/world-catalog.js';
import { PLAYER_RADIUS } from '../world/world-constants.js';
import { samplePlayerLightingAt, smoothPlayerLighting } from '../world/world-lighting.js';
import { applyTouchLayout, playMiningHits, setCaveFactorReader, soundEngine, setLOOK_SENSITIVITY } from './game-hud-input.js';
import { gait, locomotion, locomotionRig, swimState } from './game-world-session.js';
import {
    blockCrack, cameraView, clearTouchAim, currentHit, creativeFlight, dead, deviceDpr, deviceScreenWidth, eat, emitMiningChips,
    gfx, handAmbient, handAnim, handCamera, handPivot, handScene, heldAnchor, heldFlameMesh, heldId, heldMesh,
    heldTorch, heldTorchLight, heldTorchTP, inventory, pendingAppleCrumbBites, player, playerLighting, playerSkeleton, playing,
    readObjectLight, refreshHeldItem, resolutionFullscreen, resolutionMode, selectedSlot, showToast, swordSwing,
    touchLook, worldClock, setHandScene, setHandCamera, setHandAmbient, setHeldTorchLight, setHandPivot,
    setHeldAnchor, setDeviceDpr, setDeviceScreenWidth, setResolutionFullscreen, setResolutionMode, setCameraView, FORCED_PIXEL_RATIO, GAME_SETTINGS, HELD_TOOL_KINDS, audio, camera, creatureSystem, firstPersonBody, look, playerArmor, playerHeldItem, playerModel, renderer, scene, tallGrassMaterials, thirdCamera, worldSky, HAND_BASE, world, leftHeld, worldClouds, THREE } from './game-state.js';

const playerLight={sky:0,block:0,hue:null,hueStrength:0}, playerLightTarget={sky:0,block:0,hue:null,hueStrength:0}, playerLightScratch={sky:0,block:0,hue:[1,1,1],hueStrength:0};

let firstPersonArms;

const playerPoseSmoothing = createPlayerPoseSmoothing();
const playerPoseInput = {
    onGround: false, airborne: true, swimBlend: 0, verticalVelocity: 0,
    lookPitch: 0, crouchWeight: 0, gaitAmplitude: 0,
};
const smoothedPlayerPose = {
    torso: { py: 0, rx: 0 },
    head: { py: 0, rx: 0 },
    leftShoulder: { py: 0, rz: 0 },
    rightShoulder: { py: 0, rz: 0 },
    leftElbow: { rx: 0 },
    rightElbow: { rx: 0 },
    leftHip: { rx: 0 },
    rightHip: { rx: 0 },
    leftKnee: { rx: 0 },
    rightKnee: { rx: 0 },
};
const ADDITIVE_POSE_OPTIONS = Object.freeze({ mode: 'add' });
const gaitPoseScratch = { phase: 0, amplitude: 0, bobY: 0, sway: 0, roll: 0, handX: 0, handY: 0 };
const groundPoseScratch = {
    leg: 0, arm: 0, liftLeft: 0, liftRight: 0, kneeLeft: 0, kneeRight: 0,
    elbowLeft: 0, elbowRight: 0, lean: 0, twist: 0, roll: 0, height: 0,
};
const swimPoseScratch = {
    tilt: 0, offsetX: 0, offsetY: 0, offsetZ: 0,
    leftLeg: 0, rightLeg: 0, leftArm: 0, rightArm: 0,
};
const firstPersonSwimScratch = { handX: 0, handY: 0, handZ: 0, handPitch: 0, cameraY: 0, walkWeight: 1 };
const pickaxePoseScratch = { lift: 0, strike: 0 };
const swordPoseScratch = { prepare: 0, cut: 0, wrist: 0, direction: 1 };
const swimPoseOptions = { yaw: 0, height: 1.8, walkSwing: 0, punch: 0 };

let heldSwordPose = null;

let currentEatPose = sampleEatAnimation(0);

let firstPersonCrumbs = null;

let thirdPersonCrumbs = null;

const _fpCrumbOrigin = new THREE.Vector3();

const _tpMouthWorld = new THREE.Vector3();

const _tpAppleWorld = new THREE.Vector3();

function advancePlayerVisualPose(dt) {
    const flying = Boolean(creativeFlight?.flying);
    playerPoseInput.onGround = Boolean(player.onGround);
    playerPoseInput.airborne = !player.onGround && !flying;
    playerPoseInput.swimBlend = swimState.blend;
    playerPoseInput.verticalVelocity = flying ? 0 : (player.vel?.y ?? 0);
    playerPoseInput.lookPitch = look.pitch;
    playerPoseInput.crouchWeight = crouchPoseWeight(player.height, swimState.blend);
    playerPoseInput.gaitAmplitude = gait.amplitude;
    return advancePlayerPoseSmoothing(playerPoseSmoothing, dt, playerPoseInput);
}

function applySmoothedBodyPose() {
    const supportWeight = player.onGround ? 1 - swimState.blend : 0;
    applyCrouchPoseWeight(playerSkeleton, playerPoseSmoothing.crouch, supportWeight);
    playerPoseSmoothingPose(playerPoseSmoothing, smoothedPlayerPose);
    applyPlayerPose(playerSkeleton, smoothedPlayerPose, 1, ADDITIVE_POSE_OPTIONS);
    compensatePlayerFeet(playerSkeleton, supportWeight);
}

function createHand() {
    setHandScene(new THREE.Scene());
    setHandCamera(new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 5));
    setHandAmbient(new THREE.AmbientLight(0xffffff, 0.75));
    handScene.add(handAmbient);
    setHeldTorchLight(createHeldPointLight(THREE, scene));
    const dl = new THREE.DirectionalLight(0xffffff, 0.5);
    dl.position.set(0.5, 1, 0.8);
    handScene.add(dl);

    firstPersonArms = createFirstPersonArms(THREE, playerModel, locomotionRig);
    setHandPivot(firstPersonArms.right);
    setHeldAnchor(new THREE.Group());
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
    heldSwordPose = hasSword ? swordPose(swordSwing, now, swordPoseScratch) : null;
    const pickaxe = pickaxeMiningPose(item?.tool?.type, handAnim, pickaxePoseScratch);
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
    const gaitNow = gaitPose(gait, gaitPoseScratch);
    const swim = swimFirstPersonPose(swimState, firstPersonSwimScratch);
    // Os braços seguem a passada mesmo com o balanço da câmera desligado.
    const ground = groundPose(locomotion, gaitNow.phase, gaitNow.amplitude, groundPoseScratch);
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

function updateWorldClock(dt) {
    worldClock.advance(dt);
}

const windState = { time: 0, level: 0 };

// Fator de caverna com memória. Um por sessão; `stepCaveFactor` muta só estes
// dois campos, então o quadro não aloca nada.
const caveFactorState = createCaveFactorState();

// Último nível calculado, compartilhado com os disparos de passo/mineração.
let caveSoundLevelShared = 0;
// O motor de som lê o nível por este gancho; o render é o dono do valor.
setCaveFactorReader(() => caveSoundLevelShared);

// Agendador de pingos: PRNG semeado, avança junto com o quadro.
const dripState = createDripState();

// Estalactites num raio fixo da cabeça. A varredura é barata (7 × 7 colunas ×
// 5 alturas = 245 leituras) e recalculada no máximo a cada 0,25 s: a posição do
// jogador não muda o suficiente num quadro para justificar mais que isso.
let speleothemNearby = 0;
let speleothemScanAt = 0;

function countNearbyStalactites(x, y, z) {
    let found = 0;
    const r = DRIP_SPELEOTHEM_RADIUS;
    for (let dz = -r; dz <= r; dz += 2) {
        for (let dx = -r; dx <= r; dx += 2) {
            for (let dy = -2; dy <= 4; dy += 1) {
                const type = world.getBlock(x + dx, y + dy, z + dz);
                // Só estalactite (base e ponta): estalagmite é chão, não pinga.
                if (type === BLOCK_ID.STALACTITE || type === BLOCK_ID.STALACTITE_TIP) found++;
            }
        }
    }
    return found;
}

let caveSoundLevel = -1;

let caveSampleChunk = null;

// Leitura de célula vizinha com o mesmo layout do chunk. Fora da área do chunk
// devolve `undefined` e a sonda simplesmente ignora a célula — sem isso o índice
// plano transbordaria para o chunk vizinho e a leitura filtraria bloco alheio.
function caveNeighbourType(lx, y, lz) {
    const chunk = caveSampleChunk;
    if (!chunk) return undefined;
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) return undefined;
    if (y < 0 || y >= WORLD_HEIGHT) return undefined;
    return chunk.data[idx(lx, y, lz)];
}

function updateCaveAmbience(dt, worldRunning = playing()) {
    let target = 0;
    if (world && worldRunning && !dead && !document.hidden && !world.water?.headInWater) {
        const p = player.pos;
        const x = Math.floor(p.x);
        const y = Math.floor(p.y + player.eye);
        const z = Math.floor(p.z);
        if (y >= 0 && y < WORLD_HEIGHT) {
            const chunk = world.getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
            if (chunk) {
                const lx = x - chunk.cx * CHUNK_SIZE;
                const lz = z - chunk.cz * CHUNK_SIZE;
                const sky = chunk.skyLight[idx(lx, y, lz)];
                const surface = world.generator.heightAt(x, z);
                caveSampleChunk = chunk;
                const around = sampleCaveSurroundings({
                    lx, y, lz,
                    getData: caveNeighbourType,
                });
                caveSampleChunk = null;
                target = caveFactor({
                    skyLight: sky, playerY: p.y, surfaceY: surface,
                    submerged: Boolean(world.water?.headInWater), ...around,
                });
            }
        }
    }
    const level = stepCaveFactor(caveFactorState, target, dt);
    // O motor de som lê este valor para decidir o eco de passos e picareta.
    caveSoundLevelShared = level;

    // Pingos: só dentro da caverna, com estalactites por perto acelerando.
    if (level > 0) {
        const now = performance.now() * 0.001;
        if (now >= speleothemScanAt) {
            speleothemScanAt = now + 0.25;
            const p = player.pos;
            speleothemNearby = world && worldRunning && !dead && !document.hidden
                ? countNearbyStalactites(Math.floor(p.x), Math.floor(p.y + player.eye), Math.floor(p.z))
                : 0;
        }
    } else {
        speleothemNearby = 0;
    }
    const drops = stepDrips(dripState, dt, { caveFactor: level, nearby: speleothemNearby });
    for (let i = 0; i < drops; i++) {
        // Panorama alterna pelo próprio PRNG: gotas seguidas não empilham.
        audio.playDrip({
            gain: 0.55 + 0.45 * level,
            panorama: dripState.random() * 2 - 1,
            rate: 0.92 + dripState.random() * 0.16,
        });
    }
    // Quantização reduz agendamentos WebAudio sem tornar o fade perceptível.
    const quantized = Math.round(level * 8) / 8;
    if (Math.abs(quantized - caveSoundLevel) < 0.12) return;
    caveSoundLevel = quantized;
    audio.setCaveLevel(quantized);
}

let windDirection = { x: 1, z: 0 };

function updateGrassWind(dt, worldRunning = playing()) {
    if (!worldRunning || dead || document.hidden) return;
    windState.time += dt;
    windState.level = windStep(windState.level, windTargetFor(soundEngine.getAmbientLevels()), dt);
    updateWindSway(tallGrassMaterials, windState.time, windState.level);
    updateTallGrassLighting(tallGrassMaterials,windState.time);
    // Balanço do capim e ondulação da água do terreno: **dois uniforms por
    // quadro**, os mesmos para todos os chunks. Nenhum vértice é reescrito na
    // CPU, nenhum shader é recompilado — a opção de efeitos gráficos muda só
    // o número gravado em `uWindStrength.value`. A tempestade de
    // `world-storm.js` entra como ampliação da amplitude.
    updateEnvironmentUniforms({
        time: windState.time,
        wind: windState.level,
        storm: world?.rain?.weather?.stormIntensity ?? 0,
        effects: GAME_SETTINGS.particles !== 'off',
    });
}

const waterfallState = createWaterfallSoundState();

let waterfallTarget = 0;

let waterfallApplied = 0;

let waterfallScanAt = 0;

function updateWaterfall(dt, worldRunning = playing()) {
    if (!world || !worldRunning || dead || document.hidden) {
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

let prevTime = performance.now();

let fxaa;

const cycleQuality = () => gfx.cycle();

let resolutionFullscreenPending = false;

const QUALITY_FROM_SETTING = { auto: 'auto', max: 'max', 0.75: 0.75, 0.5: 0.5 };

function deviceRenderLimit() {
    const max = Number(renderer?.capabilities?.maxTextureSize);
    return max > 0 ? max : undefined;
}

function refreshDprLimit() {
    setDeviceDpr(window.devicePixelRatio || 1);
    setDeviceScreenWidth(window.screen?.width || 0);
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

function requestResolutionFullscreen(value) {
    const fixed = resolutionSize(value) !== null;
    try {
        if (fixed && !document.fullscreenElement && !resolutionFullscreenPending) {
            setResolutionFullscreen(true);
            resolutionFullscreenPending = true;
            const request = document.documentElement.requestFullscreen?.();
            if (request && typeof request.then === 'function') {
                request.then(
                    () => { resolutionFullscreenPending = false; },
                    () => { resolutionFullscreenPending = false; setResolutionFullscreen(false); },
                );
            } else {
                resolutionFullscreenPending = false;
                setResolutionFullscreen(false);
            }
        } else if (!fixed && resolutionFullscreen && document.fullscreenElement) {
            setResolutionFullscreen(false);
            document.exitFullscreen?.()?.catch?.(() => {});
        }
    } catch {
        // Safari de iPhone não tem requestFullscreen: a resolução vale, a tela cheia não
        setResolutionFullscreen(false);
    }
}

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
    // Conforto visual do relâmpago: vale na hora, no raio que já está no ar.
    GAME_SETTINGS.lightningFlash = settings.lightningFlash;
    // Impacto do raio no terreno (Parte 1.3): vale no próximo raio que cair.
    // Desligada, luz, faísca e som continuam — o que some é a mudança de bloco.
    GAME_SETTINGS.lightningTerrainImpact = settings.lightningTerrainImpact;
    world?.storm?.setComfort?.(settings.lightningFlash === 'suave' ? 0.5 : 1);
    worldClouds.setVisible(settings.clouds !== 'off');
    applyUiScale(settings);
    // Toque: lado e tamanho dos controles valem na hora, inclusive com o dedo
    // já no joystick (o raio é lido a cada movimento).
    applyTouchLayout(settings);
    setLOOK_SENSITIVITY(settings.sensitivity);
    audio.setVolume?.(settings.volume);
    const mode = QUALITY_FROM_SETTING[settings.graphics];
    if (mode !== undefined && gfx.mode !== mode) gfx.setMode(mode, { quiet });
    // Resolução de renderização: vale na hora, e numa resolução fixa pede tela
    // cheia (esticar para a janela pequena não é o que o jogador escolheu).
    const resolutionChanged = settings.resolution !== resolutionMode;
    if (resolutionChanged) gfx.resetTiming();
    setResolutionMode(settings.resolution);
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

function toggleThirdPerson() {
    setCameraView(nextCameraView(cameraView));
    if (touchLook.mode !== 'hold') clearTouchAim();
    document.body.classList.toggle('camera-front', cameraView === 'front');
    showToast({ first: 'Primeira pessoa', rear: 'Terceira pessoa — costas', front: 'Terceira pessoa — frente' }[cameraView]);
}

function updatePlayerBody(firstPerson) {
    resetPlayerPose(playerSkeleton);
    playerModel.root.scale.set(1, 1, 1);
    firstPersonBody.setFirstPerson(firstPerson);
    const yaw = look.yaw + Math.PI;
    const gaitNow = gaitPose(gait, gaitPoseScratch);
    const ground = groundPose(locomotion, gaitNow.phase, gaitNow.amplitude, groundPoseScratch);
    swimPoseOptions.yaw = yaw;
    swimPoseOptions.height = player.height;
    swimPoseOptions.punch = heldSwordPose ? 0 : handSwingAmount(handAnim).swing;
    const pose = swimPose(swimState, swimPoseOptions, swimPoseScratch);
    // Rotação visual em torno do meio do corpo; posição física continua intacta.
    playerModel.root.position.set(player.pos.x + pose.offsetX, player.pos.y + pose.offsetY, player.pos.z + pose.offsetZ);
    playerModel.root.rotation.set(pose.tilt, yaw, 0, 'YXZ');
    playerModel.leftLeg.rotation.x = pose.leftLeg;
    playerModel.rightLeg.rotation.x = pose.rightLeg;
    playerModel.leftArm.rotation.x = pose.leftArm;
    const pickaxe = pickaxeMiningPose(ITEMS[heldId]?.tool?.type, handAnim, pickaxePoseScratch);
    playerModel.rightArm.rotation.x = pose.rightArm - 0.65 * pickaxe.lift + 0.4 * pickaxe.strike;
    applyGroundPose(playerModel, locomotionRig, ground, 1 - swimState.blend);
    if (firstPerson) {
        applySmoothedBodyPose();
        firstPersonBody.align(player.pos, yaw, 1 - swimState.blend);
        playerArmor.sync();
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
    applySmoothedBodyPose();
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

function sheepSkyLight(x,y,z){return readObjectLight(x,y,z)?.sky??0;}

const mobFramePlayer={pos:null,vel:null,crouching:false},mofimFrame={night:0},sheepFrame={day:0,heldItemId:0,rainIntensity:0,zombies:null,skyLight:sheepSkyLight};

const zombieFrame={zombiePopulation:null,eyeTarget:null,canSee:null,player:null,now:0,sightRevision:0,dead:false,creative:false,PLAYER_RADIUS,crouching:false,running:false,torch:false,light:15,sheep:null};

const swimFrame={dt:0,feetInWater:false,headInWater:false,onGround:false,gaitAmplitude:0};

const leavesFrame={player:null,camera:null,wind:0,quality:0,light:0};

const adaptFrame={lockScale:false};

const spawnZombies=new URLSearchParams(location.search).get('zumbiTeste')!=='1';

// Escritas vindas de fora: o binding mora aqui e o setter é a porta.
export function setFxaa(valor) { fxaa = valor; }
export function setPrevTime(valor) { prevTime = valor; }
export function setThirdPersonCrumbs(valor) { thirdPersonCrumbs = valor; }
export function setWindDirection(valor) { windDirection = valor; }

export {
    QUALITY_FROM_SETTING, adaptFrame, advancePlayerVisualPose, appliedRenderDistance, appliedRenderTarget, applyGameSettings, applyRenderResolution, caveSoundLevel, createHand, currentEatPose, cycleQuality, deviceRenderLimit, firstPersonArms, firstPersonCrumbs, fxaa, heldSwordPose, leavesFrame, mobFramePlayer, mofimFrame, playerLight, playerLightScratch, playerLightTarget, prevTime, refreshDprLimit, requestResolutionFullscreen, resolutionFullscreenPending, resolutionMessage, sheepFrame, sheepSkyLight, spawnZombies, swimFrame, syncFXAA, thirdPersonCrumbs, toggleThirdPerson, updateCaveAmbience, updateGrassWind, updateHand, updateHeldTorchLight, updatePlayerBody, updatePlayerVoxelLight, updateWaterfall, updateWorldClock, waterfallApplied, waterfallScanAt, waterfallState, waterfallTarget, windDirection, windState, zombieFrame,
};
