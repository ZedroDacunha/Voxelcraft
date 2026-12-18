// Escavação procedural 3D. Sem DOM, Three.js ou estado global mutável.
import { hash2, hash3, Noise3D } from './world-math.js';

export const CHAMBER_CELL_XZ = 24;
export const CHAMBER_CELL_Y = 16;
// Camada de pedra preservada entre o topo do terreno e o teto escavável.
// Cinco voxels mantêm a superfície intacta mesmo onde a caverna é larga e
// impedem que a escavação apareça como buraco na relva. A entrada natural
// afrouxa para um voxel porque é justamente ali que a caverna encontra o ar.
export const CAVE_ROOF_DEPTH = 5;
export const CAVE_ENTRANCE_ROOF_DEPTH = 1;
// Halo real através das fronteiras de chunk: o BFS avalia um volume estendido
// de (CHUNK_SIZE + 2*HALO) em X/Z, preenchido com a mesma função determinística
// pura da escavação. A divisa 0/15 do chunk nunca ancora por si só — só a borda
// externa do halo (-4 ou 19 em coordenadas locais).
export const HALO = 4;
// Componente sólido precisa alcançar 12 voxels (ou uma âncora real) para
// sobreviver à poda.
export const MIN_ANCHORED_COMPONENT_SIZE = 12;
// Passes da cascata: remover uma ponta pode órfar a vizinha.
export const MAX_PRUNE_PASSES = 4;
// Classificação de célula vizinha usada pela poda (6 faces, sem diagonais).
export const CAVE_CELL_AIR = 0;
export const CAVE_CELL_WATER = 1;
export const CAVE_CELL_ROCK = 2;
export const CAVE_CELL_STRUCTURAL = 3;

/** Campos de ruído 3D avaliados em coordenadas absolutas do mundo. */
export class CaveGenerator {
    constructor(seed, config) {
        this.seed = Number(seed) | 0;
        this.config = config;
        this.tunnelA = new Noise3D(this.seed + 5021);
        this.tunnelB = new Noise3D(this.seed + 6073);
        const ext = config.CHUNK_SIZE + HALO * 2;
        const extVolume = ext * ext * config.WORLD_HEIGHT;
        // Buffers tipados pré-alocados: a poda não aloca nada no loop quente.
        // A fila nunca passa do limiar de ancoragem (o BFS para ao alcançá-lo).
        this.pruneVisited = new Uint8Array(extVolume);
        this.pruneQueue = new Int32Array(MIN_ANCHORED_COMPONENT_SIZE + 8);
        // 0 = ar, 1 = sólido, 2 = ainda não avaliado (memo por coluna).
        this.pruneHalo = new Uint8Array(extVolume);
    }
    isTunnel(wx, y, wz, entrance = false, surfaceDepth = 0) {
        const frequency = 0.052;
        const vertical = y * 0.044;
        const a = this.tunnelA.noise((wx + y * 0.61) * frequency, vertical, (wz - y * 0.34) * frequency);
        const b = this.tunnelB.noise((wx - y * 0.27 + 23) * frequency, (y + 11) * 0.044, (wz + y * 0.69 - 17) * frequency);
        const threshold = 0.115
            + 0.035 * (0.5 + 0.5 * Math.sin((y + this.seed * 0.0001) * 0.15))
            + (entrance && surfaceDepth <= 10 ? 0.045 : 0);
        return Math.abs(a) < threshold && Math.abs(b) < threshold;
    }
    isChamber(wx, y, wz) {
        if (y < 6 || y > 26) return false;
        const gx = Math.floor(wx / CHAMBER_CELL_XZ);
        const gy = Math.floor(y / CHAMBER_CELL_Y);
        const gz = Math.floor(wz / CHAMBER_CELL_XZ);
        const seed = this.seed + 128201;
        if (hash3(gx, gy, gz, seed) > 0.46) return false;
        const cx = gx * CHAMBER_CELL_XZ + 12 + (hash3(gx + 11, gy, gz, seed + 1) - 0.5) * 5;
        const cy = gy * CHAMBER_CELL_Y + 8 + (hash3(gx, gy + 17, gz, seed + 2) - 0.5) * 3;
        const cz = gz * CHAMBER_CELL_XZ + 12 + (hash3(gx, gy, gz + 23, seed + 3) - 0.5) * 5;
        const rx = 5.2 + hash3(gx + 31, gy, gz, seed + 4) * 2.8;
        const ry = 2.5 + hash3(gx, gy + 37, gz, seed + 5) * 1.6;
        const rz = 5.2 + hash3(gx, gy, gz + 41, seed + 6) * 2.8;
        const dx = (wx + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const dz = (wz + 0.5 - cz) / rz;
        const roughness = this.tunnelA.noise(wx * 0.11, y * 0.13, wz * 0.11) * 0.045;
        return dx * dx + dy * dy + dz * dz <= 1 + roughness;
    }
    shouldCarve(wx, y, wz, entrance = false, surfaceDepth = 0) {
        return this.isChamber(wx, y, wz) || this.isTunnel(wx, y, wz, entrance, surfaceDepth);
    }
}

/**
 * Decisão pura de "aqui nasce uma boca de caverna".
 *
 * Entrada só em encosta seca: acima do nível do mar, fora do leito de rio ou
 * lago e com queda real no relevo em pelo menos um lado. O hash de célula de
 * 12 × 12 voxels mantém as bocas esparsas em vez de picotar a encosta inteira.
 * Vive em função única porque o carve e a poda precisam concordar sobre onde
 * o teto pode abrir — duas cópias divergiriam com o tempo.
 */
export function isCaveEntrance({ wx, wz, surface, waterTop, river, surfaceDrop, seed, WATER_LEVEL }) {
    return surface > WATER_LEVEL + 1 && waterTop <= surface
        && river < 0.42 && surfaceDrop >= 4
        && hash2(Math.floor(wx / 12), Math.floor(wz / 12), seed + 19001) < 0.18;
}

/**
 * Escava depois do terreno/minérios e antes da vegetação.
 *
 * Ordem do pipeline: terreno + veios de minério -> escavação (com a proteção de
 * teto sob SAND/GRAVEL) -> `pruneUnsupportedCaveOres` (minério sem apoio vira
 * pedra) -> `pruneFloatingCaveRocks` (poda iterativa com halo, que limpa pedra
 * e minério juntos). O fundo `y <= 2` nunca é escavado nem podado.
 */
export function carveCavesForChunk(chunk, terrain, heights = null, waterTops = null) {
    const { CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID } = terrain.config;
    const caves = terrain.caves;
    const ox = chunk.cx * CHUNK_SIZE;
    const oz = chunk.cz * CHUNK_SIZE;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            const wx = ox + lx;
            const wz = oz + lz;
            const column = lx + lz * CHUNK_SIZE;
            const surface = heights ? heights[column] : terrain.heightAt(wx, wz);
            const waterTop = waterTops ? waterTops[column] : WATER_LEVEL;
            const river = terrain.riverStrengthAt(wx, wz);
            const west = terrain.heightAt(wx - 1, wz);
            const east = terrain.heightAt(wx + 1, wz);
            const north = terrain.heightAt(wx, wz - 1);
            const south = terrain.heightAt(wx, wz + 1);
            const surfaceDrop = Math.max(surface - west, surface - east, surface - north, surface - south);
            const entrance = isCaveEntrance({
                wx, wz, surface, waterTop, river, surfaceDrop,
                seed: caves.seed, WATER_LEVEL,
            });
            const maxY = Math.min(WORLD_HEIGHT - 1, surface - (entrance ? CAVE_ENTRANCE_ROOF_DEPTH : CAVE_ROOF_DEPTH));
            for (let y = 3; y <= maxY; y++) {
                const i = lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
                if (chunk.data[i] !== ID.STONE && chunk.data[i] !== ID.SANDSTONE) continue;
                const above = y + 1 < WORLD_HEIGHT
                    ? chunk.data[i + CHUNK_SIZE * CHUNK_SIZE] : 0;
                // Uma camada de pedra permanece imediatamente sob areia/cascalho.
                if (above === ID.SAND || above === ID.GRAVEL) continue;
                const depth = surface - y;
                const nearMouth = entrance && depth <= surfaceDrop + 2;
                if (caves.shouldCarve(wx, y, wz, nearMouth, depth)) chunk.data[i] = 0;
            }
        }
    }
    pruneUnsupportedCaveOres(chunk, terrain.config);
    pruneFloatingCaveRocks(chunk, terrain);
}

/** Remove minério sem apoio junto ao vazio, mantendo minério exposto apoiado. */
export function pruneUnsupportedCaveOres(chunk, config) {
    const { CHUNK_SIZE, WORLD_HEIGHT, ID } = config;
    const plane = CHUNK_SIZE * CHUNK_SIZE;
    const data = chunk.data;
    for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
        for (let z = 0; z < CHUNK_SIZE; z++) {
            for (let x = 0; x < CHUNK_SIZE; x++) {
                const i = x + z * CHUNK_SIZE + y * plane;
                const ore = data[i];
                if (ore !== ID.COAL_ORE && ore !== ID.COPPER_ORE && ore !== ID.IRON_ORE
                    && ore !== ID.GOLD_ORE && ore !== ID.DIAMOND_ORE) continue;
                let solid = 0;
                let air = 0;
                const count = type => {
                    if (type === 0) air++;
                    else if (type !== ID.WATER) solid++;
                };
                // Vizinhos externos são ar por segurança: o apoio não pode depender
                // de um chunk que ainda não foi gerado. Quem decide o destino de
                // pedras/minérios na divisa é a poda com halo real (abaixo).
                if (x === 0) air++; else count(data[i - 1]);
                if (x === CHUNK_SIZE - 1) air++; else count(data[i + 1]);
                if (z === 0) air++; else count(data[i - CHUNK_SIZE]);
                if (z === CHUNK_SIZE - 1) air++; else count(data[i + CHUNK_SIZE]);
                count(data[i - plane]);
                count(data[i + plane]);
                if (air > 0 && solid < 2) data[i] = ID.STONE;
            }
        }
    }
}

/**
 * Pedra/minério que a poda de cavernas pode remover. Água (fonte ou fluxo)
 * nunca ancora: não é suporte estrutural.
 */
export function isCavePruneRock(type, ID) {
    return type === ID.STONE || type === ID.SANDSTONE || type === ID.COAL_ORE || type === ID.COPPER_ORE
        || type === ID.IRON_ORE || type === ID.GOLD_ORE || type === ID.DIAMOND_ORE;
}

export function isCavePruneWater(type, ID) {
    if (type === ID.WATER) return true;
    return ID.WATER_FLOW_1 !== undefined && ID.WATER_FALL !== undefined
        && type >= ID.WATER_FLOW_1 && type <= ID.WATER_FALL;
}

/**
 * Valor do halo numa célula estendida (`ex`, `y`, `ez`): 1 = sólido, 0 = ar.
 *
 * O halo é a projeção determinística do terreno/caverna do chunk vizinho,
 * calculada com as mesmas funções puras usadas na escavação (`heightAt`,
 * `riverStrengthAt`, `baseHeightAt`, `biomeAt`, `shouldCarve`, `hash2`).
 * A coluna é preenchida sob demanda e memoizada em `caves.pruneHalo`
 * (2 = desconhecida), então a poda só paga o ruído 3D das colunas que o BFS
 * realmente alcança — sem nenhuma alocação no loop quente.
 */
export function caveHaloSolid(ex, y, ez, chunk, terrain) {
    const caves = terrain.caves;
    const ext = terrain.config.CHUNK_SIZE + HALO * 2;
    const index = ex + ez * ext + y * ext * ext;
    const known = caves.pruneHalo[index];
    if (known !== 2) return known;
    fillCaveHaloColumn(ex, ez, chunk, terrain);
    return caves.pruneHalo[index];
}

/** Preenche (memoiza) uma coluna inteira do halo: `y <= 2` sólido, topo, etc. */
export function fillCaveHaloColumn(ex, ez, chunk, terrain) {
    const caves = terrain.caves;
    const { CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, BIOME } = terrain.config;
    const ext = CHUNK_SIZE + HALO * 2;
    const extPlane = ext * ext;
    const halo = caves.pruneHalo;
    const base = ex + ez * ext;
    const wx = chunk.cx * CHUNK_SIZE - HALO + ex;
    const wz = chunk.cz * CHUNK_SIZE - HALO + ez;

    const hasHeight = typeof terrain.heightAt === 'function';
    const hasRiver = typeof terrain.riverStrengthAt === 'function';
    const hasBase = typeof terrain.baseHeightAt === 'function';
    const hasBiome = typeof terrain.biomeAt === 'function';

    const surface = hasHeight ? terrain.heightAt(wx, wz) : WORLD_HEIGHT - 1;
    let entrance = false;
    let surfaceDrop = 0;
    if (hasHeight && hasRiver) {
        const west = terrain.heightAt(wx - 1, wz);
        const east = terrain.heightAt(wx + 1, wz);
        const north = terrain.heightAt(wx, wz - 1);
        const south = terrain.heightAt(wx, wz + 1);
        surfaceDrop = Math.max(surface - west, surface - east, surface - north, surface - south);
        const river = terrain.riverStrengthAt(wx, wz);
        let waterTop = WATER_LEVEL;
        if (hasBase && river > 0.72) {
            waterTop = Math.max(WATER_LEVEL, Math.floor(terrain.baseHeightAt(wx, wz)) - 2);
        }
        entrance = isCaveEntrance({
            wx, wz, surface, waterTop, river, surfaceDrop,
            seed: caves.seed, WATER_LEVEL,
        });
    }
    const maxY = Math.min(WORLD_HEIGHT - 1, surface - (entrance ? CAVE_ENTRANCE_ROOF_DEPTH : CAVE_ROOF_DEPTH));
    // Margens e desertos têm areia/cascalho no topo: a camada de pedra logo
    // abaixo fica protegida, exatamente como no chunk real.
    let protectedCeiling = surface <= WATER_LEVEL + 1;
    if (hasBiome && BIOME && terrain.biomeAt(wx, wz) === BIOME.DESERT) protectedCeiling = true;

    for (let y = 0; y < WORLD_HEIGHT; y++) {
        const index = base + y * extPlane;
        if (y <= 2) { halo[index] = 1; continue; }
        // Acima do terreno é ar (ou água, que não ancora): nada apoia pelo alto.
        if (y > surface) { halo[index] = 0; continue; }
        // Grama/terra/areia/cascalho do topo são material estrutural.
        if (y > maxY) { halo[index] = 1; continue; }
        if (protectedCeiling && y >= surface - CAVE_ROOF_DEPTH) { halo[index] = 1; continue; }
        const depth = surface - y;
        const nearMouth = entrance && depth <= surfaceDrop + 2;
        halo[index] = caves.shouldCarve(wx, y, wz, nearMouth, depth) ? 0 : 1;
    }
}

/**
 * Poda iterativa em cascata de pedras/minérios flutuantes nas cavernas.
 *
 * Conectividade estritamente ortogonal (6 vizinhos cardeais: +X, -X, +Y, -Y,
 * +Z, -Z) sobre um volume estendido com halo real de `HALO = 4` (24 × H × 24).
 *
 * - **Etapa A:** remove qualquer componente sólido subterrâneo com menos de
 *   `MIN_ANCHORED_COMPONENT_SIZE` (12) voxels que não alcance a borda externa
 *   do halo (`ex`/`ez` em 0 ou 23, isto é, -4 ou 19 em coordenadas locais),
 *   não encoste em material estrutural (grama, terra, areia, cascalho,
 *   tronco...) nem no fundo `y <= 2`. A divisa 0/15 do chunk **não** ancora.
 * - **Etapa B:** remove saliências de 1 bloco (`STONE` com >= 5 vizinhos
 *   cardeais `AIR`), preservando o piso onde o jogador pisa (sólido abaixo).
 * - Até `MAX_PRUNE_PASSES` (4) passes, com early-break quando nada sai: remover
 *   uma ponta não pode deixar uma ilha nova de 1–2 blocos órfã.
 * - Zero alocação no loop quente (`pruneVisited`, `pruneQueue`, `pruneHalo`
 *   pré-alocados no `CaveGenerator`) e determinismo idêntico entre a thread
 *   principal e o Web Worker.
 */
export function pruneFloatingCaveRocks(chunk, terrain) {
    const { CHUNK_SIZE, WORLD_HEIGHT, ID } = terrain.config;
    const caves = terrain.caves;
    const data = chunk.data;
    const plane = CHUNK_SIZE * CHUNK_SIZE;
    const ext = CHUNK_SIZE + HALO * 2;
    const extPlane = ext * ext;
    const visited = caves.pruneVisited;
    const queue = caves.pruneQueue;
    const halo = caves.pruneHalo;
    halo.fill(2);

    for (let pass = 0; pass < MAX_PRUNE_PASSES; pass++) {
        let removed = 0;
        visited.fill(0);

        // --- Etapa A: componentes pequenos sem âncora real -----------------
        for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                const ez = lz + HALO;
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const ex = lx + HALO;
                    const startExt = ex + ez * ext + y * extPlane;
                    if (visited[startExt]) continue;
                    const start = lx + lz * CHUNK_SIZE + y * plane;
                    if (!isCavePruneRock(data[start], ID)) continue;
                    // A busca só começa na superfície do vazio: o interior da
                    // massa sólida não é candidato a fragmento flutuante.
                    if (!caveCellHasAir(lx, y, lz, ex, ez, chunk, terrain)) continue;

                    let head = 0;
                    let tail = 0;
                    let anchored = false;
                    queue[tail++] = startExt;
                    visited[startExt] = 1;
                    while (head < tail && !anchored) {
                        const current = queue[head++];
                        const cy = Math.floor(current / extPlane);
                        const remainder = current - cy * extPlane;
                        const cz = Math.floor(remainder / ext);
                        const cx = remainder - cz * ext;
                        // Só a borda externa do halo ancora — nunca 0/15 do chunk.
                        if (cx === 0 || cx === ext - 1 || cz === 0 || cz === ext - 1) {
                            anchored = true;
                            break;
                        }
                        if (tail >= MIN_ANCHORED_COMPONENT_SIZE) {
                            anchored = true;
                            break;
                        }
                        for (let dir = 0; dir < 6 && !anchored; dir++) {
                            let nx = cx;
                            let ny = cy;
                            let nz = cz;
                            if (dir === 0) nx = cx - 1;
                            else if (dir === 1) nx = cx + 1;
                            else if (dir === 2) nz = cz - 1;
                            else if (dir === 3) nz = cz + 1;
                            else if (dir === 4) ny = cy - 1;
                            else ny = cy + 1;
                            if (ny <= 2 || ny >= WORLD_HEIGHT) { anchored = true; break; }
                            if (nx < 0 || nx >= ext || nz < 0 || nz >= ext) { anchored = true; break; }
                            const neighborExt = nx + nz * ext + ny * extPlane;
                            const nlx = nx - HALO;
                            const nlz = nz - HALO;
                            const inside = nlx >= 0 && nlx < CHUNK_SIZE && nlz >= 0 && nlz < CHUNK_SIZE;
                            let type;
                            if (inside) type = data[nlx + nlz * CHUNK_SIZE + ny * plane];
                            else type = caveHaloSolid(nx, ny, nz, chunk, terrain);
                            if (type === 0) continue;
                            if (isCavePruneWater(type, ID)) continue;
                            // Sólido do halo (pedra/terra/grama/areia do vizinho)
                            // e qualquer material estrutural ancoram a componente.
                            if (!isCavePruneRock(type, ID)) { anchored = true; break; }
                            const mark = visited[neighborExt];
                            if (mark === 2) { anchored = true; break; }
                            if (mark === 1) continue;
                            visited[neighborExt] = 1;
                            queue[tail++] = neighborExt;
                            if (nx === 0 || nx === ext - 1 || nz === 0 || nz === ext - 1) { anchored = true; break; }
                            if (tail >= MIN_ANCHORED_COMPONENT_SIZE) { anchored = true; break; }
                        }
                    }
                    if (!anchored && tail < MIN_ANCHORED_COMPONENT_SIZE) {
                        for (let n = 0; n < tail; n++) {
                            const cell = queue[n];
                            const cy = Math.floor(cell / extPlane);
                            const remainder = cell - cy * extPlane;
                            const cz = Math.floor(remainder / ext);
                            const cx = remainder - cz * ext;
                            const lx2 = cx - HALO;
                            const lz2 = cz - HALO;
                            if (lx2 < 0 || lx2 >= CHUNK_SIZE || lz2 < 0 || lz2 >= CHUNK_SIZE) continue;
                            const interior = lx2 + lz2 * CHUNK_SIZE + cy * plane;
                            if (!isCavePruneRock(data[interior], ID)) continue;
                            data[interior] = 0;
                            removed++;
                        }
                    } else {
                        // Propaga o estado ancorado aos voxels já enfileirados:
                        // qualquer busca posterior que os alcance também preserva.
                        for (let n = 0; n < tail; n++) visited[queue[n]] = 2;
                    }
                }
            }
        }

        // --- Etapa B: pontas de 1 bloco (>= 5 vizinhos AIR), piso preservado
        for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                const ez = lz + HALO;
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const start = lx + lz * CHUNK_SIZE + y * plane;
                    if (data[start] !== ID.STONE && data[start] !== ID.SANDSTONE) continue;
                    const below = data[start - plane];
                    // Piso onde o jogador pisa (sólido logo abaixo) permanece.
                    if (below !== 0 && !isCavePruneWater(below, ID)) continue;
                    const ex = lx + HALO;
                    let air = below === 0 ? 1 : 0;
                    let supported = false;
                    // 4 lados + topo. Ar conta; material estrutural (grama,
                    // terra, areia, cascalho, tronco, ou a massa sólida do halo)
                    // segura o bloco — não é ponta pendurada, e derrubá-lo
                    // abriria um buraco no teto protegido sob o bolsão.
                    for (let dir = 0; dir < 5; dir++) {
                        let nx = lx;
                        let nz = lz;
                        let ny = y;
                        if (dir === 0) nx = lx - 1;
                        else if (dir === 1) nx = lx + 1;
                        else if (dir === 2) nz = lz - 1;
                        else if (dir === 3) nz = lz + 1;
                        else ny = y + 1;
                        const kind = caveNeighborKind(nx, ny, nz, nx + HALO, nz + HALO, chunk, terrain);
                        if (kind === CAVE_CELL_AIR) air++;
                        else if (kind === CAVE_CELL_STRUCTURAL) supported = true;
                    }
                    if (supported || air < 5) continue;
                    data[start] = 0;
                    removed++;
                }
            }
        }

        if (removed === 0) break;
    }
}

/**
 * Classifica o vizinho cardeal. `lx`/`lz` podem sair do chunk; `ex`/`ez` são as
 * coordenadas estendidas equivalentes. Fora do chunk a resposta vem do halo,
 * onde sólido é massa real do vizinho (terra, grama, areia, cascalho ou pedra).
 */
export function caveNeighborKind(lx, y, lz, ex, ez, chunk, terrain) {
    const { CHUNK_SIZE, WORLD_HEIGHT, ID } = terrain.config;
    if (y <= 2 || y >= WORLD_HEIGHT) return CAVE_CELL_STRUCTURAL;
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) {
        return caveHaloSolid(ex, y, ez, chunk, terrain) === 0 ? CAVE_CELL_AIR : CAVE_CELL_STRUCTURAL;
    }
    const type = chunk.data[lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE];
    if (type === 0) return CAVE_CELL_AIR;
    if (isCavePruneWater(type, ID)) return CAVE_CELL_WATER;
    if (isCavePruneRock(type, ID)) return CAVE_CELL_ROCK;
    return CAVE_CELL_STRUCTURAL;
}

/** Algum dos 6 vizinhos cardeais da célula é ar (chunk ou halo)? */
export function caveCellHasAir(lx, y, lz, ex, ez, chunk, terrain) {
    return caveNeighborKind(lx - 1, y, lz, ex - 1, ez, chunk, terrain) === CAVE_CELL_AIR
        || caveNeighborKind(lx + 1, y, lz, ex + 1, ez, chunk, terrain) === CAVE_CELL_AIR
        || caveNeighborKind(lx, y, lz - 1, ex, ez - 1, chunk, terrain) === CAVE_CELL_AIR
        || caveNeighborKind(lx, y, lz + 1, ex, ez + 1, chunk, terrain) === CAVE_CELL_AIR
        || caveNeighborKind(lx, y - 1, lz, ex, ez, chunk, terrain) === CAVE_CELL_AIR
        || caveNeighborKind(lx, y + 1, lz, ex, ez, chunk, terrain) === CAVE_CELL_AIR;
}
