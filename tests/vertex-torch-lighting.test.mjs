import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import { ID, BLOCKS } from '../world-catalog.js';
import { rebuildLocalBlockLight } from '../world-light-region.js';
import { averageCornerLight, sampleVoxelLight } from '../src/world/world-lighting.js';
import { updateCreatureVoxelLighting } from '../world-creature-base.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';
import { CHUNK_SIZE as S, WORLD_HEIGHT as H } from '../world-save-settings.js';
import { extractChunkMeshSnapshot, buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { readCoreSource } from './helpers/core-source.mjs';

const key=(x,y,z)=>[x,y,z].join(',');
function world(){
    const types=new Map(),lights=new Map();
    const read=(x,y,z)=>({type:types.get(key(x,y,z))??0,light:lights.get(key(x,y,z))??0});
    const rebuild=(x,y,z)=>rebuildLocalBlockLight({x,y,z,read,
        emission:type=>BLOCKS[type]?.light??0,
        attenuation:type=>type===0||BLOCKS[type]?.solid===false?1:0,
        write:(x,y,z,v)=>lights.set(key(x,y,z),v)});
    return {types,lights,read,rebuild};
}

test('tocha acende e apaga localmente, gradiente 14..0, emissor vizinho preservado',()=>{
    const w=world();
    w.types.set(key(0,0,0),ID.TORCH);
    const r=w.rebuild(0,0,0);
    assert.ok(r.visited<5000);
    for(let x=0;x<=15;x++)assert.equal(w.read(x,0,0).light,Math.max(0,14-x));
    w.types.set(key(15,0,0),ID.TORCH);w.rebuild(15,0,0);
    w.types.delete(key(0,0,0));w.rebuild(0,0,0);
    for(let x=0;x<=15;x++)assert.equal(w.read(x,0,0).light,Math.max(0,14-Math.abs(15-x)));
    w.types.delete(key(15,0,0));w.rebuild(15,0,0);
    assert.ok([...w.lights.values()].every(v=>v===0));
});
test('oclusão bloqueia a diagonal e não deixa atravessar pedra',()=>{
    assert.equal(averageCornerLight(0,0,0,15,true,true),0);
    assert.equal(averageCornerLight(12,10,8,6,false,false),.6);
    const w=world();w.types.set(key(0,0,0),ID.TORCH);
    for(let y=-14;y<=14;y++)for(let z=-14;z<=14;z++)w.types.set(key(1,y,z),ID.STONE);
    w.rebuild(0,0,0);assert.equal(w.read(2,0,0).light,0);
});
test('interpolação dos canais separados nos centros de voxels',()=>{
    const read=x=>({sky:15,block:x===0?14:12});
    // O `out` carrega também a matiz da luz artificial (Etapa 2 do cogumelo):
    // sem célula colorida a força é 0 e o campo fica nulo — só o âmbar entra.
    const flat={sky:1,block:0,hue:null,hueStrength:0};
    assert.deepEqual(sampleVoxelLight(.5,.5,.5,read),{...flat,block:14/15});
    assert.deepEqual(sampleVoxelLight(1,.5,.5,read),{...flat,block:13/15});
    assert.deepEqual(sampleVoxelLight(1.5,.5,.5,read),{...flat,block:12/15});
});
test('o núcleo de produção interpola a luz artificial em faces e conserva RGB de céu',()=>{
    const c={cx:0,cz:0,maxY:4,data:new Uint8Array(S*S*H),skyLight:new Uint8Array(S*S*H),blockLight:new Uint8Array(S*S*H)};
    const at=(x,y,z)=>x+z*S+y*S*S;
    c.data[at(5,4,5)]=ID.STONE;
    for(let z=3;z<=7;z++)for(let x=3;x<=7;x++)c.blockLight[at(x,5,z)]=14-x;
    const result=buildChunkMeshBuffers(extractChunkMeshSnapshot(c,()=>null));
    const top=[];
    for(let i=0;i<result.vertexCount;i++)if(result.normals[i*3+1]===1)top.push(i);
    assert.equal(top.length,4);
    // `torchInfluence` é vec2 (tocha, fornalha): o canal da tocha fica em i*2.
    const samples=top.map(i=>result.torchInfluence[i*2]);
    assert.ok(Math.max(...samples)>Math.min(...samples));
    assert.ok(Math.max(...samples)-Math.min(...samples)<.1);
    for(const i of top)assert.ok(Math.abs(result.colors[i*3]-.18)<1e-6);
});
test('emissão no shader independe do ciclo solar e o material de objetos é isolado',()=>{
    const source=new THREE.MeshLambertMaterial();
    const root=new THREE.Group(), mesh=new THREE.Mesh(new THREE.BoxGeometry(),source);
    root.add(mesh);const scene=new THREE.Scene();scene.add(root);
    updateCreatureVoxelLighting(THREE,root,{sky:0,block:.75});
    assert.notEqual(mesh.material,source);
    const shader={uniforms:{},fragmentShader:'#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>'};
    mesh.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uVoxelObjectLight.value.y,.75);
    assert.match(shader.fragmentShader,/totalEmissiveRadiance \+= voxelObjectAlbedo/);
    updateCreatureVoxelLighting(THREE,root,{sky:1,block:0});
    assert.equal(shader.uniforms.uVoxelObjectLight.value.y,0);
    scene.remove(root);assert.equal(mesh.material,source);
    const terrain=new THREE.MeshLambertMaterial();
    configureTorchFlicker(terrain);
    const program={uniforms:{},vertexShader:'#include <common>\n#include <color_vertex>',fragmentShader:'#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>'};
    terrain.onBeforeCompile(program);
    assert.match(program.fragmentShader,/totalEmissiveRadiance \+= voxelTorchAlbedo/);
});
test('jogo não instancia luzes adicionais em modelos; prioridade local sem remalha síncrona',()=>{
    const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
    const game=readCoreSource();
    assert.doesNotMatch(game,/new THREE\.PointLight|updateEmitterLights|scanNearbyEmitters/);
    assert.doesNotMatch(read('world-held-torch.js'),/new THREE\.PointLight/);
    assert.equal((read('world-point-lights.js').match(/new THREE\.PointLight/g)??[]).length,1);
    assert.match(game,/this\.markChunkDirty\(c,1\)/);
    assert.match(game,/world\.queueLocalLight\(x,y,z\)/);
});
