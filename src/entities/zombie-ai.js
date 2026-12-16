// IA tática do zumbi. Coordenadas, caches e filas pertencem à entidade;
// nenhum Vector3, array ou closure é criado nas sondagens por quadro.
// `storm` é o trovão: mais longo que os outros, então alcança mais longe. O
// zumbi não foge — ele investiga, e é o mesmo caminho do barulho de porta.
export const ZOMBIE_SOUND_RADIUS=Object.freeze({run:7,break:10,place:10,door:9,storm:24});
export const ZOMBIE_HORDE_RADIUS=9;
const ANGLES=Object.freeze([0,Math.PI/6,-Math.PI/6,Math.PI/3,-Math.PI/3,Math.PI/2,-Math.PI/2,2*Math.PI/3,-2*Math.PI/3,Math.PI]);
const SIDE=41, CELLS=SIDE*SIDE, HALF=20;
const OFFSETS=[];
for(let z=-11;z<=11;z++)for(let x=-11;x<=11;x++)if(x*x+z*z<=121)OFFSETS.push({x,z,d:x*x+z*z});
OFFSETS.sort((a,b)=>a.d-b.d||a.z-b.z||a.x-b.x);
export function createZombieAI(id) {
    return {id,mode:'patrolling',source:'',goalX:0,goalY:0,goalZ:0,until:0,searchUntil:0,
        nextScan:(id%11)*.031,nextSound:0,nextRun:0,nextHorde:0,nextBurn:0,nextDoor:0,nextHunt:0,
        visible:false,burning:false,move:false,knocking:false,doorPhase:-1,
        losUntil:0,losVisible:false,losX:0,losY:0,losZ:0,losFromX:0,losFromY:0,losFromZ:0,losRevision:-1,nextShadeScan:(id%13)*.061,
        door:{x:0,y:0,z:0},impactX:0,impactZ:0,impactAxis:0,prey:null,seen:false,
        heading:0,steerUntil:0,navX:NaN,navZ:NaN,flankX:0,flankZ:0,
        direction:{x:0,z:0},jumpPlan:{from:{x:0,y:0,z:0},to:{x:0,y:0,z:0},time:0,descending:false},queue:new Int16Array(CELLS),parents:new Int16Array(CELLS),
        route:new Int16Array(CELLS),routeLength:0,routeIndex:0,originX:0,originZ:0,retryAt:0,
        frame:{x:0,y:0,z:0,hasLineOfSight:false,creative:false,dead:false,tactical:null,
            box:{min:{x:0,y:0,z:0},max:{x:0,y:0,z:0}}}};
}
export function visualRange(crouching=false,light=15,torch=false,running=false) {
    let range=14;
    if(crouching)range*=.62;
    if(!torch&&light<5)range*=.65;
    if(torch||running)range*=1.15;
    return Math.min(16,range);
}
export function withinZombieVision(s,x,y,z,range) {
    const dx=x-s.x,dz=z-s.z,h=Math.hypot(dx,dz),d=Math.hypot(h,y-s.y-1.55);
    return d<=range&&(h<=1.5||Math.sin(s.heading)*dx+Math.cos(s.heading)*dz>=.5*h);
}
function setGoal(ai,x,y,z,source,at) {
    ai.goalX=x;ai.goalY=y;ai.goalZ=z;ai.source=source;ai.mode='investigating';
    ai.until=at+12;ai.searchUntil=0;ai.prey=null;ai.move=true;ai.routeLength=0;ai.steerUntil=0;
}
export function alertZombieBySound(population,x,y,z,kind) {
    const radius=ZOMBIE_SOUND_RADIUS[kind];
    if(!population||!radius||!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))return 0;
    let count=0;
    for(const zombie of population.entities) {
        const s=zombie.state,a=zombie.ai;
        if(!a||s.dying||a.visible||a.mode==='seekingShade'||s.time<a.nextSound)continue;
        if(a.source==='seen'&&a.mode==='investigating'&&
            !(kind==='door'&&Math.hypot(x-a.goalX,z-a.goalZ)<3))continue;
        if(Math.hypot(s.x-x,s.y-y,s.z-z)>=radius)continue;
        a.nextSound=s.time+.8;setGoal(a,x,y,z,'sound',s.time);
        population.onGroan?.(s,'investigate');count++;
    }
    return count;
}
export function investigateDamage(zombie,x,y,z) {
    const s=zombie.state,a=zombie.ai;
    if(a&&!a.visible&&!s.dying&&Number.isFinite(x)&&Number.isFinite(z))
        setGoal(a,x,Number.isFinite(y)?y:s.y,z,'horde',s.time);
}
export function callZombieHorde(population,caller,x,y,z) {
    const s=caller.state,a=caller.ai;
    if(!a||s.dying||s.time<a.nextHorde)return 0;
    a.nextHorde=s.time+5;population.onGroan?.(s,'horde');
    let count=0;
    for(const other of population.entities) {
        if(other===caller||other.state.dying||!other.ai||other.ai.mode!=='patrolling')continue;
        const o=other.state;
        if(Math.hypot(o.x-s.x,o.y-s.y,o.z-s.z)>ZOMBIE_HORDE_RADIUS)continue;
        setGoal(other.ai,x,y,z,'horde',o.time);other.ai.nextHorde=Math.max(other.ai.nextHorde,o.time+5);count++;
    }
    return count;
}
export function rememberPlayer(ai,x,y,z,at) {
    ai.goalX=x;ai.goalY=y;ai.goalZ=z;ai.until=at+12;ai.searchUntil=0;
    ai.mode='chasing';ai.source='seen';ai.seen=true;ai.prey=null;ai.move=true;
}
export function losePlayer(ai,s,at) {
    if(ai.mode==='chasing')ai.mode='investigating';
    if(ai.mode!=='investigating'&&ai.mode!=='searching')return;
    if(at>=ai.until&&ai.mode!=='searching'){resetZombieGoal(ai);return;}
    if(ai.mode==='investigating'&&Math.hypot(s.x-ai.goalX,s.z-ai.goalZ)<.65&&Math.abs(s.y-ai.goalY)<2.5) {
        ai.mode='searching';ai.searchUntil=at+2.5+(ai.id%11)*.1;ai.move=false;
        ai.heading=s.heading;ai.routeLength=0;
    }
    if(ai.mode==='searching'&&at>=ai.searchUntil)resetZombieGoal(ai);
}
export function resetZombieGoal(ai) {
    ai.mode='patrolling';ai.source='';ai.move=false;ai.seen=false;ai.prey=null;ai.routeLength=0;ai.steerUntil=0;
}
export function flankAngle(id,count,distance) {
    if(count<2||distance<2.3)return 0;
    const radians=(20+(id%16))*Math.PI/180;
    return (id%2?1:-1)*radians*Math.min(1,(distance-2.3)/2);
}
export function flankGoal(ai,s,x,z,count) {
    const dx=x-s.x,dz=z-s.z,d=Math.hypot(dx,dz),a=flankAngle(ai.id,count,d);
    // Offset temporário: desaparece perto do alcance de ataque.
    ai.flankX=s.x+dx*Math.cos(a)+dz*Math.sin(a);
    ai.flankZ=s.z+dz*Math.cos(a)-dx*Math.sin(a);
}
export function findZombieShade(ai,s,canStand,isShade) {
    const bx=Math.floor(s.x),bz=Math.floor(s.z),y=Math.round(s.y);
    for(const offset of OFFSETS) {
        const x=bx+offset.x+.5,z=bz+offset.z+.5;
        for(let i=0;i<3;i++) {
            const fy=y+(i===0?0:i===1?1:-1);
            if(!isShade(x,fy,z)||!canStand(x,fy,z))continue;
            ai.goalX=x;ai.goalY=fy;ai.goalZ=z;ai.mode='seekingShade';ai.source='shade';ai.move=true;
            ai.routeLength=0;ai.steerUntil=0;return true;
        }
    }
    return false;
}
export function clearZombieLine(s,yaw,distance,canStand) {
    const dx=Math.sin(yaw),dz=Math.cos(yaw);
    const n=Math.max(1,Math.ceil(distance/.5));
    for(let i=1;i<=n;i++) {
        const d=distance*i/n;
        if(!canStand(s.x+dx*d,s.y,s.z+dz*d))return false;
    }
    return true;
}
export function zombieSteering(s,yaw,distance,canStand,id=0) {
    for(let i=0;i<ANGLES.length;i++) {
        const angle=yaw+ANGLES[i]*(id%2?1:-1);
        if(clearZombieLine(s,angle,distance,canStand))return angle;
    }
    return NaN;
}
// BFS plano limitado, com fila, predecessores e rota reutilizados. As subidas
// e descidas de um bloco continuam sendo validadas pelo kit físico existente.
export function routeZombie(ai,s,gx,gz,canStand) {
    ai.originX=Math.floor(s.x)-HALF;ai.originZ=Math.floor(s.z)-HALF;
    const goalX=Math.floor(gx)-ai.originX,goalZ=Math.floor(gz)-ai.originZ;
    ai.routeLength=0;ai.routeIndex=0;
    if(goalX<0||goalX>=SIDE||goalZ<0||goalZ>=SIDE)return false;
    const start=HALF*SIDE+HALF,goal=goalZ*SIDE+goalX;
    ai.parents.fill(-1);ai.parents[start]=start;ai.queue[0]=start;
    let head=0,tail=1,best=start,bestD=(goalX-HALF)**2+(goalZ-HALF)**2;
    while(head<tail&&head<512) {
        const p=ai.queue[head++],px=p%SIDE,pz=Math.floor(p/SIDE);
        const d=(goalX-px)**2+(goalZ-pz)**2;
        if(d<bestD){best=p;bestD=d;}
        if(p===goal)break;
        for(let i=0;i<4;i++) {
            const nx=px+(i===0?1:i===1?-1:0),nz=pz+(i===2?1:i===3?-1:0);
            if(nx<0||nx>=SIDE||nz<0||nz>=SIDE)continue;
            const q=nz*SIDE+nx;
            if(ai.parents[q]!==-1)continue;
            const x=ai.originX+nx+.5,z=ai.originZ+nz+.5;
            if(!canStand(x,s.y,z)||!canStand((x+ai.originX+px+.5)*.5,s.y,(z+ai.originZ+pz+.5)*.5))continue;
            ai.parents[q]=p;ai.queue[tail++]=q;
        }
    }
    for(let p=best;p!==start&&p>=0;p=ai.parents[p])ai.route[ai.routeLength++]=p;
    ai.routeIndex=ai.routeLength-1;
    return ai.routeLength>0;
}
export function zombieNavigationYaw(ai,s,x,z,canStand) {
    const targetChanged=Math.floor(x)!==ai.navX||Math.floor(z)!==ai.navZ;
    if(targetChanged){ai.navX=Math.floor(x);ai.navZ=Math.floor(z);ai.routeLength=0;ai.steerUntil=0;}
    const yaw=Math.atan2(x-s.x,z-s.z),distance=Math.min(1.5,Math.hypot(x-s.x,z-s.z));
    if(s.time>=ai.steerUntil) {
        ai.steerUntil=s.time+.30+(ai.id%6)*.025;
        if(clearZombieLine(s,yaw,distance,canStand)){ai.routeLength=0;ai.heading=yaw;return yaw;}
        if(!ai.routeLength&&s.time>=ai.retryAt) {
            ai.retryAt=s.time+.75;routeZombie(ai,s,x,z,canStand);
        }
        while(ai.routeLength&&ai.routeIndex>=0) {
            const p=ai.route[ai.routeIndex],wx=ai.originX+p%SIDE+.5,wz=ai.originZ+Math.floor(p/SIDE)+.5;
            if(Math.hypot(wx-s.x,wz-s.z)>.18) {
                const a=Math.atan2(wx-s.x,wz-s.z);
                if(clearZombieLine(s,a,Math.min(.8,Math.hypot(wx-s.x,wz-s.z)),canStand)){ai.heading=a;return a;}
                break;
            }
            ai.routeIndex--;
        }
        ai.routeLength=0;
        ai.heading=zombieSteering(s,yaw,distance,canStand,ai.id);
    }
    return ai.heading;
}
export function closestSheep(s,sheep,canSee) {
    let best=null,dist=100;
    if(!sheep)return null;
    for(const e of sheep) {
        if(e.dying||e.health<=0||Math.abs(e.y-s.y)>3)continue;
        const d=(e.x-s.x)**2+(e.z-s.z)**2;
        if(d>=dist||!canSee(e))continue;
        best=e;dist=d;
    }
    return best;
}
