// Pele de pelo curto, focinho e interior das orelhas: arte determinística.
import { hash2 } from '../../world-math.js';

export const SHEEP_FACE_SIZE = 32;
const N = SHEEP_FACE_SIZE;
const PALETTE = Object.freeze({
    white: { face: [202,190,169], muzzle: [191,158,143], ear: [181,139,137] },
    gray: { face: [141,135,123], muzzle: [159,128,120], ear: [160,119,120] },
    black: { face: [83,80,77], muzzle: [111,89,88], ear: [138,100,105] },
});
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const gaussian = (x,y,cx,cy,rx,ry) => Math.exp(-(((x-cx)/rx)**2 + ((y-cy)/ry)**2));
const coatKey = coat => Object.hasOwn(PALETTE,coat) ? coat : 'white';
const partKey = part => part === 'muzzle' || part === 'ear' ? part : 'face';
const cache = new Map();
function pixelsFor(coat, part) {
    coat = coatKey(coat); part = partKey(part);
    const key = coat + ':' + part;
    if (cache.has(key)) return cache.get(key);
    const base = PALETTE[coat][part], out = new Uint8ClampedArray(N*N*4);
    for (let y=0;y<N;y++) for (let x=0;x<N;x++) {
        const u=(x+.5)/N,v=(y+.5)/N;
        const grain=(hash2(x,y,20261204)-.5)*12;
        const patch=(hash2(x>>2,y>>2,2717)-.5)*9;
        const fiber=Math.sin((x*1.3+y*.65)+1.5*Math.sin(y*.7))*2.8;
        let light=grain+patch+fiber+5*(.5-v);
        if (part==='face') light+=4*gaussian(u,v,.5,.34,.38,.40);
        else if (part==='muzzle') {
            // Narinas suaves e boca discreta em Y; somente a face frontal
            // do focinho usa toda esta imagem.
            const nostril=Math.max(gaussian(u,v,.31,.39,.065,.048),gaussian(u,v,.69,.39,.065,.048));
            const philtrum=gaussian(u,v,.5,.61,.022,.105);
            const mouth=gaussian(u,v,.5,.76,.28,.022);
            light+=8*gaussian(u,v,.5,.28,.37,.26)-64*nostril-21*philtrum-29*mouth;
        } else {
            // Rosa queimado, mais claro no centro, bordas com sombra.
            light+=15*gaussian(u,v,.48,.45,.35,.30)-11*(Math.abs(u-.5)+Math.abs(v-.5));
        }
        const i=(y*N+x)*4;
        for(let c=0;c<3;c++)out[i+c]=Math.round(clamp(base[c]+light,19,239));
        out[i+3]=255;
    }
    cache.set(key,out);return out;
}
export function createSheepFacePixels(coat='white',part='face') {return pixelsFor(coat,part).slice();}
function canvasFor(data) {
    const canvas=document.createElement('canvas');canvas.width=canvas.height=N;
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(N,N);
    image.data.set(data);ctx.putImageData(image,0,0);return canvas;
}
export function createSheepFaceCanvas(coat='white',part='face') {return canvasFor(pixelsFor(coat,part));}
const textures=new WeakMap();
export function getSheepFaceTexture(THREE,coat='white',part='face') {
    coat=coatKey(coat);part=partKey(part);
    let maps=textures.get(THREE);if(!maps){maps=new Map();textures.set(THREE,maps);}
    const key=coat+':'+part;
    if(maps.has(key))return maps.get(key);
    const data=pixelsFor(coat,part);
    const tex=typeof document==='undefined'
        ?new THREE.DataTexture(data,N,N,THREE.RGBAFormat)
        :new THREE.CanvasTexture(canvasFor(data));
    tex.colorSpace=THREE.SRGBColorSpace;
    tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
    tex.magFilter=THREE.NearestFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps=true;tex.flipY=true;tex.needsUpdate=true;
    maps.set(key,tex);return tex;
}
