import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import { TORCH_ICON_SIZE,TORCH_ICON_GRADE,TORCH_ICON_PALETTE as P,createTorchSpritePixels,CABO_PALETA } from '../src/textures/item-textures.js';
import { createTextureTools } from '../world-textures.js';
import { ID,ITEMS,TILE,atlasTileRect,TILE_PX } from '../world-catalog.js';
import { createInventoryAssets } from '../src/inventory/inventory-assets.js';
import { stackHtml } from '../src/inventory/inventory-view.js';
import { silhueta,cheios,pecaUnica,lum } from './tool-art.mjs';

test('16×16, alpha binário, margem vazia e pixels determinísticos independentes',()=>{
    const a=createTorchSpritePixels(),b=createTorchSpritePixels();
    assert.equal(TORCH_ICON_SIZE,16);assert.equal(a.length,16);assert.deepEqual(a,b);
    for(let y=0;y<16;y++){
        assert.equal(a[y].length,16);assert.equal(TORCH_ICON_GRADE[y].length,16);
        for(let x=0;x<16;x++){
            const c=a[y][x],symbol=TORCH_ICON_GRADE[y][x];
            if(x===0||x===15||y===0||y===15)assert.equal(c,null);
            if(symbol==='.')assert.equal(c,null);
            else {
                assert.deepEqual(c,P[symbol]);assert.equal(c.length,3);
                assert.ok(c.every(n=>Number.isInteger(n)&&n>=0&&n<=255));
                assert.ok(c.some(n=>n>0),'sem preto puro');assert.ok(c.some(n=>n<255),'sem branco puro');
            }
        }
    }
    a[1][9][0]=0;assert.notDeepEqual(a,b);assert.deepEqual(b,createTorchSpritePixels());
});
test('perfil autoral, peça conectada e eixo central com chama assimétrica',()=>{
    assert.deepEqual(silhueta(TORCH_ICON_GRADE),[0,1,2,3,5,6,8,8,8,8,6,3,3,3,3,0]);
    assert.equal(cheios(TORCH_ICON_GRADE),67);
    assert.equal(pecaUnica(TORCH_ICON_GRADE),cheios(TORCH_ICON_GRADE));
    assert.notEqual(TORCH_ICON_GRADE[3],TORCH_ICON_GRADE[3].split('').reverse().join(''));
    const old=[3,3,3,5,5,5,7,7,3,3,3,3,3,3,3,3];
    assert.ok(silhueta(TORCH_ICON_GRADE).filter((n,i)=>n!==old[i]).length>=8);
});
test('três temperaturas de chama e brasa viva entre duas faixas escuras',()=>{
    assert.deepEqual(P.F,[242,106,27]);assert.deepEqual(P.G,[255,184,51]);assert.deepEqual(P.C,[255,242,166]);
    assert.ok(lum(P.F)<lum(P.G)&&lum(P.G)<lum(P.C));
    const flame=TORCH_ICON_GRADE.slice(1,6).join('');
    for(const c of ['F','G','C'])assert.ok(flame.includes(c));
    const coal=TORCH_ICON_GRADE.slice(6,10).join('');
    for(const c of ['K','Q','E','H','T','B'])assert.ok(coal.includes(c));
    assert.deepEqual(P.E,[232,93,26]);assert.deepEqual(P.H,[255,140,36]);
    assert.ok(lum(P.K)<lum(P.T)&&lum(P.T)<lum(P.B));
    // Faixa oblíqua sobe à direita; faixa inferior cruza toda a frente.
    assert.equal(TORCH_ICON_GRADE[7][8],'B');
    assert.equal(TORCH_ICON_GRADE[8][6],'B');
    assert.match(TORCH_ICON_GRADE[9],/^\.{4}[TB]{7}K\.{4}$/);
    assert.ok(lum(P.Q)>lum(P.K));
    assert.ok(TORCH_ICON_GRADE[7].startsWith('....F')&&TORCH_ICON_GRADE[8].endsWith('F....'));
});
test('haste das tábuas, volume claro à esquerda e contorno tingido',()=>{
    for(const key of ['a','b','c','d'])assert.equal(P[key],CABO_PALETA[key]);
    assert.ok(lum(P.O)<lum(P.a)&&lum(P.a)<lum(P.b)&&lum(P.b)<lum(P.c)&&lum(P.c)<lum(P.d));
    for(const y of [12,13]){
        assert.equal(TORCH_ICON_GRADE[y][7],'d');assert.equal(TORCH_ICON_GRADE[y][9],'a');
    }
    assert.equal(TORCH_ICON_GRADE[11][7],'O');
    assert.equal(TORCH_ICON_GRADE[14][9],'O');
    assert.equal(silhueta(TORCH_ICON_GRADE)[12],3);
    assert.ok(silhueta(TORCH_ICON_GRADE)[9]>=2*silhueta(TORCH_ICON_GRADE)[12]);
    assert.ok(P.O[0]>P.O[1]&&P.O[1]>P.O[2]&&P.O[2]>0);
});
test('fonte única de sprite, atlas 2× exato com alpha real, extração CSS e receita',t=>{
    const rect=atlasTileRect(ITEMS[ID.TORCH].iconTile);
    assert.notEqual(ITEMS[ID.TORCH].iconTile,TILE.TORCH_FLAME);
    const rgba=new Uint8ClampedArray(TILE_PX*TILE_PX*4),crops=[],styles=[];
    const ctx={
        fillStyle:'',
        fillRect(x,y,w,h){
            if(x<rect.x||y<rect.y||x>=rect.x+rect.size||y>=rect.y+rect.size)return;
            const c=this.fillStyle.match(/\d+/g).map(Number);
            for(let j=0;j<h;j++)for(let i=0;i<w;i++)rgba.set([...c,255],((y-rect.y+j)*TILE_PX+x-rect.x+i)*4);
        },
        drawImage(...args){crops.push(args);},
        getImageData(){return {data:new Uint8ClampedArray([90,80,70,255])};},
    };
    const original=globalThis.document;
    globalThis.document={createElement(tag){return tag==='canvas'?{getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,AA=='}:{};},head:{appendChild:style=>styles.push(style)}};
    t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
    const tools=createTextureTools(THREE),sprite=tools.spritePixels('torch','wood');
    assert.deepEqual(sprite,createTorchSpritePixels());assert.equal(tools.spritePixels('torch','wood'),sprite);
    const atlas=tools.createAtlasTexture();
    for(let y=0;y<TILE_PX;y++)for(let x=0;x<TILE_PX;x++){
        const c=sprite[y>>1][x>>1],i=(y*TILE_PX+x)*4;
        assert.deepEqual([...rgba.slice(i,i+4)],c?[...c,255]:[0,0,0,0]);
    }
    createInventoryAssets(THREE).initialize(atlas.image);
    assert.ok(crops.some(([image,x,y,w,h])=>image===atlas.image&&x===rect.x&&y===rect.y&&w===32&&h===32));
    assert.ok(styles[0].textContent.includes('.ico-'+ID.TORCH+'{background-image:'));
    assert.match(stackHtml({id:ID.TORCH,count:4}),new RegExp('ico-'+ID.TORCH));
    const recipe=readFileSync(new URL('../src/inventory/inventory-recipe-book.js',import.meta.url),'utf8');
    assert.match(recipe,/stackHtml\(\{ id: recipe\.result, count: recipe\.count \}\)/);
    atlas.dispose();
});
