import { ITEMS } from '../../world-catalog.js';

// Estado e operações fundamentais de uma grade de inventário.
export class Inventory {
    constructor(size) {
        this.slots = Array.from({ length: size }, () => null);
    }

    add(id, count, from = 0, to = this.slots.length, damage = 0) {
        const max = ITEMS[id].maxStack;
        for (let i = from; i < to && count > 0; i++) {
            const stack = this.slots[i];
            if (stack && stack.id === id && stack.count < max) {
                const moved = Math.min(max - stack.count, count);
                stack.count += moved;
                count -= moved;
            }
        }
        for (let i = from; i < to && count > 0; i++) {
            if (!this.slots[i]) {
                const moved = Math.min(max, count);
                const stack = { id, count: moved };
                if (damage > 0) stack.damage = damage;
                this.slots[i] = stack;
                count -= moved;
            }
        }
        return count;
    }

    canAdd(id) {
        const max = ITEMS[id].maxStack;
        return this.slots.some(stack => !stack || (stack.id === id && stack.count < max));
    }

    spaceFor(id) {
        const max = ITEMS[id].maxStack;
        let space = 0;
        for (const stack of this.slots) {
            if (!stack) space += max;
            else if (stack.id === id) space += max - stack.count;
        }
        return space;
    }

    removeOne(slotIndex) {
        const stack = this.slots[slotIndex];
        if (!stack) return false;
        stack.count--;
        if (stack.count <= 0) this.slots[slotIndex] = null;
        return true;
    }
}

/** Projeção do cursor e da grade de craft no formato de save já existente.
 * Não modifica nenhuma pilha viva. O que não cabe volta como drop recuperável. */
export function snapshotInventoryWithTransientStacks(slots, extras, drops, pos, ttl) {
    if (!extras.some(Boolean)) return { inventory: slots, drops };
    const copy = new Inventory(slots.length);
    copy.slots = slots.map(stack => stack ? { ...stack } : null);
    const overflow = [];
    for (const stack of extras) {
        if (!stack) continue;
        const count = copy.add(stack.id, stack.count, 0, copy.slots.length, stack.damage || 0);
        if (count > 0) overflow.push({ id: stack.id, count, damage: stack.damage || 0,
            pos: { x: pos.x, y: pos.y, z: pos.z }, age: 0, ttl });
    }
    return { inventory: copy.slots, drops: overflow.length ? [...drops, ...overflow] : drops };
}
