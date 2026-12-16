// Folha de sprites da rachadura de mineração.
//
// São `CRACK_STAGES` quadros de `CRACK_FRAME_PX` px lado a lado (320×32 no
// total — múltiplo exato do tile do atlas, potência de dois na altura), um por
// estágio de dano. A arte é toda procedural e determinística: `mulberry32` com
// seed fixa e `hash2` para o grão — nenhum sorteio do sistema entra aqui
// (GUIA-DE-ARTE §13.1). A mesma folha sai bit a bit igual no navegador, no
// teste e na ferramenta de inspeção.
//
// A ideia central é que a fratura é **uma rede só**, sorteada uma vez: cada
// amostra do esqueleto carrega o progresso em que nasce (`birth`), a largura e
// a profundidade. Um estágio é a rede vista no progresso `p = estágio / 9`, com
// as amostras aparecendo por uma janela curta (a ponta nova entra desvanecendo)
// e o sulco alargando no fim. Consequências que importam:
//
// - o estágio 5 **contém** o 4 inteiro — o dano cresce por extensão e
//   alargamento, nunca por um sorteio novo no lugar do anterior;
// - cada pixel só ganha tinta quando `p` avança, então a densidade é
//   monotônica e dá para testar sem decorar número;
// - os três primeiros estágios são trincas finas irradiando do impacto, os do
//   meio são o zigue-zague de clivagem rumo às bordas e os três últimos abrem
//   o sulco e trazem os bolsões de lasca no núcleo.
//
// Profundidade não é traço preto chapado: o sulco tem núcleo escuro
// semitransparente (sombra, não preto puro) e **dois** rebordos de 1 px — o
// claro no lado que pega luz (baixo/direita) e o escuro no lado oposto
// (cima/esquerda). É o par gravura/relevo do GUIA-DE-ARTE §5, invertido porque
// a rachadura é um sulco e não uma aresta erguida.
//
// O assado devolve bytes RGBA puros (`Uint8Array`) e fica em cache singleton;
// `getCrackTexture(THREE)` monta a `DataTexture` (origem inferior, como a
// máscara de areia) e `crackPixel`/`crackStageStats` leem os pixels para testes
// e para a ferramenta de inspeção. Quem quiser um canvas (a prévia) chama
// `createCrackCanvas`, que é o único ponto que toca no DOM.

import { clamp01, hash2, mulberry32, smoothstep } from '../../world-math.js';

/** Quadros da folha: um por estágio de dano. */
export const CRACK_STAGES = 10;
/** Lado de um quadro, em px — o mesmo passo do atlas de blocos (`TILE_PX`). */
export const CRACK_FRAME_PX = 32;
/** Largura da folha: 10 quadros de 32 px. */
export const CRACK_SHEET_WIDTH = CRACK_STAGES * CRACK_FRAME_PX;
/** Altura da folha: um quadro. */
export const CRACK_SHEET_HEIGHT = CRACK_FRAME_PX;
/** Seed fixa da rede. Trocar este número é trocar o desenho da fratura. */
export const CRACK_SEED = 77;

/**
 * Direção (x, y para cima) do lado do sulco que **pega luz**. A luz do jogo vem
 * de cima e da esquerda (GUIA-DE-ARTE §5), então num sulco o rebordo claro fica
 * embaixo/à direita e o rebordo em sombra em cima/à esquerda.
 */
const RIM_X = 0.6, RIM_Y = -0.8;

/**
 * Números de arte da fratura. Tudo o que os testes e a prévia medem vem daqui —
 * nada de constante decorada do outro lado (lição do CI do realce de seleção).
 */
export const CRACK_ART = Object.freeze({
    /** Núcleo do sulco: quase-preto azulado. Sombra, não preto fechado. */
    core: Object.freeze([22, 21, 27]),
    /** Reborde claro (lado de baixo/direita). Abaixo do teto de arte 245/255. */
    rim: Object.freeze([238, 231, 213]),
    /** Reborde em sombra (lado de cima/esquerda): fecha o volume do engaste. */
    shade: Object.freeze([24, 23, 29]),
    coreAlpha: 0.88,
    rimAlpha: 0.36,
    shadeAlpha: 0.20,
    /** Espessura do rebordo, em px — 1 px de relevo, como pede a tarefa. */
    rimWidthPx: 1.0,
    /** Meia-largura mínima do sulco: a trinca mais fina ainda é um pixel de núcleo. */
    minWidthPx: 0.24,
    /** Ramificações primárias que saem do ponto de impacto. */
    branches: 6,
    /** Fissuras finas e longas que abrem o desenho nos primeiros estágios. */
    hairlines: 3,
    /** Passo do esqueleto: amostras a cada 0,45 px (distância de ponto ≈ reta). */
    stepPx: 0.45,
    /** Amplitude do zigue-zague, em radianos: a linha oscila em volta do rumo. */
    zigzag: 0.30,
    zigzagSpread: 0.28,
    /** Passos por meia-onda do zigue-zague (0,55–1,05). */
    zigzagFreq: 0.55,
    zigzagFreqSpread: 0.5,
    /** Micro-ruído angular por passo: quebra a regularidade da onda. */
    jitter: 0.10,
    /** Chance de um kink: a clivagem muda de rumo de vez (no máximo 2 por ramo). */
    kinkChance: 0.045,
    kinkAmount: 0.9,
    kinkLimit: 2,
    /** Chance de um passo primário puxar um ramo secundário. */
    forkChance: 0.13,
    /** Chance de um ramo secundário puxar uma ramificação terciária. */
    twigChance: 0.05,
    forkLimit: 24,
    twigLimit: 9,
    /** Janela de aparição, em progresso: a ponta nova entra desvanecendo. */
    appearWindow: 0.10,
    /** Estreitamento global nos estágios iniciais (0–2 = trincas finas). */
    thinEarly: 0.50,
    /** Alargamento tardio (7–9 = rachaduras profundas e abertas). */
    widenLate: 0.5,
    widenLateStart: 0.62,
    /** Deslocamento máximo do impacto em px: a fratura nasce no centro do quadro. */
    impactJitterPx: 1.0,
    /** Faixa de margem (fração do quadro) onde a fratura afina e esmaece. */
    edgeTaper: 0.14,
    /** Fração da meia-largura que uma ponta conserva na linha da aresta. */
    edgeWidthMin: 0.34,
    /** Fração da profundidade (alfa) que uma ponta conserva na linha da aresta. */
    edgeDepthMin: 0.45,
    /** Alfa mínimo para contar uma ponta de aresta como visível (0..255). */
    edgeTipVisibleAlpha: 24,
    /** Pontas que encostam na aresta nascem a partir daqui — estágios 8–9. */
    edgeBirthMin: 0.86,
    edgeBirthSpread: 0.06,
    /** Bolsões e lascas escuras no núcleo: nascem tarde e fundos. */
    chips: 4,
    chipBirth: 0.64,
    chipSpalls: 4,
    /** Grão por pixel (fixo no quadro): tira o plástico do sulco sem virar ruído. */
    grainAmount: 0.07,
    /** Margem do quadro: a fratura para na aresta em vez de vazar para o vizinho. */
    borderPx: 0.35,
});

/**
 * Constrói a rede de fraturas de um quadro.
 *
 * Sai com `{ impact, samples, branches, reachedEdge }`, onde cada amostra é
 * `{ x, y, angle, birth, width, depth, generation }` no espaço do quadro
 * (`y` para cima, origem no canto inferior esquerdo — a origem da
 * `DataTexture`). `birth` é o progresso (0..1) em que a amostra começa a
 * aparecer; `width` é a **meia** largura do sulco em px; `depth` (0..1) manda
 * no escuro do núcleo e na força do rebordo.
 */
export function buildCrackNetwork(seed = CRACK_SEED) {
    const art = CRACK_ART;
    const rnd = mulberry32(seed);
    const size = CRACK_FRAME_PX;
    const limit = size - art.borderPx;
    // Impacto no centro do quadro, com desvio mínimo determinístico: os ramos
    // crescem equilibrados para cima, para baixo e para os lados — uma fratura
    // deslocada para o topo deixaria a metade de baixo morta e a de cima cortada.
    const impact = {
        x: size / 2 + (rnd() - 0.5) * 2 * art.impactJitterPx,
        y: size / 2 + (rnd() - 0.5) * 2 * art.impactJitterPx,
    };
    const samples = [];
    const branches = [];
    let reachedEdge = false;

    /**
     * Caminha um ramo em zigue-zague. `birth` é o nascimento da raiz e `grow` o
     * quanto do progresso o ramo gasta para chegar à ponta — é isso que faz a
     * fratura **avançar** de um estágio para o outro em vez de aparecer inteira.
     */
    function walk({ x, y, angle, length, birth, grow, widthRoot, widthTip, depthRoot, depthTip, generation }) {
        const steps = Math.max(2, Math.round(length / art.stepPx));
        // `start` marca onde as amostras deste ramo vivem em `samples`: é o que
        // deixa as gerações seguintes acharem os pais sem procurar no escuro.
        const branch = { generation, birth, grow, length, start: samples.length, count: 0, edge: false };
        // O zigue-zague é uma onda em volta do rumo, e não um passeio aleatório:
        // a deriva acumulada faria o ramo enrolar no centro e nenhuma fratura
        // chegaria à aresta do tile. A onda oscila, o kink ocasional muda o rumo
        // de vez, e o ramo anda quase em linha reta até o fim.
        const wobble = art.zigzag + rnd() * art.zigzagSpread;
        const frequency = art.zigzagFreq + rnd() * art.zigzagFreqSpread;
        let px = x, py = y, base = angle, a = angle, kinks = 0;
        for (let i = 0; i <= steps; i++) {
            if (px < art.borderPx || px > limit || py < art.borderPx || py > limit) {
                // A fratura bateu na aresta do tile: para ali, encostada nela.
                branch.edge = true;
                reachedEdge = true;
                break;
            }
            const t = i / steps;
            // Perto das quatro bordas a fratura afina e esmaece aos poucos: a
            // ponta que chega à linha do UV chega fina e suave, nunca um sulco
            // grosso guilhotinado no meio do traço.
            const fade = edgeFade(px, py);
            samples.push({
                x: px, y: py, angle: a,
                birth: birth + t * grow,
                width: (widthRoot + (widthTip - widthRoot) * t) * edgeWidthScale(fade),
                depth: (depthRoot + (depthTip - depthRoot) * t) * edgeDepthScale(fade),
                generation,
            });
            branch.count++;
            if (kinks < art.kinkLimit && rnd() < art.kinkChance) {
                base += (rnd() - 0.5) * art.kinkAmount;
                kinks++;
            } else rnd();
            a = base + Math.sin(i * frequency) * wobble + (rnd() - 0.5) * art.jitter;
            px += Math.cos(a) * art.stepPx;
            py += Math.sin(a) * art.stepPx;
        }
        if (branch.edge && branch.count > 1) {
            // A ponta que encosta na aresta nasce tarde (estágios 8–9): antes
            // disso a margem do quadro fica limpa. O atraso escala ao longo do
            // ramo — a raiz guarda o próprio nascimento, a ponta espera a vez —
            // então a ordem de nascimento dentro do ramo continua monotônica.
            const tip = samples[samples.length - 1];
            const alvo = art.edgeBirthMin + rnd() * art.edgeBirthSpread;
            if (tip.birth < alvo) {
                const delta = alvo - tip.birth;
                for (let i = branch.start; i < branch.start + branch.count; i++) {
                    const u = (i - branch.start) / (branch.count - 1);
                    samples[i].birth += delta * u;
                }
                branch.grow = tip.birth - branch.birth;
            }
        }
        branches.push(branch);
        return branch;
    }

    // ---- Ramificações primárias: o leque que sai do ponto de impacto --------
    const primaries = [];
    // Um giro global pequeno + passo exato entre ramos: o leque cobre os quatro
    // quadrantes sem perder o equilíbrio (o sorteio só tira a simetria de carimbo).
    const giro = (rnd() - 0.5) * (Math.PI / art.branches);
    for (let b = 0; b < art.branches; b++) {
        const angle = giro + (b / art.branches) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
        // Comprimento até 17 px: do centro (≈16) algumas alcançam a aresta.
        // Comprimento 11–19 px: do centro (≈16) boa parte alcança a aresta do
        // tile, que é o que os estágios 7–9 pedem.
        const length = 11 + rnd() * 8;
        const birth = b === 0 ? 0 : rnd() * 0.08;
        primaries.push(walk({
            x: impact.x, y: impact.y, angle, length, birth,
            grow: 0.42 + rnd() * 0.32,
            widthRoot: 1.10 + rnd() * 0.28, widthTip: 0.30,
            depthRoot: 1.0, depthTip: 0.45,
            generation: 0,
        }));
    }

    // ---- Fissuras finas: leitura delicada nos estágios 0–2 ------------------
    for (let h = 0; h < art.hairlines; h++) {
        walk({
            x: impact.x, y: impact.y,
            angle: rnd() * Math.PI * 2,
            length: 11 + rnd() * 6,
            birth: h === 0 ? 0 : rnd() * 0.14,
            grow: 0.34 + rnd() * 0.18,
            widthRoot: 0.34, widthTip: 0.20,
            depthRoot: 0.44, depthTip: 0.24,
            generation: 2,
        });
    }

    // ---- Secundárias (linhas de clivagem) e terciárias ----------------------
    let forks = 0, twigs = 0;
    const secondary = [];
    for (const branch of primaries) {
        for (let i = branch.start; i < branch.start + branch.count; i++) {
            if (forks >= art.forkLimit) break;
            const s = samples[i];
            if (rnd() >= art.forkChance) continue;
            const side = rnd() < 0.5 ? -1 : 1;
            const t = (i - branch.start) / Math.max(1, branch.count - 1);
            forks++;
            secondary.push(walk({
                x: s.x, y: s.y,
                angle: s.angle + side * (0.55 + rnd() * 0.75),
                length: (2.5 + rnd() * 4.5) * (1 - t * 0.45),
                birth: s.birth + 0.10 + rnd() * 0.14,
                grow: 0.16 + rnd() * 0.16,
                widthRoot: 0.60 + rnd() * 0.14, widthTip: 0.24,
                depthRoot: 0.74, depthTip: 0.34,
                generation: 1,
            }));
        }
    }
    for (const branch of secondary) {
        if (twigs >= art.twigLimit) break;
        for (let i = branch.start; i < branch.start + branch.count; i++) {
            if (twigs >= art.twigLimit) break;
            const s = samples[i];
            if (rnd() >= art.twigChance) continue;
            const side = rnd() < 0.5 ? -1 : 1;
            twigs++;
            walk({
                x: s.x, y: s.y,
                angle: s.angle + side * (0.7 + rnd() * 0.8),
                length: 1.6 + rnd() * 2.4,
                birth: s.birth + 0.12 + rnd() * 0.14,
                grow: 0.10 + rnd() * 0.10,
                widthRoot: 0.34, widthTip: 0.18,
                depthRoot: 0.5, depthTip: 0.26,
                generation: 2,
            });
        }
    }

    // ---- Bolsões e lascas escuras no núcleo (estágios 7–9) ------------------
    for (let c = 0; c < art.chips; c++) {
        const angle = rnd() * Math.PI * 2;
        const distance = rnd() * 3.4;
        const cx = impact.x + Math.cos(angle) * distance;
        const cy = impact.y + Math.sin(angle) * distance;
        const birth = art.chipBirth + rnd() * 0.20;
        const depth = 0.9 + rnd() * 0.1;
        // O bolsão é um punhado de amostras juntas, cada uma com a sua largura:
        // sai uma poça irregular, não um círculo carimbado.
        for (let k = 0; k < 5; k++) {
            const jitter = rnd() * Math.PI * 2;
            const reach = rnd() * 2.1;
            samples.push({
                x: clampInside(cx + Math.cos(jitter) * reach, limit),
                y: clampInside(cy + Math.sin(jitter) * reach, limit),
                angle: jitter,
                birth: birth + rnd() * 0.06,
                width: 1.15 + rnd() * 1.45,
                depth,
                generation: 3,
            });
        }
        for (let k = 0; k < art.chipSpalls; k++) {
            const jitter = rnd() * Math.PI * 2;
            const reach = 1.6 + rnd() * 3.2;
            samples.push({
                x: clampInside(cx + Math.cos(jitter) * reach, limit),
                y: clampInside(cy + Math.sin(jitter) * reach, limit),
                angle: jitter,
                birth: birth + 0.06 + rnd() * 0.16,
                width: 0.42 + rnd() * 0.34,
                depth: 0.66 + rnd() * 0.2,
                generation: 3,
            });
        }
    }

    return { impact, samples, branches, reachedEdge, seed };
}

function clampInside(value, limit) {
    return Math.max(CRACK_ART.borderPx, Math.min(limit, value));
}

/**
 * 1 fora da faixa de margem, caindo para 0 na linha da aresta do quadro.
 *
 * É por aqui que o corte reto morre: a fratura que caminha para a borda perde
 * espessura e profundidade nos últimos `edgeTaper` do tile, então o que toca a
 * linha do UV é uma ponta fina e esmaecida — e não um sulco grosso interrompido
 * no meio do traço, que é o que o olho lê como guilhotina.
 */
function edgeFade(x, y) {
    const size = CRACK_FRAME_PX;
    const band = size * CRACK_ART.edgeTaper;
    const d = Math.min(x, y, size - 1 - x, size - 1 - y) + 0.5;
    return smoothstep(0, band, d);
}

function edgeWidthScale(fade) {
    return CRACK_ART.edgeWidthMin + (1 - CRACK_ART.edgeWidthMin) * fade;
}

function edgeDepthScale(fade) {
    return CRACK_ART.edgeDepthMin + (1 - CRACK_ART.edgeDepthMin) * fade;
}

// Buffers reutilizados entre estágios: o assado inteiro não aloca por quadro.
let sheetData = null;
let sheetNetwork = null;
let sheetStats = null;
let sheetObject = null;

/**
 * Assa a folha inteira e devolve os bytes RGBA (`Uint8Array`, origem inferior).
 *
 * `stage` → progresso `p = stage / (CRACK_STAGES - 1)`. Para cada amostra ativa
 * o pixel acumula o **máximo** de três contribuições (núcleo, reborde claro,
 * reborde em sombra): como é um máximo e cada contribuição cresce com `p`, a
 * tinta de um pixel nunca diminui de um estágio para o seguinte.
 */
export function bakeCrackSheet(network = buildCrackNetwork(CRACK_SEED)) {
    const art = CRACK_ART;
    const size = CRACK_FRAME_PX;
    const area = size * size;
    const data = new Uint8Array(CRACK_SHEET_WIDTH * CRACK_SHEET_HEIGHT * 4);
    const coreField = new Float32Array(area);
    const rimField = new Float32Array(area);
    const shadeField = new Float32Array(area);
    const depthField = new Float32Array(area);
    const grain = new Float32Array(area);
    for (let i = 0; i < area; i++) {
        const x = i % size, y = (i / size) | 0;
        // Grão fixo por pixel (não varia com o estágio: variaria a monotonia).
        grain[i] = (hash2(x, y, CRACK_SEED + 911) - 0.5) * 2 * art.grainAmount;
    }

    for (let stage = 0; stage < CRACK_STAGES; stage++) {
        coreField.fill(0); rimField.fill(0); shadeField.fill(0); depthField.fill(0);
        const p = CRACK_STAGES > 1 ? stage / (CRACK_STAGES - 1) : 1;
        const thin = art.thinEarly + (1 - art.thinEarly) * p;
        const widen = 1 + art.widenLate * smoothstep(art.widenLateStart, 1, p);
        for (const s of network.samples) {
            const appear = smoothstep(s.birth - art.appearWindow * 0.75, s.birth + art.appearWindow * 0.25, p);
            if (appear <= 0.002) continue;
            const w = Math.max(art.minWidthPx, s.width * thin * widen * (0.6 + 0.4 * appear));
            const depth = s.depth * (0.35 + 0.65 * appear);
            const reach = w + art.rimWidthPx + 0.9;
            const xi = Math.round(s.x), yi = Math.round(s.y);
            const radius = Math.ceil(reach);
            const rimInner = w * 0.95, rimOuter = rimInner + art.rimWidthPx;
            for (let dy = -radius; dy <= radius; dy++) {
                const y = yi + dy;
                if (y < 0 || y >= size) continue;
                for (let dx = -radius; dx <= radius; dx++) {
                    const x = xi + dx;
                    if (x < 0 || x >= size) continue;
                    const ex = x + 0.5 - s.x, ey = y + 0.5 - s.y;
                    const d = Math.sqrt(ex * ex + ey * ey);
                    if (d > reach) continue;
                    const i = y * size + x;
                    const groove = 1 - smoothstep(w * 0.42, w * 1.02, d);
                    if (groove > coreField[i]) {
                        coreField[i] = groove;
                        const weighted = depth * groove;
                        if (weighted > depthField[i]) depthField[i] = weighted;
                    }
                    const band = smoothstep(rimInner - 0.45, rimInner + 0.35, d)
                        * (1 - smoothstep(rimOuter - 0.25, rimOuter + 0.55, d));
                    if (band <= 0.003) continue;
                    const facing = d > 1e-4 ? (ex * RIM_X + ey * RIM_Y) / d : 0;
                    if (facing > 0) {
                        const value = band * facing ** 1.35 * depth;
                        if (value > rimField[i]) rimField[i] = value;
                    } else {
                        const value = band * (-facing) ** 1.1 * depth * 0.85;
                        if (value > shadeField[i]) shadeField[i] = value;
                    }
                }
            }
        }

        const offsetX = stage * size;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const i = y * size + x;
                const grainAt = grain[i];
                const alphaCore = clamp01(coreField[i] * (art.coreAlpha + grainAt) * (0.34 + 0.66 * depthField[i]));
                const alphaRim = clamp01(rimField[i] * (art.rimAlpha + grainAt * 0.5));
                const alphaShade = clamp01(shadeField[i] * art.shadeAlpha);
                // Composição "por cima": sombra de engaste, reborde claro, núcleo.
                let outA = alphaShade;
                let outR = art.shade[0] * alphaShade;
                let outG = art.shade[1] * alphaShade;
                let outB = art.shade[2] * alphaShade;
                let keep = 1 - alphaRim;
                outR = art.rim[0] * alphaRim + outR * keep;
                outG = art.rim[1] * alphaRim + outG * keep;
                outB = art.rim[2] * alphaRim + outB * keep;
                outA = alphaRim + outA * keep;
                keep = 1 - alphaCore;
                outR = art.core[0] * alphaCore + outR * keep;
                outG = art.core[1] * alphaCore + outG * keep;
                outB = art.core[2] * alphaCore + outB * keep;
                outA = alphaCore + outA * keep;
                const o = (y * CRACK_SHEET_WIDTH + offsetX + x) * 4;
                const antes = o - CRACK_FRAME_PX * 4; // mesmo pixel, estágio anterior
                // Contrato de acumulação: dano não regride. Quando o sulco
                // alarga e engole um pixel que o rebordo iluminava, a composição
                // perde uma fração invisível de alfa — o estágio herda o máximo
                // já visto no pixel para a tinta nunca diminuir de um quadro
                // para o seguinte.
                if (outA <= 0.002) {
                    const herdado = stage > 0 ? data[antes + 3] : 0;
                    if (herdado === 0) { data[o + 3] = 0; continue; }
                    data[o] = data[antes];
                    data[o + 1] = data[antes + 1];
                    data[o + 2] = data[antes + 2];
                    data[o + 3] = herdado;
                    continue;
                }
                let alpha = Math.round(clamp01(outA) * 255);
                if (stage > 0 && alpha < data[antes + 3]) alpha = data[antes + 3];
                data[o] = Math.round(outR / outA);
                data[o + 1] = Math.round(outG / outA);
                data[o + 2] = Math.round(outB / outA);
                data[o + 3] = alpha;
            }
        }
    }
    return data;
}

/**
 * A folha assada, em cache singleton: `{ width, height, frame, stages, data,
 * network }`. Assar custa alguns milissegundos e acontece **uma** vez por
 * sessão — o jogo, os testes e a prévia leem todos daqui.
 */
export function crackSheet() {
    // Singleton de verdade: o mesmo objeto volta sempre, para ninguém guardar
    // uma cópia da folha por acidente.
    if (!sheetObject) {
        sheetNetwork = buildCrackNetwork(CRACK_SEED);
        sheetData = bakeCrackSheet(sheetNetwork);
        sheetObject = Object.freeze({
            width: CRACK_SHEET_WIDTH,
            height: CRACK_SHEET_HEIGHT,
            frame: CRACK_FRAME_PX,
            stages: CRACK_STAGES,
            seed: CRACK_SEED,
            data: sheetData,
            network: sheetNetwork,
        });
    }
    return sheetObject;
}

/** RGBA (0..255) de um pixel de um estágio. `y` conta de baixo para cima. */
export function crackPixel(stage, x, y) {
    const sheet = crackSheet();
    const s = Math.max(0, Math.min(sheet.stages - 1, stage | 0));
    const u = ((x % sheet.frame) + sheet.frame) % sheet.frame;
    const v = ((y % sheet.frame) + sheet.frame) % sheet.frame;
    const o = (v * sheet.width + s * sheet.frame + u) * 4;
    return [sheet.data[o], sheet.data[o + 1], sheet.data[o + 2], sheet.data[o + 3]];
}

/**
 * Medidas de um estágio, para teste e para a prévia.
 *
 * - `ink`: pixels com tinta (alfa > 8) — a densidade da fratura;
 * - `coreInk`: pixels escuros (o sulco em si);
 * - `rimInk`: pixels claros (o reborde de 1 px que dá o relevo);
 * - `alphaSum`/`meanAlpha`: quanta tinta há no quadro inteiro;
 * - `edgeInk`: tinta encostada na borda do quadro (a fratura atingiu a aresta);
 * - `darkest`/`brightest`: extremos de luminância, para conferir o teto de arte.
 */
export function crackStageStats(stage) {
    const sheet = crackSheet();
    const s = Math.max(0, Math.min(sheet.stages - 1, stage | 0));
    let ink = 0, coreInk = 0, rimInk = 0, alphaSum = 0, edgeInk = 0, edgeBandInk = 0;
    let edgeLineInk = 0;
    let edgeLineMaxAlpha = 0;
    let darkest = 255, brightest = 0;
    // "Corte grosso" é núcleo escuro encostado na linha da aresta: marco esses
    // pixels e meço a corrida contígua mais longa em cada um dos quatro lados.
    const grosso = new Uint8Array(sheet.frame * sheet.frame);
    const band = Math.max(1, Math.round(sheet.frame * CRACK_ART.edgeTaper));
    for (let y = 0; y < sheet.frame; y++) {
        for (let x = 0; x < sheet.frame; x++) {
            const o = (y * sheet.width + s * sheet.frame + x) * 4;
            const alpha = sheet.data[o + 3];
            if (alpha <= 8) continue;
            const luminance = (sheet.data[o] * 299 + sheet.data[o + 1] * 587 + sheet.data[o + 2] * 114) / 1000;
            ink++;
            alphaSum += alpha;
            if (luminance > 150) rimInk++;
            else coreInk++;
            darkest = Math.min(darkest, luminance);
            brightest = Math.max(brightest, luminance);
            const dEdge = Math.min(x, y, sheet.frame - 1 - x, sheet.frame - 1 - y);
            if (dEdge < band) edgeBandInk++;
            if (dEdge === 0) {
                edgeInk++;
                edgeLineMaxAlpha = Math.max(edgeLineMaxAlpha, alpha);
                if (alpha >= CRACK_ART.edgeTipVisibleAlpha) edgeLineInk++;
                if (luminance < 120 && alpha > 40) grosso[y * sheet.frame + x] = 1;
            }
        }
    }
    let edgeLineMaxRun = 0;
    const corrida = (pegar) => {
        let run = 0;
        for (let i = 0; i < sheet.frame; i++) {
            run = pegar(i) ? run + 1 : 0;
            edgeLineMaxRun = Math.max(edgeLineMaxRun, run);
        }
    };
    const f = sheet.frame - 1;
    corrida(x => grosso[x] === 1);                 // lado y = 0
    corrida(x => grosso[f * sheet.frame + x] === 1); // lado y = frame-1
    corrida(y => grosso[y * sheet.frame] === 1);     // lado x = 0
    corrida(y => grosso[y * sheet.frame + f] === 1); // lado x = frame-1
    const area = sheet.frame * sheet.frame;
    return {
        stage: s, ink, coreInk, rimInk, edgeInk, edgeBandInk, edgeLineInk, alphaSum,
        edgeLineMaxAlpha, edgeLineMaxRun,
        meanAlpha: alphaSum / area,
        coverage: ink / area,
        darkest, brightest,
    };
}

/** As medidas dos dez estágios, na ordem (o que os testes comparam). */
export function crackStageStatsAll() {
    sheetStats ??= Array.from({ length: CRACK_STAGES }, (_, stage) => crackStageStats(stage));
    return sheetStats;
}

/**
 * A textura da folha, em cache por instância do THREE (o mesmo padrão da
 * máscara de areia). `DataTexture` com `flipY = false`: a linha 0 dos bytes é o
 * `v = 0`, que é o que o assado já presume.
 */
const crackTextures = new WeakMap();
export function getCrackTexture(THREE) {
    if (crackTextures.has(THREE)) return crackTextures.get(THREE);
    const sheet = crackSheet();
    const texture = new THREE.DataTexture(sheet.data, sheet.width, sheet.height, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.generateMipmaps = false;
    texture.flipY = false;
    texture.needsUpdate = true;
    crackTextures.set(THREE, texture);
    return texture;
}

/**
 * A folha num canvas (só a prévia e ferramentas usam; o jogo fica na
 * `DataTexture`). O desenho sai como se vê no mundo: linha 0 dos bytes embaixo.
 */
export function createCrackCanvas() {
    const sheet = crackSheet();
    const canvas = document.createElement('canvas');
    canvas.width = sheet.width;
    canvas.height = sheet.height;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(sheet.width, sheet.height);
    for (let y = 0; y < sheet.height; y++) {
        const sourceRow = sheet.height - 1 - y;
        image.data.set(
            sheet.data.subarray(sourceRow * sheet.width * 4, (sourceRow + 1) * sheet.width * 4),
            y * sheet.width * 4,
        );
    }
    ctx.putImageData(image, 0, 0);
    return { canvas, ...sheet };
}
