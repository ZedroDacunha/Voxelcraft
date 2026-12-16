import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createWoolPixels, createWoolCanvas, woolPixel, getWoolTexture, WOOL_PALETTES, WOOL_TEXTURE_SIZE } from '../src/textures/wool-textures.js';
import { createSheepSystemClass, SHEEP_COATS, SHEEP_TUFTS } from '../world-sheep.js';
import { createTilePixelSource, createTextureTools } from '../world-textures.js';
import { BLOCKS, ID, TILE } from '../world-catalog.js';

test('três lãs determinísticas, opacas e com relevo tonal sem cores puras',()=>{
    for(const coat of SHEEP_COATS){
        const a=createWoolPixels(coat.key),b=createWoolPixels(coat.key);
        assert.deepEqual(a,b);assert.equal(a.length,64*64*4);
        const values=new Set();
        const palette=WOOL_PALETTES[coat.key];
        for(let i=0;i<a.length;i+=4){
            assert.equal(a[i+3],255);
            for(let c=0;c<3;c++) assert.ok(a[i+c]>=palette.shadow[c] && a[i+c]<=palette.crest[c] && a[i+c]>0 && a[i+c]<255);
            values.add(a[i]);
        }
        assert.ok(values.size>=12,coat.key+' precisa de gradação de cachos');
        a.fill(0);assert.deepEqual(createWoolPixels(coat.key),b);
    }
});

test('campo toroidal: coordenadas repetem e a costura tem contraste semelhante ao interior',()=>{
    for(const coat of SHEEP_COATS){
        let seam=0,inside=0;
        for(let i=0;i<32;i++){
            assert.deepEqual(woolPixel(coat.key,i,-1),woolPixel(coat.key,i,31));
            assert.deepEqual(woolPixel(coat.key,32,i),woolPixel(coat.key,0,i));
            assert.deepEqual(woolPixel(coat.key,i+64,i-32),woolPixel(coat.key,i,i));
            seam+=Math.abs(woolPixel(coat.key,0,i)[0]-woolPixel(coat.key,31,i)[0])+Math.abs(woolPixel(coat.key,i,0)[0]-woolPixel(coat.key,i,31)[0]);
            for(let j=1;j<32;j++) inside+=Math.abs(woolPixel(coat.key,j,i)[0]-woolPixel(coat.key,j-1,i)[0])+Math.abs(woolPixel(coat.key,i,j)[0]-woolPixel(coat.key,i,j-1)[0]);
        }
        assert.ok(seam/64 < inside/(64*31)*1.8+1,coat.key+' sem linha de emenda');
    }
});

test('canvas usa pixels reais e singleton de textura por cor sem alocação por ovelha', t=>{
    const previous=globalThis.document;let canvases=0;
    t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
    globalThis.document={createElement(){canvases++;return {getContext(){return {
        createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
        putImageData:image=>{this.pixels=image.data;}
    };}};}};
    const api={...THREE};
    for(const coat of SHEEP_COATS){
        const canvas=createWoolCanvas(coat.key);
        assert.equal(canvas.width,WOOL_TEXTURE_SIZE);
        assert.deepEqual(canvas.pixels,createWoolPixels(coat.key));
        const a=getWoolTexture(api,coat.key);
        assert.ok(a.isCanvasTexture);assert.equal(a,getWoolTexture(api,coat.key));
        assert.equal(a.wrapS,THREE.RepeatWrapping);
        assert.equal(a.colorSpace,THREE.SRGBColorSpace);
    }
    assert.equal(canvases,6);
});

test('modelo chanfrado, nove tufos conectados, gola e topete; tosquiada tem volume menor',()=>{
    const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16});
    const system=new Sheep({scene:new THREE.Scene()});
    const volume=m=>m.scale.x*m.scale.y*m.scale.z;
    for(const coat of SHEEP_COATS){
        const wool=system.woolMaterialFor(coat.key),full=system.createModel(coat.key,{woolMaterial:wool});
        const clipped=system.createModel(coat.key,{sheared:true,woolMaterial:wool});
        assert.equal(full.tufts.length,9);assert.equal(full.tufts.length,SHEEP_TUFTS.length);
        assert.equal(clipped.tufts.length,0);assert.equal(full.legs.length,clipped.legs.length);
        assert.ok(full.head.getObjectByName('topknot'));assert.ok(!clipped.head.getObjectByName('topknot'));
        assert.ok(volume(full.body)>volume(clipped.body)*1.5);
        const box=new THREE.Box3().setFromObject(full.body);
        for(const tuft of full.tufts){
            assert.equal(tuft.material,wool);assert.equal(tuft.geometry,full.body.geometry);
            assert.ok(box.intersectsBox(new THREE.Box3().setFromObject(tuft)));
        }
        assert.ok(full.body.geometry.attributes.position.count>24);
        assert.notEqual(full.body.geometry,clipped.body.geometry);
        assert.ok(full.body.geometry.attributes.normal.array.some(n=>Math.abs(n)>.1&&Math.abs(n)<.99));
        assert.ok(volume(full.ruff[0])>volume(clipped.ruff[0]));
        assert.equal(full.neck.material,wool);assert.equal(clipped.neck.material,wool);
        assert.equal(wool.map,getWoolTexture(THREE,coat.key));
        assert.notEqual(wool,system.woolMaterialFor(coat.key));
    }
});

test('blocos usam a amostra do velo e fardos mantêm silhueta e paleta',()=>{
    const pixel=createTilePixelSource();
    for(const [key,tile] of [['white',TILE.WOOL_WHITE],['gray',TILE.WOOL_GRAY],['black',TILE.WOOL_BLACK]]){
        for(let y=0;y<32;y++)for(let x=0;x<32;x++)assert.deepEqual(pixel(tile,x,y),woolPixel(key,x,y));
        const sprite=createTextureTools(THREE).spritePixels('wool',key);
        assert.equal(sprite.length,16);
        assert.equal(sprite[0][0],null);
        const colors=sprite.flat().filter(Boolean);
        assert.ok(colors.length>80);
        assert.ok(new Set(colors.map(c=>c.join(','))).size>10);
    }
});
