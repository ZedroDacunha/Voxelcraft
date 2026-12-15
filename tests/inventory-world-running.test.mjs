import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const game = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');

test('inventário aberto mantém a simulação do mundo ativa sem destravar o jogador', () => {
    const declaration = game.match(/const inventoryWorldActive = Boolean\(([^;]+)\);/);
    assert.ok(declaration, 'animate() declara quando o mundo pode continuar atrás do inventário');
    assert.equal(declaration[1], 'inventoryOpen && !pauseMenuShown && !dead');
    assert.match(game, /const worldRunning = playing\(\) \|\| chat\.open \|\| inventoryWorldActive;/);

    const isActive = (state) => runInNewContext(`Boolean(${declaration[1]})`, state);
    assert.equal(isActive({ inventoryOpen: true, pauseMenuShown: false, dead: false }), true,
        'inventário, bancada, baú e fornalha deixam a simulação rodar');
    assert.equal(isActive({ inventoryOpen: false, pauseMenuShown: false, dead: false }), false);
    assert.equal(isActive({ inventoryOpen: true, pauseMenuShown: true, dead: false }), false,
        'o menu de pausa continua pausando');
    assert.equal(isActive({ inventoryOpen: true, pauseMenuShown: false, dead: true }), false,
        'a tela de morte continua pausando');

    assert.match(game, /if \(worldRunning\) \{[\s\S]{0,400}?if \(!sleep\.active\) updatePhysics\(dt\);/);
    assert.match(game, /const ambientWorldRunning = worldRunning \|\| craftingAmbient;/);
});

test('a consulta de abrigo contra trovão não lê worldRunning fora de animate()', () => {
    const shelter = game.match(/function rainShelteredForThunder\(\) \{([\s\S]*?)\n\}/)?.[1];
    assert.ok(shelter);
    assert.match(shelter, /playing\(\) \|\| chat\.open \|\| \(inventoryOpen && !pauseMenuShown\)/);
    assert.doesNotMatch(shelter, /\bworldRunning\b/);
});
