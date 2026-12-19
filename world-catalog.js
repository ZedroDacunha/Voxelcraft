// Blocos, itens, ferramentas, receitas e regras de fundição.
import {
    MINERAL_IDS, MINERAL_PRODUCTS, MINERAL_SMELTING, MINERAL_TOOL_MATERIALS,
} from './world-minerals.js';
import { createMineralBlocks } from './world-mineral-blocks.js';
import { MEAT_IDS, MEATS, MEAT_SMELTING } from './world-meats.js';

export const TILE = { GRASS_TOP: 0, GRASS_SIDE: 1, DIRT: 2, STONE: 3, WOOD: 4, COBBLE: 5, LEAVES: 6, PLANKS: 7,
               CRAFT_TOP: 8, CRAFT_SIDE: 9, FURNACE_FRONT: 10, FURNACE_TOP: 11, CHEST_TOP: 12, CHEST_SIDE: 13,
               WOOD_END: 14, COAL_ORE: 15, IRON_ORE: 16, GOLD_ORE: 17, DIAMOND_ORE: 18,
               GRASS_TOP_ALT: 19, GRASS_SIDE_ALT: 20, DIRT_ALT: 21, STONE_ALT: 22, LEAVES_ALT: 23,
               SAND: 24, WATER: 25, TORCH_FLAME: 26, COPPER_ORE: 27, CHEST_FRONT: 28,
               FURNACE_FRONT_ON: 29, FURNACE_SIDE: 30, CHEST_FRONT_OPEN: 31,
               WOOD_DOOR_UPPER: 32, WOOD_DOOR_LOWER: 33, MOFIM_LANTERN: 34,
               WOOL_WHITE: 35, WOOL_GRAY: 36, WOOL_BLACK: 37,
               BED_TOP: 38, BED_SIDE: 39, BED_PILLOW_TOP: 40, BED_PILLOW_SIDE: 41,
               // Colchão por cor de lã: a branca usa os tiles sem sufixo (é a
               // cama "de sempre"), e cinza e preta ganham os seus. O
               // travesseiro é branco em todas e por isso tem tile só.
               BED_TOP_GRAY: 42, BED_SIDE_GRAY: 43, BED_TOP_BLACK: 44, BED_SIDE_BLACK: 45,
               // Face inferior da bancada de trabalho: encaixe das tábuas e
               // travessas. Antes ela reaproveitava o tile PLANKS e a bancada
               // virava um bloco de tábuas comuns vista de baixo. Fica no fim do
               // enum para não renumerar os tiles do mundo; os `iconTile` dos
               // itens são derivados em runtime (`nextTile`), não persistidos.
               CRAFT_BOTTOM: 60,
               // Face frontal da bancada (ferramentas). Antes a bancada usava a
               // mesma face lateral nos quatro lados; a frente ganha um tile
               // próprio para combinar com a nova arte.
               CRAFT_FRONT: 54,
               // Face inferior da fornalha (laje com moldura em anel). Antes
               // reaproveitava o tile COBBLE; usa o slot livre 55 dentro das
               // mesmas 9 linhas do atlas, sem renumerar nenhum tile.
               FURNACE_BOTTOM: 55,
               // Estados visuais da frente da fornalha no novo molde de pedra:
               // carvão apagado, madeira apagada e madeira acesa (animada).
               FURNACE_FRONT_COAL: 56,
               FURNACE_FRONT_WOOD: 57,
               FURNACE_FRONT_ON_WOOD: 58,
               // Faces próprias da copa de carvalho (topo em rosetas ao sol e
               // face inferior sombreada com galho bifurcado), usando os slots
               // livres 59 e 61 (logo após CRAFT_BOTTOM: 60), sem renumerar os tiles.
               LEAVES_TOP: 59,
               LEAVES_BOTTOM: 61,
               // Topo e base da folha mineral 3×2 usam os slots 62–63.
               STONE_TOP: 62,
               STONE_BOTTOM: 63,
               // Laterais direcionais da mesma folha: +X e -Z ocupam os slots
               // livres 64–65; +Z reutiliza STONE e -X reutiliza STONE_ALT.
               STONE_SIDE_X_POS: 64,
               STONE_SIDE_Z_NEG: 65,
               // A fonte COBBLE também traz seis regiões quadradas. As cinco
               // faces extras usam os slots 66–70; +Z reutiliza COBBLE (5).
               COBBLE_TOP: 66,
               COBBLE_BOTTOM: 67,
               COBBLE_SIDE_X_POS: 68,
               COBBLE_SIDE_Z_NEG: 69,
               COBBLE_SIDE_X_NEG: 70,
               // Cascalho: granulado mineral (seixos + grãos), desenhado em
               // src/textures/block-textures.js.
               GRAVEL: 46,
               // Cogumelo luminoso das cavernas: dois chapéus bioluminescentes
               // — rubi e cobalto-ciano — e a haste clara comum aos dois. Os
               // números 47/48/49 são os mesmos desde a Etapa 1, então o atlas,
               // a grade de ícones e os saves antigos não mudam de célula. A
               // estalactite/estalagmite reaproveita a pedra (`TILE.STONE`).
               //
               // Os quatro seguintes vêm do modelo volumétrico: cada tile cobre uma
               // **projeção** do cogumelo inteiro (src/textures/mushroom-textures.js).
               // 47/48 passam a ser o chapéu visto de lado, 50/51 o chapéu visto de
               // cima (planta com verrugas ou poros), 52 as lamelas vistas de baixo
               // (estrias radiais) e 53 as lamelas de perfil.
               GLOW_MUSHROOM_CAP_RED: 47, GLOW_MUSHROOM_CAP_BLUE: 48, GLOW_MUSHROOM_STEM: 49,
               GLOW_MUSHROOM_CAP_RED_TOP: 50, GLOW_MUSHROOM_CAP_BLUE_TOP: 51,
               GLOW_MUSHROOM_GILLS: 52, GLOW_MUSHROOM_GILLS_SIDE: 53,
               // Materiais novos do deserto. O arenito e o cacto usam folhas 3×2;
               // os tiles extras ocupam slots livres sem renumerar os existentes.
               SANDSTONE: 71, SANDSTONE_TOP: 72, CACTUS: 73, CACTUS_TOP: 74, DRY_BUSH: 75,
               SANDSTONE_SIDE_X_POS: 76, SANDSTONE_SIDE_Z_NEG: 77,
               SANDSTONE_SIDE_X_NEG: 78, SANDSTONE_BOTTOM: 79,
               CACTUS_SIDE_X_POS: 80, CACTUS_SIDE_Z_NEG: 81,
               CACTUS_SIDE_X_NEG: 82, CACTUS_BOTTOM: 83,
               // Os atlas enviados de tábuas e baú de carvalho têm 3×2 células;
               // estes slots adicionais guardam as faces direcionais sem
               // renumerar os tiles históricos já usados pelo mundo.
               PLANKS_SIDE_X_POS: 84, PLANKS_TOP: 85, PLANKS_SIDE_Z_NEG: 86,
               PLANKS_SIDE_X_NEG: 87, PLANKS_BOTTOM: 88,
               CHEST_BACK: 89, CHEST_SIDE_X_NEG: 90, CHEST_BOTTOM: 91 };
/** Nomes legados dos tiles do cogumelo (a Etapa 2 trocou turquesa/âmbar por rubi/cobalto). */
export const LEGACY_TILE_ALIASES = Object.freeze({
    GLOW_MUSHROOM_CAP: 47, GLOW_MUSHROOM_CAP_AMBER: 48,
});
export const TILE_PX = 32;

// Luz artificial do cogumelo luminoso das cavernas. A tocha emite 14: o
// cogumelo fica muito abaixo, o suficiente para marcar um ponto de interesse no
// fundo da galeria sem tornar a tocha dispensável (faixa pedida: 6–7; o valor
// final é 6, o mesmo desde a Etapa 1 — os testes e o `uCaveGlow` já dependiam
// dele e a leitura no breu foi aprovada).
export const CAVE_MUSHROOM_LIGHT = 6;

/**
 * Espectro linear de cada luz artificial colorida, por `lightSpectrum` do bloco.
 *
 * Os valores são **amplitudes por canal** (0..1) que a propagação semeia e que o
 * shader usa como matiz. A tocha, a fornalha e a lanterna de mofim **não têm
 * entrada aqui**: elas emitem a luz quente âmbar-dourada de sempre
 * (`voxelWarmLight`), reproduzida byte a byte pelo caminho escalar — nenhuma
 * regressão visual no que já estava aprovado.
 *
 * - vermelho rubi `(1.0, 0.22, 0.18)`: a mesma matiz de `#ff5964`/`#e63946`;
 * - azul bioluminescente `(0.20, 0.50, 1.0)`: cobalto-ciano de `#4cc9f0`/`#2b8cff`,
 *   com contraste garantido sobre a `STONE` escura.
 */
export const LIGHT_SPECTRA = Object.freeze({
    red: Object.freeze([1.0, 0.22, 0.18]),
    blue: Object.freeze([0.20, 0.50, 1.0]),
});

/** Espectro de um bloco emissor colorido, ou `null` para a luz quente âmbar. */
export function lightSpectrumOf(block) {
    const key = block?.lightSpectrum;
    return key ? (LIGHT_SPECTRA[key] ?? null) : null;
}

const allFaces = (t) => ({ top: t, side: t, bottom: t });

export const ID = { GRASS: 1, STONE: 2, LOG: 3, DIRT: 4, COBBLE: 5, PLANKS: 6, LEAVES: 7,
             CRAFTING_TABLE: 8, FURNACE: 9, CHEST: 10,
             COAL_ORE: MINERAL_IDS.COAL_ORE, COAL: MINERAL_IDS.COAL, IRON_ORE: MINERAL_IDS.IRON_ORE,
             GOLD_ORE: MINERAL_IDS.GOLD_ORE, DIAMOND_ORE: MINERAL_IDS.DIAMOND_ORE,
             COPPER_ORE: MINERAL_IDS.COPPER_ORE, IRON_INGOT: MINERAL_IDS.IRON_INGOT,
             GOLD_INGOT: MINERAL_IDS.GOLD_INGOT, COPPER_INGOT: MINERAL_IDS.COPPER_INGOT,
             RAW_COPPER: MINERAL_IDS.RAW_COPPER, RAW_IRON: MINERAL_IDS.RAW_IRON,
             RAW_GOLD: MINERAL_IDS.RAW_GOLD,
             WHEAT_SEEDS: 85,
             SAND: 15, WATER: 16,
             // Cascalho: granulado mineral das margens de água e dos bolsões
             // subterrâneos. O ID 18 é livre (17 é o minério de cobre).
             GRAVEL: 18,
             WATER_FLOW_1: 40, WATER_FLOW_2: 41, WATER_FLOW_3: 42,
             WATER_FLOW_4: 43, WATER_FLOW_5: 44, WATER_FLOW_6: 45, WATER_FLOW_7: 46, WATER_FALL: 47,
             TALL_GRASS: 84,
             STICK: 20, TORCH: 60, TORCH_WALL_XP: 61, TORCH_WALL_XN: 62, TORCH_WALL_ZP: 63, TORCH_WALL_ZN: 64, APPLE: 30, CHARCOAL: 31,
             // 65-73 pertencem às ferramentas de ouro/diamante/cobre; a porta
             // usa uma faixa livre para não colidir com esses IDs de item.
             WOOD_DOOR: 86, WOOD_DOOR_BOTTOM: 87, WOOD_DOOR_TOP: 88,
             WOOD_DOOR_BOTTOM_OPEN: 89, WOOD_DOOR_TOP_OPEN: 90,
             // Recurso do Mofim: o pó luminoso que ele solta e a lanterna que
             // se faz com ele (bloco sólido que emite luz).
             MOFIM_DUST: 91, MOFIM_LANTERN: 92,
             // Lã da ovelha: os blocos (93–95) e os fardos de lã que ela solta
             // ao ser tosquiada (96–98). Quatro fardos da mesma cor viram um
             // bloco. 99 fica com a tesoura, que é item puro (não vira bloco).
             WOOL_BLOCK_WHITE: 93, WOOL_BLOCK_GRAY: 94, WOOL_BLOCK_BLACK: 95,
             WOOL_WHITE: 96, WOOL_GRAY: 97, WOOL_BLACK: 98,
             SHEARS: 99,
             // A cama é **um item e dois blocos**: quebrar qualquer metade
             // devolve uma cama só, e o item entra no mundo pela metade dos pés.
             // Uma cama por cor de lã: um item (a peça da barra) e dois blocos
             // (as metades). A branca fica com os IDs de sempre — é a cama que
             // os saves antigos já têm.
             BED: 117, BED_HEAD: 118, BED_FOOT: 119,
             BED_GRAY: 120, BED_HEAD_GRAY: 121, BED_FOOT_GRAY: 122,
             BED_BLACK: 123, BED_HEAD_BLACK: 124, BED_FOOT_BLACK: 125,
             // As carnes moram em `world-meats.js`: 100–116, oito bichos ×
             // duas entradas (crua e assada). Mob novo que solta carne entra
             // lá, não aqui.
             COPPER_HELMET: 126, COPPER_CHESTPLATE: 127, COPPER_LEGGINGS: 128, COPPER_BOOTS: 129,
             IRON_HELMET: 130, IRON_CHESTPLATE: 131, IRON_LEGGINGS: 132, IRON_BOOTS: 133,
             GOLD_HELMET: 134, GOLD_CHESTPLATE: 135, GOLD_LEGGINGS: 136, GOLD_BOOTS: 137,
             DIAMOND_HELMET: 138, DIAMOND_CHESTPLATE: 139, DIAMOND_LEGGINGS: 140, DIAMOND_BOOTS: 141,
             WOODEN_SWORD: 142, STONE_SWORD: 143, COPPER_SWORD: 144, IRON_SWORD: 145, GOLD_SWORD: 146, DIAMOND_SWORD: 147,
             // Decoração subterrânea (Etapa 1 da atmosfera das cavernas):
             // formações de pedra penduradas/apoiadas e o cogumelo que ilumina.
             // Os três são `render: 'instanced'` — o mesher os pula e quem os
             // desenha é o InstancedBlockManager, um draw call por lote.
             STALACTITE: 148, STALAGMITE: 149, GLOW_MUSHROOM: 150,
             // A segunda célula do par de espeleotema. A formação alta
             // (1,35–1,75 bloco) atravessa o voxel seguinte, que fica registrado
             // como parte dela: quebrar qualquer metade derruba as duas, o mesmo
             // contrato da cama e da porta.
             STALACTITE_TIP: 151, STALAGMITE_TOP: 152,
             // Etapa 2 do cogumelo luminoso: o bloco antigo (150) virou **duas
             // variantes** com espectro de luz próprio. O 150 continua no jogo
             // como alias legado (`GLOW_MUSHROOM`) — saves antigos e o código
             // que ainda o cita continuam válidos.
             RED_GLOW_MUSHROOM: 153, BLUE_GLOW_MUSHROOM: 154,
             // Bioma de deserto: arenito em camadas, cacto espinhoso e arbusto seco.
             // IDs novos no fim da faixa persistida: dados de chunk seguem Uint8Array.
             SANDSTONE: 155, CACTUS: 156, DRY_BUSH: 157,
             ...MEAT_IDS };

/**
 * As três camas, uma por cor de lã.
 *
 * A cor não é enfeite: ela escolhe o **colchão** (tiles próprios, um par claro e
 * um escuro para a aba), o **item**, os **blocos** das duas metades e o **bloco de
 * lã** que entra na receita. Quem lê a tabela é o resto do jogo — a receita
 * (`RECIPES`), o mesher (que pergunta ao bloco qual é o seu `bed.color`) e o
 * ícone da barra.
 *
 * `woolBlock` é o bloco de lã (2×2 fardos), não o fardo solto: a cama se costura
 * de lã **em bloco**, como a receita clássica — fardo é o que a ovelha solta.
 *
 * O travesseiro não está aqui de propósito: ele é branco nas três.
 */
export const BED_VARIANTS = Object.freeze([
    { color: 'white', label: 'branca', woolBlock: ID.WOOL_BLOCK_WHITE, item: ID.BED,
      head: ID.BED_HEAD, foot: ID.BED_FOOT, top: TILE.BED_TOP, side: TILE.BED_SIDE },
    { color: 'gray', label: 'cinza', woolBlock: ID.WOOL_BLOCK_GRAY, item: ID.BED_GRAY,
      head: ID.BED_HEAD_GRAY, foot: ID.BED_FOOT_GRAY, top: TILE.BED_TOP_GRAY, side: TILE.BED_SIDE_GRAY },
    { color: 'black', label: 'preta', woolBlock: ID.WOOL_BLOCK_BLACK, item: ID.BED_BLACK,
      head: ID.BED_HEAD_BLACK, foot: ID.BED_FOOT_BLACK, top: TILE.BED_TOP_BLACK, side: TILE.BED_SIDE_BLACK },
].map(bed => Object.freeze({ ...bed, name: bed.color === 'white' ? 'Cama' : `Cama ${bed.label}` })));

export const BLOCKS = {
    [ID.GRASS]: { name: 'Grama',      hardness: 0.6, drop: ID.DIRT,   tool: 'shovel', tiles: { top: TILE.GRASS_TOP, side: TILE.GRASS_SIDE, bottom: TILE.DIRT } },
    [ID.STONE]: { name: 'Pedra',      hardness: 1.5, drop: ID.COBBLE, tool: 'pickaxe', requiresTool: true, minTier: 1, tiles: { top: TILE.STONE_TOP, side: TILE.STONE, iconRight: TILE.STONE_SIDE_X_POS, bottom: TILE.STONE_BOTTOM } },
    [ID.LOG]: { name: 'Madeira',    hardness: 2.0, drop: ID.LOG,    tool: 'axe',    tiles: { top: TILE.WOOD_END, side: TILE.WOOD, bottom: TILE.WOOD_END } },
    [ID.DIRT]: { name: 'Terra',      hardness: 0.5, drop: ID.DIRT,   tool: 'shovel', tiles: allFaces(TILE.DIRT) },
    [ID.COBBLE]: {
        name: 'Pedregulho', hardness: 2.0, drop: ID.COBBLE, tool: 'pickaxe', requiresTool: true, minTier: 1,
        tiles: {
            top: TILE.COBBLE_TOP, side: TILE.COBBLE, iconRight: TILE.COBBLE_SIDE_X_POS, bottom: TILE.COBBLE_BOTTOM,
            directional: {
                '+Z': TILE.COBBLE, '+X': TILE.COBBLE_SIDE_X_POS, '+Y': TILE.COBBLE_TOP,
                '-Z': TILE.COBBLE_SIDE_Z_NEG, '-X': TILE.COBBLE_SIDE_X_NEG, '-Y': TILE.COBBLE_BOTTOM,
            },
        },
    },
    [ID.PLANKS]: {
        name: 'Tábuas', hardness: 2.0, drop: ID.PLANKS, tool: 'axe',
        tiles: {
            top: TILE.PLANKS_TOP, side: TILE.PLANKS, bottom: TILE.PLANKS_BOTTOM,
            iconRight: TILE.PLANKS_SIDE_X_POS,
            directional: {
                '+Z': TILE.PLANKS, '+X': TILE.PLANKS_SIDE_X_POS, '+Y': TILE.PLANKS_TOP,
                '-Z': TILE.PLANKS_SIDE_Z_NEG, '-X': TILE.PLANKS_SIDE_X_NEG, '-Y': TILE.PLANKS_BOTTOM,
            },
        },
    },
    [ID.LEAVES]: { name: 'Folhas',     hardness: 0.2, drop: ID.APPLE, dropChance: 0.06, tool: null, render: 'cutout', tiles: { top: TILE.LEAVES_TOP, side: TILE.LEAVES, bottom: TILE.LEAVES_BOTTOM } },
    [ID.CRAFTING_TABLE]: { name: 'Bancada',    hardness: 2.5, drop: ID.CRAFTING_TABLE, tool: 'axe', station: 'crafting',
         tiles: { top: TILE.CRAFT_TOP, side: TILE.CRAFT_SIDE, front: TILE.CRAFT_FRONT, bottom: TILE.CRAFT_BOTTOM } },
    [ID.FURNACE]: { name: 'Forno',      hardness: 3.5, drop: ID.FURNACE, tool: 'pickaxe', requiresTool: true, minTier: 1, station: 'furnace',
         tiles: { top: TILE.FURNACE_TOP, side: TILE.FURNACE_SIDE, front: TILE.FURNACE_FRONT, bottom: TILE.FURNACE_BOTTOM } },
    [ID.CHEST]: {
        name: 'Baú', hardness: 2.5, drop: ID.CHEST, tool: 'axe', station: 'chest',
        tiles: {
            top: TILE.CHEST_TOP, side: TILE.CHEST_SIDE, front: TILE.CHEST_FRONT,
            bottom: TILE.CHEST_BOTTOM, iconRight: TILE.CHEST_FRONT,
            directional: {
                '+Z': TILE.CHEST_FRONT, '+X': TILE.CHEST_SIDE, '+Y': TILE.CHEST_TOP,
                '-Z': TILE.CHEST_BACK, '-X': TILE.CHEST_SIDE_X_NEG, '-Y': TILE.CHEST_BOTTOM,
            },
        },
    },
    [ID.WOOD_DOOR_BOTTOM]: {
        name: 'Porta de carvalho', hardness: 3, drop: ID.WOOD_DOOR, tool: 'axe', collectible: false,
        render: 'door', solid: true, door: { half: 'bottom', open: false, tile: TILE.WOOD_DOOR_LOWER },
        tiles: { top: TILE.WOOD_END, side: TILE.WOOD, front: TILE.WOOD_DOOR_LOWER, bottom: TILE.WOOD_END },
    },
    [ID.WOOD_DOOR_TOP]: {
        name: 'Porta de carvalho', hardness: 3, drop: ID.WOOD_DOOR, tool: 'axe', collectible: false,
        render: 'door', solid: true, door: { half: 'top', open: false, tile: TILE.WOOD_DOOR_UPPER },
        tiles: { top: TILE.WOOD_END, side: TILE.WOOD, front: TILE.WOOD_DOOR_UPPER, bottom: TILE.WOOD_END },
    },
    [ID.WOOD_DOOR_BOTTOM_OPEN]: {
        name: 'Porta de carvalho aberta', hardness: 3, drop: ID.WOOD_DOOR, tool: 'axe', collectible: false,
        render: 'door', solid: false, door: { half: 'bottom', open: true, tile: TILE.WOOD_DOOR_LOWER },
        tiles: { top: TILE.WOOD_END, side: TILE.WOOD, front: TILE.WOOD_DOOR_LOWER, bottom: TILE.WOOD_END },
    },
    [ID.WOOD_DOOR_TOP_OPEN]: {
        name: 'Porta de carvalho aberta', hardness: 3, drop: ID.WOOD_DOOR, tool: 'axe', collectible: false,
        render: 'door', solid: false, door: { half: 'top', open: true, tile: TILE.WOOD_DOOR_UPPER },
        tiles: { top: TILE.WOOD_END, side: TILE.WOOD, front: TILE.WOOD_DOOR_UPPER, bottom: TILE.WOOD_END },
    },
    ...createMineralBlocks(ID, TILE),
    [ID.SAND]: { hasGravity: true, name: 'Areia', hardness: 0.5, drop: ID.SAND, tool: 'shovel', tiles: allFaces(TILE.SAND) },
    // Cascalho: granulado mineral. Mais duro que a areia, mas ainda cavável
    // com a pá e quebrável à mão (como a areia e a terra) — não pede ferramenta.
    [ID.GRAVEL]: { hasGravity: true, name: 'Cascalho', hardness: 0.6, drop: ID.GRAVEL, tool: 'shovel', tiles: allFaces(TILE.GRAVEL) },
    [ID.SANDSTONE]: {
        name: 'Arenito', hardness: 0.8, drop: ID.SANDSTONE, tool: 'pickaxe',
        tiles: {
            top: TILE.SANDSTONE_TOP, side: TILE.SANDSTONE, iconRight: TILE.SANDSTONE_SIDE_X_POS,
            bottom: TILE.SANDSTONE_BOTTOM,
            directional: {
                '+Z': TILE.SANDSTONE, '+X': TILE.SANDSTONE_SIDE_X_POS, '+Y': TILE.SANDSTONE_TOP,
                '-Z': TILE.SANDSTONE_SIDE_Z_NEG, '-X': TILE.SANDSTONE_SIDE_X_NEG, '-Y': TILE.SANDSTONE_BOTTOM,
            },
        },
    },
    // Cacto: o volume vivo é instanciado (haste + braços), mas segue sólido na
    // colisão; as células verticais continuam sendo voxels normais no save.
    [ID.CACTUS]: {
        name: 'Cacto', hardness: 0.4, drop: ID.CACTUS, tool: null,
        render: 'instanced', desertFeature: 'cactus', solid: true, opaque: false,
        tiles: {
            top: TILE.CACTUS_TOP, side: TILE.CACTUS, iconRight: TILE.CACTUS_SIDE_X_POS,
            bottom: TILE.CACTUS_BOTTOM,
            directional: {
                '+Z': TILE.CACTUS, '+X': TILE.CACTUS_SIDE_X_POS, '+Y': TILE.CACTUS_TOP,
                '-Z': TILE.CACTUS_SIDE_Z_NEG, '-X': TILE.CACTUS_SIDE_X_NEG, '-Y': TILE.CACTUS_BOTTOM,
            },
        },
    },
    // Arbusto seco: planta pequena e não sólida, sempre apoiada em areia/arenito.
    [ID.DRY_BUSH]: { name: 'Arbusto seco', hardness: 0, drop: ID.STICK, dropChance: 0.45,
        collectible: false, tool: null, render: 'instanced', desertFeature: 'dry-bush',
        solid: false, opaque: false, tiles: allFaces(TILE.DRY_BUSH) },
    [ID.TALL_GRASS]: { name: 'Grama alta', hardness: 0, drop: null, collectible: false, tool: null,
        render: 'instanced', solid: false, opaque: false, tiles: allFaces(TILE.GRASS_TOP) },
    // Formações de pedra das cavernas. Quebram com picareta (rápido) ou à mão
    // (devagar) e não soltam item: o que o jogador ganha é o espaço liberado.
    // `solid: false` é o que garante o vão: elas nunca entram na colisão.
    // A malha vem dos seis templates de `world-cave-speleothems-render.js`
    // (três portes de cada família), nunca do mesher de chunks. `tiles` de pedra
    // é o que faz as partículas de quebra saírem na paleta STONE.
    [ID.STALACTITE]: { name: 'Estalactite', hardness: 1.2, drop: null, collectible: false, tool: 'pickaxe',
        render: 'instanced', solid: false, opaque: false, tiles: allFaces(TILE.STONE) },
    [ID.STALACTITE_TIP]: { name: 'Ponta de estalactite', hardness: 1.2, drop: null, collectible: false, tool: 'pickaxe',
        render: 'instanced', solid: false, opaque: false, tiles: allFaces(TILE.STONE) },
    [ID.STALAGMITE]: { name: 'Estalagmite', hardness: 1.2, drop: null, collectible: false, tool: 'pickaxe',
        render: 'instanced', solid: false, opaque: false, tiles: allFaces(TILE.STONE) },
    [ID.STALAGMITE_TOP]: { name: 'Topo de estalagmite', hardness: 1.2, drop: null, collectible: false, tool: 'pickaxe',
        render: 'instanced', solid: false, opaque: false, tiles: allFaces(TILE.STONE) },
    // Cogumelos bioluminescentes (Etapa 2). Cada cor é **um bloco próprio**, com
    // luz 6 (bem abaixo da tocha, 14) e o seu espectro: vermelho rubi
    // `LIGHT_SPECTRA.red` e azul cobalto `LIGHT_SPECTRA.blue`. A propagação e o
    // mesher carregam os três canais, então o brilho da parede vizinha é da cor
    // do cogumelo — sem mudar a luz quente da tocha.
    //
    // O bloco não é "coletável" (o ícone dele é o modelo, não um cubo — o mesmo
    // arranjo da porta): o item de mesmo ID é declarado à mão mais abaixo, e o
    // ícone sai das caixas de `glowMushroomBoxes(variant)`.
    [ID.RED_GLOW_MUSHROOM]: { name: 'Cogumelo luminoso vermelho', hardness: 0.1,
        drop: ID.RED_GLOW_MUSHROOM, collectible: false, tool: null,
        light: CAVE_MUSHROOM_LIGHT, lightSpectrum: 'red',
        render: 'instanced', solid: false, opaque: false,
        tiles: { top: TILE.GLOW_MUSHROOM_CAP_RED, side: TILE.GLOW_MUSHROOM_CAP_RED, bottom: TILE.GLOW_MUSHROOM_STEM } },
    [ID.BLUE_GLOW_MUSHROOM]: { name: 'Cogumelo luminoso azul', hardness: 0.1,
        drop: ID.BLUE_GLOW_MUSHROOM, collectible: false, tool: null,
        light: CAVE_MUSHROOM_LIGHT, lightSpectrum: 'blue',
        render: 'instanced', solid: false, opaque: false,
        tiles: { top: TILE.GLOW_MUSHROOM_CAP_BLUE, side: TILE.GLOW_MUSHROOM_CAP_BLUE, bottom: TILE.GLOW_MUSHROOM_STEM } },
    [ID.TORCH]: { name: 'Tocha', hardness: 0.3, drop: ID.TORCH, tool: null, light: 14, render: 'torch', solid: false, tiles: allFaces(TILE.TORCH_FLAME) },
    // Lanterna: um bloco sólido que ilumina (o sistema de luz pega qualquer
    // bloco com `light`), feito com o pó que o Mofim solta.
    [ID.MOFIM_LANTERN]: {
        name: 'Lanterna de mofim', hardness: 0.8, drop: ID.MOFIM_LANTERN, tool: null,
        light: 13, tiles: allFaces(TILE.MOFIM_LANTERN),
    },
    // Lã: bloco macio, quebra rápido com a mão e não pede ferramenta. As três
    // cores vêm da ovelha (branca, cinza e preta), cada uma com o seu bloco.
    [ID.WOOL_BLOCK_WHITE]: { name: 'Bloco de lã branca', hardness: 0.6, drop: ID.WOOL_BLOCK_WHITE, tool: null, tiles: allFaces(TILE.WOOL_WHITE) },
    [ID.WOOL_BLOCK_GRAY]: { name: 'Bloco de lã cinza', hardness: 0.6, drop: ID.WOOL_BLOCK_GRAY, tool: null, tiles: allFaces(TILE.WOOL_GRAY) },
    [ID.WOOL_BLOCK_BLACK]: { name: 'Bloco de lã preta', hardness: 0.6, drop: ID.WOOL_BLOCK_BLACK, tool: null, tiles: allFaces(TILE.WOOL_BLACK) },
    [ID.WATER]: { name: 'Água',      hardness: 100, drop: null, tool: null, render: 'liquid', solid: false, collectible: false, tiles: allFaces(TILE.WATER) }, // Água só existe no mundo
};

/**
 * O 150 (`GLOW_MUSHROOM`) é **alias legado**: a Etapa 1 tinha um cogumelo só e a
 * Etapa 2 o dividiu em dois blocos com espectro próprio (153/154).
 *
 * Ele **não** está em `BLOCKS` — um bloco ali é um tipo colocável, e ter dois
 * tipos para a mesma célula quebraria a unicidade item/bloco do catálogo. Quem
 * carrega um save antigo passa por `migrateLegacyBlock` ([[world-save-codec.js]])
 * e o 150 vira vermelho antes de tocar o mundo; `ID.GLOW_MUSHROOM` continua
 * exportado para o código e as ferramentas antigas perguntarem o número.
 */
export const LEGACY_GLOW_MUSHROOM_ID = 150;

BLOCKS[ID.WATER].waterLevel = 1;
BLOCKS[ID.WATER].waterSource = true;
for (let level = 1; level <= 7; level++) {
    BLOCKS[ID.WATER_FLOW_1 + level - 1] = {
        name: 'Água corrente', hardness: 100, drop: null, tool: null,
        render: 'liquid', solid: false, collectible: false, flowing: true,
        flowLevel: level, waterLevel: level / 8, tiles: allFaces(TILE.WATER),
    };
}
BLOCKS[ID.WATER_FALL] = {
    name: 'Queda d’água', hardness: 100, drop: null, tool: null,
    render: 'liquid', solid: false, collectible: false, flowing: true, falling: true,
    flowLevel: 8, waterLevel: 1, tiles: allFaces(TILE.WATER),
};

// Cama: dois voxels com geometria própria (`world-bed.js`). Ela é `solid`
// porque o jogador sobe nela — a colisão que vale é a caixa de 9/16 tratada na
// física — e não é opaca, porque móvel não faz sombra de parede. Uma entrada por
// cor × metade; `bed.part` e `bed.color` dizem ao mesher o que desenhar.
for (const bed of BED_VARIANTS) {
    const tiles = { top: bed.top, side: bed.side, bottom: TILE.WOOD_END };
    for (const part of ['foot', 'head']) {
        BLOCKS[bed[part]] = {
            name: bed.name, hardness: 0.8, drop: bed.item, tool: null, collectible: false,
            render: 'bed', solid: true, opaque: false,
            bed: { part, color: bed.color }, tiles,
        };
    }
}

for (const block of Object.values(BLOCKS)) {
    block.render ??= 'opaque';
    block.opaque ??= block.render === 'opaque';
    block.solid ??= true;
    block.collectible ??= block.drop != null;
}
for (const [id, orientation] of [
    [ID.TORCH_WALL_XP, [1, 0]], [ID.TORCH_WALL_XN, [-1, 0]],
    [ID.TORCH_WALL_ZP, [0, 1]], [ID.TORCH_WALL_ZN, [0, -1]],
]) BLOCKS[id] = { ...BLOCKS[ID.TORCH], collectible: false, orientation };

export const BlockCatalog = Object.fromEntries([
    [0, { id: 0, name: 'Ar', opaque: false }],
    ...Object.entries(BLOCKS).map(([id, block]) => [Number(id), {
        id: Number(id),
        name: block.name,
        opaque: Boolean(block.opaque),
    }]),
]);
BlockCatalog.isOpaque = function isOpaque(blockId) {
    if (blockId == null || blockId === 0) return false;
    return BlockCatalog[blockId]?.opaque === true;
};

export const ITEMS = {};
// Cada ícone de item ocupa a sua própria célula no atlas, a começar depois dos
// tiles do mundo. A contagem começa aqui porque os blocos — logo abaixo — já
// consomem as primeiras células com os ícones em 3D.
let nextTile = Math.max(...Object.values(TILE)) + 1;
// Bloco na barra/inventário: ícone em 3D. O sprite `block` monta o cubo
// isométrico a partir dos tiles do próprio bloco (world-block-icons.js), então
// cada bloco ganha a sua célula no atlas em vez de reaproveitar a do tile.
for (const [id, b] of Object.entries(BLOCKS)) {
    if (!b.collectible) continue;
    ITEMS[id] = {
        name: b.name,
        maxStack: 64,
        block: Number(id),
        sprite: { kind: 'block', mat: String(Number(id)) },
        iconTile: nextTile++,
    };
}

ITEMS[ID.STICK] = { name: 'Graveto', maxStack: 64, sprite: { kind: 'stick', mat: 'wood' }, iconTile: nextTile++ };
ITEMS[ID.WOOD_DOOR] = {
    name: 'Porta de carvalho', maxStack: 64, block: ID.WOOD_DOOR_BOTTOM,
    sprite: { kind: 'door', mat: 'oak' }, iconTile: nextTile++,
};
ITEMS[ID.WHEAT_SEEDS] = {
    name: 'Sementes de trigo', maxStack: 64,
    sprite: { kind: 'wheat-seeds', mat: 'wheat' }, iconTile: nextTile++,
};
ITEMS[ID.MOFIM_DUST] = {
    name: 'Pó luminoso', maxStack: 64,
    sprite: { kind: 'mofim-dust', mat: 'glow' }, iconTile: nextTile++,
};

// Cogumelos luminosos: o bloco não é coletável (para não ganhar o cubo
// automático do atlas) e o item entra aqui, com o ícone desenhado a partir do
// **modelo** — o mesmo arranjo da porta e da cama, em que o ícone e o objeto no
// mundo saem da mesma fonte. `block` devolve o bloco na hora de plantar.
// `mat` é a cor: `'red'`/`'blue'` escolhem o chapéu em `spritePixels`.
ITEMS[ID.RED_GLOW_MUSHROOM] = {
    name: 'Cogumelo luminoso vermelho', maxStack: 64, block: ID.RED_GLOW_MUSHROOM,
    sprite: { kind: 'cave-mushroom', mat: 'red' }, iconTile: nextTile++,
};
ITEMS[ID.BLUE_GLOW_MUSHROOM] = {
    name: 'Cogumelo luminoso azul', maxStack: 64, block: ID.BLUE_GLOW_MUSHROOM,
    sprite: { kind: 'cave-mushroom', mat: 'blue' }, iconTile: nextTile++,
};
// Item do alias 150: mesma pilha e mesmo bloco do vermelho, com ícone próprio
// para o inventário antigo continuar legível mesmo antes de migrar. Não ganha
// célula nova no atlas (reaproveita a do vermelho) — o save converte a pilha.
ITEMS[ID.GLOW_MUSHROOM] = {
    ...ITEMS[ID.RED_GLOW_MUSHROOM], name: 'Cogumelo luminoso',
};

// Fardos de lã: um item por cor, que stacka. É o que a ovelha solta.
for (const [key, label, color] of [['WHITE', 'branca', 'white'], ['GRAY', 'cinza', 'gray'], ['BLACK', 'preta', 'black']]) {
    ITEMS[ID['WOOL_' + key]] = {
        name: `Lã ${label}`, maxStack: 64,
        sprite: { kind: 'wool', mat: color }, iconTile: nextTile++,
    };
}

// A tesoura não é uma quarta "espécie" de ferramenta: `TOOL_KINDS` define os IDs
// das ferramentas por material (base + índice) e enfiar mais um tipo ali
// renumeraria picareta, machado e pá de todos os materiais — e os saves com
// isso. Ela é item próprio, com `tool.type` para o jogo reconhecer.
// As camas são uma peça só na barra: o ícone sai do modelo
// (world-textures.js › `spritePixels('bed', cor)`) e o bloco que ela vira é a
// metade dos pés daquela cor. Cama não stacka — é móvel, não recurso.
for (const bed of BED_VARIANTS) {
    ITEMS[bed.item] = {
        name: bed.name, maxStack: 1, block: bed.foot,
        sprite: { kind: 'bed', mat: bed.color }, iconTile: nextTile++,
    };
}

ITEMS[ID.SHEARS] = {
    name: 'Tesoura', maxStack: 1, maxDurability: 238,
    tool: { type: 'shears', tier: 1, speed: 1 },
    sprite: { kind: 'shears', mat: 'iron' }, iconTile: nextTile++,
};

const TOOL_MATS = {
    wood:  { label: 'de Madeira', tier: 1, speed: 2, durability: 59,  base: 21, ingredient: ID.PLANKS },
    stone: { label: 'de Pedra',   tier: 2, speed: 4, durability: 131, base: 24, ingredient: ID.COBBLE },
};
const TOOL_KINDS = [['pickaxe', 'Picareta'], ['axe', 'Machado'], ['shovel', 'Pá']];
for (const product of MINERAL_PRODUCTS) {
    ITEMS[product.id] = {
        name: product.name,
        maxStack: 64,
        sprite: product.sprite,
        iconTile: nextTile++,
    };
}

const toolMaterials = [
    ...Object.entries(TOOL_MATS).map(([key, material]) => ({ key, ...material })),
    ...MINERAL_TOOL_MATERIALS.map(({ key, label, tier, speed, durability, baseId, ingredient }) => ({
        key, label, tier, speed, durability, base: baseId, ingredient,
    })),
];
for (const m of toolMaterials) {
    TOOL_KINDS.forEach(([kind, label], k) => {
        const id = m.base + k;
        ITEMS[id] = {
            name: `${label} ${m.label}`,
            maxStack: 1,
            maxDurability: m.durability,
            tool: { type: kind, tier: m.tier, speed: m.speed },
            sprite: { kind, mat: m.key },
            iconTile: nextTile++,
        };
        m['id_' + kind] = id;
    });
}

const SWORD_DEFS = [
    { id: ID.WOODEN_SWORD,  mat: 'wood',    label: 'de Madeira',  durability: 59,   damage: 4 },
    { id: ID.STONE_SWORD,   mat: 'stone',   label: 'de Pedra',    durability: 131,  damage: 5 },
    { id: ID.COPPER_SWORD,  mat: 'copper',  label: 'de Cobre',    durability: 190,  damage: 5 },
    { id: ID.IRON_SWORD,    mat: 'iron',    label: 'de Ferro',    durability: 250,  damage: 6 },
    { id: ID.GOLD_SWORD,    mat: 'gold',    label: 'de Ouro',     durability: 32,   damage: 4 },
    { id: ID.DIAMOND_SWORD, mat: 'diamond', label: 'de Diamante', durability: 1561, damage: 7 },
];
for (const s of SWORD_DEFS) {
    ITEMS[s.id] = {
        name: `Espada ${s.label}`,
        maxStack: 1,
        maxDurability: s.durability,
        tool: { type: 'sword', tier: 0, speed: 1, damage: s.damage },
        sprite: { kind: 'sword', mat: s.mat },
        iconTile: nextTile++,
    };
    // Permite receitas por material.
    const m = toolMaterials.find(tm => tm.key === s.mat);
    if (m) m.id_sword = s.id;
}

ITEMS[ID.APPLE]    = { name: 'Maçã', maxStack: 64, food: { hunger: 4, sat: 2.4 }, sprite: { kind: 'apple', mat: 'food' }, iconTile: nextTile++ };
ITEMS[ID.CHARCOAL] = { name: 'Carvão vegetal', maxStack: 64, sprite: { kind: 'charcoal', mat: 'coal' }, iconTile: nextTile++ };
// As carnes — crua e assada, uma dupla por bicho, na ordem da tabela de
// `world-meats.js`. A crua é o que o corpo derruba ao morrer (e come menos que a
// maçã: é carne de bicho magro); a assada sai do forno e alimenta bem mais.
// O `mat` do sprite diz se a arte é a crua ou a tostada.
for (const meat of MEATS) {
    for (const parte of [meat.raw, meat.cooked]) {
        ITEMS[parte.id] = {
            name: parte.name,
            maxStack: 64,
            food: { ...parte.food },
            sprite: { ...parte.sprite },
            iconTile: nextTile++,
        };
    }
}
// Peças de armadura independentes; apenas aparência nesta etapa.
ITEMS[ID.COPPER_HELMET] = { name: 'Capacete de cobre', maxStack: 1, maxDurability: 121, armorSlot: 'helmet', armorPoints: 2, sprite: {kind:'copper-helmet', mat:'copper'}, iconTile: nextTile++ };
ITEMS[ID.COPPER_CHESTPLATE] = { name: 'Peitoral de cobre', maxStack: 1, maxDurability: 176, armorSlot: 'chest', armorPoints: 4, sprite: {kind:'copper-chestplate', mat:'copper'}, iconTile: nextTile++ };
ITEMS[ID.COPPER_LEGGINGS] = { name: 'Calça de cobre', maxStack: 1, maxDurability: 165, armorSlot: 'legs', armorPoints: 3, sprite: {kind:'copper-leggings', mat:'copper'}, iconTile: nextTile++ };
ITEMS[ID.COPPER_BOOTS] = { name: 'Botas de cobre', maxStack: 1, maxDurability: 143, armorSlot: 'feet', armorPoints: 1, sprite: {kind:'copper-boots', mat:'copper'}, iconTile: nextTile++ };
ITEMS[ID.IRON_HELMET] = { name: 'Capacete de ferro', maxStack: 1, maxDurability: 165, armorSlot: 'helmet', armorPoints: 2, sprite: {kind:'iron-helmet', mat:'iron'}, iconTile: nextTile++ };
ITEMS[ID.IRON_CHESTPLATE] = { name: 'Peitoral de ferro', maxStack: 1, maxDurability: 240, armorSlot: 'chest', armorPoints: 6, sprite: {kind:'iron-chestplate', mat:'iron'}, iconTile: nextTile++ };
ITEMS[ID.IRON_LEGGINGS] = { name: 'Calça de ferro', maxStack: 1, maxDurability: 225, armorSlot: 'legs', armorPoints: 5, sprite: {kind:'iron-leggings', mat:'iron'}, iconTile: nextTile++ };
ITEMS[ID.IRON_BOOTS] = { name: 'Botas de ferro', maxStack: 1, maxDurability: 195, armorSlot: 'feet', armorPoints: 2, sprite: {kind:'iron-boots', mat:'iron'}, iconTile: nextTile++ };
ITEMS[ID.GOLD_HELMET] = { name: 'Capacete de ouro', maxStack: 1, maxDurability: 77, armorSlot: 'helmet', armorPoints: 2, sprite: {kind:'gold-helmet', mat:'gold'}, iconTile: nextTile++ };
ITEMS[ID.GOLD_CHESTPLATE] = { name: 'Peitoral de ouro', maxStack: 1, maxDurability: 112, armorSlot: 'chest', armorPoints: 5, sprite: {kind:'gold-chestplate', mat:'gold'}, iconTile: nextTile++ };
ITEMS[ID.GOLD_LEGGINGS] = { name: 'Calça de ouro', maxStack: 1, maxDurability: 105, armorSlot: 'legs', armorPoints: 3, sprite: {kind:'gold-leggings', mat:'gold'}, iconTile: nextTile++ };
ITEMS[ID.GOLD_BOOTS] = { name: 'Botas de ouro', maxStack: 1, maxDurability: 91, armorSlot: 'feet', armorPoints: 1, sprite: {kind:'gold-boots', mat:'gold'}, iconTile: nextTile++ };
ITEMS[ID.DIAMOND_HELMET] = { name: 'Capacete de diamante', maxStack: 1, maxDurability: 363, armorSlot: 'helmet', armorPoints: 3, armorToughness: 2, sprite: {kind:'diamond-helmet', mat:'diamond'}, iconTile: nextTile++ };
ITEMS[ID.DIAMOND_CHESTPLATE] = { name: 'Peitoral de diamante', maxStack: 1, maxDurability: 528, armorSlot: 'chest', armorPoints: 8, armorToughness: 2, sprite: {kind:'diamond-chestplate', mat:'diamond'}, iconTile: nextTile++ };
ITEMS[ID.DIAMOND_LEGGINGS] = { name: 'Calça de diamante', maxStack: 1, maxDurability: 495, armorSlot: 'legs', armorPoints: 6, armorToughness: 2, sprite: {kind:'diamond-leggings', mat:'diamond'}, iconTile: nextTile++ };
ITEMS[ID.DIAMOND_BOOTS] = { name: 'Botas de diamante', maxStack: 1, maxDurability: 429, armorSlot: 'feet', armorPoints: 3, armorToughness: 2, sprite: {kind:'diamond-boots', mat:'diamond'}, iconTile: nextTile++ };
ITEMS[ID.TORCH].sprite = { kind: 'torch', mat: 'wood' };

// O atlas é uma grade fixa, não uma fileira única: com 16 colunas a largura
// fica em 512 px e a altura cresce em linhas de 32 px (os 181 slots atuais usam
// 12 linhas = 384 px). Assim a textura nunca chega perto do limite garantido de
// 2048 px em WebGL e novos tiles só ocupam a próxima célula livre.
export const ATLAS_COLUMNS = 16;
const ATLAS_TILE_COUNT = [
    ...Object.values(TILE),
    ...Object.values(BLOCKS).flatMap(block => Object.values(block.tiles).flatMap(value =>
        typeof value === 'number' ? [value] : Object.values(value))),
    ...Object.values(ITEMS).map(item => item.iconTile),
].reduce((count, tile) => Math.max(count, tile + 1), 0);
export const ATLAS_ROWS = Math.max(1, Math.ceil(ATLAS_TILE_COUNT / ATLAS_COLUMNS));
// Afastamento (em pixels do atlas) das bordas de cada célula ao montar as UVs,
// para a filtragem nunca amostrar o tile vizinho.
export const ATLAS_UV_PAD_PX = 0.5;

export function atlasCell(tile) {
    const index = Number.isFinite(tile) ? Math.max(0, Math.floor(tile)) : 0;
    return { col: index % ATLAS_COLUMNS, row: Math.floor(index / ATLAS_COLUMNS) };
}

// Retângulo do tile no canvas do atlas (origem no canto superior esquerdo).
export function atlasTileRect(tile) {
    const { col, row } = atlasCell(tile);
    return { x: col * TILE_PX, y: row * TILE_PX, size: TILE_PX };
}

// Retângulo do tile em coordenadas UV. O canvas é desenhado de cima para
// baixo, mas o three usa flipY: a linha 0 do atlas ocupa o topo da textura, ou
// seja, a faixa de v mais alta. `padPx` afasta a amostragem das bordas da
// célula (em pixels), evitando vazar para o tile vizinho.
//
// `atlasUVInto` escreve em um objeto reaproveitado: o mesher chama isso para
// cada face e não deve alocar um objeto por chamada.
export function atlasUVInto(tile, padPx = 0, out = {}) {
    const index = Number.isFinite(tile) ? Math.max(0, Math.floor(tile)) : 0;
    const col = index % ATLAS_COLUMNS;
    const row = (index - col) / ATLAS_COLUMNS;
    const width = ATLAS_COLUMNS * TILE_PX;
    const height = ATLAS_ROWS * TILE_PX;
    const pad = Math.max(0, Math.min(TILE_PX / 2 - 1, padPx));
    out.u0 = (col * TILE_PX + pad) / width;
    out.v0 = ((ATLAS_ROWS - 1 - row) * TILE_PX + pad) / height;
    out.uWidth = (TILE_PX - 2 * pad) / width;
    out.vHeight = (TILE_PX - 2 * pad) / height;
    return out;
}

export function atlasUV(tile, padPx = 0) {
    return atlasUVInto(tile, padPx, {});
}

export const SMELT = {
    [ID.COBBLE]: { result: ID.STONE, time: 10 },
    [ID.LOG]: { result: ID.CHARCOAL, time: 10 },
    ...Object.fromEntries(MINERAL_SMELTING.map(({ ore, result, time }) => [ore, { result, time }])),
    // Toda carne assa: a tabela vem de `world-meats.js`, então um bicho novo com
    // carne entra no forno, no livro de receitas e na dica do slot sozinho.
    ...Object.fromEntries(MEAT_SMELTING.map(({ raw, cooked, time }) => [raw, { result: cooked, time }])),
};
export const FUEL = { [ID.PLANKS]: 15, [ID.LOG]: 15, [ID.STICK]: 5, [ID.COAL]: 80, [ID.CHARCOAL]: 80 };

export const RECIPES = [];
function trimShape(rows) {
    let r0 = rows.length, r1 = -1, c0 = Infinity, c1 = -1;
    rows.forEach((row, r) => row.forEach((v, c) => {
        if (v) { r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
    }));
    if (r1 < 0) return null;
    return rows.slice(r0, r1 + 1).map(row => row.slice(c0, c1 + 1));
}
function defRecipe(shape, result, count = 1) { RECIPES.push({ kind: 'shaped', shape: trimShape(shape), result, count }); }
function defShapeless(ingredients, result, count = 1) {
    RECIPES.push({ kind: 'shapeless', ingredients: ingredients.slice(), result, count });
}

defShapeless([ID.LOG], ID.PLANKS, 4);
defRecipe([[ID.SAND, ID.SAND], [ID.SAND, ID.SAND]], ID.SANDSTONE);
defRecipe([[ID.COAL], [ID.STICK]], ID.TORCH, 4);
defRecipe([[ID.CHARCOAL], [ID.STICK]], ID.TORCH, 4);
defRecipe([[ID.PLANKS], [ID.PLANKS]], ID.STICK, 4);
for (const m of toolMaterials) {
    const M = m.ingredient, S = ID.STICK;
    defRecipe([[M, M, M], [null, S, null], [null, S, null]], m.id_pickaxe);
    defRecipe([[M, M], [M, S], [null, S]], m.id_axe);
    defRecipe([[M], [S], [S]], m.id_shovel);
    defRecipe([[M], [M], [S]], m.id_sword);
}
defRecipe([[ID.PLANKS, ID.PLANKS], [ID.PLANKS, ID.PLANKS]], ID.CRAFTING_TABLE);
defRecipe([[ID.COBBLE, ID.COBBLE, ID.COBBLE], [ID.COBBLE, null, ID.COBBLE], [ID.COBBLE, ID.COBBLE, ID.COBBLE]], ID.FURNACE);
defRecipe([[ID.PLANKS, ID.PLANKS, ID.PLANKS], [ID.PLANKS, null, ID.PLANKS], [ID.PLANKS, ID.PLANKS, ID.PLANKS]], ID.CHEST);
defRecipe([[ID.PLANKS, ID.PLANKS], [ID.PLANKS, ID.PLANKS], [ID.PLANKS, ID.PLANKS]], ID.WOOD_DOOR, 3);
// Pó luminoso + tábuas: a lanterna do Mofim. Três pós por lanterna é o que faz
// valer a pena caçar (cada bicho solta um ou dois).
defRecipe([[ID.MOFIM_DUST, ID.MOFIM_DUST], [ID.MOFIM_DUST, ID.PLANKS]], ID.MOFIM_LANTERN);
// Tesoura: duas barras de ferro na diagonal (como no Minecraft — reconhecível
// sem tutorial). Ela não mina mais rápido nada: serve para tosquiar.
defRecipe([[ID.IRON_INGOT, null], [null, ID.IRON_INGOT]], ID.SHEARS);
// Armadura de cobre: silhuetas clássicas, com barras (não minério bruto).
// A bancada 3×3 é necessária para capacete, peitoral e calça.
const C = ID.COPPER_INGOT;
defRecipe([[C, C, C], [C, null, C]], ID.COPPER_HELMET);
defRecipe([[C, null, C], [C, C, C], [C, C, C]], ID.COPPER_CHESTPLATE);
defRecipe([[C, C, C], [C, null, C], [C, null, C]], ID.COPPER_LEGGINGS);
defRecipe([[C, null, C], [C, null, C]], ID.COPPER_BOOTS);
const I = ID.IRON_INGOT;
defRecipe([[I, I, I], [I, null, I]], ID.IRON_HELMET);
defRecipe([[I, null, I], [I, I, I], [I, I, I]], ID.IRON_CHESTPLATE);
defRecipe([[I, I, I], [I, null, I], [I, null, I]], ID.IRON_LEGGINGS);
defRecipe([[I, null, I], [I, null, I]], ID.IRON_BOOTS);
const G = ID.GOLD_INGOT;
defRecipe([[G, G, G], [G, null, G]], ID.GOLD_HELMET);
defRecipe([[G, null, G], [G, G, G], [G, G, G]], ID.GOLD_CHESTPLATE);
defRecipe([[G, G, G], [G, null, G], [G, null, G]], ID.GOLD_LEGGINGS);
defRecipe([[G, null, G], [G, null, G]], ID.GOLD_BOOTS);
const D = ID.DIAMOND_ORE; // Item de diamante compartilha o ID histórico do minério.
defRecipe([[D, D, D], [D, null, D]], ID.DIAMOND_HELMET);
defRecipe([[D, null, D], [D, D, D], [D, D, D]], ID.DIAMOND_CHESTPLATE);
defRecipe([[D, D, D], [D, null, D], [D, null, D]], ID.DIAMOND_LEGGINGS);
defRecipe([[D, null, D], [D, null, D]], ID.DIAMOND_BOOTS);

// Quatro fardos da mesma cor viram o bloco daquela cor. Sem mistura: lã cinza
// não entra na receita da branca.
defRecipe([[ID.WOOL_WHITE, ID.WOOL_WHITE], [ID.WOOL_WHITE, ID.WOOL_WHITE]], ID.WOOL_BLOCK_WHITE);
defRecipe([[ID.WOOL_GRAY, ID.WOOL_GRAY], [ID.WOOL_GRAY, ID.WOOL_GRAY]], ID.WOOL_BLOCK_GRAY);
defRecipe([[ID.WOOL_BLACK, ID.WOOL_BLACK], [ID.WOOL_BLACK, ID.WOOL_BLACK]], ID.WOOL_BLOCK_BLACK);
// Cama: três **blocos** de lã em cima, três tábuas embaixo — a mesma silhueta da
// receita clássica, que se reconhece sem tutorial. Sai uma cama por vez e a lã
// manda na cor: branca, cinza e preta não se misturam (o jogo não tem corante).
// O fardo solto (o que a ovelha derruba) não entra aqui: ele vira bloco na
// bancada, 2×2, e é o bloco que costura a cama.
for (const bed of BED_VARIANTS) {
    defRecipe([[bed.woolBlock, bed.woolBlock, bed.woolBlock], [ID.PLANKS, ID.PLANKS, ID.PLANKS]], bed.item);
}

function shapesEqual(a, b) {
    if (a.length !== b.length || a[0].length !== b[0].length) return false;
    return a.every((row, r) => row.every((v, c) => v === b[r][c]));
}
export function matchRecipe(inv, craftN) {
    const n = craftN, s = inv.slots, rows = [];
    for (let r = 0; r < n; r++) {
        const row = [];
        for (let c = 0; c < n; c++) row.push(s[r * n + c]?.id ?? null);
        rows.push(row);
    }
    const grid = trimShape(rows);
    if (!grid) return null;
    const mirrored = grid.map(row => row.slice().reverse());
    const ingredients = s.slice(0, n * n).filter(Boolean).map(stack => stack.id).sort((a, b) => a - b);
    for (const r of RECIPES) {
        if (r.kind === 'shapeless') {
            const required = r.ingredients.slice().sort((a, b) => a - b);
            if (ingredients.length === required.length && ingredients.every((id, i) => id === required[i])) {
                return { id: r.result, count: r.count };
            }
            continue;
        }
        if (shapesEqual(r.shape, grid) || shapesEqual(r.shape, mirrored)) return { id: r.result, count: r.count };
    }
    return null;
}


/** Blocos granulares que perdem apoio após uma edição do mundo. */
export function isGravityBlock(id) { return BLOCKS[id]?.hasGravity === true; }
