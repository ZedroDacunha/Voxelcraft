// Pelo curto e queratina do casco: arte procedural em cache por cor.
import { hash2 } from '../../world-math.js';
export const SHEEP_LEG_TEXTURE_SIZE = 32;
const N=SHEEP_LEG_TEXTURE_SIZE;
const PALETTE=Object.freeze({
    white:{hair:[193,181,160],cuff:[216,209,193]},
    gray:{hair:[133,128,118],cuff:[144,142,135]},
    black:{hair:[73,71,70],cuff:[53,54,57]},
});
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
const clamp=v=>Math.round(Math.max(24,Math.min(239,v)));
const cache=new Map(), textures=new WeakMap();
function keyFor(coat,part){return part==='hoof'?'hoof':Object.hasOwn(PALETTE,coat)?coat:'white';}
function pixelsFor(coat,part){
    const key=keyFor(coat,part);
    if(cache.has(key))return cache.get(key);
    const data=new Uint8ClampedArray(N*N*4);
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        const u=(x+.5)/N,v=(y+.5)/N;
        const fine=(hash2(x,y,120412)-.5)*8;
        const strand=(hash2(x,Math.floor(y/4),120413)-.5)*9;
        const wave=Math.sin(x*1.7+Math.sin(y*.42)*1.25)*2.8;
        const i=(y*N+x)*4;
        if(key==='hoof'){
            // Ranhuras verticais discretas e sola escurecida; fenda é geometria.
            const ridge=Math.sin(x*1.42+Math.sin(y*.26)*.8)*3.2;
            const sole=1-smooth((v-.77)/.23)*.23;
            for(let c=0;c<3;c++)data[i+c]=clamp(([66,57,50][c]+ridge+fine*.45+strand*.55+5*(1-v))*sole);
        }else{
            const p=PALETTE[key];
            const cuff=1-smooth((v-.08)/.36);
            const knee=-11*Math.exp(-(((v-.46)/.15)**2))*(.55+.45*Math.cos((u-.5)*Math.PI));
            const ankle=-5*smooth((v-.72)/.28);
            for(let c=0;c<3;c++)data[i+c]=clamp(p.hair[c]+(p.cuff[c]-p.hair[c])*cuff+fine+strand+wave+knee+ankle);
        }
        data[i+3]=255;
    }
    cache.set(key,data);return data;
}
export function createSheepLegPixels(coat='white',part='leg'){return pixelsFor(coat,part).slice();}
function canvasFor(pixels){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=N;
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(N,N);
    image.data.set(pixels);ctx.putImageData(image,0,0);return canvas;
}
export function createSheepLegCanvas(coat='white',part='leg'){return canvasFor(pixelsFor(coat,part));}
export function getSheepLegTexture(THREE,coat='white',part='leg'){
    let maps=textures.get(THREE);if(!maps){maps=new Map();textures.set(THREE,maps);}
    const key=keyFor(coat,part);if(maps.has(key))return maps.get(key);
    const pixels=pixelsFor(coat,part);
    const tex=typeof document==='undefined'?new THREE.DataTexture(pixels,N,N,THREE.RGBAFormat):new THREE.CanvasTexture(canvasFor(pixels));
    tex.colorSpace=THREE.SRGBColorSpace;tex.flipY=true;
    tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
    tex.magFilter=THREE.NearestFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps=true;tex.needsUpdate=true;maps.set(key,tex);return tex;
}
