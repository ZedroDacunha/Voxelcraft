import { collidesAABB, stepOutOfOverlap, isHeadSuffocating, advanceSuffocation } from '../player/player-physics.js';
import { beginAiSensorFrame, tryConsumeSensorBudget, isLosCacheValid } from './ai-sensor-budget.js';
// Sistema de zumbis — integração com o jogo.
//
// A **lógica do zumbi** (modelo 3D, deteção/visão, perseguição, navegação,
// combate) vive em `world-zombie-*.js` (modelo, visibilidade, spawn, test); este
// módulo concentra a **ligação com o jogo**:
//
// - `createZombieVisibilitySystem`: o `canSee` que o zumbi usa para enxergar o
//   jogador (linha de visada contra o mundo, com o revision do mundo);
// - `createZombiePopulation`: a população de zumbis, com os callbacks de
//   criação/remoção e a lógica de onde cada um pode nascer (suporte de bloco,
//   cavernas, água, distância e luz);
// - `updateZombiePopulation`: o passo de cada zumbi no laço de quadros (visão,
//   mira, atualização do estado e box de colisão com o jogador).
//
// O estado mutável do jogo (mundo, jogador, parâmetros da URL, revision) entra
// por getters/parâmetros, então não há dependência circular com `game.js`.

import { createZombieModel } from '../../world-zombie-model.js';
import { createZombieTest } from '../../world-zombie-test.js';
import { createZombiePopulation, zombieSpawnAllowed, zombieFullBlockSupport } from '../../world-zombie-spawn.js';
import { createZombieVisibility } from '../../world-zombie-visibility.js';
import { WOOD_DOOR_THICKNESS } from '../../world-door.js';
import { createZombieAI, alertZombieBySound, callZombieHorde, visualRange, withinZombieVision,
    rememberPlayer, losePlayer, resetZombieGoal, flankGoal, findZombieShade, investigateDamage } from './zombie-ai.js';
export { alertZombieBySound };

/**
 * Cria o sistema de visibilidade dos zumbis (o `canSee` e o vector-scratch da
 * mira dos olhos).
 *
 * @param {object} deps
 * @param {object} deps.THREE
 * @param {object} deps.world
 * @returns {{ eyeTarget: object, canSee: Function }}
 */
export function createZombieVisibilitySystem({ THREE, world }) {
    const eyeTarget = new THREE.Vector3();
    const canSee = createZombieVisibility(THREE, {
        getBlock: (x, y, z) => world.getBlock(x, y, z),
        isIgnoredBlock: (type, x, y, z) => !world.isSolidForPhysics(x, y, z, type),
    });
    return { eyeTarget, canSee };
}

/**
 * Cria a população de zumbis (com os callbacks de criação/remoção e a lógica
 * de spawn). Retorna o objeto de população, já pronto para `.update()`.
 *
 * @param {object} deps
 * @param {object} deps.THREE
 * @param {object} deps.scene
 * @param {object} deps.world
 * @param {object} deps.ID
 * @param {object} deps.BLOCKS
 * @param {number} deps.CHUNK_SIZE
 * @param {number} deps.WORLD_HEIGHT
 * @param {Function} deps.floorDiv
 * @param {Function} deps.idx
 * @param {object} deps.WaterSystem
 * @param {Function} deps.collidesInWorld
 * @param {Function} deps.takeDamage
 * @returns {object} população de zumbis
 */
export function createZombiePopulationSystem({
    THREE, scene, world, ID, BLOCKS, CHUNK_SIZE, WORLD_HEIGHT,
    floorDiv, idx, WaterSystem, collidesInWorld, takeDamage,
    onGroan=null,onDoorKnock=null,
}) {
    let nextId=1;
    function skyAt(x,y,z) {
        const bx=Math.floor(x),by=Math.floor(y),bz=Math.floor(z);
        if(by>=WORLD_HEIGHT)return 15;
        if(by<0)return 0;
        const chunk=world.getChunk(floorDiv(bx,CHUNK_SIZE),floorDiv(bz,CHUNK_SIZE));
        return chunk?.skyLight?.[idx(bx-chunk.cx*CHUNK_SIZE,by,bz-chunk.cz*CHUNK_SIZE)]??15;
    }
    function waterAt(x,y,z) {
        return WaterSystem.isBlock(world.getBlock(Math.floor(x),Math.floor(y),Math.floor(z)));
    }
    function isShade(x,y,z) {
        return waterAt(x,y,z)||skyAt(x,y+1.55,z)<12;
    }
    function isSun(x,y,z,day) {
        return day>.55&&!waterAt(x,y,z)&&skyAt(x,y+1.55,z)>=14;
    }
    function closedDoor(x,y,z) {
        const type=world.getBlock(x,y,z);
        return type===ID.WOOD_DOOR_BOTTOM||type===ID.WOOD_DOOR_TOP;
    }
    function doorAhead(state,ai) {
        const dx=ai.goalX-state.x,dz=ai.goalZ-state.z,len=Math.hypot(dx,dz);
        if(len<.05)return false;
        for(let i=1;i<=4;i++) {
            const x=state.x+dx/len*i*.3,z=state.z+dz/len*i*.3;
            if(canOccupy(x,state.y,z))continue;
            const by=Math.floor(state.y);
            // O raio do corpo pode tocar o painel antes de o centro entrar
            // no voxel. Verifica apenas células tocadas pelo corpo à frente.
            for(let bx=Math.floor(x-.3);bx<=Math.floor(x+.3);bx++)
                for(let bz=Math.floor(z-.3);bz<=Math.floor(z+.3);bz++)
                    for(let h=0;h<=1;h++)if(closedDoor(bx,by+h,bz)) {
                        ai.door.x=bx;ai.door.y=by+h-(world.getBlock(bx,by+h,bz)===ID.WOOD_DOOR_TOP?1:0);ai.door.z=bz;
                        return true;
                    }
            return false;
        }
        return false;
    }
    const canOccupy = (x, y, z) => {
        for(let dx=-.3;dx<=.3;dx+=.6)for(let dz=-.3;dz<=.3;dz+=.6) {
            if (!world.getChunk(floorDiv(Math.floor(x + dx), CHUNK_SIZE), floorDiv(Math.floor(z + dz), CHUNK_SIZE))) return false;
        }
        return !collidesInWorld(world, x, y, z, 1.8, 0.3);
    };
    const canStand = (x, y, z) => {
        for(let dx=-.29;dx<=.29;dx+=.58)for(let dz=-.29;dz<=.29;dz+=.58) {
            const bx = Math.floor(x + dx), bz = Math.floor(z + dz), by = Math.floor(y - 0.05);
            if (!world.getChunk(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE))) return false;
            const id = world.getBlock(bx, by, bz);
            if (!zombieFullBlockSupport(id, BLOCKS)||id===ID.LAVA||BLOCKS[id]?.hazard==='lava') return false;
        }
        return canOccupy(x, y, z);
    };

    const population = createZombiePopulation({
        createZombie: position => {
            const model = createZombieModel(THREE);
            scene.add(model.root);
            let zombie;
            const ai=createZombieAI(nextId++);
            zombie=createZombieTest({model,position,canStand,canOccupy,
                handleBurial:(s,dt)=>{
                    const head=isHeadSuffocating(world,s.x,s.y+1.55,s.z);
                    if(!s.granularAffected&&!head){s.suffocationTimer=0;return 0;}
                    if(!collidesAABB(world,s.x,s.y,s.z,1.8,.3,.3)){s.suffocationTimer=0;return 0;}
                    stepOutOfOverlap(world,s,1.8,.3,.3,dt*1.5);
                    const damage=advanceSuffocation(s,dt,isHeadSuffocating(world,s.x,s.y+1.55,s.z));
                    return damage?3:1;
                },
                onHit:damage=>takeDamage(damage,'mob'),
                onHurt:(state,from)=>{
                    ai.losUntil=0;ai.losVisible=false;
                    investigateDamage(zombie,from.x,from.y??state.y,from.z);
                    callZombieHorde(population,zombie,from.x,from.y??state.y,from.z);
                },
                onDeathComplete:()=>population.remove(zombie)});
            zombie.ai=ai;ai.frame.tactical=ai;zombie.model=model;
            zombie.state.aiMode=ai.mode;zombie.state.burning=false;
            // Uma malha temporária por mob dá um pulso de impacto na porta
            // estática do chunk. Não altera blocos, malha ou colisão.
            const impact=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),
                new THREE.MeshBasicMaterial({color:0xc09665,transparent:true,opacity:0,depthWrite:false}));
            impact.visible=false;scene.add(impact);zombie.doorImpact=impact;
            return zombie;
        },
        removeZombie: zombie => {
            scene.remove(zombie.model.root);zombie.model.dispose();
            const impact=zombie.doorImpact;scene.remove(impact);impact.geometry.dispose();impact.material.dispose();
        },
        spawnCandidate: ({ x, z, player: p, day, random }) => {
            const bx = Math.floor(x), bz = Math.floor(z);
            const chunk = world.getChunk(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE));
            if (!chunk || world.lightDirty.has(chunk)) return null;
            // Amostra várias alturas perto do jogador e a superfície, permitindo cavernas.
            const heights = [world.generator.heightAt(bx, bz) + 1];
            for (let i = 0; i < 12; i++) heights.push(Math.floor(p.y) + Math.floor(random() * 33) - 16);
            for (const y of heights) {
                if (y < 1 || y + 2 >= WORLD_HEIGHT) continue;
                const block = world.getBlock(bx, y, bz), above = world.getBlock(bx, y + 1, bz);
                if (WaterSystem.isBlock(block) || WaterSystem.isBlock(above)) continue;
                const index = idx(bx - chunk.cx * CHUNK_SIZE, y, bz - chunk.cz * CHUNK_SIZE);
                const safe = canStand(x, y, z);
                if (zombieSpawnAllowed({ distance: Math.hypot(x-p.x, y-p.y, z-p.z),
                    blockLight: chunk.blockLight[index], skyLight: chunk.skyLight[index], day, safe, lightReady: true })) return { x, y, z };
            }
            return null;
        },
    });
    population.onGroan=onGroan;population.spawnOptions={spawn:true};
    population.canStand=canStand;population.isShade=isShade;population.isSun=isSun;population.doorAhead=doorAhead;
    population.knockDoor=(zombie)=>{
        const ai=zombie.ai,d=ai.door,impact=zombie.doorImpact;
        const facing=world.getBlockFacing(d.x,d.y,d.z);
        const eastWest=facing==='east'||facing==='west';
        ai.impactX=d.x+.5;ai.impactZ=d.z+.5;ai.impactAxis=eastWest?0:2;
        impact.position.set(ai.impactX,d.y+1,ai.impactZ);
        impact.scale.set(eastWest?WOOD_DOOR_THICKNESS+.025:1.025,1.96,
            eastWest?1.025:WOOD_DOOR_THICKNESS+.025);
        ai.doorPhase=0;onDoorKnock?.(d.x+.5,d.y+1,d.z+.5);
    };
    return population;
}

/**
 * Atualiza a população de zumbis no laço de quadros: a visão do jogador, a
 * mira e o passo de cada zumbi.
 *
 * @param {object} deps
 * @param {object} deps.zombiePopulation  população (pode ser null)
 * @param {object} deps.eyeTarget         vector-scratch da mira
 * @param {Function} deps.canSee          visibilidade dos zumbis
 * @param {object} deps.player
 * @param {number} deps.now
 * @param {number} deps.sightRevision     revision do mundo (visada)
 * @param {boolean} deps.dead
 * @param {boolean} deps.creative
 * @param {number} deps.PLAYER_RADIUS
 * @param {number} dt
 * @param {number} day                    fase do dia
 * @param {boolean} spawn                 permitir nascer
 */
export function updateZombiePopulation({
    zombiePopulation:pop,eyeTarget,canSee,player,now,sightRevision,
    dead,creative,PLAYER_RADIUS,crouching=false,running=false,torch=false,light=15,sheep=null,
},dt,day,spawn) {
    beginAiSensorFrame(Math.floor(now));
    if(!pop)return;
    pop.spawnOptions.spawn=spawn;pop.update(dt,player.pos,day,pop.spawnOptions);
    const target=eyeTarget.set(player.pos.x,player.pos.y+player.eye,player.pos.z);
    const eligible=!dead&&!creative;
    const range=visualRange(crouching,light,torch,running);
    let count=0;
    // Primeiro percepções, depois decisões: horda e flanqueamento independem
    // da ordem de atualização. LOS real nunca é substituída pela memória.
    for(const zombie of pop.entities) {
        const s=zombie.state,a=zombie.ai;
        if(!a)continue;
        const inCone=eligible&&!s.dying&&!s.jump&&!s.knock&&withinZombieVision(s,target.x,target.y,target.z,range);
        const cacheValid=isLosCacheValid(now,a.losUntil,a.losRevision,sightRevision,
            a.losX,a.losY,a.losZ,target.x,target.y,target.z,
            a.losFromX,a.losFromY,a.losFromZ,s.x,s.y,s.z);
        if(!inCone)a.visible=false;
        else if(cacheValid)a.visible=a.losVisible;
        else if(tryConsumeSensorBudget('normal','los')) {
            a.visible=canSee(zombie,target,now,sightRevision);
            a.losVisible=a.visible;a.losX=target.x;a.losY=target.y;a.losZ=target.z;
            a.losRevision=sightRevision;a.losFromX=s.x;a.losFromY=s.y;a.losFromZ=s.z;a.losUntil=now+210;
        } else a.visible=false;
        if(a.visible)count++;
    }
    if(eligible&&running) {
        // O evento só é avaliado em intervalos por entidade; não usa áudio
        // como dependência nem gera um evento por quadro de corrida.
        for(const zombie of pop.entities) {
            const s=zombie.state,a=zombie.ai;
            if(!a||s.dying||a.visible||s.time<a.nextRun)continue;
            a.nextRun=s.time+.8;
            if(Math.hypot(s.x-player.pos.x,s.y-player.pos.y,s.z-player.pos.z)<7) {
                alertZombieBySound(pop,player.pos.x,player.pos.y,player.pos.z,'run');break;
            }
        }
    }
    for(let i=pop.entities.length-1;i>=0;i--) {
        const zombie=pop.entities[i],s=zombie.state,a=zombie.ai;
        if(!a)continue;
        const at=s.time,frame=a.frame;
        a.knocking=false;
        if(!s.dying) {
            const closeTarget=a.visible&&Math.hypot(target.x-s.x,target.z-s.z)<5;
            const keepShelter=day>.55&&a.mode==='seekingShade'&&!closeTarget;
            if(a.visible&&!keepShelter) {
                const newly=!a.seen||a.mode!=='chasing';
                rememberPlayer(a,target.x,target.y,target.z,at);
                if(newly)callZombieHorde(pop,zombie,target.x,target.y,target.z);
                flankGoal(a,s,target.x,target.z,count);
            } else if(!keepShelter) {
                if(!eligible&&(a.source==='seen'||a.source==='horde'||a.source==='sound'))resetZombieGoal(a);
                else losePlayer(a,s,at);
            }
            a.burning=pop.isSun(s.x,s.y,s.z,day);s.burning=a.burning;
            if(a.burning&&at>=a.nextBurn){a.nextBurn=at+1.25;zombie.hit(1);}
            if(at>=a.nextScan&&!s.dying) {
                a.nextScan=at+.30+(a.id%7)*.025;
                if(a.mode==='seekingShade'&&day<=.55)resetZombieGoal(a);
                if(a.burning&&!closeTarget&&at>=a.nextShadeScan) {
                    a.nextShadeScan=at+.65+(a.id%8)*.035;
                    if((a.mode!=='seekingShade'||!a.move)&&tryConsumeSensorBudget('normal','volume')&&
                        findZombieShade(a,s,pop.canStand,pop.isShade))a.until=at+25;
                } else if(day>.55&&a.mode==='seekingShade'&&pop.isShade(s.x,s.y,s.z)) {
                    a.move=false;
                }
                if(a.mode==='seekingShade'&&a.move&&at>=a.until)resetZombieGoal(a);
                if(!a.visible&&day<.25&&Math.hypot(s.x-player.pos.x,s.z-player.pos.z)>10) {
                    if(a.mode==='hunting'&&(!a.prey||a.prey.dying))resetZombieGoal(a);
                    if(a.mode==='patrolling'&&at>=a.nextHunt) {
                        a.nextHunt=at+4+(a.id%5)*.5;
                        let best=null,bestD=100;
                        if(sheep&&(a.id*17+Math.floor(at/4)*13)%5<3)for(const e of sheep) {
                            if(e.dying||e.health<=0||Math.abs(e.y-s.y)>3)continue;
                            const d=(e.x-s.x)**2+(e.z-s.z)**2;
                            if(d>=bestD)continue;
                            if(!withinZombieVision(s,e.x,e.y+.65,e.z,10)||!tryConsumeSensorBudget('normal','los'))continue;
                            eyeTarget.set(e.x,e.y+.65,e.z);
                            if(!canSee(zombie,eyeTarget,now,sightRevision))continue;
                            best=e;bestD=d;
                        }
                        eyeTarget.set(player.pos.x,player.pos.y+player.eye,player.pos.z);
                        if(best){a.prey=best;a.mode='hunting';a.source='sheep';a.until=at+12;}
                    }
                    if(a.mode==='hunting') {
                        const e=a.prey;
                        if(!e||e.dying||at>=a.until||Math.hypot(e.x-s.x,e.z-s.z)>12)resetZombieGoal(a);
                        else {a.goalX=e.x;a.goalY=e.y;a.goalZ=e.z;a.move=Math.hypot(e.x-s.x,e.z-s.z)>.9;}
                    }
                } else if(a.mode==='hunting')resetZombieGoal(a);
            }
            if(a.mode==='seekingShade'&&pop.isShade(s.x,s.y,s.z))a.move=false;
            if(a.mode==='chasing'||a.mode==='investigating'&&(a.source==='seen'||a.source==='horde'||a.source==='sound')) {
                if(pop.doorAhead(s,a)) {
                    a.knocking=true;
                    if(at>=a.nextDoor){a.nextDoor=at+1.1;pop.knockDoor(zombie);}
                }
            }
            if(a.doorPhase>=0) {
                a.doorPhase+=dt;
                const impact=zombie.doorImpact;
                impact.visible=a.doorPhase<.22;
                const strength=Math.max(0,1-a.doorPhase/.22);
                impact.material.opacity=impact.visible?.28*strength:0;
                const shake=Math.sin(a.doorPhase*85)*.055*strength;
                impact.position.x=a.impactX+(a.impactAxis===0?shake:0);
                impact.position.z=a.impactZ+(a.impactAxis===2?shake:0);
                if(!impact.visible)a.doorPhase=-1;
            }
        }
        s.aiMode=a.mode;
        frame.x=target.x;frame.y=target.y;frame.z=target.z;
        // Sombra tem prioridade sobre perseguição distante em exposição solar.
        frame.hasLineOfSight=a.visible&&a.mode==='chasing';
        frame.creative=creative;frame.dead=dead;
        frame.box.min.x=player.pos.x-PLAYER_RADIUS;frame.box.min.y=player.pos.y;frame.box.min.z=player.pos.z-PLAYER_RADIUS;
        frame.box.max.x=player.pos.x+PLAYER_RADIUS;frame.box.max.y=player.pos.y+player.height;frame.box.max.z=player.pos.z+PLAYER_RADIUS;
        zombie.update(dt,frame);
    }
}
