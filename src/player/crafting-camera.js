/**
 * Utilitários puros da bancada de trabalho (CRAFTING_TABLE).
 *
 * A posição da câmera na bancada não se move: ao abrir a estação o jogador
 * continua em primeira pessoa, exatamente onde interagiu (com ajuste suave
 * apenas do olhar em `game-hud-input.js`), e só o painel compacto aparece.
 * O que mora aqui é o que não depende de DOM/Three:
 *  - o foco geométrico do tampo (`craftingTableFocus`), pronto para a etapa
 *    futura de itens 3D sobre a bancada;
 *  - snapshot/diff da grade 3x3 e o payload entregue ao gancho
 *    `setCraftingGridChangeHandler` do HUD.
 */

/** Centro do tampo da bancada (alvo geométrico do bloco). */
export function craftingTableFocus(tableX, tableY, tableZ) {
    return { x: tableX + 0.5, y: tableY + 1.0, z: tableZ + 0.5 };
}

export function snapshotCraftingGrid(slotsSource, craftN = 3) {
    const slots = [];
    for (let i = 0; i < 9; i++) {
        const s = slotsSource ? slotsSource[i] : null;
        slots.push(s ? { id: s.id, count: s.count, damage: s.damage || 0 } : null);
    }
    return { craftN, slots };
}

export function craftingGridChanged(a, b) {
    if (!a || !b) return true;
    if (a.craftN !== b.craftN) return true;
    for (let i = 0; i < 9; i++) {
        const x = a.slots[i];
        const y = b.slots[i];
        if (!x && !y) continue;
        if (!x || !y) return true;
        if (x.id !== y.id || x.count !== y.count || (x.damage || 0) !== (y.damage || 0)) return true;
    }
    return false;
}

export function buildCraftingGridChange(before, after, { craftResult = null } = {}) {
    const prevSlots = before?.slots || Array(9).fill(null);
    const nextSlots = after?.slots || Array(9).fill(null);
    let fromSlot = null;
    let toSlot = null;
    let itemId = null;
    let count = 0;
    let action = 'update';

    for (let i = 0; i < 9; i++) {
        const p = prevSlots[i];
        const n = nextSlots[i];
        const same = (!p && !n) || (p && n && p.id === n.id && p.count === n.count && (p.damage || 0) === (n.damage || 0));
        if (same) continue;
        if (!p && n) {
            if (action === 'empty' && fromSlot != null) {
                action = 'move';
                toSlot = i;
                itemId = n.id;
                count = n.count;
            } else {
                action = 'fill';
                toSlot = i;
                itemId = n.id;
                count = n.count;
            }
        } else if (p && !n) {
            if (action === 'fill' && toSlot != null) {
                action = 'move';
                fromSlot = i;
                // mantém toSlot/itemId/count do preenchimento
            } else {
                action = 'empty';
                fromSlot = i;
                itemId = p.id;
                count = p.count;
            }
        } else if (p && n) {
            if (p.id === n.id && (p.damage || 0) === (n.damage || 0)) {
                // Mesmo item, contagem diferente: split/merge.
                action = n.count > p.count ? 'fill' : 'empty';
                fromSlot = i;
                toSlot = i;
                itemId = n.id;
                count = Math.abs(n.count - p.count);
            } else {
                action = 'swap';
                fromSlot = i;
                toSlot = i;
                itemId = n.id;
                count = n.count;
            }
        }
    }

    let removed = 0;
    let placed = 0;
    for (let i = 0; i < 9; i++) {
        const p = prevSlots[i];
        const n = nextSlots[i];
        const same = (!p && !n) || (p && n && p.id === n.id && p.count === n.count && (p.damage || 0) === (n.damage || 0));
        if (same) continue;
        if (p && (!n || n.count < p.count || n.id !== p.id)) removed++;
        if (n && (!p || n.count > p.count || n.id !== p.id)) placed++;
    }
    if (removed > 1 && placed === 0) action = 'craft';
    if (removed > 0 && placed > 0 && action !== 'move' && action !== 'swap') action = 'craft';

    return {
        action,
        fromSlot,
        toSlot,
        itemId,
        count,
        craftN: after?.craftN ?? before?.craftN ?? 3,
        slots: nextSlots.map((s) => (s ? { ...s } : null)),
        result: craftResult ? { id: craftResult.id, count: craftResult.count, damage: craftResult.damage || 0 } : null,
    };
}
