// Família de material de cada bloco, usada por todos os sons que dependem do
// que está sendo pisado, quebrado ou colocado. Um bloco novo aqui rende som de
// passo, de quebra e de colocação de uma vez.
import { BED_VARIANTS, ID } from './world-catalog.js';

export const BLOCK_MATERIALS = Object.freeze(['grass', 'dirt', 'stone', 'wood', 'sand', 'gravel', 'wool']);

const MATERIAL_BY_BLOCK = new Map();

const assign = (material, ids) => {
    for (const id of ids) MATERIAL_BY_BLOCK.set(id, material);
};

// Cogumelo é macio e orgânico como a folhagem: passo abafado e quebra suave.
// As duas cores de cogumelo têm o mesmo som; o 150 legado não é um bloco
// colocado no mundo (o save o migra), então não entra na tabela.
assign('grass', [ID.GRASS, ID.TALL_GRASS, ID.DRY_BUSH, ID.LEAVES, ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM]);
assign('sand', [ID.CACTUS]);
assign('dirt', [ID.DIRT]);
assign('stone', [ID.STONE, ID.SANDSTONE, ID.COBBLE, ID.FURNACE, ID.MOFIM_LANTERN,
    ID.COAL_ORE, ID.IRON_ORE, ID.GOLD_ORE, ID.DIAMOND_ORE, ID.COPPER_ORE,
    // Estalactite e estalagmite são a mesma rocha da caverna, afilada: quebram
    // com o baque seco e mineral da pedra (e as partículas saem da pedra).
    ID.STALACTITE, ID.STALACTITE_TIP, ID.STALAGMITE, ID.STALAGMITE_TOP]);
assign('wood', [ID.LOG, ID.PLANKS, ID.CRAFTING_TABLE, ID.CHEST,
    ID.WOOD_DOOR_BOTTOM, ID.WOOD_DOOR_TOP,
    ID.WOOD_DOOR_BOTTOM_OPEN, ID.WOOD_DOOR_TOP_OPEN]);
assign('sand', [ID.SAND]);
// Cascalho: granulado mineral, mais áspero e seco que a areia — som de passo
// mais granulado e quebra com um baque mais seco e pedregoso.
assign('gravel', [ID.GRAVEL]);
// Lã é macia em tudo: passo abafado, quebra muda, colocação fofa.
// A cama é quase toda colchão: passo e quebra saem macios, como na lã.
assign('wool', [ID.WOOL_BLOCK_WHITE, ID.WOOL_BLOCK_GRAY, ID.WOOL_BLOCK_BLACK,
    ...BED_VARIANTS.flatMap(bed => [bed.head, bed.foot])]);

// Material do bloco, ou null quando ele não produz som de material (ar, tocha,
// água — que tem som próprio de fluxo/natação).
export function blockMaterialFor(blockType) {
    return MATERIAL_BY_BLOCK.get(blockType) ?? null;
}

// Nome do efeito no formato `<prefixo>-<material>`, ou null.
export function materialSoundName(blockType, prefix) {
    const material = blockMaterialFor(blockType);
    return material ? `${prefix}-${material}` : null;
}

// Blocos que produzem som de material (útil para testes e documentação).
export function blocksWithMaterial() {
    return [...MATERIAL_BY_BLOCK.keys()].sort((a, b) => a - b);
}

// Quanto o material **reflete** o som (0..1). É o que decide se o eco de
// caverna soa naquele passo ou picareta: pedra e minério rebatem, grama e lã
// absorvem. Cascalho e areia ficam no meio — granulado, refletem pouco.
export const MATERIAL_HARDNESS = Object.freeze({
    stone: 1, gravel: 0.55, sand: 0.4, wood: 0.45, dirt: 0.3, grass: 0.12, wool: 0.05,
});

/** Dureza acústica do bloco (0 = absorve tudo, 1 = pedra). */
export function materialHardnessFor(blockType) {
    // Sem material (ar, tocha, água) não há impacto para ecoar: 0 é honesto.
    const material = blockMaterialFor(blockType);
    return material ? (MATERIAL_HARDNESS[material] ?? 0.5) : 0;
}
