import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID } from '../world-catalog.js';
import { CHUNK_SIZE as S, WORLD_HEIGHT as H } from '../world-save-settings.js';
import { createDirtyMeshSelector,createMeshFrameBudget,markChunkDirty,extractChunkMeshSnapshot,buildChunkMeshBuffers,meshResultTransfers } from '../src/world/world-mesher.js';
import { updateChunkGeometry } from '../world-mesh-buffers.js';
import { createHeldPointLight,updateHeldPointLight } from '../world-point-lights.js';
import { syncVoxelMaterialMap } from '../world-lighting-effects.js';
import { createPlayerLighting } from '../src/player/player-lighting.js';
import { raycastVoxels } from '../world-raycast.js';
import { worldFixture } from './helpers/world-fixture.mjs';

test('dedup, prioridade da interação, frustum e distância sem ordenar fila',()=>{
    const dirty=new Set(),a={cx:1,cz:0},b={cx:3,cz:0},c={cx:4,cz:0};
    markChunkDirty(dirty,a);markChunkDirty(dirty,a);markChunkDirty(dirty,b);markChunkDirty(dirty,c);
    assert.equal(dirty.size,3);
    const selector=createDirtyMeshSelector(dirty,()=>true,chunk=>chunk!==a);
    assert.equal(selector.next(0,0),b);
    markChunkDirty(dirty,c,2);selector.invalidate();assert.equal(selector.next(0,0),c);
    dirty.delete(c);selector.invalidate();assert.equal(selector.next(0,0),b);
});
test('budget não inicia trabalho normal fora de 3.5 ms, mantém apenas uma exceção',()=>{
    let time=0;
    const budget=createMeshFrameBudget(()=>time);budget.begin();
    assert.equal(budget.remaining,3.5);assert.ok(budget.canStart());
    time=3.5;assert.equal(budget.canStart(),false);
    assert.equal(budget.takeUrgent(),true);assert.equal(budget.takeUrgent(),false);
    budget.begin();budget.consume();budget.consume();assert.equal(budget.canStart(),false);
    assert.ok(budget.takeUrgent());
});
test('busca incremental retoma após deadline',()=>{
    let clock=0;
    const list=new Set(Array.from({length:8},(_,cx)=>({cx:8-cx,cz:0})));
    const select=createDirtyMeshSelector(list,()=>{clock++;return true;},null,()=>clock);
    assert.equal(select.next(0,0,2),null);assert.equal(select.exhausted,false);
    assert.equal(select.next(0,0,20).cx,1);
});
test('World.update atende um chunk urgente e vizinhos ficam na fila',()=>{
    let clock=0;
    const world=worldFixture({FRAME_BUDGET_MS:7,updateWorldLightingEffects() {},performance:{now:()=>clock}});
    const a={cx:0,cz:0},b={cx:1,cz:0},c={cx:0,cz:1};
    const meshed=[];
    Object.assign(world,{genQueue:[],lastPcx:0,lastPcz:0,hasAllNeighbors:()=>true,
        meshBudget:createMeshFrameBudget(()=>clock),
        meshSelector:createDirtyMeshSelector(world.dirty,()=>true,null,()=>clock),
        meshChunk(chunk){meshed.push(chunk);this.dirty.delete(chunk);clock+=4;}});
    world.chunks.set('0,0',a);world.markChunkDirty(b);world.markChunkDirty(c);
    world.prioritizePlayerMesh(0,0);world.prioritizePlayerMesh(0,0);
    world.update(0,0);assert.deepEqual(meshed,[a]);assert.equal(world.meshPending,2);assert.equal(world.lastMeshMs,4);
    world.update(0,0);assert.equal(meshed.length,2);
    world.update(0,0);assert.equal(meshed.length,3);assert.equal(world.meshPending,0);
});
function chunk(){return {cx:0,cz:0,maxY:5,data:new Uint8Array(S*S*H),skyLight:new Uint8Array(S*S*H).fill(15),blockLight:new Uint8Array(S*S*H)};}
test('scratch síncrono emprestado mantém buffers; geometria e Worker têm memória independente',()=>{
    const c=chunk(),scratch={},ss={};c.data[5*S*S+3+3*S]=ID.STONE;
    const snap=()=>extractChunkMeshSnapshot(c,()=>null,{scratch:ss});
    const first=buildChunkMeshBuffers(snap(),scratch,true),positions=first.positions.buffer,indices=first.indices.buffer,voxelBuffer=ss.voxels.buffer;
    const geometry=updateChunkGeometry(THREE,null,first),attr=geometry.attributes.position;
    assert.notEqual(attr.array.buffer,positions);
    const expected=attr.array.slice();
    c.data[5*S*S+3+3*S]=0;c.data[5*S*S+4+3*S]=ID.STONE;
    const next=buildChunkMeshBuffers(snap(),scratch,true);
    assert.equal(next.positions.buffer,positions);assert.equal(next.indices.buffer,indices);assert.equal(ss.voxels.buffer,voxelBuffer);
    assert.deepEqual(attr.array,expected);
    assert.equal(updateChunkGeometry(THREE,geometry,next),geometry);assert.equal(geometry.attributes.position,attr);
    assert.equal(attr.count,next.vertexCount);
    const packet=buildChunkMeshBuffers(extractChunkMeshSnapshot(c,()=>null),scratch);
    structuredClone(packet,{transfer:meshResultTransfers(packet)});
    assert.ok(scratch.positions.byteLength>0);assert.ok(ss.voxels.byteLength>0);geometry.dispose();
});
test('crescimento geométrico reserva capacidade e count exclui cauda antiga',()=>{
    const c=chunk(),scratch={};
    const build=()=>buildChunkMeshBuffers(extractChunkMeshSnapshot(c,()=>null),scratch,true);
    const put=x=>c.data[5*S*S+3*S+x]=ID.STONE;
    put(3);let geometry=updateChunkGeometry(THREE,null,build());put(6);
    geometry=updateChunkGeometry(THREE,geometry,build());
    const attr=geometry.attributes.position,index=geometry.index;
    c.data[5*S*S+3*S+6]=0;const small=build();
    assert.equal(updateChunkGeometry(THREE,geometry,small),geometry);
    assert.equal(geometry.attributes.position,attr);assert.equal(geometry.index,index);
    assert.equal(attr.count,small.vertexCount);assert.equal(index.count,small.indices.length);
    assert.equal(geometry.drawRange.count,small.indices.length);geometry.dispose();
});
test('luz fixa e versões de material estáveis ao alternar tocha e textura equivalente',()=>{
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(),light=createHeldPointLight(THREE,scene);
    for(let i=0;i<30;i++){
        updateHeldPointLight(light,camera,i%2?ID.TORCH:ID.STONE,false,i);
        assert.deepEqual(scene.children,[light]);assert.equal(light.intensity>0,Boolean(i%2));
    }
    const source=new THREE.MeshLambertMaterial({map:new THREE.Texture()}),copy=source.clone(),version=copy.version;
    source.map=new THREE.Texture();syncVoxelMaterialMap(copy,source);assert.equal(copy.version,version);
    source.map=null;syncVoxelMaterialMap(copy,source);assert.equal(copy.version,version+1);
    const lighting=createPlayerLighting(THREE);const [warm]=lighting.warmupMaterials([source]);
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(),source);
    lighting.syncHeld(ID.STONE,mesh,null);assert.equal(mesh.material,warm);
    lighting.syncHeld(0,null,null);lighting.syncHeld(ID.STONE,mesh,null);assert.equal(mesh.material,warm);
    lighting.dispose();mesh.geometry.dispose();source.dispose();copy.dispose();
});
test('DDA aceita objeto de saída reaproveitado, sem mudar resultado padrão',()=>{
    const origin={x:.5,y:.5,z:.5},dir={x:1,y:0,z:0},access={getBlock:x=>x===2?ID.STONE:0},out={};
    const expected=raycastVoxels(origin,dir,5,access);
    assert.equal(raycastVoxels(origin,dir,5,access,out),out);assert.deepEqual(out,expected);
});
