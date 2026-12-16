import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID,BLOCKS } from '../world-catalog.js';
import { createSheepSystemClass,applySheepLegPose,sheepJointPose,applyLambGrowth,applySheepFaceFlash,
    SHEEP_LEG_HEIGHT,SHEEP_KNEE_HEIGHT,SHEEP_HOOF_HEIGHT,SHEEP_WANDER_SPEED,SHEEP_FLEE_SPEED,
    SHEEP_STRIDE_PER_BLOCK,sheepFootstepMask } from '../world-sheep.js';
const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16});
const make=()=>new Sheep({scene:new THREE.Scene()});
const deg=r=>r*180/Math.PI;
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);

test('quatro cadeias de dois pivôs preservam a sola e o casco bipartido',()=>{
    const system=make();
    for(const coat of ['white','gray','black'])for(const sheared of [false,true]){
        const m=system.createModel(coat,{sheared});
        assert.equal(m.legs.length,4);assert.equal(m.knees.length,4);
        m.group.updateMatrixWorld(true);
        for(let i=0;i<4;i++){
            const hip=m.legs[i],knee=m.knees[i],hoof=m.hooves[i];
            assert.equal(knee.parent,hip);assert.equal(hoof.parent,knee);
            assert.equal(m.upperLegs[i].parent,hip);assert.equal(m.lowerLegs[i].parent,knee);
            near(hip.position.y,SHEEP_LEG_HEIGHT);near(knee.position.y,-SHEEP_KNEE_HEIGHT);
            assert.equal(hoof.geometry,system.hoofGeometry);
            assert.equal(hoof.scale.y,SHEEP_HOOF_HEIGHT);
            near(new THREE.Box3().setFromObject(hoof).min.y,0);
        }
    }
});
test('flexão aérea, extensão antes do contato e microflexão de apoio',()=>{
    for(let i=0;i<4;i++){
        const offset=i===0||i===3?0:Math.PI;
        const calm=sheepJointPose(1.5*Math.PI-offset,i,SHEEP_WANDER_SPEED);
        const run=sheepJointPose(1.5*Math.PI-offset,i,SHEEP_FLEE_SPEED);
        assert.ok(deg(calm.kneeAngle)>=22&&deg(calm.kneeAngle)<=32);
        assert.ok(deg(run.kneeAngle)>=45&&deg(run.kneeAngle)<=55);
        assert.ok(run.soleY>calm.soleY&&calm.soleY>0);
        const contact=sheepJointPose(-offset,i,SHEEP_FLEE_SPEED);
        assert.ok(contact.stance&&deg(contact.kneeAngle)>=4&&deg(contact.kneeAngle)<=8);
        near(contact.soleY,0);
        const before=sheepJointPose(2*Math.PI-.001-offset,i,SHEEP_FLEE_SPEED);
        near(before.kneeAngle,contact.kneeAngle,.001);
        near(before.soleZ,contact.soleZ,.001);
    }
});
test('apoio percorre distância real e contato diagonal preserva a fase da poeira',()=>{
    const a=sheepJointPose(0,0,.55),b=sheepJointPose(Math.PI-.00001,0,.55);
    near(a.soleZ-b.soleZ,Math.PI/SHEEP_STRIDE_PER_BLOCK,1e-5);
    assert.equal(sheepFootstepMask(-.01,.01),9);
    assert.equal(sheepFootstepMask(Math.PI-.01,Math.PI+.01),6);
    for(let n=0;n<120;n++) {
        const p=n*Math.PI*2/120;
        for(let i=0;i<4;i++){const pose=sheepJointPose(p,i,1.55);if(pose.stance)near(pose.soleY,0);else assert.ok(pose.soleY>=-1e-8);}
    }
});
test('sola realmente nivelada no modelo adulto e juvenil, sem penetrar o chão',()=>{
    const system=make();
    for(const progress of [0,.5,1]){
        const m=system.createModel('white',{isBaby:true});
        applyLambGrowth(m,progress);
        for(let n=0;n<32;n++){
            const phase=n*Math.PI*2/32;
            applySheepLegPose(m,phase,1.55,1);
            m.group.updateMatrixWorld(true);
            for(let i=0;i<4;i++){
                const pose=m.legs[i].userData.jointPose;
                const box=new THREE.Box3().setFromObject(m.hooves[i],true);
                near(box.min.y,pose.soleY*m.sizeScale,1e-6);
                assert.ok(box.min.y>=-1e-6);
            }
        }
        applySheepLegPose(m,0,0,0);
        m.group.updateMatrixWorld(true);
        for(const hoof of m.hooves)near(new THREE.Box3().setFromObject(hoof).min.y,0);
    }
});
test('degrau acentua as patas da frente, pasto flexiona pouco e repouso é exato',()=>{
    const m=make().createModel();
    applySheepLegPose(m,Math.PI/2,.55,1,0,1);
    const front=m.knees[0].rotation.x,rear=m.knees[2].rotation.x;
    applySheepLegPose(m,Math.PI/2,.55,1,0,0);
    assert.ok(front>m.knees[0].rotation.x+.2);near(rear,m.knees[2].rotation.x);
    const bob=applySheepLegPose(m,0,0,0,1);
    assert.ok(bob<0);assert.ok(m.knees[0].rotation.x>0);near(m.knees[2].rotation.x,0);
    applySheepLegPose(m,2,0,0);
    for(let i=0;i<4;i++){near(m.knees[i].rotation.x,0);near(m.legs[i].rotation.x,0);near(m.legs[i].position.y,SHEEP_LEG_HEIGHT);}
});
test('segmentos usam o mesmo material individual e o clarão não vaza',()=>{
    const system=make(),a=system.createModel('white'),b=system.createModel('white');
    applySheepFaceFlash(a,1);
    for(let i=0;i<4;i++){
        assert.equal(a.upperLegs[i].material,a.lowerLegs[i].material);
        assert.ok(a.upperLegs[i].material.emissive.r>.8);
        assert.ok(a.hooves[i].material.emissive.r>.8);
        assert.equal(b.upperLegs[i].material.emissive.r,0);
    }
});
