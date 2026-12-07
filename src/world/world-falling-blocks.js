import { COLLISION_EPSILON, collidesAABB, intersectsVoxel, canSweepAABB, hasAABBSupport, isPhysicsCellSolid } from '../player/player-physics.js';

export const LANDING_CLEAR=0, LANDING_STEP=1, LANDING_SIDE=2, LANDING_BURIED=3;

/** Resolve somente a célula recém-solidificada. A mutação de pos é a única
 * saída; sem THREE, relógio ou objetos temporários. Nunca altera Y para baixo. */
export function resolveFallingBlockEntityOverlap(world,bx,by,bz,pos,height,hx,hz=hx) {
    const x=pos.x,y=pos.y,z=pos.z;
    if(!intersectsVoxel(x,y,z,height,hx,hz,bx,by,bz))return LANDING_CLEAR;
    if(y>=by+.45&&
        !isPhysicsCellSolid(world,Math.floor(x),by+1,Math.floor(z))&&
        !isPhysicsCellSolid(world,Math.floor(x),by+2,Math.floor(z))&&
        !collidesAABB(world,x,by+1,z,height,hx,hz)&&
        canSweepAABB(world,x,y,z,'y',by+1-y,height,hx,hz)){
        pos.y=by+1;return LANDING_STEP;
    }
    const dx=x-bx-.5,dz=z-bz-.5,e=COLLISION_EPSILON;
    // Centro exato não escolhe um lado arbitrário: deixa o escape ao input/IA.
    const tx=dx>e?bx+1+hx-x+e:dx<-e?bx-hx-x-e:0;
    const tz=dz>e?bz+1+hz-z+e:dz<-e?bz-hz-z-e:0;
    const xFirst=tx!==0&&(tz===0||Math.abs(tx)<=Math.abs(tz));
    const supported=hasAABBSupport(world,x,y,z,hx,hz);
    for(let i=0;i<2;i++){
        const axis=(i===0?xFirst:!xFirst)?'x':'z',amount=axis==='x'?tx:tz;
        if(!amount)continue;
        const nx=x+(axis==='x'?amount:0),nz=z+(axis==='z'?amount:0);
        if(supported&&!hasAABBSupport(world,nx,y,nz,hx,hz))continue;
        if(collidesAABB(world,nx,y,nz,height,hx,hz)||
            !canSweepAABB(world,x,y,z,axis,amount,height,hx,hz))continue;
        pos.x=nx;pos.z=nz;return LANDING_SIDE;
    }
    return LANDING_BURIED;
}

// Física granular compartilhada: fila de desprendimento, queda varrida e assentamento.
export const MAX_FALLING_BLOCKS = 96;
export const FALLING_BLOCK_GRAVITY = 30;
export const TERMINAL_VELOCITY = -24;
export const WATER_TERMINAL_VELOCITY = -6;
export const GRAVITY_TICK_MS = 45;
export const GRAVITY_STARTS_PER_TICK = 2;
export const DETACH_MS = 60;
export const SETTLE_SECONDS = 0.105;

export function createFallingBlocksSystem({
    BLOCKS, ID, WORLD_HEIGHT, THREE = null, buildCubeGeo = null, material = null,
    playSound = () => {}, spawnDrop = () => {}, onLanded = () => {},
    onImpact = () => {}, onWaterEntry = () => {}, remesh = () => {},
    sampleLight = () => {}, now = () => performance.now(),
}) {
    const queue = [], queued = new Set(), falling = [], pool = [], geometries = new Map();
    const pendingVisual = new Set();
    const isGravityBlock = type => BLOCKS[type]?.hasGravity === true;
    const canFallThrough = type => type === 0 || BLOCKS[type]?.render === 'liquid';
    function isSolidSupport(type) {
        const b = BLOCKS[type];
        return !!b && b.solid !== false && (b.render === 'opaque' || b.render == null) && type !== ID.FURNACE && type !== ID.CHEST;
    }
    const isSupported = (world, x, y, z) => y > 0 && isSolidSupport(world.getBlock(x, y - 1, z));
    function scheduleGravityCheck(world, x, y, z, delay = DETACH_MS) {
        if (y < 0 || y >= WORLD_HEIGHT || !isGravityBlock(world.getBlock(x, y, z)) || isSupported(world, x, y, z)) return;
        const key = `${x},${y},${z}`;
        if (queued.has(key)) {
            // setBlock agenda a mesma célula; a cascata pode antecipar o prazo.
            const existing = queue.find(c => c.key === key);
            if (existing) existing.due = Math.min(existing.due, now() + delay);
            return;
        }
        queued.add(key);
        queue.push({ x, y, z, key, due: now() + delay });
    }
    function acquire(type) {
        if (!THREE || !buildCubeGeo) return null;
        let geo = geometries.get(type);
        if (!geo) { geo = buildCubeGeo(BLOCKS[type].tiles, 1); geometries.set(type, geo); }
        const mesh = pool.pop() ?? new THREE.Mesh(geo, material?.clone?.() ?? material);
        mesh.geometry = geo;
        mesh.visible=true;
        mesh.scale.set(1, 1, 1);
        mesh.rotation.set(0, 0, 0);
        return mesh;
    }
    function release(world, b) {
        pendingVisual.delete(b);
        b.waitingForMesh=false;
        if (b.mesh) { world.scene?.remove(b.mesh); pool.push(b.mesh); b.mesh = null; }
    }
    function startFall(world, cell) {
        const { x, y, z } = cell, type = world.getBlock(x, y, z);
        if (!isGravityBlock(type) || isSupported(world, x, y, z) || !world.setBlock(x, y, z, 0)) return false;
        const mesh = acquire(type);
        if (mesh) { mesh.position.set(x + 0.5, y + 0.5, z + 0.5); world.scene?.add(mesh); }
        const b = { x, z, type, originY: y, cellY: y, center: y + 0.5, vy: 0,
            age: 0, settle: 0, landing: false, wet: false, mesh };
        falling.push(b);
        // Se a origem ainda está na malha antiga, aguarda a troca antes de
        // mostrar ou mover a entidade. Sem worker/mesh, segue imediatamente.
        b.waitingForMesh=remesh(world,x,y,z,visible=>{
            b.waitingForMesh=false;
            if(b.mesh&&!b.committed)b.mesh.visible=visible!==false;
        })===true;
        if(b.waitingForMesh&&b.mesh)b.mesh.visible=false;
        scheduleGravityCheck(world, x, y + 1, z, GRAVITY_TICK_MS);
        return true;
    }
    function drop(world, b, y) {
        spawnDrop(b.x, Math.max(0, y), b.z, b.type);
        release(world, b);
    }
    function findSupportBelow(world, x, fromY, z) {
        for (let y = fromY - 1; y >= 0; y--) if (!canFallThrough(world.getBlock(x, y, z))) return y;
        return -1;
    }
    function commit(world, b, effects = true) {
        const y = b.cellY, target = world.getBlock(b.x, y, b.z);
        if (y < 0 || !canFallThrough(target) || !isSupported(world, b.x, y, b.z)
            || !world.setBlock(b.x, y, b.z, b.type)) { drop(world, b, y); return; }
        onLanded(world, b.x, y, b.z, b.type);
        if (effects && !b.landing) impact(world, b);
        b.committed=true;
        // A entidade pousada permanece até o voxel estático entrar na cena.
        // Um save pode assentar enquanto a origem ainda aguarda: nesse caso
        // a malha escondida nunca é revelada pelo callback antigo.
        const deferred=remesh(world,b.x,y,b.z,()=>release(world,b))===true;
        if(deferred&&b.mesh)pendingVisual.add(b);
        else release(world,b);
    }
    function impact(world, b) {
        const height = Math.max(0, b.originY - b.cellY);
        const strength = Math.min(1, Math.sqrt(height / 12));
        playSound(b.type === ID.SAND ? 'place-sand' : 'place-gravel',
            { gainScale: 0.45 + 0.55 * strength, rate: 1.1 - 0.25 * strength });
        onImpact(world, b.x, b.cellY, b.z, b.type, strength);
    }
    function draw(world, b) {
        const mesh = b.mesh;
        if (!mesh) return;
        if (b.landing) {
            const t = Math.min(1, b.settle / SETTLE_SECONDS);
            const sy = 1 - 0.12 * (1 - t) ** 2;
            mesh.scale.set(1 + (1 - sy) * 0.12, sy, 1 + (1 - sy) * 0.12);
            mesh.position.set(b.x + 0.5, b.cellY + sy / 2, b.z + 0.5);
            mesh.rotation.set(0, 0, 0);
        } else {
            const wobble = Math.sin(b.age * 18 + b.x * 1.7 + b.z) * 0.035 * Math.exp(-b.age * 0.8);
            mesh.rotation.set(wobble, 0, -wobble * 0.7);
            mesh.position.set(b.x + 0.5 + wobble * 0.25, b.center, b.z + 0.5);
        }
        sampleLight(world, b.x, Math.max(0, Math.min(WORLD_HEIGHT - 1, Math.floor(b.center))), b.z, mesh);
    }
    function advance(world, b, dt) {
        if(b.waitingForMesh)return false;
        b.age += dt;
        if (b.landing) {
            if (!canFallThrough(world.getBlock(b.x, b.cellY, b.z))) { drop(world, b, b.cellY); return true; }
            if (!isSupported(world, b.x, b.cellY, b.z)) { b.landing = false; b.settle = 0; b.vy = 0; b.mesh?.scale.set(1, 1, 1); }
            else { b.settle += dt; if (b.settle >= SETTLE_SECONDS) { commit(world, b); return true; } draw(world, b); return false; }
        }
        const wet = BLOCKS[world.getBlock(b.x, Math.floor(b.center - 0.49), b.z)]?.render === 'liquid';
        if (wet && !b.wet) onWaterEntry(world, b.x, b.center, b.z, b.type);
        b.wet = wet;
        const terminal = wet ? WATER_TERMINAL_VELOCITY : TERMINAL_VELOCITY;
        b.vy = wet ? terminal + (b.vy - terminal) * Math.exp(-5 * dt) : Math.max(terminal, b.vy - FALLING_BLOCK_GRAVITY * dt);
        let next = b.center + b.vy * dt;
        // Colisão varrida com a base do cubo, não com o centro: sem atravessar chão.
        let floor = -Infinity;
        for (const other of falling) {
            if (other === b || other.x !== b.x || other.z !== b.z || other.originY >= b.originY) continue;
            floor = Math.max(floor, other.center + 1);
        }
        for (let y = Math.floor(b.center - 0.5); y >= Math.floor(next - 0.5); y--) {
            if (y < 0) { if (next < 0.5 && floor < 0.5) { drop(world, b, 0); return true; } break; }
            if (!canFallThrough(world.getBlock(b.x, y, b.z))) {
                const target = y + 1;
                if (target + 0.5 < floor) break;
                b.cellY = target; b.center = target + 0.5; b.vy = 0;
                if (!isSupported(world, b.x, target, b.z) || !canFallThrough(world.getBlock(b.x, target, b.z))) {
                    drop(world, b, target); return true;
                }
                b.landing = true; b.settle = 0; impact(world, b); draw(world, b); return false;
            }
        }
        if (next < floor) { next = Math.min(b.center, floor); b.vy = 0; }
        b.center = next; b.cellY = Math.max(0, Math.floor(next - 0.5 + 1e-7));
        draw(world, b);
        return false;
    }
    function update(world, dt) {
        if (!(dt > 0)) return;
        const t = now();
        let starts = 0;
        for (let i = 0; i < queue.length && starts < GRAVITY_STARTS_PER_TICK && falling.length + pendingVisual.size < MAX_FALLING_BLOCKS;) {
            const c = queue[i];
            if (c.due > t) { i++; continue; }
            queue.splice(i, 1); queued.delete(c.key);
            if (startFall(world, c)) starts++;
        }
        // Mais antigos/baixos primeiro; subpassos mantêm a varredura estável.
        for (let remaining = Math.min(dt, 0.25); remaining > 1e-8;) {
            const step = Math.min(remaining, 1 / 60); remaining -= step;
            for (let i = 0; i < falling.length;) {
                if (advance(world, falling[i], step)) falling.splice(i, 1);
                else i++;
            }
        }
    }
    function settleForSave(world) {
        // Mantém ordem de baixo para cima por coluna; inclui a fila ainda estática.
        while (falling.length || queue.length) {
            falling.sort((a, b) => a.cellY - b.cellY);
            while (falling.length) {
                const b = falling.shift();
                b.cellY = findSupportBelow(world, b.x, Math.min(WORLD_HEIGHT, Math.floor(b.center + 0.5)), b.z) + 1;
                commit(world, b, false);
            }
            const c = queue.shift();
            if (c) { queued.delete(c.key); startFall(world, c); }
        }
    }
    function dispose(world) {
        for (const b of falling) release(world, b);
        for(const b of pendingVisual)release(world,b);
        falling.length = queue.length = 0; queued.clear();
        for (const mesh of pool) if (mesh.material !== material) mesh.material?.dispose?.();
        pool.length = 0;
        for (const geo of geometries.values()) geo.dispose();
        geometries.clear();
    }
    return { scheduleGravityCheck, update, settleForSave, dispose,
        get activeCount() { return falling.length; }, get pendingCount() { return queue.length; },
        canFallThrough, isSolidSupport, isSupported, findSupportBelow, _falling: falling };
}
