// Decoração subterrânea: estalactites, estalagmites e cogumelos luminosos.
//
// Módulo **puro e determinístico** — sem DOM, sem Three.js, sem estado global.
// Roda identicamente na thread principal e no Web Worker (o gerador de terreno
// serializa `generateCaveFeatures` com `.toString()`, então ela só pode usar o
// que entra por parâmetro, `hash2` e `CAVE_FEATURE_RULES`).
//
// As regras de navegabilidade são o coração do módulo:
//
// - formações só nascem em câmaras/salões com **pé-direito livre >= 5** blocos
//   entre piso e teto de `STONE`;
// - depois de colocadas, o vão vertical livre entre as pontas continua
//   **>= 3** blocos, que é o que o jogador precisa para andar e pular;
// - cogumelos só onde **não há luz do céu** (`y <= 28` e com pelo menos um
//   bloco sólido entre a célula e a superfície — a mesma condição que zera a
//   coluna de sky light em `src/world/world-lighting.js`);
// - nada é escrito em `y <= 2` (o fundo do mundo é intocável).
import { hash2 } from '../../world-math.js';
import { SPELEOTHEM_RULES, speleothemRollFromRun } from './world-cave-speleothems.js';
import { CAVE_MUSHROOM_LIGHT, ID, TILE } from '../../world-catalog.js';

/**
 * Regras e proporções da decoração. Um objeto só (e congelado) para o worker
 * receber tudo numa linha de `JSON.stringify`, sem uma constante solta por
 * regra — é o mesmo contrato de `HALO`/`MIN_ANCHORED_COMPONENT_SIZE` da poda.
 *
 * As regras de **porte, vão livre e densidade das formações** não estão aqui:
 * elas pertencem a `SPELEOTHEM_RULES` (`world-cave-speleothems.js`), que é quem
 * descreve a morfologia. Aqui ficam a câmara (o que conta como apoio) e os
 * cogumelos.
 */
export const CAVE_FEATURE_RULES = Object.freeze({
    mushroomDensity: 0.04,
    mushroomMaxY: 28,
    mushroomClusterMax: 3,
    // Vizinhos candidatos ao aglomerado, na ordem em que são tentados.
    clusterOffsets: Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]),
    // Luz artificial do cogumelo. A fonte única é o catálogo (`BLOCKS` lê o
    // mesmo número); aqui ela entra só para o teste e a documentação terem as
    // regras num lugar só.
    lightLevel: CAVE_MUSHROOM_LIGHT,
});

/**
 * As duas variantes do cogumelo luminoso (Etapa 2), na ordem do índice
 * `variant`: **0 = vermelho** (`RED_GLOW_MUSHROOM`, chapéu rubi) e **1 = azul**
 * (`BLUE_GLOW_MUSHROOM`, chapéu cobalto-ciano).
 *
 * `block` é o id que o gerador planta e o render instancia; `spectrum` é a chave
 * de `LIGHT_SPECTRA` (a cor da luz). O índice continua sendo o que o atlas, o
 * lote instanciado (`cave-mushroom-0/1`) e o ícone usam — mudar a cor não muda
 * a geometria (a Etapa 3 troca a silhueta, não esta tabela).
 */
export const GLOW_MUSHROOM_VARIANTS = Object.freeze([
    Object.freeze({ name: 'red', cap: TILE.GLOW_MUSHROOM_CAP_RED, block: ID.RED_GLOW_MUSHROOM, spectrum: 'red' }),
    Object.freeze({ name: 'blue', cap: TILE.GLOW_MUSHROOM_CAP_BLUE, block: ID.BLUE_GLOW_MUSHROOM, spectrum: 'blue' }),
]);

/** Índice de variante de um bloco de cogumelo (ou -1 para não-cogumelo). */
export function glowMushroomVariantOfBlock(type) {
    for (let i = 0; i < GLOW_MUSHROOM_VARIANTS.length; i++) {
        if (GLOW_MUSHROOM_VARIANTS[i].block === type) return i;
    }
    return -1;
}

// Encaixe entre os degraus da formação: meio dezesseis-avo, como as peças da
// cama (`world-bed.js`). Sem ele, duas caixas terminavam no mesmo plano e as
// faces internas brigavam pelo mesmo pixel.
const ENCAIXE = 0.5 / 16;

/** Caixa em dezesseis-avos → caixa em 0..1, no formato que o mesher consome. */
function box(x0, y0, z0, x1, y1, z1, tiles) {
    return { min: [x0 / 16, y0 / 16, z0 / 16], max: [x1 / 16, y1 / 16, z1 / 16], tiles };
}

/**
 * Cogumelo luminoso em caixas puras: haste fina e clara + chapéu em três
 * degraus que arredondam a silhueta. Altura total 0,58 bloco — nunca fecha o
 * vão por onde o jogador passa.
 */
export function glowMushroomBoxes(variant = 0) {
    const cap = (GLOW_MUSHROOM_VARIANTS[variant] ?? GLOW_MUSHROOM_VARIANTS[0]).cap;
    const stemTiles = Object.freeze({
        top: TILE.GLOW_MUSHROOM_STEM, side: TILE.GLOW_MUSHROOM_STEM, bottom: TILE.GLOW_MUSHROOM_STEM,
    });
    const capTiles = Object.freeze({ top: cap, side: cap, bottom: TILE.GLOW_MUSHROOM_STEM });
    // `ownLight`: a peça é a **fonte** da célula (chapéu) ou só o corpo que
    // reflete o que chega (haste)? O render usa a marca para não somar o termo
    // quente do voxel em cima do brilho próprio do chapéu — a soma estourava o
    // vermelho e lavava o azul (ver `configureCaveFeatureLighting`).
    return Object.freeze([
        box(6.0, 0.0, 6.0, 10.0, 5.0 + 0.5, 10.0, stemTiles),
        Object.freeze({ ...box(3.5, 4.5, 3.5, 12.5, 7.0 + 0.5, 12.5, capTiles), ownLight: true }),
        Object.freeze({ ...box(4.5, 6.5, 4.5, 11.5, 8.5 + 0.5, 11.5, capTiles), ownLight: true }),
        Object.freeze({ ...box(6.0, 8.0, 6.0, 10.0, 9.25, 10.0, capTiles), ownLight: true }),
    ]);
}

/** O bloco é uma decoração de caverna (espeleotema ou cogumelo)? */
export function isCaveFeatureBlock(type, ID) {
    return type === ID.STALACTITE || type === ID.STALACTITE_TIP
        || type === ID.STALAGMITE || type === ID.STALAGMITE_TOP
        || type === ID.RED_GLOW_MUSHROOM || type === ID.BLUE_GLOW_MUSHROOM;
}

/** O bloco é um cogumelo luminoso (qualquer uma das duas cores)? */
export function isGlowMushroom(type, ID) {
    return type === ID.RED_GLOW_MUSHROOM || type === ID.BLUE_GLOW_MUSHROOM;
}

/**
 * Superfícies onde o cogumelo pega: pedra e terra (inclusive grama e cascalho,
 * que são o mesmo "chão mineral" do ponto de vista do micélio).
 */
export function supportsGlowMushroom(type, ID) {
    return type === ID.STONE || type === ID.DIRT || type === ID.GRASS
        || type === ID.COBBLE || type === ID.GRAVEL;
}

/**
 * Regra de replantio: apoio válido **e** escuro. `skyLight` é o valor da célula
 * onde o cogumelo ficaria; qualquer luz do céu acima de zero mata o plantio,
 * porque o cogumelo é bioluminescente de subsolo, não de superfície.
 */
export function canPlantGlowMushroom({ support, skyLight = 0, below = 0 } = {}, ID) {
    if (!supportsGlowMushroom(support, ID)) return false;
    if (below !== 0) return false;
    return (skyLight | 0) === 0;
}

/**
 * Cor de um cogumelo (0 = vermelho, 1 = azul), sortida da seed do mundo.
 *
 * `pocket` é o **bolsão** a que a célula pertence: o gerador sorteia a cor uma
 * vez por aglomerado (`mushroomPocketAt`) e a repassa, para as 1–3 células do
 * mesmo aglomerado saírem sempre da mesma cor. O render usa a mesma função com
 * o bolsão da célula, e o resultado é idêntico bit a bit.
 */
export function glowMushroomVariantAt(wx, y, wz, seed, pocket = null) {
    if (pocket !== null && pocket !== undefined) return pocket;
    // Sem bolsão explícito (chamador antigo): deriva da célula. É determinístico
    // e casado com o hash do gerador quando o aglomerado tem uma célula só.
    return hash2(wx * 5 - y, wz * 5 + y, seed + 41023) < 0.5 ? 0 : 1;
}

/**
 * O bolsão de cor de uma coluna — o **mesmo** para o aglomerado inteiro.
 *
 * O sorteio é grosso de propósito (`hash2` sobre o bloco de 8×8 colunas): os
 * bolsões de vermelho e azul alternam ao longo da galeria em vez de virarem
 * confete, e um aglomerado atravessando a fronteira do bloco continua com a cor
 * do bloco onde a âncora caiu (o gerador passa o bolsão da âncora).
 */
export function mushroomPocketAt(wx, wz, seed) {
    const cellX = Math.floor(wx / 8), cellZ = Math.floor(wz / 8);
    return hash2(cellX, cellZ, seed + 41017) < 0.5 ? 0 : 1;
}

/** Hash que decide se uma coluna abriga um aglomerado de cogumelos. */
export function mushroomAnchorHash(wx, wz, seed) {
    return hash2(wx, wz, seed + 41059);
}

/**
 * A coluna é a **âncora** de um aglomerado?
 *
 * Duas condições: o hash cai abaixo da densidade e é o menor da vizinhança 3×3.
 * Ser o mínimo local impede duas âncoras coladas (o aglomerado vizinho nasceria
 * dentro do primeiro) e — o que importa para o determinismo entre chunks — a
 * decisão depende só das coordenadas de mundo, nunca de qual chunk está sendo
 * gerado. O desempate por coordenada garante uma âncora só quando dois hashes
 * dão iguais.
 */
export function isMushroomAnchorAt(wx, wz, seed, density = CAVE_FEATURE_RULES.mushroomDensity) {
    const own = mushroomAnchorHash(wx, wz, seed);
    if (own >= density) return false;
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nx = wx + dx;
            const nz = wz + dz;
            const other = mushroomAnchorHash(nx, nz, seed);
            if (other < own || (other === own && (nx < wx || (nx === wx && nz < wz)))) return false;
        }
    }
    return true;
}

/**
 * Coloca a estalactite e/ou a estalagmite de uma corrida de ar.
 *
 * Regras, na ordem em que valem:
 *
 * 1. apoio de pedra dos dois lados e pé-direito >= `minHeadroom`;
 * 2. cada família sorteia se nasce (densidade) e o porte — o colunar (1,35–1,75
 *    bloco) só em salão com pé-direito >= `tallMinHeadroom`, senão rebaixa;
 * 3. **par de gotejo**: quando as duas nascem na mesma coluna, costumam
 *    compartilhar o porte, como na rocha real;
 * 4. vão livre: sobram >= `minClearance` células entre as pontas, contando a
 *    altura visual e as células ocupadas (a formação alta usa duas).
 *
 * Se o par não cabe, tenta cada uma sozinha — melhor uma estalagmite do que um
 * salão vazio. Devolve quantas células foram decoradas.
 */
export function placeSpeleothems(data, plane, column, floorY, ceilY, wx, wz, seed, ID, rules = SPELEOTHEM_RULES) {
    const headroom = ceilY - floorY + 1;
    if (headroom < rules.minHeadroom) return 0;
    if (floorY < 1 || ceilY + 1 >= data.length / plane) return 0;
    const at = (y) => data[column + y * plane];
    if (at(floorY - 1) !== ID.STONE || at(ceilY + 1) !== ID.STONE) return 0;

    const querPiso = hash2(wx, wz, seed + 41031) < rules.density;
    const querTeto = hash2(wz, wx, seed + 41047) < rules.density;
    if (!querPiso && !querTeto) return 0;

    // O porte (e o par de gotejo) vem do mesmo helper que o render usa para
    // recuperar a formação: uma decisão só, nos dois lados.
    const piso = querPiso ? speleothemRollFromRun('stalagmite', wx, floorY, wz, seed, headroom) : null;
    const teto = querTeto ? speleothemRollFromRun('stalactite', wx, ceilY, wz, seed, headroom) : null;

    // A formação alta ocupa duas células: a base (encostada na rocha-mãe) e a
    // continuação do par, que cresce na direção oposta.
    const niveis = (baseY, roll, growth) => {
        const lista = [];
        for (let step = 0; step < roll.cells; step++) lista.push(baseY + growth * step);
        return lista;
    };
    const livre = (lista) => lista.every((y) => y >= floorY && y <= ceilY && at(y) === 0);
    const niveisPiso = piso ? niveis(floorY, piso, 1) : null;
    const niveisTeto = teto ? niveis(ceilY, teto, -1) : null;
    const cabePiso = !!niveisPiso && livre(niveisPiso);
    const cabeTeto = !!niveisTeto && livre(niveisTeto);
    // Vão livre entre as pontas, em células.
    const vao = cabePiso && cabeTeto
        ? niveisTeto[niveisTeto.length - 1] - niveisPiso[niveisPiso.length - 1] - 1
        : -1;
    const par = cabePiso && cabeTeto
        && vao >= rules.minClearance
        && piso.height + teto.height + rules.minClearance <= headroom;

    const escrever = (lista, baseId, extId) => {
        lista.forEach((y, step) => { data[column + y * plane] = step === 0 ? baseId : extId; });
        return lista.length;
    };
    if (par) {
        return escrever(niveisPiso, ID.STALAGMITE, ID.STALAGMITE_TOP)
            + escrever(niveisTeto, ID.STALACTITE, ID.STALACTITE_TIP);
    }
    if (cabePiso && piso.height + rules.minClearance <= headroom) {
        return escrever(niveisPiso, ID.STALAGMITE, ID.STALAGMITE_TOP);
    }
    if (cabeTeto && teto.height + rules.minClearance <= headroom) {
        return escrever(niveisTeto, ID.STALACTITE, ID.STALACTITE_TIP);
    }
    return 0;
}

/**
 * Gera estalactites, estalagmites e cogumelos luminosos de um chunk.
 *
 * Roda **depois** da poda iterativa de pedras flutuantes: as decorações são
 * `solid: false` e nunca entram na conectividade da poda, e a poda nunca vê uma
 * célula que a decoração vai ocupar. Determinístico: só `chunk.data`, as
 * funções puras do terreno e `hash2`.
 *
 * Devolve quantas células foram decoradas (útil para testes e para o contador
 * de decorações do chunk).
 */
export function generateCaveFeatures(chunk, terrain, heights = null) {
    const rules = CAVE_FEATURE_RULES;
    const { CHUNK_SIZE, WORLD_HEIGHT, ID } = terrain.config;
    const data = chunk.data;
    const plane = CHUNK_SIZE * CHUNK_SIZE;
    const ox = chunk.cx * CHUNK_SIZE;
    const oz = chunk.cz * CHUNK_SIZE;
    const seed = terrain.caves ? terrain.caves.seed | 0 : 0;
    const hasHeight = typeof terrain.heightAt === 'function';
    // Regras dos espeleotemas podem vir serializadas (o worker de terreno passa
    // tudo como JSON); sem elas, valem as do módulo.
    const speleothemRules = terrain.speleothemRules ?? SPELEOTHEM_RULES;
    let placed = 0;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const wx = ox + lx;
            const wz = oz + lz;
            const column = lx + lz * CHUNK_SIZE;
            const surface = heights
                ? heights[column]
                : (hasHeight ? terrain.heightAt(wx, wz) : WORLD_HEIGHT - 1);
            // Nunca decora a camada de superfície nem o topo do mundo.
            const top = Math.min(WORLD_HEIGHT - 2, surface - 1);
            if (top < 4) continue;
            let y = 3;
            while (y <= top) {
                const index = column + y * plane;
                if (data[index] !== 0) { y++; continue; }
                // Corrida de ar: y .. runTop, com piso em y-1 e teto em runTop+1.
                let runTop = y;
                while (runTop + 1 <= top && data[column + (runTop + 1) * plane] === 0) runTop++;
                const headroom = runTop - y + 1;
                const floorType = data[column + (y - 1) * plane];
                const ceilingType = runTop + 1 <= top ? data[column + (runTop + 1) * plane] : 0;

                // --- Estalactites e estalagmites ---------------------------
                // A morfologia, o porte e o par de gotejo vivem em
                // `world-cave-speleothems.js`; aqui só entra a decisão de câmara.
                if (headroom >= speleothemRules.minHeadroom && floorType === ID.STONE && ceilingType === ID.STONE) {
                    placed += placeSpeleothems(data, plane, column, y, runTop, wx, wz, seed, ID, speleothemRules);
                }

                // --- Cogumelos luminosos -----------------------------------
                // A âncora depende só das coordenadas de mundo (nunca do chunk),
                // então o mesmo aglomerado nasce igual em qualquer ordem de
                // geração. O resto do teste é barato: piso de pedra, camada média
                // ou profunda e nenhuma luz do céu acima da célula.
                if (floorType === ID.STONE && y <= rules.mushroomMaxY
                    && data[index] === 0
                    && isMushroomAnchorAt(wx, wz, seed)
                    && columnHasNoSkylight(data, plane, column, y, surface, top)) {
                    const cluster = 1 + Math.floor(hash2(wx, wz, seed + 41071)
                        * rules.mushroomClusterMax);
                    // A cor é do **bolsão** da âncora: as 1–3 células do
                    // aglomerado saem todas dela, e o bolsão alterna ao longo da
                    // galeria em vez de virar confete.
                    const variant = mushroomPocketAt(wx, wz, seed);
                    placed += placeMushroomCluster(data, plane, CHUNK_SIZE, lx, lz, y, cluster,
                        wx, wz, seed, ID, surface, top, rules, variant);
                }

                y = runTop + 1;
            }
        }
    }
    return placed;
}

/**
 * Há pelo menos um bloco sólido entre a célula e a superfície? Se houver, a
 * coluna de sky light chega zerada ali (`rebuildSkyLightColumn` zera a luz ao
 * atravessar qualquer bloco sólido) — é a condição "sem luz solar" sem precisar
 * do mapa de luz, que ainda não existe durante a geração.
 */
export function columnHasNoSkylight(data, plane, column, y, surface, top) {
    const limit = Math.min(surface, top);
    for (let level = y + 1; level <= limit; level++) {
        if (data[column + level * plane] !== 0) return true;
    }
    return false;
}

/**
 * Aglomerado orgânico de 1 a 3 cogumelos **da mesma cor**: o primeiro na coluna
 * sorteada e os demais nos vizinhos determinísticos que também têm piso de
 * pedra, ar livre e escuridão. Nunca sobrescreve uma célula ocupada (inclusive
 * espinhas).
 *
 * `variant` é o índice da cor (0 vermelho, 1 azul, ver `GLOW_MUSHROOM_VARIANTS`);
 * todas as células escritas usam o bloco dela — um aglomerado de duas cores
 * viraria confete e a leitura "bolsão vermelho / bolsão azul" se perderia.
 * A cor vem de `mushroomPocketAt` na âncora, então o mesmo aglomerado nasce na
 * mesma cor na thread principal e no worker.
 */
export function placeMushroomCluster(data, plane, CHUNK_SIZE, lx, lz, y, cluster,
    wx, wz, seed, ID, surface, top, rules = CAVE_FEATURE_RULES, variant = 0) {
    const block = GLOW_MUSHROOM_VARIANTS[variant]?.block ?? GLOW_MUSHROOM_VARIANTS[0].block;
    let placed = 0;
    const column = lx + lz * CHUNK_SIZE;
    if (data[column + y * plane] === 0 && data[column + (y - 1) * plane] === ID.STONE) {
        data[column + y * plane] = block;
        placed++;
    }
    for (let step = 0; step < rules.clusterOffsets.length && placed < cluster; step++) {
        const [dx, dz] = rules.clusterOffsets[step];
        const nx = lx + dx;
        const nz = lz + dz;
        if (nx < 0 || nx >= CHUNK_SIZE || nz < 0 || nz >= CHUNK_SIZE) continue;
        const neighborColumn = nx + nz * CHUNK_SIZE;
        const neighborIndex = neighborColumn + y * plane;
        if (data[neighborIndex] !== 0) continue;
        if (data[neighborColumn + (y - 1) * plane] !== ID.STONE) continue;
        if (!columnHasNoSkylight(data, plane, neighborColumn, y, surface, top)) continue;
        data[neighborIndex] = block;
        placed++;
    }
    return placed;
}
