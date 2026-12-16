// Catálogo de mundo: blocos, itens, propriedades de opacidade/transparência,
// atlas e regras de interação (receitas, fornalha, cama, portas).
//
// O conteúdo concreto já vive em módulos raiz consolidados, importados por
// 80+ arquivos e pelos testes. Este módulo é a **facade canônica** sob
// `src/world/`: agrupa o catálogo e as regras de interação num único
// namespace, sem duplicar nenhuma tabela. O `game.js` e os futuros módulos
// importam de `src/world/world-catalog.js`; os módulos raiz continuam
// funcionando, e as assinaturas públicas não mudam.
//
// Re-exporta:
//  - `world-catalog.js`: BLOCKS, ITEMS, ID, TILE, RECIPES, SMELT, FUEL,
//    atlasUV, atlasUVInto, atlasCell, atlasTileRect, matchRecipe e constantes
//    de atlas (definições de blocos, itens, opacidade/transparência, receitas).
//  - `world-furnace-rules.js`: regras de fornalha (stepFurnace, furnaceChunk).
//  - `world-bed.js`: regras da cama (bedPart, bedCells, bedColor, ...).
//  - `world-door.js`: regras das portas (woodDoorPart, woodDoorType, ...).

export * from '../../world-catalog.js';
export * from '../../world-furnace-rules.js';
export * from '../../world-bed.js';
export * from '../../world-door.js';
