// Carrega o núcleo de verdade.
//
// A modularização de 2026-12-11 tirou o jogo de um arquivo só e o espalhou por
// seis módulos. Nenhum bundler entra no caminho: o navegador importa cada
// arquivo pela rede, então um nome que ficou para trás (uma constante que
// "sempre esteve lá" no game.js antigo) não dá erro de compilação — dá
// `ReferenceError` em produção, na primeira vez que aquele trecho roda.
//
// Foi exatamente o que aconteceu aqui: `game-state.js` usava `THREE`,
// `GAME_SETTINGS` e `SEED` sem os ter, e o jogo morria no import. Os testes de
// texto não pegam isso, porque o nome está lá, bonito, no meio do código.
//
// Este teste importa os cinco módulos do núcleo num ambiente de navegador
// mínimo (DOM falso, sem CDN) e exige que eles avaliem até o fim. É o teste que
// teria pegado o bug antes do jogador.
//
// Um detalhe de ambiente: `PointerLockControls` importa `three` por nome, que
// só o importmap da página resolve. Fora do navegador ele é ignorado pelo
// próprio loader (o jogo continua com teclado/toque), e é isso que permite
// rodar este teste em Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// `fileURLToPath` devolve o caminho com a barra certa; `.pathname` do URL deixa
// um "/" no começo do drive no Windows e quebra o caminho absoluto no Linux se
// a raiz do repositório já vier sem barra.
const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

const STUB = `
const el = () => ({
    style: { setProperty() {}, removeProperty() {} }, hidden: false, textContent: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, appendChild() {}, setAttribute() {}, getAttribute: () => null,
    querySelector: () => null, querySelectorAll: () => [], replaceChildren() {}, innerHTML: '',
    dataset: {}, closest: () => null, contains: () => false, append() {},
    setSelectionRange() {}, focus() {}, value: '', children: [],
    getBoundingClientRect: () => ({ width: 1, height: 1, left: 0, top: 0, right: 1, bottom: 1 }),
});
globalThis.window = {
    ACTIVE_WORLD: { seed: 1, saveKey: 'teste', online: null },
    addEventListener() {}, innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
};
globalThis.document = {
    getElementById: el, addEventListener() {}, createElement: el, createTextNode: el,
    body: el(), documentElement: el(), hidden: false, fullscreenElement: null,
    querySelector: () => null, querySelectorAll: () => [],
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { search: '', href: 'http://localhost/' };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = () => 0;
`;

// Cada módulo é importado a partir de um diretório temporário, com os imports
// reescritos para caminhos absolutos: assim o teste não depende de a pasta
// src/core/ ser resolvível como pacote.
function prepare(dir) {
    const core = path.join(ROOT, 'src/core');
    const rewrite = text => text
        .replace(/from '\.\/game-state\.js'/g, "from './game-state.js'")
        .replace(/from '\.\/([\w-]+\.js)'/g, `from '${core}/$1'`)
        // só `from '...'` no começo de linha (as strings do loader de CDN dentro
        // do corpo precisam continuar relativas ao próprio arquivo copiado)
        .replace(/^import ([^\n]*) from '\.\.\/\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/$2';`)
        .replace(/^import ([^\n]*) from '\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/src/$2';`)
        .replace(/^import ([^\n]*) from 'three';$/gm, `import $1 from '${ROOT}/vendor/three/three.module.js'`);
    for (const name of ['game-state.js', 'game-hud-input.js', 'game-block-actions.js',
        'game-render-environment.js', 'game-world-session.js']) {
        const texto = rewrite(readFileSync(path.join(core, name), 'utf8'))
            // o loader de Three resolve os caminhos com `new URL(spec, import.meta.url)`:
            // no diretório temporário a cópia local precisa apontar para o repo.
            .split('../../vendor/').join(ROOT + '/vendor/');
        writeFileSync(path.join(dir, name), texto);
    }
}

test('os cinco módulos do núcleo avaliam sem ReferenceError', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vc-core-'));
    try {
        prepare(dir);
        const runner = path.join(dir, 'runner.mjs');
        writeFileSync(runner, `${STUB}
const alvos = ['game-state.js', 'game-hud-input.js', 'game-block-actions.js',
    'game-render-environment.js', 'game-world-session.js'];
const falhas = [];
for (const nome of alvos) {
    try {
        const mod = await import('./' + nome);
        if (!Object.keys(mod).length) falhas.push(nome + ': nenhum export');
    } catch (erro) {
        falhas.push(nome + ': ' + erro.constructor.name + ': ' + erro.message);
    }
}
console.log(JSON.stringify(falhas));
`);
        const run = spawnSync(process.execPath, [runner], { encoding: 'utf8', timeout: 60_000 });
        const linha = (run.stdout || '').trim().split('\n').pop();
        let falhas;
        try {
            falhas = JSON.parse(linha);
        } catch {
            assert.fail(`o carregador do núcleo quebrou: ${run.stderr?.slice(-1500)}`);
        }
        assert.deepEqual(falhas, [], falhas.join('\n'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('o estado exporta os setters que os outros módulos importam', () => {
    // Contrato da modularização: `game-state.js` é a raiz e o único lugar onde o
    // estado mutável é atribuído. Quem precisa escrever importa `setX`. Se um
    // setter sumir, o import do outro módulo quebra — este teste aponta antes.
    const estado = readFileSync(path.join(ROOT, 'src/core/game-state.js'), 'utf8');
    const exportados = new Set([...estado.matchAll(/^export (?:function|let|const) ([A-Za-z_$][\w$]*)/gm)].map(m => m[1]));
    // e os listados no bloco `export { ... }` do fim do arquivo
    for (const m of estado.matchAll(/^export const \{ ([^}]+) \}/gm)) {
        for (const nome of m[1].split(',')) exportados.add(nome.trim().split(/\s+as\s+/).pop());
    }
    const blocoFinal = estado.slice(estado.lastIndexOf('export {'));
    for (const nome of blocoFinal.matchAll(/[A-Za-z_$][\w$]*/g)) exportados.add(nome[0]);
    const problemas = [];
    for (const arquivo of ['game-hud-input.js', 'game-block-actions.js',
        'game-render-environment.js', 'game-world-session.js']) {
        const texto = readFileSync(path.join(ROOT, 'src/core', arquivo), 'utf8');
        const bloco = texto.match(/import \{([^}]*)\} from '\.\/game-state\.js';/);
        if (!bloco) { problemas.push(`${arquivo}: não importa o estado`); continue; }
        for (const nome of bloco[1].split(',').map(n => n.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
            if (!exportados.has(nome)) problemas.push(`${arquivo}: importa ${nome}, que o estado não exporta`);
        }
    }
    assert.deepEqual(problemas, [], problemas.join('\n'));
});
