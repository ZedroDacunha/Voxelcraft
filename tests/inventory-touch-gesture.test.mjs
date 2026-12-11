import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInventoryTouchGesture, INVENTORY_HOLD_MS, INVENTORY_TOUCH_SLOP } from '../src/inventory/inventory-touch-gesture.js';
import { invLeftClick, invRightClick, invTouchRightClick } from '../src/inventory/inventory-logic.js';
import { Inventory } from '../src/inventory/inventory-model.js';
import { ID, ITEMS } from '../world-catalog.js';
import { readCoreSource } from './helpers/core-source.mjs';

function fixture(activate = () => {}) {
    let sequence = 0;
    const pending = new Map();
    const gesture = createInventoryTouchGesture({ activate,
        setTimer: (fn, ms) => { assert.equal(ms, INVENTORY_HOLD_MS); const id = ++sequence; pending.set(id, fn); return id; },
        clearTimer: id => pending.delete(id),
    });
    return { gesture, fire: () => { for (const fn of [...pending.values()]) fn(); }, pending };
}
const point = (pointerId, slot, x = 20, y = 20) => ({ pointerId, x, y, slot });

test('toque curto ativa uma única vez, sem disparar timer após soltar', () => {
    const events = [], slot = {};
    const { gesture, fire, pending } = fixture((...args) => events.push(args));
    assert.equal(gesture.start(point(1, slot)), true);
    gesture.end(point(1, slot)); fire();
    assert.deepEqual(events, [[slot, 0]]);
    assert.equal(pending.size, 0);
});

test('segurar ativa botão de dividir uma vez e soltar não repete', () => {
    const events = [], slot = {};
    const { gesture, fire } = fixture((...args) => events.push(args));
    gesture.start(point(1, slot)); fire(); gesture.end(point(1, slot));
    assert.deepEqual(events, [[slot, 2]]);
});

test('timer atrasado não transforma um toque prolongado em toque curto', () => {
    let time = 0, event;
    const gesture = createInventoryTouchGesture({ activate: (...args) => { event = args; }, now: () => time,
        setTimer: () => 1, clearTimer: () => {} });
    const slot = {};
    gesture.start(point(1, slot));
    time = INVENTORY_HOLD_MS + 1;
    gesture.end(point(1, slot));
    assert.deepEqual(event, [slot, 2]);
});

test('rolagem, soltura noutro slot, cancelamento e saída não movem itens', () => {
    const events = [], slot = {};
    const { gesture, fire } = fixture((...args) => events.push(args));
    gesture.start(point(1, slot)); gesture.move(point(1, slot, 20 + INVENTORY_TOUCH_SLOP, 20)); fire(); gesture.end(point(1, slot));
    gesture.start(point(2, slot)); gesture.end(point(2, {})); fire();
    gesture.start(point(3, slot)); gesture.pointerCancel(3); fire();
    gesture.start(point(4, slot)); gesture.cancel(); fire();
    assert.deepEqual(events, []);
});

test('segundo dedo não rouba nem encerra o primeiro gesto', () => {
    const events = [], slot = {};
    const { gesture } = fixture((...args) => events.push(args));
    gesture.start(point(1, slot));
    assert.equal(gesture.start(point(2, {})), false);
    gesture.pointerCancel(2); gesture.end(point(2, slot));
    gesture.end(point(1, slot));
    assert.deepEqual(events, [[slot, 0]]);
});

test('gestos reutilizam as regras reais de pilha, metade e unidade', () => {
    const inv = new Inventory(3), cursor = { stack: null };
    inv.slots[0] = { id: ID.DIRT, count: 9 };
    const { gesture, fire } = fixture((index, button) => button === 2 ? invTouchRightClick(inv, index, cursor) : invLeftClick(inv, index, cursor));
    gesture.start(point(1, 0)); fire(); gesture.end(point(1, 0));
    assert.equal(cursor.stack.count, 5); assert.equal(inv.slots[0].count, 4);
    gesture.start(point(2, 1)); fire(); gesture.end(point(2, 1));
    assert.equal(inv.slots[1].count, 1); assert.equal(cursor.stack.count, 4);
    gesture.start(point(3, 2)); gesture.end(point(3, 2));
    assert.equal(inv.slots[2].count, 4); assert.equal(cursor.stack, null);
});

test('segurar sobre item incompatível não troca pilhas; mouse continua trocando', () => {
    const inv = new Inventory(2), cursor = { stack: { id: ID.DIRT, count: 5 } };
    inv.slots[0] = { id: ID.STONE, count: 3 };
    assert.equal(invTouchRightClick(inv, 0, cursor), false);
    assert.deepEqual(cursor.stack, { id: ID.DIRT, count: 5 });
    assert.deepEqual(inv.slots[0], { id: ID.STONE, count: 3 });
    invRightClick(inv, 0, cursor);
    assert.equal(cursor.stack.id, ID.STONE);
    assert.equal(inv.slots[0].id, ID.DIRT);

    const toolId = Number(Object.keys(ITEMS).find(id => ITEMS[id].maxStack === 1));
    cursor.stack = { id: toolId, count: 1, damage: 2 };
    inv.slots[1] = { id: toolId, count: 1, damage: 3 };
    assert.equal(invTouchRightClick(inv, 1, cursor), false);
    assert.equal(cursor.stack.damage, 2);
    assert.equal(inv.slots[1].damage, 3);
});

test('fiação protege o mouse, o cursor e os itens ao sair', () => {
    const game = readCoreSource();
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../inventory.css', import.meta.url), 'utf8');
    assert.match(game, /event\.pointerType !== 'touch' \|\| !inventoryOpen/);
    assert.match(game, /event\.preventDefault\(\);\s*inventoryTouchGesture\.start/);
    assert.match(game, /activateSlot\(slot, \{ button, touch: true \}\)/);
    assert.match(game, /!touch && cursorHeld\.stack && invLastClick\.key/);
    assert.match(game, /if \(touch\) invTouchRightClick\(target, i, cursorHeld\)/);
    assert.match(game, /furnaceClick\(\{ button, shiftKey, touch \}, i\)/);
    assert.match(game, /function closeInventory\(relock\) \{\s*if \(!inventoryOpen\) return;\s*inventoryTouchGesture\?\.cancel\(\)/);
    assert.match(game, /Não jogar fora uma pilha por um toque acidental no fundo/);
    assert.match(html, /id="inv-touch-held" role="status" aria-live="polite" hidden/);
    assert.match(css, /\.islot \{ touch-action: pan-y/);
});
