import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID } from '../world-catalog.js';
import { CHUNK_SIZE as S,WORLD_HEIGHT as H } from '../world-save-settings.js';
import { extractChunkMeshSnapshot,buildChunkMeshBuffers,markChunkDirty,meshSnapshotTransfers } from '../src/world/world-mesher.js';
import { createMesherWorkerHandler } from '../src/world/world-mesher-worker.js';
import { createMesherPool,mesherPoolSize,MESH_POOL_RECYCLE_BYTES } from '../src/world/world-mesher-pool.js';
import { updateChunkGeometry } from '../world-mesh-buffers.js';
import { worldFixture } from './helpers/world-fixture.mjs';

function chunk(cx=0,cz=0){
    const c={cx,cz,maxY:5,revision:0,meshVersion:0,data:new Uint8Array(S*S*H),skyLight:new Uint8Array(S*S*H).fill(15),blockLight:new Uint8Array(S*S*H)};
    c.data[5*S*S+3*S+3]=ID.STONE;return c;
}
function harness(size=2,opts={}){
    let time=0;
    const live=new Set(),workers=[],sent=[],applied=[],redirtied=new Set();
    let snapshots=0;
    const workerFactory=index=>{
        const inbox=[],outbox=[];
        const handler=createMesherWorkerHandler((message,transfer)=>{
            assert.equal(transfer.length,new Set(transfer).size);
            assert.ok(transfer.every(b=>b.byteLength>0));
            outbox.push(structuredClone(message,{transfer}));
        });
        const worker={index,inbox,terminated:false,postMessage(message,transfer){
            assert.equal(transfer.length,new Set(transfer).size);
            assert.ok(transfer.every(b=>b.byteLength>0));
            if(message.kind==='build'){
                assert.equal(inbox.filter(m=>m.kind==='build').length,0,'um build por worker');
                sent.push({index,cx:message.snapshot.cx,cz:message.snapshot.cz,version:message.meshVersion,poolBytes:message.poolBytes});
            }
            inbox.push(structuredClone(message,{transfer}));
        },terminate(){this.terminated=true;inbox.length=0;outbox.length=0;},
        finish(){while(inbox.length)handler({data:inbox.shift()});while(outbox.length)this.onmessage?.({data:outbox.shift()});}};
        workers.push(worker);return worker;
    };
    const pool=createMesherPool({size,workerFactory,current:c=>live.has(c),redirty:c=>redirtied.add(c),now:()=>time,
        snapshot(c,scratch){snapshots++;return extractChunkMeshSnapshot(c,()=>null,{scratch});},
        apply(c,result){assert.equal(c.meshVersion,result.meshVersion);c.geometry=updateChunkGeometry(THREE,c.geometry,result);
            c.appliedMeshRevision=result.revision;applied.push(c);c.meshPriority=0;time+=1.6;},...opts});
    function add(cx,priority=0,cz=0){const c=chunk(cx,cz);live.add(c);pool.enqueue(c,priority);return c;}
    function edit(c,priority=0){markChunkDirty(new Set(),c,priority);pool.enqueue(c,priority);}
    function clean(){pool.dispose();for(const c of live)c.geometry?.dispose();}
    return {pool,workers,sent,applied,live,redirtied,add,edit,clean,get snapshots(){return snapshots;},tick(ms){time+=ms;}};
}

test('dimensiona pool com reserva para jogo e terreno e override limitado',()=>{
    assert.deepEqual([1,2,4,6,64].map(c=>mesherPoolSize(c)),[1,1,2,4,4]);
    assert.equal(mesherPoolSize(NaN),2);assert.equal(mesherPoolSize(4,3),3);
    assert.equal(mesherPoolSize(32,100),4);assert.equal(mesherPoolSize(2,1),1);
});
test('todos slots livres recebem jobs e HIGH ultrapassa vinte NORMAL pendentes',()=>{
    const a=harness(3);
    try{
        for(let i=0;i<20;i++)a.add(i);
        assert.equal(a.snapshots,0,'fila não contém snapshots');
        assert.equal(a.pool.pump(0,0),3);
        assert.equal(a.pool.stats.busy,3);assert.deepEqual(a.sent.map(s=>s.index),[0,1,2]);
        assert.equal(a.sent.reduce((sum,s)=>sum+s.poolBytes,0)<=MESH_POOL_RECYCLE_BYTES,true);
        assert.equal(a.pool.pump(0,0),0);
        const urgent=a.add(100,2);
        a.workers[1].finish();
        assert.equal(a.pool.pump(0,0),1);assert.equal(a.sent.at(-1).cx,urgent.cx);
        assert.equal(a.sent.at(-1).index,1);
        a.workers[1].finish();
        assert.equal(a.pool.drain(0,0,2,0),1);
        assert.deepEqual(a.applied,[urgent]);
        assert.equal(a.pool.stats.normal,17);
    }finally{a.clean();}
});
test('frustum e distância ordenam normal; upload normal respeita 2 ms e dois jobs',()=>{
    const a=harness(4);
    try{
        const near=a.add(1),far=a.add(8),ahead=a.add(3),mid=a.add(4);
        a.pool.pump(0,0,Infinity,c=>c===ahead);
        assert.deepEqual(a.sent.map(s=>s.cx),[3,1,4,8]);
        for(const w of a.workers)w.finish();
        assert.equal(a.pool.stats.normalReady,4);
        assert.equal(a.pool.drain(0,0,2,1),1);assert.equal(a.applied[0],near);
        assert.equal(a.pool.drain(0,0,2,2),2);
        assert.equal(a.pool.drain(0,0,2,2),1);assert.equal(a.applied.at(-1),far);
        assert.ok(a.applied.includes(mid));
    }finally{a.clean();}
});
test('coalescência lazy latest-wins, promoção, versão obsoleta em voo e pronta',()=>{
    const a=harness(2);
    try{
        const c=a.add(0);for(let i=0;i<12;i++)a.edit(c,i===2?2:0);
        assert.equal(a.pool.stats.high,1);assert.equal(a.snapshots,0);
        a.pool.pump(0,0);assert.equal(a.sent[0].version,12);
        a.edit(c);a.edit(c);assert.equal(a.pool.stats.high,1);
        assert.equal(a.pool.pump(0,0),0,'sem dois jobs do mesmo chunk');
        a.workers[0].finish();assert.equal(a.pool.stats.stale,1);assert.equal(a.pool.stats.recycled,1);
        assert.equal(a.pool.drain(0,0),0);
        a.pool.pump(0,0);assert.equal(a.sent.at(-1).version,14);
        a.workers[0].finish();assert.equal(a.pool.stats.highReady,1);
        a.edit(c);assert.equal(a.pool.stats.highReady,0);assert.equal(a.pool.stats.stale,2);
        a.pool.pump(0,0);a.workers[0].finish();assert.equal(a.pool.drain(0,0),1);
        assert.equal(c.appliedMeshRevision,15);assert.equal(a.applied.length,1);
        assert.ok(a.pool.stats.poolReused>0);
        assert.ok(c.geometry.attributes.position.array.byteLength>0);
    }finally{a.clean();}
});
test('unload e reload da mesma coordenada não aplicam resposta do chunk antigo',()=>{
    const a=harness(2);
    try{
        const old=a.add(0);a.pool.pump(0,0);
        a.live.delete(old);a.pool.invalidate(old);
        const fresh=a.add(0);a.pool.pump(0,0);a.workers[0].finish();a.workers[1].finish();
        assert.equal(a.pool.drain(0,0),1);assert.deepEqual(a.applied,[fresh]);assert.equal(a.pool.stats.stale,1);
    }finally{a.clean();}
});
test('falha parcial redistribui; falha total devolve fila ao fallback; dispose não ressuscita jobs',()=>{
    const a=harness(2);
    try{
        const first=a.add(0),second=a.add(1),third=a.add(2);
        a.pool.pump(0,0);
        a.workers[0].onerror();assert.equal(a.pool.stats.workers,1);
        assert.equal(a.pool.stats.normal,2);a.workers[1].finish();
        a.pool.pump(0,0);assert.equal(a.sent.at(-1).cx,first.cx);
        const late=a.workers[1].onmessage;
        a.workers[1].onerror();assert.equal(a.pool.available,false);
        assert.deepEqual(a.redirtied,new Set([first,second,third]));assert.equal(a.pool.pending,0);
        late({data:{jobId:99}});assert.equal(a.pool.pending,0);
        a.pool.dispose();assert.ok(a.workers.every(w=>w.terminated));
    }finally{a.clean();}
});
test('dispose termina todos slots e limpa pendentes e prontas sem aplicar ou reagendar',()=>{
    const a=harness(2);a.add(0);a.add(1);a.add(2);a.pool.pump(0,0);
    a.workers[0].finish();const late=a.workers[1].onmessage;
    a.pool.dispose();late({data:{jobId:2}});
    assert.equal(a.pool.pending,0);assert.equal(a.pool.available,false);
    assert.equal(a.pool.drain(0,0),0);assert.equal(a.pool.pump(0,0),0);
    assert.ok(a.workers.every(w=>w.terminated));assert.equal(a.redirtied.size,0);a.clean();
});
test('sem Worker mantém núcleo síncrono funcional e transferList sem alias duplicado',()=>{
    const c=chunk(),pool=createMesherPool({size:2,workerFactory(){throw Error('sem Worker');},
        current:()=>true,snapshot(){throw Error('não deveria despachar');},apply(){}});
    assert.equal(pool.available,false);assert.equal(pool.enqueue(c),false);
    assert.equal(pool.pump(0,0),0);
    const snap=extractChunkMeshSnapshot(c,()=>null),result=buildChunkMeshBuffers(snap);
    assert.equal(result.vertexCount,24);
    assert.deepEqual(meshSnapshotTransfers({voxels:snap.voxels,sky:snap.voxels,light:new Uint8Array(0),states:snap.states}),
        [snap.voxels.buffer,snap.states.buffer]);
    pool.dispose();
});
test('World.update mantém fallback orçado quando todos os workers falham',()=>{
    const a=harness(1),c=a.add(0);
    const world=worldFixture({FRAME_BUDGET_MS:7,updateWorldLightingEffects(){}});
    Object.assign(world,{genQueue:[],lastPcx:0,lastPcz:0,hasAllNeighbors:()=>true,
        meshQueue:a.pool,meshChunk(chunk){this.dirty.delete(chunk);chunk.appliedMeshRevision=chunk.meshVersion;}});
    world.chunks.set('0,0',c);
    a.pool.pump(0,0);a.workers[0].onerror();
    for(const dirty of a.redirtied)world.dirty.add(dirty);
    world.update(0,0,{gen:Infinity});
    assert.equal(world.frameMesh,1);assert.equal(c.appliedMeshRevision,c.meshVersion);a.clean();
});
