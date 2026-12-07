import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { BLOCKS, ID } from '../world-catalog.js';
import { createFallingBlocksSystem, resolveFallingBlockEntityOverlap, LANDING_STEP, LANDING_SIDE, LANDING_BURIED, LANDING_CLEAR } from '../src/world/world-falling-blocks.js';
import { collidesInWorld, movePlayerAxis, isHeadSuffocating, advanceSuffocation, SUFFOCATION_INTERVAL, stepOutOfOverlap } from '../src/player/player-physics.js';
import { createCreatureBaseClass } from '../world-creature-base.js';
import { damageAfterArmor } from '../world-armor-protection.js';
import { deathTitle } from '../world-survival-rules.js';
import { readFileSync } from 'node:fs';

function makeWorld() {
    const blocks=new Map(),key=(x,y,z)=>[x,y,z].join(',');
    const world={getBlock(x,y,z){return blocks.get(key(x,y,z))??(y===0?ID.STONE:0);},
        setBlock(x,y,z,type){blocks.set(key(x,y,z),type);return true;},
        isSolidForPhysics(x,y,z,type){return y<0||Boolean(type&&BLOCKS[type]?.solid!==false);},
        generator:{heightAt:()=>0},getChunk:()=>({}),scene:new THREE.Scene()};
    return world;
}
const body=(x=.5,y=1,z=.5)=>({x,y,z});
for(const material of [ID.SAND,ID.GRAVEL]){
    test('pouso raso eleva pés em '+material+' (queda real e callback depois do commit)',()=>{
        const w=makeWorld(),p=body(.5,1.55,.5);
        w.setBlock(0,5,0,material);
        let clock=0,landings=0;
        const g=createFallingBlocksSystem({BLOCKS,ID,WORLD_HEIGHT:64,now:()=>clock,
            onLanded(world,x,y,z,type){
                assert.equal(world.getBlock(x,y,z),type);
                assert.equal(resolveFallingBlockEntityOverlap(world,x,y,z,p,1.8,.3),LANDING_STEP);
                landings++;
            }});
        g.scheduleGravityCheck(w,0,5,0);
        for(let i=0;i<200&&(g.pendingCount||g.activeCount);i++){clock+=50;g.update(w,.05);}
        assert.equal(landings,1);assert.equal(p.y,2);
        assert.equal(collidesInWorld(w,p.x,p.y,p.z,1.8),false);
    });
}
test('pouso no assentamento de save também resolve AABB',()=>{
    const w=makeWorld(),p=body(.5,1.6,.5);
    w.setBlock(0,6,0,ID.GRAVEL);
    const g=createFallingBlocksSystem({BLOCKS,ID,WORLD_HEIGHT:64,
        onLanded:(world,x,y,z)=>resolveFallingBlockEntityOverlap(world,x,y,z,p,1.8,.3)});
    g.scheduleGravityCheck(w,0,6,0);g.settleForSave(w);
    assert.equal(p.y,2);assert.equal(w.getBlock(0,1,0),ID.GRAVEL);
});
test('lateral escolhe translação mínima, conserva altura e respeita parede',()=>{
    const w=makeWorld();w.setBlock(0,1,0,ID.SAND);
    const p=body(.85,1,.65);
    assert.equal(resolveFallingBlockEntityOverlap(w,0,1,0,p,1.8,.3),LANDING_SIDE);
    assert.ok(p.x>1.29&&p.x<1.301);assert.equal(p.y,1);assert.equal(p.z,.65);
    assert.equal(collidesInWorld(w,p.x,p.y,p.z,1.8),false);
    w.setBlock(1,1,0,ID.STONE);
    const q=body(.85,1,.65);
    assert.equal(resolveFallingBlockEntityOverlap(w,0,1,0,q,1.8,.3),LANDING_SIDE);
    assert.equal(q.x,.85);assert.ok(q.z>1.29);assert.equal(q.y,1);
});
test('teto bloqueia degrau, centro soterrado não desce nem teleporta',()=>{
    const w=makeWorld(),p=body(.5,1.55,.5);
    w.setBlock(0,1,0,ID.GRAVEL);w.setBlock(0,3,0,ID.STONE);
    assert.equal(resolveFallingBlockEntityOverlap(w,0,1,0,p,1.8,.3),LANDING_BURIED);
    assert.deepEqual(p,body(.5,1.55,.5));
    assert.equal(movePlayerAxis(w,p,'y',-2,1.8),true);assert.equal(p.y,1.55);
});
test('contato na face e entidade distante não sofrem deslocamento',()=>{
    const w=makeWorld(),p=body(.5,2,.5);
    assert.equal(resolveFallingBlockEntityOverlap(w,0,1,0,p,1.8,.3),LANDING_CLEAR);
    assert.deepEqual(p,body(.5,2,.5));
});
test('jogador preso caminha para fora por subpassos, sem atravessar parede nova',()=>{
    const w=makeWorld(),p=body();
    w.setBlock(0,1,0,ID.SAND);w.setBlock(0,2,0,ID.GRAVEL);
    assert.equal(isHeadSuffocating(w,p.x,p.y+1.62,p.z),true);
    assert.equal(movePlayerAxis(w,p,'x',.2,1.8),false);assert.ok(p.x>.69);
    assert.equal(movePlayerAxis(w,p,'x',-.1,1.8),true);assert.ok(p.x>.69);
    w.setBlock(1,1,0,ID.STONE);w.setBlock(1,2,0,ID.STONE);
    assert.equal(movePlayerAxis(w,p,'x',2,1.8),true);assert.ok(p.x<.701);
    assert.equal(movePlayerAxis(w,p,'z',1,1.8),false);assert.ok(p.z>1.49);
    assert.equal(p.y,1);assert.equal(collidesInWorld(w,p.x,p.y,p.z,1.8),false);
    assert.equal(isHeadSuffocating(w,p.x,p.y+1.62,p.z),false);
});
test('timer de sufocamento cadenciado, reinicia ao respirar e limita quadro longo',()=>{
    const e={suffocationTimer:0};let damage=0;
    for(let i=0;i<84;i++)damage+=advanceSuffocation(e,.01,true);
    assert.equal(damage,0);assert.equal(advanceSuffocation(e,.01,true),1);
    for(let i=0;i<85;i++)damage+=advanceSuffocation(e,.01,true);
    assert.equal(damage,1);
    advanceSuffocation(e,.6,true);assert.equal(advanceSuffocation(e,.01,false),0);
    assert.equal(e.suffocationTimer,0);assert.equal(advanceSuffocation(e,.6,true),0);
    assert.equal(advanceSuffocation(e,SUFFOCATION_INTERVAL*100,true),1);
});
test('sufocamento só em sólido opaco; armadura não impede dano ambiental',()=>{
    const w=makeWorld();
    for(const type of [ID.SAND,ID.GRAVEL,ID.STONE]){
        w.setBlock(0,2,0,type);assert.equal(isHeadSuffocating(w,.5,2.5,.5),true);
    }
    for(const type of [0,ID.WATER,ID.LEAVES,ID.BED_FOOT]){
        w.setBlock(0,2,0,type);assert.equal(isHeadSuffocating(w,.5,2.5,.5),false);
    }
    assert.equal(damageAfterArmor(1,20,'suffocation',20),1);
    assert.equal(deathTitle('suffocation'),'Você morreu sufocado');
});
test('criatura usa escape gradual do kit e nunca anda para dentro de nova célula',()=>{
    const w=makeWorld(),Creature=createCreatureBaseClass({THREE,BLOCKS,CHUNK_SIZE:16,floorDiv:(n,d)=>Math.floor(n/d)});
    const system=new Creature(w),e={...body(),health:3,heading:0,visualY:1,granularAffected:true};
    w.setBlock(0,1,0,ID.GRAVEL);
    assert.equal(system.moveTo(e,.6,.5),true);assert.equal(e.x,.6);
    assert.equal(system.moveTo(e,.55,.5),false);assert.equal(e.x,.6);
    for(let i=0;i<40;i++)system.escapeBuried(e,.05,i*.05);
    assert.ok(e.x>=1.28);assert.equal(e.y,1);assert.equal(e.suffocationTimer,0);
});
test('criatura soterrada sem saída leva dano do kit e morre no intervalo correto',()=>{
    const w=makeWorld(),Creature=createCreatureBaseClass({THREE,BLOCKS,CHUNK_SIZE:16,floorDiv:(n,d)=>Math.floor(n/d)});
    const system=new Creature(w),e={...body(),health:2,heading:0,visualY:1,granularAffected:true};
    w.setBlock(0,1,0,ID.SAND);
    for(const [x,z] of [[1,0],[-1,0],[0,1],[0,-1]])w.setBlock(x,1,z,ID.STONE);
    // Deslocamento dentro do bloco é permitido, mas a parede para a saída.
    for(let i=0;i<16;i++)system.escapeBuried(e,.05,i*.05);
    assert.equal(e.health,2);
    system.escapeBuried(e,.05,.85);assert.equal(e.health,1);
    for(let i=0;i<17;i++)system.escapeBuried(e,.05,1+i*.05);
    assert.equal(e.health,0);assert.equal(e.dying,true);assert.equal(e.y,1);
    assert.ok(e.hurtUntil>0);
});
test('escape automático também preserva chão e não atravessa nova parede',()=>{
    const w=makeWorld(),p=body();
    w.setBlock(0,1,0,ID.SAND);w.setBlock(1,1,0,ID.STONE);
    for(let i=0;i<25;i++)stepOutOfOverlap(w,p,1.8,.3,.3,.1);
    assert.equal(p.y,1);assert.ok(p.x<=.701);
    assert.equal(collidesInWorld(w,p.x,p.y,p.z,1.8),false);
});
test('integração liga pouso a todos os mobs e dano padrão do jogador',()=>{
    const game=readFileSync(new URL('../src/core/game.js',import.meta.url),'utf8');
    assert.match(game,/onLanded: \(w, x, y, z\) => this\.pushEntitiesOutOf/);
    assert.match(game,/creatureSystem\?\.resolveFallingBlock\(x,y,z\)/);
    assert.match(game,/sheepSystem\?\.resolveFallingBlock\(x,y,z\)/);
    assert.match(game,/resolveFallingBlockEntityOverlap\(this,x,y,z,s,1\.8,\.3\)/);
    assert.match(game,/takeDamage\(suffocation,'suffocation'\)/);
});
