import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldSaveCodec, encodeSaveSnapshot, transferableSaveSnapshot } from '../world-save-codec.js';
import { createSaveWorkerClient } from '../world-save-worker-client.js';
import { createSaveWorkerHandler } from '../world-save-worker.js';
import { BlockFacingStore } from '../world-block-orientation.js';
import { PLAYER_INVENTORY_SIZE } from '../world-save-settings.js';
import { ID, ITEMS } from '../world-catalog.js';
import { snapshotInventoryWithTransientStacks } from '../src/inventory/inventory-model.js';
import { createWorldSaveManager } from '../world-save-manager.js';
import { createFakeDatabase, createStoreRequest } from './helpers/fake-indexeddb.mjs';

function snapshot() {
    return createWorldSaveCodec().build({seed:7,worldTime:.4,world:{
        edits:new Map([['0,0',new Map([[5,ID.STONE]])]]),editCache:new Map(),
        blockFacings:new BlockFacingStore()},
        player:{x:0,y:30,z:0,health:20,hunger:20},selectedSlot:0,
        inventory:Array(PLAYER_INVENTORY_SIZE).fill(null),drops:[],chests:new Map(),furnaces:new Map()}, {deferEdits:true});
}
test('snapshot codificado no worker continua legível pelo codec v1',()=>{
    const raw=snapshot(),data=encodeSaveSnapshot(raw);
    assert.ok(data.edits[0][1] instanceof Uint16Array);
    assert.equal(createWorldSaveCodec().validate(data,7).edits.get('0,0').get(5),ID.STONE);
    const packet=transferableSaveSnapshot(data);
    const copy=structuredClone(packet.snapshot,{transfer:packet.transfer});
    assert.deepEqual(copy.edits,data.edits);
    assert.ok(data.edits[0][1].byteLength>0);
});
test('worker responde iniciado e erro quando IndexedDB não existe',async()=>{
    const messages=[];
    const handler=createSaveWorkerHandler({post:msg=>messages.push(msg),open:async()=>{throw Error('IDB bloqueado');}});
    await handler({data:{type:'SAVE',id:1,snapshot:snapshot(),saveKey:'world-a',tabId:'tab'}});
    assert.deepEqual(messages.map(x=>x.type),['SAVE_STARTED','SAVE_ERROR']);
    assert.match(messages[1].error.message,/IDB bloqueado/);
});
test('cliente aceita uma gravação por vez, transfere cópia e ignora resposta obsoleta',async()=>{
    let request,started=0;
    const fake={postMessage(msg,transfer){request=structuredClone(msg,{transfer});},terminate(){}};
    const client=createSaveWorkerClient({workerFactory:()=>fake,onStarted:()=>started++});
    const raw=encodeSaveSnapshot(snapshot());
    const promise=client.save({},raw);
    await assert.rejects(client.save({},raw),/andamento/);
    fake.onmessage({data:{type:'SAVE_SUCCESS',id:99,wrote:true}});
    fake.onmessage({data:{type:'SAVE_STARTED',id:request.id}});
    fake.onmessage({data:{type:'SAVE_SUCCESS',id:request.id,wrote:true,time:raw.time}});
    assert.equal((await promise).wrote,true);assert.equal(started,1);
    assert.equal(raw.edits[0][1].byteLength,4);
    client.close();
});
test('sem Worker o cliente rejeita para fallback sem perder snapshot',async()=>{
    const client=createSaveWorkerClient({workerFactory:()=>{throw Error('sem worker');}});
    const raw=snapshot();
    await assert.rejects(client.save({},raw),/indisponível/);
    assert.equal(client.available,false);
    assert.equal(encodeSaveSnapshot(raw).edits[0][1][1],ID.STONE);
});

test('worker grava principal, backup e metadados; token impede duplicar backup',async()=>{
    const old=encodeSaveSnapshot(snapshot()); old.time=1;
    const {data,db}=createFakeDatabase({'world-a':old,'world-a-writer-lock':{id:'tab',heartbeat:Date.now()},'world-meta:a':{id:'a',name:'Mundo'}});
    const messages=[], handler=createSaveWorkerHandler({post:(message)=>messages.push(message),open:async()=>db});
    const raw=snapshot();raw.time=2;
    const packet={type:'SAVE',id:1,snapshot:raw,saveKey:'world-a',backupKey:'world-a-backup',tabId:'tab',worldId:'a',preservePrevious:true,saveToken:'tab:1'};
    await handler({data:packet});
    assert.equal(messages.at(-1).type,'SAVE_SUCCESS');
    assert.equal(messages.at(-1).wrote,true);
    assert.equal(data.get('world-a').time,2);
    assert.equal(data.get('world-a-backup').time,1);
    assert.equal(data.get('world-meta:a').lastSavedAt,2);
    assert.equal(messages.at(-1).cacheEdits[0][1][1],ID.STONE);
    await handler({data:packet});
    assert.equal(data.get('world-a-backup').time,1);
    data.set('world-a-writer-lock',{id:'outra',heartbeat:Date.now()});
    await handler({data:{...packet,saveToken:'tab:2',snapshot:{...raw,time:3}}});
    assert.equal(messages.at(-1).wrote,false);assert.equal(data.get('world-a').time,2);
});
test('manager mantém um slot latest-wins e confirma somente após ACK',async()=>{
    const {data,db}=createFakeDatabase({'world-meta:a':{id:'a'}});
    const packets=[],states=[];let time=1,builds=0;
    const fake={postMessage(packet){packets.push(packet);},terminate(){}};
    const handler=createSaveWorkerHandler({open:async()=>db,post:message=>fake.onmessage({data:message})});
    const manager=createWorldSaveManager({openDatabase:async()=>db,storeRequest:createStoreRequest(db),
        saveKey:'world-a',tabId:'tab',worldId:'a',seed:7,codec:createWorldSaveCodec(),
        buildSave:()=>encodeSaveSnapshot(snapshot()),buildSnapshot:()=>{builds++;return {...snapshot(),time};},
        hasWorld:()=>true,onSaveState:state=>states.push(state),workerFactory:()=>fake});
    try{
        await manager.load();
        const first=manager.saveNow(true);
        time=2;manager.requestSave(true,true);
        time=3;manager.requestSave(true,true);
        assert.equal(packets.length,1);assert.equal(builds,1);assert.equal(states.includes('saved'),false);
        await handler({data:packets[0]});assert.equal(await first,true);
        assert.equal(packets.length,2);assert.equal(packets[1].snapshot.time,3);
        await handler({data:packets[1]});await new Promise(resolve=>setImmediate(resolve));
        assert.equal(data.get('world-a').time,3);assert.equal(data.get('world-a-backup').time,1);
        assert.equal(data.get('world-meta:a').lastSavedAt,3);assert.equal(builds,2);
        assert.equal(states.at(-1),'saved');
    }finally{await manager.release();}
});
test('manager sem Worker usa codec e lease local preservando progresso',async()=>{
    const {data,db}=createFakeDatabase();
    const manager=createWorldSaveManager({openDatabase:async()=>db,storeRequest:createStoreRequest(db),
        saveKey:'world-a',tabId:'tab',seed:7,codec:createWorldSaveCodec(),buildSave:()=>encodeSaveSnapshot(snapshot()),
        buildSnapshot:snapshot,hasWorld:()=>true,workerFactory:()=>{throw Error('indisponível');}});
    try{
        await manager.load();assert.equal(await manager.saveNow(true),true);
        assert.equal(createWorldSaveCodec().validate(data.get('world-a'),7).edits.get('0,0').get(5),ID.STONE);
    }finally{await manager.release();}
});

test('worker recupera cota uma vez sem apagar principal nem cópias especiais', async () => {
    const old = encodeSaveSnapshot(snapshot()); old.time = 1;
    const { data, db } = createFakeDatabase({ 'world-a': old, 'world-a-backup': { time: 0 },
        'world-a-writer-lock': { id: 'tab', heartbeat: Date.now() },
        'world-a-rejected': { time: -1 }, 'world-b-backup': { time: -2 } });
    const transaction = db.transaction.bind(db);
    let writes = 0, persistent = false;
    db.transaction = (...args) => {
        const tx = transaction(...args), objectStore = tx.objectStore.bind(tx);
        tx.objectStore = (...names) => {
            const store = objectStore(...names), put = store.put.bind(store);
            store.put = (value, key) => {
                if (key === 'world-a') {
                    writes++;
                    if (persistent || data.has('world-a-backup')) throw Object.assign(new Error('cheio'), { name: 'QuotaExceededError' });
                }
                return put(value, key);
            };
            return store;
        };
        return tx;
    };
    const messages = [], handler = createSaveWorkerHandler({ open: async () => db, post: msg => messages.push(msg) });
    const packet = { type: 'SAVE', id: 1, snapshot: { ...snapshot(), time: 2 },
        saveKey: 'world-a', backupKey: 'world-a-backup', tabId: 'tab', preservePrevious: true, saveToken: 'tab:1' };
    await handler({ data: packet });
    assert.equal(messages.at(-1).type, 'SAVE_SUCCESS');
    assert.equal(writes, 2); assert.equal(data.get('world-a').time, 2);
    assert.equal(data.has('world-a-backup'), false);
    assert.ok(data.has('world-a-rejected')); assert.ok(data.has('world-b-backup'));
    persistent = true;
    await handler({ data: { ...packet, id: 2, saveToken: 'tab:2', snapshot: { ...snapshot(), time: 3 } } });
    assert.equal(writes, 4); assert.equal(data.get('world-a').time, 2);
    assert.equal(messages.at(-1).type, 'SAVE_ERROR');
    assert.equal(messages.at(-1).error.name, 'QuotaExceededError');
});

test('snapshot preserva cursor e craft sem mutar inventário; excedente vira drop', () => {
    const max = ITEMS[ID.STONE].maxStack;
    const slots = [{ id: ID.STONE, count: max - 1 }, null];
    const extras = [{ id: ID.STONE, count: max }, { id: ID.STONE, count: 3 }];
    const before = structuredClone({ slots, extras });
    const pos = { x: 3, y: 4, z: 5 };
    const saved = snapshotInventoryWithTransientStacks(slots, extras, [], pos, 600);
    assert.deepEqual(saved.inventory, [{ id: ID.STONE, count: max }, { id: ID.STONE, count: max }]);
    assert.deepEqual(saved.drops, [{ id: ID.STONE, count: 2, damage: 0, pos, age: 0, ttl: 600 }]);
    assert.deepEqual({ slots, extras }, before);
    assert.equal(snapshotInventoryWithTransientStacks(slots, [null], [], pos, 600).inventory, slots);
});

test('flush hidden durante worker em voo conserva edição mais recente e não duplica revisão', async () => {
    const { data, db } = createFakeDatabase();
    const packets = [];
    const fake = { postMessage(packet) { packets.push(packet); }, terminate() {} };
    const handler = createSaveWorkerHandler({ open: async () => db, post: message => fake.onmessage({ data: message }) });
    let time = 1;
    const manager = createWorldSaveManager({ openDatabase: async () => db, storeRequest: createStoreRequest(db),
        saveKey: 'world-a', tabId: 'tab', seed: 7, codec: createWorldSaveCodec(),
        buildSnapshot: () => ({ ...snapshot(), time }), hasWorld: () => true, workerFactory: () => fake });
    const win = new EventTarget(), doc = new EventTarget();
    try {
        await manager.load(); manager.bindPageLifecycle(win, doc);
        manager.markDirty();
        const first = manager.flushPendingSave();
        time = 2; manager.markDirty();
        doc.visibilityState = 'hidden';
        doc.dispatchEvent(new Event('visibilitychange'));
        doc.dispatchEvent(new Event('visibilitychange'));
        assert.equal(packets.length, 1);
        await handler({ data: packets[0] }); assert.equal(await first, true);
        assert.equal(packets.length, 2); assert.equal(packets[1].snapshot.time, 2);
        await handler({ data: packets[1] }); await new Promise(resolve => setImmediate(resolve));
        assert.equal(data.get('world-a').time, 2);
        assert.equal(manager.hasDirtyState(), false);
        await manager.flushPendingSave(); assert.equal(packets.length, 2);
    } finally { await manager.release(); }
});

test('erro de cota definitivo no worker não dispara nova recuperação no fallback', async () => {
    const { db } = createFakeDatabase();
    const packets = [];
    const errors = [], states = [];
    const fake = { postMessage(packet) { packets.push(packet); }, terminate() {} };
    const manager = createWorldSaveManager({ openDatabase: async () => db, storeRequest: createStoreRequest(db),
        saveKey: 'world-a', tabId: 'tab', seed: 7, codec: createWorldSaveCodec(),
        buildSnapshot: snapshot, hasWorld: () => true, workerFactory: () => fake,
        onError: error => errors.push(error), onSaveState: (state, message) => states.push([state, message]) });
    try {
        await manager.load();
        const save = manager.saveNow(true);
        const closes = db.closes;
        fake.onmessage({ data: { type: 'SAVE_ERROR', id: packets[0].id, error: { name: 'QuotaExceededError', message: 'cheio' } } });
        assert.equal(await save, false);
        assert.equal(db.closes, closes, 'fallback não abriu outra transação');
        assert.equal(errors.length, 1);
        assert.match(states.at(-1)[1], /Armazenamento cheio/);
        assert.equal(manager.hasDirtyState(), true);
    } finally { await manager.release(); }
});
