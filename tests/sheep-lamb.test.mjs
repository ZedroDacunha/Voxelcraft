import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID,BLOCKS } from '../world-catalog.js';
import { createSheepSystemClass, applyLambGrowth, lambBirthFor, lambPitchScale, lambBounce, sheepDropsFor,
    LAMB_GROWTH_SECONDS,LAMB_GRAZE_BONUS,SHEEP_LIMIT } from '../world-sheep.js';
import { creatureInReach } from '../world-mob-hit.js';
import { createSheepSystem } from '../src/entities/sheep-entity.js';

function setup(seed=42,extra={}){
    let time=0;const edits=new Map(),key=(x,y,z)=>[Math.floor(x),y,Math.floor(z)].join(',');
    const world={seed,scene:new THREE.Scene(),getChunk:()=>({}),generator:{heightAt:()=>10},
        getBlock:(x,y,z)=>edits.get(key(x,y,z))??(y===10?ID.GRASS:0),setBlock(x,y,z,id){edits.set(key(x,y,z),id);return true;}};
    const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16,now:()=>time,...extra});
    const system=new Sheep(world);system.nextSpawnAt=Infinity;
    const player={pos:{x:0,y:11,z:15},vel:{x:0,z:0},crouching:true};
    function spawn(x,z,isBaby=false,more={}){system.spawnSheep({x,z},11,{at:time,seed,attempt:1,member:0,herd:1,leader:!isBaby,isBaby,...more});
        const e=system.entities.at(-1);e.grazeAt=Infinity;e.turnAt=Infinity;e.targetX=x;e.targetZ=z;e.heading=0;return e;}
    function run(seconds,dt=.025){for(let i=0;i<Math.round(seconds/dt);i++){time+=dt;system.update(dt,player,true,{day:1});}}
    return {system,world,player,spawn,run};
}
test('anatomia juvenil nas três cores e casco no chão, velo curto e evolução sem troca de malha',()=>{
    const {system}=setup();
    for(const coat of ['white','gray','black']){
        const adult=system.createModel(coat),baby=system.createModel(coat,{isBaby:true});
        const box=new THREE.Box3().setFromObject(baby.group),full=new THREE.Box3().setFromObject(adult.group);
        assert.ok(baby.isBaby&&baby.sizeScale===.62);
        assert.ok(baby.head.scale.x>1.2);assert.ok(baby.body.scale.x<adult.body.scale.x);
        assert.ok(baby.legs[0].scale.y>1);assert.ok(baby.tufts.every(t=>!t.visible));
        assert.equal(baby.head.getObjectByName('topknot').visible,false);
        assert.ok(Math.abs(box.min.y)<1e-6);assert.ok(box.max.y<full.max.y*.8);
        const group=baby.group;applyLambGrowth(baby,.5);assert.ok(baby.sizeScale>.62&&baby.sizeScale<1);
        applyLambGrowth(baby,1);assert.equal(baby.group,group);assert.equal(baby.isBaby,false);
        assert.equal(baby.sizeScale,1);assert.ok(baby.tufts.every(t=>t.visible));
        assert.deepEqual(baby.body.scale.toArray(),adult.body.scale.toArray());
    }
});
test('rebanhos naturais têm até um cordeiro com cor da adulta e nunca passam do teto',()=>{
    assert.equal(lambBirthFor(2,0),false);assert.equal(lambBirthFor(3,0),true);assert.equal(lambBirthFor(4,1),false);
    let births=0;
    for(let seed=1;seed<=36;seed++){
        const {system}=setup(seed);system.nextSpawnAt=0;system.trySpawn({x:0,z:0},0,1);
        const group=system.entities,babies=group.filter(e=>e.isBaby);
        assert.ok(group.length<=SHEEP_LIMIT&&babies.length<=1);
        if(babies.length){births++;assert.ok(group.length>=3);const b=babies[0],mother=system.adultFor(b);
            assert.ok(!b.leader&&mother&&!mother.isBaby);assert.equal(mother.coat,b.coat);}
    }
    assert.ok(births>0);
});
test('cordeiro segue adulta, troca referência se ela some e cresce com o tempo e a mordida',()=>{
    const a=setup(),mother=a.spawn(0,5),baby=a.spawn(0,0,true,{motherId:mother.id,inheritedCoat:mother.coat});
    a.run(5);assert.ok(baby.z>2);assert.ok(Math.hypot(baby.x-mother.x,baby.z-mother.z)>=.99);
    const other=a.spawn(3,5,false,{leader:false});a.system.removeEntity(mother);assert.equal(a.system.adultFor(baby),other);
    const age=baby.age;assert.ok(a.system.eatAhead(baby,5));assert.equal(baby.age,age+LAMB_GRAZE_BONUS);
    a.system.growLamb(baby,LAMB_GROWTH_SECONDS);assert.equal(baby.growthProgress,1);assert.equal(baby.isBaby,false);
    a.system.setSheared(baby,true,6);assert.ok(baby.sheared);
});
test('navegação de um bloco continua disponível e impulso não altera y lógico',()=>{
    const a=setup(),baby=a.spawn(0,0,true);
    a.world.generator.heightAt=(x)=>x>=1?11:10;
    a.world.getBlock=(x,y)=>y===(x>=1?11:10)?ID.GRASS:0;
    assert.ok(a.system.moveTo(baby,1.1,0));assert.equal(baby.y,12);assert.equal(baby.hopT,0);
    assert.ok(lambBounce(Math.PI/2,1,1,0)>0);assert.equal(lambBounce(Math.PI/2,0,1,0),0);
    assert.equal(lambBounce(Math.PI/2,1,1,1),0);
});
test('mira juvenil usa altura menor e tesoura não corta; golpe sem drops',()=>{
    const a=setup(),baby=a.spawn(0,0,true);
    assert.ok(baby.hitboxHeight<.8);
    const origin={x:0,y:11.3,z:-2},dir={x:0,y:0,z:1};
    assert.equal(creatureInReach([baby],origin,dir),baby);
    assert.equal(creatureInReach([baby],{...origin,y:12},dir),null);
    assert.equal(a.system.shearAt(origin,dir),null);a.system.setSheared(baby,true,1);assert.equal(baby.sheared,false);
    const hit=a.system.hitAt(origin,dir,{damage:99});
    assert.ok(hit?.killed);assert.deepEqual(hit.drops,{coat:baby.coat,wool:0,mutton:0});
    assert.deepEqual(sheepDropsFor({isBaby:true,woolRoll:.9,meatRoll:.9}),{coat:'white',wool:0,mutton:0});
    assert.ok(sheepDropsFor().mutton>0);
});
test('balido juvenil usa tom agudo e volta gradualmente ao adulto',()=>{
    const a=setup(),baby=a.spawn(0,0,true);
    assert.equal(lambPitchScale(baby),1.45);a.system.growLamb(baby,LAMB_GROWTH_SECONDS/2);
    assert.ok(lambPitchScale(baby)>1&&lambPitchScale(baby)<1.45);
    a.system.growLamb(baby,LAMB_GROWTH_SECONDS);assert.equal(lambPitchScale(baby),1);
});

test('integração do balido usa idade e preserva atenuação por distância',()=>{
    const {world}=setup(),calls=[];
    const Sheep=createSheepSystem({THREE,ID,BLOCKS,CHUNK_SIZE:16,
        audio:{play:(name,opts)=>calls.push({name,...opts})},spawnItemEntity:()=>{}});
    const system=new Sheep(world);system.nextSpawnAt=Infinity;
    const spawn=(z,isBaby)=>system.spawnSheep({x:0,z},11,{at:0,seed:42,attempt:1,member:0,herd:1,leader:!isBaby,isBaby});
    spawn(0,true);spawn(6,false);
    for(const e of system.entities){e.grazeAt=Infinity;e.turnAt=Infinity;}
    system.update(.016,{pos:{x:0,y:11,z:3},vel:{x:0,z:0},crouching:true},true,{day:1});
    const bleats=calls.filter(c=>c.name==='sheep-bleat-near');
    assert.equal(bleats.length,2);
    assert.equal(bleats[0].gainScale,bleats[1].gainScale);
    assert.equal(bleats[0].pitchScale,1);
    assert.ok(bleats[1].pitchScale>1.44&&bleats[1].pitchScale<=1.45);
});
test('fuga leva cordeiro para o lado protegido da adulta e pausa não envelhece',()=>{
    const a=setup(),mother=a.spawn(0,4),baby=a.spawn(0,3,true,{motherId:mother.id});
    const before=baby.age;
    a.system.update(100,a.player,false,{day:1});assert.equal(baby.age,before);
    a.system.flee(mother,0,{x:0,z:8});
    a.run(.5);
    assert.ok(baby.fleeUntil>0);
    assert.ok(baby.z<mother.z,'cordeiro no lado oposto à ameaça');
    assert.ok(baby.age>before);
});
