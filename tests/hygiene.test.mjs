// Higiene do código: as três sobras que aparecem sozinhas com o tempo —
// import que ninguém usa, `console.log` esquecido e arquivo que ninguém importa.
//
// São baratas de remover hoje e caras depois: import órfão faz o leitor achar que
// existe dependência, `console.log` vaza dado para o console do jogador e arquivo
// morto é código que continua sendo lido e nunca executado. Nenhuma das três dá
// erro — por isso precisa de teste.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const listOf = (extension, directory = '.') => readdirSync(path.join(ROOT, directory), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(extension))
    .map(entry => path.join(directory, entry.name))
    .sort();

// Código que vai para o navegador (vendor/ é de terceiros, fica de fora).
const SHIPPED = [...listOf('.js'), ...listOf('.js', 'src'), ...listOf('.js', 'src/core'),
    ...listOf('.js', 'src/player'), ...listOf('.js', 'src/player/armor'),
    ...listOf('.js', 'src/inventory'), ...listOf('.js', 'src/menu')];
// Este próprio arquivo fica de fora: os casos de teste abaixo são imports de
// mentira, dentro de strings, e o detector os leria como código real.
const SOURCES = [...SHIPPED, ...listOf('.mjs', 'tools'), ...listOf('.mjs', 'tests')]
    .filter(file => !String(file).endsWith('hygiene.test.mjs'));

/** Nomes importados num módulo que não aparecem em nenhum outro lugar dele. */
export function orphanImports(source) {
    const orphans = [];

    for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?/g)) {
        const names = match[1]
            .split(',')
            .map(part => part.split(/\bas\b/).pop().trim())
            .filter(Boolean);
        for (const name of names) {
            const used = new RegExp(`\\b${name}\\b`).test(source.slice(0, match.index) + source.slice(match.index + match[0].length));
            if (!used) orphans.push({ name, from: match[2] });
        }
    }
    // import default e namespace também podem sobrar
    for (const match of source.matchAll(/import\s+(\*\s+as\s+)?(\w+)\s+from\s*['"]([^'"]+)['"];?/g)) {
        const name = match[2];
        if (name === 'from') continue;
        const rest = source.slice(0, match.index) + source.slice(match.index + match[0].length);
        if (!new RegExp(`\\b${name}\\b`).test(rest)) orphans.push({ name, from: match[3] });
    }
    return orphans;
}

test('o detector de import órfão funciona (não é um teste que sempre passa)', () => {
    assert.deepEqual(orphanImports("import { a, b } from './x.js';\nconsole.log(a);"), [{ name: 'b', from: './x.js' }]);
    assert.deepEqual(orphanImports("import { a } from './x.js';\na();"), []);
    assert.deepEqual(orphanImports("import {\n    a,\n    b as c,\n} from './x.js';\nc();"), [{ name: 'a', from: './x.js' }]);
    assert.deepEqual(orphanImports("import padrao from './x.js';"), [{ name: 'padrao', from: './x.js' }]);
    assert.deepEqual(orphanImports("import * as tudo from './x.js';\ntudo.a();"), []);
});

test('nenhum módulo importa o que não usa', () => {
    const report = [];
    for (const file of SOURCES) {
        for (const orphan of orphanImports(read(file))) {
            report.push(`${file}: "${orphan.name}" de ${orphan.from}`);
        }
    }
    assert.deepEqual(report, [], `imports órfãos:\n${report.join('\n')}`);
});

test('nada de console.log no código que vai para o navegador', () => {
    const report = [];
    for (const file of SHIPPED) {
        const lines = read(file).split('\n');
        lines.forEach((line, index) => {
            if (/console\.log\s*\(/.test(line) && !/^\s*\/\//.test(line)) report.push(`${file}:${index + 1}: ${line.trim()}`);
        });
    }
    // console.warn/error são diagnóstico de verdade; console.log é sobra de debug.
    assert.deepEqual(report, [], `console.log esquecido:\n${report.join('\n')}`);
});

test('nenhum `debugger` esquecido', () => {
    const report = [];
    for (const file of SHIPPED) {
        const lines = read(file).split('\n');
        lines.forEach((line, index) => {
            if (/^\s*debugger\s*;?/.test(line)) report.push(`${file}:${index + 1}`);
        });
    }
    assert.deepEqual(report, []);
});

test('todo módulo é importado por alguém (sem arquivo morto)', () => {
    const entry = new Set(['service-worker.js']); // registrado, não importado
    const html = read('index.html');
    // Protótipos autônomos também são pontos de entrada reais.
    const previews = [read('tools/personagem-modelo.html')];
    const report = [];

    for (const file of SHIPPED) {
        const name = path.basename(file);
        if (entry.has(name)) continue;
        const referenced = SOURCES.some(source => source !== file
            && new RegExp(`['"]([^'"]*/)?${name.replace('.', '\\.')}['"]`).test(read(source)));
        const loadedByHtml = html.includes(`src="${name}"`) || html.includes(`src="${name}?v=`);
        const loadedByPreview = previews.some(preview => preview.includes(`'../${name}'`));
        if (!referenced && !loadedByHtml && !loadedByPreview) report.push(name);
    }
    assert.deepEqual(report, [], `módulos que ninguém carrega:\n${report.join('\n')}`);
});

test('o código do jogo não tem sobra de sintonizador desligado', () => {
    // Constante de debug com valor fixo `false` é código morto com cara de vivo:
    // parece uma opção e nunca liga.
    const report = [];
    for (const file of SHIPPED) {
        const source = read(file);
        for (const match of source.matchAll(/const\s+([A-Z0-9_]*DEBUG[A-Z0-9_]*)\s*=\s*(false|true)\s*;/g)) {
            report.push(`${file}: ${match[1]} = ${match[2]}`);
        }
    }
    assert.deepEqual(report, [], `constantes de debug fixas:\n${report.join('\n')}`);
});

// O outro lado da higiene: **nome usado e não declarado**. O teste de import
// órfão pega o que sobra; nada pegava o que falta. Um `import { a, b, c }` em
// que só `a` e `b` eram usados foi "limpo" removendo a linha inteira numa
// revisão, e `c` ficou chamado no corpo do módulo: sintaxe válida, suíte Node
// verde (nenhum teste importava aquele caminho de execução) e o jogo morria no
// primeiro quadro com `c is not defined`. Este teste fecha o furo — só nomes
// livres (fora de import/declaração/objeto), num conjunto conhecido de APIs do
// projeto, para não confundir com globais do navegador.
const FREE_NAMES = new Set([
    // importados por nome em algum módulo do jogo — se não estiver no import do
    // arquivo e aparecer livre, é bug
    'blockLightSource', 'spectrumColor', 'mixSpectra', 'tintWarmLight', 'WARM_COLOR',
    'COLOR_FULL', 'propagateBlockLightSpectrum', 'rebuildLocalBlockLight', 'buildLightRegions',
    'glowMushroomVariantOfBlock', 'glowMushroomVariantAt', 'isGlowMushroom', 'isCaveFeatureBlock',
    'mushroomPocketAt', 'CAVE_MUSHROOM_LIGHT', 'LIGHT_SPECTRA', 'packInstanceLight',
    'averageSpeleothemLight', 'configureTorchFlicker', 'updateWorldLightingEffects',
    'createCaveFeatureAssets', 'createBreakParticleSystem', 'updateChunkGeometry',
]);

test('nenhum módulo usa um nome conhecido sem importá-lo ou declará-lo', () => {
    const report = [];
    for (const file of SHIPPED) {
        const source = read(file);
        // Tira comentários de linha e bloco: a documentação cita APIs de outros
        // módulos o tempo todo e não é uso.
        const code = source
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
        // O que o arquivo importa (por nome, default e namespace).
        const declared = new Set();
        for (const match of code.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
            for (const part of match[1].split(',')) {
                const name = part.split(/\bas\b/).pop().trim();
                if (name) declared.add(name);
            }
        }
        for (const match of code.matchAll(/import\s+(?:\*\s+as\s+)?(\w+)\s+from/g)) declared.add(match[1]);
        // O que ele declara.
        for (const match of code.matchAll(/(?:function|class)\s+(\w+)/g)) declared.add(match[1]);
        for (const match of code.matchAll(/(?:const|let|var)\s+(\w+)/g)) declared.add(match[1]);
        for (const match of code.matchAll(/(?:const|let|var)\s*\{([^}]*)\}/g)) {
            for (const part of match[1].split(',')) {
                const name = part.split(':').pop().trim();
                if (name) declared.add(name);
            }
        }
        // Parâmetros e desestruturação de parâmetro simplificados.
        for (const match of code.matchAll(/(?:function\s*\w*|=>)\s*\(([^)]*)\)/g)) {
            for (const part of match[1].split(',')) {
                const name = part.split(/[=:]/)[0].trim();
                if (/^[A-Za-z_$][\w$]*$/.test(name)) declared.add(name);
            }
        }
        // `catch (e)`, laços e afins.
        for (const match of code.matchAll(/catch\s*\(\s*(\w+)/g)) declared.add(match[1]);
        for (const match of code.matchAll(/for\s*\(\s*(?:const|let|var)\s+(\w+)/g)) declared.add(match[1]);
        // Propriedades de objeto (`{ name }` em literal) contam como declaração
        // no destino, não aqui — mas são raras nos nomes desta lista.
        for (const name of FREE_NAMES) {
            const pattern = new RegExp(`(?<![\\w.$])${name}(?![\\w$])`, 'g');
            if (!pattern.test(code)) continue;
            if (declared.has(name)) continue;
            report.push(`${file}: ${name}`);
        }
    }
    assert.deepEqual(report, [], `nomes usados sem import/declaração:\n${report.join('\n')}`);
});

test('módulos de roupa com nome de proposta são dependências reais do personagem', () => {
    const outfit = read('src/player/player-outfit.js');
    const fabric = read('src/player/player-outfit-proposta-botas-aventureiro.js');
    const html = read('index.html');
    const importMapStart = html.indexOf('<script type="importmap">') + '<script type="importmap">'.length;
    const importMapEnd = html.indexOf('</script>', importMapStart);
    const importMap = JSON.parse(html.slice(importMapStart, importMapEnd));
    const active = [
        'src/player/player-outfit-proposta-botas-aventureiro.js',
        'src/player/player-outfit-proposta-calca-aventureiro.js',
        'src/player/player-outfit-proposta-cinto-ajustado.js',
        'src/player/player-outfit-proposta-detalhes-textura.js',
        'src/player/player-outfit-proposta-gola-textura.js',
        'src/player/player-outfit-proposta-manga-textura.js',
        'src/player/player-outfit-proposta-tunica-textura.js',
        'src/player/player-outfit-tecido-textura-preview.js',
    ];
    assert.match(outfit, /player-outfit-proposta-(?:botas|calca|cinto|detalhes|gola|manga|tunica)/);
    assert.match(fabric, /player-outfit-tecido-textura-preview\.js/);
    for (const file of active) {
        assert.ok(importMap.imports[`./${file}`], `${file} precisa continuar no importmap do jogo`);
    }
});
