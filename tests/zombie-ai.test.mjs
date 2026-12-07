import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import {createZombieVisibility} from '../world-zombie-visibility.js';
import {createZombieTest} from '../world-zombie-test.js';
import {updateZombiePopulation} from '../src/entities/zombie-entity.js';
import {createZombieAI,visualRange,withinZombieVision,alertZombieBySound,rememberPlayer,losePlayer,callZombieHorde,
    findZombieShade,zombieSteering,flankAngle,routeZombie,zombieNavigationYaw} from '../src/entities/zombie-ai.js';
const mob=(id,x=0,z=0)=>({state:{x,y:0,z,heading:0,time:0,dying:false},ai:createZombieAI(id)});
test('cone frontal, luz, agachamento e LOS independente',()=>{
    const z=mob(1),range=visualRange();
    assert.ok(withinZombieVision(z.state,0,1.55,12,range));
    assert.ok(!withinZombieVision(z.state,0,1.55,12,visualRange(true)));
    assert.ok(!withinZombieVision(z.state,0,1.55,-8,range));
    assert.ok(visualRange(false,2)<range);
    assert.ok(visualRange(false,2,true)>range);
    const canSee=createZombieVisibility(THREE,{getBlock:(x,y,z)=>z===2?1:0});
    assert.equal(canSee(z,new THREE.Vector3(0,1.55,5),0,0),false);
});
test('ruído próximo sem visão inicia investigação; memória termina após busca',()=>{
    const z=mob(1),other=mob(2,20),pop={entities:[z,other]};
    assert.equal(alertZombieBySound(pop,0,0,8,'break'),1);
    assert.equal(z.ai.mode,'investigating');assert.equal(z.ai.goalZ,8);assert.equal(other.ai.mode,'patrolling');
    rememberPlayer(z.ai,1,1.55,3,0);losePlayer(z.ai,z.state,1);
    assert.equal(z.ai.mode,'investigating');assert.equal(z.ai.goalZ,3);
    z.state.x=1;z.state.z=3;losePlayer(z.ai,z.state,2);
    assert.equal(z.ai.mode,'searching');losePlayer(z.ai,z.state,5.6);
    assert.equal(z.ai.mode,'patrolling');
});
test('sombra/água: destino próximo com apoio, sem inventar rota para lugar inacessível',()=>{
    const z=mob(1,.5,.5);
    assert.ok(findZombieShade(z.ai,z.state,()=>true,(x,y,z)=>x===2.5&&z===.5&&y===0));
    assert.equal(z.ai.mode,'seekingShade');assert.equal(z.ai.goalX,2.5);
    assert.equal(findZombieShade(z.ai,z.state,()=>false,()=>true),false);
});
test('sondagem angular e rota contornam parede sem aceitar buraco',()=>{
    const z=mob(1,.5,.5);
    const safe=(x,y,z)=>!(z>=1&&z<2&&x>=0&&x<1);
    const a=zombieSteering(z.state,0,1.5,safe,1);
    assert.ok(Number.isFinite(a));assert.notEqual(a,0);
    assert.ok(routeZombie(z.ai,z.state,.5,3.5,safe));
    assert.ok(Number.isFinite(zombieNavigationYaw(z.ai,z.state,.5,3.5,safe)));
    assert.ok(Number.isNaN(zombieSteering(z.state,0,1.5,()=>false,1)));
});
test('horda avisa apenas ocioso próximo sem retransmissão; flancos opostos',()=>{
    const a=mob(1),b=mob(2,3),c=mob(3,12),pop={entities:[a,b,c]};
    assert.equal(callZombieHorde(pop,a,1,1,5),1);
    assert.equal(b.ai.source,'horde');assert.equal(c.ai.mode,'patrolling');
    assert.equal(callZombieHorde(pop,a,1,1,5),0);
    assert.ok(flankAngle(1,2,8)>0&&flankAngle(2,2,8)<0);
    assert.equal(flankAngle(1,1,8),0);assert.equal(flankAngle(1,2,1),0);
});
test('investigação move o controlador sem habilitar dano através de parede',()=>{
    let hits=0;
    const model={root:new THREE.Group(),animate(){}};
    const z=createZombieTest({model,position:{x:0,y:0,z:0},canStand:()=>true,onHit:()=>hits++});
    const a=createZombieAI(1);a.mode='investigating';a.goalX=4;a.goalY=0;a.goalZ=0;a.move=true;
    const frame={x:1,y:1.55,z:0,hasLineOfSight:false,tactical:a,box:{min:{x:.7,y:0,z:-.3},max:{x:1.3,y:1.8,z:.3}}};
    for(let i=0;i<80;i++)z.update(.05,frame);
    assert.ok(z.state.x>0);assert.equal(z.state.noticing,false);assert.equal(hits,0);
});
test('sombra continua prioritária mesmo com jogador distante visível',()=>{
    const z=mob(1,.5,.5);
    z.state.time=1;z.hit=()=>{};z.update=()=>{};
    const pop={entities:[z],spawnOptions:{spawn:true},update(){},isSun:()=>true,
        canStand:()=>true,isShade:(x,y,z)=>x===2.5&&z===.5,doorAhead:()=>false};
    const player={pos:{x:.5,y:0,z:9},eye:1.55,height:1.8};
    const deps={zombiePopulation:pop,eyeTarget:new THREE.Vector3(),canSee:()=>true,player,now:1000,
        sightRevision:0,dead:false,creative:false,PLAYER_RADIUS:.3};
    updateZombiePopulation(deps,.05,1,false);
    assert.equal(z.ai.mode,'seekingShade');assert.equal(z.ai.goalX,2.5);
    z.state.time+=.05;
    updateZombiePopulation(deps,.05,1,false);
    assert.equal(z.ai.mode,'seekingShade');assert.equal(z.ai.frame.hasLineOfSight,false);
});
