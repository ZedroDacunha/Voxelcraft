// Buffers de rascunho do mesher.
//
// `meshChunk()` monta a malha de um chunk inteiro em arrays tipados. Antes esses
// arrays nasciam com capacidade fixa (16×16×8 vértices) a cada malha e eram
// descartados logo depois: ~140 KB de lixo por chunk remontado, mais o buffer
// grande que cada geometria herdava via `subarray()`.
//
// Aqui as mesmas arrays voltam para o próximo chunk. A geometria recebe uma
// cópia do tamanho exato (`exactMeshBuffer`), então:
// - o rascunho não vira lixo a cada malha;
// - cada atributo da GPU fica do tamanho que precisa, em vez de segurar o buffer
//   grande inteiro só porque os primeiros vértices foram usados.

const VERTEX_KEYS = ['positions', 'normals', 'uvs', 'colors', 'torchInfluence', 'sandConnection', 'lightHue', 'aWindWeight', 'aWaterTop'];
const INDEX_KEYS = ['indices', 'cutoutIndices', 'waterIndices'];
const SCRATCH_KEYS = [...VERTEX_KEYS, ...INDEX_KEYS];

/** Quantos floats cada buffer de vértice ocupa para `capacity` vértices. */
export function meshVertexBufferLength(key, capacity) {
    if (key === 'uvs') return capacity * 2;
    // Escalares: uma leitura por vértice (máscara de areia e os dois pesos de
    // shader — `aWindWeight` do capim/folhagem e `aWaterTop` da superfície).
    if (key === 'sandConnection' || key === 'aWindWeight' || key === 'aWaterTop') return capacity;
    if (key === 'torchInfluence') return capacity * 2;
    if (key === 'lightHue') return capacity * 3;
    return capacity * 3;
}

const positive = value => (Number.isFinite(value) && value > 0 ? Math.ceil(value) : 1);

/**
 * Devolve as arrays de rascunho, criando só o que ainda não existe (ou o que
 * precisa crescer). Chamadas seguintes reaproveitam as mesmas instâncias.
 */
export function acquireMeshScratch(scratch, vertexCapacity, indexCapacity) {
    const vertices = positive(vertexCapacity);
    const indexes = positive(indexCapacity);
    for (const key of VERTEX_KEYS) {
        const length = meshVertexBufferLength(key, vertices);
        if (!scratch[key] || scratch[key].length < length) scratch[key] = key==='sandConnection'?new Uint16Array(length):new Float32Array(length);
    }
    for (const key of INDEX_KEYS) {
        if (!scratch[key] || scratch[key].length < indexes) scratch[key] = new Uint32Array(indexes);
    }
    return {
        positions: scratch.positions,
        normals: scratch.normals,
        uvs: scratch.uvs,
        colors: scratch.colors,
        torchInfluence: scratch.torchInfluence,
        sandConnection: scratch.sandConnection,
        lightHue: scratch.lightHue,
        aWindWeight: scratch.aWindWeight,
        aWaterTop: scratch.aWaterTop,
        indices: scratch.indices,
        cutoutIndices: scratch.cutoutIndices,
        waterIndices: scratch.waterIndices,
    };
}

/**
 * Guarda as arrays de volta (podem ter crescido durante a malha). Arrays menores
 * que os já guardados são ignorados, para o rascunho nunca encolher.
 */
export function storeMeshScratch(scratch, arrays) {
    if (!arrays) return scratch;
    for (const key of SCRATCH_KEYS) {
        const next = arrays[key];
        if (!next) continue;
        if (!scratch[key] || next.length >= scratch[key].length) scratch[key] = next;
    }
    return scratch;
}

/**
 * Cópia do tamanho exato para a geometria.
 *
 * `subarray()` compartilha o buffer inteiro com o rascunho: a geometria ficaria
 * presa ao array grande e ainda seria sobrescrita pela próxima malha. `slice()`
 * copia o trecho usado e devolve um buffer próprio.
 */
export function exactMeshBuffer(array, length) {
    if (!array) return array;
    const size = Number.isFinite(length) && length > 0 ? Math.min(Math.floor(length), array.length) : 0;
    return array.slice(0, size);
}

const GEOMETRY_ATTRIBUTES=Object.freeze([
    ['position','positions',3],['normal','normals',3],['uv','uvs',2],['color','colors',3],
    ['torchInfluence','torchInfluence',2],['sandConnection','sandConnection',1],
    ['lightHue','lightHue',3],
    // Pesos por vértice dos shaders de ambiente (`world-mesher-render.js`):
    // saem do mesher já prontos e entram na geometria como qualquer outro
    // atributo, sem leitura nem escrita por quadro na CPU.
    ['aWindWeight','aWindWeight',1],['aWaterTop','aWaterTop',1],
]);
function allocateGeometryBuffer(source,old){
    let capacity=old&&old.constructor===source.constructor?old.length:source.length;
    if(capacity<source.length){capacity=Math.max(1,capacity);while(capacity<source.length)capacity*=2;}
    // A geometria nunca retém view do scratch que será sobrescrito.
    const array=new source.constructor(capacity);array.set(source);return array;
}
/** Mantém atributos e VAO quando a capacidade é suficiente. A cauda não
 * desenhada é excluída dos limites, sem percorrer posições obsoletas. */
export function updateChunkGeometry(THREE,geometry,result){
    const count=result.indices.length;
    let reusable=Boolean(geometry&&geometry.index&&geometry.index.array.constructor===result.indices.constructor&&geometry.index.array.length>=count);
    if(reusable)for(const [name,key] of GEOMETRY_ATTRIBUTES){
        const a=geometry.getAttribute(name);
        if(!a||a.array.constructor!==result[key].constructor||a.array.length<result[key].length){reusable=false;break;}
    }
    if(!reusable){
        const previous=geometry;geometry=new THREE.BufferGeometry();
        for(const [name,key,size] of GEOMETRY_ATTRIBUTES){
            const source=result[key],old=previous?.getAttribute(name)?.array;
            const attr=new THREE.BufferAttribute(allocateGeometryBuffer(source,old),size).setUsage(THREE.DynamicDrawUsage);
            attr.count=source.length/size;geometry.setAttribute(name,attr);
        }
        const index=new THREE.BufferAttribute(allocateGeometryBuffer(result.indices,previous?.index?.array),1).setUsage(THREE.DynamicDrawUsage);
        index.count=count;geometry.setIndex(index);previous?.dispose();
    }else{
        for(const [name,key,size] of GEOMETRY_ATTRIBUTES){
            const attr=geometry.getAttribute(name),source=result[key];attr.array.set(source);attr.count=source.length/size;
            attr.clearUpdateRanges();attr.addUpdateRange(0,source.length);attr.needsUpdate=true;
        }
        geometry.index.array.set(result.indices);geometry.index.count=count;
        geometry.index.clearUpdateRanges();geometry.index.addUpdateRange(0,count);geometry.index.needsUpdate=true;
    }
    geometry.clearGroups();let offset=0;
    if(result.indexCount){geometry.addGroup(offset,result.indexCount,0);offset+=result.indexCount;}
    if(result.cutoutIndexCount){geometry.addGroup(offset,result.cutoutIndexCount,1);offset+=result.cutoutIndexCount;}
    if(result.waterIndexCount)geometry.addGroup(offset,result.waterIndexCount,2);
    geometry.setDrawRange(0,count);
    // Bounding sphere calculada apenas com vértices válidos, mesmo com folga.
    const p=result.positions,box=geometry.boundingBox??=new THREE.Box3(),sphere=geometry.boundingSphere??=new THREE.Sphere();
    box.makeEmpty();
    for(let i=0;i<p.length;i+=3){
        box.min.x=Math.min(box.min.x,p[i]);box.min.y=Math.min(box.min.y,p[i+1]);box.min.z=Math.min(box.min.z,p[i+2]);
        box.max.x=Math.max(box.max.x,p[i]);box.max.y=Math.max(box.max.y,p[i+1]);box.max.z=Math.max(box.max.z,p[i+2]);
    }
    box.getCenter(sphere.center);let r2=0;
    for(let i=0;i<p.length;i+=3)r2=Math.max(r2,(p[i]-sphere.center.x)**2+(p[i+1]-sphere.center.y)**2+(p[i+2]-sphere.center.z)**2);
    sphere.radius=Math.sqrt(r2);
    return geometry;
}
