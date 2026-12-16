import test from 'node:test';
import assert from 'node:assert/strict';
import {AI_SENSOR_BUDGET,beginAiSensorFrame,tryConsumeSensorBudget,shouldRunStaggeredTick,getAiSensorBudgetUsage,isLosCacheValid} from '../src/entities/ai-sensor-budget.js';
import {createZombieAI,callZombieHorde} from '../src/entities/zombie-ai.js';
import {createSheepAI,shareHerdGoal} from '../src/entities/sheep-ai.js';

test('orçamento é compartilhado por frame e reinicia apenas quando o frame muda',()=>{
    assert.equal(beginAiSensorFrame(10),true);
    for(let i=0;i<AI_SENSOR_BUDGET.los;i++)assert.equal(tryConsumeSensorBudget('critical'),true);
    assert.equal(tryConsumeSensorBudget(),false);
    assert.equal(beginAiSensorFrame(10),false);
    assert.equal(getAiSensorBudgetUsage().los,AI_SENSOR_BUDGET.los);
    assert.equal(beginAiSensorFrame(11),true);
    assert.equal(getAiSensorBudgetUsage().los,0);
});
test('reservas críticas preservam capacidade sem ultrapassar o limite',()=>{
    beginAiSensorFrame(20);
    for(let i=0;i<AI_SENSOR_BUDGET.los- Math.ceil(AI_SENSOR_BUDGET.los*.25);i++)assert.equal(tryConsumeSensorBudget('normal'),true);
    assert.equal(tryConsumeSensorBudget('normal'),false);
    assert.equal(tryConsumeSensorBudget('high'),true);
    while(tryConsumeSensorBudget('critical')){}
    assert.equal(getAiSensorBudgetUsage().los,AI_SENSOR_BUDGET.los);
});
test('varreduras volumétricas têm contador independente',()=>{
    beginAiSensorFrame(30);
    assert.equal(tryConsumeSensorBudget('normal','volume'),true);
    assert.equal(tryConsumeSensorBudget('normal','volume'),true);
    assert.equal(tryConsumeSensorBudget('normal','volume'),false);
    assert.equal(tryConsumeSensorBudget('normal','los'),true);
});
test('stagger distribui entidades e mantém intervalo determinístico',()=>{
    const due=[];
    for(let id=0;id<8;id++)if(shouldRunStaggeredTick(id,0,4))due.push(id);
    assert.deepEqual(due,[0,4]);
    assert.equal(shouldRunStaggeredTick(3,1,4),true);
    assert.equal(shouldRunStaggeredTick(3,2,4),false);
    assert.equal(shouldRunStaggeredTick(1,1,0),true);
});

test('cache LOS expira, respeita revisão e invalida por movimento ou dano',()=>{
    assert.equal(isLosCacheValid(100,210,4,4,1,2,3,1.2,2.1,3.1,0,1,0,.1,1.1,.1),true);
    assert.equal(isLosCacheValid(211,210,4,4,1,2,3,1,2,3,0,1,0,0,1,0),false);
    assert.equal(isLosCacheValid(100,210,4,5,1,2,3,1,2,3,0,1,0,0,1,0),false);
    assert.equal(isLosCacheValid(100,210,4,4,1,2,3,1.36,2,3,0,1,0,0,1,0),false);
    assert.equal(isLosCacheValid(100,0,4,4,1,2,3,1,2,3,0,1,0,0,1,0),false);
    assert.equal(isLosCacheValid(100,210,4,4,1,2,3,1,2,3,0,1,0,.36,1,0),false);
});
test('alerta recebido de horda não é retransmitido no mesmo ciclo',()=>{
    const make=id=>({state:{x:id,y:0,z:0,time:0,dying:false},ai:createZombieAI(id)});
    const leader=make(1),follower=make(2),third=make(3),population={entities:[leader,follower,third]};
    assert.equal(callZombieHorde(population,leader,4,0,5),2);
    assert.equal(follower.ai.source,'horde');
    assert.equal(follower.ai.nextHorde,5);
    assert.equal(callZombieHorde(population,follower,4,0,5),0);
    assert.equal(third.ai.mode,'investigating');
});
test('líder compartilha alvo de pasto ou abrigo sem busca redundante',()=>{
    const leader=createSheepAI(1,0),follower=createSheepAI(2,0);
    leader.sharedMode='forage';leader.sharedGoalX=8.5;leader.sharedGoalZ=-2.5;leader.sharedUntil=8;leader.deadline=14;
    assert.equal(shareHerdGoal(leader,follower,4),true);
    assert.equal(follower.mode,'forage');assert.equal(follower.goalX,8.5);assert.equal(follower.goalZ,-2.5);assert.equal(follower.deadline,14);
    assert.equal(shareHerdGoal(leader,follower,9),false);
});
