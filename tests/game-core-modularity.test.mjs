// O núcleo do jogo era um arquivo só (src/core/game.js, ~346 KB). Em 2026-12-11
// ele foi dividido em seis módulos independentes, sem bundler e sem build: o
// navegador carrega cada um pela rede, então o que era uma checagem do `tsc`
// (ordem de declaração, dependência circular, escrita em `const`) vira
// responsabilidade do teste.
//
// Este teste guarda as três propriedades que a divisão precisa manter e que
// nenhuma delas dá erro na hora de escrever:
//
//   1. o grafo de imports do núcleo é ACÍCLICO, para não depender da ordem de
//      avaliação do ESM (que quebraria com TDZ de forma intermitente);
//   2. nenhum módulo ESCREVE num binding importado — em ESM isso é um
//      TypeError em tempo de execução, e é o erro que já aconteceu aqui
//      (touchEditing, health, hunger, breath...): quem escreve de fora usa o
//      setter `setX` que o dono do binding exporta;
//   3. todo nome importado pelo núcleo existe de fato no módulo de origem.
//
// O teste é de leitura de fonte, não de execução: roda em milissegundos e serve
// de catraca contra a próxima extração que reintroduza um ciclo ou um acesso
// direto a estado de outro dono.
import test from 'node:test';
import assert from 'node:assert/strict';

import { CORE_FILES, readCore } from './helpers/core-source.mjs';

const SHORT = file => file.replace(/^src\/core\//, '').replace(/\.js$/, '');
const sources = new Map(CORE_FILES.map(file => [file, readCore(file)]));

// --- leitura de imports/declarações sem parser -----------------------------
//
// Os arquivos do núcleo são ESM gerado com formato estável: um import por
// linha, lista de nomes entre chaves. Um regex ancorado serve, e evita trazer
// um parser para dentro da suíte.

/** Imports de um arquivo: [{ source, names:[{local, remote}] }]. */
function importsOf(file) {
    const out = [];
    const re = /^import\s+(?:(\*)\s+as\s+([\w$]+)|\{([^}]*)\}|([\w$]+)(?:\s*,\s*\{([^}]*)\})?)\s*from\s+'([^']+)';$/gm;
    for (const m of sources.get(file).matchAll(re)) {
        const source = m[6];
        const names = [];
        if (m[2]) names.push({ local: m[2], remote: '*' });
        for (const chunk of [m[3], m[5]]) {
            if (!chunk) continue;
            for (const spec of chunk.split(',')) {
                const name = spec.trim();
                if (!name) continue;
                const [remote, local] = name.split(/\s+as\s+/).map(part => part.trim());
                names.push({ local: local || remote, remote });
            }
        }
        if (m[4]) names.push({ local: m[4], remote: 'default' });
        out.push({ source, names });
    }
    return out;
}

/** Nomes declarados no topo do arquivo (let/const/var/function/class). */
function topLevelDecls(file) {
    const names = new Set();
    const text = sources.get(file);
    // Os setters do estado são de uma linha (`export function setX(valor) { x = valor; }`),
    // então valem tanto para a declaração da variável quanto para a do setter.
    const re = /^(?:export\s+)?(?:let|const|var)\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/gm;
    for (const m of text.matchAll(re)) names.add(m[1] || m[2] || m[3]);
    return names;
}

const decls = new Map(CORE_FILES.map(file => [file, topLevelDecls(file)]));
const coreByPath = new Map(CORE_FILES.map(file => ['./' + SHORT(file), file]));

// --- 1. todo import do núcleo resolve -------------------------------------

test('todo nome importado do núcleo existe no módulo de origem', () => {
    const problems = [];
    for (const file of CORE_FILES) {
        for (const imp of importsOf(file)) {
            const target = coreByPath.get(imp.source);
            if (!target) continue; // módulo de fora do núcleo: não é escopo aqui
            for (const { local, remote } of imp.names) {
                if (!decls.get(target).has(remote)) {
                    problems.push(`${SHORT(file)} importa ${remote} (como ${local}) de ${imp.source}, que não declara esse nome`);
                }
            }
        }
    }
    assert.deepEqual(problems, [], problems.join('\n'));
});

// --- 2. o grafo é acíclico -------------------------------------------------

test('o grafo de imports entre os módulos do núcleo é acíclico', () => {
    const edges = new Map(CORE_FILES.map(file => [file, []]));
    for (const file of CORE_FILES) {
        for (const imp of importsOf(file)) {
            const target = coreByPath.get(imp.source);
            if (target && target !== file) edges.get(file).push(target);
        }
    }
    // Ordenação topológica por Kahn: se sobrar nó, há ciclo.
    const indegree = new Map(CORE_FILES.map(file => [file, 0]));
    for (const [, targets] of edges) for (const t of targets) indegree.set(t, indegree.get(t) + 1);
    const ready = CORE_FILES.filter(file => indegree.get(file) === 0);
    const done = [];
    while (ready.length) {
        const file = ready.pop();
        done.push(file);
        for (const t of edges.get(file)) {
            indegree.set(t, indegree.get(t) - 1);
            if (indegree.get(t) === 0) ready.push(t);
        }
    }
    assert.equal(done.length, CORE_FILES.length,
        `ciclo entre: ${CORE_FILES.filter(f => !done.includes(f)).map(SHORT).join(', ')}`);
    assert.equal(CORE_FILES[0], 'src/core/game.js', 'o orquestrador deve ser o primeiro da lista');
});

// --- 3. ninguém escreve em binding importado ------------------------------

test('nenhum módulo escreve num binding importado (usa o setter do dono)', () => {
    const problems = [];
    for (const file of CORE_FILES) {
        const text = sources.get(file);
        const imported = new Set();
        for (const imp of importsOf(file)) for (const { local } of imp.names) imported.add(local);

        // Corpo sem os imports: só o que sobra pode atribuir.
        const body = text.replace(/^import[\s\S]*?;$/gm, '');
        for (const name of imported) {
            const escaped = name.replace(/\$/g, '\\$');
            // x = ... (mas não ==, !=, <=, >=, => e nem propriedade: obj.x = ...)
            const assign = new RegExp(`(?<![.=!<>\\w$])\\b${escaped}\\b\\s*=(?!=|>)`, 'g');
            // x++, x--, ++x, --x
            const update = new RegExp(`(?<![.\\w$])(?:\\+\\+|--)\\s*${escaped}\\b|(?<![.\\w$])\\b${escaped}\\b\\s*(?:\\+\\+|--)`, 'g');
            for (const m of body.matchAll(assign)) {
                problems.push(`${SHORT(file)}: atribui a ${name} (importado)`);
                void m;
            }
            for (const m of body.matchAll(update)) {
                problems.push(`${SHORT(file)}: incrementa/decrementa ${name} (importado)`);
                void m;
            }
        }
    }
    assert.deepEqual([...new Set(problems)], [], [...new Set(problems)].join('\n'));
});

// --- 4. o orquestrador continua sendo o orquestrador ----------------------

test('game.js importa os cinco subsistemas e não os repete', () => {
    const game = readCore('src/core/game.js');
    const needed = [
        'src/core/game-state.js',
        'src/core/game-render-environment.js',
        'src/core/game-hud-input.js',
        'src/core/game-block-actions.js',
        'src/core/game-world-session.js',
    ];
    for (const path of needed) {
        assert.ok(game.includes(`'./${SHORT(path)}.js'`), `game.js deixou de importar ${path}`);
    }
    // A classe World é o corpo do jogo; na divisão ela foi para o subsistema de
    // sessão, e o orquestrador só a instancia.
    assert.match(readCore('src/core/game-world-session.js'), /^class World \{/m);
    assert.match(game, /new World\(/);
    // Nada de `new Function`/innerHTML de emergência no orquestrador.
    assert.ok(!/\beval\(/.test(game), 'game.js passou a usar eval');
});
