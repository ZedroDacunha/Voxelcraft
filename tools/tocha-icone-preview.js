import * as THREE from '../vendor/three/three.module.js';
import { createTextureTools } from '../world-textures.js';
import { ITEMS, ID, atlasTileRect } from '../world-catalog.js';
import { TORCH_ICON_SIZE } from '../src/textures/item-textures.js';

const atlas=createTextureTools(THREE).createAtlasTexture();
const items=[
    ['Tocha',ID.TORCH],
    ['Picareta',Number(Object.keys(ITEMS).find(id=>ITEMS[id].sprite?.kind==='pickaxe'&&ITEMS[id].sprite.mat==='iron'))],
    ['Pá',Number(Object.keys(ITEMS).find(id=>ITEMS[id].sprite?.kind==='shovel'&&ITEMS[id].sprite.mat==='iron'))],
    ['Espada',ID.IRON_SWORD],
    ['Maçã',ID.APPLE],
];
function icon(id){
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=TORCH_ICON_SIZE;
    const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
    const {x,y,size}=atlasTileRect(ITEMS[id].iconTile);
    ctx.drawImage(atlas.image,x,y,size,size,0,0,TORCH_ICON_SIZE,TORCH_ICON_SIZE);
    canvas.setAttribute('aria-label',ITEMS[id].name);
    return canvas;
}
function sample(root,id,label,scale,slotClass){
    const figure=document.createElement('figure');figure.className='sample';
    const slot=document.createElement('div');slot.className=slotClass;
    slot.style.setProperty('--size',TORCH_ICON_SIZE*scale+'px');slot.append(icon(id));
    const caption=document.createElement('figcaption');caption.textContent=label;
    figure.append(slot,caption);root.append(figure);
}
for(const scale of [1,4,8,16])sample(document.querySelector('#samples'),ID.TORCH,scale+'× ('+TORCH_ICON_SIZE*scale+' px)',scale,'islot');
for(const [label,id] of items){
    sample(document.querySelector('#inventory-samples'),id,label,2,'islot');
    sample(document.querySelector('#hotbar-samples'),id,label,2,id===ID.TORCH?'slot active':'slot');
}
document.querySelector('#craft').prepend(icon(ID.TORCH));
atlas.dispose();
