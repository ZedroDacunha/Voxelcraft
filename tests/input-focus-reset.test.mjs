import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resetInputState, bindInputFocusReset } from '../src/core/game-pointer-lock.js';

const flags = ['moveForward', 'moveBackward', 'moveLeft', 'moveRight', 'jumpHeld',
    'swimStrokeLocked', 'isSprinting', 'wantToCrouch', 'leftHeld', 'mouseLeftHeld'];
function active() {
    return { ...Object.fromEntries(flags.map(key => [key, true])),
        pressedKeys: new Set(['KeyW', 'ShiftLeft', 'Space']),
        mining: { active: true, progress: .8, cooldown: .2 },
        eat: { active: true, progress: .5, lastStage: 2 } };
}
function assertReset(state) {
    for (const flag of flags) assert.equal(state[flag], false, flag);
    assert.equal(state.pressedKeys.size, 0);
    assert.deepEqual(state.mining, { active: false, progress: 0, cooldown: 0 });
    assert.deepEqual(state.eat, { active: false, progress: 0, lastStage: 0 });
}
test('reset lógico é idempotente e limpa teclado, mineração e uso', () => {
    const state = active();
    assertReset(resetInputState(state));
    assertReset(resetInputState(state));
});
test('blur, aba oculta e perda do elemento real do lock limpam todos os inputs', () => {
    const win = new EventTarget(), doc = new EventTarget(), body = {};
    let state = active();
    doc.visibilityState = 'visible'; doc.pointerLockElement = body;
    const off = bindInputFocusReset({ win, doc, lockElement: body, reset: () => resetInputState(state) });
    doc.dispatchEvent(new Event('pointerlockchange'));
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(state.moveForward, true, 'ganhar lock ou voltar à aba não reseta');
    win.dispatchEvent(new Event('blur')); assertReset(state);
    state = active(); doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange')); assertReset(state);
    state = active(); doc.pointerLockElement = null;
    doc.dispatchEvent(new Event('pointerlockchange')); assertReset(state);
    off(); state = active(); win.dispatchEvent(new Event('blur'));
    assert.equal(state.moveForward, true, 'listener removido');
});
test('chat, inventário, pausa, opções e encerramento online usam reset antes da UI', () => {
    const game = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    assert.match(game, /function openChat\(text = ''\) \{[\s\S]*?resetInputFlags\(\);\s*const draft/);
    assert.match(game, /function openInventory\(st = null,[\s\S]*?resetInputFlags\(\);\s*setRecipeBookOpen/);
    assert.match(game, /if \(pauseMenuShown\) resetInputFlags\(\)/);
    assert.match(game, /if \(!optionsDialog\) return;\s*resetInputFlags\(\)/);
    assert.match(game, /resetInputFlags\(\);\s*ended.showModal\(\)/);
    assert.match(game, /if \(event.repeat && !pressedKeys.has\(code\)\) return/);
    assert.match(game, /addEventListener\('keyup',[\s\S]*?pressedKeys.delete\(code\)/);
});
