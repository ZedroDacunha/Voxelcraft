// Construtores de geometria do mundo: caixas de bloco, sprites de item,
// tocha na mão e chama da tocha. Todos são funções puras (desenhadas a partir
// de tabelas de catálogo e arrays do THREE) e não tocam no estado do jogo —
// o game.js desempenha o THREE e a dependência e usa as funções devolvidas.
//
// Extraídos de `src/core/game.js` para o fatiamento do subsistema de malhas
// (`src/world/`). A aparência da malha não muda: o mesmo canto, a mesma UV.

import { ID,BLOCKS,TILE,ATLAS_COLUMNS,ATLAS_ROWS,atlasUV,atlasUVInto,ATLAS_UV_PAD_PX } from '../../world-catalog.js';
import { SAND_EDGE_BITS,SAND_MASK_COLUMNS,getSandMaskTexture } from '../textures/block-textures.js';

import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';
import { FACES,faceNaBordaDaCelula } from '../../world-faces.js';
import { DEFAULT_BLOCK_FACING,isFrontFace,tileForBlockFace } from '../../world-block-orientation.js';
import { bedShapes,bedPart,bedColor } from '../../world-bed.js';
import { NO_SHAPES,doorPartShape,variantTile } from './world-geometry.js';
import { averageCornerLight } from './world-lighting.js';
import { createWaterSystemClass } from '../../world-water.js';
import { acquireMeshScratch,storeMeshScratch,exactMeshBuffer } from '../../world-mesh-buffers.js';

const WaterSystem=createWaterSystemClass({BLOCKS,ID,WORLD_HEIGHT});
const FACING_CODES=Object.freeze([DEFAULT_BLOCK_FACING,'north','east','west']);
const SHAPE_CACHE=[];
function cachedBlockShapes(type,facing,render){
    const key=type*4+FACING_CODES.indexOf(facing);
    return SHAPE_CACHE[key]??=(render==='bed'?bedShapes(bedPart(type),facing,bedColor(type)):[doorPartShape(type,facing)]);
}
export const MAX_MESH_UPLOADS_PER_FRAME=2;
export const MESH_UPLOAD_BUDGET_MS=2.5;
export const MESH_CPU_BUDGET_MS=3.5;
const SAND_NEIGHBORS=Object.freeze([
    [0,-1,SAND_EDGE_BITS.N],[0,1,SAND_EDGE_BITS.S],[1,0,SAND_EDGE_BITS.E],[-1,0,SAND_EDGE_BITS.W],
    [1,-1,SAND_EDGE_BITS.NE],[-1,-1,SAND_EDGE_BITS.NW],[1,1,SAND_EDGE_BITS.SE],[-1,1,SAND_EDGE_BITS.SW],
]);
export function sandConnectionEligible(type) {
    return type===ID.GRASS||type===ID.DIRT||type===ID.GRAVEL||type===ID.STONE;
}
function exposed(type) {return type===0||BLOCKS[type]?.opaque===false;}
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

/**
 * Uma máscara por face, interpolação constante nos quatro vértices.
 * A amostra do tile SAND usa as mesmas UVs locais/pad que a face superior,
 * antes de AO, luz de tocha, seleção, fog e transformação de cor.
 * Não há plano sobreposto, z-fighting, material extra ou draw call.
 */
export function configureSandConnection(THREE,material) {
    const original=material.onBeforeCompile,key=material.customProgramCacheKey();
    const sand=atlasUV(TILE.SAND,0),texture=getSandMaskTexture(THREE);
    material.customProgramCacheKey=()=>key+'-sand-connection-v1';
    material.onBeforeCompile=function(shader,renderer){
        original.call(this,shader,renderer);
        shader.uniforms.uSandMask={value:texture};
        shader.uniforms.uSandAtlasGrid={value:new THREE.Vector2(ATLAS_COLUMNS,ATLAS_ROWS)};
        shader.uniforms.uSandAtlasCell={value:new THREE.Vector2(sand.u0*ATLAS_COLUMNS,sand.v0*ATLAS_ROWS)};
        shader.vertexShader=shader.vertexShader.replace('#include <common>',
            '#include <common>\nattribute float sandConnection;\nvarying float vSandConnection;')
            .replace('#include <uv_vertex>','#include <uv_vertex>\nvSandConnection = sandConnection;');
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
            '#include <common>\nuniform sampler2D uSandMask;\nuniform vec2 uSandAtlasGrid;\nuniform vec2 uSandAtlasCell;\nvarying float vSandConnection;')
            .replace('#include <map_fragment>',`#include <map_fragment>
                if (vSandConnection > 0.5) {
                    float sandCode = floor(vSandConnection + 0.5);
                    float flatMask = mod(sandCode, 256.0);
                    float raisedMask = floor(sandCode / 256.0);
                    vec2 localUV = fract(vMapUv * uSandAtlasGrid);
                    vec2 flatCell = vec2(mod(flatMask, 16.0), floor(flatMask / 16.0));
                    vec2 raisedCell = vec2(mod(raisedMask, 16.0), floor(raisedMask / 16.0));
                    float cover = 0.0;
                    if (flatMask > 0.5) cover = texture2D(uSandMask, (flatCell + localUV) / ${SAND_MASK_COLUMNS}.0).r;
                    if (raisedMask > 0.5 && cover < 0.5) cover = max(cover, texture2D(uSandMask, (raisedCell + localUV) / ${SAND_MASK_COLUMNS}.0).g);
                    if (cover > 0.5) {
                        vec3 sandRGB = texture2D(map, (uSandAtlasCell + localUV) / uSandAtlasGrid).rgb;
                        diffuseColor.rgb = diffuse * sandRGB;
                    }
                }`);
    };
}

/**
 * Cria a factory dos construtores de geometria. O THREE e as tabelas de
 * catálogo entram por parâmetro, de modo que o módulo não depende de nenhum
 * estado global do jogo e não cria dependência circular com `game.js`.
 */
export function createMesher(THREE, deps) {
    const { BLOCKS, FACES, atlasUV, ATLAS_UV_PAD_PX, tileForBlockFace, DEFAULT_BLOCK_FACING, bedHandGeometry } = deps;

    function createTorchFlameTexture() {
        const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 32;
        const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
        for (let y = 0; y < 32; y++) {
            const center = 8 + Math.sin(y * 0.48) * 1.2;
            const width = y < 5 ? 1.5 + y * 0.55 : y < 15 ? 5 + (y - 5) * 0.2 : y < 25 ? 7 - (y - 15) * 0.22 : 4 - (y - 25) * 0.25;
            for (let x = 0; x < 16; x++) {
                const dx = Math.abs(x + 0.5 - center);
                if (dx > width) continue;
                const color = y < 6 ? (dx < width * 0.45 ? '#ff7a18' : '#d92e18') : y < 14 ? (dx < width * 0.42 ? '#fff06a' : '#ff7b12') : y < 25 ? (dx < width * 0.48 ? '#fff5a0' : '#ffd52b') : (dx < width * 0.45 ? '#fff9df' : '#ffdc42');
                ctx.fillStyle = color; ctx.fillRect(x, y, 1, 1);
            }
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter; texture.generateMipmaps = false;
        if ('colorSpace' in texture && THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    function buildTorchFlameGeometry(centers) {
        const positions = [], uvs = [], phases = [], indices = [], half = 0.16, bottom = 0.66, height = 0.36;
        for (const [x, y, z, phase] of centers) for (let plane = 0; plane < 2; plane++) {
            const base = positions.length / 3;
            if (plane === 0) positions.push(x-half,y+bottom,z, x+half,y+bottom,z, x-half,y+bottom+height,z, x+half,y+bottom+height,z);
            else positions.push(x,y+bottom,z-half, x,y+bottom,z+half, x,y+bottom+height,z-half, x,y+bottom+height,z+half);
            uvs.push(0,0, 1,0, 0,1, 1,1); phases.push(phase, phase, phase, phase); indices.push(base,base+1,base+2, base+2,base+1,base+3);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute('flamePhase', new THREE.Float32BufferAttribute(phases, 1));
        geometry.setIndex(indices); geometry.computeVertexNormals();
        return geometry;
    }

    function buildHeldTorchFlameGeometry() {
        const positions = [], uvs = [], phases = [], indices = [];
        const halfWidth = 0.119, halfDepth = 0.055, bottom = 0, height = 0.272, phase = 1.9;
        for (let plane = 0; plane < 2; plane++) {
            const base = positions.length / 3;
            if (plane === 0) positions.push(-halfWidth,bottom,0.002, halfWidth,bottom,0.002, -halfWidth,bottom+height,0.002, halfWidth,bottom+height,0.002);
            else positions.push(0,bottom,-halfDepth, 0,bottom,halfDepth, 0,bottom+height,-halfDepth, 0,bottom+height,halfDepth);
            uvs.push(0,0, 1,0, 0,1, 1,1); phases.push(phase, phase, phase, phase);
            indices.push(base,base+1,base+2, base+2,base+1,base+3);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute('flamePhase', new THREE.Float32BufferAttribute(phases, 1));
        geometry.setIndex(indices); geometry.computeVertexNormals();
        return geometry;
    }

    function buildCubeGeo(tiles, size, facing = DEFAULT_BLOCK_FACING) {
        const positions = [], normals = [], uvs = [], indices = [];
        for (const f of FACES) {
            const tile = tileForBlockFace(tiles, f.kind, f.dir, facing);
            const { u0, v0, uWidth, vHeight } = atlasUV(tile, ATLAS_UV_PAD_PX);
            const ndx = positions.length / 3;
            for (const c of f.corners) {
                positions.push((c.pos[0] - 0.5) * size, (c.pos[1] - 0.5) * size, (c.pos[2] - 0.5) * size);
                normals.push(f.dir[0], f.dir[1], f.dir[2]);
                uvs.push(u0 + c.uv[0] * uWidth, v0 + c.uv[1] * vHeight);
            }
            indices.push(ndx, ndx + 1, ndx + 2, ndx + 2, ndx + 1, ndx + 3);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        return geo;
    }

    function buildSpriteGeo(pix, px, depth) {
        const pos = [], nor = [], col = [], ind = [];
        // O lado vem da própria arte: o ícone de bloco é 32×32 e os itens, 16×16.
        // Fixar 16 cortava a arte maior e esticava o pedaço que sobrava.
        const n = pix.length, meio = n / 2;
        const filled = (cx, cy) => cx >= 0 && cx < n && cy >= 0 && cy < n && pix[cy][cx];
        const tmp = new THREE.Color();
        for (let cy = 0; cy < n; cy++) {
            for (let cx = 0; cx < n; cx++) {
                const c = pix[cy][cx];
                if (!c) continue;
                tmp.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
                const gy = n - 1 - cy;
                for (const f of FACES) {
                    if (f.dir[2] === 0 && filled(cx + f.dir[0], cy - f.dir[1])) continue;
                    const base = pos.length / 3;
                    for (const k of f.corners) {
                        pos.push((cx - meio + k.pos[0]) * px, (gy - meio + k.pos[1]) * px, (k.pos[2] - 0.5) * depth);
                        nor.push(f.dir[0], f.dir[1], f.dir[2]);
                        col.push(tmp.r, tmp.g, tmp.b);
                    }
                    ind.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
                }
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.setIndex(ind);
        return geo;
    }

    /**
     * A cama na mão: o modelo de duas células, montado a partir dos arrays puros
     * de `world-bed-hand.js` (é lá que mora a conta e o teste).
     */
    function buildHeldBedGeo(color) {
        const { positions, normals, uvs, indices } = bedHandGeometry(color);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        return geo;
    }

    return {
        createTorchFlameTexture,
        buildTorchFlameGeometry,
        buildHeldTorchFlameGeometry,
        buildCubeGeo,
        buildSpriteGeo,
        buildHeldBedGeo,
    };
}

/** Snapshot privado com halo de uma célula, inclusive diagonais para AO,
 * água e connected sand. Não transfere a memória viva do mundo. */
function meshSnapshotArray(scratch,key,size){
    if(!scratch)return new Uint8Array(size);
    let a=scratch[key];
    if(!a||a.length<size){let n=a?.length||64;while(n<size)n*=2;scratch[key]=a=new Uint8Array(n);}
    return a;
}
export function extractChunkMeshSnapshot(chunk,getChunk,{getFacing=()=>DEFAULT_BLOCK_FACING,isBurning=()=>false,isChestOpen=()=>false,scratch=null}={}){
    const CS=CHUNK_SIZE,side=CS+2,plane=side*side,CS2=CS*CS;
    const maxY=Math.max(0,Math.min(WORLD_HEIGHT-1,chunk.maxY)),height=Math.min(WORLD_HEIGHT,maxY+2);
    const size=plane*height,stateSize=CS2*(maxY+1);
    const voxels=meshSnapshotArray(scratch,'voxels',size),sky=meshSnapshotArray(scratch,'sky',size),light=meshSnapshotArray(scratch,'light',size);
    const states=meshSnapshotArray(scratch,'states',stateSize);
    if(scratch){voxels.fill(0,0,size);sky.fill(0,0,size);light.fill(0,0,size);states.fill(0,0,stateSize);}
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
        if(t===ID.FURNACE&&isBurning(wx,y,wz))state|=4;
        if(t===ID.CHEST&&isChestOpen(wx,y,wz))state|=8;
        states[i]=state;
    }
    return {cx:chunk.cx,cz:chunk.cz,maxY,height,revision:chunk.revision??0,voxels,sky,light,states};
}
export function meshSnapshotTransfers(snapshot){
    return [snapshot.voxels.buffer,snapshot.sky.buffer,snapshot.light.buffer,snapshot.states.buffer];
}
export function meshResultTransfers(result){
    return [result.positions.buffer,result.normals.buffer,result.uvs.buffer,result.colors.buffer,
        result.torchInfluence.buffer,result.furnaceFlame.buffer,result.sandConnection.buffer,result.indices.buffer];
}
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

    const ambientOcclusionWeight = type => {
        if (type === 0 || BLOCKS[type]?.render === 'liquid' || BLOCKS[type]?.render === 'torch') return 0;
        const render = BLOCKS[type]?.render;
        return render === 'cutout' || render === 'door' || render === 'bed' ? 0.35 : 1;
    };
    const shade = scratch.shade ??= new Float32Array(4);
    const ambientOcclusionAt = (lx, y, lz, face, corner, includeAO = true) => {
        let axisA, axisB;
        if (face.dir[0] !== 0) { axisA = 1; axisB = 2; }
        else if (face.dir[1] !== 0) { axisA = 0; axisB = 2; }
        else { axisA = 0; axisB = 1; }
        const signA = corner.pos[axisA] === 0 ? -1 : 1;
        const signB = corner.pos[axisB] === 0 ? -1 : 1;
        const baseX = lx + face.dir[0], baseY = y + face.dir[1], baseZ = lz + face.dir[2];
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
        const sky = averageCornerLight(
            skyLightAt(baseX, baseY, baseZ), skyLightAt(baseX + ax, baseY + ay, baseZ + az),
            skyLightAt(baseX + bx, baseY + by, baseZ + bz),
            skyLightAt(baseX + ax + bx, baseY + ay + by, baseZ + az + bz), opaqueA, opaqueB);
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
    };

    // Buffers de rascunho reaproveitados entre chunks: `growTypedArray` pode
    // trocar as arrays no meio do caminho, e `storeScratch()` devolve a versão
    // final para a próxima malha usar.
    let { positions, normals, uvs, colors, torchInfluence, furnaceFlame, sandConnection, indices, cutoutIndices, waterIndices } =
        acquireMeshScratch(scratch, CS * CS * 8, CS * CS * 12);
    const storeScratch = () => storeMeshScratch(scratch, {
        positions, normals, uvs, colors, torchInfluence, furnaceFlame, sandConnection, indices, cutoutIndices, waterIndices,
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
                    let faceTile = tileForBlockFace(tiles, f.kind, f.dir, facing);
                    const furnaceFlameFace = frontFace && t === ID.FURNACE && (snapshot.states[lx + lz * CS + y * CS2]&4)!==0;
                    if (furnaceFlameFace) {
                        faceTile = TILE.FURNACE_FRONT_ON;
                    }
                    if (frontFace && t === ID.CHEST && (snapshot.states[lx + lz * CS + y * CS2]&8)!==0) {
                        faceTile = TILE.CHEST_FRONT_OPEN;
                    }
                    const tile = shape ? shape.tiles[f.kind] : variantTile(faceTile, wx, y, wz);
                    // Peça de forma própria pode declarar uma face como
                    // enterrada (`null`): ela existe dentro de outra caixa do
                    // mesmo modelo e nunca é vista.
                    if (tile == null) continue;
                    atlasUVInto(tile, ATLAS_UV_PAD_PX, tileUV);
                    const ndx = vertexCount;
                    positions = growTypedArray(positions, (vertexCount + 4) * 3);
                    normals = growTypedArray(normals, (vertexCount + 4) * 3);
                    uvs = growTypedArray(uvs, (vertexCount + 4) * 2);
                    colors = growTypedArray(colors, (vertexCount + 4) * 3);
                    torchInfluence = growTypedArray(torchInfluence, vertexCount + 4);
                    furnaceFlame = growTypedArray(furnaceFlame, vertexCount + 4);
                    sandConnection = growTypedArray(sandConnection, vertexCount + 4);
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
                        ambientOcclusionAt(lx, y, lz, f, c, renderMode !== 'liquid');
                        colors[p] = shade[0]; colors[p + 1] = shade[1]; colors[p + 2] = shade[2];
                        torchInfluence[vertex] = shade[3];
                        furnaceFlame[vertex] = furnaceFlameFace ? 1 : 0;
                        sandConnection[vertex] = sandMask;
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
    return {revision:snapshot.revision,vertexCount,indexCount,cutoutIndexCount,waterIndexCount,torchCells,
        positions:borrow?meshView(positions,vertexCount*3):exactMeshBuffer(positions,vertexCount*3),normals:borrow?meshView(normals,vertexCount*3):exactMeshBuffer(normals,vertexCount*3),
        uvs:borrow?meshView(uvs,vertexCount*2):exactMeshBuffer(uvs,vertexCount*2),colors:borrow?meshView(colors,vertexCount*3):exactMeshBuffer(colors,vertexCount*3),
        torchInfluence:borrow?meshView(torchInfluence,vertexCount):exactMeshBuffer(torchInfluence,vertexCount),furnaceFlame:borrow?meshView(furnaceFlame,vertexCount):exactMeshBuffer(furnaceFlame,vertexCount),
        sandConnection:borrow?meshView(sandConnection,vertexCount):exactMeshBuffer(sandConnection,vertexCount),indices:mergedIndices};
}

export function markChunkDirty(dirty,chunk,priority=0){
    chunk.revision=(chunk.revision??0)+1;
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
/** Um job em voo e até duas respostas aguardando upload. A identidade do
 * chunk, além da revisão, impede aplicar uma resposta após unload/reload. */
export function createChunkMeshQueue({workerFactory=()=>new Worker(new URL('./world-mesher-worker.js',import.meta.url),{type:'module'}),
    current,redirty,apply,now=()=>performance.now()}){
    let worker=null,inflight=null,nextId=1;
    const ready=[];
    function valid(job){return current(job.chunk)&&job.revision===(job.chunk.revision??0)&&job.chunk.appliedMeshRevision!==job.revision;}
    function fail(event){
        event?.preventDefault?.();
        worker?.terminate();worker=null;
        if(inflight&&current(inflight.chunk))redirty(inflight.chunk);
        inflight=null;
        for(const job of ready)if(current(job.chunk))redirty(job.chunk);
        ready.length=0;
    }
    try{
        worker=workerFactory();
        worker.onmessage=({data})=>{
            if(!inflight||data?.jobId!==inflight.id)return;
            if(data.error||!data.result||data.result.revision!==inflight.revision){fail();return;}
            const job=inflight;inflight=null;
            if(valid(job)){job.result=data.result;ready.push(job);}
            else if(current(job.chunk)&&job.chunk.appliedMeshRevision!==(job.chunk.revision??0))redirty(job.chunk);
        };
        worker.onerror=fail;worker.onmessageerror=fail;
    }catch{fail();}
    return {
        get available(){return !!worker;},
        get canDispatch(){return !!worker&&!inflight&&ready.length<MAX_MESH_UPLOADS_PER_FRAME;},
        dispatch(chunk,snapshot){
            if(!this.canDispatch)return false;
            const job={id:nextId++,chunk,revision:snapshot.revision};
            inflight=job;
            try{worker.postMessage({jobId:job.id,snapshot},meshSnapshotTransfers(snapshot));return true;}
            catch{fail();return false;}
        },
        get pending(){return ready.length+Number(Boolean(inflight));},
        drain(pcx,pcz,max=MAX_MESH_UPLOADS_PER_FRAME,budget=MESH_UPLOAD_BUDGET_MS,visible){
            const start=now();let count=0;
            if(ready.length>1&&compareMeshPriority(ready[0].chunk,ready[1].chunk,pcx,pcz,visible)>0){
                const first=ready[0];ready[0]=ready[1];ready[1]=first;
            }
            while(ready.length&&count<max&&now()-start<budget){
                const job=ready.shift();
                if(!valid(job)){if(current(job.chunk)&&job.chunk.appliedMeshRevision!==(job.chunk.revision??0))redirty(job.chunk);continue;}
                apply(job.chunk,job.result);count++;
            }
            return count;
        },
        dispose(){fail();},
    };
}
