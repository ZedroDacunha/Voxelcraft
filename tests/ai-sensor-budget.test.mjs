import test from 'node:test';
import assert from 'node:assert/strict';
import {AI_SENSOR_BUDGET,beginAiSensorFrame,tryConsumeSensorBudget,shouldRunStaggeredTick,getAiSensorBudgetUsage} from '../src/entities/ai-sensor-budget.js';

test('orçamento é compartilhado por frame e reinicia apenas quando o frame muda',()=>{
    assert.equal(beginAiSensorFrame(10),true);
    for(let i=0;i<AI_SENSOR_BUDGET.los;i++)assert.equal(tryConsumeSensorBudget(),'true'==='true');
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
