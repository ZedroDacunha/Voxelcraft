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

// ---------------------------------------------------------------------------
// BUG-20261215 (causa raiz definitiva): `animate()` lançava
// `ReferenceError: station is not defined` a cada quadro com qualquer painel
// aberto, ANTES de `renderer.render()`. A física ainda rodava, mas nenhum quadro
// era desenhado: mundo "congelado" e itens 3D da bancada nunca apareciam. Os
// testes antigos só olhavam texto e nunca notaram o identificador sem binding.
// ---------------------------------------------------------------------------
const hudInput = readFileSync(new URL('../src/core/game-hud-input.js', import.meta.url), 'utf8');

/** Nomes que o módulo enxerga: imports + declarações de nível de módulo. */
function boundNames(source) {
    const names = new Set();
    for (const m of source.matchAll(/^import\s*\{([\s\S]*?)\}\s*from\s*['"][^'"]+['"];?/gm)) {
        for (const part of m[1].split(',')) {
            const name = part.replace(/\/\/.*$/gm, '').trim().split(/\s+as\s+/).pop().trim();
            if (name) names.add(name);
        }
    }
    for (const m of source.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    return names;
}

test('animate() só usa estado de painel que o game.js realmente importa', () => {
    const bound = boundNames(game);
    const animate = game.match(/function animate\(\) \{[\s\S]*?\n\}\n\ndocument\.getElementById\('world-loading'\)/)?.[0];
    assert.ok(animate, 'corpo de animate() encontrado');
    for (const name of ['panelStation', 'furnaceDirty', 'setFurnaceDirty', 'renderInventory', 'updateFurnaceBars',
        'inventoryOpen', 'pauseMenuShown', 'dead', 'chat', 'sleep']) {
        if (new RegExp(`(?<![\\w$.])${name}(?![\\w$])`).test(animate)) {
            assert.ok(bound.has(name), `animate() usa "${name}" sem import/declaração: ReferenceError a cada quadro com painel aberto`);
        }
    }
    assert.match(animate, /inventoryOpen && panelStation && panelStation\.type === 'furnace'/, 'bloco da fornalha continua no loop');
    assert.ok(bound.has('panelStation'), 'panelStation (alias de station) vem de game-state.js');
});

test('o painel de depuração F3 não referencia função inexistente', () => {
    const bound = boundNames(hudInput);
    assert.match(hudInput, /\$\{selectedItemText\(\)\}/);
    assert.ok(bound.has('selectedItemText'), 'selectedItemText existe em game-hud-input.js (antes: ReferenceError por quadro com F3)');
    assert.doesNotMatch(game, /function selectedItemText\(/, 'sem cópia duplicada em game.js');
});

test('o display 3D da bancada nunca derruba o loop de render', () => {
    assert.match(game, /function updateCraftingTableItems\(dt\) \{\s*if \(craftingTableItemsFailed\) return;\s*try \{\s*updateCraftingTableItemsUnsafe\(dt\);\s*\} catch/);
    const animate = game.match(/function animate\(\) \{[\s\S]*?\n\}\n\ndocument\.getElementById\('world-loading'\)/)[0];
    assert.ok(animate.indexOf('updateCraftingTableItems(dt)') < animate.indexOf('renderer.render(scene, visualCamera)'),
        'o display roda antes do render e por isso precisa ser protegido');
});

test('worldRunning e ambientWorldRunning: inventário 2x2, bancada, baú e fornalha rodam; pausa e morte não', () => {
    const inventoryWorldActive = game.match(/const inventoryWorldActive = Boolean\(([^;]+)\);/)[1];
    const worldRule = game.match(/const worldRunning = ([^;]+);/)[1];
    assert.match(game, /const ambientWorldRunning = worldRunning;/);
    const state = (extra) => ({ pauseMenuShown: false, dead: false, inventoryOpen: true, playing: () => false, chat: { open: false }, ...extra });
    const run = (s) => runInNewContext(
        `const inventoryWorldActive = Boolean(${inventoryWorldActive}); const worldRunning = Boolean(${worldRule});
         const ambientWorldRunning = worldRunning; JSON.stringify({ worldRunning, ambientWorldRunning })`, s);
    const on = JSON.stringify({ worldRunning: true, ambientWorldRunning: true });
    const off = JSON.stringify({ worldRunning: false, ambientWorldRunning: false });
    for (const station of [null, { type: 'crafting' }, { type: 'chest' }, { type: 'furnace' }]) {
        for (const online of [false, true]) {
            const open = run(state({ station, online }));
            assert.equal(open, on, `painel ${station?.type ?? 'inventário 2x2'} (online=${online})`);
            assert.equal(run(state({ station, online, pauseMenuShown: true })), off);
            assert.equal(run(state({ station, online, dead: true })), off);
        }
    }
});
