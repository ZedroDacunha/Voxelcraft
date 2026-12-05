import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { precompileWorldShaders } from '../world-shader-precompile.js';

test('compileAsync usa materiais reais, inclusive invisíveis e instanciados, e a cena alvo', async()=>{
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
    const geometry=new THREE.BoxGeometry(),material=new THREE.MeshLambertMaterial({map:new THREE.Texture()});
    const mesh=new THREE.Mesh(geometry,material);mesh.visible=false;
    scene.add(mesh,new THREE.InstancedMesh(geometry,material,1),new THREE.PointLight());
    let disposals=0;for(const resource of [geometry,material,material.map])resource.addEventListener('dispose',()=>disposals++);
    const calls=[], old={};let target=old;
    const renderer={getRenderTarget:()=>target,setRenderTarget:value=>{target=value;},
        async compileAsync(warm,cam,real){assert.equal(cam,camera);assert.equal(real,scene);calls.push(...warm.children);}};
    const count=await precompileWorldShaders(THREE,renderer,{passes:[{scene,camera}],yieldFrame:async()=>{}});
    assert.equal(count,2);assert.ok(calls.some(x=>x.isInstancedMesh));
    assert.ok(calls.every(x=>x.material===material&&x.geometry===geometry));
    assert.equal(disposals,0);assert.equal(target,old);assert.equal(scene.children.length,3);
});
test('fallback compile em lotes e libera somente dummy inclusive em erro',async()=>{
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
    const materials=[new THREE.MeshBasicMaterial(),new THREE.MeshLambertMaterial()];
    let calls=0,yields=0,dummyDisposals=0;
    const renderer={compile(warm){calls++;warm.children[0].geometry.addEventListener('dispose',()=>dummyDisposals++);}};
    await precompileWorldShaders(THREE,renderer,{passes:[{scene,camera,extras:materials}],batchSize:1,yieldFrame:async()=>{yields++;}});
    assert.equal(calls,2);assert.equal(yields,2);assert.equal(dummyDisposals,2);
    await assert.rejects(precompileWorldShaders(THREE,{compile(){throw Error('GPU');}},{passes:[{scene,camera,extras:materials}]}),/GPU/);
});
