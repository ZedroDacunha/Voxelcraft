// Espeleotemas: estalactites (teto) e estalagmites (piso).
//
// Módulo **puro e determinístico** — sem DOM, sem Three.js, sem estado global e
// sem sorteio do sistema: toda variação vem de `hash2` com a seed do mundo. Roda
// igual na thread principal e no Web Worker de terreno (que serializa estas
// funções com `.toString()`), então tudo que elas usam entra por parâmetro ou é
// constante serializável em JSON.
//
// A divisão de trabalho é a mesma do resto do motor:
//
// - **aqui** moram a morfologia (caixas em dezesseis-avos, papéis de textura),
//   as regras de porte/vão livre e o sorteio determinístico de cada formação;
// - `src/world/world-cave-speleothems-render.js` transforma isso em
//   `BufferGeometry` mesclada, textura e material (lado Three.js/DOM);
// - `src/world/world-cave-features.js` continua dono da orquestração: varre as
//   corridas de ar das câmaras, decide **onde** cabe formação e chama o sorteio
//   daqui.
//
// Geologia de referência (o que o olho espera ver numa caverna de verdade):
//
// - estalactite nasce **canelada** na pedra do teto (10–12 px de 16), afina em
//   degraus irregulares com anéis de deposição e termina em ponta aguda de 2 px;
// - estalagmite cresce do respingo das gotas: base larga e arredondada
//   (12–14 px), tronco cônico robusto e topo rombo de 4–5 px;
// - quando o pé-direito permite, as duas se alinham na mesma coluna de gotejo
//   (*dripstone pair*) e crescem com portes parecidos.
import { hash2 } from '../../world-math.js';
// A mesma média de canto que o mesher de chunks aplica na luz de cada vértice.
// Reutilizar a função (e não reimplementar a fórmula) é o que garante que uma
// formação e a pedra ao lado dela recebam o mesmo número para a mesma cena.
import { averageCornerLight } from './world-lighting.js';

/**
 * Papéis de textura de uma caixa.
 *
 * Não são tiles do atlas: os espeleotemas têm textura própria (ver
 * `SPELEOTHEM_TEXTURE`), desenhada a partir do **mesmo** gerador da pedra do
 * mundo (`stonePixel`), então a raiz se funde ao teto/piso em vez de parecer
 * um objeto colado de outro material.
 */
export const SPELEOTHEM_ROLE = Object.freeze({
    /**
     * Contato com a rocha-mãe: caneluras verticais e escurecimento de encaixe.
     *
     * São dois papéis porque a direção do contato depende de quem cresce: na
     * estalagmite a pedra fica em `v` baixo, na estalactite em `v` alto (a
     * geometria é gerada no espaço da célula, então o gradiente precisa nascer
     * virado para o lado certo).
     */
    RAIZ_PISO: 0,
    RAIZ_TETO: 1,
    /** Corpo com faixas horizontais de calcita/sedimento mais marcadas. */
    FAIXA: 2,
    /** Corpo com bandamento sutil (o grosso do tronco/cone). */
    CORPO: 3,
    /** Ponta de gotejamento úmida, escurecendo para `v` baixo (estalactite). */
    PINGO: 4,
    /** Coroa úmida onde a gota cai, escurecendo para `v` alto (estalagmite). */
    COROA: 5,
});

/**
 * Escada de oclusão de ambiente — **os mesmos quatro degraus do mesher de
 * chunks**, que calcula `ao = 0.58 + level * 0.14` em `ambientOcclusionAt`
 * (`src/world/world-mesher.js`).
 *
 * Usar a mesma escada é o que faz a junção entre a formação e a pedra desaparecer:
 * se a raiz escurecesse num valor que o terreno nunca produz (0,70 solto, por
 * exemplo), o olho lia um degrau na transição. `CONTATO` é o fundo do poço do
 * motor inteiro — nenhum vértice de espeleotema pode ficar abaixo dele.
 */
export const SPELEOTHEM_AO = Object.freeze({
    /**
     * Canto fechado: os três oclusores juntos (rocha-mãe + reentrância de anel).
     * É o fundo da escada do motor e o limite que nenhum vértice pode cruzar;
     * na geometria de hoje a raiz para em `RECESSO`, porque as faces enterradas
     * na rocha são descartadas antes de assar a cor.
     */
    CONTATO: 0.58,
    /** Raiz encostada na rocha-mãe (o plano de pedra conta dois degraus). */
    RECESSO: 0.72,
    /** Oclusão direcional: face que aponta para longe da rocha (baixo, na estalactite). */
    PASSO: 0.86,
    /** Superfície exposta, sem oclusão. */
    LIVRE: 1.0,
});

/** `ao = 0.58 + level * 0.14` — a fórmula do mesher, num lugar só. */
export function speleothemAO(level) {
    return 0.58 + Math.max(0, Math.min(3, level | 0)) * 0.14;
}

/**
 * A textura dos espeleotemas: células de 32 px num retângulo 4 × 2 (128 × 64).
 *
 * Power-of-two de propósito — é o que permite mipmap de verdade sem o Three
 * redimensionar por baixo (o atlas do mundo é 512 × 288 e paga esse custo).
 * Um único bake, sem `<canvas>` por instância. As três células que sobram
 * devolvem o mesmo desenho de `CORPO`: se alguma UV cair ali por engano, a
 * formação continua parecendo pedra em vez de ficar invisível.
 */
export const SPELEOTHEM_TEXTURE = Object.freeze({
    CELL: 32,
    COLUMNS: 4,
    ROWS: 2,
    get WIDTH() { return this.CELL * this.COLUMNS; },
    get HEIGHT() { return this.CELL * this.ROWS; },
});

/**
 * Retângulo UV da célula de um papel, com o mesmo contrato de `atlasUVInto` do
 * catálogo: o canvas é desenhado de cima para baixo e o Three usa `flipY`, então
 * a linha 0 ocupa a faixa de `v` mais alta. `padPx` afasta a amostragem da borda
 * da célula para não vazar desenho do vizinho.
 */
export function speleothemCellUV(role, padPx = 0, out = {}) {
    const { CELL, COLUMNS, ROWS } = SPELEOTHEM_TEXTURE;
    const index = Number.isFinite(role) ? Math.max(0, Math.min(COLUMNS * ROWS - 1, Math.floor(role))) : 0;
    const column = index % COLUMNS;
    const row = (index - column) / COLUMNS;
    const pad = Math.max(0, Math.min(CELL / 2 - 1, padPx));
    out.u0 = (column * CELL + pad) / (COLUMNS * CELL);
    out.v0 = ((ROWS - 1 - row) * CELL + pad) / (ROWS * CELL);
    out.uWidth = (CELL - 2 * pad) / (COLUMNS * CELL);
    out.vHeight = (CELL - 2 * pad) / (ROWS * CELL);
    return out;
}

/**
 * Regras de porte, vão livre e variação.
 *
 * Um objeto só (congelado) para o worker receber tudo numa linha de
 * `JSON.stringify` — o mesmo contrato de `CAVE_FEATURE_RULES`.
 *
 * - `tallMinHeadroom`: o porte colunar (1,35–1,75 bloco) só nasce em salão com
 *   pé-direito livre >= 6;
 * - `minClearance`: depois de colocadas as formações, o vão vertical entre as
 *   pontas continua >= 3 blocos, que é o que o jogador precisa para andar/pular;
 * - `heightJitter`/`widthJitter`: micro-variação determinística por instância,
 *   sem a qual um salão inteiro sai carimbado com o mesmo cone.
 *
 * Quantas células cada porte ocupa **não** está aqui: é propriedade do template
 * (`cells`), porque o número de células precisa ser função do porte — e só do
 * porte — para o render recuperar a formação exata olhando o mundo. A micro-
 * variação estica a malha dentro do vão que o gerador já descontou.
 */
export const SPELEOTHEM_RULES = Object.freeze({
    minHeadroom: 5,
    tallMinHeadroom: 6,
    minClearance: 3,
    heightJitter: 0.15,
    widthJitter: 0.05,
    density: 0.3,
    /** Chance de a estalagmite acompanhar o porte da estalactite (par de gotejo). */
    pairChance: 0.62,
});

// Caixa em dezesseis-avos no **espaço local** do espeleotema: `y = 0` é o plano
// de contato com a rocha-mãe e `y` cresce para longe dela. Para a estalagmite
// isso é o +Y do mundo; para a estalactite é o −Y (ela pende do teto). Quem
// converte é o módulo de render, num lugar só.
//
// `ENCAIXE` (meio dezesseis-avo) faz os anéis se sobreporem de propósito: sem
// ele, duas caixas terminavam no mesmo plano e as faces internas brigavam pelo
// mesmo pixel. É a folga das peças da cama (`world-bed.js`).
const ENCAIXE = 0.5;

function ring(x0, y0, x1, y1, role, z0 = x0, z1 = x1) {
    return Object.freeze({
        min: Object.freeze([x0 / 16, y0 / 16, z0 / 16]),
        max: Object.freeze([x1 / 16, (y1 + ENCAIXE) / 16, z1 / 16]),
        // O último anel não tem vizinho para encaixar: fecha no plano exato.
        role,
    });
}

/** O anel mais distante da rocha-mãe fecha no plano exato (sem encaixe). */
function tip(x0, y0, x1, y1, role, z0 = x0, z1 = x1) {
    return Object.freeze({
        min: Object.freeze([x0 / 16, y0 / 16, z0 / 16]),
        max: Object.freeze([x1 / 16, y1 / 16, z1 / 16]),
        role,
    });
}

const { RAIZ_PISO, RAIZ_TETO, FAIXA, CORPO, PINGO, COROA } = SPELEOTHEM_ROLE;

/**
 * Os seis templates estáticos: três portes de estalactite e três de
 * estalagmite. Um template = uma `BufferGeometry` mesclada = **um draw call**
 * por variante, com rotação Y discreta e micro-escala por instância.
 *
 * As larguras são deliberadamente irregulares (9 → 7 → 4,4 px, por exemplo): um
 * cone perfeito de degraus iguais lê como objeto modelado, não como deposição
 * mineral de milhares de anos.
 */
export const SPELEOTHEM_TEMPLATES = Object.freeze([
    // ---- Estalactites (pendem do teto; y local cresce para baixo) ----------
    // `height` é o ponto médio do porte; `minHeight`/`maxHeight` são a faixa que
    // a micro-variação pode percorrer: broto 0,45–0,65, média 0,85–1,15 e
    // alongada 1,35–1,75 bloco. A geometria é sempre a do ponto médio e a faixa
    // entra na escala Y da instância.
    Object.freeze({
        key: 'estalactite-broto', kind: 'stalactite', porte: 'broto',
        cells: 1, height: 8.8 / 16, minHeight: 0.45, maxHeight: 0.65, minHeadroom: SPELEOTHEM_RULES.minHeadroom,
        boxes: Object.freeze([
            ring(2.5, 0.0, 13.5, 2.2, RAIZ_TETO),
            ring(3.5, 1.8, 12.5, 3.8, FAIXA),
            ring(4.5, 3.4, 11.5, 5.6, FAIXA),
            ring(5.8, 5.2, 10.2, 7.2, CORPO),
            tip(7.0, 6.8, 9.0, 8.8, PINGO),
        ]),
    }),
    Object.freeze({
        key: 'estalactite-media', kind: 'stalactite', porte: 'media',
        cells: 1, height: 1.0, minHeight: 0.85, maxHeight: 1.15, minHeadroom: SPELEOTHEM_RULES.minHeadroom,
        boxes: Object.freeze([
            ring(2.0, 0.0, 14.0, 2.6, RAIZ_TETO),
            ring(3.0, 2.2, 13.0, 4.8, FAIXA),
            ring(3.8, 4.4, 12.6, 7.2, FAIXA),
            ring(5.0, 6.8, 11.4, 10.2, CORPO),
            ring(6.0, 9.8, 10.2, 13.2, CORPO),
            tip(7.0, 12.8, 9.0, 16.0, PINGO),
        ]),
    }),
    Object.freeze({
        key: 'estalactite-alongada', kind: 'stalactite', porte: 'alongada',
        cells: 2, height: 24.8 / 16, minHeight: 1.35, maxHeight: 1.75, minHeadroom: SPELEOTHEM_RULES.tallMinHeadroom,
        boxes: Object.freeze([
            ring(2.0, 0.0, 14.0, 2.6, RAIZ_TETO),
            ring(2.8, 2.2, 13.2, 5.4, FAIXA),
            ring(3.6, 5.0, 12.6, 9.2, FAIXA),
            ring(4.4, 8.8, 11.8, 13.4, FAIXA),
            ring(5.4, 13.0, 10.8, 17.6, CORPO),
            ring(6.2, 17.2, 10.0, 21.4, CORPO),
            tip(7.0, 21.0, 9.0, 24.8, PINGO),
        ]),
    }),
    // ---- Estalagmites (crescem do piso; y local cresce para cima) ----------
    Object.freeze({
        key: 'estalagmite-broto', kind: 'stalagmite', porte: 'broto',
        cells: 1, height: 8.8 / 16, minHeight: 0.45, maxHeight: 0.65, minHeadroom: SPELEOTHEM_RULES.minHeadroom,
        boxes: Object.freeze([
            ring(1.5, 0.0, 14.5, 1.8, RAIZ_PISO),
            ring(3.5, 1.4, 12.5, 4.4, FAIXA),
            ring(5.0, 4.0, 11.0, 6.8, CORPO),
            tip(5.8, 6.4, 10.2, 8.8, COROA),
        ]),
    }),
    Object.freeze({
        key: 'estalagmite-media', kind: 'stalagmite', porte: 'media',
        cells: 1, height: 1.0, minHeight: 0.85, maxHeight: 1.15, minHeadroom: SPELEOTHEM_RULES.minHeadroom,
        boxes: Object.freeze([
            ring(1.0, 0.0, 15.0, 2.2, RAIZ_PISO),
            ring(2.4, 1.8, 13.6, 4.4, FAIXA),
            ring(3.6, 4.0, 12.4, 8.4, FAIXA),
            ring(4.8, 8.0, 11.2, 12.6, CORPO),
            tip(5.6, 12.2, 10.4, 16.0, COROA),
        ]),
    }),
    Object.freeze({
        key: 'estalagmite-alongada', kind: 'stalagmite', porte: 'alongada',
        cells: 2, height: 24.8 / 16, minHeight: 1.35, maxHeight: 1.75, minHeadroom: SPELEOTHEM_RULES.tallMinHeadroom,
        boxes: Object.freeze([
            ring(1.0, 0.0, 15.0, 2.2, RAIZ_PISO),
            ring(2.2, 1.8, 13.8, 4.8, FAIXA),
            ring(3.4, 4.4, 12.6, 9.6, FAIXA),
            ring(4.4, 9.2, 11.6, 15.0, FAIXA),
            ring(5.4, 14.6, 10.6, 20.4, CORPO),
            tip(6.0, 20.0, 10.0, 24.8, COROA),
        ]),
    }),
]);

/** Os três portes na ordem em que a documentação os nomeia. */
export const SPELEOTHEM_PORTES = Object.freeze(['broto', 'media', 'alongada']);

/** Templates de uma família (`'stalactite'` ou `'stalagmite'`), na ordem de porte. */
export function speleothemTemplatesFor(kind) {
    return SPELEOTHEM_TEMPLATES.filter(template => template.kind === kind);
}

/**
 * Quantas células do mundo a formação ocupa.
 *
 * Broto e média ficam numa célula só (a malha pode avançar uma fração sobre o ar
 * de cima, que o gerador já descontou do vão). O porte colunar atravessa a célula
 * seguinte, que vira parte do **par**: quebrar qualquer uma das duas derruba a
 * formação inteira (o mesmo contrato da cama e da porta) e o save persiste as duas
 * edições.
 */
export function speleothemCellsFor(template) {
    return template?.cells ?? 1;
}

/**
 * Sorteio determinístico de uma formação: template, altura real, quadrante de
 * rotação e micro-escala.
 *
 * Só `hash2` com a seed das cavernas e as coordenadas de mundo — a mesma entrada
 * devolve sempre a mesma saída, na thread principal ou no worker, e nenhuma
 * instância vizinha sai gêmea da outra.
 *
 * `pairedIndex` (0..2) força o porte quando a formação faz par com a outra
 * metade da coluna de gotejo: estalactite e estalagmite alinhadas crescem com
 * portes parecidos, como na rocha real.
 */
export function speleothemRollAt(kind, wx, y, wz, seed, pairedIndex = null) {
    const templates = speleothemTemplatesFor(kind);
    const index = pairedIndex !== null
        ? Math.max(0, Math.min(templates.length - 1, pairedIndex | 0))
        : Math.min(templates.length - 1, Math.floor(hash2(wx, wz, seed + 41101) * templates.length));
    const template = templates[index];
    // Micro-variação: altura em ±15% (as faixas de porte do projeto), largura em
    // ±5%. A altura estica as faixas de calcita de propósito — anel mais grosso
    // ou mais fino é deposição, não defeito.
    const heightJitter = 1 + (hash2(wx * 3 - y, wz * 3 + y, seed + 41117) * 2 - 1)
        * SPELEOTHEM_RULES.heightJitter;
    const widthJitter = 1 + (hash2(wz, wx, seed + 41129) * 2 - 1) * SPELEOTHEM_RULES.widthJitter;
    // A faixa do porte é limite duro: a micro-variação estica o cone, mas nunca
    // tira a formação do porte que o gerador descontou do pé-direito.
    const height = Math.max(template.minHeight, Math.min(template.maxHeight, template.height * heightJitter));
    return {
        template,
        index,
        kind,
        height,
        cells: speleothemCellsFor(template),
        // Rotação Y discreta: 0°, 90°, 180° ou 270°. Manter os quatro ângulos
        // exatos preserva o alinhamento dos anéis com os eixos do voxel.
        quadrant: Math.floor(hash2(wx + y, wz - y, seed + 41143) * 4) % 4,
        // A escala Y é a altura sorteada sobre a altura do template: é o número
        // que a instância multiplica na geometria para chegar exatamente aqui.
        scale: Object.freeze([widthJitter, height / template.height, widthJitter]),
    };
}

/**
 * Maior porte que cabe num vão de `headroom` células.
 *
 * O sorteio por hash não sabe o tamanho do salão, então o gerador usa isto para
 * rebaixar o porte quando o colunar não cabe: a formação nasce menor em vez de a
 * coluna ficar vazia.
 */
export function speleothemMaxPorte(kind, headroom) {
    const templates = speleothemTemplatesFor(kind);
    for (let index = templates.length - 1; index >= 0; index--) {
        if (templates[index].minHeadroom <= headroom) return index;
    }
    return 0;
}

/** Porte sorteado pela seed, rebaixado até caber no vão livre. */
export function speleothemPorteIndex(kind, wx, y, wz, seed, headroom) {
    const templates = speleothemTemplatesFor(kind);
    const sorteado = Math.min(templates.length - 1, Math.floor(hash2(wx, wz, seed + 41101) * templates.length));
    return Math.min(sorteado, speleothemMaxPorte(kind, headroom));
}

/**
 * Reproduz o sorteio do gerador a partir do pé-direito da corrida de ar.
 *
 * É o **mesmo** código para os dois lados: o gerador (que decide o porte antes de
 * escrever as células), o render (que precisa recuperar o porte olhando o mundo
 * pronto) e os testes. `seed` é a seed das cavernas sem o deslocamento da
 * estalactite — ele é aplicado aqui dentro, então passar `seed + 7` de fora
 * duplicaria o deslocamento.
 *
 * `hasExtension` só importa no render: `null` (o padrão, usado pelo gerador) deixa
 * o porte sorteado valendo; `true`/`false` força o porte a concordar com as células
 * que o mundo já guarda — `true` vai ao colunar (o único de duas células) e `false`
 * fica num porte de uma célula. É o que impede a malha de discordar do mundo depois
 * de uma edição do jogador dentro da corrida.
 */
export function speleothemRollFromRun(kind, wx, y, wz, seed, headroom, { hasExtension = null } = {}) {
    const rules = SPELEOTHEM_RULES;
    const offset = kind === 'stalactite' ? 7 : 0;
    const querPiso = hash2(wx, wz, seed + 41031) < rules.density;
    const querTeto = hash2(wz, wx, seed + 41047) < rules.density;
    const sorteio = hash2(wx + wz, wx - wz, seed + 41157);
    const pareadas = querPiso && querTeto && sorteio < rules.pairChance;
    const porte = pareadas
        ? Math.min(Math.floor(sorteio * 3), speleothemMaxPorte(kind, headroom))
        : speleothemPorteIndex(kind, wx, y, wz, seed + offset, headroom);
    const porteFinal = hasExtension === null
        ? porte
        : (hasExtension ? Math.max(porte, 2) : Math.min(porte, 1));
    return speleothemRollAt(kind, wx, y, wz, seed + offset, porteFinal);
}

/**
 * Reconstrói a corrida de ar (piso e teto) em volta de uma célula decorada.
 *
 * O gerador decide o porte olhando o pé-direito da corrida; o render precisa do
 * **mesmo** número para escolher o mesmo template, e ele não viaja do worker —
 * só `chunk.data` viaja. Então a corrida é reconstituída aqui, com uma regra que
 * dá exatamente o intervalo que o gerador viu: célula livre é ar **ou** decoração
 * (as formações e os cogumelos são `solid: false` e nasceram dentro da corrida).
 *
 * `cellAt(y)` devolve o tipo do bloco naquela altura (ou um valor negativo fora
 * do mundo). É determinístico e não depende de ordem de geração.
 */
export function speleothemRunBounds(cellAt, y, ID, { floorLimit = 0, ceilLimit = 63, alsoFree = null } = {}) {
    const livre = (type) => type === 0 || isSpeleothemType(type, ID) || (alsoFree ? alsoFree(type) : false);
    let floorY = y;
    while (floorY - 1 >= floorLimit && livre(cellAt(floorY - 1))) floorY--;
    let ceilY = y;
    while (ceilY + 1 <= ceilLimit && livre(cellAt(ceilY + 1))) ceilY++;
    return { floorY, ceilY, headroom: ceilY - floorY + 1 };
}

/**
 * Peso de cada célula ocupada pela formação, proporcional à altura que está
 * dentro dela.
 *
 * O porte colunar (1,35–1,75 bloco) atravessa duas células: uma média simples
 * daria à metade de cima o mesmo voto que à de baixo, mesmo quando só 0,35 do
 * cone está lá. Ponderar pela altura é o que impede a luz de um voxel vizinho de
 * dominar uma formação que mal encosta nele.
 */
export function speleothemCellWeights(roll) {
    const cells = roll?.cells ?? 1;
    if (cells < 2) return [1];
    const height = Math.max(1e-6, roll.height);
    // Um bloco inteiro fica na célula base; o que passar de 1, na continuação.
    const dentro = Math.min(1, 1 / height);
    return [dentro, 1 - dentro];
}

/**
 * Amostra `skyLight` e `blockLight` nos voxels que a formação ocupa, com a
 * **mesma** transferência do mesher de chunks.
 *
 * Para cada célula ocupada, a luz é a média de canto no plano horizontal
 * (célula + dois lados + diagonal, pela `averageCornerLight` que o terreno usa,
 * divisor 60 = 4 amostras × 15) e as células são combinadas pelo peso de altura.
 * É o mesmo número que o mesher dá aos vértices da pedra vizinha, então os dois
 * lados da junção entram na curva `ao * (0,18 + céu * 0,82)` com o mesmo céu.
 *
 * `read(x, y, z)` devolve `{ sky, block, occlusion }` com luz em 0..15 e
 * `occlusion` no critério de `voxelOcclusionWeight`, ou `null` quando o chunk não
 * está carregado. Amostras indisponíveis **não** contam como zero (o que escureceria
 * a formação na divisa de chunk): a célula volta a votar no próprio valor.
 *
 * Sai em níveis 0..15 — a mesma escala dos arrays `skyLight`/`blockLight` —, que é
 * o que `packInstanceLight` espera.
 */
export function averageSpeleothemLight({ read, x, z, levels, weights = null }) {
    let sky = 0;
    let block = 0;
    // Matiz da luz artificial das células ocupadas (média ponderada): o
    // espeleotema ao lado de um cogumelo vermelho fica com a rocha manchada de
    // rubi; ao lado de um azul, de cobalto. Sem nenhuma cor, a força fica zero e
    // o caminho quente segue idêntico.
    let hueR = 0, hueG = 0, hueB = 0, hueW = 0;
    let total = 0;
    for (let i = 0; i < levels.length; i++) {
        const y = levels[i];
        const weight = weights?.[i] ?? 1;
        if (!(weight > 0)) continue;
        const center = read(x, y, z);
        if (!center) continue;
        // `tint` é opcional: quem lê pode devolver `{ r, g, b, strength }` em
        // 0..1, e a média usa a força como peso.
        const tint = center.tint;
        if (tint && tint.strength > 0) {
            const w = weight * tint.strength;
            hueR += tint.r * w; hueG += tint.g * w; hueB += tint.b * w; hueW += w;
        }
        // Cada amostra é consumida na hora, em escalares: o `read` do jogo reusa um
        // único objeto de trabalho, então nada aqui pode guardar referência a ele.
        // Amostra indisponível repete o centro em vez de votar zero — na divisa de
        // chunk o vizinho ainda não carregou, e zero afundaria a formação no escuro.
        const centerSky = center.sky;
        const centerBlock = center.block;
        const sideA = read(x + 1, y, z);
        const skyA = sideA ? sideA.sky : centerSky;
        const blockA = sideA ? sideA.block : centerBlock;
        const opaqueA = sideA ? sideA.occlusion === 1 : false;
        const sideB = read(x, y, z + 1);
        const skyB = sideB ? sideB.sky : centerSky;
        const blockB = sideB ? sideB.block : centerBlock;
        const opaqueB = sideB ? sideB.occlusion === 1 : false;
        const diagonal = read(x + 1, y, z + 1);
        // A diagonal só é descartada atrás de dois vizinhos opacos — regra do mesher.
        const skyD = diagonal ? diagonal.sky : centerSky;
        const blockD = diagonal ? diagonal.block : centerBlock;
        sky += weight * averageCornerLight(centerSky, skyA, skyB, skyD, opaqueA, opaqueB);
        block += weight * averageCornerLight(centerBlock, blockA, blockB, blockD, opaqueA, opaqueB);
        total += weight;
    }
    if (!total) return { sky: 0, block: 0 };
    // `averageCornerLight` já devolve 0..1 (divisor 60 = 4 amostras × 15); volta
    // para a escala dos arrays de luz. A matiz sai normalizada pelo pico (o mesmo
    // "nunca branco" do mesher) com a força média em 0..1.
    const result = { sky: (sky / total) * 15, block: (block / total) * 15 };
    if (hueW > 0) {
        const peak = Math.max(hueR, hueG, hueB) / hueW;
        result.hue = [hueR / hueW / peak, hueG / hueW / peak, hueB / hueW / peak];
        result.hueStrength = Math.min(1, hueW / total);
    }
    return result;
}

/**
 * Cor de instância que carrega a luz das células ocupadas, no mesmo contrato do
 * capim e do terreno: R = luz do céu / 15, G = luz de bloco / 15, B = 1. Os dois
 * primeiros saem **normalizados em 0..1**, que é a escala que a curva do shader
 * consome (`ao * (0,18 + R * 0,82)` — o `shade[0]` do mesher).
 *
 * Serve às decorações de caverna (espeleotemas e cogumelos) — por isso o nome
 * genérico — e aceita um vetor de saída para o jogo reusar um só array no lugar
 * de alocar a cada atualização de luz.
 *
 * Numa caverna sem nenhuma fonte (`skyLight = 0`, `blockLight = 0`) os dois canais
 * vão a zero e o shader fica em `ao * 0,18` — o exato piso escuro de uma face de
 * `STONE` sem oclusão. Nunca "acesa no escuro".
 */
export function packInstanceLight(skyLevel, blockLevel, out = [0, 0, 1], tint = null) {
    out[0] = Math.max(0, Math.min(15, skyLevel)) / 15;
    out[1] = Math.max(0, Math.min(15, blockLevel)) / 15;
    const strength = tint?.strength > 0 ? Math.min(1, tint.strength) : 0;
    let hueCode = 0.25;
    if (tint) hueCode = tint.b > tint.r * 1.25 ? 0.5 : tint.r > tint.b * 1.25 ? 0 : 0.25;
    out[2] = 1 - strength * (1 - hueCode);
    return out;
}

/**
 * Versão com **matiz**: além de céu/bloco, empacota a cor da luz artificial
 * (0..1 nos três canais) e a força dela, em cinco slots.
 *
 * O layout de três slots (R = céu, G = bloco, B = 1) é o contrato do capim e dos
 * espeleotemas; os cogumelos usam esta versão, que mantém os dois primeiros e
 * usa B para a **força** da cor (0 = quente puro). Assim um único atributo de
 * instância carrega nível e matiz sem outro buffer.
 */
export function packInstanceLightTinted(skyLevel, blockLevel, tint = null, out = [0, 0, 1]) {
    return packInstanceLight(skyLevel, blockLevel, out, tint);
}

/** Chave do lote instanciado: um draw call por template e por região de 4×4 chunks. */
export function speleothemBatchKey(template, batchX, batchZ) {
    return `speleo-${template.kind}-${template.porte}@${batchX},${batchZ}`;
}

/** O bloco é um espeleotema (base ou continuação do par)? */
export function isSpeleothemType(type, ID) {
    return type === ID.STALACTITE || type === ID.STALACTITE_TIP
        || type === ID.STALAGMITE || type === ID.STALAGMITE_TOP;
}

/** A célula é a **base** (a que encosta na rocha-mãe e gera a instância)? */
export function isSpeleothemBase(type, ID) {
    return type === ID.STALACTITE || type === ID.STALAGMITE;
}

/** A célula é a continuação do par (só existe junto da base)? */
export function isSpeleothemExtension(type, ID) {
    return type === ID.STALACTITE_TIP || type === ID.STALAGMITE_TOP;
}

/**
 * Direção (em Y) em que a formação cresce a partir da rocha-mãe.
 *
 * A estalagmite sobe do piso; a estalactite desce do teto. É o único lugar que
 * sabe disso — o par, o apoio e o render lêem todos daqui.
 */
export function speleothemGrowthDirection(type, ID) {
    if (type === ID.STALAGMITE || type === ID.STALAGMITE_TOP) return 1;
    if (type === ID.STALACTITE || type === ID.STALACTITE_TIP) return -1;
    return 0;
}

/**
 * A outra metade do par, ou `null` quando o bloco não é espeleotema.
 *
 * Da célula **base** a continuação fica na direção do crescimento; da continuação
 * a base fica na direção oposta. Usado na quebra — derrubar qualquer metade leva a
 * outra junto, o contrato da cama e da porta — e na validação de apoio.
 */
export function speleothemPartnerCell(type, x, y, z, ID) {
    if (!isSpeleothemType(type, ID)) return null;
    const direcao = speleothemGrowthDirection(type, ID);
    const base = isSpeleothemBase(type, ID);
    const partner = base
        ? (direcao > 0 ? ID.STALAGMITE_TOP : ID.STALACTITE_TIP)
        : (direcao > 0 ? ID.STALAGMITE : ID.STALACTITE);
    return { x, y: y + (base ? direcao : -direcao), z, partner };
}
