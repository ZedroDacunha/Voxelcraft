// Física de deslocamento do jogador: colisão AABB contra voxels e os
// deslocamentos que respeitam essa colisão.
//
// O que mora aqui é só geometria: nada de Three, nada de áudio, nada de estado
// global. O mundo entra por parâmetro (`world`) e o corpo do jogador entra como
// `pos` + `height`. Assim a parte que mais erra — encostar exatamente na
// superfície do bloco, deslizar em vez de travar, sair de dentro de uma porta —
// pode ser testada sem navegador.

import { boxOverlapsXZ, woodDoorPart } from '../../world-door.js';
import { bedCollisionBox, bedPart } from '../../world-bed.js';
import { BLOCKS, BlockCatalog } from '../../world-catalog.js';

/** Raio horizontal do corpo do jogador (o voxel tem lado 1). */
export const PLAYER_RADIUS = 0.3;
/** Folga usada nas bordas da AABB: evita "colar" no bloco vizinho por arredondamento. */
export const COLLISION_EPSILON = 1e-4;
/** Maior passo por subdivisão: nada anda mais de 1/4 de bloco por vez. */
export const MAX_MOVE_STEP = 0.25;
/** Iterações da bisseção ao encostar: 6 deixa o erro em ~1/64 do passo. */
export const MOVE_REFINE_STEPS = 6;
/** Quanto abaixo dos pés se procura o chão ao testar apoio (agachado). */
export const SUPPORT_PROBE = 0.05;
/** Pontos do corpo checados em busca de chão: os quatro cantos e o centro. */
export const SUPPORT_POINTS = [[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 0]];

// Um save antigo pode ter o corpo dentro do painel de uma porta que passou a
// colidir (ou sob areia que caiu). Em vez de nascer preso, procura o ponto
// livre mais próximo: mesmo bloco, depois um bloco acima, com deslocamentos
// laterais suficientes para sair do painel fino.
export const UNSTICK_OFFSETS = [
    [0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45],
    [0.45, 0.45], [-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45],
];

/**
 * O corpo do jogador em (x, y, z) — pés em `y`, altura `height` — encosta em
 * algum bloco sólido?
 *
 * A porta é o caso especial: ela colide só com o painel, aberta ou fechada. O
 * painel aberto é `solid: false` para não tapar o vão, então ele precisa ser
 * tratado antes do teste de solidez.
 */
export function collidesInWorld(world, x, y, z, height, radius = PLAYER_RADIUS) {
    return collidesAABB(world, x, y, z, height, radius, radius);
}

export function isPhysicsCellSolid(world, x, y, z, type = world.getBlock(x, y, z)) {
    if (world.isSolidForPhysics) return world.isSolidForPhysics(x, y, z, type);
    return y < 0 || (type !== 0 && Boolean(type) && (BLOCKS[type]?.solid ?? true));
}

export function collidesAABB(world, x, y, z, height, halfX, halfZ) {
    const e = COLLISION_EPSILON;
    const x0 = Math.floor(x - halfX + e), x1 = Math.floor(x + halfX - e);
    const y0 = Math.floor(y + e),          y1 = Math.floor(y + height - e);
    const z0 = Math.floor(z - halfZ + e), z1 = Math.floor(z + halfZ - e);
    const pMinX = x - halfX, pMaxX = x + halfX;
    const pMinZ = z - halfZ, pMaxZ = z + halfZ;
    for (let bx = x0; bx <= x1; bx++)
        for (let by = y0; by <= y1; by++)
            for (let bz = z0; bz <= z1; bz++) {
                const type = world.getBlock(bx, by, bz);
                if (woodDoorPart(type)) {
                    const box = world.doorCollisionBox?.(bx, by, bz, type);
                    if (box && boxOverlapsXZ(box, pMinX, pMaxX, pMinZ, pMaxZ)) return true;
                    continue;
                }
                // A cama ocupa o voxel inteiro no plano, mas só 9/16 na altura:
                // dá para subir nela e não dá para atravessá-la de pé no chão.
                if (bedPart(type)) {
                    const box = bedCollisionBox();
                    const overlaps = boxOverlapsXZ({
                        minX: bx + box.minX, maxX: bx + box.maxX,
                        minZ: bz + box.minZ, maxZ: bz + box.maxZ,
                    }, pMinX, pMaxX, pMinZ, pMaxZ);
                    if (overlaps && y < by + box.maxY - e && y + height > by + e) return true;
                    continue;
                }
                if (!isPhysicsCellSolid(world, bx, by, bz, type)) continue;
                return true;
            }
    return false;
}


/** Interseção estrita; contato com a face não é penetração. */
export function intersectsVoxel(x,y,z,height,hx,hz,bx,by,bz) {
    const e=COLLISION_EPSILON;
    return x+hx>bx+e&&x-hx<bx+1-e&&y+height>by+e&&y<by+1-e&&z+hz>bz+e&&z-hz<bz+1-e;
}

function axisDepth(axis,x,y,z,height,hx,hz,bx,by,bz) {
    // Distância mínima até separar a AABB neste eixo, não volume de
    // interseção (volume fica constante quando o corpo cabe dentro do voxel).
    if(axis==='x')return Math.min(x+hx-bx,bx+1-x+hx);
    if(axis==='z')return Math.min(z+hz-bz,bz+1-z+hz);
    return Math.min(y+height-by,by+1-y);
}

/** Exceção monotônica para corpo que JÁ começou sobreposto. Nenhuma célula
 * nova pode ser invadida, nenhuma sobreposição pode aumentar e pelo menos
 * uma deve diminuir. Nunca libera descida de dentro de um sólido. */
export function canEscapeOverlap(world,x,y,z,nx,ny,nz,height,hx,hz,axis) {
    if(ny<y||!collidesAABB(world,x,y,z,height,hx,hz))return false;
    if(!collidesAABB(world,nx,ny,nz,height,hx,hz))return true;
    const e=COLLISION_EPSILON;
    let reduced=false;
    for(let bx=Math.floor(Math.min(x,nx)-hx+e);bx<=Math.floor(Math.max(x,nx)+hx-e);bx++)
        for(let by=Math.floor(Math.min(y,ny)+e);by<=Math.floor(Math.max(y,ny)+height-e);by++)
            for(let bz=Math.floor(Math.min(z,nz)-hz+e);bz<=Math.floor(Math.max(z,nz)+hz-e);bz++){
                const type=world.getBlock(bx,by,bz);
                const special=woodDoorPart(type)||bedPart(type);
                if(!special&&!isPhysicsCellSolid(world,bx,by,bz,type))continue;
                const before=intersectsVoxel(x,y,z,height,hx,hz,bx,by,bz);
                const after=intersectsVoxel(nx,ny,nz,height,hx,hz,bx,by,bz);
                if(!after){if(before&&!special)reduced=true;continue;}
                // Painéis/camas são formas especiais: nunca use a exceção
                // de cubo inteiro para entrar neles. O caminho normal vale.
                if(special||!before)return false;
                const oldDepth=axisDepth(axis,x,y,z,height,hx,hz,bx,by,bz);
                const newDepth=axisDepth(axis,nx,ny,nz,height,hx,hz,bx,by,bz);
                if(newDepth>oldDepth+1e-9)return false;
                if(newDepth<oldDepth-1e-9)reduced=true;
            }
    return reduced;
}

/** Verifica todo o vetor de translação por subpassos, inclusive quando a
 * posição final seria livre atrás de uma parede intermediária. */
export function canSweepAABB(world,x,y,z,axis,amount,height,hx,hz) {
    if(amount===0)return true;
    const steps=Math.max(1,Math.ceil(Math.abs(amount)/MAX_MOVE_STEP)),step=amount/steps;
    for(let i=0;i<steps;i++){
        const nx=x+(axis==='x'?step:0),ny=y+(axis==='y'?step:0),nz=z+(axis==='z'?step:0);
        if(collidesAABB(world,nx,ny,nz,height,hx,hz)&&
            !canEscapeOverlap(world,x,y,z,nx,ny,nz,height,hx,hz,axis))return false;
        if(ny<y&&collidesAABB(world,x,y,z,height,hx,hz))return false;
        x=nx;y=ny;z=nz;
    }
    return true;
}

/** Apoio de qualquer ponto da base, sem vetores temporários. */
export function hasAABBSupport(world,x,y,z,hx,hz) {
    const e=COLLISION_EPSILON,by=Math.floor(y-SUPPORT_PROBE);
    for(let bx=Math.floor(x-hx+e);bx<=Math.floor(x+hx-e);bx++)
        for(let bz=Math.floor(z-hz+e);bz<=Math.floor(z+hz-e);bz++)
            if(isPhysicsCellSolid(world,bx,by,bz))return true;
    return false;
}

/** Criaturas sem teclado escolhem uma direção cardinal determinística.
 * Nunca saltam para uma célula distante nem entram em nova parede. */
export function stepOutOfOverlap(world,pos,height,hx,hz,amount) {
    const step=Math.min(MAX_MOVE_STEP,Math.max(0,amount));
    if(!step||!collidesAABB(world,pos.x,pos.y,pos.z,height,hx,hz))return false;
    const supported=hasAABBSupport(world,pos.x,pos.y,pos.z,hx,hz);
    for(let i=0;i<4;i++){
        const nx=pos.x+(i===0?step:i===1?-step:0);
        const nz=pos.z+(i===2?step:i===3?-step:0);
        if(supported&&!hasAABBSupport(world,nx,pos.y,nz,hx,hz))continue;
        if(canEscapeOverlap(world,pos.x,pos.y,pos.z,nx,pos.y,nz,height,hx,hz,i<2?'x':'z')){
            pos.x=nx;pos.z=nz;return true;
        }
    }
    return false;
}

export const SUFFOCATION_INTERVAL=0.85;
export const SUFFOCATION_DAMAGE=1;

/** Cabeça/olhos dentro de voxel opaco completo, não água, folhas ou cama. */
export function getSuffocatingBlockId(world,x,y,z) {
    const bx=Math.floor(x),by=Math.floor(y),bz=Math.floor(z);
    const type=world.getBlock(bx,by,bz);
    return BlockCatalog.isOpaque(type)&&BLOCKS[type]?.solid!==false&&
        isPhysicsCellSolid(world,bx,by,bz,type)?type:null;
}
export function isHeadSuffocating(world,x,y,z) {
    return getSuffocatingBlockId(world,x,y,z)!==null;
}

/** Timer por entidade; um quadro longo jamais causa uma rajada de dano. */
export function advanceSuffocation(entity,dt,inside) {
    if(!inside){entity.suffocationTimer=0;return 0;}
    if(!(dt>0)||!Number.isFinite(dt))return 0;
    const elapsed=(entity.suffocationTimer||0)+dt;
    if(elapsed+1e-9<SUFFOCATION_INTERVAL){entity.suffocationTimer=elapsed;return 0;}
    entity.suffocationTimer=Math.max(0,elapsed-SUFFOCATION_INTERVAL)%SUFFOCATION_INTERVAL;
    return SUFFOCATION_DAMAGE;
}

/**
 * Tem chão embaixo do corpo? Olha os quatro cantos da base e o centro um fio
 * abaixo dos pés: basta um ponto apoiado para o corpo não cair, então dá para
 * espiar a beirada meio para fora — mas nunca sair andando pelo vazio.
 */
export function hasGroundSupport(world, pos, height, radius = PLAYER_RADIUS) {
    const edge = radius - COLLISION_EPSILON;
    const by = Math.floor(pos.y - SUPPORT_PROBE);
    for (const [sx, sz] of SUPPORT_POINTS) {
        const bx = Math.floor(pos.x + sx * edge);
        const bz = Math.floor(pos.z + sz * edge);
        const type = world.getBlock(bx, by, bz);
        if (world.isSolidForPhysics(bx, by, bz, type)) return true;
    }
    return false;
}

/**
 * Move `pos[axis]` em `amount`, sem atravessar bloco, em passos de no máximo
 * `MAX_MOVE_STEP`. Devolve `true` se o movimento foi barrado.
 *
 * `keepOnGround` (só faz sentido em x/z) barra o passo que deixaria o corpo sem
 * chão embaixo — é o que impede de cair da beirada agachado. A parada é
 * refinada por bisseção igual à da parede, senão sobraria até um quarto de
 * bloco de folga antes da borda.
 */
export function movePlayerAxis(world, pos, axis, amount, height, radius = PLAYER_RADIUS, { keepOnGround = false } = {}) {
    if (amount === 0) return false;
    const guard = keepOnGround && axis !== 'y';
    const steps = Math.max(1, Math.ceil(Math.abs(amount) / MAX_MOVE_STEP));
    const step = amount / steps;
    for (let i = 0; i < steps; i++) {
        const from = pos[axis],ox=pos.x,oy=pos.y,oz=pos.z;
        pos[axis] = from + step;
        const destinationBlocked=collidesInWorld(world,pos.x,pos.y,pos.z,height,radius);
        const descending=axis==='y'&&step<0;
        if(descending&&collidesInWorld(world,ox,oy,oz,height,radius)){
            pos[axis]=from;return true;
        }
        if(destinationBlocked&&canEscapeOverlap(world,ox,oy,oz,pos.x,pos.y,pos.z,height,radius,radius,axis)&&
            (!guard||hasGroundSupport(world,pos,height,radius)))continue;
        if (!destinationBlocked) {
            if (!guard || hasGroundSupport(world, pos, height, radius)) continue;
            // Andou para fora do chão: volta até a última posição apoiada.
            let safe = from, beyond = pos[axis];
            for (let k = 0; k < MOVE_REFINE_STEPS; k++) {
                const mid = (safe + beyond) / 2;
                pos[axis] = mid;
                if (hasGroundSupport(world, pos, height, radius)
                    && !collidesInWorld(world, pos.x, pos.y, pos.z, height, radius)) safe = mid;
                else beyond = mid;
            }
            pos[axis] = safe;
            return true;
        }
        // Encostou em algo: aproxima o máximo possível da superfície em vez de
        // voltar para a borda do voxel. Blocos comuns param no mesmo ponto de
        // antes; a porta fina deixa o jogador encostar no painel.
        let free = from, blocked = pos[axis];
        for (let k = 0; k < MOVE_REFINE_STEPS; k++) {
            const mid = (free + blocked) / 2;
            pos[axis] = mid;
            if (collidesInWorld(world, pos.x, pos.y, pos.z, height, radius)&&
                !canEscapeOverlap(world,ox,oy,oz,pos.x,pos.y,pos.z,height,radius,radius,axis)) blocked = mid;
            else if(guard&&!hasGroundSupport(world,pos,height,radius))blocked=mid;
            else free = mid;
        }
        pos[axis] = free;
        return true;
    }
    return false;
}

/**
 * Tira o corpo de dentro de um bloco, se possível: mesmo lugar, depois um e dois
 * blocos acima, tentando os deslocamentos laterais de `UNSTICK_OFFSETS` em cada
 * altura. Devolve `true` se achou um ponto livre (e move `pos` para lá).
 */
export function unstickInWorld(world, pos, height, radius = PLAYER_RADIUS) {
    if (!collidesInWorld(world, pos.x, pos.y, pos.z, height, radius)) return false;
    for (let dy = 0; dy <= 2; dy++)
        for (const [dx, dz] of UNSTICK_OFFSETS) {
            const x = pos.x + dx, y = pos.y + dy, z = pos.z + dz;
            if (!collidesInWorld(world, x, y, z, height, radius)) {
                pos.set ? pos.set(x, y, z) : Object.assign(pos, { x, y, z });
                return true;
            }
        }
    return false;
}

/** O corpo do jogador ocupa (parcialmente) a célula (bx, by, bz)? */
export function playerIntersectsBlock(pos, height, bx, by, bz, radius = PLAYER_RADIUS) {
    return (pos.x - radius < bx + 1 && pos.x + radius > bx) &&
           (pos.y < by + 1 && pos.y + height > by) &&
           (pos.z - radius < bz + 1 && pos.z + radius > bz);
}
