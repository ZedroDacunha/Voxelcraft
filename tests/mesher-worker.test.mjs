import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID,BLOCKS } from '../world-catalog.js';
import { createFallingBlocksSystem } from '../src/world/world-falling-blocks.js';
import {CHUNK_SIZE as S,WORLD_HEIGHT as H} from '../world-save-settings.js';
import {extractChunkMeshSnapshot,buildChunkMeshBuffers,meshSnapshotTransfers,meshResultTransfers,createChunkMeshQueue,markChunkDirty,compareMeshPriority} from '../src/world/world-mesher.js';
import {updateChunkGeometry} from '../world-mesh-buffers.js';
import {createMesherWorkerHandler} from '../src/world/world-mesher-worker.js';
const chunk=(cx=0,cz=0)=>({cx,cz,maxY:5,revision:0,data:new Uint8Array(S*S*H),skyLight:new Uint8Array(S*S*H).fill(15),blockLight:new Uint8Array(S*S*H)});
const put=(c,x,y,z,id)=>c.data[x+z*S+y*S*S]=id;
const emptyNeighbors=()=>new Map();
const snapshot=(c,neighbors=emptyNeighbors())=>extractChunkMeshSnapshot(c,(x,z)=>neighbors.get(x+','+z));
test('halo: face interna não existe e buffers são determinísticos, sem tocar dados vivos',()=>{
    const a=chunk(),b=chunk(1,0),map=new Map([['0,0',a],['1,0',b]]);
    // Fornece vizinhos vazios, para não usar a parede de chunk ausente.
    for(let x=-1;x<=2;x++)for(let z=-1;z<=1;z++)if(!map.has(x+','+z))map.set(x+','+z,chunk(x,z));
    put(a,S-1,5,8,ID.STONE);put(b,0,5,8,ID.STONE);
    const snap=snapshot(a,map),buf=buildChunkMeshBuffers(snap);
    assert.equal(buf.vertexCount,20);assert.equal(buildChunkMeshBuffers(snapshot(b,map)).vertexCount,20);
    assert.deepEqual(buf,buildChunkMeshBuffers(snap));
    const copy=structuredClone(snap,{transfer:meshSnapshotTransfers(snap)});
    assert.equal(snap.voxels.byteLength,0);assert.ok(a.data.byteLength>0);
    const result=buildChunkMeshBuffers(copy);
    const transferred=structuredClone(result,{transfer:meshResultTransfers(result)});
    assert.equal(result.positions.byteLength,0);assert.deepEqual(transferred,buf);
});
function fake(){
    const worker={postMessage(data,transfer){this.data=structuredClone(data,{transfer});},terminate(){this.terminated=true;}};
    const live=new Set(),dirty=new Set(),applied=[];let clock=0;
    const q=createChunkMeshQueue({workerFactory:()=>worker,current:c=>live.has(c),redirty:c=>dirty.add(c),apply:(c,r)=>{applied.push(c);clock+=1.6;assert.equal(c.revision,r.revision);},now:()=>clock});
    return {worker,live,dirty,applied,q,reply(){const d=worker.data;worker.onmessage({data:{jobId:d.jobId,result:buildChunkMeshBuffers(d.snapshot)}});}};
}
test('revisão invalida resposta durante voo e após ficar pronta; unload impede rollback',()=>{
    const a=fake(),c=chunk();a.live.add(c);
    a.q.dispatch(c,snapshot(c));markChunkDirty(a.dirty,c);a.reply();assert.equal(a.q.drain(0,0),0);
    a.q.dispatch(c,snapshot(c));a.reply();markChunkDirty(a.dirty,c);assert.equal(a.q.drain(0,0),0);
    a.q.dispatch(c,snapshot(c));a.reply();a.live.delete(c);assert.equal(a.q.drain(0,0),0);
    assert.equal(a.applied.length,0);
});
test('prioridade direta, distância, teto de uploads e erro com reencaminhamento',()=>{
    const a=fake(),near=chunk(1,0),far=chunk(8,0),urgent=chunk(9,0);
    for(const c of [near,far,urgent])a.live.add(c);
    markChunkDirty(a.dirty,urgent,2);
    assert.deepEqual([far,urgent,near].sort((x,y)=>compareMeshPriority(x,y,0,0)),[urgent,near,far]);
    a.q.dispatch(far,snapshot(far));a.reply();a.q.dispatch(urgent,snapshot(urgent));a.reply();
    assert.equal(a.q.canDispatch,false);assert.equal(a.q.drain(0,0,1),1);assert.deepEqual(a.applied,[urgent]);
    a.q.dispatch(near,snapshot(near));a.reply();assert.equal(a.q.drain(0,0,2,1),1);
    assert.deepEqual(a.applied,[urgent,near]);assert.equal(a.q.drain(0,0),1);
    a.q.dispatch(near,snapshot(near));a.worker.onerror();assert.ok(a.dirty.has(near));assert.equal(a.q.available,false);
});
test('fallback sem Worker e reconstrução pelo mesmo núcleo',()=>{
    const q=createChunkMeshQueue({workerFactory(){throw Error('CSP');},current:()=>true,redirty(){},apply(){}});
    assert.equal(q.available,false);assert.equal(q.canDispatch,false);
    const c=chunk();put(c,3,5,3,ID.STONE);assert.equal(buildChunkMeshBuffers(snapshot(c)).vertexCount,24);
});
test('geometria reutilizada, drawRange e limites só dos vértices vivos; cresce e libera uma vez',()=>{
    const c=chunk();put(c,3,5,3,ID.STONE);put(c,8,5,8,ID.STONE);
    const first=buildChunkMeshBuffers(snapshot(c)),g=updateChunkGeometry(THREE,null,first),attr=g.attributes.position;
    let disposed=0;g.addEventListener('dispose',()=>disposed++);
    put(c,8,5,8,0);const small=buildChunkMeshBuffers(snapshot(c));
    assert.equal(updateChunkGeometry(THREE,g,small),g);assert.equal(g.attributes.position,attr);
    assert.equal(g.drawRange.count,small.indices.length);assert.equal(g.boundingBox.max.x,4);assert.equal(disposed,0);
    put(c,8,5,8,ID.STONE);put(c,12,5,12,ID.STONE);
    const larger=updateChunkGeometry(THREE,g,buildChunkMeshBuffers(snapshot(c)));
    assert.notEqual(larger,g);assert.equal(disposed,1);larger.dispose();
});

test('resposta em voo não reaplica revisão já construída por interação imediata',()=>{
    const a=fake(),c=chunk();a.live.add(c);
    a.q.dispatch(c,snapshot(c));c.appliedMeshRevision=c.revision;a.reply();
    assert.equal(a.q.drain(0,0),0);assert.equal(a.dirty.size,0);
    markChunkDirty(a.dirty,c);a.q.dispatch(c,snapshot(c));a.reply();c.appliedMeshRevision=c.revision;
    a.dirty.clear();assert.equal(a.q.drain(0,0),0);assert.equal(a.dirty.size,0);
});

test('handoff granular adia visibilidade e física até a revisão da origem, mantém pouso até revisão final',()=>{
    let now=0;const cells=new Map([['0,0,0',ID.STONE],['0,3,0',ID.SAND]]),callbacks=[];
    const scene=new THREE.Scene(),geometry=new THREE.BoxGeometry(1,1,1),material=new THREE.MeshBasicMaterial();
    const key=(x,y,z)=>[x,y,z].join(',');
    const world={scene,getBlock:(x,y,z)=>cells.get(key(x,y,z))??0,
        setBlock(x,y,z,id){cells.set(key(x,y,z),id);return true;}};
    const falling=createFallingBlocksSystem({BLOCKS,ID,WORLD_HEIGHT:H,THREE,buildCubeGeo:()=>geometry,material,
        now:()=>now,remesh:(w,x,y,z,done)=>{callbacks.push(done);return true;}});
    falling.scheduleGravityCheck(world,0,3,0);
    now=100;falling.update(world,.1);
    assert.equal(falling.activeCount,1);const b=falling._falling[0],mesh=b.mesh;
    assert.equal(mesh.visible,false);assert.equal(b.center,3.5);
    falling.update(world,.1);assert.equal(b.center,3.5);
    callbacks.shift()(true);assert.equal(mesh.visible,true);
    for(let i=0;i<30&&falling.activeCount;i++){now+=50;falling.update(world,.05);}
    assert.equal(falling.activeCount,0);assert.equal(world.getBlock(0,1,0),ID.SAND);
    assert.equal(mesh.parent,scene);assert.equal(callbacks.length,1);
    callbacks.shift()(true);assert.equal(mesh.parent,null);falling.dispose(world);material.dispose();
});

test('transferList não inclui buffers vazios nem duplicados',()=>{
    const shared=new Uint8Array(16),empty=new Uint8Array(0);
    assert.deepEqual(meshSnapshotTransfers({voxels:shared,sky:shared,light:empty,states:shared.subarray(2)}),[shared.buffer]);
    const c=chunk(),r=buildChunkMeshBuffers(snapshot(c));
    assert.equal(r.vertexCount,0);assert.equal(meshResultTransfers(r).length,0);
});
test('halo diagonal e lateral conserva luz, areia e versão; snapshot não lê edição posterior',()=>{
    const a=chunk(),b=chunk(1,0),d=chunk(1,1),map=new Map([['0,0',a],['1,0',b],['1,1',d]]);
    put(a,S-1,5,S-1,ID.GRASS);put(b,0,5,S-1,ID.SAND);put(d,0,5,0,ID.SAND);
    b.blockLight[5*S*S+(S-1)*S]=12;
    markChunkDirty(new Set(),a,2);
    const snap=snapshot(a,map),side=S+2,at=(x,y,z)=>x+1+(z+1)*side+y*side*side;
    assert.equal(snap.voxels.length,side*side*snap.height);
    assert.equal(snap.light[at(S,5,S-1)],12);
    assert.equal(snap.voxels[at(S,5,S)],ID.SAND);
    assert.equal(snap.meshVersion,a.meshVersion);
    const before=buildChunkMeshBuffers(snap);
    assert.ok(before.sandConnection.some(mask=>(mask&4)&&(mask&64)));
    put(b,0,5,S-1,0);put(d,0,5,0,0);markChunkDirty(new Set(),a);
    assert.deepEqual(buildChunkMeshBuffers(snap),before);
    assert.notEqual(a.meshVersion,snap.meshVersion);
    assert.ok(!buildChunkMeshBuffers(snapshot(a,map)).sandConnection.some(mask=>mask&4));
});
test('ping-pong real de ownership via structuredClone: pool reutiliza saída e entrada; GPU independente',()=>{
    const c=chunk();put(c,3,5,3,ID.STONE);
    const incoming=[],outgoing=[];
    const handler=createMesherWorkerHandler((data,transfer)=>{
        assert.equal(transfer.length,new Set(transfer).size);
        assert.ok(transfer.every(b=>b.byteLength>0));
        incoming.push(structuredClone(data,{transfer}));
    });
    const worker={postMessage(data,transfer){outgoing.push(structuredClone(data,{transfer}));},terminate(){}};
    let geometry,applied=0;
    const q=createChunkMeshQueue({workerFactory:()=>worker,current:()=>true,redirty(){},
        apply(c,result){geometry=updateChunkGeometry(THREE,geometry,result);c.appliedMeshRevision=result.revision;applied++;}});
    const send=()=>{const snap=extractChunkMeshSnapshot(c,()=>null,{scratch:q.snapshotScratch});
        const owned=snap.voxels;assert.ok(q.dispatch(c,snap));assert.equal(owned.byteLength,0);};
    const pump=()=>{while(outgoing.length)handler({data:outgoing.shift()});while(incoming.length)worker.onmessage({data:incoming.shift()});};
    send();pump();assert.equal(q.drain(0,0,2,Infinity),1);
    assert.equal(q.stats.recycled,1);
    const attr=geometry.attributes.position,first=attr.array.slice();
    pump();markChunkDirty(new Set(),c,2);
    assert.ok(q.snapshotScratch.voxels.byteLength>0);
    send();assert.equal(q.hasCurrent(c),true);
    const duplicate=snapshot(c);assert.equal(q.dispatch(c,duplicate),true);assert.equal(outgoing.length,1);
    assert.ok(duplicate.voxels.byteLength>0);
    pump();assert.ok(q.stats.poolReused>=8);assert.equal(q.drain(0,0,2,Infinity),1);
    assert.equal(geometry.attributes.position,attr);assert.deepEqual(attr.array,first);assert.ok(attr.array.byteLength>0);
    pump();assert.equal(applied,2);
    markChunkDirty(new Set(),c);send();markChunkDirty(new Set(),c);
    pump();assert.equal(q.drain(0,0,2,Infinity),0);assert.equal(q.stats.stale,1);
    pump();geometry.dispose();q.dispose();
});
