// Percepção e decisões locais. Nenhum vetor/array criado durante uma sondagem.
export const AI_SCAN_MIN = .45;
export const AI_SCAN_MAX = .65;
export const AI_PREDATOR_SCAN_MIN = .25;
export const AI_PREDATOR_SCAN_MAX = .35;
export const AI_SEPARATION = 1.4;
export const AI_LEADER_DISTANCE = 18;
export const AI_PREDATOR_RADIUS = 9;
export const AI_NIGHT = .25;
export const AI_RAIN = .3;
export function createSheepAI(id, at) {
    return { nextScan: at + (id % 11) * .053, nextPredatorScan: at + (id % 7) * .041, mode: '', goalX: 0, goalZ: 0, sharedGoalX: 0, sharedGoalZ: 0, sharedMode: '', sharedUntil: 0,
        deadline: 0, fleeAt: Infinity, threat: { x: 0, z: 0 }, alarmUntil: 0,
        recentlyGrazedCoords: new Int32Array(18), memoryCount: 0, memoryNext: 0,
        steer: 0, steerUntil: 0, steerTargetX: NaN, steerTargetZ: NaN,
        steerFleeing: false, detourHeading: NaN, night: false, rain: false, panic: false };
}
export function rememberGrazed(ai, x, y, z) {
    const i=ai.memoryNext*3, a=ai.recentlyGrazedCoords;
    a[i]=x; a[i+1]=y; a[i+2]=z;
    ai.memoryNext=(ai.memoryNext+1)%6; ai.memoryCount=Math.min(6,ai.memoryCount+1);
}
export function wasGrazed(ai,x,y,z) {
    const a=ai.recentlyGrazedCoords;
    for(let i=0;i<ai.memoryCount*3;i+=3) if(a[i]===x&&a[i+1]===y&&a[i+2]===z)return true;
    return false;
}
const liquid=(type,blocks)=>blocks[type]?.render==='liquid';
// Chão real editado, não apenas heightAt do gerador. Um degrau de altura
// máxima em cada coluna, dois blocos de espaço para o corpo.
export function localFootY(system,x,z,y,blocks,allowWater=false) {
    const bx=Math.floor(x),bz=Math.floor(z),world=system.world;
    if(!world.getChunk(Math.floor(bx/system.aiChunkSize),Math.floor(bz/system.aiChunkSize)))return null;
    const base=Math.round(y);
    for(let feet=base+1;feet>=base-1;feet--) {
        const floor=world.getBlock(bx,feet-1,bz), body=world.getBlock(bx,feet,bz), head=world.getBlock(bx,feet+1,bz);
        if(!system.isGround(floor)||liquid(floor,blocks)||!system.isClear(head))continue;
        if(system.isClear(body)||(allowWater&&liquid(body,blocks)))return feet;
    }
    return null;
}
// Amostra cada meia unidade para não pular a coluna que contém a borda.
export function safeDirection(system,e,angle,distance,blocks,allowWater=false) {
    const dx=Math.sin(angle),dz=Math.cos(angle);
    let y=e.y,previousX=Math.floor(e.x),previousZ=Math.floor(e.z);
    const steps=Math.max(1,Math.ceil(distance/.5));
    for(let i=1;i<=steps;i++) {
        const d=distance*i/steps,x=e.x+dx*d,z=e.z+dz*d;
        const bx=Math.floor(x),bz=Math.floor(z);
        if(bx===previousX&&bz===previousZ)continue;
        if(bx!==previousX&&bz!==previousZ&&
            (localFootY(system,bx,previousZ,y,blocks,allowWater)===null ||
             localFootY(system,previousX,bz,y,blocks,allowWater)===null))return false;
        const next=localFootY(system,x,z,y,blocks,allowWater);
        if(next===null)return false;
        y=next;previousX=bx;previousZ=bz;
    }
    return true;
}
export function safeHeading(system,e,angle,distance,blocks,allowWater=false) {
    if(safeDirection(system,e,angle,distance,blocks,allowWater))return angle;
    const sign=e.id%2?1:-1;
    for(let i=1;i<=4;i++) {
        const offset=i*Math.PI/4*sign;
        if(safeDirection(system,e,angle+offset,distance,blocks,allowWater))return angle+offset;
        if(i<4&&safeDirection(system,e,angle-offset,distance,blocks,allowWater))return angle-offset;
    }
    return NaN;
}
export function coveredAt(system,x,y,z,blocks,ids) {
    const bx=Math.floor(x),bz=Math.floor(z),w=system.world;
    for(let h=2;h<=10;h++) {
        const type=w.getBlock(bx,Math.floor(y)+h,bz);
        if(type===ids.LEAVES||system.isGround(type)&&!liquid(type,blocks))return true;
    }
    return false;
}
export function shareHerdGoal(leaderAI, followerAI, at) {
    if (!leaderAI || !followerAI || leaderAI.sharedUntil <= at ||
        (leaderAI.sharedMode !== 'forage' && leaderAI.sharedMode !== 'shelter')) return false;
    followerAI.mode = leaderAI.sharedMode;
    followerAI.goalX = leaderAI.sharedGoalX;
    followerAI.goalZ = leaderAI.sharedGoalZ;
    followerAI.deadline = leaderAI.deadline;
    return true;
}
// Apenas líderes exploram. Destino escrito no objeto AI já alocado.
export function findResource(system,e,mode,blocks,ids,skyLight=null) {
    const ai=e.ai, radius=mode==='shelter'?9:7;
    const bx=Math.floor(e.x),bz=Math.floor(e.z);
    let best=Infinity,found=false;
    for(let dz=-radius;dz<=radius;dz++)for(let dx=-radius;dx<=radius;dx++) {
        if(dx*dx+dz*dz>radius*radius)continue;
        const x=bx+dx+.5,z=bz+dz+.5;
        const d=Math.hypot(x-e.x,z-e.z);
        if(d>=best)continue;
        const y=localFootY(system,x,z,e.y,blocks);
        if(y===null)continue;
        const gx=Math.floor(x),gz=Math.floor(z);
        if(mode==='shelter') {
            if(!coveredAt(system,x,y,z,blocks,ids))continue;
        } else {
            if(system.world.getBlock(gx,y-1,gz)!==ids.GRASS||wasGrazed(ai,gx,y-1,gz))continue;
            if(skyLight?skyLight(gx,y,gz)<8:coveredAt(system,x,y,z,blocks,ids))continue;
        }
        if(d>.01&&!safeDirection(system,e,Math.atan2(x-e.x,z-e.z),d,blocks))continue;
        ai.goalX=x;ai.goalZ=z;best=d;found=true;
    }
    return found;
}
export function nearestPredator(e,zombies,viewDot) {
    let closest=null,best=AI_PREDATOR_RADIUS**2;
    if(!zombies)return null;
    for(const zombie of zombies) {
        const z=zombie.state??zombie;
        if(z.dying||z.dead||z.health===0||!Number.isFinite(z.x)||!Number.isFinite(z.z))continue;
        if(Number.isFinite(z.y)&&Math.abs(z.y-e.y)>3)continue;
        const dx=z.x-e.x,dz=z.z-e.z,d2=dx*dx+dz*dz;
        if(d2>best)continue;
        if(d2>2.25**2&&(Math.sin(e.heading)*dx+Math.cos(e.heading)*dz)<Math.sqrt(d2)*viewDot)continue;
        closest=z;best=d2;
    }
    return closest;
}
export function schedulePredator(e,at,x,z,delay) {
    const ai=e.ai;
    if(!ai||e.dying||ai.alarmUntil>at||e.fleeUntil>at)return false;
    ai.threat.x=x;ai.threat.z=z;ai.fleeAt=at+delay;ai.alarmUntil=ai.fleeAt+3.5;
    ai.mode='';e.alertAt=at;e.alertUntil=ai.fleeAt;e.alertFrom=ai.threat;e.grazeT=null;
    return true;
}
export function predatorAlert(system,e,at,z,spread,delayMin,delayMax,hash) {
    if(!schedulePredator(e,at,z.x,z.z,.24))return false;
    for(const other of system.entities) {
        if(other===e||other.herd!==e.herd||other.dying||!other.ai)continue;
        if(Math.hypot(other.x-e.x,other.z-e.z)>spread)continue;
        const delay=.24+delayMin+hash(other.id,e.id,743)*(delayMax-delayMin);
        schedulePredator(other,at,z.x,z.z,delay);
    }
    return true;
}
export function advancePredator(e,at,fleeTime) {
    const ai=e.ai;
    if(!ai||at<ai.fleeAt)return false;
    ai.fleeAt=Infinity;
    if(e.fleeUntil>at)return false;
    e.fleeUntil=at+fleeTime;e.fleeFrom=ai.threat;e.alertUntil=0;e.alertAt=0;e.grazeT=null;e.turnAt=e.fleeUntil;
    ai.panic=true;ai.mode='';ai.steerUntil=at;return true;
}
export function nearestAdult(entities,e,limit=Infinity) {
    let best=null,distance=limit*limit;
    for(const other of entities) {
        if(other===e||other.herd!==e.herd||other.dying||other.isBaby)continue;
        const d=(other.x-e.x)**2+(other.z-e.z)**2;
        if(d<distance||(d===distance&&(!best||other.id<best.id))){best=other;distance=d;}
    }
    return best;
}
// Uma líder por grupo. A líder isolada passa a constituir outro grupo.
export function electLeader(system,e) {
    let leader=null,dyingLeader=null;
    for(const other of system.entities)if(other.herd===e.herd&&other.leader){
        if(other.dying)dyingLeader=other;else if(!other.isBaby)leader=other;
    }
    if(leader) {
        if(leader===e||Math.hypot(e.x-leader.x,e.z-leader.z)<=AI_LEADER_DISTANCE)return leader===e?null:leader;
        const candidate=nearestAdult(system.entities,e,AI_LEADER_DISTANCE)??(!e.isBaby?e:null);
        if(!candidate)return leader;
        let nearOld=false;
        for(const other of system.entities)if(other!==leader&&other.herd===e.herd&&!other.dying&&!other.isBaby&&Math.hypot(other.x-leader.x,other.z-leader.z)<=AI_LEADER_DISTANCE){nearOld=true;break;}
        if(nearOld)return leader;
        leader.leader=false;leader.herd=system.nextHerd++;leader.leader=true;
        candidate.leader=true;return candidate===e?null:candidate;
    }
    let best=dyingLeader?nearestAdult(system.entities,dyingLeader):null;
    if(!best)for(const other of system.entities)if(other.herd===e.herd&&!other.dying&&!other.isBaby&&(!best||other.id<best.id))best=other;
    if(best){if(dyingLeader)dyingLeader.leader=false;best.leader=true;}
    return best===e?null:best;
}
// Repulsão só durante deslocamento voluntário.
export function separatedHeading(system,e,angle) {
    let x=Math.sin(angle),z=Math.cos(angle);
    for(const other of system.entities) {
        if(other===e||other.dying||other.herd!==e.herd)continue;
        const dx=e.x-other.x,dz=e.z-other.z,d=Math.hypot(dx,dz);
        if(d>=AI_SEPARATION)continue;
        if(d<1e-5){x+=(e.id<other.id?-1:1);continue;}
        const strength=(AI_SEPARATION-d)/AI_SEPARATION*2.5;
        x+=dx/d*strength;z+=dz/d*strength;
    }
    return Math.atan2(x,z);
}
