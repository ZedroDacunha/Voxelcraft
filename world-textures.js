import { dryBushPixel, gravelPixel, sandPixel } from './src/textures/block-textures.js';
import { woolPixel } from './src/textures/wool-textures.js';
import { soilPixel, grassTopPixel, grassSidePixel } from './world-ground-textures.js';
import { trunkBarkPixel, trunkEndPixel } from './world-trunk-textures.js';
import { leafPixel, leafTopPixel, leafBottomPixel } from './world-leaf-textures.js';
import {
    STONE_ATLAS_FACE_CELLS, STONE_ATLAS_SOURCE_SIZE, loadStoneAtlasImage,
    stonePixel as stoneSidePixel, stoneTopPixel, stoneBottomPixel,
    stoneSideXPixel, stoneSideNegativeZPixel,
} from './world-stone-textures.js';
import {
    COBBLE_ATLAS_FACE_CELLS, COBBLE_ATLAS_SOURCE_SIZE, COBBLE_TILE_TO_FACE,
    loadCobbleAtlasImage, cobbleFacePixel,
} from './world-cobble-textures.js';
import {
    SANDSTONE_ATLAS_FACE_CELLS, SANDSTONE_ATLAS_SOURCE_SIZE, SANDSTONE_TILE_TO_FACE,
    loadSandstoneAtlasImage, sandstoneFacePixel,
} from './world-sandstone-textures.js';
import {
    CACTUS_ATLAS_FACE_CELLS, CACTUS_ATLAS_SOURCE_SIZE, CACTUS_TILE_TO_FACE,
    loadCactusAtlasImage, cactusFacePixel,
} from './world-cactus-textures.js';
import { hash2, mulberry32 } from './world-math.js';
import { PLANKS_PALETTE } from './world-wood-palette.js';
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
// - faixas horizontais de calcita/sedimento, ±9 % de tom (o projeto pede de
//   ±8 % a ±12 %): deposição em camadas, nunca banding de gradiente;
// - um leve escurecimento úmido na ponta de gotejamento — escurece, nunca
//   clareia, porque brilho branco estourado é proibido.
//
// As células vivem em `SPELEOTHEM_TEXTURE` (128 × 64, power-of-two), fora do
// atlas do mundo: um bake só, nenhum canvas por instância.
const SPELEOTHEM_BANDA = 0.09;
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
    return stoneSidePixel(x, y, alt);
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
// A arte da bancada agora é pixel-art autoral (32×32 por face), mantida como
// paleta + mapa de índices para ficar fiel ao desenho e leve no código. A
// decodificação é determinística e segue o mesmo contrato dos outros tiles:
// a função devolve [r, g, b] por coordenada.
// ---------------------------------------------------------------------------
export const CRAFT_PALETTE = Object.freeze({
    // Estrutura / moldura
    escuro: [61, 44, 28],
    sombra: [83, 57, 31],
    estrutura: [90, 61, 35],
    // Tampo e painéis
    madeira: [161, 113, 63],
    madeiraClara: [180, 130, 74],
    madeiraTopo: [192, 145, 86],
    // Realces e detalhes
    chanfro: [146, 112, 74],
    metal: [194, 207, 198],
    metalEscuro: [140, 156, 155],
    couro: [89, 66, 35],
    couroClaro: [149, 105, 59],
});

const CRAFT_PIXEL_ART_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function decodePixelArt(palette, rows) {
    const indexByCode = new Uint8Array(128);
    for (let i = 0; i < CRAFT_PIXEL_ART_ALPHABET.length; i++) {
        indexByCode[CRAFT_PIXEL_ART_ALPHABET.charCodeAt(i)] = i;
    }
    const decoded = rows.map((row) => {
        const out = new Array(row.length);
        for (let i = 0; i < row.length; i++) {
            const color = palette[indexByCode[row.charCodeAt(i)]];
            out[i] = color;
        }
        return out;
    });
    return (x, y) => {
        const cy = y < 0 ? 0 : (y > 31 ? 31 : y | 0);
        const cx = x < 0 ? 0 : (x > 31 ? 31 : x | 0);
        return decoded[cy][cx];
    };
}

const CRAFT_TOP_ART = decodePixelArt(
    [[61,44,28],[83,57,31],[192,145,86],[180,130,74],[146,112,74],[59,45,32],[170,119,66],[161,113,63],[108,72,39],[48,36,25],[142,96,52],[128,86,47],[90,61,35],[117,80,46],[87,75,58],[106,86,61]],
    [
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB',
        'ACCCCCCCCCCCCCCCCCCCCCCCCCCCCCCB',
        'ADEFGDDDDGGGGHHHHHHHHHHDDDDEFDIB',
        'ADFJFKKKHHHHHLLLLLLLLLLHHHHFJFIB',
        'ADLHMBBBBBBBBBBBBBBBBBBBBBBBDDIB',
        'ADLHMBBBBBBBBBBBBBBBBBBBBBBBDDIB',
        'ADLHMBKKKKKKBKKKKKKBKKKKKKBBKDIB',
        'ADLHMBKHHHLLBKHDHLHBKHHHHHBBKDIB',
        'ADLHMBKLNKHKBKHDNLHBKDDDNDBBKDIB',
        'ADLHMBKGGGHDBKHDGLHBKHHHHHBBKDIB',
        'ADLHMBKDDDDHBKHDGLHBKLLLLLBBKDIB',
        'ADLHMBKHGGGGBKHDGLHBKGGGGGBBKDIB',
        'ADLNMBBBBBBBBBBBBBBBBBBBBBBBKDIB',
        'ADKLMBKNDDDDBKHDHKLBKDDDDHBBHDIB',
        'ADKLMBKGGGGGBKHDHHHBKHHHHHBBDHIB',
        'ADKLMBKLLNLLBKHDGNHBKLNKLLBBDHIB',
        'ADKLMBKLLNLLBKHDGNHBKLNKLLBBDHIB',
        'ADKLMBKHHHHHBKHDGHLBKKHHHHBBDHIB',
        'ADKLMBKDDDDDBKHGGGGBKDDDDDBBDHIB',
        'ADKLMBBBBBBBBBBBBBBBBBBBBBBBDKIB',
        'ADKLMBKKKKKKBKKKKKKBKKKKKKBBDLIB',
        'ADKLMBKDHHGGBKHDGLHBKLLLLLBBDLIB',
        'ADKLMBKHHHHHBKHDGLHBKDDDDDBBGLIB',
        'ADHLMBKNLLLLBKHDGHLBKGGGGGBBGLIB',
        'ADHLMBKHGGGGBKHDDHLBKLGGGGBBGLIB',
        'ADHLMBBBBBBBBBBBBBBBBBBBBBBBGHIB',
        'ADEFDDDDDDDDDDDDDDDDDDDDDDDEFDIB',
        'ADEFDDDDDDDDDDDDDDDDDDDDDDDEFDIB',
        'ADFJFHHHHHHHHHHHHHHHHHHHHHKFJFIB',
        'ADLFLDDDDDDDDDDDDDHHKKKDDDDLFLIB',
        'AHBBBBBBBBBBBBBBBBBBBBBBBBBBBBHB',
        'OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOP',
    ]
);

const CRAFT_FRONT_ART = decodePixelArt(
    [[61,44,28],[54,47,29],[192,150,88],[83,57,31],[51,44,26],[43,39,26],[61,70,38],[138,156,79],[39,34,20],[131,94,51],[171,125,69],[163,119,66],[149,118,76],[66,55,36],[112,80,43],[123,141,72],[88,101,53],[23,24,16],[42,36,21],[145,103,55],[121,88,50],[56,46,30],[47,40,23],[30,28,17],[95,70,39],[181,135,76],[28,27,16],[86,64,36],[89,66,35],[63,43,28],[112,81,45],[56,65,62],[194,145,84],[194,207,198],[140,156,155],[89,104,105],[174,126,72],[227,232,215],[160,119,69],[143,103,57],[192,136,74],[113,69,40],[162,107,58],[149,105,59]],
    [
        'ABBBBBCCCCCCCCCCCCCCCCCCCCCCCCCD',
        'AEFGHIJJJKKKKLLLLLLLLJJJJJJMNJOD',
        'AEPQRSTTTTUULJJJJJJJJTTLLLLNVNOD',
        'AEWRXXYYYYYYYYYYYYYYYYYYYYYYNZOD',
        'AEWEXabbbbbbbbbbbbbbbbbbbbbcJLOD',
        'AZLZYddddefffffffffffffffffcJLOD',
        'AZLZYdggddfhhhhhhhhhhhhiiijcJLOD',
        'AZLZYdkebdjhlhhhhhlhhhhhlhhcJLOD',
        'AZLZYdkebdiiiiiiiiiiiiiiiiicJLOD',
        'AZLZYdkebdjiiiijiiiijiiiijicJLOD',
        'AZTZYdkkddfffffffffffffffffcJLOD',
        'AZTZYddddmfjfmfjfmfjfmfjfnfcJLOD',
        'AZTZYddddmfjfmfjfmfjfmfjfnfcJLOD',
        'AZTLYennnnmmmmmmmeeeeeeeeeJcJLOD',
        'AZTLYehhhhhddddddddddddfifJcJLOD',
        'AZTLYehniofoooooooooooofifJcJLOD',
        'AZZLYehefifpppdppdppdppfhfJcTLOD',
        'AZZLYehmmqfqqqqqqpqqqqqfifJcTJOD',
        'AZZTYehffffddddddddddddfifJcTJOD',
        'AZZUYeeeeemeeeeemeeeeeeeeeJcTJOD',
        'AZZUYeeeeemeeeeemeeeeeeeeeJcTJOD',
        'AZZUYemmdddddnfiffffffffnnJcTJOD',
        'AZZLYengkkkkgkfiiiiiliiileJcTJOD',
        'AZZLYemrrrrrrrfijjjjjjjjfmJcTJOD',
        'AZZLYenndddddefiffffffffnnJcTJOD',
        'AZZZYebeeeeebbbbbbbbbbbbbbecTJOD',
        'AZMNJZZZZZZZZZZZZZZZZZZZZZZMNJOD',
        'AZNVNKKKLLLLLLLLLLLLLLLLLLZNVNOD',
        'AZNVNKKKLLLLLLLLLLLLLLLLLLZNVNOD',
        'AZZNZLLLJJJJJJJJJJJJTTTJJJLZNZOD',
        'ATccccccccccccccccccccccccccccLD',
        'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD',
    ]
);

const CRAFT_SIDE_ART = decodePixelArt(
    [[61,44,28],[83,57,31],[192,145,86],[180,130,74],[146,112,74],[59,45,32],[161,113,63],[170,119,66],[128,86,47],[142,96,52],[108,72,39],[48,36,25],[117,80,46],[90,61,35],[87,75,58],[106,86,61]],
    [
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB',
        'ACCCCCCCCCCCCCCCCCCCCCCCCCCCCCCB',
        'ADEFGGGGGHHHHIIIIIIIIIIIIGGEFJKB',
        'ADFLFDDDDDDDDGGGGGGGGGGGGDDFLFKB',
        'ADDMNMGDGNHIGDNIJDGNIGJDNDGBJGKB',
        'ADDMNMGDGNHIGDNIJDGNIGJDNDGBJGKB',
        'ADDDNIGDGNHIGDNIJDGNIGDEFHGBIGKB',
        'ADGDNGGDGNHIGDNIJDGNIGDFLFGBIGKB',
        'ADDDNGDDGNHIGDNIJDGNIGDHFBDBIGKB',
        'ADDDNGMGINHIGDNIMDGNIDGIBMDBIGKB',
        'ADDDNGJGINHIGDNIJDGNDGJBNJDBIGKB',
        'ADDGNHDGINGIGDNGJDGDGJBGNGDBIGKB',
        'ADDGNHDGINDJIGNHDDDGJBDGNGDBIGKB',
        'ADJJNGGFLFGGGGHEFGIBIIIFLFIBIGKB',
        'ADJJNBBBFBBBBBBFLFBBBBBBFBBBIGKB',
        'ADJJNHDGINDJMGDHFBINIHMGNGDBIGKB',
        'ADJJNHDGINDJMGDHFBINIHMGNGDBIGKB',
        'ADDGNHDGINDJJDHIBJINIHJDNGDBIGKB',
        'ADHGNHDGGNDJDHIBDJINMIJDNGDBIGKB',
        'ADHINGJDGNDDIIBDGGINMIJDNGDBGIKB',
        'ADHINIJDGNDIGBNDHIGNGIJDNGDBGIKB',
        'ADHINIJDGDIJBGNDHIGNGIJDNGDBGIKB',
        'ADHGNIJFLFBGIHNDHIGNGIJDNDHBGIKB',
        'ADDGNIDIFBHIGDNDHGINGIGGNDGBGIKB',
        'ADDGNIIGBNHIGDNDDGINGGGGNDGBGIKB',
        'ADDGNIJBGNGIGDNGDGINGGJGNDGBGIKB',
        'ADEFIDDDDDDDDDDDDDDDDDDDDDDEFHKB',
        'ADEFIDDDDDDDDDDDDDDDDDDDDDDEFHKB',
        'ADFLFDDDDDDDDDGGGGGJJJJJJJJFLFKB',
        'ADDFDGGGGGGGGGIIIIIIJJJIIIIGFGKB',
        'AGBBBBBBBBBBBBBBBBBBBBBBBBBBBBIB',
        'OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOP',
    ]
);

const CRAFT_BOTTOM_ART = decodePixelArt(
    [[61,44,28],[161,113,63],[83,57,31],[128,86,47],[146,112,74],[59,45,32],[108,72,39],[48,36,25],[90,61,35],[142,96,52],[117,80,46]],
    [
        'ABBBBBBBBBBBBBBBBBBBBBBBBBBBBBBC',
        'ADEFBBBBBDDDDBBDDDDDDDDBBBBEFDGC',
        'ADFHFDDDDDDDGGBBBBBBBBBBDDDFHFGC',
        'ADDFIIIIIIIIIIIIIIIIIIIIIIIIFDGC',
        'ADDFIIIIIIIIIIIIIIIIIIIIIIIIFDGC',
        'ADDDIDBDDCDDBGCGBDDCDDBDCBDCGBGC',
        'ADDDIDBDDCDDBBCGBDDCDDBDCBDCGBGC',
        'ADDDDDDDDDDDDDDDDDDDDDDDDDDDBBGC',
        'ADDDIBBEFBBBBBBEFBBBBBDEFDDCBDGC',
        'ADGDICCCFCCCCCCCFCCCCCCCFCCCBDGC',
        'ADGDIGBDDCGDDBCGBDDCDGBDCBGCBDGC',
        'ADGDIGBDDCGDDBCDBDDCDDBDCBGCBDGC',
        'ADGDIGBDDCGDDBCDBDDCDDBDCBGCBDGC',
        'ADJDIGBDDCGDDBCDBBDCBDBDCBGCBDGC',
        'ADJDIGBDDCGDKBCDBBDCDDKDCBDCBDGC',
        'ADJDIGBDDCGDCBCBBBDCDDCDCBBCBDGC',
        'ADJDIGBDDCGDDBCBDDDCDGKDCBBCBBGC',
        'ADDGIGBDDCGDDBCBDDDCDGKDCDBCDBGC',
        'ADDGIDBBDCDDDBCBGDDCDGBDCBBCGBGC',
        'ADDGIDBBDCDDBBCBGDDCDGBDCBGCGDGC',
        'ADDGIDBBDCDDBBCBGDDCDGBDCBGCGDGC',
        'ADDGIDKBDCDDBBCBKDDCDGBDCKGCGDGC',
        'ADDGDDDDDDDDDDDDDDDDDDDDDDDDGDGC',
        'ADDGIDDEFDDDDDDEFDBBBBBEFDDCGDGC',
        'ADDGIDDFHFDDDDDFHFDDDDDFHFDCDDGC',
        'ADDGICCCFCCCCCCCFCCCCCCCFCCCDDGC',
        'ADDGIDBBDCDGBDCDBBDCDGBBCBDCDDGC',
        'ADFHFDDDDDDDDDDDDDDDDDDDDDDFHFGC',
        'ADFHFDDDDDDDDDDDDDDDDDDDDDDFHFGC',
        'ADDFDDDDDDDDDDDDBBBBJJJBBBBDFDGC',
        'AGCCCCCCCCCCCCCCCCCCCCCCCCCCCCDC',
        'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
    ]
);

function craftingTopPixel(x, y) {
    return CRAFT_TOP_ART(x, y);
}

function craftingSidePixel(x, y) {
    return CRAFT_SIDE_ART(x, y);
}

function craftingFrontPixel(x, y) {
    return CRAFT_FRONT_ART(x, y);
}

function craftingBottomPixel(x, y) {
    return CRAFT_BOTTOM_ART(x, y);
}

// Fornalha: pixel-art autoral (32×32) no novo molde de pedra — frente vazia,
// carvão apagado, madeira apagada, 8 quadros de fogo de carvão, 8 quadros de
// fogo de madeira, lateral, tampo com chaminé e base em lajes.
export const FURNACE_PALETTE = [[24,25,29],[35,35,37],[47,47,51],[79,53,38],[63,64,70],[70,72,78],[74,76,82],[78,81,86],[121,81,50],[83,85,91],[86,89,95],[90,92,97],[91,94,101],[95,97,102],[95,99,107],[98,101,107],[172,132,91],[100,103,111],[102,103,108],[102,105,113],[104,106,112],[104,107,116],[105,108,114],[104,109,115],[105,109,116],[105,109,118],[106,109,116],[106,110,117],[108,110,115],[107,111,119],[110,113,120],[114,115,120],[115,118,125],[120,124,132],[125,128,136],[132,136,144],[57,35,28],[87,40,25],[180,78,35],[59,58,61],[66,67,72],[234,126,43],[124,53,28],[82,83,88],[86,87,92],[89,90,94],[89,92,101],[94,97,104],[100,100,104],[99,102,109],[104,104,109],[103,106,112],[106,107,112],[106,109,115],[108,109,114],[111,115,123],[118,121,127],[139,119,106],[124,128,137],[252,212,108]];

const FURNACE_FRONT_ART = decodePixelArt(FURNACE_PALETTE, [
    'jjjjMiihhhhhihhhihhhijjhhhhRihid',
    'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
    'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
    'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
    'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
    'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
    'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
    'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
    'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
    'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
    'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
    'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
    'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
    'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
    'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
    'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
    'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
    'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
    'jZLFOPJPRGCBBBBBBBBBBCMSSJSPHhWO',
    'jZOFMMKTRAAAAAAAAAAAAAAcWHNNHgdO',
    'hZTENUOKCAAAAAAAAAAAAAACJNLJHgTO',
    'iZTFPTbbCAAAAAAAAAAAAAACgUWUJgeO',
    'jdRFPWafCAAAAAAAAAAAAAACgaUSJhbO',
    'jTMFORgbCAAAAAAAAAAAAAACWWWNHgaP',
    'hdTEHNOHCAAAAAAAAAAAAAACHNJHGgWL',
    'jZTFMbgdCAAAAAAAAAAAAAACgeaPJgcM',
    'gRLELTbgCBBBBBBBBBBBBBBChWUKFSNJ',
    'ORTKGTPeEBBBBBBBBBBBBBBEgVNFNPPK',
    'iZdiGGKJJPTTPPKEEJTVTeeNJJGLiecP',
    'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
    'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
    'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
]);

const FURNACE_FRONT_COAL_ART = decodePixelArt(FURNACE_PALETTE, [
    'jjjjMiihhhhhihhhihhhijjhhhhRihid',
    'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
    'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
    'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
    'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
    'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
    'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
    'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
    'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
    'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
    'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
    'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
    'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
    'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
    'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
    'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
    'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
    'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
    'jZLFOPJPRGCBBBBBBBBBBCMSSJSPHhWO',
    'jZOFMMKTREBBBBBBBBBBBBHcWHNNHgdO',
    'hZTENUOKCBBBBBBEEBBBBBBCJNLJHgTO',
    'iZTFPTbbCBBBBBCEFCBBBBBCgUWUJgeO',
    'jdRFPWafCBBBGCBECBCCBBBCgaUSJhbO',
    'jTMFORgbCBBCCGCCCCJEBBBCWWWNHgaP',
    'hdTEHNOHCBEECBBBBBCBEEBCHNJHGgWL',
    'jZTFMbgdCBJECBECCFBGEJBCgeaPJgcM',
    'gRLELTbgCCBECBCCCCBBFCBChWUKFSNJ',
    'ORTKGTPeEEBCBJCCCBGCBBFEgVNFNPPK',
    'iZdiGGKJJPTTPPKEEJTVTeeNJJGLiecP',
    'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
    'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
    'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
]);

const FURNACE_FRONT_WOOD_ART = decodePixelArt(FURNACE_PALETTE, [
    'jjjjMiihhhhhihhhihhhijjhhhhRihid',
    'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
    'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
    'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
    'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
    'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
    'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
    'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
    'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
    'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
    'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
    'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
    'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
    'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
    'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
    'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
    'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
    'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
    'jZLFOPJPRGCBBBBBBBBBBCMSSJSPHhWO',
    'jZOFMMKTRCBBBBBBBBBBBBGcWHNNHgdO',
    'hZTENUOKCBBBBBBBBBBBBBBCJNLJHgTO',
    'iZTFPTbbCBBBBBBBBBDBBBBCgUWUJgeO',
    'jdRFPWafCBBBDDDBIDIIBBBCgaUSJhbO',
    'jTMFORgbCBDCBDIIIIDDDBBCWWWNHgaP',
    'hdTEHNOHCBDBIIIIDDDIDDBCHNJHGgWL',
    'jZTFMbgdCBDIIIIDBDIIIIBCgeaPJgcM',
    'gRLELTbgCBQQDDBIIDDDQQDChWUKFSNJ',
    'ORTKGTPeEEDIDEDQQQFCDIFEgVNFNPPK',
    'iZdiGGKJJPTTPPKEEJTVTeeNJJGLiecP',
    'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
    'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
    'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
]);

const FURNACE_SIDE_ART = decodePixelArt(FURNACE_PALETTE, [
    'jjjjKiihhhhhihhhihhhijjhhhhRihiY',
    'ieddJgdeZZZZZZZZZZZZZZZZeZRVbRbO',
    'hTTaJTTTTPMTRRRRTRRRROOTTTMRVYVO',
    'iXVTFEEEEEEEEEEEEEEEEEEEEEEMdabK',
    'JKHFEJJKJKKKMKKFFMOLKJKKJKJFHHGF',
    'igfEJKPTPVTZZZTMOZVTTTYRTVLJFigP',
    'hbTEKOYOTZZZZdVONdedZZZZdPVKGgdO',
    'ibTEMYYVVTVeedZONZZdZZTZeZVKGgdP',
    'ifTELVTXXTaVVTOKJVTVOVZVVZRJGhbM',
    'jbTEFJKKHHHHHGGFEHJHGHJJHHFFHjbO',
    'idTFRhggbGiihhiihgihgMPjhheOJgZO',
    'idOGPYZZbJidZdZZZZZZZOVeZZYOJggP',
    'hbNFOaUYYJiZZMOTZZgdZORZZPTTJgdM',
    'haTGOdYYTHhZZTVZZZdeZOMYVMTOJgZO',
    'hXTGKTYROFaZTRTVOVZZZKKRVVVOJhdP',
    'iUTEGGHJFEFHGGGGHJKKKFEHMNJFJidO',
    'hbREKeXNLRdeUROGGeYYZZVROMMGGgZO',
    'hbMEPTTaedYgbbaLYfbbZZZZRVZOGgdO',
    'iYMENOYXWYTaaPTONYebRVRZZZVOGhXO',
    'ibOEMYWPUaabdRWPPebTPPVZZeYOGgdO',
    'haRENWWWeaaeWWWLNaTNRdYbeYTLGgVO',
    'iaTEFKLMPOOLNOMFFOOMLOPRNKJHGgdP',
    'jdUEHNPNLENSPPNNNPPPKEFgaRMHJibO',
    'jWNFPccccHjfdaaedbbbYNUheeYOJgbP',
    'hcUGNUUcaHgaaaWaabgYbMSeaXYOJgbL',
    'icUGLWcUWHfaTYdaWWdbPKNbedTKJgYM',
    'hSLFKSSWSHWWWWXYRRYYTMHYYWNKGRNJ',
    'NSWNFJNPJELUPLPYXXaaLGFLPKJFNPPK',
    'icehGHKHGHHGHHHGHHHJJGGGGGFLjebP',
    'iaeWGigghgggggggggggggigggeTbRbR',
    'hSUcGfdbdWbdddedbaYbddaYZYMTbebM',
    'UPPMFNONNPPNOPOOOOLOOOPOKMJHPPMJ',
]);

const FURNACE_TOP_ART = decodePixelArt(FURNACE_PALETTE, [
    'jjjjLiihhhhhihhhihhhijjhhhhRihid',
    'ieddKgdfbdbbbbbddZZZbZdZeZRVZRdO',
    'hVVbJRTTTPMTTTTTTTTTTOOTTTMRVVTO',
    'iaaWGFGGGGFGGFFEFGGFFFGGGGFMeYZL',
    'JKGFGKLKPUWSUUPGJNPRTTOOOMMGGHHF',
    'igaFMUUSaaaaaacJcWaYYYXYXTOKHigN',
    'hbTGOWUaWaaPaaaNgaaeYYYYXVRMKgdO',
    'hbTGLNaUccafaaWPeWYaYYYYVVVRJgdR',
    'ifUGPaaWgaYWcUSJLUaRYYYYMPXXJhdM',
    'jbTGTaacWSWUSNJFGKMPRWeWRRXXJidO',
    'hdTGaaaaXceeWULJHHLUUKTXXXXPJgdO',
    'hdPGOaaUUUcUSSSPPMPPUKOXXXXPJggO',
    'hbOGTURacPcSCCCCCCCCfKOXXXXXJgZM',
    'hbTFaaWaULUSCBBBBBBChKMPbbXTKgZO',
    'haTGNaWUMJSPCBBBBBBChJJNVWXTJhdO',
    'iWTEJPPSJFJMCBBBBBBCgHFMWVPHHidO',
    'hbTEKUgfMFLPCBBBBBBCgGEKWPNFGgdO',
    'hbMFSbWaPKWSCBBBBBBCaHHPWYYPJgbO',
    'ibMFRWWWUNeSCBBBBBBCgJJOXebRJhVO',
    'jbOGXXTWaUcSCCCCCCEEgHNXeYYRJgdO',
    'hbTGaaddaPWchhfeefhhWHOXYVTRJgVO',
    'ibTGaTYWWWLKJJGGGGHHHFOVVOVTJgeO',
    'jdTGaYTWWRUMKGFEFHJLLOTVYYYPJhbO',
    'jWMGPaaaPSWWROLGNPRbVVVVYZVKJgbP',
    'haUGNTaaddaXWWRLTXTZeVVRhZRRJgbL',
    'ibUGMUaaaWYYeWXKVdZZdVYdZRTMJgZM',
    'hRMFMUSRaWYaYWXJRVVVVVVTYTRMGTOJ',
    'NPUNFLPUUWXYYPLFHORRVVPLPNLGMORL',
    'ibehGHJKKMMMKJHGGJJKNMKJJJHLjdWO',
    'iYeaGhgghgggggggggggghigggdTYTdP',
    'iTTaGgdbaTbbbbdbZZZZZZZZZZMRYeWM',
    'TPRMFLONOPPNOONPOOLOOOOOLMHHPPMJ',
]);

const FURNACE_BOTTOM_ART = decodePixelArt(FURNACE_PALETTE, [
    'jiiiJhhhhhhhhhiKRihhiihiihgPihif',
    'iXRXJgbYYTaXYabLWbYYYaZZbbPWbTUP',
    'hYTXHORRRNMORRRHJRRRRMPRRRKPYXRO',
    'hbaTFFFFFFEEFFFFFGGGGGFFFFFJXXRP',
    'HKHFFJNOTMERdTbedehebeVPROMGFJKG',
    'hgVFKMMRXWHeTUdVZZaYYYTVVRTMHigO',
    'hbUFRORPTYHTPRXYZZTTVVTYVVROJgZO',
    'hbTFPTWTbTGPfbddZZZYVTPRYZVOJgZM',
    'hbPFTPXReTLgXVZTVVVVVTTgYTZRJhVK',
    'hbOFOYYYYUNgZZXeVVTVVVZZVVZOJjdM',
    'jYOFROYYYRKeZZVVVVVVVZVVdTZLHiTO',
    'hbMFTeYNabKgZZVVVVVVVORVVZZOHgdP',
    'haPGWYWbbYKeggVVVVVVTRZZVTRMKidO',
    'hPRGTaTddTLgYVVRVVVRVVZZVPOKJgdO',
    'hWSFPaTVXPHUVVVZVVTRRVZTTRNKJYbP',
    'KLGEGHGHHGEGJKHFHKHGHHHFGGJHEJMH',
    'SfNEPeeRWddeeeOKKTeeJEVTbdOHEWeJ',
    'iaTGheWUbYYZZZdhheZdRMieddYRJgbP',
    'hcSHeUefYYTXZZZZZZedTObPeaUNKgeP',
    'haNHfUbaYYNTZZZZZZgZOOYgaUaPJgdP',
    'icPFecTadaTYZZegZZZZJOaaVRaPJgaP',
    'jeUGUaaadYYYYZddZZTZKNYaWaWPJiaP',
    'hcNGWaaWYYYYdbYYbbbYRNdaaSWPJgcP',
    'hcLGNSaWWWYedbYTTbYTLOebXecNJccP',
    'icUGNWWNcWYYYYTOdYWNNJdWaaPPJfcP',
    'jcSGPUUPPWYYYYYWWWPUSJWWPcULJfWL',
    'cNKFLNSSWWWUTWWWWNWWLKSPSSPKGSPK',
    'LSUNFKNKPNLNSWOMKNSPHFNMNKKGNPSL',
    'icchGHJJJHJJKKKFFJJJHGHJJJGLjcWP',
    'ieUcGiggiigggegLShgggghgffcScUcN',
    'hcUcGgcbdddUcebMeccSccUWccMSccUN',
    'SPPNFNPPNPPPPPPHKPPPPPPPPPHJSPNK',
]);

export const FURNACE_COAL_ON_FRAMES = [
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRGCBBBBBBBBBBCMySJSPHhWO',
        'jZOFMMKTxCAAAAAAAAAAAAH2WHNNHgdO',
        'hZTENUOKCAAAAAAAAAAAAAACJNLJHgTO',
        'iZTFPTbbCAAAAAAAAAAAAAACgUWUJgeO',
        'jdRFPWafCAAAAAABCCAAAAACgaUSJhbO',
        'jTMFORgbCABAABABCCBAAAACWWWNHgaP',
        'hdTEHNOHCAABnnnBpCnnAAACHNJHGgWL',
        'jZTFMbgdCAnnBGCBBBHGBCACgeaPJgcM',
        'gRLELTbgCACrCCnnrBCBrCBChWUKFSNJ',
        'ORTKGTPenEBCBnCtnCEBBCongVNFNPPK',
        'iZdiGGKJJPTTPxKoEJTVTeeNJJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRwCBBBBBBBBBBCMySJSPHhWO',
        'jZOFMMKTxDAABBkkklBBABG2WHNNHgdO',
        'hZTENUOKnABBkkkkkkkkBAACJNLJHgTO',
        'iZTFPTbbDABkkkklkkkkBBACgUWUJgeO',
        'jdRFPWafDBkkkkllllkkkBACgaUSJhbO',
        'jTMFORgbDBkkkkllpDDkkBACWWWNHgaP',
        'hdTEHNOHDAkkFrImqqFFkBACHNJHGgWL',
        'jZTFMbgdDAnEkpDppmIICnACgeaPJgcM',
        'gRLELTbgDACNlm7mpmqktCBChWUKFSNJ',
        'ORTKGTPeDFAnDIkmonQDBCFngVNFNPPK',
        'iZdiGGKJr2f5w5NrEEi44weNJJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPR5CBBBkkkkBBBCMySJSPHhWO',
        'jZOFMMKTxDBBkkklkmkkBBr2WHNNHgdO',
        'hZTENUOKDBBkkplmlllkkBBCJNLJHgTO',
        'iZTFPTbbDBkklllplllkkkBngUWUJgeO',
        'jdRFPWafDBkklmp7mqlkkkBDgaUSJhbO',
        'jTMFORgbDBklqpp7qqDkkkBDWWWNHgaP',
        'hdTEHNOHDBkkFrpppmIGkkBDHNJHGgWL',
        'jZTFMbgdDBoFCpqp7pDmkFBDgeaPJgcM',
        'gRLELTbgDBDmqm7ImmmlpoBDhWUKFSNJ',
        'ORTKGTPeDIBnlmnpGDpqknFngVNFNPPK',
        'iZdiGGKJr55555wtnn555yf5JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPR5CBkklqkkkkBB5ySJSPHhWO',
        'jZOFMMKT2qBklllmlllkkkI2WHNNHgdO',
        'hZTENUOKDBklqqmpmqplkkBDJNLJHgTO',
        'iZTFPTbbDkklqqpppmmplkkDgUWUJgeO',
        'jdRFPWafDkllpqp7pqqplkkDgaUSJhbO',
        'jTMFORgbDklqpp77mqp7qlkDWWWNHgaP',
        'hdTEHNOHDklpIIpmm7IImlkDHNJHGgWL',
        'jZTFMbgdDkIFDpqm7pDmIIkDgeaPJgcM',
        'gRLELTbgDkDpqm7qmpplpIBDhWUKFSNJ',
        'ORTKGTPeDIkEqmopIDpmlnIngVNFNPPK',
        'iZdiGGKJt555w55ICn555555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQCBkklmllkkkB5ySJSPHhWO',
        'jZOFMMKT5qkklpmpqqmlkkq5WHNNHgdO',
        'hZTENUOKDkkmqqmppmqqlkkDJNLJHgTO',
        'iZTFPTbbDkllmqm77mqplkkDgUWUJgeO',
        'jdRFPWafDkllpm777pmpllkDgaUSJhbO',
        'jTMFORgbDkqp7p77mqp7mlkDWWWNHgaP',
        'hdTEHNOHDkq7IIpmp7ImplkDHNJHGgWL',
        'jZTFMbgdDkIIIpmp77DmDIkDgeaPJgcM',
        'gRLELTbgDBDpqm7mmpmqpDADhWUKFSNJ',
        'ORTKGTPeDIkoqmDpIDpmlnIDgVNFNPPK',
        'iZdiGGKJr555I55ICD555555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQCBklmmllqkkBQySJSPHhWO',
        'jZOFMMKT5qkklmm7mqplkkIfWHNNHgdO',
        'hZTENUOKDkklqqqp7ppqlkkDJNLJHgTO',
        'iZTFPTbbqkllqqqp77qqlkkDgUWUJgeO',
        'jdRFPWafqkllpq77pqmqmlkDgaUSJhbO',
        'jTMFORgbDklmpp77mqpqplkDWWWNHgaP',
        'hdTEHNOHDkqpII7p77ImplkDHNJHGgWL',
        'jZTFMbgdqkIIIpqm77DmIIkDgeaPJgcM',
        'gRLELTbgDkDpqm7qppmlpIkDhWUKFSNJ',
        'ORTKGTPeDIAoqmDpIDpmlnIDgVNFNPPK',
        'iZdiGGKJr55Qw55ICD555w55JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQBklllmqllkkkQySJSPHhWO',
        'jZOFMMKT5qkklqppqqqqlkq5WHNNHgdO',
        'hZTENUOKDkklqqp7pmpqlkkDJNLJHgTO',
        'iZTFPTbbqklqqqq77pqqqlkqgUWUJgeO',
        'jdRFPWafqkqqpq777pqpqlkqgaUSJhbO',
        'jTMFORgbDklp7p777mp7plkDWWWNHgaP',
        'hdTEHNOHqkq7II7pp7IppqkIHNJHGgWL',
        'jZTFMbgdqkqIIpm777ImIIkDgeaPJgcM',
        'gRLELTbgDkDpqp7mm7mlpIkDhWUKFSNJ',
        'ORTKGTPeDmAoqpDpIDpmlnIDgVNFNPPK',
        'iZdiGGKJr555555ICD555555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQkkmlmQllqlkkQySJSPHhWO',
        'jZOFMMKT5qllqq77qqppqlq5WHNNHgdO',
        'hZTENUOKDklpqp777pp7llkDJNLJHgTO',
        'iZTFPTbbIlp7mq77777qqqlqgUWUJgeO',
        'jdRFPWafIlmp7p77777pp7lqgaUSJhbO',
        'jTMFORgbIlq77p77777777lqWWWNHgaP',
        'hdTEHNOHIkp7Qq7777pm77kqHNJHGgWL',
        'jZTFMbgdqkpqq7q777IpIqkqgeaPJgcM',
        'gRLELTbgDkqpmp7qpppq7IkDhWUKFSNJ',
        'ORTKGTPeDmkGqpDpIIpmqDIDgVNFNPPK',
        'iZdiGGKJt55QQ55IDD555555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
];

export const FURNACE_WOOD_ON_FRAMES = [
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRGCBBBBBBBBBBCMySJSPHhWO',
        'jZOFMMKTxnBBBBBBBBBBBBH2WHNNHgdO',
        'hZTENUOKCAAAABBBBBBBAABCJNLJHgTO',
        'iZTFPTbbCABABBBkkBDABBBCgUWUJgeO',
        'jdRFPWafCBABDDDkmDIIBBBCgaUSJhbO',
        'jTMFORgbCAkkkkIqmIDkkBBCWWWNHgaP',
        'hdTEHNOHCBkkIIIIDkkDkkBCHNJHGgWL',
        'jZTFMbgdCADIIIIDkDDIIIACgeaPJgcM',
        'gRLELTbgCBIQDDkDIDkDQQkChWUKFSNJ',
        'ORTKGTPenEkIknkQQQEkDInngVNFNPPK',
        'iZdiGGKJJPTTPxKonJTVTeeNJJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRwCBBBBBBBBBBCMySJSPHhWO',
        'jZOFMMKTxDBBBBkkkDBBBBH2WHNNHgdO',
        'hZTENUOKnBBBkkkkkkkkBBBCJNLJHgTO',
        'iZTFPTbbDBBkkkkkkkIkBBBCgUWUJgeO',
        'jdRFPWafDBBkIDqlIqIIkBBCgaUSJhbO',
        'jTMFORgbDBDDkDIImIDDDkBCWWWNHgaP',
        'hdTEHNOHDBDkmIIpqlDIkkACHNJHGgWL',
        'jZTFMbgdDBDIIImpppIIIIACgeaPJgcM',
        'gRLELTbgDBIQql7ImqqlQQkChWUKFSNJ',
        'ORTKGTPeDGkIDqlQQQIDDInngVNFNPPK',
        'iZdiGGKJt2f5y52IDriif2eNJJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPR5CBBBkkkkBBBC4ySJSPHhWO',
        'jZOFMMKTxDBBkkkkkqkkBBr2WHNNHgdO',
        'hZTENUOKDBBkkmlmllkkkBBCJNLJHgTO',
        'iZTFPTbbDBkkkllpllIkkkBngUWUJgeO',
        'jdRFPWafDBkkmpppmqIIkkBDgaUSJhbO',
        'jTMFORgbDBllqpmmmmqDDkBDWWWNHgaP',
        'hdTEHNOHDkDkIImpmpqIDlkDHNJHGgWL',
        'jZTFMbgdDBDmIIp77pIIIIBDgeaPJgcM',
        'gRLELTbgDkIQqqpqIqmlQQkDhWUKFSNJ',
        'ORTKGTPeDtkIlqlQQQQqlIGngVNFNPPK',
        'iZdiGGKJt2f5555IDI5552ffJJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPR5CBkkmDkqkkBB5ySJSPHhWO',
        'jZOFMMKT2qkkkllplmllkkI2WHNNHgdO',
        'hZTENUOKDBkkllqpmqqpkkBDJNLJHgTO',
        'iZTFPTbbDkklmqp7pqpqlkkDgUWUJgeO',
        'jdRFPWafDkllmm777mpmlkkDgaUSJhbO',
        'jTMFORgbDklpp77ppIqpmlkDWWWNHgaP',
        'hdTEHNOHDkllIIIIImIqmlkDHNJHGgWL',
        'jZTFMbgdDkqmmIIq7mqIIIkDgeaPJgcM',
        'gRLELTbgDkIQqqpqImmlQQkDhWUKFSNJ',
        'ORTKGTPeDIkIlmlQQQpqlIrngVNFNPPK',
        'iZdiGGKJt555w52IDI555555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQCBkkqmllklkBQySJSPHhWO',
        'jZOFMMKT5qkklllmplmlkkI5WHNNHgdO',
        'hZTENUOKDkkllqqppmqmlkkDJNLJHgTO',
        'iZTFPTbbDkklpqp7ppmplkkDgUWUJgeO',
        'jdRFPWafDklm7pp777ppllkDgaUSJhbO',
        'jTMFORgbDkmp77p7pmp7mlkDWWWNHgaP',
        'hdTEHNOHDkm7mm7pmpqmplkDHNJHGgWL',
        'jZTFMbgdDkqmmIIm77qIIIkDgeaPJgcM',
        'gRLELTbgDAIQqqpqmmmlQQkDhWUKFSNJ',
        'ORTKGTPeDIkIlqlQQQmqlIIDgVNFNPPK',
        'iZdiGGKJt55Qw55IDI555555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQCBklmkllkkkB5ySJSPHhWO',
        'jZOFMMKT5qkklpppqqqlkkIfWHNNHgdO',
        'hZTENUOKDkkllqp7pppqlkkDJNLJHgTO',
        'iZTFPTbbIkllqqmp77mmlkkDgUWUJgeO',
        'jdRFPWafIklqmq77mppqplkDgaUSJhbO',
        'jTMFORgbDklpp777m7pmplkDWWWNHgaP',
        'hdTEHNOHDkqqIqmq77IqplkDHNJHGgWL',
        'jZTFMbgdqkqmIIqp77qmIIkDgeaPJgcM',
        'gRLELTbgDkIQqmpqmmmlQQkDhWUKFSNJ',
        'ORTKGTPeDIkIlmkQQQpqlIIngVNFNPPK',
        'iZdiGGKJs55Q555IDIQ55y55JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQBkkqllllkkkkQySJSPHhWO',
        'jZOFMMKT5qkklppqmqlllkI5WHNNHgdO',
        'hZTENUOKDkklqqp7pmqplkkDJNLJHgTO',
        'iZTFPTbbIklqqqq77ppqmlkqgUWUJgeO',
        'jdRFPWafIkqqpq777pqpqlkqgaUSJhbO',
        'jTMFORgbDkqp77777mppmlkDWWWNHgaP',
        'hdTEHNOHIkq7qIm77mIm7qkDHNJHGgWL',
        'jZTFMbgdqkmmqQp77pImIIkDgeaPJgcM',
        'gRLELTbgDkmQqmmqm7mlQQkDhWUKFSNJ',
        'ORTKGTPeDQkIlmkQQQpmlIIDgVNFNPPK',
        'iZdiGGKJt555555IDDj55555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
    decodePixelArt(FURNACE_PALETTE, [
        'jjjjMiihhhhhihhhihhhijjhhhhRihid',
        'ieddKgdedddbbZZZZZZbbaaZebRTbRbO',
        'hVYYJRTTTPMTTRRTTTTTRPPTTTMRTVUO',
        'iTXTFEEEEEEEEEEEEEEEEEEEEEENeaaK',
        'KKGFEHKKKNPHLMMMOMLGJLNNMKHFHHGE',
        'hgeEGMdaWWUPfaYWbcULfPNcSPMHHigO',
        'hZTFMURWWNWLJJJJJJHEcUecUSaLJgeP',
        'hYTFPRUbacPHBBBBBBBBSScWPcaUKgbP',
        'igTGMdecaPCBBBBBBBBBBCgWccUNJibK',
        'jZTEJLKHHKCBBBBCCCCCBCSKLKHGGjdO',
        'idTGUgeHccCCEEEEEEFECCgNNhhWKgaP',
        'hdPGNTaLfUScSeffffcSeUfcNeaPKgeP',
        'ibNFKaeHScccPNPLNLLPWUUNPcWLHgaM',
        'hbTEKcUNPUcWULLKJHHNfcWNPcWKHgaO',
        'hYTGgfaWffWUSSLLKJNPcccccccgJhbP',
        'iVTGTYafecUSJHFFFGHGKScecNUcJibP',
        'hZTFJLLLKKJFEEEEEEEEGJLKJJMKJgbP',
        'hZMEEEEEEECBBBBBBBBBBCEEFEEEHgbP',
        'jZLFOPJPRQkkmlmQllqlkkQySJSPHhWO',
        'jZOFMMKT5qllqq77qqpplDq5WHNNHgdO',
        'hZTENUOKDklpqp777pp7llDDJNLJHgTO',
        'iZTFPTbbIlp7mq777p7qqqlIgUWUJgeO',
        'jdRFPWafIlmp7p777777p7lIgaUSJhbO',
        'jTMFORgbIlq77777777777kIWWWNHgaP',
        'hdTEHNOHIkp7Im7777pm77kqHNJHGgWL',
        'jZTFMbgdIk7qm7q777IpqqkqgeaPJgcM',
        'gRLELTbgDkIQqp7lmppqQQkDhWUKFSNJ',
        'ORTKGTPeDmkIqplQQQpmlIIDgVNFNPPK',
        'iZdiGGKJt55Q555IDI55Q555JJGLiecP',
        'hZgZFVihiihhhjjhhhhhhhhghieUaSaS',
        'hRRZFdZZddZZVVVZZZTVRRXYabMPcfaM',
        'TOOMEJKKKKJMMKKKJJMMJKKKMJHHPPMJ',
    ]),
];

const furnaceFrameCache = new WeakMap();
const furnaceQuant = (v) => Math.max(0, Math.min(255, Math.round(v / 8) * 8));
function bakeFurnaceFrameImageData(ctx, fn) {
    const img = ctx.createImageData(TILE_PX, TILE_PX);
    const d = img.data;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const rgb = fn(x, y);
        const o = (y * TILE_PX + x) * 4;
        d[o] = furnaceQuant(rgb[0]);
        d[o + 1] = furnaceQuant(rgb[1]);
        d[o + 2] = furnaceQuant(rgb[2]);
        d[o + 3] = 255;
    }
    return img;
}
/** Atualiza in-place os tiles animados de fogo da fornalha no canvas do atlas. */
export function updateFurnaceAtlasFrames(atlas, coalFrame = 5, woodFrame = 5) {
    const canvas = atlas?.image;
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    const ci = Math.max(0, Math.min(FURNACE_COAL_ON_FRAMES.length - 1, coalFrame | 0));
    const wi = Math.max(0, Math.min(FURNACE_WOOD_ON_FRAMES.length - 1, woodFrame | 0));
    let state = furnaceFrameCache.get(atlas);
    if (!state) {
        const ctx = canvas.getContext('2d', { alpha: true });
        if (!ctx || typeof ctx.createImageData !== 'function' || typeof ctx.putImageData !== 'function') return false;
        state = {
            ctx,
            coalIdx: -1,
            woodIdx: -1,
            coalImgs: FURNACE_COAL_ON_FRAMES.map(fn => bakeFurnaceFrameImageData(ctx, fn)),
            woodImgs: FURNACE_WOOD_ON_FRAMES.map(fn => bakeFurnaceFrameImageData(ctx, fn)),
        };
        furnaceFrameCache.set(atlas, state);
    }
    let updated = false;
    if (state.coalIdx !== ci) {
        const rect = atlasTileRect(TILE.FURNACE_FRONT_ON);
        state.ctx.putImageData(state.coalImgs[ci], rect.x, rect.y);
        state.coalIdx = ci;
        updated = true;
    }
    if (state.woodIdx !== wi) {
        const rect = atlasTileRect(TILE.FURNACE_FRONT_ON_WOOD);
        state.ctx.putImageData(state.woodImgs[wi], rect.x, rect.y);
        state.woodIdx = wi;
        updated = true;
    }
    if (updated) atlas.needsUpdate = true;
    return updated;
}

const PLANKS_COURSE_HEIGHT = 4;
const PLANKS_COURSE_JOINTS = Object.freeze([
    Object.freeze([10, 21]),
    Object.freeze([3, 13, 24]),
    Object.freeze([10, 21, 29]),
    Object.freeze([3, 13, 24]),
    Object.freeze([10, 21]),
    Object.freeze([3, 13, 24]),
    Object.freeze([10, 21, 29]),
    Object.freeze([3, 13, 24]),
]);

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
        const cobbleFace = COBBLE_TILE_TO_FACE[tile];
        if (cobbleFace) return cobbleFacePixel(cobbleFace, x, y);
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
            case TILE.STONE_TOP:
                return stoneTopPixel(x, y);
            case TILE.STONE_BOTTOM:
                return stoneBottomPixel(x, y);
            case TILE.STONE_SIDE_X_POS:
                return stoneSideXPixel(x, y);
            case TILE.STONE_SIDE_Z_NEG:
                return stoneSideNegativeZPixel(x, y);
            case TILE.WOOD:
                return trunkBarkPixel(x, y);
            case TILE.WOOD_END:
                return trunkEndPixel(x, y);
            case TILE.LEAVES:
                return leafPixel(x, y, alt);
            case TILE.LEAVES_TOP:
                return leafTopPixel(x, y);
            case TILE.LEAVES_BOTTOM:
                return leafBottomPixel(x, y);
            case TILE.PLANKS: {
                const course = Math.floor(y / PLANKS_COURSE_HEIGHT);
                const row = y % PLANKS_COURSE_HEIGHT;
                const joints = PLANKS_COURSE_JOINTS[course];
                let segmentStart = 0;
                let segmentEnd = TILE_PX;
                let segmentIndex = 0;
                for (let i = 0; i < joints.length; i++) {
                    if (x > joints[i]) {
                        segmentStart = joints[i];
                        segmentIndex = i + 1;
                    } else {
                        segmentEnd = joints[i];
                        break;
                    }
                }

                const atJoint = joints.includes(x);
                if (atJoint) return PLANKS_PALETTE.seam.map(channel => channel + j(1));
                if (row === 0) return PLANKS_PALETTE.seam.map(channel => channel + j(1));
                if (joints.includes(x - 1)) return PLANKS_PALETTE.mid.map(channel => channel + j(2));

                const segmentWidth = segmentEnd - segmentStart;
                const localX = x - segmentStart;
                const endMark = hash2(segmentStart, course, 4201 + segmentIndex * 37);
                if (segmentWidth >= 6 && endMark > 0.46) {
                    const markX = endMark < 0.73 ? segmentStart + 1 : segmentEnd - 2;
                    const markY = hash2(segmentStart, course, 4229 + segmentIndex * 41) > 0.5 ? 1 : 2;
                    if (x === markX && row === markY) return PLANKS_PALETTE.knot.map(channel => channel + j(1));
                }

                if (row === 1) {
                    const edgeGrain = hash2(Math.floor(localX / 3), course, 4253 + segmentIndex * 43);
                    const edge = edgeGrain < 0.18 ? PLANKS_PALETTE.base
                        : edgeGrain > 0.88 ? PLANKS_PALETTE.light
                            : PLANKS_PALETTE.mid;
                    return edge.map(channel => channel + j(2));
                }

                // Um ou dois veios curtos atravessam cada tábua; os grupos de três
                // pixels deixam a fibra horizontal, como na referência, sem virar
                // ruído uniforme. Algumas tábuas recebem um nó escuro e discreto.
                const knotRoll = hash2(segmentStart, course, 4283 + segmentIndex * 47);
                if (segmentWidth >= 7 && knotRoll > 0.88) {
                    const knotX = segmentStart + 3 + Math.floor(
                        hash2(segmentStart, course, 4297 + segmentIndex * 53) * (segmentWidth - 5));
                    if (Math.abs(x - knotX) <= 1) {
                        const knotColor = x === knotX && row === 2 ? PLANKS_PALETTE.knot : PLANKS_PALETTE.knotRim;
                        return knotColor.map(channel => channel + j(1));
                    }
                }

                const fiber = hash2(Math.floor(localX / 3), row, 4327 + course * 59 + segmentIndex * 61);
                const wood = fiber < 0.11 ? PLANKS_PALETTE.vein
                    : fiber < 0.33 ? PLANKS_PALETTE.fiber
                        : fiber > 0.93 ? PLANKS_PALETTE.mid
                            : PLANKS_PALETTE.base;
                const boardTone = (hash2(segmentStart, course, 4339) - 0.5) * 4;
                const lowerShade = row === 3 ? -2 : 0;
                return wood.map(channel => channel + boardTone + lowerShade + j(1));
            }
            case TILE.CRAFT_TOP:
                return craftingTopPixel(x, y);
            case TILE.CRAFT_SIDE:
                return craftingSidePixel(x, y);
            case TILE.CRAFT_FRONT:
                return craftingFrontPixel(x, y);
            case TILE.CRAFT_BOTTOM:
                return craftingBottomPixel(x, y);
            case TILE.FURNACE_FRONT:
                return FURNACE_FRONT_ART(x, y);
            case TILE.FURNACE_FRONT_COAL:
                return FURNACE_FRONT_COAL_ART(x, y);
            case TILE.FURNACE_FRONT_WOOD:
                return FURNACE_FRONT_WOOD_ART(x, y);
            case TILE.FURNACE_FRONT_ON:
                return FURNACE_COAL_ON_FRAMES[5](x, y);
            case TILE.FURNACE_FRONT_ON_WOOD:
                return FURNACE_WOOD_ON_FRAMES[5](x, y);
            case TILE.FURNACE_SIDE:
                return FURNACE_SIDE_ART(x, y);
            case TILE.FURNACE_BOTTOM:
                return FURNACE_BOTTOM_ART(x, y);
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
            case TILE.FURNACE_TOP:
                return FURNACE_TOP_ART(x, y);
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
            case TILE.SANDSTONE:
            case TILE.SANDSTONE_TOP:
            case TILE.SANDSTONE_SIDE_X_POS:
            case TILE.SANDSTONE_SIDE_Z_NEG:
            case TILE.SANDSTONE_SIDE_X_NEG:
            case TILE.SANDSTONE_BOTTOM:
                return sandstoneFacePixel(SANDSTONE_TILE_TO_FACE[tile], x, y);
            case TILE.CACTUS:
            case TILE.CACTUS_TOP:
            case TILE.CACTUS_SIDE_X_POS:
            case TILE.CACTUS_SIDE_Z_NEG:
            case TILE.CACTUS_SIDE_X_NEG:
            case TILE.CACTUS_BOTTOM:
                return cactusFacePixel(CACTUS_TILE_TO_FACE[tile], x, y);
            case TILE.DRY_BUSH:
                return dryBushPixel(x, y);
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
        const exactSourceTiles = new Set([
            ...STONE_ATLAS_FACE_CELLS.map(cell => cell.tile),
            ...COBBLE_ATLAS_FACE_CELLS.map(cell => cell.tile),
            ...SANDSTONE_ATLAS_FACE_CELLS.map(cell => cell.tile),
            ...CACTUS_ATLAS_FACE_CELLS.map(cell => cell.tile),
        ]);
        const pixel = createTilePixelSource();
        for (const tile of Object.values(TILE)) {
            const { x: originX, y: originY } = atlasTileRect(tile);
            for (let x = 0; x < TILE_PX; x++) for (let y = 0; y < TILE_PX; y++) {
                const raw = pixel(tile, x, y);
                if (raw[3] === 0) continue;
                const c = raw.slice(0, 3).map(v => {
                    const color = exactSourceTiles.has(tile) ? Math.round(v) : Math.round(v / 8) * 8;
                    return Math.max(0, Math.min(255, color));
                });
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
        // The deterministic pixel sources above are the synchronous Node/headless
        // fallback. In browsers each untouched 1248×832 source is canonical: its
        // six 416×416 regions are reduced into 32×32 atlas slots, nearest-neighbor.
        // The same source samples feed block icons and the matching chip palettes.
        void loadStoneAtlasImage().then(image => {
            if (!image || typeof canvas.getContext !== 'function') return;
            const atlasContext = canvas.getContext('2d');
            if (!atlasContext) return;
            atlasContext.imageSmoothingEnabled = false;
            for (const cell of STONE_ATLAS_FACE_CELLS) {
                const rect = atlasTileRect(cell.tile);
                atlasContext.drawImage(image,
                    cell.sourceX, cell.sourceY, STONE_ATLAS_SOURCE_SIZE.cell, STONE_ATLAS_SOURCE_SIZE.cell,
                    rect.x, rect.y, TILE_PX, TILE_PX);
            }
            tex.needsUpdate = true;
        }).catch(() => {});
        void loadCobbleAtlasImage().then(image => {
            if (!image || typeof canvas.getContext !== 'function') return;
            const atlasContext = canvas.getContext('2d');
            if (!atlasContext) return;
            atlasContext.imageSmoothingEnabled = false;
            for (const cell of COBBLE_ATLAS_FACE_CELLS) {
                const rect = atlasTileRect(cell.tile);
                atlasContext.drawImage(image,
                    cell.sourceX, cell.sourceY, COBBLE_ATLAS_SOURCE_SIZE.cell, COBBLE_ATLAS_SOURCE_SIZE.cell,
                    rect.x, rect.y, TILE_PX, TILE_PX);
            }
            tex.needsUpdate = true;
        }).catch(() => {});
        void loadSandstoneAtlasImage().then(image => {
            if (!image || typeof canvas.getContext !== 'function') return;
            const atlasContext = canvas.getContext('2d');
            if (!atlasContext) return;
            atlasContext.imageSmoothingEnabled = false;
            for (const cell of SANDSTONE_ATLAS_FACE_CELLS) {
                const rect = atlasTileRect(cell.tile);
                atlasContext.drawImage(image,
                    cell.sourceX, cell.sourceY, SANDSTONE_ATLAS_SOURCE_SIZE.cell, SANDSTONE_ATLAS_SOURCE_SIZE.cell,
                    rect.x, rect.y, TILE_PX, TILE_PX);
            }
            tex.needsUpdate = true;
        }).catch(() => {});
        void loadCactusAtlasImage().then(image => {
            if (!image || typeof canvas.getContext !== 'function') return;
            const atlasContext = canvas.getContext('2d');
            if (!atlasContext) return;
            atlasContext.imageSmoothingEnabled = false;
            for (const cell of CACTUS_ATLAS_FACE_CELLS) {
                const rect = atlasTileRect(cell.tile);
                atlasContext.drawImage(image,
                    cell.sourceX, cell.sourceY, CACTUS_ATLAS_SOURCE_SIZE.cell, CACTUS_ATLAS_SOURCE_SIZE.cell,
                    rect.x, rect.y, TILE_PX, TILE_PX);
            }
            tex.needsUpdate = true;
        }).catch(() => {});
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
