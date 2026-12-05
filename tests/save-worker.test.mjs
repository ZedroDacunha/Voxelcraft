import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldSaveCodec, encodeSaveSnapshot, transferableSaveSnapshot } from '../world-save-codec.js';
import { createSaveWorkerClient } from '../world-save-worker-client.js';
import { createSaveWorkerHandler } from '../world-save-worker.js';
import { BlockFacingStore } from '../world-block-orientation.js';
import { PLAYER_INVENTORY_SIZE } from '../world-save-settings.js';
import { ID } from '../world-catalog.js';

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
