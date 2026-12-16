// Raio físico 3D ancorado no mundo (Parte 1.3).
//
// Até aqui o relâmpago era um **template de céu**: uma forma normalizada
// (`createBoltShape`) colada na câmera e girada pelo azimute, desenhada em
// `LineSegments` sem espessura. Ao caminhar, ela acompanhava o jogador — não
// estava no mundo. Nada no terreno era atingido.
//
// Este módulo troca o eixo: o raio passa a ter **coordenadas absolutas**. Um
// raio nasce de uma coluna real do mapa, desce até o bloco atingido e volta como
// uma lista de segmentos 3D que o renderizador transforma em prismas.
//
// Tudo aqui é **puro** — sem DOM, sem Three.js, sem relógio. O sorteio entra por
// `random` (o `mulberry32` do mundo), então dois mundos com a mesma semente veem
// os mesmos raios e o teste sabe o que esperar.

import { mulberry32 } from '../../world-math.js';
import { RAIN_SURFACE_NONE, RAIN_SURFACE_SOLID, RAIN_SURFACE_WATER, readRainCeiling } from './world-rain.js';
import { ID } from './world-catalog.js';

// ---------------------------------------------------------------------------
// Geometria
// ---------------------------------------------------------------------------

/** Quantos segmentos o tronco tem, e quantos galhos saem dele. */
export const BOLT_TRUNK_MIN = 6;
export const BOLT_TRUNK_MAX = 9;
export const BOLT_BRANCH_MIN = 1;
export const BOLT_BRANCH_MAX = 3;

/** Altura do raio acima do impacto: começa na nuvem, não no infinito. */
export const BOLT_TOP_MIN = 56;
export const BOLT_TOP_MAX = 84;

/** Deslocamento horizontal por junta do zigue-zague, em blocos. */
export const BOLT_STEP_MIN = 0.6;
export const BOLT_STEP_MAX = 2.4;

/**
 * Quantos segmentos cabem no buffer do renderizador.
 *
 * O pior caso é contado, não chutado: o tronco tem no máximo `BOLT_TRUNK_MAX`
 * segmentos e cada galho no máximo 3 — 9 + 3·3 = 18. O buffer pré-alocado usa
 * este número, e a geração **para** nele em vez de crescer: um raio maior que o
 * buffer seria um `Float32Array` novo por relâmpago, que é exatamente o que a
 * regra de zero alocação proíbe.
 */
export const BOLT_MAX_SEGMENTS = BOLT_TRUNK_MAX + BOLT_BRANCH_MAX * 3;

/** Segunda camada (aura): o quanto ela é mais larga que o núcleo. */
export const BOLT_CORE_MIN_WIDTH = 0.16;
export const BOLT_CORE_MAX_WIDTH = 0.24;
export const BOLT_GLOW_MIN_WIDTH = 0.42;
export const BOLT_GLOW_MAX_WIDTH = 0.65;

/**
 * Gera os segmentos de um raio a partir da coluna atingida.
 *
 * O raio **desce**: a base fica exatamente no topo do bloco atingido e o topo
 * sobe até a nuvem. Cada junta desloca o caminho em XZ e o zigue-zague
 * **afina** perto do chão — o canal ionizado se estreita e se organiza conforme
 * chega ao solo, e visualmente é o que dá a ponta nítida em vez de um tubo
 * grosso batendo na terra.
 *
 * Devolve um objeto **pré-alocado** (`out`), nunca um novo: o chamador passa o
 * seu e recebe de volta o mesmo, com `count` dizendo quantos segmentos valem.
 *
 * ```js
 * const bolt = createBoltGeometry();
 * const ok = buildBoltGeometry(bolt, x, y, z, random);
 * // bolt.ax[i], .ay[i], .az[i] ... bolt.bx[i] ... e bolt.width[i]
 * ```
 */
export function createBoltGeometry() {
    return {
        count: 0,
        // Pontas: A é a de cima (nuvem) e B a de baixo (chão), para o
        // renderizador saber de que lado vem o afinamento.
        ax: new Float32Array(BOLT_MAX_SEGMENTS),
        ay: new Float32Array(BOLT_MAX_SEGMENTS),
        az: new Float32Array(BOLT_MAX_SEGMENTS),
        bx: new Float32Array(BOLT_MAX_SEGMENTS),
        by: new Float32Array(BOLT_MAX_SEGMENTS),
        bz: new Float32Array(BOLT_MAX_SEGMENTS),
        // Largura relativa do segmento (1 na base, menor em cima): o núcleo e a
        // aura multiplicam as suas faixas por ela.
        width: new Float32Array(BOLT_MAX_SEGMENTS),
        // `1` tronco, `0` galho — o galho é mais fino e mais fraco.
        trunk: new Uint8Array(BOLT_MAX_SEGMENTS),
        topY: 0,
        baseX: 0,
        baseY: 0,
        baseZ: 0,
    };
}

/**
 * Preenche `out` com o raio que atinge `(x, y, z)`.
 *
 * `y` é o **topo** do bloco atingido (já somado), e a base do raio nasce em
 * `y + 0.5` no eixo XZ — o centro da coluna. Isso importa: um raio que nasce na
 * borda do bloco parece cair na esquina, e o jogador lê isso como erro.
 */
export function buildBoltGeometry(out, x, y, z, random) {
    out.count = 0;
    out.baseX = x + 0.5;
    out.baseY = y + 0.5;
    out.baseZ = z + 0.5;

    const trunkSegments = BOLT_TRUNK_MIN +
        Math.floor(random() * (BOLT_TRUNK_MAX - BOLT_TRUNK_MIN + 1));
    const topHeight = BOLT_TOP_MIN + random() * (BOLT_TOP_MAX - BOLT_TOP_MIN);
    const topY = out.baseY + topHeight;
    out.topY = topY;

    // O caminho é montado de baixo para cima (o raio "sobe" para as nuvens) e
    // guardado num anel temporário local — este é o único ponto que aloca, e é
    // uma vez por relâmpago, não por quadro.
    // `BOLT_TRUNK_MAX + 1` pontos cabem em `BOLT_MAX_SEGMENTS` segmentos.
    const px = new Float32Array(BOLT_TRUNK_MAX + 1);
    const py = new Float32Array(BOLT_TRUNK_MAX + 1);
    const pz = new Float32Array(BOLT_TRUNK_MAX + 1);
    px[0] = out.baseX;
    py[0] = out.baseY;
    pz[0] = out.baseZ;
    let cx = out.baseX;
    let cz = out.baseZ;
    for (let i = 1; i <= trunkSegments; i++) {
        const t = i / trunkSegments;
        // Afina a abertura perto do chão: em `t = 0` (base) o passo é metade do
        // máximo; lá em cima o raio abre.
        const spread = BOLT_STEP_MIN + (BOLT_STEP_MAX - BOLT_STEP_MIN) * t;
        cx += (random() * 2 - 1) * spread;
        cz += (random() * 2 - 1) * spread;
        px[i] = cx;
        py[i] = out.baseY + topHeight * t;
        pz[i] = cz;
    }

    // Tronco: cada par consecutivo vira um segmento. A largura vai de 1 na base
    // a 0,55 em cima — o raio é mais "cheio" onde toca a terra.
    for (let i = 0; i < trunkSegments && out.count < BOLT_MAX_SEGMENTS; i++) {
        const j = out.count++;
        out.ax[j] = px[i + 1];
        out.ay[j] = py[i + 1];
        out.az[j] = pz[i + 1];
        out.bx[j] = px[i];
        out.by[j] = py[i];
        out.bz[j] = pz[i];
        out.width[j] = 1 - 0.45 * ((i + 1) / trunkSegments);
        out.trunk[j] = 1;
    }

    // Galhos: saem de um ponto do tronco e descem na diagonal, sumindo no ar
    // (não tocam o chão — é o que os separa visualmente de um segundo raio).
    const branchCount = BOLT_BRANCH_MIN +
        Math.floor(random() * (BOLT_BRANCH_MAX - BOLT_BRANCH_MIN + 1));
    for (let b = 0; b < branchCount; b++) {
        // Sai da metade de cima do tronco: um galho que nasce perto do chão
        // parece um erro de desenho, não um ramo.
        const start = Math.floor(trunkSegments * (0.45 + random() * 0.4));
        let bx = px[start];
        let by = py[start];
        let bz = pz[start];
        const steps = 1 + Math.floor(random() * 3);
        const reach = (BOLT_STEP_MIN + random() * (BOLT_STEP_MAX - BOLT_STEP_MIN)) * 1.4;
        for (let s = 0; s < steps && out.count < BOLT_MAX_SEGMENTS; s++) {
            const nx = bx + (random() * 2 - 1) * reach;
            // Desce na diagonal: sempre para baixo, sempre para o lado.
            const ny = by - (0.35 + random() * 0.85) * reach;
            const nz = bz + (random() * 2 - 1) * reach;
            const j = out.count++;
            out.ax[j] = bx;
            out.ay[j] = by;
            out.az[j] = bz;
            out.bx[j] = nx;
            out.by[j] = ny;
            out.bz[j] = nz;
            out.width[j] = 0.38 * (1 - s / (steps + 1));
            out.trunk[j] = 0;
            bx = nx; by = ny; bz = nz;
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Pulso (piscada em pulsos discretos)
// ---------------------------------------------------------------------------

/** Quantos pulsos o raio dá e quanto tempo cada apagão dura. */
export const BOLT_PULSES_MIN = 3;
export const BOLT_PULSES_MAX = 4;
/**
 * Apagão entre dois pulsos, em segundos.
 *
 * O apagão é **curto** (um piscar de olho) e o pulso aceso é longo: é assim que
 * o olho lê "relâmpago" e não "lâmpada piscando". Antes de 1.3.1 os dois spans
 * eram iguais e o apagão saía com 50 ms, acima do pedido de 25–45 ms.
 */
export const BOLT_DARK_MIN = 0.025;
export const BOLT_DARK_MAX = 0.045;
/** Janela total do raio: acesos + apagões cabem aqui dentro. */
export const BOLT_PULSE_SECONDS_MIN = 0.4;
export const BOLT_PULSE_SECONDS_MAX = 0.5;

/** Deslocamento lateral entre pulsos (o "tremor" do canal), em blocos. */
export const BOLT_PULSE_JITTER = 0.18;

/**
 * O raio pisca em pulsos discretos, não em fade.
 *
 * Um fade contínuo lê como "brilho de lâmpada"; o raio de verdade acende e
 * apaga em saltos, porque o canal ionizado rearma aos trancos. `1` no pleno, `0`
 * no apagão. Cada pulso também desloca o raio um pouco de lado
 * ([[BOLT_PULSE_JITTER]]) — sem isso, uma sequência de pulsos é só a mesma
 * imagem piscando, e o olho lê repetição.
 *
 * Devolve `{ on, shift }`: `on` para a opacidade, `shift` para a posição lateral
 * (em blocos, a aplicar em X e Z) — zero durante a piscada ligada, para o raio
 * não sair do lugar justo quando está visível.
 */
export function boltPulseAt(pulse, elapsed) {
    const t = Number(elapsed);
    if (!Number.isFinite(t) || t < 0) return setPulse(pulse, 0, 0);
    // Os spans são **assimétricos**: o apagão tem duração fixa (curta) e os
    // pulsos acesos dividem o resto da janela. Assim o total respeita
    // `duration` e o apagão fica dentro de 25–45 ms qualquer que seja o número
    // de pulsos.
    const dark = Math.min(BOLT_DARK_MAX, Math.max(BOLT_DARK_MIN, pulse.dark || BOLT_DARK_MIN));
    const acesos = Math.max(1, pulse.count);
    const apagoes = acesos - 1;
    const spanAceso = (pulse.duration - apagoes * dark) / acesos;
    // Cada ciclo é aceso + apagão; o último pulso não tem apagão depois.
    const ciclo = spanAceso + dark;
    const index = Math.floor(t / ciclo);
    const dentro = t - index * ciclo;
    let on;
    if (index >= acesos) on = 0;
    else on = dentro < spanAceso ? 1 : 0;
    // O deslocamento troca a cada **par** de (aceso, apagado): o raio muda de
    // lugar enquanto está apagado, então o salto some.
    const shift = on ? 0 : (1 + Math.floor(index / 2)) * BOLT_PULSE_JITTER * pulse.sign;
    return setPulse(pulse, on, shift);
}

function setPulse(pulse, on, shift) {
    pulse.on = on;
    pulse.shift = shift;
    return pulse;
}

/** Estado do pulso, pré-alocado. */
export function createBoltPulse() {
    return { on: 0, shift: 0, count: 3, duration: 0.45, dark: 0.035, sign: 1 };
}

/**
 * Contador de raios para o sentido do deslocamento lateral.
 *
 * A alternância **tem de ser global**, não por instância. Este é o mesmo erro
 * que o tremor de câmera já teve: duas instâncias criadas juntas nascem com o
 * mesmo sinal e deslocam para o mesmo lado, que é exatamente a repetição que o
 * olho percebe. O contador é de módulo; o estado de cada raio só recebe o
 * resultado.
 */
let boltStrikes = 0;

/** Sorteia a piscada de um raio novo. */
export function startBoltPulse(pulse, random) {
    pulse.count = BOLT_PULSES_MIN + Math.floor(random() * (BOLT_PULSES_MAX - BOLT_PULSES_MIN + 1));
    pulse.duration = BOLT_PULSE_SECONDS_MIN +
        random() * (BOLT_PULSE_SECONDS_MAX - BOLT_PULSE_SECONDS_MIN);
    pulse.dark = BOLT_DARK_MIN + random() * (BOLT_DARK_MAX - BOLT_DARK_MIN);
    // O sinal alterna por raio: dois raios seguidos não deslocam para o mesmo
    // lado, o que denunciaria a repetição tanto quanto não deslocar.
    boltStrikes = (boltStrikes + 1) % 2;
    pulse.sign = boltStrikes === 0 ? -1 : 1;
    pulse.on = 0;
    pulse.shift = 0;
    return pulse;
}

// ---------------------------------------------------------------------------
// Seleção do ponto de impacto
// ---------------------------------------------------------------------------

/** Faixa horizontal de um raio natural em volta do jogador, em blocos. */
export const STRIKE_RADIUS_MIN = 12;
export const STRIKE_RADIUS_MAX = 68;

/**
 * Buffer de segurança: raio natural nunca cai mais perto que isto do jogador.
 *
 * Não é só equilíbrio de jogo — um raio a 3 blocos seria um dano (ou um susto)
 * sem aviso nem defesa. O buffer é **horizontal**, medido em XZ.
 */
export const STRIKE_SAFE_RADIUS = 9;

/** Quantas colunas candidatas são avaliadas por raio. */
export const STRIKE_CANDIDATES = 7;

/** Pontuação extra para copa de árvore, e quantos blocos de copa o raio come. */
export const STRIKE_TREE_BONUS = 4;

const TREE_BLOCKS = Object.freeze(new Set([ID.LEAVES, ID.LOG]));

/**
 * O bloco é um alvo preferencial (copa/tronco de árvore)?
 *
 * Exportado porque o teste pergunta por ele diretamente, e porque a regra é
 * uma só — não duas cópias que divergem.
 */
export function isTreeBlock(type) {
    return TREE_BLOCKS.has(type);
}

const scratchKinds = new Int8Array(1);

/**
 * O bloco atingido é sólido ou água?
 *
 * `readRainCeiling` já devolveu essa informação na seleção natural, mas o
 * disparo manual (`/raio`) vai direto na coluna mirada e precisa perguntar.
 * Reaproveita o mesmo `scratchKinds` de módulo — uma chamada por raio, sem
 * alocar.
 */
export function readSurfaceKind(world, x, y, z) {
    if (!world || typeof world.getBlock !== 'function') return RAIN_SURFACE_NONE;
    const type = world.getBlock(x, y, z);
    if (type === ID.WATER || type === ID.WATER_FALL ||
        (type >= ID.WATER_FLOW_1 && type <= ID.WATER_FLOW_7)) return RAIN_SURFACE_WATER;
    return type ? RAIN_SURFACE_SOLID : RAIN_SURFACE_NONE;
}

/**
 * Escolhe a coluna que o raio atinge.
 *
 * Sorteia `STRIKE_CANDIDATES` colunas na coroa entre [[STRIKE_RADIUS_MIN]] e
 * [[STRIKE_RADIUS_MAX]] e fica com a **mais alta exposta ao céu** — com um bônus
 * para copa de árvore, porque um raio procura o ponto mais alto e mais condutor.
 * Coluna coberta (telhado, caverna) é descartada: `readRainCeiling` devolve
 * `Infinity` quando não há chunk carregado, e `RAIN_SURFACE_NONE` quando nada
 * sólido ou líquido foi encontrado até o topo.
 *
 * As candidatas **não** viram array: a melhor é guardada em `out`, e cada
 * avaliação reaproveita `scratchKinds`. Zero alocação por raio.
 *
 * Devolve `true` quando achou uma coluna; `false` quando todas as candidatas
 * estavam cobertas ou fora do mapa (aí o chamador deixa passar o raio).
 */
export function chooseStrikeColumn(world, playerX, playerZ, random, out) {
    out.x = 0;
    out.z = 0;
    out.y = 0;
    out.surface = RAIN_SURFACE_NONE;
    out.score = -Infinity;
    let found = false;
    for (let i = 0; i < STRIKE_CANDIDATES; i++) {
        const angle = random() * Math.PI * 2;
        // `sqrt` distribui a área: sem ele, os raios se amontoariam no centro.
        const radius = Math.sqrt(
            STRIKE_RADIUS_MIN * STRIKE_RADIUS_MIN +
            random() * (STRIKE_RADIUS_MAX * STRIKE_RADIUS_MAX - STRIKE_RADIUS_MIN * STRIKE_RADIUS_MIN),
        );
        const x = Math.floor(playerX + Math.cos(angle) * radius);
        const z = Math.floor(playerZ + Math.sin(angle) * radius);
        // Buffer de segurança horizontal.
        const dx = x + 0.5 - playerX;
        const dz = z + 0.5 - playerZ;
        if (dx * dx + dz * dz < STRIKE_SAFE_RADIUS * STRIKE_SAFE_RADIUS) continue;
        const ceiling = readRainCeiling(world, x, z, scratchKinds, 0);
        const kind = scratchKinds[0];
        if (kind === RAIN_SURFACE_NONE) continue;
        if (!Number.isFinite(ceiling)) continue;
        const type = world.getBlock(x, Math.floor(ceiling) - 1, z);
        // Pontuação: altura, com bônus para árvore. Um raio prefere o que está
        // mais alto e o que é mais "atrativo" — é o que faz o raio cair na copa
        // em vez do campo aberto ao lado.
        const score = ceiling + (isTreeBlock(type) ? STRIKE_TREE_BONUS : 0);
        if (score <= out.score) continue;
        found = true;
        out.score = score;
        out.x = x;
        out.z = z;
        // `ceiling` é o Y em que a superfície **termina**; o bloco atingido é o
        // de baixo, e o raio nasce no topo dele.
        out.y = kind === RAIN_SURFACE_WATER ? ceiling : ceiling;
        out.surface = kind;
    }
    return found;
}

/** Estado da coluna escolhida, pré-alocado. */
export function createStrikeColumn() {
    return { x: 0, y: 0, z: 0, surface: RAIN_SURFACE_NONE, score: 0 };
}

// ---------------------------------------------------------------------------
// Impacto no terreno
// ---------------------------------------------------------------------------

/**
 * Blocos que o raio **nunca** altera, aconteça o que acontecer.
 *
 * A lista é a blindagem de construções: madeira, lã, vidro, baú, fornalha, cama
 * e porta são trabalho do jogador. Nenhum deles vira fogo, cinza ou outra coisa
 * — o raio bate e só faz faísca. `STONE`, `DIRT`, `GRAVEL` e `COBBLE` também
 * estão aqui: são baratos e comuns, e transformá-los não agrega nada além de
 * assustar quem está construindo.
 */
export const PROTECTED_BLOCKS = Object.freeze(new Set([
    // Madeira e derivados: tábua, tronco, mesa de trabalho, porta.
    ID.PLANKS, ID.LOG, ID.CRAFTING_TABLE,
    ID.WOOD_DOOR, ID.WOOD_DOOR_BOTTOM, ID.WOOD_DOOR_TOP,
    ID.WOOD_DOOR_BOTTOM_OPEN, ID.WOOD_DOOR_TOP_OPEN,
    // Lã: os três blocos (as variantes 96–98 são o **item**, não o bloco).
    ID.WOOL_BLOCK_WHITE, ID.WOOL_BLOCK_GRAY, ID.WOOL_BLOCK_BLACK,
    // Mobília: baú, fornalha, cama (a cama ocupa dois voxels por variante).
    ID.CHEST, ID.FURNACE,
    ID.BED_HEAD, ID.BED_FOOT, ID.BED_HEAD_GRAY, ID.BED_FOOT_GRAY,
    ID.BED_HEAD_BLACK, ID.BED_FOOT_BLACK,
    // Tocha e lanterna.
    ID.TORCH, ID.TORCH_WALL_XP, ID.TORCH_WALL_XN, ID.TORCH_WALL_ZP, ID.TORCH_WALL_ZN,
    ID.MOFIM_LANTERN,
    // Baratos e comuns: mudá-los não agrega, só assusta quem constrói.
    ID.STONE, ID.DIRT, ID.GRAVEL, ID.COBBLE,
]));

/** Quantos blocos de grama viram terra chamuscada, além do central. */
export const SCORCH_NEIGHBORS = 2;

/** Quantas folhas a ponta da copa perde. */
export const LEAVES_REMOVED = 2;

/** O que o raio faz com o bloco atingido. */
export const STRIKE_EFFECT = Object.freeze({
    NONE: 'none',
    SCORCH: 'scorch',
    /** Vidro/fulgurito: **não implementado** — o jogo não tem bloco de vidro. */
    GLASS: 'glass',
    LEAF: 'leaf',
    STEAM: 'steam',
    SPARK: 'spark',
});

/**
 * O jogo tem bloco de vidro? **Não** — e isso não é detalhe de implementação.
 *
 * A especificação pede que areia atingida vire vidro (fulgurito), mas o
 * catálogo não tem `GLASS`: os únicos blocos translúcidos são as folhas, e
 * criar um vidro só para o raio seria inventar um bloco que o jogador não
 * consegue obter nem usar.
 *
 * A decisão, então, é **não inventar bloco**: areia atingida não muda. Ela
 * recebe faísca, luz e cheiro de queimado (`SPARK`) como as construções — mas
 * por um motivo diferente: não é blindagem, é ausência de destino.
 *
 * A constante existe para o teste poder afirmar a decisão em vez de descobri-la
 * por acidente, e para o dia em que houver vidro: trocar o valor para `true` e
 * preencher `ID.GLASS` liga o caminho de verdade.
 */
export const HAS_GLASS_BLOCK = false;

/**
 * Decide o que acontece ao bloco atingido — **puro**, sem tocar no mundo.
 *
 * A tabela é a promessa da tarefa, escrita uma vez:
 *
 * | Bloco | Efeito |
 * | --- | --- |
 * | `GRASS` | vira `DIRT` (`SCORCH`), e até [[SCORCH_NEIGHBORS]] vizinhos também |
 * | `SAND` | `SPARK`: **não** vira vidro — não há `ID.GLASS` no jogo (ver [[HAS_GLASS_BLOCK]]) |
 * | `LEAVES` | some em parte (`LEAF`) |
 * | `WATER` | `STEAM`: nada muda, sai vapor |
 * | protegido | `SPARK`: faísca e luz, nenhum bloco muda |
 * | qualquer outro | `NONE` |
 */
export function strikeEffectFor(type) {
    if (type === ID.GRASS) return STRIKE_EFFECT.SCORCH;
    if (type === ID.SAND) return HAS_GLASS_BLOCK ? STRIKE_EFFECT.GLASS : STRIKE_EFFECT.SPARK;
    if (type === ID.LEAVES) return STRIKE_EFFECT.LEAF;
    if (type === ID.WATER || type === ID.WATER_FALL ||
        (type >= ID.WATER_FLOW_1 && type <= ID.WATER_FLOW_7)) return STRIKE_EFFECT.STEAM;
    if (PROTECTED_BLOCKS.has(type)) return STRIKE_EFFECT.SPARK;
    return STRIKE_EFFECT.NONE;
}

/** Conforto: o quanto o clarão de tela cheia é reduzido (o feixe é o herói). */
export const SCREEN_FLASH_SCALE = 0.42;
