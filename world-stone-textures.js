// Textura STONE: folha 3×2 de seis faces, espelhada como fallback síncrono
// pixel-perfect para o atlas, ícones, minérios, partículas e espeleotemas.
// A arte deste módulo é a mesma do PNG assets/stone-atlas-v1.png; o teste
// tests/stone-textures.test.mjs compara os 6.144 texels byte a byte.
import { ASSET_VERSIONS } from './asset-versions.js';
import { TILE, TILE_PX } from './world-catalog.js';

export const STONE_ATLAS_ASSET = './assets/stone-atlas-v1.png';
export const STONE_ATLAS_SIZE = Object.freeze({ width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });

const PALETTE_CODES = '0123456789abcdefghijklmnopqrst';
const PALETTE_VALUES = Object.freeze([
    Object.freeze([80, 80, 88]), // 0 #505058
    Object.freeze([80, 88, 88]), // 1 #505858
    Object.freeze([80, 88, 96]), // 2 #505860
    Object.freeze([88, 80, 88]), // 3 #585058
    Object.freeze([88, 88, 88]), // 4 #585858
    Object.freeze([88, 88, 96]), // 5 #585860
    Object.freeze([104, 112, 120]), // 6 #687078
    Object.freeze([104, 112, 128]), // 7 #687080
    Object.freeze([104, 120, 120]), // 8 #687878
    Object.freeze([112, 112, 120]), // 9 #707078
    Object.freeze([112, 120, 120]), // a #707878
    Object.freeze([112, 120, 128]), // b #707880
    Object.freeze([136, 144, 152]), // c #889098
    Object.freeze([136, 144, 160]), // d #8890a0
    Object.freeze([144, 144, 152]), // e #909098
    Object.freeze([144, 144, 160]), // f #9090a0
    Object.freeze([160, 168, 176]), // g #a0a8b0
    Object.freeze([160, 176, 176]), // h #a0b0b0
    Object.freeze([168, 168, 176]), // i #a8a8b0
    Object.freeze([168, 176, 184]), // j #a8b0b8
    Object.freeze([176, 168, 176]), // k #b0a8b0
    Object.freeze([176, 168, 184]), // l #b0a8b8
    Object.freeze([176, 176, 176]), // m #b0b0b0
    Object.freeze([176, 176, 184]), // n #b0b0b8
    Object.freeze([120, 112, 112]), // o #787070
    Object.freeze([120, 112, 120]), // p #787078
    Object.freeze([120, 120, 112]), // q #787870
    Object.freeze([120, 120, 120]), // r #787878
    Object.freeze([128, 120, 112]), // s #807870
    Object.freeze([128, 128, 120]), // t #808078
]);
export const STONE_PALETTE = Object.freeze(Object.fromEntries(
    PALETTE_VALUES.map((color, index) => [PALETTE_CODES[index], color]),
));

// Cada descrição aponta para uma célula do PNG e para o tile compatível do atlas.
// As laterais sem tile próprio legadas usam IDs livres 64 e 65; nenhum tile antigo muda.
export const STONE_ATLAS_FACE_CELLS = Object.freeze([
    Object.freeze({ face: '+Z', tile: TILE.STONE, column: 0, row: 0, x: 0, y: 0 }),
    Object.freeze({ face: '+X', tile: TILE.STONE_SIDE_X_POS, column: 1, row: 0, x: 32, y: 0 }),
    Object.freeze({ face: '+Y', tile: TILE.STONE_TOP, column: 2, row: 0, x: 64, y: 0 }),
    Object.freeze({ face: '-Z', tile: TILE.STONE_SIDE_Z_NEG, column: 0, row: 1, x: 0, y: 32 }),
    Object.freeze({ face: '-X', tile: TILE.STONE_ALT, column: 1, row: 1, x: 32, y: 32 }),
    Object.freeze({ face: '-Y', tile: TILE.STONE_BOTTOM, column: 2, row: 1, x: 64, y: 32 }),
]);
const FACE_BY_NAME = Object.freeze(Object.fromEntries(STONE_ATLAS_FACE_CELLS.map(cell => [cell.face, cell])));

// 64 linhas × 96 códigos base-36, 1 código por texel. As cores são múltiplas
// de 8 para sobreviverem ao quantizador do atlas sem diferir da folha PNG.
const STONE_ATLAS_ART = Object.freeze([
    'bbbbbbcccccccccccccccbbbbbbbbbbbbrrrbbttbbcccccccccccccccbbbbbbbbbbbbrccccbbccbbbbbbbbccbbbbbbbb',
    'cccccbbbccccccccccbbbbbcbbbbccccctttccccccccccccccccccccccccccccbbbbbbccccbbccccccbbbbccccbbbbbb',
    'bccccccbbbbbbbbbbbbccccccccccbbbbbccctsbbbbcccccccccccbbbbbbcccbbbcccbccccbcbccccccccbbcccbbcbbb',
    'bbbbbbcccccbqobcccccccccbbcccccbccbbttttcbbbbbccccbbbbbbbccccctcbbccbcccccccccccbcccccbccbbbccbb',
    'ccccbbbbbbcttttcccbbbbbbbccbbcccccccttttccccccbbbbbccccccccccctcbbccccccccccccbcccccccbcbbcbbbbb',
    'ccccccccbbbbccccccccccccccbbbcccccccotccccccccccccccccccc2ccccccbccccccccccccccbccccbbcccccbbbbb',
    'ccccfcccccdcccccccbbbbbbccdccccccccctttttcccccccccccccccccccccccbccccccccbbbccbcccccccccgcccccbb',
    '66bbccccccccccccctttcccccccccc6666cctottttcccccccccb7cccccccc6b6abccbcccbb6cbcbcccccccccccccccca',
    '6666bbfccccccccccccccccccccc7666b666ooooooottccccccccccccc6666bbaqcccccccb6cccccccccccccccccccca',
    'bb6666666dfccccccdfsbbbfc66667bbbbbbqsqqqs666666cccfff666666bbbbaqtcccccccccccccccccccccccccccba',
    'cccccbbbb666666bbqqqbbbbbbbcccccccccttttccccccbbbbbbbbbbbbbbbcccrttccccccbcccccccccccccccccccbbr',
    'cttttttccbbbbbbbqssbccccccccbbccctccbbbbccccccccbbbbbbbcccccccccrtcccccbcccccccccccccccccccccbbr',
    'cttoqsctttctttqttqtccccccbbbbbccctttccccbbbbcccccccccccccbccccccrtttcccbcccttccccccccbccccccccbr',
    'cctttttttttttccccbbbbbccbbbbbbccctccccccccccccccccccccccccccccccrtttcccccccccccccccbbcccccccccbr',
    'bbbbccccccbbcccbbbcccccccccccccbcccccc0bcccccccc2ccccccccccccctcctttscccccccccccbbccbbccbcbbbbcc',
    'bbbbbbbbbccccccccccccccccccccbbbrbcccccccccccccccccccccccccccttrtttqsstccccccccbbcccccccccbbbcct',
    'bbbbbbcccccccccccccccccccb5bcccbabb7cccccccccccccccccccccbbbctqaaottttttcccccbbbbcbbccccccccbcba',
    'ccccccbccbbbcccccccc252226ccccccab6666666666bbcccccccc667cccccqaaqtcccccccccccbbbcbbccccccccccba',
    'ccccccccccccccccccccfdccccbbccccbbbbbbbbbbbbbbbb666667cbbbbbbbbbbbccccccccccdcbbbbbbbbccccccccbb',
    'abbbcccccdccccccccccccbbccctttsacccccbbbbbbqqooooqqqbbbbbbbcccccbcccccccccbcccccbsstbbccccccccbb',
    'ccbbbbccccccccccctttttccccbssqtcccccccccccbsssoqoqqqsbbbccccccccbcccccccc7cccccctsstccccccccccbb',
    'ccccccbbbbbbcccccctttcbbbbcctttcccccccccccctttooqosttcccccccccccbccccccccccccccccttccccccccbbbbb',
    'cccccccccccccccdcccccccttcbbbccccccc52ccccccccctttttcccbccccccccbbcccccccccccccccccccccgcccccbcb',
    'ccccccccccccccccccccccctttccccccccccc5ccccccccccccccccccccccccccbbbbccccccccccccccbccccccccccccb',
    'bccccccccccccccccccccctcccccccbbbbcccccbcccccccccccc5bccccccbbbbbbbbcccdccccbbcccccccccccccccccb',
    'bbfccccccccccccccccccctsss66bbbbbbbbcccccc76ccccccccccccccbbb6bbbbbbccccccbbbbbccccccccbbcggccbb',
    'bb6666666ccccccbb66bbb6oo66bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbcccccccccccbcccccccccbbbcgccbbb',
    'bbbbbbo7b66bbbbbb66666bbbbbbbbbbcccbbbbbbbbbbb6666bbbbbbbbbbccccbcbcccccccbccccccccccbcbcccccbbb',
    'ccccctqqobbbbb666bbbbbbbbbbcccccccccccccccbbbbbbb667676cccccccccccbbcccccbccccccccccccccccccbbbc',
    'ccbcccttccb666bbbbbbccbbbbcccccccccc5cccccccccbbbbbcccccccccccccbcbbbcccccccccccccbbccbcccccbccb',
    'bbbbccbbcccccccccccccccccccbbbbbbbbbbbbbccccccccccccccbbbbccbbbbbbccccccccccccccbbbcccccbbbbccbb',
    'bbbbbbcccccccccccccccbbbbbbbbbbbbrrrbbttbbcccccccccccccccbbbbbbbbbbbbrccccbbccbbbbbbbbccbbbbbbbb',
    'bbbbbb7bbbbbbbbbbbbbbbcrrrbaraabbbbbbbbbbccccccccccccbbbbbbbbbbbabbbbbbbbbbbbbbbbrrrbbbrrrbbbbba',
    'abbbbbbbbcccbbcccccccccccccctqqabbbbbbcccccccccccccccccccccbbbbbbbbbbbccccbbbbccccbbbbbcccbbbbbb',
    'ccccbbbcccccccccccbbbbbbbbcccccccccccccccccbbbbbbbbbbbbbccccccccbbbbbttqqccccccbbcbbbbccbbccbbbb',
    'cccccccccccccccbbbccccctttccccccccccccbbbbbbbbbbbctttqqqosbbccccbbbbctttsttttccbbcbbbcccccccbbbb',
    'bccccccccbbbbbccccccbcctttcccc6b666666bbbbbbccccttqssqsqqqbb6666bbbctttttttcctbcccbbbbbccccbbbbb',
    '6bbbbbbccccccccccccccccfff666666666666bccccbbbbbqqtttttqqqbbbbb6bbcccqttttccctbccbbbbbbcccccbbbb',
    'cccccccccccc66666666666ooosbbbcccccccccccccccccccttttttcccccccccbccbboqtttccttcccbbbbbbbbccccccb',
    'bbcccccccb666bbb67bbbbbsooqqcccbccccccccccccccbbbqqqqcccccccccccbccbbbttttcctttccccbbbbbbccccccb',
    'a666666666bbbbbcccbbbbcttttttttabcbbbbccccccccccctttc66cccc666bbtcbbbbbctttttttccccccbbbcbcctsst',
    '6666666bbbbbccccccccccctttttccb6bbccccccbbbbbbccccccccb6666bbbcbbbbbbbbcctttttccccccccbbbbccccsb',
    'ccbbbbcccccccccbbcccccbbbbbccccccccccfccccccccccccccccccccccccccbbbbbbccccbbcbbcccccbbbcbbccbbbb',
    'ccccccccccbbbbbbcbbbbbbbccccccccccccffccccccccccccccccccccccccccbbbbcctcccbbbbbccbcccbbccbbbbbbb',
    'ccccccbbbbbccccccbcccccccccccfgc6b6666cffffffb66bbbbccccccccccb6aqsqttqbbcbbbbbccbcccccccbbbbbba',
    'bbbbbbbccccccccbbccccccccdgfgccb6bbbbb66666666bcccbbbbb66bbb6666bbbbcbbbbbbbbbccbbbccccccbbbbbbb',
    'cccccccbbbcccccccccgggccccccccccccccccc67bbcccccccbbbcbbccccccccccbbbbbbbbcccccccbbbccccccbbbccc',
    'cccbbbbbbcccccccfgfccccccccccccccccccccccccctcccccccccccccccccccbccccbbbbbbcccccccbbccccccccccbb',
    'tqbbbbcccccccccffcccccccccccbbctcccccccccctttttcccbbbccccccccctcbbcccccbbcccccbbccbbbbccttccccbb',
    'bbbccccccccfggfcccccccbbbbbbccbbbbbcccccccccttcccccccbbbbbbbbbbbbbcccccbccccccbbccbbbbcccccccbbb',
    'ccccccggdcccccccccccccbbbbbbbcccccccbbbbbbbbccccfcccccccccccccccbbccccbbbccccbbbbbccbcccccbbbbbb',
    'cccgggcccccccccbbbbbcbbccccccctccccccccccccccc6666cccccccccccccctcbcccbbbccccbbbbcccccccccbbbsqt',
    'cfcccctcccccbbbccccccbcccccccctccccccccccccccccc66gggcccgg666cccccbbbccbbbccbbbbccccccccccbbbqqc',
    'tccbbbqqbbccccccccccccccccccctot666ffccccccccccccb665gggg6668666acbbbcbbbbbcccbbccccccccccbbbsqa',
    'bcccctttccccccccccc66667bbbbbbbbbbbb666666cccccccccccbbbbbbbbbbbbcbbbbcbbcccccccccccccbccccbbcbb',
    'ccccctttc6666666667bbbbbccccccccccbbbb666b66b6cctttcccbbbbbcccccbcbbbbcccccccccccbcccbbbbccbccbb',
    'b6666oooobbbbbbbbbbbbbbbbbbbcccbctccbbb6bbqqssosttttccbbbcccccccbccbbbcccccccccccbbcbbbbccbcccbb',
    'bbbbbqqoqccccccbbbbbcccccccccccbccbbbbccccqssqqoqtttccccccbbccccbccbccccccccbbcccbbbbbccccccccbb',
    'bbbbbqttccccbbbbbcccccccccbccccbccccccbcbcbqqqqtqqqqbbbbccccccccbbbcccbcccbbbbbccbbbccbccbbcccbb',
    'tcccctttcbccbbccccccccccccb6ooot6ccccccbbbbbbcctttttcbbbbcccccb6bbbbccccccbbbbccccssccbccbbbccbb',
    'tccccqoqbbbccccccccccccccbbssoqtbbbbbcttccccccccttttccccccbbbbbbbbbbbccccbbbbccctttttsstttbbccbb',
    'rbbbbbqccccccccccccc676666cttttrccccbbbbbbcccbbbbqqbbbbbbbbbbbccbbbbbbcbbcbbbcccsstttqbcccbbbbbb',
    'bccccccccbbbb77bbbbbbccccccccbbbbbbbcccccccccccccccbbbbcccccbbbbbbbbbbbbbbbbbbcbsstttcbbcbbbbbbb',
    'bbbbbb7bbbbbbbbbbbbbbbcrrrbaraabbbbbbbbbbccccccccccccbbbbbbbbbbbabbbbbbbbbbbbbbbbrrrbbbrrrbbbbba',
]);
const wrapCell = value => ((Math.trunc(value) % TILE_PX) + TILE_PX) % TILE_PX;

/** RGB opaco de um texel da folha lógica 96×64, com wrap da folha inteira. */
export function stoneAtlasPixel(x, y) {
    const u = ((Math.trunc(x) % STONE_ATLAS_SIZE.width) + STONE_ATLAS_SIZE.width) % STONE_ATLAS_SIZE.width;
    const v = ((Math.trunc(y) % STONE_ATLAS_SIZE.height) + STONE_ATLAS_SIZE.height) % STONE_ATLAS_SIZE.height;
    return [...STONE_PALETTE[STONE_ATLAS_ART[v][u]]];
}

/** RGB de uma face, com repetição seamless 32×32 independente da posição. */
export function stoneFacePixel(face, x, y) {
    const cell = FACE_BY_NAME[face] ?? FACE_BY_NAME['+Z'];
    return stoneAtlasPixel(cell.x + wrapCell(x), cell.y + wrapCell(y));
}

// Mantém os contratos antigos: a pedra lateral padrão e sua variante continuam
// sendo a base exata dos minérios e das lascas, sem DOM nem THREE.
export function stonePixel(x, y, alt = 0) {
    return stoneFacePixel(alt ? '-X' : '+Z', x, y);
}
export function stoneTopPixel(x, y) { return stoneFacePixel('+Y', x, y); }
export function stoneBottomPixel(x, y) { return stoneFacePixel('-Y', x, y); }
export function stoneSideXPixel(x, y) { return stoneFacePixel('+X', x, y); }
export function stoneSideNegativeZPixel(x, y) { return stoneFacePixel('-Z', x, y); }

/** URL com hash do conteúdo; a cópia síncrona acima é o fallback headless. */
export function stoneAtlasAssetUrl(base = import.meta.url) {
    const path = STONE_ATLAS_ASSET.replace(/^\.\//, '');
    const version = ASSET_VERSIONS?.[path];
    return new URL(version ? `${STONE_ATLAS_ASSET}?v=${version}` : STONE_ATLAS_ASSET, base).href;
}

let atlasImagePromise;
/** Carregamento browser opcional; falha ou ausência de Image preserva o fallback. */
export function loadStoneAtlasImage(ImageClass = globalThis.Image) {
    if (typeof ImageClass !== 'function') return Promise.resolve(null);
    if (atlasImagePromise) return atlasImagePromise;
    atlasImagePromise = new Promise(resolve => {
        try {
            const image = new ImageClass();
            image.onload = () => resolve(image.naturalWidth === 96 && image.naturalHeight === 64 ? image : null);
            image.onerror = () => resolve(null);
            image.src = stoneAtlasAssetUrl();
        } catch {
            resolve(null);
        }
    });
    return atlasImagePromise;
}
