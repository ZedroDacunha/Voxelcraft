// SESSÃO DO MUNDO: CHUNKS, SAVE, ONLINE E FÍSICA
// Extraído de src/core/game.js na modularização do núcleo.
// Reúne a classe World (load/unload de chunks, fila de chunks sujos via
// world-mesher-pool.js, orçamento de upload GPU), o autosave e a serialização
// (world-save-manager.js), a ponte WebRTC (world-online.js), a física do jogador
// e a dormida.
import { bedOtherCell, bedPart, isBedBlock, supportsBed } from '../../world-bed.js';
import { materialSoundName } from '../../world-block-materials.js';
import { BlockFacingStore, isHorizontalFacing } from '../../world-block-orientation.js';
import { configureBlockSelection } from '../../world-block-selection.js';
import { woodDoorCollision, woodDoorPart } from '../../world-door.js';
import { FurnaceSmokeSystem } from '../../world-furnace-effects.js';
import { displayFurnaceFuel } from '../../world-furnace-rules.js';
import { advanceGait, createGait, gaitPose } from '../../world-gait.js';
import { chunkKey, floorDiv, idx } from '../../world-grid.js';
import { buildLightRegions, propagateBlockLightSpectrum, rebuildLocalBlockLight } from '../../world-light-region.js';
import { configureTorchFlicker, updateWorldLightingEffects } from '../../world-lighting-effects.js';
import { CACTUS_CONTACT_SHADOW_SIZE, CONTACT_SHADOW_OFFSET } from '../../world-contact-shadows.js';
import { hash2 } from '../../world-math.js';
import { updateChunkGeometry } from '../../world-mesh-buffers.js';
import { createWorldSaveLoader } from '../../world-save-loader.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';
import { bedRespawnPoint, canSleepAt, DAWN_TIME, sleepPhaseAt } from '../../world-sleep.js';
import { STEP_MAX_MOVED, stepDistanceThisFrame, stepPitch } from '../../world-step-sounds.js';
import { createTerrainWorkerSource } from '../../world-terrain-worker.js';
import { TerrainGenerator } from '../../world-terrain.js';
import { createWaterAudioState, waterSoundFor } from '../../world-water-sounds.js';
import { Inventory } from '../inventory/inventory-model.js';
import { canJumpFrom, createJumpState, updateJumpWindow } from '../player/player-jump.js';
import { advanceLocomotion, createLocomotion, groundCameraPose, smoothPlayerEyeHeight } from '../player/player-locomotion.js';
import { createPlayerModel } from '../player/player-model.js';
import { collidesInWorld, movePlayerAxis, unstickInWorld } from '../player/player-physics.js';
import { createSwimState } from '../player/player-swim-animation.js';
import { BLOCKS, CAVE_MUSHROOM_LIGHT, ID, isGravityBlock } from '../world/world-catalog.js';
import { attachSpeleothemDaylight, createCaveFeatureAssets, updateSpeleothemLighting } from '../world/world-cave-features-render.js';
import { createDesertFeatureAssets, createDesertFeatureGeometry } from '../world/world-desert-render.js';
import { advanceCactusContact, isDesertFeatureBlock, supportsCactus, supportsCactusContactShadow } from '../world/world-desert.js';
import { glowMushroomPlacement, glowMushroomVariantOfBlock, isCaveFeatureBlock, isGlowMushroom, supportsGlowMushroom } from '../world/world-cave-features.js';
import { averageSpeleothemLight, isSpeleothemExtension, packInstanceLight, speleothemBatchKey, speleothemCellWeights, speleothemGrowthDirection, speleothemPartnerCell, speleothemRollFromRun, speleothemRunBounds } from '../world/world-cave-speleothems.js';
import { ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX, CROUCH_SPEED, EYE_CROUCH, EYE_STAND, FRAME_BUDGET_MS, GRAVITY, H_CROUCH, H_STAND, JUMP_SPEED, PLAYER_RADIUS, SPRINT_MIN_HUNGER, SPRINT_SPEED, WALK_SPEED } from '../world/world-constants.js';
import { createFallingBlocksSystem, LANDING_CLEAR, LANDING_STEP, resolveFallingBlockEntityOverlap } from '../world/world-falling-blocks.js';
import { getBlockLightEmission, isLightTransparentDecoration, readRgbLightCell, rebuildSkyLightColumn, syncChunkRgbLighting, voxelOcclusionWeight } from '../world/world-lighting.js';
import { getWorkerCoordinator } from './worker-coordinator.js';
import { createMesherPool } from '../world/world-mesher-pool.js';
import { configureGrassWindShader, configureSandConnection, configureWaterShader } from '../world/world-mesher-render.js';
import { buildChunkMeshBuffers, createDirtyMeshSelector, createMeshFrameBudget, extractChunkMeshSnapshot, markChunkDirty, MAX_MESH_UPLOADS_PER_FRAME, MESH_UPLOAD_BUDGET_MS, sandConnectionMaskAt } from '../world/world-mesher.js';
import { createPlacedTorches } from '../world/world-placed-torches.js';
import { suffocationTextures } from './game-suffocation-feedback.js';
import { applyOnlineContainer, bedPair, chunkVisibleForMeshing, pendingDropPickups, removeItemEntity, selectionCenter, selectionGlow, spillChest, spillFurnace } from './game-block-actions.js';
import { LIE_PITCH, LOOK_SENSITIVITY, LOOK_SPEED, MAX_EVENT_DELTA, addExhaustion, chatNow, clearSuffocationFeedback, closeInventory, playFootsteps, takeDamage, updateHotbarUI } from './game-hud-input.js';
import {
    MAX_PITCH, applyLook, bedHoldsSpawn, bedSpawn, breakParticles, cameraView, cancelEating, chat, chests,
    clearBedSpawn, dead, furnaces, haptic, hunger, inventory, inventoryOpen, isCrouching, isSprinting,
    itemEntities, jumpHeld, moveBackward, moveForward, moveLeft, moveRight, onlineContainerPacket,
    onlineDropSequence, player, resetInputFlags, saveGame, saveManager, setChestOpen, showToast, sleep, sleepEl,
    spawnItemEntity, swimStrokeLocked, syncPauseMenu, touchActive, updateSky, urlParams, wantToCrouch, worldClock,
    setIsCrouching, setSwimStrokeLocked, setCameraGaitRoll, setTouchActive, setOnlineDropSequence, ACTIVE_WORLD,
    GAME_SETTINGS, RENDER_DISTANCE, SEED, WaterSystem, audio, buildCubeGeo, camera, controls, creatureSystem,
    isCreative, online, onlineGuest, openChests, sheepSystem, worldSky, TERRAIN_CONFIG, world, creativeFlight,
    zombiePopulation, THREE, createAtlasTexture, scene, look
} from './game-state.js';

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
        // Representação canônica RGB (4 bits por canal), sincronizada ao fim
        // de cada reconstrução de luz.
        this.blockLightRgb = new Uint16Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
        this.maxY = 0;
        this.tallGrassCount = 0;
        this.caveFeatureCount = 0;
        this.desertFeatureCount = 0;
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
        // O coordenador decide o orçamento (e aceita `?workers=N`); o pool só
        // obedece. Sem `worker-coordinator`, `mesherPoolSize` faria a mesma
        // conta — por isso as duas funções são comparadas em teste.
        const workers = getWorkerCoordinator({
            cores: globalThis.navigator?.hardwareConcurrency,
            override: urlParams.get('workers') ?? urlParams.get('mesherWorkers'),
        });
        this.meshQueue=createMesherPool({
            // `size` fica de fora de propósito: quem manda é o orçamento do
            // coordenador, que já absorveu o `?workers=`.
            cores:workers.budget.cores,
            coordinator:workers,
            staggered:true,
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
        this.atlas = atlas;
        suffocationTextures.bake(atlas.image);
        this.material = new THREE.MeshLambertMaterial({ map: atlas });
        // Decoração subterrânea (estalactites, estalagmites e cogumelos). Uma
        // geometria de espira — a estalactite é a mesma malha girada 180° — e uma
        // geometria por cor de chapéu, todas no atlas do terreno. Entra no
        // `InstancedBlockManager`: um draw call por tipo, swap-and-pop na quebra.
        this.caveFeatureAssets = createCaveFeatureAssets(THREE, atlas, {
            mushroomLight: CAVE_MUSHROOM_LIGHT,
        });
        this.desertFeatureAssets = createDesertFeatureAssets(THREE, atlas);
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
        // Por último: os dois encadeiam o que já existe (seleção, tocha, luz
        // RGB, oclusão, neblina) em vez de substituir. O recortado ganha o
        // balanço do capim; a superfície da água ganha a ondulação e o fluxo do
        // atlas. Ambos só escrevem nos uniforms `uTime`/`uWindStrength` por
        // quadro — ver `updateEnvironmentUniforms`.
        configureGrassWindShader(this.cutoutMaterial);
        configureWaterShader(THREE, this.water.surfaceMaterial, { atlas });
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
            return getBlockLightEmission(type, { burning: furnaces.get(`${x},${y},${z}`)?.burn > 0 });
        }
        return getBlockLightEmission(type);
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
        // Publica a representação canônica Uint16 para mesher, entidades e
        // partículas depois que nível e matiz foram reconciliados.
        for (const part of blockLightRegion) syncChunkRgbLighting(part);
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
                (type===0||BLOCKS[type]?.solid===false||isLightTransparentDecoration(BLOCKS[type])?1:0),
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
        for (const c of changed) if (c) syncChunkRgbLighting(c);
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
            if (type !== 0 && block?.solid !== false && type !== ID.LEAVES && !WaterSystem.isBlock(type)
                && !isLightTransparentDecoration(block)) return;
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
            if (isCaveFeatureBlock(oldType, ID)) chunk.caveFeatureCount = (chunk.caveFeatureCount ?? 0) - 1;
            if (isDesertFeatureBlock(type, ID)) chunk.desertFeatureCount = (chunk.desertFeatureCount ?? 0) + 1;
            if (isDesertFeatureBlock(oldType, ID)) chunk.desertFeatureCount = (chunk.desertFeatureCount ?? 0) - 1;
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
        chunk.desertFeatureCount = 0;
        for (let i = 0; i < chunk.data.length; i++) {
            const counted = chunk.data[i];
            if (counted === ID.TALL_GRASS) chunk.tallGrassCount++;
            else if (isCaveFeatureBlock(counted, ID)) chunk.caveFeatureCount++;
            if (isDesertFeatureBlock(counted, ID)) chunk.desertFeatureCount++;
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
            getFurnaceFuel:(x,y,z)=>displayFurnaceFuel(furnaces.get(`${x},${y},${z}`)),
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
        const desertFeatures = chunk.desertFeatureCount ?? 0;
        if (chunk.tallGrassCount === 0 && caveFeatures === 0 && desertFeatures === 0 && !previous?.length) return;
        for (const { type, id } of previous ?? []) {
            this.decorations.removeInstance(type, id);
        }

        const instanceIds = [];
        const batchX = floorDiv(chunk.cx, 4), batchZ = floorDiv(chunk.cz, 4);
        const ox = chunk.cx * CHUNK_SIZE, oz = chunk.cz * CHUNK_SIZE;
        const scanTop = chunk.tallGrassCount === 0 && caveFeatures === 0 && desertFeatures === 0 ? -1 : chunk.maxY;
        for (let y = 0; y <= scanTop; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const cellType = chunk.data[idx(lx, y, lz)];
                    const wx = ox + lx, wz = oz + lz;
                    if (cellType === ID.CACTUS) {
                        const support = y > 0 ? chunk.data[idx(lx, y - 1, lz)] : 0;
                        if (!supportsCactus(support, ID)) {
                            this.setBlock(wx, y, wz, 0);
                            continue;
                        }
                        // Uma coluna inteira vira uma malha só; as células de cima
                        // continuam no save/colisão, mas não duplicam o modelo.
                        if (support !== ID.CACTUS) {
                            let height = 1;
                            while (y + height < WORLD_HEIGHT
                                && chunk.data[idx(lx, y + height, lz)] === ID.CACTUS) height++;
                            const geometryHeight = Math.min(32, height);
                            const geometry = this.desertFeatureAssets.geometries.cactus.get(geometryHeight)
                                ?? createDesertFeatureGeometry({ THREE, feature: 'cactus', height: geometryHeight });
                            const batch = `desert-cactus-${height}@${batchX},${batchZ}`;
                            if (!this.decorations.hasType(batch)) {
                                this.decorations.registerType(batch, geometry,
                                    this.desertFeatureAssets.materials.vegetation, { maxCapacity: 256 });
                            }
                            // A geometria é sólida para física, mas a luz vem das
                            // faces expostas: laterais médias mais o topo verdadeiro.
                            const cactusLight = { x: wx, y, z: wz, height };
                            const lightProbeChunks = new Set();
                            const contactLight = this.cactusContactLightScratch ??= [0, 0];
                            const light = this.cactusSurfaceLight(chunk, cactusLight, lightProbeChunks,
                                this.decorationLightScratch ??= [0, 0, 1], contactLight);
                            const rotation = hash2(wx, wz, this.seed + 27221) * Math.PI * 2;
                            const scale = height > geometryHeight ? [1, height / geometryHeight, 1] : 1;
                            const id = this.decorations.addInstance(batch, [wx + 0.5, y, wz + 0.5],
                                [0, rotation, 0], scale, light);
                            const cactusEntry = { type: batch, id, cactusLight, lightProbeChunks };
                            const shadowAssets = this.desertFeatureAssets.contactShadow;
                            if (shadowAssets && supportsCactusContactShadow(support, BLOCKS, ID)) {
                                const shadowBatch = `desert-cactus-contact-shadow@${batchX},${batchZ}`;
                                if (!this.decorations.hasType(shadowBatch)) {
                                    this.decorations.registerType(shadowBatch, shadowAssets.geometry,
                                        shadowAssets.material, { maxCapacity: 256 });
                                }
                                const strength = Math.max(contactLight[0], contactLight[1]) / 15;
                                const shadowColor = this.cactusShadowColorScratch ??= [0, 0, 0];
                                shadowColor[0] = shadowColor[1] = shadowColor[2] = strength;
                                const shadowId = this.decorations.addInstance(shadowBatch,
                                    [wx + 0.5, y + CONTACT_SHADOW_OFFSET, wz + 0.5], null,
                                    [CACTUS_CONTACT_SHADOW_SIZE, CACTUS_CONTACT_SHADOW_SIZE, 1], shadowColor);
                                cactusEntry.cactusShadowType = shadowBatch;
                                cactusEntry.cactusShadowId = shadowId;
                                instanceIds.push({ type: shadowBatch, id: shadowId });
                            }
                            instanceIds.push(cactusEntry);
                        }
                        continue;
                    }
                    if (cellType === ID.DRY_BUSH) {
                        const support = y > 0 ? chunk.data[idx(lx, y - 1, lz)] : 0;
                        if (support !== ID.SAND && support !== ID.SANDSTONE) {
                            this.setBlock(wx, y, wz, 0);
                            continue;
                        }
                        const batch = `desert-dry-bush@${batchX},${batchZ}`;
                        if (!this.decorations.hasType(batch)) {
                            this.decorations.registerType(batch, this.desertFeatureAssets.geometries.dryBush,
                                this.desertFeatureAssets.materials.vegetation, { maxCapacity: 256 });
                        }
                        const cell = idx(lx, y, lz);
                        const rotation = hash2(wz, wx, this.seed + 27223) * Math.PI * 2;
                        const scale = 0.78 + hash2(wx, wz, this.seed + 27227) * 0.32;
                        const light = packInstanceLight(chunk.skyLight?.[cell] ?? 0,
                            chunk.blockLight?.[cell] ?? 0, this.decorationLightScratch ??= [0, 0, 1]);
                        const id = this.decorations.addInstance(batch, [wx + 0.5, y, wz + 0.5],
                            [0, rotation, 0], scale, light);
                        instanceIds.push({ type: batch, id, lightCells: [cell] });
                        continue;
                    }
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
            const aparencia = glowMushroomPlacement(wx, y, wz, seed, variant);
            const budGeometry = aparencia.bud ? assets.geometries.mushroomBud?.[variant] : null;
            const batch = `cave-mushroom-${variant}${budGeometry ? 'b' : ''}@${batchX},${batchZ}`;
            if (!this.decorations.hasType(batch)) {
                this.decorations.registerType(batch, budGeometry ?? assets.geometries.mushroom[variant],
                    assets.materials.mushroom[variant], { maxCapacity: 256 });
            }
            const id = this.decorations.addInstance(batch, [wx + 0.5 + aparencia.dx, y, wz + 0.5 + aparencia.dz],
                [0, aparencia.rotation, 0], aparencia.scale, lightOf([cell]));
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
     * Luz do cacto pelas células expostas, nunca pelas células sólidas que ele
     * ocupa. Laterais são promediadas por altura; a amostra do topo verdadeiro
     * é mantida separada para não diluí-la pela coluna. `contactOut`, quando
     * pedido, recebe a luz lateral da base para modular a sombra de contato.
     *
     * `dependencies` guarda chunks vizinhos consultados. Se a luz na outra face
     * da divisa mudar, `refreshDecorationLight` encontra e atualiza esta instância.
     */
    cactusSurfaceLight(chunk, cactus, dependencies, out = this.decorationLightScratch ??= [0, 0, 1], contactOut = null) {
        dependencies?.clear();
        if (contactOut) contactOut[0] = contactOut[1] = 0;
        const directions = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
        const height = Math.max(1, Math.floor(Number(cactus.height) || 1));
        let sideSkySum = 0, sideBlockSum = 0, topSky = 0, topBlock = 0;
        let layerSky = 0, layerBlock = 0;
        const sample = (x, y, z) => {
            if (y < 0 || y >= WORLD_HEIGHT) return;
            const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
            if (cx !== chunk.cx || cz !== chunk.cz) dependencies?.add(chunkKey(cx, cz));
            const owner = cx === chunk.cx && cz === chunk.cz ? chunk : this.getChunk(cx, cz);
            if (!owner) return;
            const cell = idx(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE);
            layerSky = Math.max(layerSky, owner.skyLight?.[cell] ?? 0);
            layerBlock = Math.max(layerBlock, owner.blockLight?.[cell] ?? 0);
        };
        for (let dy = 0; dy < height; dy++) {
            layerSky = 0;
            layerBlock = 0;
            for (const [dx, dz] of directions) {
                sample(cactus.x + dx, cactus.y + dy, cactus.z + dz);
            }
            if (dy === 0 && contactOut) {
                contactOut[0] = layerSky;
                contactOut[1] = layerBlock;
            }
            sideSkySum += layerSky;
            sideBlockSum += layerBlock;
            if (dy === height - 1) {
                // A face superior recebe a célula acima, sem fazê-la votar como
                // mais um segmento lateral nem dividir seu nível pela altura.
                layerSky = 0;
                layerBlock = 0;
                sample(cactus.x, cactus.y + height, cactus.z);
                topSky = layerSky;
                topBlock = layerBlock;
            }
        }
        return packInstanceLight(
            Math.max(sideSkySum / height, topSky),
            Math.max(sideBlockSum / height, topBlock),
            out,
        );
    }

    /**
     * Reilumina as decorações de um chunk **no lugar** sempre que céu ou luz de
     * bloco mudam. Não remove nem recria instâncias: só atualiza três floats.
     *
     * Capim e cogumelo leem a célula que ocupam; o cacto, que é sólido, lê as
     * faces de ar ao redor; espeleotemas refazem a média de canto ponderada. Se
     * uma sonda do cacto cruza a divisa, a decoração do chunk vizinho também é
     * atualizada quando a luz muda deste lado.
     */
    refreshDecorationLight(chunk) {
        if (!this.decorations) return 0;
        const key = chunkKey(chunk.cx, chunk.cz);
        const entries = this.decorationsByChunk.get(key);
        const scratch = this.decorationLightScratch ??= [0, 0, 1];
        const contactLight = this.cactusContactLightScratch ??= [0, 0];
        const contactColor = this.cactusShadowColorScratch ??= [0, 0, 0];
        let updated = 0;
        const refreshEntry = (owner, entry) => {
            if (entry.cactusLight) {
                this.cactusSurfaceLight(owner, entry.cactusLight, entry.lightProbeChunks, scratch,
                    entry.cactusShadowId === undefined ? null : contactLight);
            } else if (entry.lightLevels?.length) {
                this.speleothemLightFor(owner, entry.wx, entry.wz,
                    entry.lightLevels, entry.lightWeights, scratch);
            } else {
                const cells = entry.lightCells;
                if (!cells?.length) return;
                let sky = 0, block = 0;
                for (const index of cells) {
                    const cellSky = owner.skyLight?.[index] ?? 0;
                    const cellBlock = owner.blockLight?.[index] ?? 0;
                    if (cellSky > sky) sky = cellSky;
                    if (cellBlock > block) block = cellBlock;
                }
                packInstanceLight(sky, block, scratch);
            }
            if (this.decorations.updateInstanceColor(entry.type, entry.id, scratch)) updated++;
            if (entry.cactusShadowId !== undefined) {
                const strength = Math.max(contactLight[0], contactLight[1]) / 15;
                contactColor[0] = contactColor[1] = contactColor[2] = strength;
                this.decorations.updateInstanceColor(entry.cactusShadowType, entry.cactusShadowId, contactColor);
            }
        };
        for (const entry of entries ?? []) refreshEntry(chunk, entry);

        // O caso é raro (cactos na borda), mas não dependa de a propagação
        // escrever dentro do voxel sólido: o lado iluminado pode estar no chunk
        // adjacente, sem qualquer diferença nas células do chunk dono do cacto.
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            if (!dx && !dz) continue;
            const owner = this.getChunk(chunk.cx + dx, chunk.cz + dz);
            if (!owner) continue;
            const neighbors = this.decorationsByChunk.get(chunkKey(owner.cx, owner.cz));
            for (const entry of neighbors ?? []) {
                if (entry.lightProbeChunks?.has(key)) refreshEntry(owner, entry);
            }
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
            // A mesma leitura canônica das entidades e partículas também alimenta
            // as formações: o pacote Uint16 acompanha a matiz sem duplicar a conta.
            readRgbLightCell(owner, index, sample);
            sample.occlusion = voxelOcclusionWeight(BLOCKS[owner.data[index]]);
            if(sample.hue){sample.tint.r=sample.hue[0];sample.tint.g=sample.hue[1];sample.tint.b=sample.hue[2];sample.tint.strength=sample.hueStrength;}
            else sample.tint.strength=0;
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
                        // A sonda de um cacto pode ter lido luz diretamente do
                        // chunk que acabou de sair, sem alteração no voxel sólido.
                        this.refreshDecorationLight(neighbor);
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

const gait = createGait();
const worldGaitPoseScratch = { phase: 0, amplitude: 0, bobY: 0, sway: 0, roll: 0, handX: 0, handY: 0 };

const locomotion = createLocomotion();

let locomotionRig;

const swimState = createSwimState();

const cameraRight = new THREE.Vector3();

const jumpState = createJumpState();

const waterAudio = createWaterAudioState();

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

const cactusContactState = { remaining: 0, separation: 0, touching: false };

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
        setIsCrouching(true);
        player.height = H_CROUCH;
    } else if (!wantsCrouch && isCrouching && !collides(p.x, p.y, p.z, H_STAND)) {
        setIsCrouching(false);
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
            setSwimStrokeLocked(true);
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

    const cactusDamage = advanceCactusContact(cactusContactState, world, p, player.height, dt, {
        cactusId: ID.CACTUS, radius: PLAYER_RADIUS,
    });
    if (cactusDamage) takeDamage(cactusDamage, 'cactus');

    // Com o apoio do quadro já resolvido, a janela do pulo tardio é recarregada
    // (no chão), fechada (pulou / nadando) ou escorrida (no ar).
    updateJumpWindow(jumpState, { dt, onGround: player.onGround, jumped: jumpedNow, inWater });

    // A passada anda primeiro: o balanço deste quadro é o mesmo que decide se o
    // passo soa agora.
    const passos = updateGait(dt, inWater);

    const targetEye = isCrouching ? EYE_CROUCH : EYE_STAND;
    player.eye = smoothPlayerEyeHeight(player.eye, targetEye, dt);
    const gaitNow = gaitPose(gait, worldGaitPoseScratch);
    const pose = cameraView === 'first' && !inWater
        ? groundCameraPose(locomotion, gaitNow.phase, gaitNow.amplitude)
        : gaitNow;
    setCameraGaitRoll(pose.roll);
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

const footPos = { x: null, z: null };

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

const loadGame = createWorldSaveLoader({
    saveManager,
    world: ACTIVE_WORLD,
    getHref: () => window.location.href,
    replaceUrl: url => window.history.replaceState(window.history.state, '', url),
    confirmReset: message => window.confirm(message),
    onError: error => console.warn('Reset de save bloqueado para proteger o mundo:', error),
});

function setBedSpawn(cell) {
    bedSpawn.x = cell.x; bedSpawn.y = cell.y; bedSpawn.z = cell.z;
    bedSpawn.valid = true;
}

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

function pauseTouchPlay() {
    if (!touchActive) return;
    setTouchActive(false);
    resetInputFlags();
    syncPauseMenu();
    saveGame(true);
}

function setWorldLoadProgress(status) {
    const percent = Math.min(100, Math.floor(status.meshed / status.total * 100));
    document.getElementById('world-loading-title').textContent = `Gerando mundo... ${percent}%`;
    document.getElementById('world-loading-fill').style.width = `${percent}%`;
    document.getElementById('world-loading-detail').textContent = `Preparando as áreas próximas: ${status.meshed} de ${status.total}. O restante continua carregando durante o jogo.`;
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
            setTouchActive(false);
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
            // O setter não devolve o valor: incrementa primeiro, usa a variável.
            setOnlineDropSequence(onlineDropSequence + 1);
            const dropId = `${SEED}:${onlineDropSequence}`;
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
                    if (left > 0) { setOnlineDropSequence(onlineDropSequence + 1);
                    online.send({ kind: 'drop:spawn', dropId: `request:${SEED}:${onlineDropSequence}`,
                        itemId: entity.id, count: left, damage: entity.damage, x: entity.pos.x, y: entity.pos.y, z: entity.pos.z,
                        vx: 0, vy: 1, vz: 0 }); }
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
                if (packet.rain !== undefined) world.rain.weather.follow(packet.rain, packet.storm);
            }
        }
    });
}

function updateOnlinePlay(now, dt) {
    if (!online.connected) return;
    if (now >= nextPoseAt) {
        nextPoseAt = now + 100;
        // `storm` vai junto da chuva: o convidado precisa saber que a frente é
        // tempestade, não só que está chovendo forte. Anfitrião antigo não manda
        // o campo e o convidado cai na chuva comum (`follow` trata isso).
        online.send({ kind: 'pose', x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: look.yaw,
            clock: worldClock.time, rain: world.rain.weather.intensity, storm: world.rain.weather.stormIntensity });
    }
    if (!peerPose) return;
    const body = peerAvatar.root;
    body.position.lerp(peerPose, 1 - Math.exp(-18 * dt));
    body.rotation.y = peerPose.yaw + Math.PI;
}

// Escritas vindas de fora: o binding mora aqui e o setter é a porta.
export function setLocomotionRig(valor) { locomotionRig = valor; }

export {
    Chunk, World, cameraRight, collides, dropBedWhenUnsupported, finishSleep, footPos, gait, jumpState, loadGame, locomotion, locomotionRig, moveAxis, moveAxisOptions, nextPoseAt, onLookMove, pauseTouchPlay, peerAvatar, peerPose, setBedSpawn, setWorldLoadProgress, showWorldLoadError, startOnlinePlay, swimState, trySleep, unstickPlayer, updateGait, updateOnlinePlay, updatePhysics, updateSleep, wakeUpAtDawn, waterAudio,
};
