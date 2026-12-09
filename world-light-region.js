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

// ---------------------------------------------------------------------------
// Matiz da luz artificial (Etapa 2 do cogumelo luminoso)
// ---------------------------------------------------------------------------
//
// O nível `blockLight` continua escalar: o BFS de `rebuildLocalBlockLight` e o
// do `World.rebuildSkyLight` não mudam uma vírgula, e é isso que garante que a
// tocha (e a fornalha, e a lanterna) continuem idênticas — mesma propagação,
// mesmo alcance, mesmo custo.
//
// A **cor** viaja em paralelo, num Float32Array de três canais por célula
// (0..254, a escala do catálogo `LIGHT_SPECTRA` multiplicada por 254). A regra é
// uma só: cada célula recebe a média ponderada pela **intensidade** das fontes
// que a alcançam. Um cogumelo vermelho a 4 células vota o nível 4; um azul a 2
// células vota o nível 6 — o matiz no meio é o magenta suave, nunca o branco,
// porque a média normalizada pelo pico preserva a cor (não soma canais).
//
// Fonte quente (tocha, fornalha, lanterna) vota branco: o shader aplica a curva
// âmbar onde o nível é quente, exatamente como antes. Uma célula iluminada só
// por tocha fica com o branco e o caminho antigo é reproduzido byte a byte.
//
// Custo: uma passada linear por célula da região (as fontes) mais um BFS pelos
// mesmos buckets do nível. Não há segunda reconstrução do nível nem alocação por
// chamada — os acumuladores moram em `scratch`.

/**
 * Propaga a cor da luz artificial por uma região de chunks.
 *
 * `region` é a mesma lista do nível (cada chunk com `data` e `blockLight`), e
 * `colorOut` um `Uint8Array(células × 3)` por chunk — a **cor da célula**
 * (0..254; 0 é "sem cor", o caminho quente âmbar).
 *
 * `options`:
 *  - `sourcesOf(chunk)` → lista de índices locais das células emissivas (o jogo
 *    mantém a lista em cache; varrer 16 mil células por reconstrução custava
 *    ~24 ms);
 *  - `emission(type, chunk, index)` → `{ light, spectrum, rgb }` ou `null`
 *    ([[world-light-spectrum.js]] › `blockLightSource` no jogo);
 *  - `blocks` (catálogo) e `leavesId`/`waterIds` para a atenuação.
 *
 * A conta é **esparsa**: os acumuladores só existem para células alcançadas,
 * então o custo é o volume de luz do cogumelo (centenas de células), não os
 * 147 mil voxels da região. Devolve quantas fontes coloridas participaram —
 * zero significa que a região não tem cogumelo.
 */
export function propagateBlockLightSpectrum(region, colorOut, options = {}) {
    const chunks = region?.length ?? 0;
    if (!chunks || typeof options.emission !== 'function') return 0;
    const chunkSize = options.chunkSize ?? 16;
    const volume = region[0].blockLight?.length || chunkSize * chunkSize * 64;
    const height = Math.max(1, Math.round(volume / (chunkSize * chunkSize)));
    const columns = Math.max(1, Math.round(Math.sqrt(chunks)));
    const rows = Math.ceil(chunks / columns);
    const cells = chunks * volume;
    const scratch = options.scratch ?? {};
    if (!scratch.acc || scratch.acc.length < cells * 3) scratch.acc = new Float32Array(cells * 3);
    if (!scratch.weight || scratch.weight.length < cells) scratch.weight = new Float32Array(cells);
    if (!scratch.mark || scratch.mark.length < cells) scratch.mark = new Uint32Array(cells);
    const acc = scratch.acc, weight = scratch.weight, mark = scratch.mark;
    const stamp = (scratch.stamp = ((scratch.stamp ?? 0) + 1) >>> 0) || 1;
    const buckets = scratch.buckets?.length === 16 ? scratch.buckets : (scratch.buckets = Array.from({ length: 16 }, () => []));
    for (let i = 0; i < 16; i++) buckets[i].length = 0;
    const touched = scratch.touched ??= [];
    touched.length = 0;
    // Limpa só as células que a passada anterior pintou (o resto já está zerado).
    const previous = scratch.painted;
    if (previous) {
        for (let cursor = 0; cursor < previous.length; cursor++) {
            const cell = previous[cursor];
            const chunkIndex = Math.floor(cell / volume), local = cell - chunkIndex * volume;
            const out = colorOut[chunkIndex];
            if (!out) continue;
            out[local * 3] = 0; out[local * 3 + 1] = 0; out[local * 3 + 2] = 0;
        }
    }
    const touch = (cell) => {
        if (mark[cell] === stamp) return false;
        mark[cell] = stamp;
        acc[cell * 3] = 0; acc[cell * 3 + 1] = 0; acc[cell * 3 + 2] = 0;
        weight[cell] = 0;
        touched.push(cell);
        return true;
    };

    let colored = 0;
    for (let chunkIndex = 0; chunkIndex < chunks; chunkIndex++) {
        const chunk = region[chunkIndex], offset = chunkIndex * volume;
        const list = options.sourcesOf ? options.sourcesOf(chunk) : null;
        if (!list || !list.length) continue;
        for (let cursor = 0; cursor < list.length; cursor++) {
            const i = list[cursor], level = chunk.blockLight[i];
            if (level < 2) continue;
            const source = options.emission(chunk.data[i], chunk, i);
            if (!source || !(source.light > 0)) continue;
            const cell = offset + i, sw = source.light;
            touch(cell);
            acc[cell * 3] += source.rgb[0] * sw;
            acc[cell * 3 + 1] += source.rgb[1] * sw;
            acc[cell * 3 + 2] += source.rgb[2] * sw;
            weight[cell] += sw;
            if (source.spectrum) colored++;
            buckets[level].push(cell);
        }
    }
    if (!colored) {
        scratch.painted = touched.slice();
        return 0;
    }

    const chunkOf = (cell) => Math.floor(cell / volume);
    const localOf = (cell) => cell - chunkOf(cell) * volume;
    const neighbors = scratch.neighbors ??= [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    const spread = (cell, level) => {
        const chunkIndex = chunkOf(cell), local = localOf(cell);
        const lx = local % chunkSize;
        const y = Math.floor(local / (chunkSize * chunkSize));
        const lz = Math.floor(local / chunkSize) % chunkSize;
        const cx = chunkIndex % columns, cz = Math.floor(chunkIndex / columns);
        const aw = weight[cell];
        if (!(aw > 0)) return;
        const r = acc[cell * 3] / aw, g = acc[cell * 3 + 1] / aw, b = acc[cell * 3 + 2] / aw;
        for (let d = 0; d < 6; d++) {
            const step = neighbors[d];
            const ny = y + step[1];
            if (ny < 0 || ny >= height) continue;
            let nx = lx + step[0], nz = lz + step[2], ncx = cx, ncz = cz;
            if (nx < 0) { ncx--; nx += chunkSize; } else if (nx >= chunkSize) { ncx++; nx -= chunkSize; }
            if (nz < 0) { ncz--; nz += chunkSize; } else if (nz >= chunkSize) { ncz++; nz -= chunkSize; }
            if (ncx < 0 || ncx >= columns || ncz < 0 || ncz >= rows) continue;
            const targetChunk = ncz * columns + ncx;
            if (targetChunk >= chunks) continue;
            const target = region[targetChunk];
            const targetLocal = nx + nz * chunkSize + ny * chunkSize * chunkSize;
            const type = target.data[targetLocal];
            const block = options.blocks?.[type];
            const isLeaf = type === options.leavesId;
            const isWater = options.waterIds ? !!options.waterIds[type] : false;
            if (type !== 0 && block?.solid !== false && !isLeaf && !isWater) continue;
            const incoming = level - (isLeaf || isWater ? 2 : 1);
            if (incoming < 2) continue;
            if (target.blockLight[targetLocal] < 2) continue;
            const targetCell = targetChunk * volume + targetLocal;
            const fresh = touch(targetCell);
            acc[targetCell * 3] += r * incoming;
            acc[targetCell * 3 + 1] += g * incoming;
            acc[targetCell * 3 + 2] += b * incoming;
            weight[targetCell] += incoming;
            // Entra na fila do próprio nível na primeira vez que é alcançada.
            if (fresh) buckets[incoming].push(targetCell);
        }
    };
    for (let level = 15; level > 1; level--) {
        const queue = buckets[level];
        for (let cursor = 0; cursor < queue.length; cursor++) {
            const cell = queue[cursor];
            const chunkIndex = chunkOf(cell), local = localOf(cell);
            if (region[chunkIndex].blockLight[local] !== level) continue;
            spread(cell, level);
        }
    }

    // Normaliza as células alcançadas: média ponderada, pico limitado a 254
    // (nunca branco). O 255 do array zerado fica reservado como "sem cor".
    let peakAll = 0;
    for (let cursor = 0; cursor < touched.length; cursor++) {
        const cell = touched[cursor], w = weight[cell];
        if (!(w > 0)) continue;
        const peak = Math.max(acc[cell * 3], acc[cell * 3 + 1], acc[cell * 3 + 2]) / w;
        if (peak > peakAll) peakAll = peak;
    }
    const scale = peakAll > 254 ? 254 / peakAll : 1;
    for (let cursor = 0; cursor < touched.length; cursor++) {
        const cell = touched[cursor], w = weight[cell];
        if (!(w > 0)) continue;
        const chunkIndex = chunkOf(cell), local = localOf(cell);
        const out = colorOut[chunkIndex];
        if (!out) continue;
        out[local * 3] = acc[cell * 3] / w * scale;
        out[local * 3 + 1] = acc[cell * 3 + 1] / w * scale;
        out[local * 3 + 2] = acc[cell * 3 + 2] / w * scale;
    }
    scratch.painted = touched.slice();
    return colored;
}
