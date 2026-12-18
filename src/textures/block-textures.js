// Texturas procedurais de blocos sólidos, terreno, grama, árvores/troncos e
// portas. A areia e o cascalho são desenhados aqui; os outros materiais vêm das fontes abaixo.
//
// Re-exporta:
//  - `world-textures.js`: `createTilePixelSource` (fonte de pixels por tile —
//    grama, solo, pedra, cobble, madeira, folhas, portas, etc.) e
//    `stonePixel` (pedra base).
//  - `world-trunk-textures.js`: `trunkBarkPixel`, `trunkEndPixel` (tronco/árvore).
//  - `world-tree-textures.js`: `BALANCED_TREE_TEXTURES`.

export { createTilePixelSource, stonePixel } from '../../world-textures.js';
export { trunkBarkPixel, trunkEndPixel } from '../../world-trunk-textures.js';
export { BALANCED_TREE_TEXTURES } from '../../world-tree-textures.js';

import { TILE_PX } from '../../world-catalog.js';
import { hash2, smoothstep } from '../../world-math.js';

// Ocre, areia seca, creme e quartzo. A luz do mundo e do ícone vem depois.
const SAND_PALETTE = [
    [201, 179, 139], [212, 191, 152], [222, 202, 164], [232, 215, 182],
];

export function sandPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const angle = 2 * Math.PI / TILE_PX;
    // Dois períodos inteiros atravessam o tile. A fase varia ao longo de X
    // para desfazer as cristas retas, mas volta ao mesmo ponto na emenda.
    const ripple = Math.sin(2 * v * angle + 1.4 * Math.sin(u * angle)
        + 0.45 * Math.sin((2 * u + v) * angle));
    const bed = hash2(u >> 1, v >> 1, 3581) - 0.5;
    const grain = hash2(u, v, 7907);
    const relief = 0.28 * ripple + 0.46 * bed + (grain - 0.5);
    if (grain > 0.963) return SAND_PALETTE[3];
    if (relief < -0.39) return SAND_PALETTE[0];
    if (relief > 0.16) return SAND_PALETTE[2];
    return SAND_PALETTE[1];
}

const SANDSTONE_PALETTE = [[151, 103, 63], [183, 128, 79], [205, 151, 96], [224, 174, 116]];

/** Arenito com estratos sedimentares quebrados e grãos de quartzo, tileável. */
export function sandstonePixel(x, y, top = false) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const grain = hash2(u, v, top ? 77113 : 77111);
    const phase = Math.sin((u / TILE_PX) * Math.PI * 2) * 1.3
        + Math.sin((u * 2 + v) / TILE_PX * Math.PI * 2) * 0.65;
    const band = ((v + Math.floor(phase) + TILE_PX) % 8);
    const seams = band === 0 || (band === 1 && grain > 0.28);
    let tone = seams ? 0 : grain > 0.985 ? 3 : grain > 0.73 ? 2 : 1;
    if (top) {
        const ripple = Math.sin((u + Math.sin(v * 0.2) * 2) * Math.PI * 2 / 16);
        tone = grain > 0.99 ? 3 : ripple > 0.66 ? 2 : ripple < -0.7 ? 0 : 1;
    }
    const color = SANDSTONE_PALETTE[tone];
    const fleck = grain > 0.95 ? 8 : grain < 0.08 ? -7 : 0;
    return color.map(channel => Math.max(0, Math.min(255, channel + fleck)));
}

const CACTUS_PALETTE = [[48, 91, 48], [63, 119, 58], [82, 143, 68], [115, 165, 82]];

/** Laterais verdes estriadas com areolas claras, em repetição vertical contínua. */
export function cactusPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const groove = ((u + Math.floor(Math.sin(v * 0.24) * 1.4)) % 8 + 8) % 8;
    const grain = hash2(u, v, 77131);
    const rib = groove <= 1 ? 1 : groove === 2 || groove === 7 ? 2 : 3;
    const color = CACTUS_PALETTE[rib];
    if (groove === 2 && v % 6 === 1 && grain > 0.18) return [177, 190, 132];
    return color.map(channel => Math.max(0, Math.min(255,
        Math.round(channel + (grain > 0.92 ? 8 : grain < 0.08 ? -7 : 0)))));
}

/** Topo circular do cacto: cutícula mais escura, centro com fibras claras. */
export function cactusTopPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const distance = Math.hypot(u + 0.5 - TILE_PX / 2, v + 0.5 - TILE_PX / 2);
    const grain = hash2(u, v, 77137);
    if (distance > 14) return [43, 78, 42];
    if (distance > 11) return [74, 125, 60];
    if (distance < 4 || grain > 0.92) return [145, 170, 105];
    return distance > 7 ? [89, 145, 69] : [113, 158, 81];
}

/** Arbusto ressequido em palha, ramos retorcidos em pixel art. */
export function dryBushPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const grain = hash2(u, v, 77141);
    const drift = Math.sin(v * 0.18) * 1.6;
    const branchA = Math.abs(v - (u * 0.55 + 5 + drift));
    const branchB = Math.abs(v - (-u * 0.62 + 26 - drift));
    const branchC = Math.abs(u - (15 + Math.sin(v * 0.22) * 3));
    const twig = Math.min(branchA, branchB, branchC);
    if (twig < 1.55) return grain > 0.65 ? [174, 126, 68] : [130, 88, 48];
    const base = [108, 80, 53];
    const dust = grain > 0.88 ? 15 : grain < 0.12 ? -10 : 0;
    return base.map(channel => Math.max(0, Math.min(255, channel + dust)));
}

// Conexão da areia: bits N,S,E,W,NE,NW,SE,SW em coordenadas de mundo.
export { SAND_EDGE_BITS } from '../world/world-sand-bits.js';
export const SAND_MASK_COLUMNS = 16;
const MASK_SIZE = SAND_MASK_COLUMNS * TILE_PX;
const SAND_EMPTY = [0,0,0,0];

// O topo em world-faces.js usa U=1-X, V=Z e o canvas inverte V.
// Portanto norte = última linha, leste = primeira coluna da arte.
// União suave de campos de distância: curva no canto interno, sem degrau.
function roundedUnion(a,b) {
    const h=Math.max(0,1-Math.abs(a-b)/2.4);
    return Math.max(a,b)+h*h*.6;
}
export function sandEdgeCoverage(mask,x,y,raised=false) {
    if(!mask)return 0;
    const n=TILE_PX;
    const u=((x%n)+n)%n,v=((y%n)+n)%n;
    const east=u,west=n-1-u,north=n-1-v,south=v;
    const ripple=1.2*Math.sin(2*Math.PI*(u+v)/n*3)+.65*Math.cos(2*Math.PI*(u-v)/n*5);
    const patch=(hash2(u>>1,v>>1,120404)-.5)*2.0;
    const width=(raised?4.4:8.5)+ripple+patch;
    let field=-100;
    if(mask&1)field=roundedUnion(field,width-north);
    if(mask&2)field=roundedUnion(field,width-south);
    if(mask&4)field=roundedUnion(field,width-east);
    if(mask&8)field=roundedUnion(field,width-west);
    const corner=width*(raised?.86:.94);
    if(mask&16)field=roundedUnion(field,corner-Math.hypot(north,east));
    if(mask&32)field=roundedUnion(field,corner-Math.hypot(north,west));
    if(mask&64)field=roundedUnion(field,corner-Math.hypot(south,east));
    if(mask&128)field=roundedUnion(field,corner-Math.hypot(south,west));
    // A faixa densa se rompe em grãos individuais perto da borda.
    // Apenas presença/ausência, sem clarear nem tingir o texel de areia.
    const probability=smoothstep(-2.0,1.7,field);
    return hash2(u,v,120405)<probability?255:0;
}
export function sandEdgePixel(mask,raisedMask,x,y) {
    return sandEdgeCoverage(mask,x,y)||sandEdgeCoverage(raisedMask,x,y,true)
        ? [...sandPixel(x,y),255]:SAND_EMPTY;
}

// Cada célula representa uma combinação dos oito vizinhos. R = mesmo
// nível; G = nível acima. O atlas de arte original não muda de dimensões.
let maskPixels;
export function createSandMaskPixels() {
    if(!maskPixels){
        maskPixels=new Uint8Array(MASK_SIZE*MASK_SIZE*4);
        for(let mask=0;mask<256;mask++){
            const ox=(mask%SAND_MASK_COLUMNS)*TILE_PX,oy=Math.floor(mask/SAND_MASK_COLUMNS)*TILE_PX;
            for(let y=0;y<TILE_PX;y++)for(let x=0;x<TILE_PX;x++){
                // DataTexture tem origem inferior, ao contrário de canvas.
                const i=((oy+TILE_PX-1-y)*MASK_SIZE+ox+x)*4;
                maskPixels[i]=sandEdgeCoverage(mask,x,y);
                maskPixels[i+1]=sandEdgeCoverage(mask,x,y,true);
                maskPixels[i+3]=255;
            }
        }
    }
    return maskPixels.slice();
}
const sandMaskTextures=new WeakMap();
export function getSandMaskTexture(THREE) {
    if(sandMaskTextures.has(THREE))return sandMaskTextures.get(THREE);
    if(!maskPixels)createSandMaskPixels();
    const texture=new THREE.DataTexture(maskPixels,MASK_SIZE,MASK_SIZE,THREE.RGBAFormat);
    texture.colorSpace=THREE.NoColorSpace;
    texture.magFilter=texture.minFilter=THREE.NearestFilter;
    texture.wrapS=texture.wrapT=THREE.ClampToEdgeWrapping;
    texture.generateMipmaps=false;texture.flipY=false;texture.needsUpdate=true;
    sandMaskTextures.set(THREE,texture);return texture;
}

// Terra arenosa úmida, lodo e saibro. A mistura varia continuamente no toro.
const SEDIMENT = [[110, 98, 86], [92, 82, 72], [123, 110, 96]];
const MINERALS = [
    [125, 128, 133], [107, 110, 115], [85, 87, 92], // ardósia
    [140, 125, 112], [120, 105, 92], [158, 145, 129], [171, 160, 144], // taupe e calcário
];
const QUARTZ = [189, 180, 166];

function torusDelta(distance) {
    return distance - TILE_PX * Math.round(distance / TILE_PX);
}

function gravelSites() {
    const sites = [];
    const pitch = TILE_PX / 5;
    for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) {
        const x = pitch * (col + 0.1 + 0.8 * hash2(col, row, 43));
        const y = pitch * (row + 0.1 + 0.8 * hash2(col, row, 79));
        // Alguns pares mais próximos dão seixos estreitos entre pedras maiores.
        const pair = hash2(col, row, 67) < 0.23;
        const angle = hash2(col, row, 91) * 2 * Math.PI;
        for (let i = 0; i < (pair ? 2 : 1); i++) {
            const offset = pair ? (i - 0.5) * 2.8 : 0;
            const tone = hash2(col, row, 47 + i);
            const mineral = tone < 0.22 ? Math.floor(3 * tone / 0.22)
                : 3 + Math.floor(4 * (tone - 0.22) / 0.78);
            sites.push({ x: x + offset * Math.cos(angle), y: y + offset * Math.sin(angle),
                color: MINERALS[mineral] });
        }
    }
    // Em coordenadas locais cada bissetriz é um plano. As imagens periódicas
    // mais próximas incluem os vizinhos que estão do outro lado da emenda.
    for (const site of sites) {
        site.planes = sites.filter(other => other !== site).map(other => {
            const dx = torusDelta(other.x - site.x), dy = torusDelta(other.y - site.y);
            const length = Math.hypot(dx, dy);
            return { nx: dx / length, ny: dy / length, half: length / 2 };
        });
    }
    return sites;
}

function bakeGravel() {
    const sites = gravelSites();
    const tile = new Uint8Array(TILE_PX * TILE_PX * 3);
    const angle = 2 * Math.PI / TILE_PX;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const u = x + 0.5 + 0.68 * Math.sin(angle * (x + y));
        const v = y + 0.5 + 0.58 * Math.sin(angle * (2 * x - y));
        let owner, dx, dy, nearest = Infinity;
        for (const site of sites) {
            const sx = torusDelta(u - site.x), sy = torusDelta(v - site.y);
            const distance = sx * sx + sy * sy;
            if (distance < nearest) {
                nearest = distance;
                owner = site;
                dx = sx;
                dy = sy;
            }
        }
        let edge = Infinity, nextEdge = Infinity;
        for (const plane of owner.planes) {
            const gap = plane.half - dx * plane.nx - dy * plane.ny;
            if (gap < edge) { nextEdge = edge; edge = gap; }
            else if (gap < nextEdge) nextEdge = gap;
        }
        // Mínimo suavizado entre os dois contatos arredonda os cantos triplos.
        edge -= 0.6 * Math.max(0, 1 - (nextEdge - edge) / 2.4) ** 2;
        const cover = smoothstep(0.17, 0.72, edge);
        const radius = Math.sqrt(nearest);
        const dome = radius + Math.max(0, edge);
        const light = -(0.60 * dx + 0.80 * dy) / Math.max(0.01, dome);
        const bevel = smoothstep(0.25, 1.5, edge);
        const shade = 0.925 + 0.23 * bevel + 0.32 * light;
        const silt = Math.sin(angle * (x - 2 * y)) * 0.55 + Math.cos(angle * (x + y)) * 0.45;
        const earth = SEDIMENT[silt < 0 ? 1 : 2];
        const bed = 0.68 + 0.13 * smoothstep(-0.65, 0.35, edge);
        const grain = hash2(x, y, 7907);
        const dust = 6 * (hash2(x >> 1, y >> 1, 3581) - 0.5) + 4 * (grain - 0.5);
        const quartz = edge > 1.1 && grain > 0.966;
        for (let c = 0; c < 3; c++) {
            const mortar = (SEDIMENT[0][c] + Math.abs(silt) * (earth[c] - SEDIMENT[0][c])) * bed;
            const stone = quartz ? QUARTZ[c] : owner.color[c] * shade;
            tile[(y * TILE_PX + x) * 3 + c] = Math.round(mortar + cover * (stone - mortar) + dust);
        }
    }
    return tile;
}

let gravelTile;
export function gravelPixel(x, y) {
    gravelTile ??= bakeGravel();
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const i = (v * TILE_PX + u) * 3;
    return [gravelTile[i], gravelTile[i + 1], gravelTile[i + 2]];
}
