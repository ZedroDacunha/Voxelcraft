import { isLightTransparentDecoration } from './src/world/world-lighting.js';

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

// ## Onde a cor foi parar: a região **não tem forma**, tem coordenadas
//
// A versão anterior deduzia a grade pelo número de chunks (`round(sqrt(n))`
// colunas, índice `cz * colunas + cx`). Isso só vale para uma região quadrada,
// completa e em ordem linha a linha — e nenhum produtor entregava isso:
// `collectChunkRegion` monta a lista com `dx` externo (X e Z trocados) e ainda
// **pula** chunk não carregado (a grade quebra), e a edição local entregava
// caixas 2×1 (lidas como 1 coluna × 2 linhas). O nível
// escalar atravessava a divisa; a cor ia para o chunk errado — ou nenhum — e a
// parede do outro lado caía para a curva âmbar da tocha.
//
// Agora cada chunk diz onde está (`cx`, `cz`) e a divisa é resolvida por
// coordenada. A ordem e a forma da região deixam de importar; chunk que não
// está na lista bloqueia a luz, como um chunk não carregado bloqueia o nível.
// Só chunk **sem** coordenada (tabelas sintéticas de teste) cai na grade antiga.

/**
 * As células que cada array de cor tem **pintadas**, por identidade do array.
 *
 * É o que torna a limpeza exata e independente de quem pintou: a passada de
 * região e a edição local usam layouts de índice diferentes, e um rastro
 * guardado no `scratch` de uma não servia à outra (a luz fantasma do
 * BUG-20261209). Aqui o rastro mora no **dado**, não no chamador. Um array que o
 * kernel nunca viu é varrido uma vez para descobrir o que ele já contém.
 */
const PAINTED_COLOR = new WeakMap();

function paintedCellsOf(out) {
    let list = PAINTED_COLOR.get(out);
    if (!list) {
        list = [];
        for (let i = 0, n = out.length / 3; i < n; i++) {
            if (out[i * 3] | out[i * 3 + 1] | out[i * 3 + 2]) list.push(i);
        }
        PAINTED_COLOR.set(out, list);
    }
    return list;
}

/**
 * Propaga a cor da luz artificial por uma região de chunks.
 *
 * `region` é a lista de chunks que **leem** (cada um com `data`, `blockLight`,
 * `cx` e `cz`), em qualquer ordem. `colorOut[i]` é o `Uint8Array(células × 3)`
 * de `region[i]` — a **cor da célula** (0..254; 0 é "sem cor", o caminho quente
 * âmbar) — ou `null` para um chunk **somente leitura**: ele empresta fontes e
 * oclusão, mas não é apagado nem reescrito. É o caso do halo da região de luz,
 * cujas fontes de fora do halo não estão na lista e, portanto, não dá para
 * refazer a cor dele com o que se vê.
 *
 * Os arrays gravados são **reconciliados**, não zerados: só as células cuja cor
 * mudou são escritas, e `scratch.changedChunks` recebe os índices da região que
 * mudaram (o chamador remalha só esses). Sem nenhuma fonte colorida na região o
 * kernel apenas apaga o que sobrou de uma passada anterior — é o que limpa a luz
 * de um cogumelo quebrado.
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
    const cells = chunks * volume;

    // Onde cada chunk está. Com coordenadas a região pode ter qualquer forma e
    // ordem; sem elas vale a grade antiga (linha a linha, `round(sqrt(n))` colunas).
    let located = true;
    for (let i = 0; i < chunks; i++) {
        if (!Number.isInteger(region[i].cx) || !Number.isInteger(region[i].cz)) { located = false; break; }
    }
    const columns = Math.max(1, Math.round(Math.sqrt(chunks)));
    const rows = Math.ceil(chunks / columns);
    const chunkAt = (cx, cz) => {
        if (located) {
            for (let i = 0; i < chunks; i++) if (region[i].cx === cx && region[i].cz === cz) return i;
            return -1;
        }
        if (cx < 0 || cx >= columns || cz < 0 || cz >= rows) return -1;
        const index = cz * columns + cx;
        return index < chunks ? index : -1;
    };
    const chunkOf = (cell) => Math.floor(cell / volume);
    const localOf = (cell) => cell - chunkOf(cell) * volume;

    const scratch = options.scratch ?? {};
    // Um acumulador por canal: três máximos independentes, nunca uma média
    // entre fontes (ver o cabeçalho da seção). Eles ocupam alguns MB numa região
    // de 25 chunks, então só existem quando há fonte colorida: o kernel também
    // roda sem nenhuma, só para apagar o rastro de uma passada anterior.
    let acc = null, mark = null, spreadLevel = null, stamp = 0;
    const prepare = () => {
        if (!scratch.acc || scratch.acc.length < cells * 3) scratch.acc = new Uint8Array(cells * 3);
        if (!scratch.mark || scratch.mark.length < cells) scratch.mark = new Uint32Array(cells);
        if (!scratch.spread || scratch.spread.length < cells) scratch.spread = new Uint8Array(cells);
        acc = scratch.acc; mark = scratch.mark; spreadLevel = scratch.spread;
        stamp = (scratch.stamp = ((scratch.stamp ?? 0) + 1) >>> 0) || 1;
    };
    const touched = scratch.touched ??= [];
    touched.length = 0;
    const changedChunks = scratch.changedChunks ??= [];
    changedChunks.length = 0;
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
            if (!acc) prepare();
            touch(cell);
            for (let c = 0; c < 3; c++) if (source.rgb[c] > acc[cell * 3 + c]) acc[cell * 3 + c] = source.rgb[c];
            buckets[level].push(cell);
            colored++;
        }
    }

    const neighbors = scratch.neighbors ??= [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    for (let level = 15; colored && level > 1; level--) {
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
            const cx = located ? region[chunkIndex].cx : chunkIndex % columns;
            const cz = located ? region[chunkIndex].cz : Math.floor(chunkIndex / columns);
            for (let d = 0; d < 6; d++) {
                const step = neighbors[d];
                const ny = y + step[1];
                if (ny < 0 || ny >= height) continue;
                let nx = lx + step[0], nz = lz + step[2], ncx = cx, ncz = cz;
                if (nx < 0) { ncx--; nx += chunkSize; } else if (nx >= chunkSize) { ncx++; nx -= chunkSize; }
                if (nz < 0) { ncz--; nz += chunkSize; } else if (nz >= chunkSize) { ncz++; nz -= chunkSize; }
                // Chunk fora da região: bloqueia, como o nível faz com chunk não carregado.
                const targetChunk = chunkAt(ncx, ncz);
                if (targetChunk < 0) continue;
                const target = region[targetChunk];
                const targetLocal = nx + nz * chunkSize + ny * chunkSize * chunkSize;
                const type = target.data[targetLocal];
                const block = options.blocks?.[type];
                const isLeaf = type === options.leavesId;
                const isWater = options.waterIds ? !!options.waterIds[type] : false;
                if (type !== 0 && block?.solid !== false && !isLeaf && !isWater
                    && !isLightTransparentDecoration(block)) continue;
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
    //
    // Reconciliação em vez de `fill(0)` + reescrita: o que já estava pintado e
    // continua igual não é tocado, o que mudou é escrito, e o que sumiu é zerado.
    // O rastro anterior é lido **antes** de qualquer escrita.
    const previous = scratch.previous ??= [], fresh = scratch.fresh ??= [], flagged = scratch.flagged ??= [];
    previous.length = fresh.length = flagged.length = chunks;
    for (let k = 0; k < chunks; k++) {
        previous[k] = colorOut[k] ? paintedCellsOf(colorOut[k]) : null;
        fresh[k] = colorOut[k] ? [] : null;
        flagged[k] = false;
    }
    for (let cursor = 0; cursor < touched.length; cursor++) {
        const cell = touched[cursor];
        const r = acc[cell * 3], g = acc[cell * 3 + 1], b = acc[cell * 3 + 2];
        if (!(r > 0) && !(g > 0) && !(b > 0)) { mark[cell] = 0; continue; }
        const k = chunkOf(cell), out = colorOut[k];
        if (!out) continue;
        const local = localOf(cell), base = local * 3;
        const nr = r > 254 ? 254 : r, ng = g > 254 ? 254 : g, nb = b > 254 ? 254 : b;
        if (out[base] !== nr || out[base + 1] !== ng || out[base + 2] !== nb) {
            out[base] = nr; out[base + 1] = ng; out[base + 2] = nb;
            flagged[k] = true;
        }
        fresh[k].push(local);
    }
    for (let k = 0; k < chunks; k++) {
        const out = colorOut[k];
        if (!out) continue;
        const old = previous[k], offset = k * volume;
        for (let cursor = 0; cursor < old.length; cursor++) {
            const local = old[cursor];
            if (colored && mark[offset + local] === stamp) continue;   // repintada acima
            const base = local * 3;
            if (out[base] | out[base + 1] | out[base + 2]) {
                out[base] = 0; out[base + 1] = 0; out[base + 2] = 0;
                flagged[k] = true;
            }
        }
        PAINTED_COLOR.set(out, fresh[k]);
        if (flagged[k]) changedChunks.push(k);
    }
    return colored;
}
