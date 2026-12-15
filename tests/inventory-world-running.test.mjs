import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const game = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
const renderEnvironment = readFileSync(new URL('../src/core/game-render-environment.js', import.meta.url), 'utf8');

test('inventário aberto mantém a simulação do mundo ativa sem destravar o jogador', () => {
    const declaration = game.match(/const inventoryWorldActive = Boolean\(([^;]+)\);/);
    assert.ok(declaration, 'animate() declara quando o mundo pode continuar atrás do inventário');
    assert.equal(declaration[1], 'inventoryOpen && !pauseMenuShown && !dead');
    assert.match(game, /const worldRunning = !pauseMenuShown && !dead && \(playing\(\) \|\| chat\.open \|\| inventoryWorldActive\);/);

    const worldRule = game.match(/const worldRunning = ([^;]+);/)?.[1];
    assert.ok(worldRule);
    const isRunning = (state) => runInNewContext(
        `const inventoryWorldActive = Boolean(${declaration[1]}); Boolean(${worldRule})`, state,
    );
    const base = { pauseMenuShown: false, dead: false, inventoryOpen: false, playing: () => false, chat: { open: false } };
    assert.equal(isRunning({ ...base, inventoryOpen: true }), true,
        'inventário, bancada, baú e fornalha deixam a simulação rodar');
    assert.equal(isRunning({ ...base, chat: { open: true } }), true, 'chat continua com o mundo ativo');
    assert.equal(isRunning({ ...base, playing: () => true }), true, 'jogo normal continua ativo');
    assert.equal(isRunning({ ...base, playing: () => true, pauseMenuShown: true }), false,
        'pausa explícita bloqueia mesmo se playing continuar true');
    assert.equal(isRunning({ ...base, playing: () => true, dead: true }), false,
        'morte bloqueia mesmo se playing continuar true');

    assert.match(game, /if \(worldRunning\) \{[\s\S]{0,400}?if \(!sleep\.active\) updatePhysics\(dt\);/);
    assert.match(game, /const ambientWorldRunning = worldRunning;/);
    assert.doesNotMatch(game, /craftingAmbient/);
    assert.match(game, /if \(worldRunning\) updateWorldClock\(dt\);|if \(worldRunning\) \{\n        updateWorldClock\(dt\);/);
    assert.match(game, /if \(worldRunning\) worldClouds\.update\(dt, camera\);/);
    assert.match(game, /if \(worldRunning\) world\.water\.update\(world, dt, now\);/);
    assert.match(game, /if \(worldRunning\) world\.placedTorches\.update\(now\);/);
    assert.match(game, /if \(\(worldRunning \|\| !rainQuality\) && !document\.hidden\)/);
    assert.match(game, /updateAmbient\(dt, ambientWorldRunning\);/);
    assert.match(game, /updateCaveAmbience\(dt, ambientWorldRunning\);/);
    assert.match(game, /updateGrassWind\(dt, ambientWorldRunning\);/);
    assert.match(game, /updateWaterfall\(dt, ambientWorldRunning\);/);

    for (const name of ['updateCaveAmbience', 'updateGrassWind', 'updateWaterfall']) {
        const fn = renderEnvironment.match(new RegExp(`function ${name}\\(dt, worldRunning = playing\\(\\)\\) \\{[\\s\\S]*?\\n\\}`, 'm'))?.[0];
        assert.ok(fn, `${name} recebe o estado explícito do loop`);
        assert.match(fn, /worldRunning/, `${name} usa o estado do mundo, não só o pointer lock`);
    }
});

test('a consulta de abrigo contra trovão não lê worldRunning fora de animate()', () => {
    const shelter = game.match(/function rainShelteredForThunder\(\) \{([\s\S]*?)\n\}/)?.[1];
    assert.ok(shelter);
    assert.match(shelter, /playing\(\) \|\| chat\.open \|\| \(inventoryOpen && !pauseMenuShown\)/);
    assert.doesNotMatch(shelter, /\bworldRunning\b/);
});
