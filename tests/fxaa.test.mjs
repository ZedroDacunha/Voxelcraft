import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import {createWorldFXAA,FXAA_CONFIG,FXAA_FRAGMENT,FXAA_VERTEX} from '../src/world/world-fxaa.js';
import {createWorldGraphicsQuality} from '../world-graphics-quality.js';
import {loadGameSettings,saveGameSettings,sanitizeGameSettings,stepSetting,onGameSettingsChange,notifyGameSettingsChange} from '../world-game-settings.js';
import {GRAPHICS_OPTION_CONTROLS} from '../world-options-view.js';

function setup(){
    let w=1280,h=720;const calls=[];
    const renderer={autoClear:false,capabilities:{maxTextureSize:4096},
        getDrawingBufferSize(out){return out.set(w,h);},
        setRenderTarget(target){calls.push(['target',target]);},
        render(scene,camera){calls.push(['render',scene,camera,this.autoClear]);}};
    const fxaa=createWorldFXAA(THREE,renderer);
    return {renderer,fxaa,calls,size(a,b){w=a;h=b;},clear(){calls.length=0;}};
}
test('FXAA r160: lazy RGBA8 + profundidade, sem MSAA, triângulo de três vértices',()=>{
    assert.equal(THREE.REVISION,'160');
    const {fxaa,calls,renderer}=setup();
    assert.equal(fxaa.renderTarget,null);
    assert.equal(fxaa.setEnabled(true),true);
    const target=fxaa.renderTarget;
    assert.equal(target.width,1280);assert.equal(target.height,720);
    assert.equal(target.depthBuffer,true);assert.equal(target.stencilBuffer,false);assert.equal(target.samples,0);
    assert.equal(target.texture.format,THREE.RGBAFormat);assert.equal(target.texture.type,THREE.UnsignedByteType);
    assert.equal(target.texture.minFilter,THREE.LinearFilter);assert.equal(target.texture.magFilter,THREE.LinearFilter);
    assert.equal(target.texture.generateMipmaps,false);
    fxaa.begin();fxaa.end();
    assert.deepEqual(calls.map(c=>c[0]),['target','target','render']);
    assert.equal(calls[0][1],target);assert.equal(calls[1][1],null);
    const triangle=calls[2][1].children[0],mat=triangle.material;
    assert.equal(triangle.geometry.attributes.position.count,3);assert.equal(triangle.frustumCulled,false);
    assert.ok(calls[2][2].isOrthographicCamera);assert.equal(mat.depthTest,false);assert.equal(mat.depthWrite,false);
    assert.equal(mat.toneMapped,true);assert.equal(mat.uniforms.tScene.value,target.texture);
    assert.equal(renderer.autoClear,false);
});
test('resolução física e DPR: setSize só quando muda, reaproveita alvo, shader e geometria',()=>{
    const a=setup();a.fxaa.setEnabled(true);a.fxaa.begin();a.fxaa.end();
    const target=a.fxaa.renderTarget,tri=a.calls[2][1].children[0];
    let resizes=0;const old=target.setSize.bind(target);target.setSize=(...args)=>{resizes++;old(...args);};
    const inverse=tri.material.uniforms.uInvResolution.value;
    assert.deepEqual(inverse.toArray(),[1/1280,1/720]);
    let uniformUpdates=0;const oldSet=inverse.set.bind(inverse);
    inverse.set=(...args)=>{uniformUpdates++;return oldSet(...args);};
    a.fxaa.resize();a.fxaa.setEnabled(true);assert.equal(resizes,0);assert.equal(uniformUpdates,0);
    a.size(3840,2160);a.fxaa.resize();
    assert.equal(a.fxaa.renderTarget,target);assert.equal(resizes,1);
    assert.deepEqual(tri.material.uniforms.uInvResolution.value.toArray(),[1/3840,1/2160]);
    a.clear();for(let i=0;i<10;i++){a.fxaa.begin();a.fxaa.end();}
    assert.equal(resizes,1);assert.ok(a.calls.filter(c=>c[0]==='render').every(c=>c[1].children[0]===tri));
    assert.equal(uniformUpdates,1);
    a.size(640,360);a.fxaa.resize();assert.equal(resizes,2);assert.equal(uniformUpdates,2);
    assert.equal(tri.material.uniforms.uInvResolution.value,inverse);
    assert.deepEqual(inverse.toArray(),[1/640,1/360]);
});
test('bypass desenha direto, dispose idempotente e reativação limpa',()=>{
    const a=setup();assert.equal(a.fxaa.begin(),false);assert.equal(a.fxaa.end(),false);
    assert.deepEqual(a.calls,[['target',null]]);
    a.clear();a.fxaa.setEnabled(true);a.fxaa.begin();a.fxaa.end();
    const target=a.fxaa.renderTarget,tri=a.calls[2][1].children[0],disposed=[];
    target.addEventListener('dispose',()=>disposed.push('target'));
    tri.geometry.addEventListener('dispose',()=>disposed.push('geometry'));
    tri.material.addEventListener('dispose',()=>disposed.push('material'));
    a.fxaa.setEnabled(false);assert.deepEqual(disposed,['target']);
    a.clear();a.fxaa.setEnabled(true);a.fxaa.begin();a.fxaa.end();
    assert.equal(a.calls.at(-1)[1].children[0],tri);
    a.fxaa.setEnabled(false);a.fxaa.dispose();assert.deepEqual(disposed,['target','geometry','material']);
    assert.equal(a.fxaa.renderTarget,null);
    a.clear();a.fxaa.begin();a.fxaa.end();assert.deepEqual(a.calls,[['target',null]]);
    a.fxaa.setEnabled(true);assert.notEqual(a.fxaa.renderTarget,target);
    a.size(8192,2160);assert.equal(a.fxaa.resize(),false);assert.equal(a.fxaa.enabled,false);
    a.size(1280,720);assert.equal(a.fxaa.resize(),true);a.fxaa.dispose();
});
test('mundo e mão precedem único passe, menu autoClear restaurado',()=>{
    const a=setup();a.renderer.autoClear=true;a.fxaa.setEnabled(true);
    const world=new THREE.Scene(),hand=new THREE.Scene(),cam=new THREE.PerspectiveCamera();
    a.fxaa.begin();a.renderer.render(world,cam);a.renderer.render(hand,cam);a.fxaa.end();
    assert.deepEqual(a.calls.map(c=>c[0]),['target','render','render','target','render']);
    assert.equal(a.calls[1][1],world);assert.equal(a.calls[2][1],hand);
    assert.equal(a.calls.at(-1)[3],false);assert.equal(a.renderer.autoClear,true);
});
test('preferência persistente, opção de clique e notificação imediata',()=>{
    const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
    assert.equal(loadGameSettings(storage).fxaa,'on');
    assert.equal(sanitizeGameSettings({fxaa:'lixo'}).fxaa,'on');
    assert.equal(stepSetting('fxaa','on'),'off');
    const a=setup(),stop=onGameSettingsChange(s=>a.fxaa.setEnabled(s.fxaa==='on'));
    notifyGameSettingsChange(saveGameSettings({fxaa:'on'},storage));assert.equal(a.fxaa.enabled,true);
    notifyGameSettingsChange(saveGameSettings({fxaa:'off'},storage));assert.equal(a.fxaa.enabled,false);
    assert.equal(loadGameSettings(storage).fxaa,'off');stop();
    const row=GRAPHICS_OPTION_CONTROLS.find(r=>r.key==='fxaa');
    assert.equal(row.label,'Suavização (FXAA)');
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    assert.ok(html.includes('id="'+row.button+'"'));assert.ok(html.includes('id="'+row.output+'"'));
});
test('auto emergência desliga FXAA, recuperação com histerese, modo manual preserva escolha',()=>{
    const q=createWorldGraphicsQuality({max:.65,min:.5});
    assert.ok(q.fxaaAllowed);
    q.adapt(30,1);q.adapt(30,1);assert.equal(q.fxaaAllowed,true);
    q.adapt(30,1);assert.equal(q.scale,.5);assert.equal(q.fxaaAllowed,false);
    for(let i=0;i<5;i++)q.adapt(60,1);
    assert.equal(q.fxaaAllowed,false);
    q.adapt(60,1);assert.equal(q.scale,.5);assert.equal(q.fxaaAllowed,true);
    for(let i=0;i<6;i++)q.adapt(60,1);
    assert.equal(q.scale,.6);assert.equal(q.fxaaAllowed,true);
    q.setMode(.5);assert.ok(q.fxaaAllowed);q.setMode('max');assert.ok(q.fxaaAllowed);
    assert.equal(q.setMax(1.5),true);assert.equal(q.scale,1.5);
    assert.equal(q.setMax(1.5),false);
});
test('shader examina oito vizinhos, busca limitada e converte a cor apenas ao final',()=>{
    assert.ok(FXAA_CONFIG.subpixelQuality>=.5&&FXAA_CONFIG.subpixelQuality<=.65);
    assert.match(FXAA_VERTEX,/gl_Position = vec4/);
    for(const dir of ['n','s','e','w','nw','ne','sw','se'])assert.match(FXAA_FRAGMENT,new RegExp('float '+dir+' = lumAt'));
    assert.match(FXAA_FRAGMENT,/vec3\(0\.299, 0\.587, 0\.114\)/);
    assert.match(FXAA_FRAGMENT,/range >= max\(edgeThresholdMin, hi \* edgeThresholdMax\)/);
    assert.match(FXAA_FRAGMENT,/i<5/);
    assert.ok(FXAA_FRAGMENT.indexOf('tonemapping_fragment')<FXAA_FRAGMENT.indexOf('colorspace_fragment'));
});
test('jogo e panorama usam o mesmo pipeline, resolução fixa e mão preservadas',()=>{
    const game=readFileSync(new URL('../src/core/game.js',import.meta.url),'utf8');
    const menu=readFileSync(new URL('../src/menu/menu-background.js',import.meta.url),'utf8');
    assert.match(game,/GAME_SETTINGS\.fxaa = settings\.fxaa;/);
    assert.match(game,/GAME_SETTINGS\.fxaa !== 'off' && gfx\.fxaaAllowed/);
    assert.match(game,/fxaa\.begin\(\);\s*renderer\.clear\(\);\s*renderer\.render\(scene/);
    assert.match(game,/renderer\.render\(handScene, handCamera\);\s*fxaa\.end\(\);/);
    assert.match(game,/fxaa\?\.resize\(\)/);
    assert.match(game,/gfx\.setMax\(automaticPixelRatio\(/);
    assert.match(menu,/fxaa\.begin\(\);\s*renderer\.render\(scene, camera\);\s*fxaa\.end\(\);/);
    assert.match(menu,/function stop\(\) \{\s*fxaa\.dispose\(\)/);
});

test('emergência também funciona com DPR no piso e sem redimensionar',()=>{
    const q=createWorldGraphicsQuality({max:.5,min:.5});
    assert.equal(q.fxaaAllowed,true);
    q.adapt(30,1);q.adapt(30,1);assert.equal(q.fxaaAllowed,true);
    q.adapt(30,1);
    assert.equal(q.fxaaAllowed,false);assert.equal(q.consumePending(),null);
    for(let i=0;i<6;i++)q.adapt(60,1);
    assert.equal(q.fxaaAllowed,true);assert.equal(q.consumePending(),null);
    q.setMode('auto');assert.equal(q.fxaaAllowed,true);
});

test('shader recebe inverso pré-calculado e renderer não usa MSAA',()=>{
    assert.match(FXAA_FRAGMENT,/uniform vec2 uInvResolution;/);
    assert.match(FXAA_FRAGMENT,/vec2 rcp = uInvResolution;/);
    assert.doesNotMatch(FXAA_FRAGMENT,/\buResolution\b/);
    const game=readFileSync(new URL('../src/core/game.js',import.meta.url),'utf8');
    const menu=readFileSync(new URL('../src/menu/menu-background.js',import.meta.url),'utf8');
    assert.match(game,/new THREE\.WebGLRenderer\(\{ antialias: false,/);
    assert.match(menu,/antialias: false/);
});
