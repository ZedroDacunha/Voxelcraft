import { sandPixel, gravelPixel } from './src/textures/block-textures.js';
import { woolPixel } from './src/textures/wool-textures.js';
import { soilPixel, grassTopPixel, grassSidePixel } from './world-ground-textures.js';
import { trunkBarkPixel, trunkEndPixel } from './world-trunk-textures.js';
import { leafPixel } from './world-leaf-textures.js';
import { hash2, mulberry32 } from './world-math.js';
import { copperArmorSprite } from './world-copper-armor-icons.js';
import { ironArmorSprite } from './world-iron-armor-icons.js';
import { goldArmorSprite } from './world-gold-armor-icons.js';
import { diamondArmorSprite } from './world-diamond-armor-icons.js';
import { ATLAS_COLUMNS, ATLAS_ROWS, BLOCKS, ITEMS, TILE, TILE_PX, atlasTileRect } from './world-catalog.js';
import { createBlockIconPixels, createModelIconPixels } from './world-block-icons.js';
import { BED_COLORS, bedModelBoxes } from './world-bed.js';
import { MEAT_SPRITE_CORES, createMuttonSpritePixels } from './world-meats.js';
import { createCoalItemSpritePixels, createMineralOrePixel, createMineralSpritePixels, isMineralOreTile } from './world-mineral-textures.js';
import {
    createAxeSpritePixels,
    createPickaxeSpritePixels,
    createShearsSpritePixels,
    createShovelSpritePixels,
    createSwordSpritePixels,
} from './world-tool-textures.js';
import { createTorchSpritePixels } from './src/textures/item-textures.js';
import { glowMushroomBoxes } from './src/world/world-cave-features.js';
import {
    MUSHROOM_CAP_TOPS, mushroomCapSidePixel, mushroomCapTopPixel, mushroomGillsPixel,
    mushroomGillsSidePixel, mushroomStemPixel,
} from './src/textures/mushroom-textures.js';
import { SPELEOTHEM_ROLE } from './src/world/world-cave-speleothems.js';

/**
 * Cogumelo luminoso das cavernas: as texturas moram em
 * `src/textures/mushroom-textures.js` (chapéu visto de cima e de lado, lamelas e
 * haste, todas por projeção planar do modelo de `glowMushroomBoxes`).
 *
 * O tom **mais claro** do chapéu de cada variante, em sRGB 0..1, é a face do
 * domo que recebe a luz de cima (§5). É a luminância que o brilho próprio do
 * cogumelo precisa equalizar entre as cores, então o render importa daqui em vez
 * de repetir os números (a paleta do módulo de texturas é a fonte).
 */
export const GLOW_MUSHROOM_CAP_TOP = Object.freeze({
    red: Object.freeze(MUSHROOM_CAP_TOPS[0].map(c => c / 255)),
    blue: Object.freeze(MUSHROOM_CAP_TOPS[1].map(c => c / 255)),
});

// ---- Espeleotemas (estalactites e estalagmites) --------------------------
//
// A textura é **a mesma pedra do mundo**: `stonePixel(u, v, 0)` é exatamente o
// que o tile STONE desenha, então a raiz da formação se funde ao teto/piso em
// vez de parecer um objeto colado de outro material. Por cima entram só os três
// vestígios que a água deixa (GUIA-DE-ARTE.md §12 e §13.2):
//
// - caneluras verticais na raiz, onde o cone se ancora na rocha;
// - faixas horizontais de calcita/sedimento, ±10 % de tom (o projeto pede de
//   ±8 % a ±12 %): deposição em camadas, nunca banding de gradiente;
// - um leve escurecimento úmido na ponta de gotejamento — escurece, nunca
//   clareia, porque brilho branco estourado é proibido.
//
// As células vivem em `SPELEOTHEM_TEXTURE` (128 × 64, power-of-two), fora do
// atlas do mundo: um bake só, nenhum canvas por instância.
const SPELEOTHEM_BANDA = 0.10;
const SPELEOTHEM_UMIDO = 0.17;
// Caneluras da raiz: quatro vales largos por célula. A amplitude precisa vencer o
// estrato da própria pedra (que já varia ~±9 níveis a cada 4 px), senão o olho não
// lê o cone como canelado — e é a canelura que separa deposição mineral de bloco
// liso (GUIA-DE-ARTE.md §12).
const SPELEOTHEM_CANELA = 0.12;
const SPELEOTHEM_ENCAIXE = 0.12;

/**
 * Pixel de uma célula de espeleotema.
 *
 * `role` vem de `SPELEOTHEM_ROLE`; `x`/`y` são coordenadas do canvas da célula
 * (32 × 32). O eixo `v` de textura cresce para cima no mundo e o canvas desenha
 * de cima para baixo, então `alto` é 1 no topo da célula e 0 na base — é ele que
 * diz para que lado vai o gradiente de umidade e de encaixe na rocha.
 */
export function speleothemPixel(role, x, y) {
    const cell = TILE_PX;
    const u = ((x % cell) + cell) % cell;
    const v = ((y % cell) + cell) % cell;
    const alto = 1 - v / (cell - 1);
    const base = stonePixel(u, v, 0);

    // Faixas de deposição: camadas de ~2 px com ondulação suave, sortidas do
    // mesmo hash determinístico que a pedra usa (nada de Math.random).
    const camada = hash2(0, Math.floor(v / 2), 7103);
    const ondula = 0.5 + 0.5 * Math.sin((v / cell) * Math.PI * 6 + camada * 2.4);
    let fator = 1;
    if (role === SPELEOTHEM_ROLE.FAIXA) fator += (ondula - 0.5) * 2 * SPELEOTHEM_BANDA;
    else if (role === SPELEOTHEM_ROLE.CORPO) fator += (ondula - 0.5) * 2 * SPELEOTHEM_BANDA * 0.55;
    else fator += (ondula - 0.5) * 2 * SPELEOTHEM_BANDA * 0.3;

    // Caneluras da raiz: quatro vales verticais por célula.
    if (role === SPELEOTHEM_ROLE.RAIZ_PISO || role === SPELEOTHEM_ROLE.RAIZ_TETO) {
        const canela = 0.5 + 0.5 * Math.cos((u / cell) * Math.PI * 2 * 4);
        fator -= SPELEOTHEM_CANELA * canela;
        // O encaixe na rocha-mãe escurece: é a sombra de contato que impede a
        // formação de parecer recortada e colada.
        const contato = role === SPELEOTHEM_ROLE.RAIZ_TETO ? alto : 1 - alto;
        fator -= SPELEOTHEM_ENCAIXE * Math.pow(contato, 1.6);
    }

    // Umidade na ponta de gotejamento (escurece; nunca estoura para o branco).
    if (role === SPELEOTHEM_ROLE.PINGO) fator -= SPELEOTHEM_UMIDO * Math.pow(1 - alto, 1.4);
    else if (role === SPELEOTHEM_ROLE.COROA) fator -= SPELEOTHEM_UMIDO * Math.pow(alto, 1.4);

    const grao = hash2(u, v, 7129);
    const jitter = (grao - 0.5) * 5;
    return [
        base[0] * fator + jitter,
        base[1] * fator + jitter,
        base[2] * fator + jitter * 0.8,
    ];
}

/**
 * A pedra: mancha em faixas (estrato), grão fino e um respingo aqui e ali.
 *
 * É a mesma conta para o bloco de pedra e para o fundo dos minérios — antes o
 * minério desenhava um cinza liso por conta própria, e a pedra ao lado dele
 * tinha outra textura. Quem muda a pedra muda o fundo de todo minério junto.
 */
export function stonePixel(x, y, alt = 0) {
    const stratum = hash2(Math.floor(x / 4), Math.floor(y / 2), 5021 + alt * 113);
    const grain = hash2(Math.floor(x / 2), Math.floor(y / 2), 641 + alt * 197);
    const fleck = hash2(x, y, 1801 + alt * 67);
    let c = 124 + (stratum - 0.5) * 18 + (grain - 0.5) * 12;
    if (fleck > 0.975) c += 12;
    else if (fleck < 0.025) c -= 12;
    return [c, c + 1, c + 2];
}

function cobblePixel(x, y, variant) {
    let closest = Infinity, second = Infinity, nearestSite = null;
    const cellX = Math.floor(x / 8), cellY = Math.floor(y / 8);
    for (let gy = cellY - 1; gy <= cellY + 1; gy++) for (let gx = cellX - 1; gx <= cellX + 1; gx++) {
        const wrappedX = ((gx % 4) + 4) % 4, wrappedY = ((gy % 4) + 4) % 4;
        const seed = 3701 + wrappedX * 67 + wrappedY * 131 + variant * 977;
        const siteX = gx * 8 + 4 + (hash2(wrappedX, wrappedY, seed) - 0.5) * 3;
        const siteY = gy * 8 + 4 + (hash2(wrappedY, wrappedX, seed + 1) - 0.5) * 3;
        const distance = (x - siteX) ** 2 + (y - siteY) ** 2;
        if (distance < closest) {
            second = closest;
            closest = distance;
            nearestSite = { x: siteX, y: siteY, seed, wrappedX, wrappedY };
        } else if (distance < second) second = distance;
    }

    const { x: siteX, y: siteY, seed, wrappedX, wrappedY } = nearestSite;
    const edgeNoise = hash2(Math.floor((x - siteX + 12) / 2), Math.floor((y - siteY + 12) / 2), seed + 3);
    if (Math.sqrt(second) - Math.sqrt(closest) < 0.8 + edgeNoise * 1.9) {
        const seam = 48 + hash2(Math.floor(x / 2), Math.floor(y / 2), seed + 5) * 28;
        return [seam, seam + 2, seam + 3];
    }

    const patch = hash2(Math.floor((x - siteX) / 2), Math.floor((y - siteY) / 2), seed + 7);
    const grain = hash2(Math.floor((x - siteX) / 2), Math.floor((y - siteY) / 2), seed + 11);
    const blockShade = 106 + Math.floor(hash2(wrappedX, wrappedY, seed + 13) * 5) * 4;
    const shade = blockShade + (patch < 0.14 ? -15 : patch > 0.86 ? 17 : 0) + (grain - 0.5) * 11;
    return [shade, shade + 1, shade + 2];
}

/**
 * A arte de cada tile, pixel a pixel — sem canvas, sem THREE.
 *
 * Antes isso vivia dentro de `createAtlasTexture`, que precisa de um canvas do
 * navegador: nenhum teste (nem a página de comparação de texturas) conseguia ver
 * um pixel sem montar a folha inteira. Agora é uma função pura de (tile, x, y)
 * para RGBA, e a folha só pinta o que ela devolve.
 */
// ---------------------------------------------------------------------------
// Bancada de carpinteiro (CRAFTING_TABLE).
//
// A paleta parte das **tábuas do jogo** (§14 do GUIA-DE-ARTE: veio `#7b5b33`,
// sombra `#977443`, claro `#caa66a`) e desce para a madeira envelhecida de uma
// bancada: mais escura que a tábua crua, porque a bancada é madeira tratada e
// usada, não uma pilha de tábuas novas. Nenhum tom é cor pura — nem preto nem
// branco (§13.2).
// ---------------------------------------------------------------------------
export const CRAFT_PALETTE = Object.freeze({
    // Estrutura
    escuro: [58, 39, 23],        // sombra de junção, marrom-madeira (nunca #000)
    sombra: [86, 60, 36],
    estrutura: [112, 79, 46],    // travessa, perna
    // Tampo e painéis
    madeira: [154, 111, 65],
    madeiraClara: [181, 138, 88],
    madeiraTopo: [196, 152, 99], // tampo, o mais iluminado do bloco
    // Realces e ferragem
    chanfro: [214, 173, 118],    // micro-chanfro iluminado (topo-esquerda)
    metal: [166, 176, 174],      // aço controlado, sem brilho especular
    metalEscuro: [104, 116, 118],
    couro: [92, 62, 41],         // faixa de couro que prende as ferramentas
    couroClaro: [124, 88, 59],
});

/** PRNG determinístico por coordenada, com o seed do material. */
function craftNoise(x, y, seed) {
    return hash2(x, y, seed);
}

/**
 * Fibra de madeira: ondulação longitudinal + grão fino.
 *
 * A direção natural da madeira (§13.3) é o **veio longitudinal**. Aqui ele é
 * levemente ondulado (`sin`) para não sair um veio reto artificial, e o grão
 * fino vem de um segundo hash em escala menor. Devolve um deslocamento em
 * unidades de tom, pronto para somar no canal.
 */
function craftGrain(x, y, seed, horizontal = true) {
    const aoLongo = horizontal ? x : y;
    const atraves = horizontal ? y : x;
    const onda = Math.sin((aoLongo * 0.42 + atraves * 0.55) + seed * 0.7) * 2.2;
    const fino = (craftNoise(aoLongo, atraves, seed) - 0.5) * 5;
    const veio = (craftNoise(Math.floor(aoLongo / 6), atraves, seed + 977) - 0.5) * 4;
    return onda + fino + veio;
}

/** Cor da paleta com grão aplicado e canais presos na faixa segura. */
function craftTint(base, grain, extra = 0) {
    return [
        Math.max(1, Math.min(254, Math.round(base[0] + grain + extra))),
        Math.max(1, Math.min(254, Math.round(base[1] + grain * 0.86 + extra))),
        Math.max(1, Math.min(254, Math.round(base[2] + grain * 0.64 + extra))),
    ];
}

/**
 * Face superior: tampo de bancada com moldura e grade 3×3 entalhada.
 *
 * Estrutura, de fora para dentro:
 *  - moldura perimetral de madeira maciça (4 px), com **micro-chanfro
 *    iluminado** no topo-esquerda e sombra de junção no resto;
 *  - canal de encaixe (1 px) entre moldura e miolo;
 *  - miolo 3×3: nove quadrantes, cada um com tonalidade e orientação de veio
 *    próprias (tampo marchetado) e uma marca discreta de uso no centro;
 *  - sulcos entalhados (2 px) separando os quadrantes, com fundo escuro e
 *    realce de borda, para ler como rebaixo e não como traço.
 */
function craftingTopPixel(x, y, seed) {
    const P = CRAFT_PALETTE;
    const borda = x < 3 || x > 28 || y < 3 || y > 28;
    if (borda) {
        // Chanfro iluminado só nas duas arestas externas de topo e esquerda.
        const chanfro = (x === 0 || y === 0) && !(x === 0 && y === 0);
        const interna = x === 2 || x === 28 || y === 2 || y === 28;
        const g = craftGrain(x, y, seed + 11);
        if (chanfro) return craftTint(P.chanfro, g * 0.7);
        if (interna) return craftTint(P.estrutura, g * 0.8);
        return craftTint(P.sombra, g);
    }
    // Canal de encaixe entre a moldura e o miolo.
    if (x === 3 || x === 28 || y === 3 || y === 28) {
        return craftTint(P.escuro, craftGrain(x, y, seed + 23) * 0.5);
    }

    // Miolo útil: 4..27 = 24 px. Nove quadrantes de **8 px exatos** (3 colunas
    // de 8 = 24), com o sulco ocupando a última coluna/linha de cada quadrante.
    // A versão anterior dividia em 8/9/11 px e `dentroX` chegava a 8, então a
    // coluna central perdia a marca de uso e ganhava a tonalidade errada.
    const mx = x - 4, my = y - 4;
    const col = Math.floor(mx / 8), row = Math.floor(my / 8);
    const dentroX = mx - col * 8, dentroY = my - row * 8;
    // Sulco entalhado: a última coluna/linha de cada quadrante é o rebaixo,
    // com realce de um lado (luz do canto) para ler como entalhe e não traço.
    const sulcoX = dentroX === 7;
    const sulcoY = dentroY === 7;
    if (sulcoX || sulcoY) {
        // O realce fica no primeiro pixel depois do sulco (lado iluminado).
        const realce = (dentroX === 0 && sulcoY) || (dentroY === 0 && sulcoX);
        const g = craftGrain(x, y, seed + 31) * 0.6;
        return realce ? craftTint(P.estrutura, g) : craftTint(P.escuro, g);
    }

    // Cada quadrante tem sua tábua: tonalidade e orientação de veio próprias,
    // como um tampo marchetado de verdade (nunca os nove iguais).
    const q = row * 3 + col;
    const tons = [P.madeiraTopo, P.madeira, P.madeiraClara, P.madeira,
        P.madeiraTopo, P.madeiraClara, P.madeiraClara, P.madeira, P.madeiraTopo];
    const base = tons[q];
    // Metade dos quadrantes tem o veio na horizontal, metade na vertical — o
    // olho lê peças encaixadas, não uma chapa só.
    const horizontal = (q % 2 === 0);
    const g = craftGrain(x, y, seed + q * 131, horizontal);
    // Marca discreta de uso: **cada quadrante tem a sua**, com posição,
    // comprimento e orientação próprios. Marcar os nove no mesmo ponto vira o
    // mesmo risco repetido nove vezes — lê como numeração, não como desgaste.
    const sementeQ = seed + q * 197;
    const riscoX = 1 + Math.floor(craftNoise(q, 1, sementeQ) * 5);
    const riscoY = 1 + Math.floor(craftNoise(q, 2, sementeQ) * 5);
    const comprimento = 1 + Math.floor(craftNoise(q, 3, sementeQ) * 2);
    const vertical = craftNoise(q, 4, sementeQ) > 0.5;
    const noRisco = vertical
        ? (dentroX === riscoX && dentroY >= riscoY && dentroY <= riscoY + comprimento)
        : (dentroY === riscoY && dentroX >= riscoX && dentroX <= riscoX + comprimento);
    if (noRisco) return craftTint(P.sombra, g * 0.6);
    // Micro-chanfro no topo-esquerda de cada quadrante.
    if (dentroX === 0 && dentroY === 0) return craftTint(P.chanfro, g * 0.6);
    if (dentroX === 0 || dentroY === 0) return craftTint(P.madeiraClara, g * 0.8);
    return craftTint(base, g);
}

/**
 * Face frontal: bancada de marcenaria com travessa, pernas com cavilhas e as
 * ferramentas autorais presas numa faixa de couro.
 *
 * A silhueta é do Voxelcraft: serrote de mão curto e um formão com cabo de
 * tábua, presos por uma faixa de couro horizontal — nada da grade de
 * ferramentas do ícone comercial clássico (§12, originalidade).
 */
function craftingSidePixel(x, y, seed) {
    const P = CRAFT_PALETTE;
    // Estrutura: pernas nos cantos, travessa superior reforçada.
    const perna = x < 3 || x > 28;
    const travessa = y < 5;
    if (travessa) {
        const g = craftGrain(x, y, seed + 41, true);
        if (y === 0) return craftTint(P.chanfro, g * 0.7);
        if (y === 4) return craftTint(P.estrutura, g * 0.8);
        return craftTint(P.madeira, g);
    }
    if (perna) {
        const g = craftGrain(x, y, seed + 53, false);
        // Cavilha de madeira a cada 8 px na perna: o encaixe aparece.
        if ((y - 6) % 8 === 0 && (x === 1 || x === 30)) return craftTint(P.escuro, g * 0.4);
        if (x === 0) return craftTint(P.chanfro, g * 0.6);
        if (x === 2 || x === 29) return craftTint(P.estrutura, g * 0.7);
        return craftTint(P.sombra, g);
    }
    // Painel interno: tábuas unidas na vertical.
    const g = craftGrain(x, y, seed + 67, false);
    const junta = (x - 3) % 9 === 0;
    if (junta) return craftTint(P.sombra, g * 0.6);

    // Faixa de couro prendendo as ferramentas (y 20..23).
    if (y >= 20 && y <= 23) {
        const cg = craftGrain(x, y, seed + 79, true);
        if (y === 20) return craftTint(P.couroClaro, cg * 0.5);
        if (y === 23) return craftTint(P.escuro, cg * 0.4);
        // Rebite de metal da faixa.
        if ((x - 6) % 8 === 0 && y === 21) return craftTint(P.metal, cg * 0.5);
        return craftTint(P.couro, cg);
    }

    // --- Serrote de mão (esquerda): cabo alto + lâmina horizontal dentada ---
    // Silhueta autoral: cabo curto de tábua em pé e a lâmina saindo para a
    // direita, com dentes embaixo. Não é a serra de arco dos ícones clássicos.
    if (y >= 9 && y <= 11 && x >= 7 && x <= 16) {
        const sg = craftGrain(x, y, seed + 83, true);
        if (y === 9) return craftTint(P.metal, sg * 0.6);       // fio claro
        if (y === 11) return craftTint(P.metalEscuro, sg * 0.5); // dorso/sombra
        return craftTint(P.metal, sg * 0.4);
    }
    // Dentes da lâmina, um pixel a cada dois.
    if (y === 12 && x >= 8 && x <= 16 && (x % 2 === 0)) {
        return craftTint(P.metalEscuro, craftGrain(x, y, seed + 84) * 0.4);
    }
    // Cabo do serrote: bloco de tábua com contorno escuro.
    if (x >= 5 && x <= 8 && y >= 8 && y <= 14) {
        const cg = craftGrain(x, y, seed + 89, false);
        if (x === 5 || x === 8 || y === 8 || y === 14) return craftTint(P.escuro, cg * 0.5);
        if (x === 6) return craftTint(P.madeiraClara, cg * 0.6);
        return craftTint(P.madeira, cg);
    }

    // --- Formão (direita): cabo de tábua, virola escura, lâmina larga ---
    if (x >= 21 && x <= 25 && y >= 8 && y <= 19) {
        const fg = craftGrain(x, y, seed + 97, false);
        if (y <= 14) {
            // Cabo: contorno escuro + tábua com veio vertical.
            if (x === 21 || x === 25 || y === 8) return craftTint(P.escuro, fg * 0.5);
            if (x === 22) return craftTint(P.madeiraClara, fg * 0.6);
            return craftTint(P.madeira, fg);
        }
        if (y === 15) return craftTint(P.escuro, fg * 0.4);       // virola
        // Lâmina: aço com fio iluminado à esquerda.
        if (x === 21 || x === 25) return craftTint(P.metalEscuro, fg * 0.4);
        if (x === 22) return craftTint(P.metal, fg * 0.30);
        return craftTint(P.metalEscuro, fg * 0.30);
    }

    // --- Malhete (centro): cabeça de madeira larga sobre cabo curto ---
    if (x >= 15 && x <= 20 && y >= 13 && y <= 17) {
        const mg = craftGrain(x, y, seed + 101, true);
        if (y === 13) return craftTint(P.madeiraClara, mg * 0.6);
        if (y === 17 || x === 15 || x === 20) return craftTint(P.escuro, mg * 0.5);
        return craftTint(P.madeira, mg);
    }
    if (x >= 17 && x <= 18 && y >= 8 && y <= 12) {
        const mg = craftGrain(x, y, seed + 103, false);
        if (x === 17) return craftTint(P.madeiraClara, mg * 0.6);
        return craftTint(P.madeira, mg);
    }
    return craftTint(P.madeira, g);
}

/**
 * Face inferior: encaixe das tábuas e travessas de sustentação.
 *
 * Antes esta face era literalmente o tile `PLANKS`: vista de baixo, a bancada
 * virava um bloco de tábuas comuns. Agora mostra a estrutura — duas travessas
 * cruzadas, cavilhas nos cruzamentos e o painel de tábuas entre elas.
 */
function craftingBottomPixel(x, y, seed) {
    const P = CRAFT_PALETTE;
    const borda = x < 2 || x > 29 || y < 2 || y > 29;
    if (borda) {
        const g = craftGrain(x, y, seed + 107, true);
        if (x === 2 || x === 29 || y === 2 || y === 29) return craftTint(P.estrutura, g * 0.7);
        return craftTint(P.sombra, g);
    }
    // Travessas estruturais: uma horizontal, uma vertical, cruzando no centro.
    const travessaH = y >= 14 && y <= 17;
    const travessaV = x >= 14 && x <= 17;
    if (travessaH || travessaV) {
        const g = craftGrain(x, y, seed + 109, travessaH);
        // Cavilha no cruzamento.
        if (travessaH && travessaV) return craftTint(P.escuro, g * 0.4);
        if (y === 14 || x === 14) return craftTint(P.chanfro, g * 0.5);
        return craftTint(P.estrutura, g);
    }
    // Painel de tábuas entre as travessas.
    const g = craftGrain(x, y, seed + 113, false);
    const junta = (x - 2) % 7 === 0;
    if (junta) return craftTint(P.sombra, g * 0.5);
    return craftTint(P.madeira, g * 0.9);
}

export function createTilePixelSource() {
    // Colchão por cor de lã. A branca é um creme, não branco puro: com o branco
    // cheio o travesseiro (que é branco em todas) desaparecia dentro dela. As
    // outras duas são exatamente as cores do bloco de lã da mesma cor, para a
    // cama e a lã lerem como o mesmo material.
    const BED_QUILT_TINTS = {
        [TILE.BED_TOP]: [209, 204, 192], [TILE.BED_SIDE]: [209, 204, 192],
        [TILE.BED_TOP_GRAY]: [150, 150, 145], [TILE.BED_SIDE_GRAY]: [150, 150, 145],
        [TILE.BED_TOP_BLACK]: [58, 58, 62], [TILE.BED_SIDE_BLACK]: [58, 58, 62],
    };
    const BED_PILLOW_TINT = [238, 236, 230];
    const variantBase = {
        [TILE.GRASS_TOP_ALT]: TILE.GRASS_TOP, [TILE.GRASS_SIDE_ALT]: TILE.GRASS_SIDE,
        [TILE.DIRT_ALT]: TILE.DIRT, [TILE.STONE_ALT]: TILE.STONE, [TILE.LEAVES_ALT]: TILE.LEAVES,
    };
    const pixel = (sourceTile, x, y) => {
        const tile = variantBase[sourceTile] ?? sourceTile;
        const alt = sourceTile !== tile ? 1 : 0;
        let noiseSample = 0;
        const j = (radius) => {
            const value = hash2(x + noiseSample * 31, y - noiseSample * 17, 2024 + sourceTile * 101);
            noiseSample++;
            return (value * 2 - 1) * radius;
        };
        if (isMineralOreTile(tile)) return createMineralOrePixel(tile, x, y, stonePixel);
        switch (tile) {
            case TILE.GRASS_TOP:
                return grassTopPixel(x, y, alt);
            case TILE.DIRT:
                return soilPixel(x, y, alt);
            case TILE.GRASS_SIDE:
                return grassSidePixel(x, y, alt);
            case TILE.STONE: {
                // A mesma pedra que serve de fundo para todo minério.
                return stonePixel(x, y, alt);
            }
            case TILE.COBBLE: {
                return cobblePixel(x, y, alt);
            }
            case TILE.WOOD:
                return trunkBarkPixel(x, y);
            case TILE.WOOD_END:
                return trunkEndPixel(x, y);
            case TILE.LEAVES:
                return leafPixel(x, y, alt);
            case TILE.PLANKS: {
                const board = Math.floor(y / 8);
                const row = y % 8;
                const offset = (board % 2) * 8;
                if (row === 0) return [123 + j(2), 91 + j(2), 51 + j(2)];
                if (row === 1) return [177 + j(2), 142 + j(2), 86 + j(2)];
                if (row === 7) return [151 + j(2), 116 + j(2), 67 + j(2)];

                const joint = (x + offset) % 16;
                if (joint === 0 && row >= 2 && row <= 6) return [126 + j(2), 94 + j(2), 55 + j(2)];
                if (joint === 1 && row >= 2 && row <= 6) return [202 + j(2), 166 + j(2), 106 + j(2)];

                const grain = hash2(Math.floor((x + offset) / 4), Math.floor(row / 2), 1171 + board * 83);
                const streak = hash2(Math.floor((x + offset) / 10), row, 2489 + board * 109);
                const base = board % 2 ? [183, 147, 91] : [191, 155, 99];
                let variation = (grain - 0.5) * 8 + (streak > 0.88 ? 4 : streak < 0.12 ? -4 : 0);
                if (row === 2) variation += 4;
                if (row === 6) variation -= 3;
                return base.map(channel => channel + variation + j(2));
            }
            case TILE.CRAFT_TOP:
                return craftingTopPixel(x, y, 8091);
            case TILE.CRAFT_SIDE:
                return craftingSidePixel(x, y, 8713);
            case TILE.CRAFT_BOTTOM:
                return craftingBottomPixel(x, y, 9341);
            case TILE.FURNACE_FRONT:
            case TILE.FURNACE_FRONT_ON: {
                const lit = tile === TILE.FURNACE_FRONT_ON;
                const opening = (y >= 8 && y <= 14) || (y >= 20 && y <= 26);
                if (opening && x >= 6 && x <= 25) {
                    const rim = x === 6 || x === 25 || y === 8 || y === 14 || y === 20 || y === 26;
                    if (rim) return [37 + j(3), 38 + j(3), 39 + j(3)];
                    if (!lit) {
                        const cavity = x < 9 || x > 22 || y === 10 || y === 11 || y === 22 || y === 23;
                        const c = cavity ? 17 + j(2) : 8 + j(2);
                        return [c, c + 1, c + 2];
                    }

                    const fireY = (y >= 20 ? y - 12 : y);
                    const center = 15 + Math.floor(Math.sin((x + (y >= 20 ? 3 : 0)) * 1.3) * 2);
                    const flameWidth = fireY < 10 ? 1 : fireY < 12 ? 3 : 6;
                    if (Math.abs(x - center) <= flameWidth && fireY >= 9 && fireY <= 13) {
                        if (fireY <= 9) return [255, 235 + j(8), 83 + j(18)];
                        if (fireY <= 11) return [255, 139 + j(22), 24 + j(10)];
                        return [236 + j(12), 56 + j(12), 15 + j(8)];
                    }
                    const c = 12 + j(3);
                    return [c, c + 1, c + 2];
                }

                const edge = x < 2 || x > 29 || y < 2 || y > 29;
                const seam = x === 4 || x === 27 || y === 4 || y === 27;
                if (edge) return [65 + j(3), 67 + j(3), 68 + j(3)];
                if (seam) return [89 + j(4), 91 + j(4), 92 + j(4)];
                const fleck = hash2(Math.floor(x / 3), Math.floor(y / 3), 3217);
                const shade = fleck > 0.8 ? 157 : fleck < 0.18 ? 105 : 130;
                return [shade + j(7), shade + j(7), shade + 2 + j(7)];
            }
            case TILE.FURNACE_SIDE: {
                if (x < 2 || x > 29 || y < 2 || y > 29) return [65 + j(3), 67 + j(3), 68 + j(3)];
                if (x < 4 || x > 27 || y < 4 || y > 27) return [91 + j(4), 93 + j(4), 94 + j(4)];
                const patch = hash2(Math.floor(x / 4), Math.floor(y / 4), 4829);
                const fleck = hash2(x, y, 6029);
                let c = patch < 0.2 ? 104 : patch > 0.8 ? 151 : 128;
                if (fleck > 0.96) c += 18;
                else if (fleck < 0.04) c -= 15;
                return [c + j(4), c + j(4), c + 2 + j(4)];
            }
            case TILE.CHEST_TOP: {
                if (x < 2 || x > 29 || y < 2 || y > 29) return [43 + j(3), 31 + j(2), 20 + j(2)];
                if (x < 4 || x > 27 || y < 4 || y > 27) return [89 + j(4), 57 + j(3), 29 + j(2)];
                if (y === 6 || y === 7 || y === 24 || y === 25) return [105 + j(3), 68 + j(2), 34 + j(2)];
                const grain = hash2(Math.floor(x / 3), Math.floor(y / 2), 761 + alt * 53);
                const topWood = grain > 0.8 ? [206, 145, 61] : grain < 0.18 ? [153, 99, 42] : [181, 119, 48];
                return topWood.map(channel => channel + j(4));
            }
            case TILE.CHEST_SIDE: {
                if (x < 2 || x > 29 || y < 2 || y > 29) return [40 + j(3), 30 + j(2), 20 + j(2)];
                if (y < 5 || y > 27 || x === 3 || x === 28) return [75 + j(4), 49 + j(3), 27 + j(2)];
                if (y >= 9 && y <= 11) return [48 + j(3), 37 + j(2), 25 + j(2)];
                const board = Math.floor((x + 3) / 8);
                const seam = (x + 3) % 8 < 2;
                const variation = hash2(Math.floor(x / 3), Math.floor(y / 4), 1961 + alt * 71);
                const sideWood = seam ? [124, 78, 37] : variation > 0.82 ? [203, 142, 59] : [177, 112, 44];
                if (board === 2 && y > 13 && y < 20 && x % 7 === 0) return [132 + j(3), 82 + j(2), 39 + j(2)];
                return sideWood.map(channel => channel + j(4));
            }
            case TILE.CHEST_FRONT: {
                if (x < 2 || x > 29 || y < 2 || y > 29) return [34 + j(2), 27 + j(2), 19 + j(2)];
                if (y < 5 || y > 27 || x < 4 || x > 27) return [70 + j(3), 47 + j(2), 27 + j(2)];
                if (y >= 8 && y <= 10) return [39 + j(2), 31 + j(2), 22 + j(2)];
                const grain = hash2(Math.floor(x / 3), Math.floor(y / 4), 2903 + alt * 97);
                let wood = grain > 0.82 ? [204, 143, 59] : grain < 0.16 ? [151, 97, 40] : [178, 113, 44];
                if (x === 8 || x === 23) wood = [128, 81, 38];
                if (y >= 11 && y <= 12 && x >= 13 && x <= 18) return [35 + j(2), 28 + j(2), 20 + j(2)];
                if (x >= 13 && x <= 18 && y >= 11 && y <= 20) {
                    const latchEdge = x === 13 || x === 18 || y === 11 || y === 20;
                    if (y >= 15 && y <= 19 && x >= 14 && x <= 17) return latchEdge ? [91, 89, 80] : [143, 148, 144];
                    return latchEdge ? [61, 59, 52] : [187, 190, 177];
                }
                if (x === 14 && y === 13) return [224, 224, 207];
                return wood.map(channel => channel + j(3));
            }
            case TILE.CHEST_FRONT_OPEN: {
                if (x < 2 || x > 29 || y < 2 || y > 29) return [34 + j(2), 27 + j(2), 19 + j(2)];
                if (x < 4 || x > 27 || y > 27) return [70 + j(3), 47 + j(2), 27 + j(2)];
                if (y <= 4) {
                    if (y === 2 || y === 4) return [103 + j(3), 66 + j(2), 31 + j(2)];
                    if (x >= 14 && x <= 17 && y === 3) return [188, 190, 178];
                    return [185 + j(4), 122 + j(3), 48 + j(2)];
                }
                if (y <= 11) {
                    if (y === 5 || y === 11 || x === 4 || x === 27) return [62 + j(2), 41 + j(2), 24 + j(2)];
                    if (x >= 14 && x <= 17 && y <= 8) return [156 + j(3), 158 + j(3), 148 + j(3)];
                    return [25 + j(3), 20 + j(2), 16 + j(2)];
                }
                if (y === 12 || y === 13) return [49 + j(2), 34 + j(2), 22 + j(2)];
                const grain = hash2(Math.floor(x / 3), Math.floor(y / 4), 2903 + alt * 97);
                let wood = grain > 0.82 ? [204, 143, 59] : grain < 0.16 ? [151, 97, 40] : [178, 113, 44];
                if (x === 8 || x === 23) wood = [128, 81, 38];
                return wood.map(channel => channel + j(3));
            }
            case TILE.FURNACE_TOP: {
                if (x < 2 || x > 29 || y < 2 || y > 29) return [61 + j(3), 63 + j(3), 64 + j(3)];
                if (x < 4 || x > 27 || y < 4 || y > 27) return [91 + j(4), 93 + j(4), 94 + j(4)];
                const patch = hash2(Math.floor(x / 3), Math.floor(y / 3), 7043);
                const fleck = hash2(x, y, 8041);
                let c = patch < 0.18 ? 104 : patch > 0.82 ? 154 : 130;
                if (fleck > 0.975) c += 24;
                else if (fleck < 0.025) c -= 19;
                return [c + j(5), c + j(5), c + 2 + j(5)];
            }
            // Mesma lã da ovelha, filtrada para os 32 texels do atlas.
            case TILE.WOOL_WHITE: return woolPixel('white', x, y);
            case TILE.WOOL_GRAY: return woolPixel('gray', x, y);
            case TILE.WOOL_BLACK: return woolPixel('black', x, y);
            // Cama: colchão na cor da lã e travesseiro branco. O desenho é
            // nosso: trama curta de lã, um vinco de 2 px e o "rolo" da borda. A
            // lateral repete o claro do topo nas primeiras linhas e escurece no
            // encontro com a madeira — é isso que dá a impressão de colchão
            // alto, e não de caixa chapada. Só a cor muda entre as três camas:
            // o mesmo desenho, três tintas.
            case TILE.BED_TOP:
            case TILE.BED_SIDE:
            case TILE.BED_TOP_GRAY:
            case TILE.BED_SIDE_GRAY:
            case TILE.BED_TOP_BLACK:
            case TILE.BED_SIDE_BLACK:
            case TILE.BED_PILLOW_TOP:
            case TILE.BED_PILLOW_SIDE: {
                const pillow = tile === TILE.BED_PILLOW_TOP || tile === TILE.BED_PILLOW_SIDE;
                const side = tile === TILE.BED_SIDE || tile === TILE.BED_SIDE_GRAY
                    || tile === TILE.BED_SIDE_BLACK || tile === TILE.BED_PILLOW_SIDE;
                const base = pillow ? BED_PILLOW_TINT : BED_QUILT_TINTS[tile];
                // Mancha macia (veludo) + pelo curto. A mancha manda no volume,
                // mas precisa ser **interpolada**: em blocos de 6 px o topo do
                // colchão lia como um xadrez; suave, lê como tecido.
                const suave = (passo, seed) => {
                    const gx = x / passo, gy = y / passo;
                    const x0 = Math.floor(gx), y0 = Math.floor(gy);
                    const fx = gx - x0, fy = gy - y0;
                    const s = t => t * t * (3 - 2 * t);
                    const wx = s(fx), wy = s(fy);
                    return (hash2(x0, y0, seed) * (1 - wx) + hash2(x0 + 1, y0, seed) * wx) * (1 - wy)
                        + (hash2(x0, y0 + 1, seed) * (1 - wx) + hash2(x0 + 1, y0 + 1, seed) * wx) * wy;
                };
                const mancha = suave(9, 3313) * 0.6 + suave(4, 9173) * 0.4;
                const tuft = hash2(Math.floor(x / 2), Math.floor(y / 2), 5501);
                const fuzz = hash2(x, y, 4507);
                let shade = 1 + (mancha - 0.5) * 0.075 + (tuft - 0.5) * 0.025;
                if (fuzz > 0.94) shade += 0.04;
                else if (fuzz < 0.06) shade -= 0.04;
                if (side) {
                    // A lateral do colchão: clara no alto (a aba vira), escura
                    // embaixo, onde a sombra da própria beirada cai.
                    shade *= pillow ? 0.88 : 0.9;
                    if (y < 3) shade *= 1.12;
                    else if (y > TILE_PX - 6) shade *= 0.82;
                    else if (y > TILE_PX - 10) shade *= 0.93;
                } else if (pillow) {
                    // Borda de 2 px mais escura: é o contorno do travesseiro.
                    const border = x < 2 || x > TILE_PX - 3 || y < 2 || y > TILE_PX - 3;
                    if (border) shade *= 0.93;
                }
                return base.map(channel => Math.max(0, Math.min(255, Math.round(channel * shade))));
            }
            case TILE.SAND:
                return sandPixel(x, y);
            case TILE.GRAVEL:
                return gravelPixel(x, y);
            case TILE.TORCH_FLAME: {
                const center = 15 + Math.sin(y * 0.52) * 3;
                const width = y < 6 ? 3 + Math.floor(y / 2) : y < 18 ? 7 : y < 25 ? 5 : 2;
                const dx = Math.abs(x - center);
                if (dx > width) return [0, 0, 0, 0];
                if (y < 6) return [220 + j(12), 38 + j(8), 20 + j(6)];
                if (y < 13) return [255, 114 + j(14), 18 + j(8)];
                if (y < 23) return [255, 220 + j(12), 48 + j(10)];
                return [255, 248, 205];
            }
            case TILE.WOOD_DOOR_UPPER:
            case TILE.WOOD_DOOR_LOWER: {
                // A porta é UMA peça de dois blocos: a arte é desenhada na
                // folha inteira (32×64) e só então recortada nas metades.
                // Desenhar cada metade por si deixava uma faixa escura de
                // 4 px no meio — a porta lia como dois blocos empilhados.
                const upperFace = sourceTile === TILE.WOOD_DOOR_UPPER;
                const gx = x;
                const gy = upperFace ? y : y + TILE_PX;

                // Madeira clara (carvalho), com veio curto e pouco ruído:
                // mancha grande vira sujeira quando o bloco é pequeno na tela.
                const tone = hash2(Math.floor(gx / 2), Math.floor(gy / 6), 8123 + alt * 41);
                const shift = tone > 0.84 ? 8 : tone < 0.16 ? -8 : 0;
                const light = 176 + shift + j(2);
                const base = [light, light * 0.71, light * 0.43];
                const shade = amount => base.map(channel => channel + amount);

                // Batente: borda de fora escurecida, vinco claro por dentro.
                // O contraste do batente é de propósito maior que o do veio:
                // com pouco degrau o vinco some no ruído da madeira e a porta
                // perde a moldura.
                if (gx < 1 || gx > 30 || gy < 1 || gy > 62) return shade(-46);
                if (gx < 2 || gx > 29 || gy < 2 || gy > 61) {
                    return gx === 2 || gy === 2 ? shade(22) : shade(-24);
                }

                // Dobradiças de ferro coladas na borda esquerda, uma por
                // metade — é o que faz o bloco se ler como porta de longe.
                const hingeTop = gy >= 10 && gy <= 12 ? 10 : gy >= 50 && gy <= 52 ? 50 : null;
                if (hingeTop !== null && gx >= 1 && gx <= 7) {
                    if (gy === hingeTop || gy === hingeTop + 2) return [58, 62, 66];
                    if (gx === 2) return [158, 162, 166];
                    if (gx === 3 || gx === 6) return [58, 62, 66];
                    return [108, 112, 116];
                }

                // Maçaneta na altura da mão, com luz em cima à esquerda e
                // sombra embaixo à direita (o dourado chapado sumia no fundo).
                if (gx >= 23 && gx <= 25 && gy >= 29 && gy <= 31) {
                    if (gx === 23 && gy === 29) return [255, 240, 178];
                    if (gx === 25 || gy === 31) return [164, 122, 42];
                    return [234, 198, 98];
                }

                // Dois painéis rebaixados, um em cada metade: borda escura,
                // sombra por dentro em cima/à esquerda, luz embaixo/à direita.
                for (const [panelTop, panelBottom] of [[5, 21], [42, 58]]) {
                    if (gx < 7 || gx > 24 || gy < panelTop || gy > panelBottom) continue;
                    if (gx === 7 || gx === 24 || gy === panelTop || gy === panelBottom) return shade(-20);
                    if (gy === panelTop + 1 || gx === 8) return shade(-34);
                    if (gy === panelBottom - 1 || gx === 23) return shade(20);
                    return shade(-10);
                }

                // Veio curto entre os painéis: sem ele a madeira fica chapada.
                if (gy > 23 && gy < 40 && (gx === 16 || gx === 17)) return shade(-10);
                return base;
            }
            case TILE.MOFIM_LANTERN: {
                // Moldura na cor do bicho (verde-musgo) com o pó aceso no
                // meio: o bloco tem que se ler como "lanterna" mesmo longe.
                const border = x < 3 || x > 28 || y < 3 || y > 28;
                const frame = x < 6 || x > 25 || y < 6 || y > 25;
                if (border) return [58 + j(5), 74 + j(5), 62 + j(4)];
                if (frame) return [86 + j(6), 122 + j(6), 100 + j(5)];
                // Cantos rebitados da moldura.
                if ((x < 8 || x > 23) && (y < 8 || y > 23)) return [120, 150, 128];
                const dx = (x - 15.5) / 10, dy = (y - 15.5) / 10;
                const dist = Math.hypot(dx, dy);
                if (dist > 1) return [70 + j(5), 96 + j(5), 82 + j(4)];
                const glow = 1 - dist;
                const fleck = hash2(x, y, 9311);
                if (glow > 0.62) return [255, 246 + j(6), 190 + j(8)];
                if (glow > 0.3) return [250 + j(5), 214 + j(8), 118 + j(8)];
                const base = 168 + Math.floor(glow * 46) + (fleck > 0.9 ? 18 : 0);
                return [base + j(6), base - 34 + j(6), 46 + j(5)];
            }
            case TILE.GLOW_MUSHROOM_CAP_RED:
                return mushroomCapSidePixel(x, y, 0);
            case TILE.GLOW_MUSHROOM_CAP_BLUE:
                return mushroomCapSidePixel(x, y, 1);
            case TILE.GLOW_MUSHROOM_CAP_RED_TOP:
                return mushroomCapTopPixel(x, y, 0);
            case TILE.GLOW_MUSHROOM_CAP_BLUE_TOP:
                return mushroomCapTopPixel(x, y, 1);
            case TILE.GLOW_MUSHROOM_GILLS:
                return mushroomGillsPixel(x, y);
            case TILE.GLOW_MUSHROOM_GILLS_SIDE:
                return mushroomGillsSidePixel(x, y);
            case TILE.GLOW_MUSHROOM_STEM:
                return mushroomStemPixel(x, y);
            case TILE.WATER: {
                // Ícone e bloco na mão: cristas largas que fecham nas bordas do tile.
                const phase = 2 * Math.PI / TILE_PX;
                const bend = Math.sin((x + y) * phase);
                const crest = Math.max(0, Math.sin(y * 3 * phase + 1.6 * bend)) ** 5;
                const base = Math.cos((2 * x - y) * phase);
                return [38 + 12 * crest + 3 * base, 112 + 23 * crest + 6 * base, 132 + 18 * crest + 5 * base];
            }
        }
        return [255, 0, 255];
    };
    return pixel;
}

// Atlas voxel e sprites determinísticos em canvas.
export function createTextureTools(THREE) {
    const HEAD_COLORS = {
        wood: { l: [176, 128, 70], d: [130, 90, 45] },
        stone: { l: [150, 150, 152], d: [106, 106, 110] },
        copper: { l: [207, 126, 82], d: [120, 66, 43] },
        iron: { l: [210, 218, 220], d: [126, 139, 145] },
        gold: { l: [250, 211, 65], d: [163, 111, 24] },
        diamond: { l: [95, 224, 215], d: [25, 119, 144] },
    };
    const spriteCache = {};
    const stickPixels = [
        '.............md.',
        '............mwm.',
        '...........mwd..',
        '..........mwm...',
        '.........mwd....',
        '........mw......',
        '.......mw.......',
        '......mww.......',
        '.....mwd........',
        '....mw..........',
        '....mw..........',
        '...mwd..........',
        '.dmw............',
        'mww.............',
        '.dd.............',
        '................',
    ];
    const stickColors = {
        d: [41, 28, 12],
        m: [73, 53, 11],
        w: [139, 103, 35],
    };
    const pickaxeHandlePixels = [
        '................',
        '................',
        '................',
        '................',
        '................',
        '.........mw.....',
        '........mww.....',
        '.......mwd......',
        '......mw........',
        '......mw........',
        '.....mwd........',
        '...dmw..........',
        '..mww...........',
        '...dd...........',
        '................',
        '................',
    ];
    const pickaxeHeadPixels = [
        '................',
        '................',
        '......ooooo.....',
        '.....ollllo.....',
        '......ommmmo....',
        '.........oommo..',
        '...........ommo.',
        '............omo.',
        '............omo.',
        '............omo.',
        '............omo.',
        '............oo..',
        '.............o..',
        '................',
        '................',
        '................',
    ];
    const shovelHeadPixels = [
        '................',
        '................',
        '...........ooo..',
        '..........olllo.',
        '.........ollllo.',
        '........ollllo..',
        '..........mmmo..',
        '..........omo...',
        '................',
        '................',
        '................',
        '................',
        '................',
        '................',
        '................',
        '................',
    ];
    const metalHeadColors = (mat) => {
        const hc = HEAD_COLORS[mat];
        return {
            o: hc.d.map(channel => Math.round(channel * 0.36)),
            l: hc.l.map(channel => Math.min(255, Math.round(channel * 1.1))),
            m: hc.l.map((channel, i) => Math.round(channel * 0.58 + hc.d[i] * 0.42)),
            d: hc.d.map((channel, i) => Math.round(channel * 0.78 + hc.l[i] * 0.22)),
        };
    };
    // O ícone de bloco amostra a arte de verdade do tile, então precisa da mesma
    // fonte de pixels que o atlas usa. Ela é criada uma vez só.
    let fonteDeTiles = null;
    const pixelDoTile = () => (fonteDeTiles ??= createTilePixelSource());

    function spritePixels(kind, mat) {
        const key = kind + ':' + mat;
        if (spriteCache[key]) return spriteCache[key];
        if (kind === 'torch') return (spriteCache[key] = createTorchSpritePixels());
        // Bloco na barra/inventário: cubo isométrico de 32×32 (ver world-block-icons.js).
        if (kind === 'block') {
            const bloco = BLOCKS[Number(mat)];
            if (!bloco) return null;
            return (spriteCache[key] = createBlockIconPixels(bloco.tiles, pixelDoTile()));
        }
        // Cama: o ícone sai do próprio modelo (world-bed.js), como o do bloco.
        // Desenhar uma segunda arte só para a barra é o caminho curto para o
        // ícone e o bloco divergirem.
        if (kind === 'bed') {
            // `mat` é a cor da cama: o ícone é o modelo daquela cor, com o mesmo
            // enquadramento nas três (a silhueta não dança de uma para outra).
            const cor = BED_COLORS.includes(mat) ? mat : 'white';
            return (spriteCache[key] = createModelIconPixels(bedModelBoxes(cor), pixelDoTile(), {
                size: TILE_PX, yaw: 36, pitch: 30, scale: 14.8, center: [0.5, 0.38, 1],
            }));
        }
        // Cogumelo luminoso: o ícone é o **modelo** (raiz, haste, lamelas e chapéu
        // em níveis), desenhado com as mesmas caixas, as mesmas projeções e os
        // mesmos tiles do objeto no mundo — ícone e decoração não têm como divergir.
        if (kind === 'cave-mushroom') {
            // `mat` é a cor: `'red'`/`'blue'` escolhem o chapéu; os nomes antigos
            // (`turquesa`/`âmbar`) continuam valendo para o save e as chamadas
            // antigas, mapeados para o vermelho/azul da Etapa 2.
            const variante = (mat === 'blue' || mat === 'azul' || mat === 'âmbar' || mat === 'ambar') ? 1 : 0;
            return (spriteCache[key] = createModelIconPixels(glowMushroomBoxes(variante), pixelDoTile(), {
                size: TILE_PX, yaw: 36, pitch: 24, scale: 30, center: [0.5, 0.29, 0.5],
            }));
        }
        const armorSprite = copperArmorSprite(kind) || ironArmorSprite(kind) || goldArmorSprite(kind) || diamondArmorSprite(kind);
        if (armorSprite) return (spriteCache[key] = armorSprite);
        const mineralSprite = createMineralSpritePixels(kind, mat);
        if (mineralSprite) return (spriteCache[key] = mineralSprite);
        const g = Array.from({ length: 16 }, () => Array(16).fill(null));
        const put = (x, y, c) => { if (x >= 0 && x < 16 && y >= 0 && y < 16) g[y][x] = c; };
    
        if (kind === 'door') {
            // Sem este caso o item porta ficava com o ícone vazio, porque o
            // atlas só desenha itens que têm sprite definido.
            const doorPixels = [
                '................',
                '..DDDDDDDDDDDD..',
                '..DwwwwwwwwwwD..',
                '..DwwwwwwwwwwD..',
                '..DwwLLwwwwwwD..',
                '..DwwwwwwwwwwD..',
                '..DwwwwwwwwwwD..',
                '..DwwLLwwwwwwD..',
                '..DwwwwwwwwhhD..',
                '..DwwwwwwwwhhD..',
                '..DwwwwwwwwwwD..',
                '..DwwLLwwwwwwD..',
                '..DwwwwwwwwwwD..',
                '..DwwwwwwwwwwD..',
                '..DDDDDDDDDDDD..',
                '................',
            ];
            const doorColors = { D: [92, 60, 34], w: [150, 104, 62], L: [176, 128, 82], h: [226, 190, 96] };
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = doorColors[doorPixels[y][x]];
                if (color) put(x, y, color);
            }
            return (spriteCache[key] = g);
        }

        // Carvão vegetal: arte própria (madeira queimada, três gravetos). Antes ele era
        // uma elipse chapada e ficava quase igual ao mineral na barra de itens.
        if (kind === 'charcoal') return (spriteCache[key] = createCoalItemSpritePixels('vegetal'));

        // Maçã: pixel art desenhada na grade 16×16 (como a semente de trigo e
        // a porta): dois lobos com a covinha no topo, cabinho de madeira com
        // luz própria, folha diagonal em três tons grudada no cabinho e luz de
        // cima-esquerda (GUIA-DE-ARTE §5). O reflexo `4` fica 1 px para dentro
        // da borda, almofadado pelo meio-brilho `h` e pela luz quente `3` (sem
        // quadrado chapado no canto), a covinha marca `(7,6)` e a sombra desce
        // em meia-lua em dois níveis (`1` meia-sombra e `s` sombra funda fria)
        // abraçando a direita e a base arredondada. Contorno `O` tingido em
        // vinho profundo — nunca preto puro.
        if (kind === 'apple') {
            const applePixels = [
                '................',
                '............ll..',
                '........t.llmL..',
                '........tmmmLL..',
                '.......tTmLL....',
                '....OOO.OOO.....',
                '...O3hh13221O...',
                '...Oh4h32221O...',
                '...Oh432221sO...',
                '...O3h32221sO...',
                '...O2322211sO...',
                '...O122211ssO...',
                '...O1111ssssO...',
                '....OssssssO....',
                '.....OOOOOO.....',
                '................',
            ];
            const appleColors = {
                O: [96, 16, 26],      // contorno: vinho profundo tingido
                s: [136, 20, 34],     // sombra funda: rubi-vinho na base e direita
                '1': [172, 28, 39],   // meia-sombra: transição curva e covinha
                '2': [208, 42, 44],   // corpo: vermelho maçã vivo
                '3': [234, 76, 58],   // luz: escarlate quente
                h: [246, 128, 98],    // meio-brilho: halo suave do reflexo
                '4': [253, 194, 166], // brilho: reflexo lustroso no ombro esquerdo
                T: [98, 60, 26],      // cabinho na sombra
                t: [134, 86, 38],     // cabinho na luz
                L: [38, 94, 34],      // folha na sombra
                m: [66, 142, 52],     // folha corpo
                l: [112, 190, 78],    // folha na luz (topo)
            };
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = appleColors[applePixels[y][x]];
                if (color) put(x, y, color);
            }
            return (spriteCache[key] = g);
        }

        if (kind === 'wheat-seeds') {
            const seedPixels = [
                '................',
                '................',
                '........h.......',
                '.......hmd......',
                '........md......',
                '......hmd.......',
                '.....hmd........',
                '......md........',
                '.....hmd........',
                '......md........',
                '.......md.......',
                '........d.......',
                '................',
                '................',
                '................',
                '................',
            ];
            const seedColors = { h: [246, 220, 139], m: [203, 164, 79], d: [133, 99, 43] };
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = seedColors[seedPixels[y][x]];
                if (color) put(x, y, color);
            }
            return (spriteCache[key] = g);
        }
    
        if (kind === 'mofim-dust') {
            // Poeira de vaga-lume: uns grãos acesos espalhados, com halo fraco.
            const grains = [
                [5, 5, 2], [10, 4, 1], [3, 9, 1], [8, 9, 2], [12, 10, 1], [6, 12, 1], [11, 13, 1],
            ];
            for (const [gx, gy, size] of grains) {
                put(gx, gy, [255, 246, 190]);
                if (size > 1) {
                    put(gx + 1, gy, [250, 214, 118]);
                    put(gx, gy + 1, [236, 186, 86]);
                }
            }
            put(4, 6, [214, 158, 62]);
            put(9, 10, [214, 158, 62]);
            put(7, 13, [206, 148, 56]);
            return (spriteCache[key] = g);
        }

        if (kind === 'wool') {
            // Fardo irregular de 16 px: mesma fibra, sombra de volume na borda.
            for (let y = 2; y <= 13; y++) for (let x = 2; x <= 13; x++) {
                const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5);
                const edge = Math.max(dx, dy) > 4.5;
                if (dx + dy > 9.5 || (edge && hash2(x, y, 4471) < .24)) continue;
                const rgb = woolPixel(mat, x * 2, y * 2);
                const shade = edge ? .83 : .92 + .08 * (1 - y / 13);
                put(x, y, rgb.map(c => Math.round(c * shade)));
            }
            return (spriteCache[key] = g);
        }

        if (kind === 'mutton') {
            return (spriteCache[key] = createMuttonSpritePixels(mat === 'cooked'));
        }

        // As carnes: um naco de borda escura, duas veias de gordura clara e a
        // ponta do osso aparecendo no canto de cima. A silhueta é a **mesma**
        // para a crua e a assada — o que muda é a paleta (rosado → tostado) e as
        // marcas de grelha, porque o olho tem que reconhecer que é o mesmo
        // pedaço, só assado. As cores vêm de `world-meats.js`: bicho novo com
        // carne ganha o par de sprites só de entrar na tabela de lá.
        const coresCarne = MEAT_SPRITE_CORES[kind];
        if (coresCarne) {
            const cozida = mat === 'cooked';
            const paleta = cozida ? coresCarne.cooked : coresCarne.raw;
            for (let y = 3; y <= 12; y++) for (let x = 2; x <= 12; x++) {
                const dx = (x - 7) / 5, dy = (y - 7.6) / 4.4;
                const d = dx * dx + dy * dy;
                if (d > 1) continue;
                put(x, y, d > 0.6 ? paleta.borda : paleta.carne);
            }
            for (const [x, y] of [[5, 6], [6, 6], [7, 6], [5, 7], [6, 10], [7, 10], [8, 9]]) put(x, y, paleta.gordura);
            // A ponta do osso: em contato com o naco, senão ela flutua solta na
            // barra de itens (era o que acontecia com o desenho antigo).
            for (const [x, y] of [[10, 4], [11, 3], [12, 2], [12, 3], [11, 2], [11, 4]]) put(x, y, paleta.osso);
            if (cozida) {
                // Dois riscos de grelha na diagonal: é o que separa a assada da
                // crua mesmo a 16×16, na barra de itens.
                for (const [x, y] of [[4, 7], [5, 8], [6, 9], [7, 7], [8, 8], [9, 9]]) put(x, y, paleta.marca);
                put(3, 9, paleta.borda);
                put(9, 11, paleta.borda);
            }
            return (spriteCache[key] = g);
        }

        if (kind === 'shears') {
            // Arte da casa (ver GUIA-DE-ARTE.md): base fiel do sprite clássico
            // com 2 px nossos, lâminas de ferro e punho de tábua.
            const arteDaTesoura = createShearsSpritePixels();
            if (arteDaTesoura) return (spriteCache[key] = arteDaTesoura);
            // Desenho antigo, para nada quebrar se a arte sumir.
            const hc = HEAD_COLORS[mat] ?? HEAD_COLORS.iron;
            const blade = (x, y) => put(x, y, hc.l);
            for (let i = 0; i < 7; i++) {
                blade(3 + i, 2 + i);       // lâmina de cima (da esquerda para baixo)
                blade(12 - i, 2 + i);      // lâmina de baixo
            }
            for (let i = 0; i < 7; i++) {
                blade(4 + i, 3 + i);
                blade(11 - i, 3 + i);
            }
            // Pivô no meio e as argolas na ponta de baixo.
            put(7, 8, hc.d); put(8, 8, hc.d); put(7, 9, hc.d); put(8, 9, hc.d);
            for (const [x, y] of [[5, 11], [6, 12], [5, 12], [10, 11], [9, 12], [10, 12]]) put(x, y, hc.d);
            return (spriteCache[key] = g);
        }

        if (kind === 'stick') {
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = stickColors[stickPixels[y][x]];
                if (color) put(x, y, color);
            }
            return (spriteCache[key] = g);
        }

        if (kind === 'pickaxe') {
            // Arte da casa (ver GUIA-DE-ARTE.md e world-tool-textures.js): um
            // desenho só, uma paleta por material. Material fora da arte cai no
            // desenho antigo abaixo, para nada quebrar.
            const arte = createPickaxeSpritePixels(mat);
            if (arte) return (spriteCache[key] = arte);
            // Cabo em mapa separado para permitir ajustar a haste e a cabeça
            // sem que uma parte altere a silhueta da outra.
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = stickColors[pickaxeHandlePixels[y][x]];
                if (color) put(x, y, color);
            }
            const colors = metalHeadColors(mat);
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = colors[pickaxeHeadPixels[y][x]];
                if (color) put(x, y, color);
            }
            return (spriteCache[key] = g);
        }

        if (kind === 'shovel') {
            // Arte da casa (ver GUIA-DE-ARTE.md). Material fora da arte cai no
            // desenho antigo abaixo.
            const arteDaPa = createShovelSpritePixels(mat);
            if (arteDaPa) return (spriteCache[key] = arteDaPa);
            // A pá mantém o cabo diagonal do graveto; só a cabeça muda para a
            // silhueta compacta e arredondada da referência.
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = stickColors[pickaxeHandlePixels[y][x]];
                if (color) put(x, y, color);
            }
            const colors = metalHeadColors(mat);
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
                const color = colors[shovelHeadPixels[y][x]];
                if (color) put(x, y, color);
            }
            return (spriteCache[key] = g);
        }

        if (kind === 'sword') {
            const arteDaEspada = createSwordSpritePixels(mat);
            if (arteDaEspada) return (spriteCache[key] = arteDaEspada);
            // Fallback: desenha uma espada simples caso a arte de grade falhe.
            const hc = HEAD_COLORS[mat] || HEAD_COLORS.iron;
            const edge = [38, 30, 24];
            const sc = { h: [120, 78, 38], m: [98, 62, 28], d: [72, 45, 20] };
            for (let i = 0; i < 10; i++) { put(13 - i, 2 + i, i === 0 ? hc.l : i < 3 ? hc.m : hc.d); put(12 - i, 2 + i, hc.l); }
            for (let y = 11; y <= 14; y++) for (let x = 2 + (y - 11); x <= 4 + (y - 11); x++) put(x, y, sc.m);
            put(2, 11, edge); put(3, 11, edge); put(4, 11, edge); put(5, 11, edge);
            return (spriteCache[key] = g);
        }

        if (kind === 'axe') {
            // Arte da casa (ver GUIA-DE-ARTE.md). Material fora da arte cai no
            // desenho antigo abaixo.
            const arteDoMachado = createAxeSpritePixels(mat);
            if (arteDoMachado) return (spriteCache[key] = arteDoMachado);
            // Copia o trecho diagonal do próprio graveto; a cabeça é desenhada
            // depois e cobre a ponta, mantendo o encaixe de cada ferramenta.
            const offsetX = kind === 'axe' ? 0 : 2;
            const offsetY = kind === 'axe' ? 0 : -1;
            for (let y = 6; y <= 14; y++) for (let x = 0; x < 16; x++) {
                const color = stickColors[stickPixels[y][x]];
                if (color) put(x + offsetX, y + offsetY, color);
            }
        }
    
        const head = new Set(), add = (x, y) => head.add(x + ',' + y);
        if (kind === 'axe') {
            // Silhueta compacta em degraus do machado clássico. O gume abre
            // para a esquerda e a cabeça afunila até o encaixe do cabo.
            for (let x = 8; x <= 9; x++) add(x, 1);
            for (let x = 7; x <= 10; x++) add(x, 2);
            for (let x = 6; x <= 11; x++) add(x, 3);
            for (let x = 5; x <= 12; x++) add(x, 4);
            for (let x = 5; x <= 13; x++) add(x, 5);
            for (let x = 6; x <= 13; x++) add(x, 6);
            for (let x = 8; x <= 12; x++) add(x, 7);
            for (let x = 9; x <= 11; x++) add(x, 8);
        }
        if (head.size) {
            const hc = HEAD_COLORS[mat];
            for (const k of head) {
                const [x, y] = k.split(',').map(Number);
                if (kind === 'axe') {
                    const edge = !head.has((x - 1) + ',' + y) || !head.has((x + 1) + ',' + y) ||
                        !head.has(x + ',' + (y - 1)) || !head.has(x + ',' + (y + 1));
                    const shade = (amount) => hc.l.map((channel, i) => Math.round(channel * amount + hc.d[i] * (1 - amount)));
                    const outline = hc.d.map(channel => Math.round(channel * 0.55));
                    const bevel = x <= 7 && y >= 3 && y <= 6;
                    const socket = x >= 10 && y >= 6;
                    if (edge) put(x, y, outline);
                    else if (bevel) put(x, y, hc.l);
                    else if (socket || y >= 7) put(x, y, hc.d);
                    else if (y <= 2) put(x, y, shade(0.78));
                    else put(x, y, shade(0.48));
                } else {
                    const dark = !head.has((x + 1) + ',' + y) || !head.has(x + ',' + (y + 1));
                    put(x, y, dark ? hc.d : hc.l);
                }
            }
        }
        return (spriteCache[key] = g);
    }
    
    function createAtlasTexture() {
        const canvas = document.createElement('canvas');
        canvas.width = ATLAS_COLUMNS * TILE_PX;
        canvas.height = ATLAS_ROWS * TILE_PX;
        const ctx = canvas.getContext('2d', { alpha: true });
        ctx.imageSmoothingEnabled = false;
        const pixel = createTilePixelSource();
        for (const tile of Object.values(TILE)) {
            const { x: originX, y: originY } = atlasTileRect(tile);
            for (let x = 0; x < TILE_PX; x++) for (let y = 0; y < TILE_PX; y++) {
                const raw = pixel(tile, x, y);
                if (raw[3] === 0) continue;
                const c = raw.slice(0, 3).map(v => Math.max(0, Math.min(255, Math.round(v / 8) * 8)));
                ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
                ctx.fillRect(originX + x, originY + y, 1, 1);
            }
        }
    
        for (const item of Object.values(ITEMS)) {
            if (!item.sprite) continue;
            const pix = spritePixels(item.sprite.kind, item.sprite.mat);
            const { x: originX, y: originY } = atlasTileRect(item.iconTile);
            // Ícone de 16 px é dobrado (2×2); o de bloco já vem em 32 px e ocupa a
            // célula inteira, 1:1 — é o que dá o detalhe do cubo.
            const escala = Math.max(1, Math.round(TILE_PX / pix.length));
            for (let y = 0; y < pix.length; y++) for (let x = 0; x < pix.length; x++) {
                const c = pix[y][x];
                if (!c) continue;
                ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
                ctx.fillRect(originX + x * escala, originY + y * escala, escala, escala);
            }
        }
    
        const tex = new THREE.CanvasTexture(canvas);
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        return tex;
    }
    
    function createNoiseTexture(rgb, seed, jitter = 12) {
        const c = document.createElement('canvas');
        c.width = c.height = 8;
        const ctx = c.getContext('2d');
        const rnd = mulberry32(seed);
        for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
            const d = (rnd() * 2 - 1) * jitter;
            ctx.fillStyle = `rgb(${Math.round(rgb[0] + d)},${Math.round(rgb[1] + d)},${Math.round(rgb[2] + d)})`;
            ctx.fillRect(x, y, 1, 1);
        }
        const t = new THREE.CanvasTexture(c);
        t.magFilter = THREE.NearestFilter;
        t.minFilter = THREE.NearestFilter;
        t.generateMipmaps = false;
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    }
    
    return { spritePixels, createAtlasTexture, createNoiseTexture };
}
