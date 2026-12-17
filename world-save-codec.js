import { BLOCKS, ID, ITEMS } from './world-catalog.js';
import { ARMOR_SLOTS, canEquipArmor } from './src/inventory/inventory-armor.js';
import { parseGameMode, SURVIVAL } from './world-creative.js';
import { LEGACY_MINERAL_ITEM_MAP } from './world-minerals.js';
import { parseBlockFacings } from './world-block-orientation.js';
import { chunkKey, floorDiv, idx } from './world-grid.js';
import {
    CHUNK_SIZE, DEATH_DROP_TTL, MAX_BREATH, MAX_HEALTH, MAX_HUNGER,
    PLAYER_INVENTORY_SIZE, START_TIME, WORLD_HEIGHT,
} from './world-save-settings.js';

export const WORLD_SAVE_VERSION = 1;

/**
 * Migração dos **blocos** que a Etapa 2 do cogumelo luminoso substituiu.
 *
 * O 150 antigo (um cogumelo só, chapéu turquesa) virou dois blocos com luz
 * colorida (153 vermelho e 154 azul). Aplicada na leitura do save, **antes** de
 * o mundo ser montado: um mundo antigo com 150 no mapa vira 153 (vermelho), a
 * variante que preserva o ida-e-volta dos testes e a presença do cogumelo no
 * mesmo lugar. `GLOW_MUSHROOM` continua existindo como alias do catálogo para
 * código de terceiros e save antigo em memória — esta tabela é a única
 * autoridade sobre o que entra no mundo.
 */
export const LEGACY_BLOCK_MAP = Object.freeze({
    [ID.GLOW_MUSHROOM]: ID.RED_GLOW_MUSHROOM,
});

/** Migração dos **itens**: o item 150 antigo vira pilha de vermelho (153). */
export const LEGACY_ITEM_MAP = Object.freeze({
    [ID.GLOW_MUSHROOM]: ID.RED_GLOW_MUSHROOM,
});

/** Bloco de save antigo → bloco atual (ou o mesmo, se não é legado). */
export function migrateLegacyBlock(type) {
    return LEGACY_BLOCK_MAP[type] ?? type;
}

/** Item de save antigo → item atual (ou o mesmo, se não é legado). */
export function migrateLegacyItem(id) {
    return LEGACY_ITEM_MAP[id] ?? id;
}

// Converte o estado do jogo para o formato persistido e valida saves antes
// que qualquer dado carregado seja aplicado ao mundo.
export function createWorldSaveCodec({ version = WORLD_SAVE_VERSION } = {}) {
    const packStack = stack => stack
        ? { id: stack.id, count: stack.count, damage: stack.damage || 0 }
        : null;

    function build(state, { deferEdits = false } = {}) {
        const edits = [];
        for (const [key, chunkEdits] of state.world.edits) {
            let flat = state.world.editCache.get(key);
            if (deferEdits) {
                // Map copiado para o fallback poder usar o MESMO snapshot mesmo
                // depois que o jogo continuar. Buffers de cache são imutáveis.
                edits.push([key, flat ?? new Map(chunkEdits)]);
                continue;
            }
            if (!flat) {
                flat = new Uint16Array(chunkEdits.size * 2);
                let cursor = 0;
                for (const [index, type] of chunkEdits) {
                    flat[cursor++] = index;
                    flat[cursor++] = type;
                }
                state.world.editCache.set(key, flat);
            }
            edits.push([key, flat]);
        }

        return {
            v: version,
            seed: state.seed,
            gameMode: parseGameMode(state.gameMode) || SURVIVAL,
            time: Date.now(),
            worldTime: state.worldTime,
            blockFacings: state.world.blockFacings.serialize(WORLD_HEIGHT),
            player: { ...state.player },
            selectedSlot: state.selectedSlot,
            inventory: state.inventory.map(packStack),
            armor: ARMOR_SLOTS.map((_,i) => packStack(state.armor?.[i])),
            drops: state.drops.filter(drop => drop.age < drop.ttl).map(drop => ({
                id: drop.id, count: drop.count, damage: drop.damage || 0,
                x: drop.pos.x, y: drop.pos.y, z: drop.pos.z, age: drop.age, ttl: drop.ttl,
            })),
            chests: Array.from(state.chests, ([key, chest]) => [key, chest.inv.slots.map(packStack)]),
            furnaces: Array.from(state.furnaces, ([key, furnace]) => [key, {
                slots: furnace.inv.slots.map(packStack),
                burn: furnace.burn,
                burnMax: furnace.burnMax,
                cook: furnace.cook,
                fuelKind: furnace.fuelKind === 'wood' ? 'wood' : furnace.fuelKind === 'coal' ? 'coal' : null,
            }]),
            edits,
            // Célula da cama em que o jogador dormiu por último (o ponto de
            // renascimento). Sem cama, o campo vai nulo.
            bedSpawn: state.bedSpawn ? { ...state.bedSpawn } : null,
        };
    }

    function sanitizeStack(stack) {
        if (!stack) return null;
        if (stack.id === ID.WATER) return null;
        const id = migrateLegacyItem(LEGACY_MINERAL_ITEM_MAP[stack.id] ?? stack.id);
        const item = ITEMS[id];
        if (!item || !Number.isInteger(stack.count) || stack.count < 1 || stack.count > item.maxStack) {
            console.warn('Pilha inválida descartada durante o carregamento do save:', stack);
            return null;
        }
        const clean = { id, count: stack.count };
        if (item.maxDurability && stack.damage > 0 && stack.damage < item.maxDurability) clean.damage = stack.damage;
        return clean;
    }

    function parseChests(list) {
        const chests = new Map();
        if (!Array.isArray(list)) return chests;
        for (const entry of list) {
            if (!Array.isArray(entry)) continue;
            const [key, slots] = entry;
            if (typeof key !== 'string' || !/^-?\d+,\d+,-?\d+$/.test(key) || !Array.isArray(slots) || slots.length !== 27) continue;
            const cleanSlots = slots.map(stack => {
                try { return sanitizeStack(stack); }
                catch { return null; }
            });
            chests.set(key, { slots: cleanSlots });
        }
        return chests;
    }

    function parseDrops(list) {
        const drops = [];
        if (!Array.isArray(list)) return drops;
        for (const entry of list) {
            const id = entry && (LEGACY_MINERAL_ITEM_MAP[entry.id] ?? entry.id);
            const item = entry && ITEMS[id];
            if (!item || !Number.isInteger(entry.count) || entry.count < 1 || entry.count > item.maxStack) continue;
            if (![entry.x, entry.y, entry.z].every(Number.isFinite)) continue;
            const damage = item.maxDurability && entry.damage > 0 && entry.damage < item.maxDurability ? entry.damage : 0;
            drops.push({
                id, count: entry.count, damage,
                x: entry.x, y: entry.y, z: entry.z,
                age: Math.max(0, +entry.age || 0),
                ttl: Math.min(DEATH_DROP_TTL, Math.max(1, +entry.ttl || 300)),
            });
        }
        return drops;
    }

    // A célula da cama é só um endereço: inteiro, dentro do mundo. Se a cama
    // não estiver mais lá, quem carrega descarta (o jogo confere o bloco).
    function parseBedSpawn(value) {
        if (!value || typeof value !== 'object') return null;
        const { x, y, z } = value;
        if (![x, y, z].every(Number.isInteger)) return null;
        if (y < 0 || y >= WORLD_HEIGHT) return null;
        return { x, y, z };
    }

    function validate(data, expectedSeed) {
        try {
            if (!data || data.v !== version || data.seed !== expectedSeed) return null;
            const player = data.player;
            if (![player.x, player.y, player.z, player.health, player.hunger].every(Number.isFinite)) return null;
            if (player.breath !== undefined && !Number.isFinite(player.breath)) return null;
            if (!Array.isArray(data.inventory) || data.inventory.length !== PLAYER_INVENTORY_SIZE) return null;
            const inventory = data.inventory.map(sanitizeStack);
            // Saves anteriores não possuem armadura; um item incompatível nunca é equipado.
            const armor = ARMOR_SLOTS.map((_,i) => {
                const stack = sanitizeStack(Array.isArray(data.armor) ? data.armor[i] : null);
                return canEquipArmor(i, stack) ? stack : null;
            });

            const edits = new Map();
            const maxIndex = CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT;
            for (const [key, list] of data.edits) {
                const flat = Array.isArray(list[0]) ? list.flat() : list;
                if (flat.length % 2) throw new Error('lista de edições inválida');
                const chunkEdits = new Map();
                for (let cursor = 0; cursor < flat.length; cursor += 2) {
                    const index = flat[cursor], type = flat[cursor + 1];
                    if (!Number.isInteger(index) || index < 0 || index >= maxIndex) throw new Error('índice inválido');
                    // Saves da Etapa 1 trazem o cogumelo 150; ele entra no
                    // mundo como a variante vermelha (a cor mais próxima da
                    // presença do antigo) em vez de virar "bloco inválido".
                    const migrated = type === 0 ? 0 : migrateLegacyBlock(type);
                    if (migrated !== 0 && !BLOCKS[migrated]) throw new Error('bloco inválido');
                    chunkEdits.set(index, migrated);
                }
                edits.set(String(key), chunkEdits);
            }

            const blockFacings = parseBlockFacings(data.blockFacings, WORLD_HEIGHT, (x, y, z) => {
                const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
                const localIndex = idx(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE);
                const type = edits.get(chunkKey(cx, cz))?.get(localIndex);
                // A cama guarda a direção sem ter face frontal: sem esta
                // exceção ela voltava do save sempre virada para o sul.
                return BLOCKS[type]?.tiles.front !== undefined || BLOCKS[type]?.render === 'bed';
            });

            const furnaces = new Map();
            for (const [key, furnace] of (data.furnaces || [])) {
                if (!/^-?\d+,\d+,-?\d+$/.test(key) || !Array.isArray(furnace.slots) || furnace.slots.length !== 3) {
                    throw new Error('forno inválido');
                }
                const slots = furnace.slots.map(sanitizeStack);
                furnaces.set(key, {
                    slots,
                    burn: Math.max(0, +furnace.burn || 0),
                    burnMax: Math.max(0, +furnace.burnMax || 0),
                    cook: Math.max(0, +furnace.cook || 0),
                    fuelKind: furnace.fuelKind === 'wood' ? 'wood' : furnace.fuelKind === 'coal' ? 'coal' : null,
                });
            }

            return {
                player: {
                    x: player.x, y: player.y, z: player.z,
                    health: player.health > 0 ? Math.min(MAX_HEALTH, player.health) : 1,
                    hunger: Math.min(MAX_HUNGER, Math.max(0, player.hunger)),
                    saturation: Math.min(MAX_HUNGER, Math.max(0, Number.isFinite(player.saturation) ? player.saturation : 5)),
                    breath: Math.min(MAX_BREATH, Math.max(0, Number.isFinite(player.breath) ? player.breath : MAX_BREATH)),
                },
                selectedSlot: data.selectedSlot >= 0 && data.selectedSlot < 9 ? data.selectedSlot | 0 : 0,
                inventory,
                gameMode: parseGameMode(data.gameMode) || SURVIVAL,
                armor,
                edits,
                blockFacings,
                furnaces,
                drops: parseDrops(data.drops),
                chests: parseChests(data.chests),
                worldTime: Number.isFinite(data.worldTime) ? ((data.worldTime % 1) + 1) % 1 : START_TIME,
                bedSpawn: parseBedSpawn(data.bedSpawn),
            };
        } catch {
            return null;
        }
    }

    return { build, validate };
}

/** Compacta somente deltas ainda não codificados. O esquema persistido é v1. */
export function encodeSaveSnapshot(snapshot) {
    const edits = snapshot.edits.map(([key, source]) => {
        if (source instanceof Uint16Array) return [key, source];
        const flat = new Uint16Array(source.size * 2);
        let i = 0;
        for (const [index, type] of source) { flat[i++] = index; flat[i++] = type; }
        return [key, flat];
    });
    return { ...snapshot, edits };
}

/** Nunca transfere o buffer de um chunk vivo ou do cache do mundo. */
export function transferableSaveSnapshot(snapshot) {
    const transfer = [];
    const edits = snapshot.edits.map(([key, source]) => {
        if (!(source instanceof Uint16Array)) return [key, source];
        const copy = source.slice();
        transfer.push(copy.buffer);
        return [key, copy];
    });
    return { snapshot: { ...snapshot, edits }, transfer };
}
