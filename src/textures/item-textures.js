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
// também monta o atlas. Este módulo concentra as ferramentas; não duplica a
// rotina de desenho.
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
