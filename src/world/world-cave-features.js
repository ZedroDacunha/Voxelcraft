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
 * lote instanciado (`cave-mushroom-0/1`) e o ícone usam. `cap` é o tile do
 * chapéu visto de lado e `capTop` o dele visto de cima; a silhueta de cada cor
 * está em `GLOW_MUSHROOM_SHAPES`.
 */
export const GLOW_MUSHROOM_VARIANTS = Object.freeze([
    Object.freeze({ name: 'red', cap: TILE.GLOW_MUSHROOM_CAP_RED, capTop: TILE.GLOW_MUSHROOM_CAP_RED_TOP, block: ID.RED_GLOW_MUSHROOM, spectrum: 'red' }),
    Object.freeze({ name: 'blue', cap: TILE.GLOW_MUSHROOM_CAP_BLUE, capTop: TILE.GLOW_MUSHROOM_CAP_BLUE_TOP, block: ID.BLUE_GLOW_MUSHROOM, spectrum: 'blue' }),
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
// Degrau entre os dois braços de uma camada do chapéu (um sobe este tanto no
// topo, o outro desce este tanto na base): nenhuma face de topo ou de fundo fica
// no mesmo plano de outra, e vira um relevo discreto.
const DEGRAU = 0.3;

/**
 * Caixa em dezesseis-avos → caixa em 0..1, no formato que o mesher consome.
 * `ownLight` marca a peça como **fonte** (`true`, ou 0..1 para uma fonte
 * atenuada, como as lamelas sob a aba) e `uvVolumes` diz, por tipo de face
 * (`top`/`side`/`bottom`), o volume que o tile cobre — ver `projecao()`.
 */
function box(x0, y0, z0, x1, y1, z1, tiles, { ownLight = false, uvVolumes = null, level = null } = {}) {
    const part = { min: [x0 / 16, y0 / 16, z0 / 16], max: [x1 / 16, y1 / 16, z1 / 16], tiles };
    if (ownLight) part.ownLight = ownLight;
    if (uvVolumes) part.uvVolumes = uvVolumes;
    // Nível do chapéu a que a peça pertence (0 = aba): a cruz de uma camada tem
    // duas caixas de alturas diferentes, então a base sozinha não as agrupa.
    if (level !== null) part.level = level;
    return Object.freeze(part);
}

/** Volume de projeção planar em dezesseis-avos → 0..1. O tile inteiro cobre este
 * volume: a UV de um ponto é a posição dele dentro dele (e não dentro da caixa). */
function volume(x0, y0, z0, x1, y1, z1) {
    return Object.freeze({ min: [x0 / 16, y0 / 16, z0 / 16], max: [x1 / 16, y1 / 16, z1 / 16] });
}

/** Mesmo volume para as três famílias de face (`top`, `side`, `bottom`). */
const projecao = (top, side, bottom) => Object.freeze({ top, side, bottom });

/**
 * As duas silhuetas, em dezesseis-avos, medidas a partir do centro da célula.
 *
 * **Vermelho (Amanita):** robusto — raiz larga, haste grossa e um chapéu em
 * cúpula de três níveis, a aba bem aberta e a coroa baixa.
 * **Azul:** esguio e acampanhado — raiz curta, haste fina e alta e um chapéu de
 * quatro níveis que afina como um sino, rematado por uma ponta; e, em parte das
 * coordenadas, um broto da mesma raiz (`bud`).
 *
 * Cada camada do chapéu é uma cruz de duas caixas (`half` = meia largura,
 * `chamfer` = o canto que falta): vista de cima é um quadrado de cantos
 * chanfrados, quase um octógono, e o círculo do chapéu fica dentro da célula
 * mesmo girado e deslocado. A altura total fica abaixo de 3/4 de bloco — nunca
 * fecha o vão por onde o jogador passa.
 *
 * **Medidas que não se repetem.** Nenhum nível reaproveita uma medida do vizinho
 * (`half` ou `half - chamfer`), e as lamelas e a haste também não: o braço alto de
 * uma camada atravessa a seguinte, e uma parede rente à outra no mesmo plano
 * brigaria pelo pixel. O teste de faces coplanares de `mushroom-model.test.mjs`
 * trava isso — mude uma medida e ele diz qual par ficou rente.
 *
 * `lamelas`: o disco recuado sob a aba (o chapéu fica em balanço sobre ele, o que
 * cria a sombra natural embaixo). `own` é o quanto ele brilha de si mesmo.
 */
export const GLOW_MUSHROOM_SHAPES = Object.freeze([
    Object.freeze({
        flare: Object.freeze({ half: 3.0, h: 1.5 }),
        stem: Object.freeze({ half: 2.5, top: 6.0 }),
        gills: Object.freeze({ half: 3.5, h: 1.0, own: 0.45 }),
        caps: Object.freeze([
            Object.freeze({ half: 5.0, chamfer: 2.0, h: 1.5 }),
            Object.freeze({ half: 4.0, chamfer: 1.5, h: 1.5 }),
            Object.freeze({ half: 2.25, chamfer: 0.75, h: 1.25 }),
        ]),
        bud: null,
    }),
    Object.freeze({
        flare: Object.freeze({ half: 2.5, h: 1.0 }),
        stem: Object.freeze({ half: 1.5, top: 7.0 }),
        gills: Object.freeze({ half: 2.75, h: 0.75, own: 0.45 }),
        caps: Object.freeze([
            Object.freeze({ half: 4.5, chamfer: 1.5, h: 1.0 }),
            Object.freeze({ half: 3.5, chamfer: 1.0, h: 1.0 }),
            Object.freeze({ half: 2.25, chamfer: 0.75, h: 1.0 }),
            Object.freeze({ half: 1.25, chamfer: 0, h: 0.75 }),
        ]),
        // O broto: um cogumelinho da mesma raiz, deslocado para um lado da célula.
        bud: Object.freeze({
            dx: 3.25, dz: 1.5,
            flare: Object.freeze({ half: 1.5, h: 0.75 }),
            stem: Object.freeze({ half: 0.75, top: 3.5 }),
            gills: Object.freeze({ half: 1.75, h: 0.5, own: 0.45 }),
            caps: Object.freeze([
                Object.freeze({ half: 2.0, chamfer: 0.75, h: 1.0 }),
                Object.freeze({ half: 1.0, chamfer: 0, h: 0.75 }),
            ]),
        }),
    }),
]);

/**
 * Uma camada do chapéu: uma cruz de duas caixas (ou uma caixa, sem chanfro).
 *
 * Os dois braços **não** ficam na mesma altura: um sobe `DEGRAU` acima do topo,
 * alternando a cada camada, para as faces de topo nunca ficarem no mesmo plano
 * (duas faces no mesmo plano piscam — z-fighting).
 *
 * A **aba** (camada 0) é a única cuja face de baixo aparece, então só nela o
 * outro braço também desce `DEGRAU` abaixo da base: os dois fundos deixam de ser
 * coplanares e a aba ganha um rebordo natural, escondido onde entra nas
 * lamelas. Nas camadas de cima os fundos ficam embutidos na de baixo e são
 * descartados; descê-los ali só criaria paredes rentes às da camada abaixo.
 */
function camada(cx, cz, layer, y0, tiles, options, index) {
    const half = layer.half, w = half - layer.chamfer, y1 = y0 + layer.h;
    const opcoes = { ...options, level: index };
    if (layer.chamfer <= 0) return [box(cx - half, y0, cz - half, cx + half, y1, cz + half, tiles, opcoes)];
    const raiseX = index % 2 === 0;
    const lip = index === 0 ? DEGRAU : 0;
    return [
        box(cx - half, y0 - (raiseX ? 0 : lip), cz - w, cx + half, y1 + (raiseX ? DEGRAU : 0), cz + w, tiles, opcoes),
        box(cx - w, y0 - (raiseX ? lip : 0), cz - half, cx + w, y1 + (raiseX ? 0 : DEGRAU), cz + half, tiles, opcoes),
    ];
}

/** Um cogumelo inteiro (raiz, haste, lamelas e chapéu) centrado em `(cx, cz)`. */
function montarCogumelo(shape, variant, cx, cz) {
    const variante = GLOW_MUSHROOM_VARIANTS[variant] ?? GLOW_MUSHROOM_VARIANTS[0];
    const { flare, stem, gills, caps } = shape;
    const stemTiles = Object.freeze({
        top: TILE.GLOW_MUSHROOM_STEM, side: TILE.GLOW_MUSHROOM_STEM, bottom: TILE.GLOW_MUSHROOM_STEM,
    });
    const gillTiles = Object.freeze({
        top: TILE.GLOW_MUSHROOM_GILLS, side: TILE.GLOW_MUSHROOM_GILLS_SIDE, bottom: TILE.GLOW_MUSHROOM_GILLS,
    });
    const capTiles = Object.freeze({ top: variante.capTop, side: variante.cap, bottom: TILE.GLOW_MUSHROOM_GILLS });
    const gillsTop = stem.top + gills.h;
    // A haste é cortada num quadrado isotrópico (largura = altura) para a fibra
    // não esticar; o chapéu, num cubo do tamanho da aba, pelo mesmo motivo.
    const rStem = gillsTop / 2;
    const stemVolume = volume(cx - rStem, 0, cz - rStem, cx + rStem, gillsTop, cz + rStem);
    const rCap = caps[0].half;
    const capVolume = volume(cx - rCap, gillsTop, cz - rCap, cx + rCap, gillsTop + 2 * rCap, cz + rCap);
    const parts = [
        // Raiz alargada e haste. A haste entra um encaixe nas lamelas: sem fresta.
        box(cx - flare.half, 0, cz - flare.half, cx + flare.half, flare.h, cz + flare.half, stemTiles,
            { uvVolumes: projecao(stemVolume, stemVolume, stemVolume) }),
        box(cx - stem.half, flare.h, cz - stem.half, cx + stem.half, gillsTop + 0.5, cz + stem.half, stemTiles,
            { uvVolumes: projecao(stemVolume, stemVolume, stemVolume) }),
        // Lamelas: o disco recuado sob a aba, com brilho próprio atenuado (a
        // oclusão do chapéu) — a sombra natural de quem está embaixo.
        box(cx - gills.half, stem.top, cz - gills.half, cx + gills.half, gillsTop, cz + gills.half, gillTiles,
            { ownLight: gills.own, uvVolumes: projecao(capVolume, null, capVolume) }),
    ];
    // `ownLight`: a peça é a **fonte** da célula (chapéu) ou só o corpo que
    // reflete o que chega (haste)? O render usa a marca para não somar o termo
    // quente do voxel em cima do brilho próprio do chapéu — a soma estourava o
    // vermelho e lavava o azul (ver `configureCaveFeatureLighting`).
    const capOptions = { ownLight: true, uvVolumes: projecao(capVolume, capVolume, capVolume) };
    let y = gillsTop;
    caps.forEach((layer, index) => {
        parts.push(...camada(cx, cz, layer, y, capTiles, capOptions, index));
        y += layer.h;
    });
    return parts;
}

/**
 * Cogumelo luminoso em caixas puras: raiz, haste, lamelas e um chapéu de três
 * (vermelho) ou quatro (azul) níveis — duas silhuetas, uma por cor. Altura total
 * abaixo de 3/4 de bloco, nunca fecha o vão por onde o jogador passa.
 *
 * `bud` acrescenta o broto lateral (só o azul tem). A primeira peça é sempre a
 * raiz da haste e o resto do corpo (haste, lamelas) vem antes do chapéu.
 */
export function glowMushroomBoxes(variant = 0, { bud = false } = {}) {
    const index = GLOW_MUSHROOM_SHAPES[variant] ? variant : 0;
    const shape = GLOW_MUSHROOM_SHAPES[index];
    const parts = montarCogumelo(shape, index, 8, 8);
    if (bud && shape.bud) parts.push(...montarCogumelo(shape.bud, index, 8 + shape.bud.dx, 8 + shape.bud.dz));
    return Object.freeze(parts);
}

/** A chance de uma coordenada ter broto, nas variantes que têm um. */
export const GLOW_MUSHROOM_BUD_CHANCE = 0.42;

/**
 * A **aparência** de um cogumelo numa coordenada: deslocamento horizontal,
 * giro, escala e broto — tudo hash puro de `(x, y, z)` e da seed, sem estado.
 *
 * - deslocamento: até ±0,08 a ±0,14 de bloco por eixo (a amplitude também sai do
 *   hash), para três cogumelos lado a lado não formarem uma grade;
 * - giro em Y: qualquer ângulo; escala: 0,92 a 1,08;
 * - `bud`: o broto lateral, só nas variantes que têm um, em ~42% das coordenadas.
 *
 * `hash2` só olha `x` e `z`, então `y` entra misturado em `z` — dois cogumelos
 * na mesma coluna, em alturas diferentes, não saem iguais.
 */
export function glowMushroomPlacement(wx, y, wz, seed, variant = 0) {
    const zy = wz + y * 7919;
    const amplitude = 0.08 + 0.06 * hash2(wx, zy, seed + 953);
    return {
        dx: (hash2(wx, zy, seed + 967) * 2 - 1) * amplitude,
        dz: (hash2(zy, wx, seed + 971) * 2 - 1) * amplitude,
        rotation: hash2(zy, wx, seed + 941) * Math.PI * 2,
        scale: 0.92 + hash2(wx, zy, seed + 947) * 0.16,
        bud: Boolean(GLOW_MUSHROOM_SHAPES[variant]?.bud) && hash2(zy, wx, seed + 983) < GLOW_MUSHROOM_BUD_CHANCE,
    };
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
