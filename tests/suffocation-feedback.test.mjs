import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BLOCKS, ID, TILE_PX, atlasTileRect } from '../world-catalog.js';
import { getSuffocatingBlockId, isHeadSuffocating, advanceSuffocation } from '../src/player/player-physics.js';
import { createSuffocationTextureCache, createSuffocationFeedback, suffocationShade } from '../src/core/game-suffocation-feedback.js';
import { damageSoundFor } from '../world-damage-sounds.js';
import { SUFFOCATION_JOLT_SECONDS } from '../world-gait.js';
import { createFakeAudio, makeParam, withConnect } from './helpers/fake-audio.mjs';
import { readCoreSource } from './helpers/core-source.mjs';

test('voxel exato dos olhos, incluindo coordenadas negativas',()=>{
    let type=ID.SAND;
    const world={getBlock(x,y,z){assert.deepEqual([x,y,z],[-1,2,0]);return type;}};
    for(const id of [ID.SAND,ID.GRAVEL,ID.STONE,ID.DIRT]){
        type=id;assert.equal(getSuffocatingBlockId(world,-.01,2.99,.1),id);
        assert.equal(isHeadSuffocating(world,-.01,2.99,.1),true);
    }
    for(const id of [0,ID.WATER,ID.LEAVES,ID.BED_FOOT,ID.TORCH]){
        type=id;assert.equal(getSuffocatingBlockId(world,-.01,2.99,.1),null);
    }
});
test('cache recorta atlas em um canvas e não repete bake ou encode',()=>{
    let creates=0,encodes=0;
    const calls=[],atlas={},ctx={fillRect(){},drawImage(...args){calls.push(args);}};
    const cache=createSuffocationTextureCache(()=>{creates++;return{getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,'+(++encodes)};});
    const entries=cache.bake(atlas),count=entries.size;assert.ok(count>3);
    for(const id of [ID.SAND,ID.GRAVEL,ID.STONE]){
        const {x,y,size}=atlasTileRect(BLOCKS[id].tiles.side);
        assert.ok(calls.some(a=>a[0]===atlas&&a[1]===x&&a[2]===y&&a[3]===size&&a[7]===TILE_PX));
        assert.equal(cache.get(id),entries.get(id));
    }
    assert.equal(cache.bake(atlas),entries);
    for(let i=0;i<1000;i++)cache.get(ID.SAND);
    assert.equal(creates,1);assert.equal(encodes,count);assert.equal(cache.get(ID.WATER),undefined);
});
function fixture(){
    const sounds=[],muffle=[],styles=new Map();
    const overlay={hidden:true,style:{backgroundImage:'none',setProperty(k,v){styles.set(k,v);}}};
    const feedback=createSuffocationFeedback({overlay,textures:{get:id=>'data:image/png;base64,'+id},
        audio:{play:(...args)=>sounds.push(args),setSuffocating:v=>muffle.push(v)}});
    return {feedback,sounds,muffle,overlay,styles};
}
const on={cameraBob:'on',hurtFlash:'on'};
test('cada tick toca gemido e compressão com jolt e flash',()=>{
    const {feedback,sounds,muffle,overlay}=fixture(),e={};
    feedback.setBlock(ID.SAND,.4);assert.equal(overlay.hidden,false);assert.equal(sounds.length,0);
    for(let i=0;i<34;i++)if(advanceSuffocation(e,.05,true))feedback.tick(damageSoundFor({damage:1}),1,ID.SAND,on);
    assert.deepEqual(sounds.map(x=>x[0]),['hurt','suffocation-crush','hurt','suffocation-crush']);
    assert.equal(feedback.flash,1);assert.notEqual(feedback.jolt.roll,0);
    feedback.advance(SUFFOCATION_JOLT_SECONDS,on);
    assert.equal(feedback.jolt.roll,0);assert.equal(feedback.jolt.pitch,0);
    feedback.setBlock(null);
    assert.equal(overlay.hidden,true);assert.equal(feedback.flash,0);assert.deepEqual(muffle,[true,false]);
});
test('opções e movimento reduzido, troca de material e reset',()=>{
    const {feedback,sounds,muffle,overlay,styles}=fixture();
    feedback.setBlock(ID.SAND,0);assert.equal(styles.get('--burial-light'),String(suffocationShade(0)));
    feedback.setBlock(ID.GRAVEL,1);assert.match(overlay.style.backgroundImage,new RegExp(String(ID.GRAVEL)));
    assert.deepEqual(muffle,[true]);assert.ok(suffocationShade(1)>suffocationShade(0));
    feedback.tick(damageSoundFor({damage:1}),1,ID.GRAVEL,{cameraBob:'off',hurtFlash:'off'});
    assert.equal(feedback.flash,0);assert.equal(feedback.jolt.roll,0);
    feedback.tick(damageSoundFor({damage:1}),1,ID.GRAVEL,on,true);
    assert.equal(feedback.flash,1);assert.equal(feedback.jolt.roll,0);
    feedback.tick(damageSoundFor({damage:1}),1,ID.GRAVEL,on);
    feedback.advance(.01,{cameraBob:'off',hurtFlash:'off'});
    assert.equal(feedback.jolt.roll,0);assert.equal(feedback.flash,0);
    feedback.clear();feedback.clear();
    assert.deepEqual(muffle,[true,false]);assert.equal(overlay.style.backgroundImage,'none');assert.equal(sounds.length,6);
});
test('lowpass reutiliza nós, restaura saída e respeita volume/mudo',async()=>{
    const {audio,factory}=createFakeAudio();
    audio.setSuffocating(true);assert.equal(factory.created.length,0);
    await audio.unlock();
    const ctx=factory.context,master=ctx.gains[0],filter=ctx.filters[0];
    assert.equal(filter.type,'lowpass');assert.equal(filter.frequency.events.at(-1)[1],650);
    assert.equal(master.connections.at(-1),filter);
    const gainCount=ctx.gains.length,filterCount=ctx.filters.length;
    audio.setSuffocating(true);assert.equal(ctx.gains.length,gainCount);
    audio.setVolume(.3);assert.equal(master.gain.value,.3);assert.equal(ctx.gains[2].gain.value,.3);
    audio.setSuffocating(false);assert.equal(master.connections.at(-1),ctx.destination);
    audio.setSuffocating(true);assert.equal(ctx.filters.length,filterCount);
    audio.setMuted(true);assert.equal(ctx.gains[2].gain.value,0);audio.dispose();
});
test('HUD opaco sem captura de eventos e integração com ciclo de vida',()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const css=readFileSync(new URL('../styles.css',import.meta.url),'utf8');
    const game=readCoreSource();
    assert.match(html,/id="suffocation-overlay" aria-hidden="true" hidden/);
    assert.match(css,/#suffocation-overlay\s*\{[^}]*pointer-events: none; background-color: #[0-9a-f]{6};/);
    assert.match(css,/image-rendering: pixelated/);
    assert.match(game,/suffocationTextures\.bake\(atlas\.image\)/);
    assert.match(game,/syncSuffocationFeedback\(visualCamera\.position\)/);
    assert.match(game,/swimCamera\.rotateX\(jolt\.pitch\);swimCamera\.rotateZ\(jolt\.roll\)/);
    assert.match(game,/suffocationFeedback\.tick\(sound,stepPitch\(\),id,GAME_SETTINGS,reducedMotion\.matches\)/);
    assert.match(game,/function resetStats\(\)[\s\S]*?clearSuffocationFeedback\(\)/);
    assert.match(game,/btn-respawn'\)\.addEventListener\('click', \(\) => \{\s*clearSuffocationFeedback\(\)/);
    assert.match(game,/pagehide', event => \{\s*clearSuffocationFeedback\(\)/);
    assert.match(game,/teleport\(x, y, z\)[\s\S]*?clearSuffocationFeedback\(\)/);
});

test('mosaico acompanha tranco sem deslocar cobertura; sair dos olhos limpa pulso mesmo com câmera visual em sólido',()=>{
    const {feedback,styles,overlay,muffle}=fixture();
    feedback.setBlock(ID.SAND,.5);
    feedback.tick(damageSoundFor({damage:1}),1,ID.SAND,on);
    assert.notEqual(styles.get('--burial-shift-x'),'0px');
    feedback.setBlock(ID.STONE,.5,false);
    assert.equal(overlay.hidden,false,'a câmera ainda exige proteção anti-raio-X');
    assert.equal(styles.get('--burial-shift-x'),'0px');
    assert.equal(styles.get('--burial-shift-y'),'0px');
    assert.equal(feedback.flash,0);assert.equal(feedback.jolt.roll,0);
    assert.deepEqual(muffle,[true,false]);
    feedback.setBlock(null);assert.equal(overlay.hidden,true);
});
test('fontes do mundo já ativas entram no filtro; UI e dano seguem pela saída direta',async()=>{
    const {audio,factory}=createFakeAudio();
    await audio.unlock();
    const ctx=factory.context,master=ctx.gains[0];
    ctx.createOscillator=()=>withConnect({frequency:makeParam(),start(){},stop(){}});
    // O fake original só registra conexões; neste teste simula disconnect real.
    master.disconnect=()=>{master.connections.length=0;};
    audio.setAmbientLevels({wind:.5});
    const ambient=ctx.gains.at(-1);
    assert.equal(ambient.connections[0],master);
    audio.setSuffocating(true);
    const burialFilter=master.connections[0],direct=ctx.gains.at(-1);
    assert.equal(burialFilter.type,'lowpass');
    assert.equal(ambient.connections[0],master);
    audio.play('step-stone');assert.equal(ctx.gains.at(-1).connections[0],master);
    audio.play('ui-click');assert.equal(ctx.gains.at(-1).connections[0],direct);
    audio.play('hurt');assert.equal(ctx.gains.at(-1).connections[0],direct);
    audio.play('suffocation-crush');assert.equal(ctx.gains.at(-1).connections[0],direct);
    audio.setSuffocating(false);assert.deepEqual(master.connections,[ctx.destination]);
    assert.equal(ambient.connections[0],master);audio.dispose();
});
