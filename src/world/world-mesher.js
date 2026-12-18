// Núcleo de malhas voxel: arrays e catálogo, sem DOM ou objetos Three.js.
import { ID,BLOCKS,TILE,ATLAS_COLUMNS,ATLAS_ROWS,TILE_PX,atlasUVInto,ATLAS_UV_PAD_PX } from '../../world-catalog.js';
import { SAND_EDGE_BITS } from './world-sand-bits.js';

import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';
import { FACES,faceNaBordaDaCelula } from '../../world-faces.js';
import { DEFAULT_BLOCK_FACING,isFrontFace,tileForBlockFace } from '../../world-block-orientation.js';
import { bedShapes,bedPart,bedColor } from '../../world-bed.js';
import { NO_SHAPES,doorPartShape,stoneTileForFace,cobbleTileForFace,variantTile } from './world-geometry.js';
import { averageCornerLight, isLightTransparentDecoration, voxelOcclusionWeight, readPackedRgbLight, createRgbLightBuffer } from './world-lighting.js';
import { createWaterSystemClass } from '../../world-water.js';
import { acquireMeshScratch,storeMeshScratch,exactMeshBuffer } from '../../world-mesh-buffers.js';

const WaterSystem=createWaterSystemClass({BLOCKS,ID,WORLD_HEIGHT});
const FACING_CODES=Object.freeze([DEFAULT_BLOCK_FACING,'north','east','west']);
const SHAPE_CACHE=[];
/**
 * Caixas de hitbox/render de cama e porta, em cache por (tipo, orientação).
 * Exportado para quem precisa da forma real de um bloco sem remontar nada —
 * hoje, o decalque de rachadura (`world-block-crack.js`).
 */
export function cachedBlockShapes(type,facing,render){
    const key=type*4+FACING_CODES.indexOf(facing);
    return SHAPE_CACHE[key]??=(render==='bed'?bedShapes(bedPart(type),facing,bedColor(type)):[doorPartShape(type,facing)]);
}
export const MAX_MESH_UPLOADS_PER_FRAME=2;
export const MESH_UPLOAD_BUDGET_MS=2;
export const MESH_CPU_BUDGET_MS=3.5;
const SAND_NEIGHBORS=Object.freeze([
    [0,-1,SAND_EDGE_BITS.N],[0,1,SAND_EDGE_BITS.S],[1,0,SAND_EDGE_BITS.E],[-1,0,SAND_EDGE_BITS.W],
    [1,-1,SAND_EDGE_BITS.NE],[-1,-1,SAND_EDGE_BITS.NW],[1,1,SAND_EDGE_BITS.SE],[-1,1,SAND_EDGE_BITS.SW],
]);
export function sandConnectionEligible(type) {
    return type===ID.GRASS||type===ID.DIRT||type===ID.GRAVEL||type===ID.STONE;
}
function exposed(type) {return type===0||BLOCKS[type]?.opaque===false;}
function terrainSkyDecoration(type) {
    const block=BLOCKS[type];
    return block?.render==='torch'||isLightTransparentDecoration(block);
}
/** Bloco da malha recortada — o que o shader `configureGrassWindShader` move. */
function cutoutType(type) {return type!==0&&BLOCKS[type]?.render==='cutout';}
/** Low byte: same level. High byte: sand one voxel above. */
export function sandConnectionMaskAt(blockAt,x,y,z,type=blockAt(x,y,z)) {
    if(!sandConnectionEligible(type)||!exposed(blockAt(x,y+1,z)))return 0;
    let flat=0,raised=0;
    for(let i=0;i<SAND_NEIGHBORS.length;i++){
        const [dx,dz,bit]=SAND_NEIGHBORS[i],nx=x+dx,nz=z+dz;
        const above=blockAt(nx,y+1,nz);
        if(above===ID.SAND)raised|=bit;
        else if(exposed(above)&&blockAt(nx,y,nz)===ID.SAND)flat|=bit;
    }
    return flat|(raised<<8);
}

/** Snapshot privado com halo de uma célula, inclusive diagonais para AO,
 * água e connected sand. Não transfere a memória viva do mundo. */
function meshSnapshotArray(scratch,key,size){
    if(!scratch)return new Uint8Array(size);
    let a=scratch[key];
    if(!a||a.length<size){let n=a?.length||64;while(n<size)n*=2;scratch[key]=a=new Uint8Array(n);}
    return a;
}
function meshSnapshotRgbArray(scratch,size){
    if(!scratch)return createRgbLightBuffer(size);
    let a=scratch.lightRgb;
    if(!a||a.length<size){let n=a?.length||64;while(n<size)n*=2;scratch.lightRgb=a=createRgbLightBuffer(n);}
    return a;
}
export function extractChunkMeshSnapshot(chunk,getChunk,{getFacing=()=>DEFAULT_BLOCK_FACING,isBurning=()=>false,getFurnaceFuel=null,isChestOpen=()=>false,scratch=null}={}){
    const CS=CHUNK_SIZE,side=CS+2,plane=side*side,CS2=CS*CS;
    const maxY=Math.max(0,Math.min(WORLD_HEIGHT-1,chunk.maxY)),height=Math.min(WORLD_HEIGHT,maxY+2);
    const size=plane*height,stateSize=CS2*(maxY+1);
    const voxels=meshSnapshotArray(scratch,'voxels',size),sky=meshSnapshotArray(scratch,'sky',size),light=meshSnapshotArray(scratch,'light',size);
    const states=meshSnapshotArray(scratch,'states',stateSize);
    const hue=meshSnapshotArray(scratch,'hue',size*3);
    const lightRgb=meshSnapshotRgbArray(scratch,size);
    if(scratch){voxels.fill(0,0,size);sky.fill(0,0,size);light.fill(0,0,size);states.fill(0,0,stateSize);hue.fill(0,0,size*3);}
    // Copia a região central por linhas; borda amostra o vizinho correto.
    // A ausência de cardinal é sólida, a diagonal ausente é ar (legado).
    const neighbors=scratch?(scratch.neighbors??=new Array(9)):new Array(9);
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++)neighbors[(dz+1)*3+dx+1]=dx||dz?getChunk(chunk.cx+dx,chunk.cz+dz):chunk;
    for(let y=0;y<height;y++)for(let z=-1;z<=CS;z++){
        const dz=z<0?-1:z>=CS?1:0,lz=z-dz*CS;
        const row=(z+1)*side+y*plane;
        for(let x=-1;x<=CS;){
            const dx=x<0?-1:x>=CS?1:0,lx=x-dx*CS;
            const count=dx?1:CS,part=neighbors[(dz+1)*3+dx+1],i=lx+lz*CS+y*CS2,dst=row+x+1;
            if(part){
                // Evita criar três views subarray por linha de 1/16 bytes.
                for(let k=0;k<count;k++){
                    voxels[dst+k]=part.data[i+k];
                    sky[dst+k]=part.skyLight?.[i+k]??0;
                    light[dst+k]=part.blockLight?.[i+k]??0;
                    // Matiz da luz artificial: 3 bytes por célula, empacotados na
                    // escala de 0..254. Zero = "sem cor" (o caminho quente).
                    const cor=part.blockLightColor;
                    if(cor){const s=(i+k)*3, d=(dst+k)*3;hue[d]=cor[s];hue[d+1]=cor[s+1];hue[d+2]=cor[s+2];}
                    // O halo inteiro também viaja no formato canônico de 16 bits;
                    // nada de máscara de byte ou reconstrução parcial no worker.
                    lightRgb[dst+k]=readPackedRgbLight(part,i+k);
                }
            }else if(!(dx&&dz))voxels.fill(1,dst,dst+count);
            x+=count;
        }
    }
    for(let y=0;y<=maxY;y++)for(let z=0;z<CS;z++)for(let x=0;x<CS;x++){
        const i=x+z*CS+y*CS2,t=chunk.data[i],b=BLOCKS[t];
        if(!b||!(b.tiles.front!==undefined||b.render==='bed'))continue;
        const wx=chunk.cx*CS+x,wz=chunk.cz*CS+z;
        let state=Math.max(0,FACING_CODES.indexOf(getFacing(wx,y,wz)));
        if(t===ID.FURNACE){
            if(isBurning(wx,y,wz))state|=4;
            const fuel=getFurnaceFuel?getFurnaceFuel(wx,y,wz):null;
            if(fuel==='coal')state|=16;
            else if(fuel==='wood')state|=32;
        }
        if(t===ID.CHEST&&isChestOpen(wx,y,wz))state|=8;
        states[i]=state;
    }
    const meshVersion=meshVersionOf(chunk);
    return {cx:chunk.cx,cz:chunk.cz,maxY,height,revision:meshVersion,meshVersion,atlasRows:ATLAS_ROWS,
        voxels:voxels.subarray(0,size),sky:sky.subarray(0,size),light:light.subarray(0,size),states:states.subarray(0,stateSize),
        hue:hue.subarray(0,size*3),lightRgb:lightRgb.subarray(0,size)};
}
const SNAPSHOT_KEYS=['voxels','sky','light','states','hue','lightRgb'];
// `aWindWeight` e `aWaterTop` entram aqui: `meshResultTransfers` deriva da lista,
// então o worker e o pool já transferem os dois buffers junto com o resto.
const RESULT_KEYS=['positions','normals','uvs','colors','torchInfluence','sandConnection','lightHue','aWindWeight','aWaterTop','indices'];
function transferBuffers(packet,keys){
    const transferSet=new Set();
    for(const key of keys){
        const buffer=packet?.[key]?.buffer;
        // SharedArrayBuffer não é transferível; vazio/destacado não entra.
        if(buffer instanceof ArrayBuffer&&buffer.byteLength>0)transferSet.add(buffer);
    }
    return [...transferSet];
}
export function meshSnapshotTransfers(snapshot){return transferBuffers(snapshot,SNAPSHOT_KEYS);}
export function meshResultTransfers(result){return transferBuffers(result,RESULT_KEYS);}

/** Pacotes de saída têm memória exclusiva e views do tamanho ativo. O pool
 * nunca contém memória viva de chunks/rascunho/BufferAttribute. */
export function createMeshPacketPool(maxBytes=32*1024*1024,maxPerKey=3){
    const bins=new Map();
    let bytes=0,reused=0,allocated=0;
    function copy(key,source){
        if(!source.length)return new source.constructor(0);
        const binKey=key+':'+source.constructor.name;
        let bin=bins.get(binKey),best=-1;
        if(bin)for(let i=0;i<bin.length;i++){
            const n=bin[i].byteLength;
            if(n>=source.byteLength&&(best<0||n<bin[best].byteLength))best=i;
        }
        let buffer;
        if(best>=0){buffer=bin.splice(best,1)[0];bytes-=buffer.byteLength;reused++;}
        else{
            let n=64;while(n<source.byteLength)n*=2;
            buffer=new ArrayBuffer(n);allocated++;
        }
        const view=new source.constructor(buffer,0,source.length);
        view.set(source);return view;
    }
    function pack(result){
        const packet={...result};
        for(const key of RESULT_KEYS)packet[key]=copy(key,result[key]);
        return packet;
    }
    function release(result){
        const seen=new Set();
        for(const key of RESULT_KEYS){
            const view=result?.[key],buffer=view?.buffer;
            if(!(buffer instanceof ArrayBuffer)||!buffer.byteLength||view.byteOffset!==0||seen.has(buffer))continue;
            seen.add(buffer);
            if(bytes+buffer.byteLength>maxBytes)continue;
            const binKey=key+':'+view.constructor.name;
            let bin=bins.get(binKey);
            if(!bin)bins.set(binKey,bin=[]);
            if(bin.length>=maxPerKey)continue;
            bin.push(buffer);bytes+=buffer.byteLength;
        }
    }
    return {pack,release,get stats(){return {bytes,reused,allocated};}};
}
export function meshVersionOf(chunk){return Math.max(chunk.meshVersion??0,chunk.revision??0);}
/** Mesmo algoritmo de produção: não usa DOM, THREE, cena ou estado global. */
function meshView(array,count){return array.subarray(0,count);}
export function buildChunkMeshBuffers(snapshot,scratch={},borrow=false){
    const CS=CHUNK_SIZE,CS2=CS*CS,side=CS+2,plane=side*side;
    const chunk=snapshot;
    const index=(x,y,z)=>x+1+(z+1)*side+y*plane;
    const blockAt=(x,y,z)=>y<0?1:y>=WORLD_HEIGHT||y>=snapshot.height?0:snapshot.voxels[index(x,y,z)];
    const skyLightAt=(x,y,z)=>y<0?0:y>=WORLD_HEIGHT?15:y>=snapshot.height?0:snapshot.sky[index(x,y,z)];
    const blockLightAt=(x,y,z)=>y<0||y>=snapshot.height?0:snapshot.light[index(x,y,z)];
    const cornerStride = CS + 1;
    const waterHeights = scratch.waterHeights ??= new Float32Array(cornerStride * cornerStride);
    const waterDepths = scratch.waterDepths ??= new Float32Array(cornerStride * cornerStride);
    let depthLayer = -1;
    const waterDepthAt = (x, y, z) => {
        if (depthLayer !== y) {
            waterDepths.fill(-1);
            depthLayer = y;
        }
        const i = x + z * cornerStride;
        if (waterDepths[i] < 0) waterDepths[i] = WaterSystem.cornerDepth(blockAt, x, y, z);
        return waterDepths[i];
    };
    let waterLayer = -1;
    const waterCornerAt = (x, y, z) => {
        if (y !== waterLayer) {
            waterHeights.fill(0);
            waterLayer = y;
        }
        const index = x + z * cornerStride;
        return waterHeights[index] ||= WaterSystem.cornerHeight(blockAt, x, y, z);
    };

    const isLayeredLeafFace = dir => dir[0] > 0 || dir[1] > 0 || dir[2] > 0;
    const solid = (nType, currentType, dir, shape) => {
        const currentRender = BLOCKS[currentType]?.render;
        const neighborRender = BLOCKS[nType]?.render;
        // Portas e camas ocupam mais de uma célula: quando o vizinho é a
        // outra metade, some só a face que está no plano da emenda. As
        // outras continuam aparecendo — a cama tem peça que para no meio da
        // célula (o travesseiro), e descartar a face dela abria um vão preto.
        if (currentRender === 'door' || currentRender === 'bed') {
            return neighborRender === currentRender && faceNaBordaDaCelula(shape, dir);
        }
        if (currentRender === 'liquid') {
            return neighborRender === 'liquid' || (nType !== 0 && BLOCKS[nType]?.opaque !== false);
        }
        // Folhas recortadas não devem apagar a face do tronco: ela precisa aparecer nos vãos da textura.
        if (neighborRender === 'cutout') {
            if (currentRender !== 'cutout') return false;
            // Mantém uma face interna por par de folhas para que os vãos revelem outras camadas da copa.
            return !isLayeredLeafFace(dir);
        }
        return nType !== 0 && BLOCKS[nType]?.opaque !== false;
    };

    const ambientOcclusionWeight = type => type===0?0:voxelOcclusionWeight(BLOCKS[type]);
    // Amostradores da matiz: à diferença do nível (que passa por
    // `averageCornerLight`), a cor precisa do **peso** de cada amostra — a média
    // simples de um canto com um vizinho de nível 6 e outro de nível 1 daria 50%
    // de azul onde a luz real é 86% vermelha. O peso é o próprio nível.
    const hueSamples = scratch.hueSamples ??= Array.from({length:4},()=>new Float32Array(3));
    const hueAt=(x,y,z,out)=>{
        if(y<0||y>=snapshot.height){out[0]=out[1]=out[2]=0;return out;}
        const base=index(x,y,z)*3;
        out[0]=snapshot.hue[base]/254;out[1]=snapshot.hue[base+1]/254;out[2]=snapshot.hue[base+2]/254;
        return out;
    };
    const averageCornerHue = (w0,w1,w2,w3,
        h0,h1,h2,h3, opaqueA, opaqueB, out)=>{
        // Mesma regra do `averageCornerLight`: dois vizinhos opacos descartam a
        // diagonal. O denominador é a soma dos pesos (nunca o 60 fixo).
        let r=w0*h0[0], g=w0*h0[1], b=w0*h0[2], total=w0;
        r+=w1*h1[0]; g+=w1*h1[1]; b+=w1*h1[2]; total+=w1;
        r+=w2*h2[0]; g+=w2*h2[1]; b+=w2*h2[2]; total+=w2;
        if(!(opaqueA&&opaqueB)){ r+=w3*h3[0]; g+=w3*h3[1]; b+=w3*h3[2]; total+=w3; }
        if(total<=0){out[0]=out[1]=out[2]=0;return out;}
        out[0]=r/total;out[1]=g/total;out[2]=b/total;
        return out;
    };
    const shade = scratch.shade ??= new Float32Array(4);
    // Matiz de canto do vértice: RGB 0..1 + força 0..1 (0 = quente puro).
    const hueShade = scratch.hueShade ??= new Float32Array(4);
    const ambientOcclusionAt = (lx, y, lz, face, corner, includeAO = true, smoothDecorationSky = false) => {
        let axisA, axisB;
        if (face.dir[0] !== 0) { axisA = 1; axisB = 2; }
        else if (face.dir[1] !== 0) { axisA = 0; axisB = 2; }
        else { axisA = 0; axisB = 1; }
        const signA = corner.pos[axisA] === 0 ? -1 : 1;
        const signB = corner.pos[axisB] === 0 ? -1 : 1;
        const baseX = lx + face.dir[0], baseY = y + face.dir[1], baseZ = lz + face.dir[2];
        const centerType = smoothDecorationSky ? blockAt(baseX, baseY, baseZ) : 0;
        let ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
        if (axisA === 0) ax = signA; else if (axisA === 1) ay = signA; else az = signA;
        if (axisB === 0) bx = signB; else if (axisB === 1) by = signB; else bz = signB;
        const sideAType = includeAO ? blockAt(baseX + ax, baseY + ay, baseZ + az) : 0;
        const sideBType = includeAO ? blockAt(baseX + bx, baseY + by, baseZ + bz) : 0;
        const cornerType = includeAO ? blockAt(baseX + ax + bx, baseY + ay + by, baseZ + az + bz) : 0;
        const sideA = ambientOcclusionWeight(sideAType);
        const sideB = ambientOcclusionWeight(sideBType);
        const cornerOcclusion = ambientOcclusionWeight(cornerType);
        const level = includeAO
            ? (sideA === 1 && sideB === 1 ? 0 : Math.max(0, 3 - sideA - sideB - cornerOcclusion))
            : 3;
        // A amostra diagonal não atravessa dois vizinhos opacos. O AO
        // permanece no RGB e na força de emissão interpolada pelo rasterizador.
        const opaqueA = (includeAO?sideA:ambientOcclusionWeight(blockAt(baseX + ax, baseY + ay, baseZ + az))) === 1;
        const opaqueB = (includeAO?sideB:ambientOcclusionWeight(blockAt(baseX + bx, baseY + by, baseZ + bz))) === 1;
        let skyCenter = skyLightAt(baseX, baseY, baseZ);
        let skySideA = skyLightAt(baseX + ax, baseY + ay, baseZ + az);
        let skySideB = skyLightAt(baseX + bx, baseY + by, baseZ + bz);
        let skyCorner = skyLightAt(baseX + ax + bx, baseY + ay + by, baseZ + az + bz);
        if (smoothDecorationSky) {
            const decoratedCenter = terrainSkyDecoration(centerType);
            const decoratedSideA = terrainSkyDecoration(sideAType);
            const decoratedSideB = terrainSkyDecoration(sideBType);
            const decoratedCorner = terrainSkyDecoration(cornerType);
            if (decoratedCenter || decoratedSideA || decoratedSideB || decoratedCorner) {
                // Sky light deliberately passes through sparse decorations such
                // as cactus. Using the full value of one decorated voxel as a
                // terrain corner paints its whole supporting SAND cell as a pale
                // square. Estimate it from the other contributing cells around
                // this corner; shared vertices see the same set, and block light
                // (torch emission) remains untouched below.
                let skySum = 0, skyCount = 0;
                if (!decoratedCenter) { skySum += skyCenter; skyCount++; }
                if (!decoratedSideA) { skySum += skySideA; skyCount++; }
                if (!decoratedSideB) { skySum += skySideB; skyCount++; }
                if (!decoratedCorner && !(opaqueA && opaqueB)) { skySum += skyCorner; skyCount++; }
                if (skyCount) {
                    const nearbySky = skySum / skyCount;
                    if (decoratedCenter) skyCenter = nearbySky;
                    if (decoratedSideA) skySideA = nearbySky;
                    if (decoratedSideB) skySideB = nearbySky;
                    if (decoratedCorner) skyCorner = nearbySky;
                }
            }
        }
        const sky = averageCornerLight(skyCenter, skySideA, skySideB, skyCorner, opaqueA, opaqueB);
        const local = averageCornerLight(
            blockLightAt(baseX, baseY, baseZ), blockLightAt(baseX + ax, baseY + ay, baseZ + az),
            blockLightAt(baseX + bx, baseY + by, baseZ + bz),
            blockLightAt(baseX + ax + bx, baseY + ay + by, baseZ + az + bz), opaqueA, opaqueB);
        const ao = 0.58 + level * 0.14;
        const base = ao * (0.18 + sky * 0.82);
        // RGB guarda a luz do céu/AO; o canal artificial separado viaja
        // no atributo existente, sem aumentar bytes do worker ou da GPU.
        shade[0] = shade[1] = shade[2] = base;
        shade[3] = local * ao;
        // Matiz da luz artificial (Etapa 2 do cogumelo): a cor do canto,
        // ponderada pela intensidade de cada amostra, e a **força** — quanto
        // ela se afasta do âmbar. Sem nenhum cogumelo por perto a força é 0 e o
        // shader reproduz o caminho quente de sempre, byte a byte.
        const w0 = blockLightAt(baseX, baseY, baseZ);
        const w1 = blockLightAt(baseX + ax, baseY + ay, baseZ + az);
        const w2 = blockLightAt(baseX + bx, baseY + by, baseZ + bz);
        const w3 = opaqueA && opaqueB ? 0 : blockLightAt(baseX + ax + bx, baseY + ay + by, baseZ + az + bz);
        // Cada amostra precisa de armazenamento próprio: `hueAt` antes reusava
        // um único vetor, fazendo h0..h3 apontarem para a última cor consultada.
        // Isso colapsava o gradiente dos cantos e produzia manchas triangulares.
        hueAt(baseX, baseY, baseZ, hueSamples[0]);
        hueAt(baseX + ax, baseY + ay, baseZ + az, hueSamples[1]);
        hueAt(baseX + bx, baseY + by, baseZ + bz, hueSamples[2]);
        hueAt(baseX + ax + bx, baseY + ay + by, baseZ + az + bz, hueSamples[3]);
        averageCornerHue(w0, w1, w2, w3, hueSamples[0], hueSamples[1], hueSamples[2], hueSamples[3],
            opaqueA, opaqueB, hueShade);
        // Força = saturação da matiz. Uma célula quente (254,254,254) tem
        // saturação 0; uma vermelha pura tem 1. É o que o shader interpola.
        const hi = Math.max(hueShade[0], hueShade[1], hueShade[2]);
        const lo = Math.min(hueShade[0], hueShade[1], hueShade[2]);
        hueShade[3] = hi > 0 ? (hi - lo) / hi : 0;
    };

    // Buffers de rascunho reaproveitados entre chunks: `growTypedArray` pode
    // trocar as arrays no meio do caminho, e `storeScratch()` devolve a versão
    // final para a próxima malha usar.
    let { positions, normals, uvs, colors, torchInfluence, sandConnection, lightHue, aWindWeight, aWaterTop, indices, cutoutIndices, waterIndices } =
        acquireMeshScratch(scratch, CS * CS * 8, CS * CS * 12);
    const storeScratch = () => storeMeshScratch(scratch, {
        positions, normals, uvs, colors, torchInfluence, sandConnection, lightHue, aWindWeight, aWaterTop, indices, cutoutIndices, waterIndices,
    });
    let vertexCount = 0, indexCount = 0, cutoutIndexCount = 0, waterIndexCount = 0;
    const growTypedArray = (array, required) => {
        if (required <= array.length) return array;
        let capacity = Math.max(64, array.length);
        while (capacity < required) capacity *= 2;
        const grown = new array.constructor(capacity);
        grown.set(array);
        return grown;
    };
    let torchCells;
    const tileUV = scratch.tileUV ??= { u0: 0, v0: 0, uWidth: 0, vHeight: 0 };

    for (let y = 0; y <= chunk.maxY; y++) {
        for (let lz = 0; lz < CS; lz++) {
            for (let lx = 0; lx < CS; lx++) {
                const t = blockAt(lx,y,lz);
                if (t === 0) continue;
                const block = BLOCKS[t];
                if (block.render === 'instanced') continue;
                if (block.render === 'torch') {
                    (torchCells ??= []).push([lx, y, lz, t]);
                    continue;
                }
                const tiles = block.tiles;
                const renderMode = block.render;
                const wx = chunk.cx * CS + lx, wz = chunk.cz * CS + lz;
                // A cama desenha forma própria em qualquer direção, então
                // ela lê `facing` mesmo sem ter face frontal.
                const facing = tiles.front !== undefined || renderMode === 'bed'
                    ? FACING_CODES[snapshot.states[lx + lz * CS + y * CS2]&3] : DEFAULT_BLOCK_FACING;
                const shapes = renderMode === 'bed' || renderMode === 'door' ? cachedBlockShapes(t,facing,renderMode) : NO_SHAPES;
                const shapeCount = shapes.length;
                for (let shapeIndex = 0; shapeIndex < shapeCount; shapeIndex++) {
                    const shape = shapes[shapeIndex];
                    for (const f of FACES) {
                    const neighborX = lx + f.dir[0], neighborY = y + f.dir[1], neighborZ = lz + f.dir[2];
                    const neighborType = blockAt(neighborX, neighborY, neighborZ);
                    const leafLayerFace = renderMode === 'cutout' && BLOCKS[neighborType]?.render === 'cutout' && isLayeredLeafFace(f.dir);
                    if (solid(neighborType, t, f.dir, shape)) continue;
                    const frontFace = tiles.front !== undefined && isFrontFace(f.dir, facing);
                    let faceTile = t === ID.STONE
                        ? stoneTileForFace(f.dir)
                        : t === ID.COBBLE ? cobbleTileForFace(f.dir)
                            : tileForBlockFace(tiles, f.kind, f.dir, facing);
                    const blockState = snapshot.states[lx + lz * CS + y * CS2];
                    const furnaceFlameFace = frontFace && t === ID.FURNACE && (blockState & 4) !== 0;
                    if (frontFace && t === ID.FURNACE) {
                        const fuelBits = blockState & 48;
                        if (furnaceFlameFace) {
                            faceTile = fuelBits === 32 ? TILE.FURNACE_FRONT_ON_WOOD : TILE.FURNACE_FRONT_ON;
                        } else if (fuelBits === 16) {
                            faceTile = TILE.FURNACE_FRONT_COAL;
                        } else if (fuelBits === 32) {
                            faceTile = TILE.FURNACE_FRONT_WOOD;
                        }
                    }
                    if (frontFace && t === ID.CHEST && (blockState & 8) !== 0) {
                        faceTile = TILE.CHEST_FRONT_OPEN;
                    }
                    const tile = shape ? shape.tiles[f.kind]
                        : t === ID.STONE ? faceTile : variantTile(faceTile, wx, y, wz);
                    // Peça de forma própria pode declarar uma face como
                    // enterrada (`null`): ela existe dentro de outra caixa do
                    // mesmo modelo e nunca é vista.
                    if (tile == null) continue;
                    atlasUVInto(tile, ATLAS_UV_PAD_PX, tileUV);
                    if (snapshot.atlasRows && snapshot.atlasRows !== ATLAS_ROWS) {
                        const targetRows = snapshot.atlasRows;
                        const row = Math.floor(tile / ATLAS_COLUMNS);
                        const atlasHeight = targetRows * TILE_PX;
                        tileUV.v0 = ((targetRows - 1 - row) * TILE_PX + ATLAS_UV_PAD_PX) / atlasHeight;
                        tileUV.vHeight = (TILE_PX - 2 * ATLAS_UV_PAD_PX) / atlasHeight;
                    }
                    const ndx = vertexCount;
                    positions = growTypedArray(positions, (vertexCount + 4) * 3);
                    normals = growTypedArray(normals, (vertexCount + 4) * 3);
                    uvs = growTypedArray(uvs, (vertexCount + 4) * 2);
                    colors = growTypedArray(colors, (vertexCount + 4) * 3);
                    // `vec2`: x é a luz da tocha, y o fogo da fornalha. Fundidos
                    // num atributo só para o programa do terreno não passar dos oito
                    // slots de vértice do WebGL1 (o limite mínimo).
                    torchInfluence = growTypedArray(torchInfluence, (vertexCount + 4) * 2);
                    sandConnection = growTypedArray(sandConnection, vertexCount + 4);
                    lightHue = growTypedArray(lightHue, (vertexCount + 4) * 3);
                    aWindWeight = growTypedArray(aWindWeight, vertexCount + 4);
                    aWaterTop = growTypedArray(aWaterTop, vertexCount + 4);
                    const sandMask = !shape && f.kind==='top' ? sandConnectionMaskAt(blockAt,lx,y,lz,t) : 0;
                    let target, targetOffset;
                    if (renderMode === 'cutout' || renderMode === 'door' || renderMode === 'bed') {
                        cutoutIndices = growTypedArray(cutoutIndices, cutoutIndexCount + 6);
                        target = cutoutIndices; targetOffset = cutoutIndexCount; cutoutIndexCount += 6;
                    } else if (renderMode === 'liquid') {
                        waterIndices = growTypedArray(waterIndices, waterIndexCount + 6);
                        target = waterIndices; targetOffset = waterIndexCount; waterIndexCount += 6;
                    } else {
                        indices = growTypedArray(indices, indexCount + 6);
                        target = indices; targetOffset = indexCount; indexCount += 6;
                    }
                    let nx = f.dir[0], nz = f.dir[2];
                    if (renderMode === 'liquid' && f.kind === 'top') {
                        const h00 = waterCornerAt(lx, y, lz), h11 = waterCornerAt(lx + 1, y, lz + 1);
                        const h10 = waterCornerAt(lx + 1, y, lz), h01 = waterCornerAt(lx, y, lz + 1);
                        nx = (h00 + h01 - h10 - h11) * 0.5;
                        nz = (h00 + h10 - h01 - h11) * 0.5;
                    }
                    let cornerIndex = 0;
                    for (const c of f.corners) {
                        let py = y + (shape ? shape.min[1] + c.pos[1] * (shape.max[1] - shape.min[1]) : c.pos[1]);
                        if (renderMode === 'liquid' && c.pos[1] === 1) {
                            py = y + waterCornerAt(lx + c.pos[0], y, lz + c.pos[2]);
                        }
                        const vertex = vertexCount + cornerIndex++;
                        const p = vertex * 3, uv = vertex * 2;
                        const layerInset = leafLayerFace ? 0.008 : 0;
                        positions[p] = lx + (shape ? shape.min[0] + c.pos[0] * (shape.max[0] - shape.min[0]) : c.pos[0]) - f.dir[0] * layerInset;
                        positions[p + 1] = py - f.dir[1] * layerInset;
                        positions[p + 2] = lz + (shape ? shape.min[2] + c.pos[2] * (shape.max[2] - shape.min[2]) : c.pos[2]) - f.dir[2] * layerInset;
                        normals[p] = nx; normals[p + 1] = f.dir[1]; normals[p + 2] = nz;
                        if (renderMode === 'liquid') {
                            uvs[uv] = waterDepthAt(lx + c.pos[0], y, lz + c.pos[2]);
                            uvs[uv + 1] = skyLightAt(lx, y + 1, lz) / 15;
                        } else {
                            uvs[uv] = tileUV.u0 + c.uv[0] * tileUV.uWidth;
                            uvs[uv + 1] = tileUV.v0 + c.uv[1] * tileUV.vHeight;
                        }
                        ambientOcclusionAt(lx, y, lz, f, c, renderMode !== 'liquid', renderMode === 'opaque' && f.kind === 'top');
                        colors[p] = shade[0]; colors[p + 1] = shade[1]; colors[p + 2] = shade[2];
                        const torchSlot = vertex * 2;
                        torchInfluence[torchSlot] = shade[3];
                        torchInfluence[torchSlot + 1] = furnaceFlameFace ? 1 : 0;
                        sandConnection[vertex] = sandMask;
                        // Só RGB: a força é a saturação da matiz, derivada no
                        // shader. O quarto componente custava um atributo de
                        // vértice inteiro num programa que já usava oito — o
                        // limite mínimo do WebGL1.
                        const hueSlot = vertex * 3;
                        lightHue[hueSlot] = hueShade[0];
                        lightHue[hueSlot + 1] = hueShade[1];
                        lightHue[hueSlot + 2] = hueShade[2];
                        // --- pesos dos shaders de ambiente (GPU) ---
                        // `aWindWeight` é função **só da aresta** em que o vértice
                        // está, nunca da quada: duas faces que dividem a mesma
                        // aresta leem a mesma célula e recebem o mesmo número,
                        // então folhagem empilhada não rasga no meio do bloco.
                        // Célula de corte termina aqui (raiz presa) = 0; topo
                        // exposto, sem bloco de corte acima (ponta solta) = 1.
                        // Portas e camas entram no mesmo grupo de índices, mas
                        // nascem em 0 — móvel não balança com o vento.
                        aWindWeight[vertex] = renderMode === 'cutout' &&
                            !cutoutType(blockAt(lx, y + c.pos[1], lz)) ? 1 : 0;
                        // `aWaterTop`: só a superfície superior exposta (+Y) sobe.
                        // Laterais (±X, ±Z) e base (−Y) ficam em 0; como todo vértice
                        // do topo lê a mesma aresta do bloco, a onda é contínua de
                        // bloco em bloco e de chunk em chunk — sem fresta na junta.
                        aWaterTop[vertex] = renderMode === 'liquid' && f.kind === 'top' ? 1 : 0;
                    }
                    vertexCount += 4;
                    target[targetOffset] = ndx; target[targetOffset + 1] = ndx + 1;
                    target[targetOffset + 2] = ndx + 2; target[targetOffset + 3] = ndx + 2;
                    target[targetOffset + 4] = ndx + 1; target[targetOffset + 5] = ndx + 3;
                    }
                }
            }
        }
    }


    storeScratch();
    const totalIndexCount=indexCount+cutoutIndexCount+waterIndexCount;
    const IndexType=vertexCount>65535?Uint32Array:Uint16Array;
    let mergedIndices;
    if(borrow){
        const key=IndexType===Uint32Array?'merged32':'merged16';
        const cached=scratch[key]??=new IndexType(64);
        const grown=growTypedArray(cached,totalIndexCount);
        scratch[key]=grown;mergedIndices=grown.subarray(0,totalIndexCount);
    }else mergedIndices=new IndexType(totalIndexCount);
    mergedIndices.set(indices.subarray(0,indexCount),0);
    mergedIndices.set(cutoutIndices.subarray(0,cutoutIndexCount),indexCount);
    mergedIndices.set(waterIndices.subarray(0,waterIndexCount),indexCount+cutoutIndexCount);
    return {revision:snapshot.revision,meshVersion:snapshot.meshVersion??snapshot.revision,vertexCount,indexCount,cutoutIndexCount,waterIndexCount,torchCells,
        positions:borrow?meshView(positions,vertexCount*3):exactMeshBuffer(positions,vertexCount*3),normals:borrow?meshView(normals,vertexCount*3):exactMeshBuffer(normals,vertexCount*3),
        uvs:borrow?meshView(uvs,vertexCount*2):exactMeshBuffer(uvs,vertexCount*2),colors:borrow?meshView(colors,vertexCount*3):exactMeshBuffer(colors,vertexCount*3),
        torchInfluence:borrow?meshView(torchInfluence,vertexCount*2):exactMeshBuffer(torchInfluence,vertexCount*2),
        sandConnection:borrow?meshView(sandConnection,vertexCount):exactMeshBuffer(sandConnection,vertexCount),
        lightHue:borrow?meshView(lightHue,vertexCount*3):exactMeshBuffer(lightHue,vertexCount*3),
        aWindWeight:borrow?meshView(aWindWeight,vertexCount):exactMeshBuffer(aWindWeight,vertexCount),
        aWaterTop:borrow?meshView(aWaterTop,vertexCount):exactMeshBuffer(aWaterTop,vertexCount),
        indices:mergedIndices};
}

export function markChunkDirty(dirty,chunk,priority=0){
    chunk.meshVersion=meshVersionOf(chunk)+1;
    chunk.revision=chunk.meshVersion; // compatibilidade com o handoff granular
    chunk.meshPriority=Math.max(chunk.meshPriority??0,priority);
    dirty.add(chunk);
}
export function compareMeshPriority(a,b,pcx,pcz,visible){
    return (b.meshPriority??0)-(a.meshPriority??0)||(visible ? Number(visible(b))-Number(visible(a)) : 0)||
        ((a.cx-pcx)**2+(a.cz-pcz)**2)-((b.cx-pcx)**2+(b.cz-pcz)**2);
}
/** Seleção incremental no Set deduplicado: prioridade, frustum e distância.
 * Sem lista temporária nem sort; uma busca interrompida continua no próximo frame. */
export function createDirtyMeshSelector(dirty, eligible, visible = null, now = () => performance.now()) {
    let cursor=null,best=null,cx=NaN,cz=NaN,size=-1,exhausted=false;
    function invalidate(){cursor=null;best=null;exhausted=false;size=-1;}
    function next(pcx,pcz,deadline=Infinity){
        if(size!==dirty.size||pcx!==cx||pcz!==cz){
            invalidate();size=dirty.size;cx=pcx;cz=pcz;
        }
        if(exhausted)return null;
        cursor??=dirty.values();
        while(now()<deadline){
            const item=cursor.next();
            if(item.done){
                const picked=best;cursor=null;best=null;exhausted=!picked;
                return picked;
            }
            const c=item.value;
            if(eligible(c,pcx,pcz)&&(!best||compareMeshPriority(c,best,pcx,pcz,visible)<0))best=c;
        }
        return null;
    }
    return {next,invalidate,get exhausted(){return exhausted;}};
}
/** Orçamento cooperativo: não interrompe operação JS já iniciada. */
export function createMeshFrameBudget(now=()=>performance.now(),limit=MESH_CPU_BUDGET_MS,maxJobs=MAX_MESH_UPLOADS_PER_FRAME){
    let deadline=0,jobs=0,urgent=false,unlimited=false;
    return {
        begin(all=false){unlimited=all;deadline=all?Infinity:now()+limit;jobs=0;urgent=false;},
        get deadline(){return deadline;},
        get remaining(){return Math.max(0,deadline-now());},
        get slots(){return unlimited?Infinity:Math.max(0,maxJobs-jobs);},
        canStart(){return (unlimited||jobs<maxJobs)&&now()<deadline;},
        takeUrgent(){if(urgent)return false;urgent=true;return true;},
        consume(n=1){jobs+=n;},
    };
}
function mesherWorkerUrl(){
    const url=new URL('./world-mesher-worker.js',import.meta.url);
    const v=new URL(import.meta.url).searchParams.get('v');
    if(v)url.searchParams.set('v',v);
    return url;
}
/** Um job em voo e até duas respostas aguardando upload. A identidade do
 * chunk, além da revisão, impede aplicar uma resposta após unload/reload. */
export function createChunkMeshQueue({workerFactory=()=>new Worker(mesherWorkerUrl(),{type:'module'}),
    current,redirty,apply,now=()=>performance.now()}){
    let worker=null,inflight=null,nextId=1,snapshotScratch={};
    const ready=[];
    let completed=0,recycled=0,stale=0,poolReused=0;
    function valid(job){return current(job.chunk)&&job.meshVersion===meshVersionOf(job.chunk)&&job.chunk.appliedMeshRevision!==job.meshVersion;}
    function hasCurrent(chunk){
        const version=meshVersionOf(chunk);
        if(inflight?.chunk===chunk&&inflight.meshVersion===version)return true;
        for(const job of ready)if(job.chunk===chunk&&job.meshVersion===version)return true;
        return false;
    }
    function recycle(result,pooled){
        if(!worker||!pooled)return;
        const transfer=meshResultTransfers(result);
        if(!transfer.length)return;
        try{worker.postMessage({kind:'recycle',result},transfer);recycled++;}
        catch{ /* Resultado já consumido: falha de reciclagem não perde edição. */ }
    }
    function requeue(job){
        if(current(job.chunk)&&job.chunk.appliedMeshRevision!==meshVersionOf(job.chunk)&&!hasCurrent(job.chunk))redirty(job.chunk);
    }
    function fail(event){
        event?.preventDefault?.();
        worker?.terminate();worker=null;
        const active=inflight;inflight=null;
        const pending=ready.splice(0);
        if(active)requeue(active);
        for(const job of pending)requeue(job);
        snapshotScratch={};
    }
    function invalidate(chunk){
        for(let i=ready.length-1;i>=0;i--){
            const job=ready[i];
            if(job.chunk!==chunk||valid(job))continue;
            ready.splice(i,1);stale++;recycle(job.result,job.pooled);
        }
    }
    try{
        worker=workerFactory();
        worker.onmessage=({data})=>{
            if(!inflight||data?.jobId!==inflight.id)return;
            if(data.error||!data.result||(data.meshVersion??data.result.meshVersion??data.result.revision)!==inflight.meshVersion||
                (data.result.meshVersion??data.result.revision)!==inflight.meshVersion){fail();return;}
            const job=inflight;inflight=null;completed++;
            // O worker devolve os quatro buffers de entrada, mesmo para resposta obsoleta.
            if(data.snapshotBuffers)for(const key of SNAPSHOT_KEYS){
                const view=data.snapshotBuffers[key];
                if(view?.buffer instanceof ArrayBuffer&&view.buffer.byteLength)
                    snapshotScratch[key]=new Uint8Array(view.buffer);
            }
            poolReused=data.poolReused??poolReused;
            if(valid(job)){job.result=data.result;job.pooled=data.pooled;ready.push(job);}
            else{stale++;recycle(data.result,data.pooled);requeue(job);}
        };
        worker.onerror=fail;worker.onmessageerror=fail;
    }catch{fail();}
    return {
        get available(){return !!worker;},
        get canDispatch(){return !!worker&&!inflight&&ready.length<MAX_MESH_UPLOADS_PER_FRAME;},
        get snapshotScratch(){return snapshotScratch;},
        hasCurrent,invalidate,
        dispatch(chunk,snapshot){
            if(!worker)return false;
            if(hasCurrent(chunk))return true;
            if(!this.canDispatch)return false;
            const meshVersion=snapshot.meshVersion??snapshot.revision;
            if(meshVersion!==meshVersionOf(chunk))return false;
            const job={id:nextId++,chunk,meshVersion};
            inflight=job;
            try{
                worker.postMessage({kind:'build',jobId:job.id,meshVersion,snapshot},meshSnapshotTransfers(snapshot));
                // A propriedade dos buffers transferidos agora é do worker.
                snapshotScratch={};return true;
            }catch{fail();return false;}
        },
        get pending(){return ready.length+Number(Boolean(inflight));},
        get stats(){return {available:!!worker,pending:this.pending,completed,recycled,stale,poolReused};},
        drain(pcx,pcz,max=MAX_MESH_UPLOADS_PER_FRAME,budget=MESH_UPLOAD_BUDGET_MS,visible){
            const start=now();let count=0;
            if(ready.length>1&&compareMeshPriority(ready[0].chunk,ready[1].chunk,pcx,pcz,visible)>0){
                const first=ready[0];ready[0]=ready[1];ready[1]=first;
            }
            while(ready.length&&count<max&&now()-start<budget){
                const job=ready.shift();
                if(!valid(job)){stale++;recycle(job.result,job.pooled);requeue(job);continue;}
                // applyChunkMesh copia para buffers próprios da geometria antes
                // de retornar. Transferir o pacote de volta não destaca VBOs.
                try{apply(job.chunk,job.result);count++;}
                finally{recycle(job.result,job.pooled);}
            }
            return count;
        },
        dispose(){fail();},
    };
}
