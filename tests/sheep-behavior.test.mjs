import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID,BLOCKS } from '../world-catalog.js';
import { createSheepSystemClass, grazeCellFor, SHEEP_CHEW_SECONDS, SHEEP_ATTRACT_STOP, SHEEP_WOOL_GRAZE_BONUS,
    SHEEP_GRAZE_BITE, isSheepAttractedItem, sheepInterestFor, sheepApproachDistance, applySheepChewPose } from '../world-sheep.js';

function setup(ground=ID.GRASS){
    let time=0;const overrides=new Map(),key=(x,y,z)=>[Math.floor(x),y,Math.floor(z)].join(',');
    const world={seed:42,scene:new THREE.Scene(),getChunk:()=>({}),generator:{heightAt:()=>10},
        getBlock:(x,y,z)=>overrides.get(key(x,y,z))??(y===10?ground:0),
        setBlock(x,y,z,id){overrides.set(key(x,y,z),id);return true;}};
    const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16,now:()=>time});
    const system=new Sheep(world);system.nextSpawnAt=Infinity;
    function spawn(x,z,leader=true){system.spawnSheep({x,z},11,{at:time,seed:42,attempt:1,member:0,herd:1,leader});const e=system.entities.at(-1);e.grazeAt=Infinity;e.turnAt=Infinity;e.heading=0;e.targetX=x;e.targetZ=z;return e;}
    const e=spawn(0,0),player={pos:{x:0,y:11,z:6},vel:{x:0,z:0},crouching:true};
    function advance(seconds,item=0,dt=.025){for(let i=0;i<Math.round(seconds/dt);i++){time+=dt;system.update(dt,player,true,{day:1,heldItemId:item});}}
    return {system,world,e,player,spawn,advance,now:()=>time};
}
test('itens atrativos do catálogo, sem carne, lã, ferramentas ou mão vazia',()=>{
    for(const id of [ID.APPLE,ID.TALL_GRASS,ID.WHEAT_SEEDS])assert.ok(isSheepAttractedItem(id));
    for(const id of [0,undefined,null,ID.MUTTON,ID.WOOL_WHITE,ID.STONE,ID.STICK])assert.equal(isSheepAttractedItem(id),false);
    assert.ok(sheepInterestFor(ID.APPLE,7,1,false));
    assert.equal(sheepInterestFor(ID.APPLE,8,0,true),false);
    assert.equal(sheepInterestFor(ID.APPLE,4,3,false),false);
    assert.ok(sheepInterestFor(ID.APPLE,4,3,true));
    assert.equal(sheepApproachDistance(2.25,1),.04999999999999982);
    assert.equal(sheepApproachDistance(1,1),0);
});
test('mordida bem sucedida arma mastigação, terra e bônus de lã; mandíbula volta ao repouso',()=>{
    const a=setup();const {e,system,world}=a;system.setSheared(e,true,0);
    e.grazeT=0;e.grazeFor=4;e.bit=false;const woolAt=e.woolAt;
    const cell=grazeCellFor(e);
    a.advance(4*SHEEP_GRAZE_BITE+.05);
    assert.equal(world.getBlock(cell.x,10,cell.z),ID.DIRT);
    assert.equal(e.woolAt,woolAt-SHEEP_WOOL_GRAZE_BONUS);
    assert.equal(e.chewingTimer,SHEEP_CHEW_SECONDS);
    a.advance(2.2);assert.ok(e.chewingTimer>0&&e.chewingTimer<SHEEP_CHEW_SECONDS);
    const initial=e.jaw.position.clone();a.advance(.075);
    assert.ok(e.jaw.position.distanceTo(initial)>.001);
    a.advance(3);assert.equal(e.chewingTimer,0);
    assert.equal(e.jaw.position.x,0);assert.equal(e.jaw.rotation.z,0);
    assert.equal(e.muzzle.position.x,0);
});
test('mordida sem grama não dispara mastigação e pose tem repouso exato',()=>{
    const a=setup(ID.STONE);assert.equal(a.system.eatAhead(a.e,0),false);assert.equal(a.e.chewingTimer,0);
    applySheepChewPose(a.e,2.3);assert.ok(Math.abs(a.e.jaw.position.x)>0);
    applySheepChewPose(a.e,0);assert.equal(a.e.jaw.position.x,0);assert.equal(a.e.jaw.rotation.z,0);
});
test('golpe aceito interrompe mastigação e curiosidade de todo o bando imediatamente',()=>{
    const a=setup(),b=a.spawn(1,0,false);
    for(const e of [a.e,b]){e.chewingTimer=2;e.curious=true;applySheepChewPose(e);}
    const hit=a.system.takeHit(a.e,{at:1,from:a.player.pos,damage:1,knockback:0});
    assert.ok(hit&&!hit.killed);
    for(const e of [a.e,b]){assert.equal(e.chewingTimer,0);assert.equal(e.curious,false);assert.equal(e.jaw.position.x,0);assert.ok(e.fleeUntil>1);}
    a.advance(.1,ID.APPLE);assert.equal(a.e.curious,false);
});
test('susto interrompe mastigação mesmo durante atraso da reação',()=>{
    const a=setup();a.e.chewingTimer=2;applySheepChewPose(a.e);
    a.system.alert(a.e,1,a.player.pos,{delay:.3,spread:false});
    assert.equal(a.e.chewingTimer,0);assert.equal(a.e.jaw.position.x,0);
});
test('aproximação calma para a 2,2 blocos, não muda liderança nem alvos enquanto atraída',()=>{
    const a=setup(),b=a.spawn(-1,0,false),initial=a.e.targetZ;
    a.advance(.1,ID.APPLE);assert.ok(a.e.curious&&b.curious);
    a.advance(10,ID.APPLE);const d=Math.hypot(a.e.x-a.player.pos.x,a.e.z-a.player.pos.z);
    assert.ok(d>=SHEEP_ATTRACT_STOP-1e-8&&d<2.35,String(d));
    assert.equal(a.e.targetZ,initial);assert.ok(a.e.leader&&!b.leader);assert.equal(a.e.herd,b.herd);
    assert.ok(a.e.lookAmount>.9);
    a.advance(.05,ID.STONE);assert.equal(a.e.curious,false);assert.equal(b.curious,false);
    a.advance(1);assert.ok(a.e.lookAmount<.05);
});
test('limites de segurança em quadros longos, corrida e saída do raio',()=>{
    const a=setup();a.player.pos.z=2.25;a.e.speed=1.5;
    a.advance(.25,ID.APPLE,.25);
    assert.ok(Math.hypot(a.e.x,a.e.z-a.player.pos.z)>=SHEEP_ATTRACT_STOP-1e-8);
    a.player.crouching=false;a.player.vel.z=3;a.advance(.1,ID.APPLE);assert.equal(a.e.curious,false);
    a.player.vel.z=0;a.player.pos.z=20;a.advance(.1,ID.APPLE);assert.equal(a.e.curious,false);
});
