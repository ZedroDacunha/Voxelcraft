import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createSheepLegPixels, createSheepLegCanvas, getSheepLegTexture } from '../src/textures/sheep-leg-textures.js';
import { createSheepSystemClass, SHEEP_LEG_HEIGHT, SHEEP_HOOF_HEIGHT, sheepFootstepMask, sheepGroundStepMask, applySheepFaceFlash } from '../world-sheep.js';
import { createCreatureDust, groundDustKind, GROUND_DUST_COLORS, GROUND_DUST_LIFETIME } from '../world-creature-dust.js';
import { BLOCKS, ID } from '../world-catalog.js';

test('texturas de pelo e casco determinísticas, três cores e um mapa de casco em cache',t=>{
    const old=globalThis.document;let canvases=0;
    t.after(()=>{if(old===undefined)delete globalThis.document;else globalThis.document=old;});
    globalThis.document={createElement(){canvases++;return {getContext(){return {createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:image=>{this.pixels=image.data;}};}};}};
    const api={...THREE};
    for(const coat of ['white','gray','black']){
        const a=createSheepLegPixels(coat),b=createSheepLegPixels(coat);
        assert.deepEqual(a,b);assert.equal(a.length,32*32*4);assert.deepEqual(createSheepLegCanvas(coat).pixels,a);
        for(let i=0;i<a.length;i+=4){assert.equal(a[i+3],255);assert.ok(a[i]>=24&&a[i]<=239);}
        const tex=getSheepLegTexture(api,coat);assert.ok(tex.isCanvasTexture);assert.equal(tex,getSheepLegTexture(api,coat));
        assert.notDeepEqual(a,createSheepLegPixels(coat,'hoof'));
    }
    const hoof=getSheepLegTexture(api,'white','hoof');
    assert.equal(hoof,getSheepLegTexture(api,'black','hoof'));assert.equal(canvases,7);
    assert.deepEqual(createSheepLegPixels('white','hoof'),createSheepLegPixels('black','hoof'));
});
test('casco bipartido possui fenda frontal real, envelope original e sola no chão',()=>{
    const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16}),system=new Sheep({scene:new THREE.Scene()});
    for(const coat of ['white','gray','black'])for(const sheared of [false,true]){
        const m=system.createModel(coat,{sheared});
        m.group.updateMatrixWorld(true);
        for(const leg of m.legs){
            const hoof=leg.getObjectByName('hoof'),shin=leg.getObjectByName('shin');
            assert.equal(leg.position.y,SHEEP_LEG_HEIGHT);
            assert.equal(hoof.scale.y,SHEEP_HOOF_HEIGHT);
            const box=new THREE.Box3().setFromObject(hoof);
            assert.ok(Math.abs(box.min.y)<1e-6);assert.ok(Math.abs(box.max.y-SHEEP_HOOF_HEIGHT)<1e-6);
            assert.ok(Math.abs(box.max.x-box.min.x-.17)<1e-6);
            assert.equal(shin.material.map,getSheepLegTexture(THREE,coat));
            assert.equal(hoof.geometry,system.hoofGeometry);
            // Um raio vertical pela fenda dianteira não atinge queratina.
            const x=leg.position.x,z=leg.position.z+.055;
            const center=new THREE.Raycaster(new THREE.Vector3(x,.15,z),new THREE.Vector3(0,-1,0));
            const toe=new THREE.Raycaster(new THREE.Vector3(x+.045,.15,z),new THREE.Vector3(0,-1,0));
            assert.equal(center.intersectObject(hoof).length,0);assert.ok(toe.intersectObject(hoof).length>0);
        }
    }
});
test('contatos diagonais no cruzamento, sem repetição parado, no ar ou no passeio',()=>{
    assert.equal(sheepFootstepMask(Math.PI-.01,Math.PI+.01),6);
    assert.equal(sheepFootstepMask(2*Math.PI-.01,2*Math.PI+.01),9);
    assert.equal(sheepFootstepMask(Math.PI,Math.PI),0);
    assert.equal(sheepFootstepMask(.1,4*Math.PI),15);
    const a=Math.PI-.01,b=Math.PI+.01;
    assert.equal(sheepGroundStepMask(a,b,.06,.04,true,true,1),6);
    for(const args of [[0,.04,true,true,1],[.02,.04,true,true,1],[.06,.04,false,true,1],[.06,.04,true,false,1],[.06,.04,true,true,0]])
        assert.equal(sheepGroundStepMask(a,b,...args),0);
});
test('poeira de terreno reaproveita pool, tem cor e vida curta e não altera pó luminoso',()=>{
    const scene=new THREE.Scene(),dust=createCreatureDust({THREE,getScene:()=>scene,random:()=>.5,maxParticles:8});
    dust.emit(0,0,0,1);const glow=scene.children[0];
    for(const [i,id] of [ID.GRASS,ID.DIRT,ID.SAND,ID.GRAVEL].entries()){
        assert.equal(groundDustKind(id),i);dust.emitGround(i,0,0,1,i);
        assert.equal(scene.children[i+1].material.color.getHex(),GROUND_DUST_COLORS[i]);
    }
    assert.equal(groundDustKind(ID.WATER),-1);assert.equal(groundDustKind(ID.STONE),-1);
    assert.equal(dust.emitGround(0,0,0,1,-1),0);
    assert.equal(scene.children.length,8);dust.update(GROUND_DUST_LIFETIME+.01);
    assert.equal(dust.count,1);assert.ok(glow.visible);
    dust.emitGround(0,0,0,2,0);dust.clearGround();assert.equal(dust.count,1);
});
test('sistema real emite somente durante fuga rápida e no bloco sob os cascos',()=>{
    let time=0,quality=1,ground=ID.GRASS;const events=[];
    const world={seed:42,scene:new THREE.Scene(),getChunk:()=>({}),generator:{heightAt:()=>10},getBlock:(x,y,z)=>y===10?ground:0};
    const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16,now:()=>time,dustQuality:()=>quality,onFootstep:(...a)=>events.push(a)});
    const system=new Sheep(world);system.nextSpawnAt=Infinity;
    system.spawnSheep({x:0,z:0},11,{at:0,seed:42,attempt:1,member:0,herd:1,leader:true});
    const e=system.entities[0],player={pos:{x:0,z:14},vel:{x:0,z:0},crouching:true};
    function run(n){for(let i=0;i<n;i++){time+=.025;system.update(.025,player,true,{day:1});}}
    run(80);assert.equal(events.length,0);
    e.grazeT=null;e.fleeUntil=time+10;e.fleeFrom={x:e.x,z:e.z-5};e.heading=0;e.speed=1.55;
    run(60);assert.ok(events.length>0);assert.ok(events.every(v=>v[1]===11.018&&v[3]===2&&v[4]===0));
    events.length=0;quality=0;run(40);assert.equal(events.length,0);
    quality=1;ground=ID.STONE;run(40);assert.equal(events.length,0);
});
test('materiais de patas recebem flash individual, são reutilizados na tosquia e descartados',()=>{
    const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16}),system=new Sheep({scene:new THREE.Scene()});
    const spawn=(x)=>system.spawnSheep({x,z:0},10,{at:0,seed:42,attempt:1,member:0,herd:1,leader:true});
    spawn(0);spawn(2);const [a,b]=system.entities;
    const leg=a.faceMaterials.leg,hoof=a.faceMaterials.hoof;
    assert.equal(leg.map,b.faceMaterials.leg.map);assert.notEqual(leg,b.faceMaterials.leg);
    applySheepFaceFlash(a,1);assert.ok(leg.emissive.r>.8&&hoof.emissive.r>.8);assert.equal(b.faceMaterials.leg.emissive.r,0);
    system.setSheared(a,true,2);assert.equal(a.faceMaterials.leg,leg);assert.equal(a.faceMaterials.hoof,hoof);
    let disposed=0;leg.addEventListener('dispose',()=>disposed++);hoof.addEventListener('dispose',()=>disposed++);
    system.removeEntity(a);assert.equal(disposed,2);
});
