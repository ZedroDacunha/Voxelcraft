import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createRainSplashCanvas, getRainSplashTexture } from '../src/textures/rain-textures.js';
import { createWorldRain, createRainSplashes, rainSplashLimit, readRainCeiling, RAIN_SURFACE_SOLID,
    RAIN_SURFACE_WATER, MAX_RAIN_SPLASHES } from '../src/world/world-rain.js';
import { ID } from '../world-catalog.js';
import { idx } from '../world-grid.js';

test('atlas de impactos POT determinístico, slots distintos e bordas sem alpha', t => {
    const previous = globalThis.document;
    let calls = 0;
    t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
    globalThis.document = { createElement() { calls++; return {
        getContext() { return { createImageData: (w,h) => ({data: new Uint8ClampedArray(w*h*4)}),
            putImageData: image => { this.pixels = image.data; } }; },
    }; } };
    const a = createRainSplashCanvas(), b = createRainSplashCanvas();
    assert.equal(a.width, 128); assert.equal(a.height, 64);
    assert.deepEqual(a.pixels, b.pixels);
    const alpha = (x,y) => a.pixels[(y*128+x)*4+3];
    for (let y=0; y<64; y++) for (let x=0; x<128; x++) {
        if (y===0 || y===63 || x%64===0 || x%64===63) assert.equal(alpha(x,y),0);
    }
    assert.equal(alpha(96,32),0);
    assert.ok(alpha(120,32)>60 && alpha(125,32)===0);
    assert.ok(a.pixels.some((v,i) => i%4===3 && i%512<256 && v>100));
    const tex = getRainSplashTexture();
    assert.equal(tex,getRainSplashTexture()); assert.equal(calls,3);
    assert.equal(tex.generateMipmaps,false); assert.equal(tex.minFilter,THREE.LinearFilter);
    assert.equal(tex.wrapS,THREE.ClampToEdgeWrapping);
});

test('cache de teto identifica sólido, folhas, fonte, água corrente e chunk ausente', () => {
    const chunk = { maxY: 5, data: new Uint8Array(16*16*6) };
    const world = { getChunk: (x,z) => x===0 && z===0 ? chunk : null };
    const kinds = new Uint8Array(1);
    for (const [type,height,kind] of [[ID.STONE,6,1],[ID.LEAVES,6,1],[ID.WATER,5.88,2],[ID.WATER_FLOW_1,5.125,2]]) {
        chunk.data[idx(0,5,0)] = type;
        assert.equal(readRainCeiling(world,0,0,kinds,0),height);
        assert.equal(kinds[0],kind);
    }
    assert.equal(readRainCeiling(world,20,20,kinds,0),Infinity);
    assert.equal(kinds[0],0);
});

function rainAt(surface) {
    const scene = new THREE.Scene(), eye = {x:0,y:8,z:0};
    let height = 8, kind = surface, reads = 0;
    const rain = createWorldRain({scene,seed:27,texture:new THREE.Texture(),splashTexture:new THREE.Texture(),
        readCeiling(x,z,kinds,slot) { reads++; kinds[slot]=kind; return height; }});
    const step = (dt,quality=1,intensity=1) => rain.update(dt,eye,quality,intensity,1,0,0);
    step(0);
    const drops = rain.mesh.geometry.attributes.rainDrop;
    function hit() {
        drops.setXYZW(0,0.25,height+.01,.25,1);
        step(.002);
    }
    return {rain,eye,scene,step,drops,hit,reads:()=>reads,
        roof(h,k=kind) { height=h; kind=k; rain.ceilings.invalidate(0,0); }};
}

test('impacto real recicla a gota e cria quad de solo ou água no teto, sem nova leitura', () => {
    for (const kind of [RAIN_SURFACE_SOLID,RAIN_SURFACE_WATER]) {
        const a = rainAt(kind), before = a.reads();
        assert.equal(a.rain.splashes.count,0);
        a.hit();
        const mesh = a.rain.splashes.mesh, mat = mesh.instanceMatrix.array;
        assert.ok(mesh.isInstancedMesh && mesh.visible && mesh.count>=1);
        assert.equal(mesh.geometry.attributes.splashStyle.getX(0),kind===RAIN_SURFACE_WATER?1:0);
        assert.ok(Math.abs(mat[12]-.25)<1e-6 && Math.abs(mat[14]-.25)<1e-6);
        if (kind===RAIN_SURFACE_WATER) {
            assert.equal(mat[5],0); assert.ok(Math.abs(mat[13]-8.02)<1e-5);
        } else {
            assert.ok(mat[5]>0 && Math.abs(mat[13]-mat[5]/2-8.02)<1e-5);
        }
        assert.equal(a.drops.getY(0),24);
        assert.equal(a.reads(),before);
        assert.equal(mesh.material.depthWrite,false); assert.equal(mesh.material.forceSinglePass,true);
    }
});

test('pool fixo respeita presets, reutiliza buffers e desliga no próprio quadro', () => {
    const scene = new THREE.Scene(), eye = {x:0,y:8,z:0};
    const p = createRainSplashes(scene,7,new THREE.Texture());
    const matrices = p.mesh.instanceMatrix.array, styles = p.mesh.geometry.attributes.splashStyle.array;
    for (const [q,limit] of [[.5,0],[.75,90],[1,220],[2,420]]) {
        p.clear(); p.begin(0,eye,q,1,1);
        assert.equal(rainSplashLimit(q),limit);
        for(let i=0;i<MAX_RAIN_SPLASHES+10;i++) p.spawn(0,8,0,RAIN_SURFACE_WATER);
        p.flush(eye);
        assert.equal(p.mesh.count,limit);
        assert.equal(p.mesh.instanceMatrix.array,matrices);
        assert.equal(p.mesh.geometry.attributes.splashStyle.array,styles);
    }
    p.begin(.4,eye,2,1,1); p.flush(eye); assert.equal(p.count,0);
    p.spawn(0,8,0,RAIN_SURFACE_SOLID); p.flush(eye);
    p.begin(0,eye,0,1,1); assert.equal(p.count,0); assert.equal(p.mesh.visible,false);
    p.dispose(); assert.equal(scene.children.length,0);
});

test('abrigos, gotas invisíveis, reciclagem lateral e teto editado não geram impactos internos', () => {
    const a = rainAt(RAIN_SURFACE_SOLID);
    a.hit(); assert.ok(a.rain.splashes.count>0);
    a.roof(90);
    a.step(0);
    // Os demais impactos eventualmente existentes são de outras colunas;
    // nenhum quad deve continuar na coluna que ganhou um novo teto.
    const mat = a.rain.splashes.mesh.instanceMatrix.array;
    for(let i=0;i<a.rain.splashes.count;i++)
        assert.ok(Math.floor(mat[i*16+12])!==0 || Math.floor(mat[i*16+14])!==0);
    a.eye.x=1000; a.eye.z=1000;
    a.step(.05); a.step(.05);
    assert.equal(a.rain.splashes.count,0); assert.equal(a.rain.mesh.visible,false);
    a.step(0,0); assert.equal(a.rain.splashes.mesh.visible,false);
});

test('garoa reduz quantidade de gotas e os impactos desaparecem sem chuva', () => {
    const a = rainAt(RAIN_SURFACE_WATER);
    a.step(0,1,.25);
    assert.equal(a.rain.mesh.geometry.instanceCount,300);
    a.hit();
    a.step(0,1,0);
    assert.equal(a.rain.splashes.count,0);
});
