// Texturas de minérios (carvão, cobre, ferro, ouro, diamante) sobre pedra,
// e os sprites/ícones dos minérios brutos e lingotes. A arte em pixel já vive
// em `world-mineral-textures.js`; este módulo é a **facade canônica** sob
// `src/textures/`, agrupando a arte de minérios sem duplicar a rotina.
//
// Re-exporta `world-mineral-textures.js`:
//  - `oreMaskFor`, `createMineralOrePixel`, `isMineralOreTile` (textura do
//    bloco de minério sobre pedra).
//  - `createMineralSpritePixels`, `createCoalItemSpritePixels` (sprites de
//    minério bruto / carvão).
//  - `rawItemMaskFor`, `gemItemMaskFor`, `coalItemMaskFor`, `ingotItemGradeFor`
//    (máscaras e classes dos ícones de item).

export {
    oreMaskFor,
    createMineralOrePixel,
    isMineralOreTile,
    createMineralSpritePixels,
    createCoalItemSpritePixels,
    rawItemMaskFor,
    gemItemMaskFor,
    coalItemMaskFor,
    ingotItemGradeFor,
} from '../../world-mineral-textures.js';
