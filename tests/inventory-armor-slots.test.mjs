import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readCoreSource } from './helpers/core-source.mjs';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
test('os quatro espaços de armadura são slots acessíveis', () => {
    const html = read('index.html');
    const section = html.match(/<div id="inv-armor"[\s\S]*?<canvas id="inv-player"/)[0];
    assert.match(section, /id="inv-armor"[^>]*hidden/);
    assert.match(section, /data-inv="armor" data-index="0" aria-label="Capacete: vazio"/);
    assert.match(section, /data-inv="armor" data-index="1" aria-label="Peitoral: vazio"/);
    assert.match(section, /data-inv="armor" data-index="2" aria-label="Calças: vazio"/);
    assert.match(section, /data-inv="armor" data-index="3" aria-label="Botas: vazio"/);
    assert.equal((section.match(/data-inv="armor"/g) || []).length, 4);
});
test('espaços são apenas no inventário pessoal e dimensionados pela grade', () => {
    const js = readCoreSource(), css = read('inventory.css');
    assert.match(js, /getElementById\('inv-armor'\)\.hidden = Boolean\(station\)/);
    assert.match(css, /#inv-armor\[hidden\]\s*\{\s*display:\s*none/);
    assert.match(css, /\.armor-slot\s*\{[^}]*width:\s*var\(--inv-slot-size\);\s*height:\s*var\(--inv-slot-size\)/);
});
