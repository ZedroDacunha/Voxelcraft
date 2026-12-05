/**
 * Região usada ao reconstruir iluminação de um chunk.
 *
 * O alvo continua sendo o anel imediato, mas a luz de blocos precisa de um
 * halo externo: um emissor fora do anel ainda pode alcançar a borda de dentro.
 */
export function lightHaloRadius(chunkSize, maxLight = 15) {
    if (!Number.isFinite(chunkSize) || chunkSize <= 0) return 0;
    return Math.max(0, Math.ceil((maxLight - 1) / chunkSize));
}

export function collectChunkRegion({ cx, cz, radius, getChunk }) {
    const region = [];
    for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
            const part = getChunk(cx + dx, cz + dz);
            if (part) region.push(part);
        }
    }
    return region;
}

export function buildLightRegions({
    cx,
    cz,
    radius = 1,
    chunkSize,
    maxLight = 15,
    getChunk,
}) {
    const target = collectChunkRegion({ cx, cz, radius, getChunk });
    const halo = lightHaloRadius(chunkSize, maxLight);
    const block = halo > 0
        ? collectChunkRegion({ cx, cz, radius: radius + halo, getChunk })
        : target;
    return { target, block, halo };
}

const DIRECTIONS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];

/** Recalcula o octaedro Manhattan de uma edição emissiva (<= 14 passos).
 * A fronteira externa fica intacta: nem uma fonte de nível 15 pode alcançá-la
 * com luz positiva a partir do centro. Emissores vizinhos são re-semeados.
 * Escreve somente diferenças, ao final, sem expor mapas parcialmente limpos.
 * read retorna {type, light} ou null fora dos chunks carregados. */
export function rebuildLocalBlockLight({ x, y, z, read, emission, attenuation, write, maxLight = 15, scratch = {} }) {
    const radius = Math.min(14, Math.max(0, Math.floor(maxLight)-1));
    const side = 2*radius+1, plane = side*side, volume = plane*side;
    if(!scratch.values||scratch.values.length<volume){
        scratch.values=new Uint8Array(volume);scratch.valid=new Uint8Array(volume);
        scratch.pass=new Uint8Array(volume);scratch.previous=new Uint8Array(volume);
    }
    const {values,valid,pass,previous}=scratch;
    values.fill(0,0,volume);valid.fill(0,0,volume);pass.fill(0,0,volume);
    const buckets=scratch.buckets??=Array.from({length:16},()=>[]);
    for(const bucket of buckets)bucket.length=0;
    const at = (dx,dy,dz) => dx+radius + (dz+radius)*side + (dy+radius)*plane;
    const inside = (dx,dy,dz) => Math.abs(dx)+Math.abs(dy)+Math.abs(dz) <= radius;
    let visited = 0, changed = 0;
    for (let dy=-radius;dy<=radius;dy++) for(let dz=-radius;dz<=radius;dz++){
        const span=radius-Math.abs(dy)-Math.abs(dz);
        for(let dx=-span;dx<=span;dx++){
            const cell=read(x+dx,y+dy,z+dz);
            if(!cell)continue;
            const i=at(dx,dy,dz);valid[i]=1;previous[i]=cell.light;
            pass[i]=attenuation(cell.type);
            let level=Math.min(15,Math.max(0,emission(cell.type,x+dx,y+dy,z+dz)));
            if(pass[i] && Math.abs(dx)+Math.abs(dy)+Math.abs(dz)===radius){
                for(const [a,b,c] of DIRECTIONS){
                    if(inside(dx+a,dy+b,dz+c))continue;
                    const neighbor=read(x+dx+a,y+dy+b,z+dz+c);
                    if(neighbor)level=Math.max(level,neighbor.light-pass[i]);
                }
            }
            values[i]=level;
            if(level>1)buckets[level].push(i);
            visited++;
        }
    }
    for(let level=15;level>1;level--){
        const queue=buckets[level];
        for(let cursor=0;cursor<queue.length;cursor++){
            const i=queue[cursor];if(values[i]!==level)continue;
            const dx=i%side-radius,dz=Math.floor(i/side)%side-radius,dy=Math.floor(i/plane)-radius;
            for(const [a,b,c] of DIRECTIONS){
                const nx=dx+a,ny=dy+b,nz=dz+c;
                if(!inside(nx,ny,nz))continue;
                const j=at(nx,ny,nz);
                if(!valid[j]||!pass[j])continue;
                const candidate=level-pass[j];
                if(candidate<=values[j])continue;
                values[j]=candidate;
                if(candidate>1)buckets[candidate].push(j);
            }
        }
    }
    for(let i=0;i<volume;i++){
        if(!valid[i]||values[i]===previous[i])continue;
        write(x+i%side-radius,y+Math.floor(i/plane)-radius,z+Math.floor(i/side)%side-radius,values[i]);
        changed++;
    }
    return {visited,changed};
}
