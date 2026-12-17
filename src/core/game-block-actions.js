// AÇÕES DE BLOCO: MIRA, MINERAÇÃO, COLOCAÇÃO E COMBATE
// Extraído de src/core/game.js na modularização do núcleo.
// Reúne o raycast (world-raycast.js), a seleção (world-block-selection.js), as
// rachaduras (world-block-crack.js), as partículas (world-break-particles.js),
// som/háptica/drops, a colocação de blocos e itens, a orientação
// (world-block-orientation.js), a queda (world-falling-blocks.js), baús,
// fornalhas, camas e portas.
import { DROP_APPLE_SCALE } from '../../world-apple-model.js';
import { bedCells, bedCellsFrom, bedColor, bedOtherCell, bedPart, bedTypeForPart, isBedBlock, supportsBed } from '../../world-bed.js';
import { itemRenderMode } from '../../world-block-icons.js';
import { materialSoundName } from '../../world-block-materials.js';
import { createSelectionGlow, selectionGlowAt, updateBlockSelection } from '../../world-block-selection.js';
import { updateCreatureVoxelLighting } from '../../world-creature-base.js';
import { DUST_COLOR } from '../../world-creature-dust.js';
import { attackReady } from '../../world-creature.js';
import { boxOverlapsXZ, woodDoorPart, woodDoorType } from '../../world-door.js';
import { displayFurnaceFuel, furnaceAnimationFrame, furnaceChunk, stepFurnace } from '../../world-furnace-rules.js';
import { furnaceDistance, furnaceSoundFor } from '../../world-furnace-sounds.js';
import { updateFurnaceAtlasFrames } from '../../world-textures.js';
import { floorDiv } from '../../world-grid.js';
import { startPunch } from '../../world-hand-animation.js';
import { creatureInReach } from '../../world-mob-hit.js';
import { raycastVoxels } from '../../world-raycast.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';
import { SHEEP_WOOL_ITEMS } from '../../world-sheep.js';
import { stepPitch } from '../../world-step-sounds.js';
import { canHarvest, getBreakTime } from '../../world-tool-rules.js';
import { fingerAimDirection } from '../../world-touch-aim.js';
import { alertZombieBySound } from '../entities/zombie-entity.js';
import { Inventory } from '../inventory/inventory-model.js';
import { beginSwordSwing } from '../player/player-sword-animation.js';
import { THIRD_PERSON_DISTANCE } from '../player/player-third-person.js';
import { createBlockCrack } from '../world/world-block-crack.js';
import { BLOCKS, ID, ITEMS } from '../world/world-catalog.js';
import { isSpeleothemExtension, isSpeleothemType, speleothemPartnerCell } from '../world/world-cave-speleothems.js';
import { PLAYER_RADIUS } from '../world/world-constants.js';
import { daylightForObjects, sampleVoxelLight } from '../world/world-lighting.js';
import { waterImmersionAt } from '../world/world-water.js';
import { addExhaustion, openInventory, renderInventory, touchNdc, touchRaycaster, updateHotbarUI } from './game-hud-input.js';
import {
    CONTACT_SHADOW_MAX, ITEM_SIZE, bedHoldsSpawn, blockCrack, breakParticles, cameraView, chat, chests,
    clearBedSpawn, currentHit, dead, fingerAimEnabled, furnaces, handAnim, haptic, intersectsPlayer, inventory,
    inventoryOpen, itemEntities, mining, miningAimDir, player, playing, publishLocalContainer, readObjectLight,
    readParticleHeldLight, resetMining, selectedSlot, setChestOpen, showToast, sleep, spawnItemEntity, swordSwing,
    tmpDir, touchAim, updateThirdPerson, setApplyingOnlineContainer, setBlockCrack, setCurrentHit, REACH,
    WaterSystem, audio, camera, creatureSystem, isCreative, online, onlineGuest, renderer, scene, setFurnaceDirty,
    sheepSystem, thirdCamera, touchBreakPointerId, worldSky, world, contactShadows, zombiePopulation, station,
    leftHeld, THREE, damageTool
} from './game-state.js';

const NO_FURNACES = new Map();

let furnaceAnimClock = 0;
let coalFireStartedAt = null;
let woodFireStartedAt = null;

function updateFurnaces(dt) {
    furnaceAnimClock += Math.max(0, Number.isFinite(dt) ? dt : 0);
    let anyCoalLit = false;
    let anyWoodLit = false;
    for (const [key, f] of furnaces) {
        const coords = furnaceChunk(f, key, CHUNK_SIZE);
        const chunk = coords ? world?.getChunk(coords.cx, coords.cz) : null;
        if (!chunk) continue;

        let changed = false, litChanged = false, smelted = false;
        let markedDirty = false;
        if (!onlineGuest) {
            ({ changed, litChanged, smelted } = stepFurnace(f, dt));
            if (changed && online?.host && station?.furnace === f && performance.now() >= nextFurnaceSyncAt) {
                nextFurnaceSyncAt = performance.now() + 250;
                publishLocalContainer('furnace', [...furnaces].find(([, value]) => value === f)?.[0]);
            }
            if (changed && station && station.furnace === f) setFurnaceDirty(true);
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
                markedDirty = true;
            }
        }
        const renderedFuel = displayFurnaceFuel(f);
        const lit = f.burn > 0;
        if (lit) {
            if (renderedFuel === 'wood') anyWoodLit = true;
            else anyCoalLit = true;
        }
        const visualKey = `${lit ? 1 : 0}:${renderedFuel || ''}`;
        if (f._renderedVisual === undefined) {
            f._renderedVisual = visualKey;
            if (visualKey !== '0:' && !markedDirty) world.markChunkDirty(chunk, 1);
        } else if (f._renderedVisual !== visualKey) {
            f._renderedVisual = visualKey;
            if (!markedDirty) world.markChunkDirty(chunk, 1);
        }
    }
    if (anyCoalLit) {
        if (coalFireStartedAt === null) coalFireStartedAt = furnaceAnimClock;
    } else {
        coalFireStartedAt = null;
    }
    if (anyWoodLit) {
        if (woodFireStartedAt === null) woodFireStartedAt = furnaceAnimClock;
    } else {
        woodFireStartedAt = null;
    }
    if ((anyCoalLit || anyWoodLit) && world?.atlas) {
        const coalFrame = anyCoalLit ? furnaceAnimationFrame(furnaceAnimClock, coalFireStartedAt) : 5;
        const woodFrame = anyWoodLit ? furnaceAnimationFrame(furnaceAnimClock, woodFireStartedAt) : 5;
        updateFurnaceAtlasFrames(world.atlas, coalFrame, woodFrame);
    }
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

let nextFurnaceSyncAt = 0;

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
    setApplyingOnlineContainer(true);
    try {
        container.inv.slots.splice(0, container.inv.slots.length,
            ...packet.slots.map(stack => stack ? { ...stack } : null));
        if (packet.type === 'furnace') {
            container.burn = packet.burn;
            container.burnMax = packet.burnMax;
            container.cook = packet.cook;
            setFurnaceDirty(true);
        }
        if (station && (packet.type === 'chest' && station.chest === container ||
            packet.type === 'furnace' && station.furnace === container)) renderInventory();
    } finally { setApplyingOnlineContainer(false); }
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
    if (type === 'crafting') { openInventory({ type, x: hit.x, y: hit.y, z: hit.z }); return; }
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

function otherBedHalf(x, y, z, type) {
    const part = bedPart(type);
    if (!part) return null;
    const { x: ox, z: oz } = bedOtherCell(x, z, part, world.getBlockFacing(x, y, z));
    return { x: ox, y, z: oz, part };
}

function bedCellsAt(x, y, z, type) {
    const part = bedPart(type);
    if (!part) return null;
    const { foot, head } = bedCellsFrom(x, z, part, world.getBlockFacing(x, y, z));
    return [foot, head].map(cell => ({ x: cell.x, y, z: cell.z }));
}

function bedPair(x, y, z, type) {
    if (!isBedBlock(type)) return null;
    return bedCellsAt(x, y, z, type);
}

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

const pendingDropPickups = new Set();

const _pickupCenter = new THREE.Vector3();

const _pickupRay = new THREE.Vector3();

function removeItemEntity(i) {
    if (itemEntities[i].dropId) pendingDropPickups.delete(itemEntities[i].dropId);
    scene.remove(itemEntities[i].mesh);
    itemEntities.splice(i, 1);
}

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

function createCrackAssets() {
    setBlockCrack(createBlockCrack({
        THREE,
        getScene: () => scene,
        readLight: (x, y, z, out) => sampleVoxelLight(x, y, z, readObjectLight, out),
        daylight: () => daylightForObjects(worldSky.day),
        blockFacing: (x, y, z) => world.getBlockFacing(x, y, z),
        speleothemRoll: (x, y, z, type) => speleothemRollForCrack(x, y, z, type),
    }));
}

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

let lastAttackAt = -Infinity;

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

const MOB_HIT_BLOCK_SLACK = 0.75;

function mobHitPuff(entity, count = 6) {
    if (!entity) return;
    const color = entity.woolMaterial?.color?.getHex?.() ?? DUST_COLOR;
    const y = (Number.isFinite(entity.visualY) ? entity.visualY : entity.y)
        + (Number.isFinite(entity.bodyOffset) ? entity.bodyOffset : 0.45);
    breakParticles.spawn(entity.x, y, entity.z, null, { color, count, spread: 0.35, speed: 0.65 });
}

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

function updateCrackVisual(dt) {
    if (!blockCrack) return;
    const miningNow = leftHeld && mining.active && mining.progress > 0
        && !inventoryOpen && !chat.open && !dead && !sleep.active && playing();
    if (!miningNow) blockCrack.clear();
    blockCrack.update(dt);
}

const targetRayHit={x:0,y:0,z:0,nx:0,ny:0,nz:0,type:0,dist:0};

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

const selectionGlow = createSelectionGlow();

const selectionLightSample = { sky: 0, block: 0 };

const creatureAim = new THREE.Vector3();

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
        setCurrentHit(raycastVoxels(camera.position, touchAim.dir, REACH, WORLD_RAYCAST_ACCESS,targetRayHit));
    } else {
        camera.getWorldDirection(tmpDir);
        setCurrentHit(raycastVoxels(camera.position, tmpDir, REACH, WORLD_RAYCAST_ACCESS,targetRayHit));
        miningAimDir.copy(tmpDir);
    }
    const showTarget = !fingerAimEnabled() || touchAim.on || touchBreakPointerId !== null;
    const target = showTarget ? currentHit : null;
    updateBlockSelection(selectionCenter, target);
    updateSelectionGlow(target);
}

function updateSelectionGlow(hit) {
    if (!hit) { selectionGlow.value = 0; return; }
    sampleVoxelLight(hit.x + hit.nx + 0.5, hit.y + hit.ny + 0.5, hit.z + hit.nz + 0.5,
        readObjectLight, selectionLightSample);
    selectionGlow.value = selectionGlowAt(selectionLightSample, worldSky.day,
        readParticleHeldLight(), hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
}

export {
    MOB_HIT_BLOCK_SLACK, NO_FURNACES, WORLD_RAYCAST_ACCESS, addShadowTarget, applyOnlineContainer, attackAim, bedCellFree, bedCellsAt, bedPair, breakBlock, chunkVisibleForMeshing, createCrackAssets, creatureAim, doorWouldHitPlayer, dropSelectedItem, lastAttackAt, lightWorldObject, meshChunkBox, meshFrustum, meshViewProjection, mobHitPuff, nextFurnaceSyncAt, openStation, otherBedHalf, otherDoorHalf, pendingDropPickups, placeBed, placeWoodDoor, removeItemEntity, sampledObjectLight, selectionCenter, selectionGlow, selectionLightSample, shadowTargetCount, shadowTargets, speleothemRollForCrack, spillChest, spillFurnace, strikeCreature, targetRayHit, toggleWoodDoor, updateContactShadows, updateCrackVisual, updateCreatureLightsFromVoxels, updateFurnaces, updateItemEntities, updateMining, updateSelectionGlow, updateTarget, zombieAttackAim, zombieAttackStates,
};
