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
// A **cor** viaja em paralelo, num Uint8Array de três canais por célula
// (0..254, a escala do catálogo `LIGHT_SPECTRA` multiplicada por 254).
//
// ## Cada canal é independente (e é isso que mantém o azul azul)
//
// A primeira versão somava as cores das fontes vizinhas numa média só. Parecia
// certo — vermelho + azul = magenta — mas bastava uma **tocha** por perto para o
// azul do cogumelo sumir: a tocha vota branco (254,254,254) com nível 14 e o
// cogumelo vota (51,127,254) com nível 6, então a média dava (197,197,197) e a
// saturação caía para **zero**. O azul virava cinza do lado de uma tocha.
//
// A regra agora é por canal, como a luz de verdade: cada fonte espalha cada
// componente do seu espectro com a **própria** intensidade, e a célula guarda o
// maior valor que **aquele** canal recebeu — não a média entre fontes. Um canal
// que a fonte não emite (o vermelho de um cogumelo azul é 51, não 0) nunca é
// reforçado; um canal que ela emite muito (o azul, 254) é. A tocha reforça os
// três por igual, então os três sobem juntos e a matiz que estava embaixo
// continua embaixo: a cor nunca é lavada, e tocha + tocha continua dando o mesmo
// âmbar de uma tocha só (o shader aplica a curva quente onde a cor é neutra).
//
// Como cada canal vira um máximo independente, uma cor só pode ser **reforçada**
// por uma fonte mais forte — nunca apagada por ela. É o que garante que o azul do
// cogumelo sobreviva ao lado de uma tocha de nível 14 e que o vermelho e o azul
// de dois cogumelos vizinhos cheguem juntos como magenta.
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
    // `collectChunkRegion()` enumerates X outer/Z inner, while local relight
    // regions are assembled Z outer/X inner. A flat sqrt-based index silently
    // transposed those layouts: light crossed the wrong neighboring chunk at
    // borders and was cut depending on whether a source sat on an X or Z edge.
    // Resolve neighbors by world coordinates instead of assuming array order.
    const scratch = options.scratch ?? {};
    const chunksByX = scratch.chunksByX ??= new Map();
    const zMapPool = scratch.zMapPool ??= [];
    for (const zMap of zMapPool) zMap.clear();
    chunksByX.clear();
    let usedZMaps = 0;
    let coordinateIndexed = true;
    for (let i = 0; i < chunks; i++) {
        const chunk = region[i];
        if (chunk?.isSpectrumVoid) continue;
        if (!Number.isInteger(chunk?.cx) || !Number.isInteger(chunk?.cz)) { coordinateIndexed = false; break; }
        let zMap = chunksByX.get(chunk.cx);
        if (!zMap) {
            zMap = zMapPool[usedZMaps] ??= new Map();
            usedZMaps++;
            chunksByX.set(chunk.cx, zMap);
        }
        zMap.set(chunk.cz, i);
    }
    const columns = Math.max(1, Math.round(Math.sqrt(chunks)));
    const rows = Math.ceil(chunks / columns);
    const cells = chunks * volume;
    // Um acumulador por canal: três máximos independentes, nunca uma média
    // entre fontes (ver o cabeçalho da seção).
    if (!scratch.acc || scratch.acc.length < cells * 3) scratch.acc = new Uint8Array(cells * 3);
    if (!scratch.mark || scratch.mark.length < cells) scratch.mark = new Uint32Array(cells);
    if (!scratch.spread || scratch.spread.length < cells) scratch.spread = new Uint8Array(cells);
    const acc = scratch.acc, mark = scratch.mark, spreadLevel = scratch.spread;
    const stamp = (scratch.stamp = ((scratch.stamp ?? 0) + 1) >>> 0) || 1;
    const touched = scratch.touched ??= [];
    touched.length = 0;

    // Limpeza do rastro da passada anterior. O rastro (`painted`) só vale para
    // **estes mesmos** buffers: a passada de região e a da edição local usam
    // scratch diferentes, e o `painted` de um índice de região não quer dizer
    // nada em outro layout. Quando os buffers não são os mesmos, cai no
    // `fill` — que é linear, barato (alguns MB) e garante zero luz fantasma.
    const previous = scratch.painted, previousOut = scratch.paintedOut;
    let sameBuffers = Boolean(previous && previousOut && previousOut.length === chunks);
    if (sameBuffers) {
        for (let i = 0; i < chunks; i++) if (previousOut[i] !== colorOut[i]) { sameBuffers = false; break; }
    }
    if (sameBuffers) {
        for (let cursor = 0; cursor < previous.length; cursor++) {
            const cell = previous[cursor];
            const chunkIndex = Math.floor(cell / volume), local = cell - chunkIndex * volume;
            const out = colorOut[chunkIndex];
            if (!out) continue;
            out[local * 3] = 0; out[local * 3 + 1] = 0; out[local * 3 + 2] = 0;
        }
    } else {
        for (let i = 0; i < chunks; i++) colorOut[i]?.fill(0);
    }
    const touch = (cell) => {
        if (mark[cell] === stamp) return false;
        mark[cell] = stamp;
        acc[cell * 3] = 0; acc[cell * 3 + 1] = 0; acc[cell * 3 + 2] = 0;
        spreadLevel[cell] = 0;
        touched.push(cell);
        return true;
    };

    // Só fonte **colorida** semeia. A tocha, a fornalha e a lanterna ficam fora:
    // a luz delas é o canal escalar (o `blockLight` e a curva quente do shader).
    // Era exatamente aqui que o azul morria — a tocha votava branco com nível 14
    // e a média com o cogumelo (nível 6) dava cinza.
    const buckets = scratch.buckets?.length === 16 ? scratch.buckets : (scratch.buckets = Array.from({ length: 16 }, () => []));
    for (let i = 0; i < 16; i++) buckets[i].length = 0;
    let colored = 0;
    for (let chunkIndex = 0; chunkIndex < chunks; chunkIndex++) {
        const chunk = region[chunkIndex], offset = chunkIndex * volume;
        const list = options.sourcesOf ? options.sourcesOf(chunk) : null;
        if (!list || !list.length) continue;
        for (let cursor = 0; cursor < list.length; cursor++) {
            const i = list[cursor];
            const source = options.emission(chunk.data[i], chunk, i);
            if (!source || !(source.light > 0) || !source.spectrum) continue;
            // O alcance da **cor** é o da própria fonte (o nível de emissão do
            // cogumelo), não o nível que a célula tem: um cogumelo dentro da luz
            // de uma tocha continua acendendo só 6 células de azul.
            const level = Math.min(15, Math.max(2, source.light | 0));
            const cell = offset + i;
            touch(cell);
            for (let c = 0; c < 3; c++) if (source.rgb[c] > acc[cell * 3 + c]) acc[cell * 3 + c] = source.rgb[c];
            buckets[level].push(cell);
            colored++;
        }
    }
    if (!colored) {
        scratch.painted = null; scratch.paintedOut = null;
        return 0;
    }

    const chunkOf = (cell) => Math.floor(cell / volume);
    const localOf = (cell) => cell - chunkOf(cell) * volume;
    const neighbors = scratch.neighbors ??= [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    for (let level = 15; level > 1; level--) {
        const queue = buckets[level];
        for (let cursor = 0; cursor < queue.length; cursor++) {
            const cell = queue[cursor];
            // Uma célula só espalha uma vez por nível (ou por um nível maior).
            if (spreadLevel[cell] >= level) continue;
            const chunkIndex = chunkOf(cell), local = localOf(cell);
            // A cor só existe onde há luz: se o nível da célula não alcança o
            // dela, ela não repassa (mesma regra do canal escalar).
            if (chunkIndex >= chunks || region[chunkIndex].blockLight[local] < 2) continue;
            spreadLevel[cell] = level;
            const lx = local % chunkSize;
            const y = Math.floor(local / (chunkSize * chunkSize));
            const lz = Math.floor(local / chunkSize) % chunkSize;
            const sourceChunk = region[chunkIndex];
            const cx = sourceChunk.cx, cz = sourceChunk.cz;
            for (let d = 0; d < 6; d++) {
                const step = neighbors[d];
                const ny = y + step[1];
                if (ny < 0 || ny >= height) continue;
                let nx = lx + step[0], nz = lz + step[2], ncx = cx, ncz = cz;
                if (nx < 0) { ncx--; nx += chunkSize; } else if (nx >= chunkSize) { ncx++; nx -= chunkSize; }
                if (nz < 0) { ncz--; nz += chunkSize; } else if (nz >= chunkSize) { ncz++; nz -= chunkSize; }
                let targetChunk;
                if (coordinateIndexed) {
                    targetChunk = chunksByX.get(ncx)?.get(ncz);
                    if (targetChunk === undefined) continue;
                } else {
                    // Compatibility for older pure-kernel fixtures that provide
                    // chunks without world coordinates; production chunks always
                    // carry cx/cz and use the exact-coordinate branch above.
                    if (ncx < 0 || ncx >= columns || ncz < 0 || ncz >= rows) continue;
                    targetChunk = ncz * columns + ncx;
                    if (targetChunk >= chunks) continue;
                }
                const target = region[targetChunk];
                const targetLocal = nx + nz * chunkSize + ny * chunkSize * chunkSize;
                const type = target.data[targetLocal];
                const block = options.blocks?.[type];
                const isLeaf = type === options.leavesId;
                const isWater = options.waterIds ? !!options.waterIds[type] : false;
                if (type !== 0 && block?.solid !== false && !isLeaf && !isWater) continue;
                const incoming = level - (isLeaf || isWater ? 2 : 1);
                if (incoming < 2) continue;
                // A cor chega proporcional ao nível com que chega — a mesma
                // atenuação do canal escalar, canal a canal.
                const targetCell = targetChunk * volume + targetLocal;
                if (target.blockLight[targetLocal] < incoming) continue;
                touch(targetCell);
                const ratio = incoming / level;
                for (let c = 0; c < 3; c++) {
                    const value = acc[cell * 3 + c] * ratio;
                    if (value > acc[targetCell * 3 + c]) acc[targetCell * 3 + c] = value;
                }
                buckets[incoming].push(targetCell);
            }
        }
    }

    // Grava o maior de cada canal, limitado a 254 (o 255 do array zerado fica
    // reservado como "sem cor"). Sem divisão por peso: cada canal é o pico que
    // aquela célula recebeu, então uma fonte nunca apaga o canal de outra.
    for (let cursor = 0; cursor < touched.length; cursor++) {
        const cell = touched[cursor];
        const r = acc[cell * 3], g = acc[cell * 3 + 1], b = acc[cell * 3 + 2];
        if (!(r > 0) && !(g > 0) && !(b > 0)) continue;
        const chunkIndex = chunkOf(cell), local = localOf(cell);
        const out = colorOut[chunkIndex];
        if (!out) continue;
        out[local * 3] = r > 254 ? 254 : r;
        out[local * 3 + 1] = g > 254 ? 254 : g;
        out[local * 3 + 2] = b > 254 ? 254 : b;
    }
    scratch.painted = touched.slice();
    scratch.paintedOut = colorOut.slice(0, chunks);
    return colored;
}
