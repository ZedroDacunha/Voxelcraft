// Sprites e ícones de itens: ferramentas (picareta, machado, pá, espada,
// tesoura), lingotes, minérios brutos, maçã e carne.
//
// A arte em pixel das **ferramentas** já vive em `world-tool-textures.js`;
// este módulo é a **facade canônica** sob `src/textures/`, agrupando os
// construtores de sprite de ferramenta e suas tabelas de material/classe.
//
// Os sprites gerais de itens (maçã, carne, lingotes, minérios brutos e os
// ícones 3D de bloco) são fornecidos por `createTextureTools(THREE)` de
// `world-textures.js` — re-exportado por `src/textures/texture-atlas.js`, que
// também monta o atlas. A tocha tem a grade autoral aqui, consumida pelo
// mesmo atlas, sem duplicar a rotina de desenho.
//
// Re-exporta `world-tool-textures.js`:
//  - `createPickaxeSpritePixels`, `createAxeSpritePixels`,
//    `createShovelSpritePixels`, `createSwordSpritePixels`,
//    `createShearsSpritePixels` (sprites das ferramentas).
//  - As tabelas de material/classe/paleta (PICARETA_GRADE, MACHADO_GRADE,
//    PA_GRADE, TESOURA_GRADE, ESPADA_GRADE, ...) e os helpers
//    `pickaxeMateriais`, `pickaxeGradeFor`, ...

export {
    PICARETA_GRADE,
    MACHADO_GRADE,
    PA_GRADE,
    CABO_PALETA,
    PICARETA_PALETAS,
    MACHADO_PALETAS,
    PA_PALETAS,
    TESOURA_GRADE,
    ESPADA_GRADE,
    ESPADA_PALETAS,
    pickaxeMateriais,
    pickaxeGradeFor,
    pickaxePaletteFor,
    createPickaxeSpritePixels,
    axeGradeFor,
    axePaletteFor,
    createAxeSpritePixels,
    shovelGradeFor,
    shovelPaletteFor,
    createShovelSpritePixels,
    swordGradeFor,
    swordPaletteFor,
    createSwordSpritePixels,
    createShearsSpritePixels,
} from '../../world-tool-textures.js';

import { CABO_PALETA } from '../../world-tool-textures.js';

// Tocha 16×16: miniatura da referência aprovada do modelo 3D.
// Haste quadrada estreita, carvão squircle largo, faixa oblíqua acima da
// faixa horizontal e labaredas aderidas ao topo e às laterais do carvão.
// O alfabeto térmico é próprio de uma fonte de luz, não da família de metal.
// Margem de 1 px, alpha binário: nada de halo semitransparente ou AA no sprite.
export const TORCH_ICON_SIZE = 16;
export const TORCH_ICON_GRADE = Object.freeze([
    '................',
    '.........F......',
    '........FG......',
    '......F.FG......',
    '......FGCGF.....',
    '.....FGCCGF.....',
    '....FGQCCQGF....',
    '....FQEQBTKF....',
    '....KQBBTHEF....',
    '....TBBTTBTK....',
    '.....KQKEQK.....',
    '.......Oba......',
    '.......dca......',
    '.......dba......',
    '.......cbO......',
    '................',
]);

export const TORCH_ICON_PALETTE = Object.freeze({
    ...CABO_PALETA,
    O: Object.freeze([59, 40, 25]),     // contorno madeira tingido
    K: Object.freeze([43, 36, 34]),     // crosta de carvão
    Q: Object.freeze([68, 65, 66]),     // relevo grafite da cabeça 3D
    E: Object.freeze([232, 93, 26]),    // fissura de brasa
    H: Object.freeze([255, 140, 36]),   // brasa viva
    T: Object.freeze([79, 70, 63]),     // sombra do tecido chamuscado
    B: Object.freeze([137, 111, 91]),   // relevo do tecido à luz da chama
    F: Object.freeze([242, 106, 27]),   // âmbar externo
    G: Object.freeze([255, 184, 51]),   // corpo dourado
    C: Object.freeze([255, 242, 166]),  // núcleo creme
});

/** RGB por célula ou null (alpha zero). Sem DOM, ruído ou estado mutável. */
export function createTorchSpritePixels() {
    return TORCH_ICON_GRADE.map(row => [...row].map(symbol =>
        symbol === '.' ? null : [...TORCH_ICON_PALETTE[symbol]]));
}
