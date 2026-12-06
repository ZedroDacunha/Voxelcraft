import test from 'node:test';
import assert from 'node:assert/strict';
import {createSheepAI, rememberGrazed, wasGrazed, localFootY, safeDirection, safeHeading,
    findResource, nearestPredator, predatorAlert, advancePredator, electLeader, separatedHeading,
    AI_NIGHT, AI_RAIN} from '../src/entities/sheep-ai.js';
const ID={GRASS:1,DIRT:2,WATER:3,LEAVES:4,STONE:5};
const BLOCKS={1:{solid:true},2:{solid:true},3:{solid:false,render:'liquid'},4:{solid:true},5:{solid:true}};
function sheep(id,x=.5,z=.5,leader=id===1){return {id,x,y:11,z,heading:0,herd:1,leader,ai:createSheepAI(id,0),fleeUntil:0};}
function setup(block){return {aiChunkSize:16,nextHerd:2,entities:[],world:{getChunk:()=>({}),getBlock:(x,y,z)=>block(x,y,z)},isGround:t=>BLOCKS[t]?.solid===true,isClear:t=>t===0};}
const flat=(x,y,z)=>y===10?ID.GRASS:0;
test('sonda evita ravina, parede de dois blocos e água; permite água rasa em pânico',()=>{
    const e=sheep(1);
    const cliff=setup((x,y,z)=>y===(z>=2?7:10)?ID.GRASS:0);
    assert.equal(safeDirection(cliff,e,0,2.5,BLOCKS),false);
    const heading=safeHeading(cliff,e,0,2.5,BLOCKS);
    assert.ok(Number.isFinite(heading));assert.ok(safeDirection(cliff,e,heading,2.5,BLOCKS));
    const wall=setup((x,y,z)=>y===10?ID.GRASS:z>=2&&(y===11||y===12)?ID.STONE:0);
    assert.equal(safeDirection(wall,e,0,2.5,BLOCKS),false);
    const water=setup((x,y,z)=>y===10?ID.GRASS:z>=2&&y===11?ID.WATER:0);
    assert.equal(safeDirection(water,e,0,2.5,BLOCKS),false);
    assert.equal(safeDirection(water,e,0,2.5,BLOCKS,true),true);
    assert.equal(localFootY(water,.5,2.5,11,BLOCKS),null);
});
test('pasto fresco, memória circular de seis células e preferência por luz',()=>{
    const e=sheep(1),sys=setup((x,y,z)=>y===10?(x===2||x===3?ID.GRASS:ID.DIRT):0);
    assert.ok(findResource(sys,e,'forage',BLOCKS,ID));assert.equal(e.ai.goalX,2.5);
    rememberGrazed(e.ai,2,10,0);assert.ok(wasGrazed(e.ai,2,10,0));
    assert.ok(findResource(sys,e,'forage',BLOCKS,ID,(x,y,z)=>z===0?15:0));assert.equal(e.ai.goalX,3.5);
    for(let i=10;i<16;i++)rememberGrazed(e.ai,i,10,0);
    assert.equal(e.ai.memoryCount,6);assert.equal(wasGrazed(e.ai,2,10,0),false);
});
test('predador no cone, ameaça próxima por trás e alerta com atraso sem retransmissão',()=>{
    const e=sheep(1),near=sheep(2,1.5,.5,false),far=sheep(3,7.5,.5,false),sys=setup(flat);
    sys.entities=[e,near,far];
    const z={state:{x:.5,y:11,z:5}};
    assert.equal(nearestPredator(e,[z],Math.cos(70*Math.PI/180)),z.state);
    assert.equal(nearestPredator(e,[{x:.5,y:11,z:-5}],.34),null);
    assert.ok(nearestPredator(e,[{x:.5,y:11,z:-1}],.34));
    assert.ok(predatorAlert(sys,e,0,z.state,6,.2,.4,()=>.5));
    assert.ok(e.ai.fleeAt<near.ai.fleeAt);assert.equal(far.ai.fleeAt,Infinity);
    assert.equal(advancePredator(e,.1,3.5),false);assert.equal(advancePredator(e,.25,3.5),true);
    assert.ok(e.fleeFrom.z>e.z);assert.equal(e.ai.panic,true);
    assert.ok(advancePredator(near,.7,3.5));assert.equal(far.ai.fleeAt,Infinity);
});
test('abrigo sob copa ou telhado, sem aceitar água como cobertura',()=>{
    const e=sheep(1),sys=setup((x,y,z)=>y===10?ID.GRASS:y===14&&x===3&&z===0?ID.LEAVES:y===14&&x===-4&&z===0?ID.STONE:y===14&&x===1?ID.WATER:0);
    assert.ok(findResource(sys,e,'shelter',BLOCKS,ID));assert.equal(e.ai.goalX,3.5);
    assert.equal(AI_RAIN,.3);assert.ok(AI_NIGHT<.45);
});
test('liderança adulta em caso de morte ou afastamento e separação voluntária',()=>{
    const sys=setup(flat),a=sheep(1,0,0),b=sheep(2,2,0,false),c=sheep(3,3,0,false);
    sys.entities=[a,b,c];a.dying=true;
    assert.equal(electLeader(sys,c),b);assert.equal(b.leader,true);
    b.x=25;assert.equal(electLeader(sys,c),null);assert.equal(c.leader,true);assert.notEqual(b.herd,c.herd);
    const d=sheep(4,3.2,0,false);sys.entities.push(d);assert.ok(Math.sin(separatedHeading(sys,c,0))<0);
});
