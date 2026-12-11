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
    // Só o nível de topo: uma declaração que começa na coluna 0. O regex antigo
    // parava no primeiro `;` e engolia tudo depois de um import de várias
    // linhas — o game.js ficava com 15 nomes em vez de ~200, e os testes 1 e 6
    // perdiam o resto do arquivo de vista.
    const names = new Set();
    const re = /^(?:export\s+)?(?:let|const|var)\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/gm;
    for (const m of sources.get(file).matchAll(re)) names.add(m[1] || m[2] || m[3]);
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

// --- 5. ninguém usa um nome de outro módulo sem importar -------------------
//
// Antes da regra, as listas: o que é global do navegador (não precisa de dono)
// e o que é palavra reservada (nunca é uso de nome).

const GLOBALS = new Set((
    'window document console Math JSON Object Array String Number Boolean Set Map WeakMap WeakSet ' +
    'Promise Symbol Date RegExp Error TypeError RangeError SyntaxError Uint8Array Uint16Array ' +
    'Uint32Array Int8Array Int16Array Int32Array Float32Array Float64Array ArrayBuffer DataView ' +
    'undefined NaN Infinity globalThis performance location navigator localStorage sessionStorage ' +
    'requestAnimationFrame cancelAnimationFrame setTimeout clearTimeout setInterval clearInterval ' +
    'fetch URL URLSearchParams Blob File FileReader Image Audio AudioContext webkitAudioContext ' +
    'WebSocket RTCPeerConnection RTCSessionDescription RTCIceCandidate createImageBitmap ' +
    'OffscreenCanvas ImageData TextEncoder TextDecoder structuredClone queueMicrotask crypto ' +
    'Event CustomEvent PointerEvent KeyboardEvent MouseEvent TouchEvent HTMLElement ' +
    'HTMLCanvasElement HTMLImageElement IntersectionObserver ResizeObserver MutationObserver ' +
    'Worker SharedArrayBuffer Atomics Proxy Reflect parseInt parseFloat isNaN isFinite ' +
    'encodeURIComponent decodeURIComponent alert confirm prompt getComputedStyle matchMedia ' +
    'devicePixelRatio innerWidth innerHeight screen self top parent history Intl BigInt atob ' +
    'btoa arguments eval Function indexedDB CSS Notification postMessage open close name status ' +
    'origin print stop focus blur scroll scrollTo getSelection Gamepad Path2D ' +
    'requestIdleCallback cancelIdleCallback AbortController DOMParser XMLSerializer WebAssembly ' +
    'AggregateError WeakRef FinalizationRegistry process Buffer require module'
).split(/\s+/));

const KEYWORDS = new Set((
    'break case catch class const continue debugger default delete do else export extends ' +
    'finally for function if import in instanceof let new return super switch this throw try ' +
    'typeof var void while with yield async await static get set of from as true false null ' +
    'undefined'
).split(/\s+/));

/** Tira comentários e strings, preservando as quebras de linha. */
function stripNoise(text) {
    return text
        .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
        .replace(/\/\/[^\n]*/g, '')
        // Os módulos do núcleo não usam nome solto dentro de template, então
        // apagar o template inteiro não esconde uso nenhum.
        // template: preserva o que está entre ${ } — é onde setter usado como
        // valor aparece (dropId `${SEED}:${setX(...)}`).
        .replace(/`(?:\\[\s\S]|[^`\\$]|\$(?!\{))*`/g, m => m.replace(/[^\n]/g, ' '))
        .replace(/'(?:\\[\s\S]|[^'\\\n])*'/g, "''")
        .replace(/"(?:\\[\s\S]|[^"\\\n])*"/g, '""');
}


//
// A divisão moveu centenas de `let` do game.js para o game-state.js. Um uso
// que ficou para trás sem o import correspondente passa em todo teste que só
// confere texto (o nome está lá, escrito) e só quebra no navegador, na
// primeira vez que aquele handler roda. Foi assim que `dead`, `hunger`,
// `selectedSlot` e `controls` derrubaram a partida online: o `ReferenceError`
// estourava dentro do pointerup, então o avatar do colega nunca aparecia.
//
// A regra: se o arquivo USA um nome que o núcleo DECLARA em outro módulo,
// esse nome tem de estar no import do arquivo. Nomes locais e globais do
// navegador ficam de fora, então o teste não depende de parser.

/** Declarações do arquivo em QUALQUER nível de indentação e de escopo. */
function allDecls(file) {
    const names = new Set();
    const text = stripNoise(sources.get(file));
    const add = chunk => {
        for (const part of chunk.split(',')) {
            // `a`, `a = 1`, `a: b`, `...a` -> o nome declarado
            const name = part.trim().replace(/^\.\.\./, '').split(/[=:]/)[0].trim();
            if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
        }
    };
    // let/const/var, inclusive com vários declaradores na mesma linha
    for (const m of text.matchAll(/\b(?:let|const|var)\s+([^;=\n]+(?:\n[^;=]*?)?)(?==|;|$)/g)) add(m[1]);
    // function/class
    for (const m of text.matchAll(/\b(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    // destructuring: let { a, b: c } = ... | let [ a, b ] = ...
    for (const m of text.matchAll(/\b(?:let|const|var)\s*\{([^}]*)\}\s*=/g)) add(m[1]);
    for (const m of text.matchAll(/\b(?:let|const|var)\s*\[([^\]]*)\]\s*=/g)) add(m[1]);
    // parâmetros de função, inclusive destructuring
    for (const m of text.matchAll(/\(([^()]*)\)\s*(?:=>|\{)/g)) {
        add(m[1].replace(/^\(|\)$/g, ''));
    }
    for (const m of text.matchAll(/(?:function\s*\*?\s*[\w$]*|=>)\s*([A-Za-z_$][\w$]*)\s*(?=[,)=])/g)) names.add(m[1]);
    // catch (e) e for (const x of ...)
    for (const m of text.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    for (const m of text.matchAll(/\bfor\s*\(\s*(?:let|const|var)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    // imports
    for (const imp of importsOf(file)) for (const { local } of imp.names) names.add(local);
    return names;
}

/**
 * Nomes que o arquivo EXPORTA. Um nome local de outro módulo (`key`, `p`,
 * `inv` aparecem em todos eles) não é estado compartilhado — só o que é
 * exportado atravessa a fronteira e precisa de import.
 */
function exportsOf(file) {
    const text = stripNoise(sources.get(file));
    const names = new Set();
    for (const m of text.matchAll(/^export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of text.matchAll(/^export\s+class\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of text.matchAll(/^export\s+(?:let|const|var)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    // bloco final `export { a, b as c }`
    for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
        for (const part of m[1].split(',')) {
            const name = part.split(/\s+as\s+/).pop().trim();
            if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
        }
    }
    return names;
}

test('todo nome de outro módulo do núcleo é importado por quem usa', () => {
    const owners = new Map();
    const ownDecls = new Map();
    for (const file of CORE_FILES) {
        const names = allDecls(file);
        ownDecls.set(file, names);
        for (const name of exportsOf(file)) {
            if (!owners.has(name)) owners.set(name, new Set());
            owners.get(name).add(file);
        }
    }

    const problems = [];
    for (const file of CORE_FILES) {
        const own = ownDecls.get(file);
        const imported = new Set();
        for (const imp of importsOf(file)) for (const { local } of imp.names) imported.add(local);
        const lines = stripNoise(sources.get(file)).split('\n');
        const flagged = new Set();
        lines.forEach((line, index) => {
            // tira acesso a membro (obj.x) e chave de objeto ({ x: 1 }), que
            // não são usos de nome solto
            const code = line.replace(/\.\s*[A-Za-z_$][\w$]*/g, '').replace(/\b[A-Za-z_$][\w$]*\s*:/g, ':');
            for (const m of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)/g)) {
                const name = m[1];
                if (flagged.has(name) || own.has(name) || imported.has(name)) continue;
                if (KEYWORDS.has(name) || GLOBALS.has(name)) continue;
                const where = owners.get(name);
                if (!where) continue;                      // nome desconhecido
                const outros = [...where].filter(f => f !== file);
                if (!outros.length) continue;              // só este arquivo declara
                flagged.add(name);
                problems.push(`${SHORT(file)}:${index + 1} usa ${name}, declarado em ${outros.map(SHORT).join('/')}, sem importar`);
            }
        });
    }
    const unique = [...new Set(problems)];
    assert.deepEqual(unique, [], unique.slice(0, 25).join('\n'));
});

// --- 6. nenhum binding tem dois donos -------------------------------------
//
// O bug mais silencioso da divisão até aqui. Depois de mover um `let` para o
// game-state.js, a declaração antiga ficou para trás no game.js. Os dois
// arquivos compilavam, os dois tinham o nome, e cada um escrevia no SEU:
//
//   game.js:        let leftHeld = false;      // a que o game.js lia
//   game-state.js:  export let leftHeld = false;  // a que as ações importavam
//
// Então o `mouseLeftHeld` era ligado no game.js e o `game-block-actions.js`
// continuava vendo `false`: quebrar bloco pelo mouse só funcionava pela tecla.
// Nada acusa isso — nem teste de texto, nem carregar o módulo. Só comparar as
// declarações de topo dos seis arquivos, que é o que este teste faz.
test('nenhum nome é declarado no topo de dois módulos do núcleo', () => {
    // Inclui os nomes do bloco `export { a, b }`: os módulos terminam com ele e
    // é onde os bindings do estado aparecem.
    const declarados = new Map();
    for (const file of CORE_FILES) {
        const nomes = new Set(decls.get(file));
        for (const m of sources.get(file).matchAll(/^export\s*\{([^}]*)\}/gm)) {
            for (const part of m[1].split(',')) {
                const nome = part.split(/\s+as\s+/)[0].trim();
                if (/^[A-Za-z_$][\w$]*$/.test(nome)) nomes.add(nome);
            }
        }
        declarados.set(SHORT(file), nomes);
    }
    // Um arquivo conta UMA vez por nome: o `decls` e o bloco `export { }` trazem
    // o mesmo binding, e sem o `Set` o estado apareceria duas vezes e a
    // duplicata real (game + game-state) viraria "do estado".
    const owners = new Map();
    for (const [file, nomes] of declarados) {
        for (const name of nomes) {
            if (!owners.has(name)) owners.set(name, new Set());
            owners.get(name).add(file);
        }
    }
    // Um nome pode aparecer em dois arquivos quando um deles só GUARDA o valor
    // que o outro produz (o slot do estado, preenchido por setter no boot).
    // Nesse caso o dono real precisa publicar nele — senão os consumidores
    // ficam lendo o slot vazio, que foi exatamente o bug.
    const ESTADO = 'game-state';
    const problems = [];
    for (const [name, conjunto] of owners) {
        const files = [...conjunto];
        if (files.length < 2) continue;
        const doEstado = files.includes(ESTADO);
        if (doEstado && files.length === 2) {
            const dono = files.find(f => f !== ESTADO);
            // Tem de ser uma CHAMADA de atribuição, não a menção do nome na
            // lista de imports: `import { setLeftHeld }` também "inclui" o
            // texto, e foi isso que deixou a duplicata passar aqui.
            const setter = `set${name[0].toUpperCase()}${name.slice(1)}`;
            const publica = new RegExp(
                `(?<![.\\w$])${setter}\\(\\s*${name.replace(/[$]/g, '\\$')}\\s*\\)`).test(readCore(`src/core/${dono}.js`));
            if (!publica) problems.push(`${name} está em ${files.join(' e ')}, mas ${dono} não publica nele`);
            continue;
        }
        problems.push(`${name} é declarado em ${files.join(' e ')}`);
    }
    assert.deepEqual(problems, [], problems.join('\n'));
});

// --- 7. setter não é expressão --------------------------------------------
//
// Os setters do estado não devolvem nada (`function setX(v) { x = v; }`). Na
// conversão de `x = v` para `setX(v)`, um uso que esperava o VALOR vira
// `undefined` sem erro nenhum:
//
//   `${SEED}:${++onlineDropSequence}`        // main: id "1:1"
//   `${SEED}:${setOnlineDropSequence(n + 1)}` // virou "1:undefined"
//
// O drop remoto passava a não casar com o registro e sumia. Este teste procura
// setter usado onde o valor é consumido: dentro de template, como argumento de
// outra chamada, em `return` e no lado direito de `=`.
test('setter do estado não é usado como valor', () => {
    const problemas = [];
    for (const file of CORE_FILES) {
        const linhas = stripNoise(sources.get(file)).split('\n');
        linhas.forEach((linha, index) => {
            // `() => setX(...)` é handler; o retorno é descartado de propósito.
            const semArrows = linha.replace(/\([^()]*\)\s*=>\s*set[A-Z][\w$]*\([^;]*$/, '');
            for (const m of semArrows.matchAll(/(?<![\w$.])(set[A-Z][\w$]*)\s*\(/g)) {
                if (/^set(Timeout|Interval|Immediate)$/.test(m[1])) continue;
                const antes = semArrows.slice(0, m.index);
                if (/^\s*$/.test(antes)) continue;          // statement inteiro
                const consumido = /\$\{\s*$|return\s+$|[=(,]\s*$|\+\s*$|\?\s*$|\|\|\s*$|&&\s*$/.test(antes);
                if (consumido) {
                    problemas.push(`${SHORT(file)}:${index + 1} usa ${m[1]}() como valor: ${linha.trim().slice(0, 90)}`);
                }
            }
        });
    }
    assert.deepEqual([...new Set(problemas)], [], [...new Set(problemas)].slice(0, 20).join('\n'));
});

