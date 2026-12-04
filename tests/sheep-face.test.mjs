import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createSheepFacePixels, createSheepFaceCanvas, getSheepFaceTexture } from '../src/textures/sheep-face-textures.js';
import { createSheepSystemClass, sheepBlinkFor, sheepGrazeBlink, applySheepFacePose, applySheepFaceFlash } from '../world-sheep.js';
import { BLOCKS, ID } from '../world-catalog.js';
const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16});
const make=()=>new Sheep({scene:new THREE.Scene()});

test('pele, focinho e orelha são determinísticos nas três cores, com cache singleton',t=>{
    const previous=globalThis.document;let count=0;
    t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
    globalThis.document={createElement(){count++;return {getContext(){return {
        createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:image=>{this.pixels=image.data;}
    };}};}};
    const api={...THREE};
    for(const coat of ['white','gray','black'])for(const part of ['face','muzzle','ear']){
        const a=createSheepFacePixels(coat,part),b=createSheepFacePixels(coat,part);
        assert.deepEqual(a,b);assert.equal(a.length,4096);
        for(let i=0;i<a.length;i+=4){assert.equal(a[i+3],255);for(let c=0;c<3;c++)assert.ok(a[i+c]>=19&&a[i+c]<=239);}
        const canvas=createSheepFaceCanvas(coat,part);assert.deepEqual(canvas.pixels,a);
        const tex=getSheepFaceTexture(api,coat,part);assert.ok(tex.isCanvasTexture);assert.equal(tex,getSheepFaceTexture(api,coat,part));
        a.fill(0);assert.deepEqual(createSheepFacePixels(coat,part),b);
    }
    assert.equal(count,18);
    const muzzle=createSheepFacePixels('white','muzzle');
    const red=(x,y)=>muzzle[(y*32+x)*4];
    assert.ok(red(10,12)<red(16,12)-25 && red(22,12)<red(16,12)-25);
});
test('focinho volumétrico, mandíbula, pálpebras e forros articulados nas três cores e após tosquia',()=>{
    const system=make();
    for(const coat of ['white','gray','black'])for(const sheared of [false,true]){
        const m=system.createModel(coat,{sheared});
        assert.ok(m.muzzle.scale.z>.09);assert.ok(m.jaw.isMesh);
        assert.equal(m.muzzle.parent,m.head);assert.equal(m.muzzle.material.map,getSheepFaceTexture(THREE,coat,'muzzle'));
        assert.equal(m.eyes.length,2);assert.equal(m.pupils.length,2);assert.equal(m.lids.length,2);
        assert.ok(m.pupils.every(p=>p.scale.x>p.scale.y*2));
        for(const ear of m.ears){assert.equal(ear.parent,m.head);const inner=ear.getObjectByName('ear-inner');assert.ok(inner?.isMesh);assert.equal(inner.material.map,getSheepFaceTexture(THREE,coat,'ear'));}
        assert.equal(Boolean(m.head.getObjectByName('topknot')),!sheared);
    }
});
test('piscadas naturais são breves, independentes e reabrem; golpe e pastagem fecham olhos',()=>{
    let count=0,different=0;
    for(let i=0;i<2000;i++){const t=i*.01,a=sheepBlinkFor(t,1),b=sheepBlinkFor(t,2);assert.ok(a>=0&&a<=1);if(a>.7)count++;if(Math.abs(a-b)>.5)different++;}
    assert.ok(count>10&&count<200);assert.ok(different>10);
    const m=make().createModel('white');m.id=1;
    applySheepFacePose(m,0,.016,0,false,-1,1);
    assert.ok(m.lids.every(l=>l.visible&&Math.abs(l.scale.y-.052)<1e-9));assert.ok(m.glints.every(g=>!g.visible));
    applySheepFacePose(m,0,.016,0,false,.18,0);assert.equal(sheepGrazeBlink(.18),1);
    assert.ok(m.lids.every(l=>l.visible));
    let t=0;while(sheepBlinkFor(t,1)>.001)t+=.01;
    applySheepFacePose(m,t,.016,0,false,-1,0);
    assert.ok(m.lids.every(l=>!l.visible));assert.ok(m.glints.every(g=>g.visible));
});
test('orelha aponta à frente na curiosidade e para trás na fuga, sem mudar o tremor Z',()=>{
    const m=make().createModel('gray'),z=m.ears.map(e=>e.rotation.z);
    for(let i=0;i<60;i++)applySheepFacePose(m,0,1/60,1,false);
    for(const e of m.ears)assert.ok(-e.rotation.y*e.userData.side>.20);
    for(let i=0;i<60;i++)applySheepFacePose(m,0,1/60,0,true);
    for(const e of m.ears)assert.ok(e.rotation.y*e.userData.side>.26);
    assert.deepEqual(m.ears.map(e=>e.rotation.z),z);
});
test('clarão individual, tosquia reutiliza materiais, despawn descarta clones e não texturas',()=>{
    const system=make();
    system.spawnSheep({x:0,z:0},10,{at:0,seed:42,attempt:1,member:0,herd:1,leader:true});
    system.spawnSheep({x:2,z:0},10,{at:0,seed:42,attempt:1,member:0,herd:1,leader:false});
    const [a,b]=system.entities,materials=a.faceMaterials;
    assert.notEqual(materials,b.faceMaterials);assert.equal(materials.face.map,b.faceMaterials.face.map);
    applySheepFaceFlash(a,1);assert.ok(materials.all.every(m=>m.emissive.r>.8));assert.ok(b.faceMaterials.all.every(m=>m.emissive.r===0));
    const result=system.takeHit(a,{at:1,damage:1,knockback:0});
    assert.ok(result&&!result.killed);
    applySheepFacePose(a,1,.016,0,true,-1,1);assert.ok(a.lids.every(l=>l.visible));
    system.setSheared(a,true,2);assert.equal(a.faceMaterials,materials);
    let disposed=0,textureDisposed=0;for(const m of materials.all)m.addEventListener('dispose',()=>disposed++);
    materials.face.map.addEventListener('dispose',()=>textureDisposed++);
    system.removeEntity(a);assert.equal(disposed,materials.all.length);assert.equal(textureDisposed,0);
    assert.equal(system.entities.length,1);assert.equal(b.faceMaterials.face.map,materials.face.map);
});
