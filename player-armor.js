import { ID } from './world-catalog.js';
import {
    ARMOR_PALETTES,
    buildHelmet,
    buildChest,
    buildLeggings,
    buildBoots,
    addArmorDetails,
} from './src/player/armor/armor-builder.js';

/** Peças visuais separadas e articuladas, inclusive conjuntos mistos.
 *  A geometria das peças é idêntica entre os materiais; apenas a paleta de
 *  cores muda (ver `armor-builder.js`). */
export function createPlayerArmor(THREE, model, unit) {
    // Nomes dos grupos devem permanecer os mesmos (usados por testes/referências).
    const copper = [
        buildHelmet(THREE, model, unit, ARMOR_PALETTES.copper, { name: 'copper-helmet-revised' }),
        buildChest(THREE, model, unit, ARMOR_PALETTES.copper),
        buildLeggings(THREE, model, unit, ARMOR_PALETTES.copper, { name: 'copper-leggings-leg' }),
        buildBoots(THREE, model, unit, ARMOR_PALETTES.copper, { name: 'copper-boot-preview', option: 2 }),
    ];
    // Desativar cada conjunto antes de criar o próximo preserva o estado
    // original de cabelo e roupas ao trocar de material.
    copper.forEach(piece => piece.setVisible(false));
    const iron = [
        buildHelmet(THREE, model, unit, ARMOR_PALETTES.iron, { name: 'iron-helmet-preview' }),
        buildChest(THREE, model, unit, ARMOR_PALETTES.iron),
        buildLeggings(THREE, model, unit, ARMOR_PALETTES.iron, { name: 'iron-leggings-preview' }),
        buildBoots(THREE, model, unit, ARMOR_PALETTES.iron, { name: 'iron-boot-preview', option: 2 }),
    ];
    addArmorDetails(THREE, unit, { helmet: iron[0], chest: iron[1], leggings: iron[2], boots: iron[3] }, 'iron');
    iron.forEach(piece => piece.setVisible(false));
    const gold = [
        buildHelmet(THREE, model, unit, ARMOR_PALETTES.gold, { name: 'gold-helmet-preview' }),
        buildChest(THREE, model, unit, ARMOR_PALETTES.gold),
        buildLeggings(THREE, model, unit, ARMOR_PALETTES.gold, { name: 'gold-leggings-preview' }),
        buildBoots(THREE, model, unit, ARMOR_PALETTES.gold, { name: 'gold-boot-preview', option: 2 }),
    ];
    addArmorDetails(THREE, unit, { helmet: gold[0], chest: gold[1], leggings: gold[2], boots: gold[3] }, 'gold');
    gold.forEach(piece => piece.setVisible(false));
    const diamond = [
        buildHelmet(THREE, model, unit, ARMOR_PALETTES.diamond, { name: 'diamond-helmet-preview' }),
        buildChest(THREE, model, unit, ARMOR_PALETTES.diamond),
        buildLeggings(THREE, model, unit, ARMOR_PALETTES.diamond, { name: 'diamond-leggings-preview' }),
        buildBoots(THREE, model, unit, ARMOR_PALETTES.diamond, { name: 'diamond-boot-preview', option: 2 }),
    ];
    addArmorDetails(THREE, unit, { helmet: diamond[0], chest: diamond[1], leggings: diamond[2], boots: diamond[3] }, 'diamond');
    diamond.forEach(piece => piece.setVisible(false));
    const groups = [copper, iron, gold, diamond];
    const ids = [
        [ID.COPPER_HELMET, ID.COPPER_CHESTPLATE, ID.COPPER_LEGGINGS, ID.COPPER_BOOTS],
        [ID.IRON_HELMET, ID.IRON_CHESTPLATE, ID.IRON_LEGGINGS, ID.IRON_BOOTS],
        [ID.GOLD_HELMET, ID.GOLD_CHESTPLATE, ID.GOLD_LEGGINGS, ID.GOLD_BOOTS],
        [ID.DIAMOND_HELMET, ID.DIAMOND_CHESTPLATE, ID.DIAMOND_LEGGINGS, ID.DIAMOND_BOOTS],
    ];
    const active = [null, null, null, null];
    function setEquipment(slots = []) {
        for (let i = 0; i < active.length; i++) {
            const next = ids.findIndex(row => row[i] === slots[i]?.id);
            const old = active[i];
            if (old === next) continue;
            // Restaura antes de ocultar de novo: evita roupa/cabelo visível ao
            // trocar diretamente entre materiais diferentes.
            if (old !== null && old >= 0) groups[old][i].setVisible(false);
            if (next >= 0) groups[next][i].setVisible(true);
            active[i] = next;
        }
        if (active[1] !== null && active[1] >= 0) groups[active[1]][1].sync();
    }
    function dispose() {
        setEquipment([]);
        const geometries = new Set(), materials = new Set(), textures = new Set();
        for (const pieces of groups) {
            const [helmet, chest, leggings, boots] = pieces;
            for (const root of [helmet.helmet, chest.root, ...leggings.groups, ...boots.groups]) {
                root.traverse(o => {
                    if (!o.isMesh) return;
                    geometries.add(o.geometry);
                    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
                        materials.add(mat);
                        if (mat.map) textures.add(mat.map);
                    }
                });
                root.removeFromParent();
            }
        }
        geometries.forEach(x => x.dispose());
        materials.forEach(x => x.dispose());
        textures.forEach(x => x.dispose());
    }
    return { setEquipment, sync() { if (active[1] !== null && active[1] >= 0) groups[active[1]][1].sync(); }, dispose };
}
