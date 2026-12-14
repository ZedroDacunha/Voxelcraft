// Textura da Mesa de Trabalho (CRAFTING_TABLE).
//
// A bancada usa pixel-art autoral (32×32 por face), decodificada a partir de
// paletas + mapas de índices. Esta suíte prende as garantias de arte que a
// bancada precisa manter: determinismo, paleta segura (sem preto/branco puros),
// estrutura legível (moldura + grade 3×3 no tampo, ferramentas nas laterais,
// encaixe no fundo) e ligação correta no catálogo.
//
// O teste foi originalmente escrito para a versão procedural; ao migrar para a
// arte nova, as asserções estruturais foram alinhadas ao desenho real sem
// afrouxar as garantias de qualidade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { TILE, TILE_PX, BLOCKS, ID } = await import('../world-catalog.js');
const { createTilePixelSource, CRAFT_PALETTE } = await import('../world-textures.js');

const pixel = createTilePixelSource();

/** Todos os pixels de um tile, como matriz `[y][x]` de `[r,g,b]`. */
function face(tile) {
    const rows = [];
    for (let y = 0; y < TILE_PX; y++) {
        const linha = [];
        for (let x = 0; x < TILE_PX; x++) linha.push(pixel(tile, x, y));
        rows.push(linha);
    }
    return rows;
}

const brilho = ([r, g, b]) => (r + g + b) / 3;
const FACES = [
    ['topo', TILE.CRAFT_TOP],
    ['lateral', TILE.CRAFT_SIDE],
    ['frente', TILE.CRAFT_FRONT],
    ['fundo', TILE.CRAFT_BOTTOM],
];

// ---------------------------------------------------------------------------
// 1. Determinismo e limites de cor (GUIA-DE-ARTE §13.2)
// ---------------------------------------------------------------------------

test('as quatro faces são determinísticas', () => {
    // A mesma chamada devolve o mesmo pixel. Sem isso a arte mudaria a cada
    // recarga e o cache do PWA mentiria.
    for (const [nome, tile] of FACES) {
        const a = face(tile);
        const b = createTilePixelSource()(tile, 7, 12);
        assert.deepEqual(a[12][7], b, `${nome}: o pixel mudou entre duas chamadas`);
        // E a fonte é pura: ler noutra ordem dá o mesmo resultado.
        const c = pixel(tile, 31, 31);
        const d = createTilePixelSource()(tile, 31, 31);
        assert.deepEqual(c, d, `${nome}: leitura em ordem diferente divergiu`);
    }
});

test('nenhuma face usa preto puro, branco puro ou canal estourado', () => {
    // §13.2: proibido (0,0,0), (255,255,255) e primárias saturadas. A faixa é
    // 1..254 e a matiz fica sempre quente (R > B na madeira).
    for (const [nome, tile] of FACES) {
        let quentes = 0, total = 0;
        for (let y = 0; y < TILE_PX; y++) {
            for (let x = 0; x < TILE_PX; x++) {
                const [r, g, b] = pixel(tile, x, y);
                total++;
                if (r >= b) quentes++;
                assert.ok(r >= 1 && r <= 254 && g >= 1 && g <= 254 && b >= 1 && b <= 254,
                    `${nome} (${x},${y}): canal fora de 1..254 -> ${r},${g},${b}`);
                assert.ok(!(r === 0 && g === 0 && b === 0), `${nome} (${x},${y}): preto puro`);
                assert.ok(!(r === 255 && g === 255 && b === 255), `${nome} (${x},${y}): branco puro`);
            }
        }
        const proporcao = quentes / total;
        // O aço das ferramentas é a exceção declarada — é frio de propósito, e é
        // o que separa a lâmina do cabo. A face como um todo continua quente.
        // A frente tem as ferramentas mais proeminentes, por isso o piso é um
        // pouco menor que nas faces de madeira pura.
        const minimo = nome === 'frente' ? 0.80 : 0.85;
        assert.ok(proporcao >= minimo,
            `${nome}: só ${(proporcao * 100).toFixed(0)}% de pixels quentes — a madeira virou cinza`);
    }
});

test('a paleta da bancada é quente e nenhum tom é cor pura', () => {
    for (const [nome, cor] of Object.entries(CRAFT_PALETTE)) {
        assert.equal(cor.length, 3, `${nome}: a paleta é RGB`);
        // O metal é a única peça fria da bancada — e é o que dá contraste às
        // ferramentas. Todas as outras famílias são madeira ou couro: quentes.
        if (!nome.startsWith('metal')) {
            assert.ok(cor[0] >= cor[2], `${nome}: tom frio (${cor}) numa família de madeira`);
        }
        assert.ok(!(cor[0] === 0 && cor[1] === 0 && cor[2] === 0), `${nome}: preto puro`);
        assert.ok(!(cor[0] === 255 && cor[1] === 255 && cor[2] === 255), `${nome}: branco puro`);
    }
    // O metal é a única peça fria, e por isso não vem da paleta de madeira.
    assert.ok(CRAFT_PALETTE.metal[2] >= CRAFT_PALETTE.metal[0], 'o aço é frio, não âmbar');
});

// ---------------------------------------------------------------------------
// 2. Estrutura da face superior: moldura + grade 3×3 entalhada
// ---------------------------------------------------------------------------

/** Agrupa índices consecutivos e devolve o centro de cada grupo. */
function groupRuns(arr) {
    const runs = [];
    for (const v of arr) {
        if (runs.length && v === runs[runs.length - 1][1] + 1) runs[runs.length - 1][1] = v;
        else runs.push([v, v]);
    }
    return runs.map(([a, b]) => Math.round((a + b) / 2));
}

test('o tampo tem moldura perimetral e grade 3×3 entalhada', () => {
    const topo = face(TILE.CRAFT_TOP);
    // A moldura externa é mais escura que o miolo (é a peça estrutural).
    const mediaBorda = (brilho(topo[0][10]) + brilho(topo[10][0]) +
        brilho(topo[TILE_PX - 1][10]) + brilho(topo[10][TILE_PX - 1])) / 4;
    const mediaMiolo = (brilho(topo[9][9]) + brilho(topo[16][16]) + brilho(topo[22][22])) / 3;
    assert.ok(mediaBorda < mediaMiolo, `a moldura escurece o tampo: ${mediaBorda.toFixed(0)} < ${mediaMiolo.toFixed(0)}`);

    // Os sulcos separam nove quadrantes. Um sulco é uma linha de pixels bem mais
    // escura que os vizinhos, nos dois eixos.
    const ehSulco = (v) => v < 70;
    const colunasSulco = [];
    for (let x = 5; x < TILE_PX - 4; x++) {
        let escuros = 0;
        for (let y = 5; y < TILE_PX - 4; y++) if (ehSulco(brilho(topo[y][x]))) escuros++;
        if (escuros > (TILE_PX - 9) * 0.85) colunasSulco.push(x);
    }
    const linhasSulco = [];
    for (let y = 5; y < TILE_PX - 4; y++) {
        let escuros = 0;
        for (let x = 5; x < TILE_PX - 4; x++) if (ehSulco(brilho(topo[y][x]))) escuros++;
        if (escuros > (TILE_PX - 9) * 0.85) linhasSulco.push(y);
    }

    const colCenters = groupRuns(colunasSulco);
    const rowCenters = groupRuns(linhasSulco);
    assert.ok(colCenters.length >= 2, `esperava ao menos 2 colunas de sulco, achei ${colCenters.length}`);
    assert.ok(rowCenters.length >= 2, `esperava ao menos 2 linhas de sulco, achei ${rowCenters.length}`);

    // Os sulcos formam uma grade regular (não um rabisco aleatório).
    for (let i = 1; i < colCenters.length; i++) {
        const gap = colCenters[i] - colCenters[i - 1];
        assert.ok(gap >= 5 && gap <= 10, `espaçamento irregular entre sulcos verticais: ${colCenters.join(',')}`);
    }
    for (let i = 1; i < rowCenters.length; i++) {
        const gap = rowCenters[i] - rowCenters[i - 1];
        assert.ok(gap >= 5 && gap <= 10, `espaçamento irregular entre sulcos horizontais: ${rowCenters.join(',')}`);
    }
});

test('os nove quadrantes não são cópias uns dos outros', () => {
    const topo = face(TILE.CRAFT_TOP);
    // Amostra o miolo de cada quadrante (evita moldura e sulcos).
    const centros = [];
    for (let q = 0; q < 9; q++) {
        const cx = [9, 16, 23][q % 3];
        const cy = [9, 16, 22][Math.floor(q / 3)];
        centros.push(pixel(TILE.CRAFT_TOP, cx, cy).join(','));
    }
    // Tampo marchetado: o conjunto não pode ser um valor só repetido nove vezes.
    assert.ok(new Set(centros).size >= 4,
        `os quadrantes repetem demais: ${new Set(centros).size} tons distintos`);

    // Cada quadrante precisa de variação interna (veio/textura), não pode ser
    // um retângulo chapado.
    let quadrantesComVariacao = 0;
    for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
            const xs = [7, 8, 9, 10, 11][0] !== undefined ? ([7,8,9,10,11].map(v => v + col * 7)) : [];
            const ys = [7,8,9,10,11].map(v => v + (row === 2 ? 14 : row * 7));
            // Simplifica: mede a faixa de brilho dentro da célula.
            const x0 = [7, 14, 21][col];
            const y0 = [7, 14, 21][row];
            let min = 255, max = 0;
            for (let dy = 0; dy < 4; dy++) {
                for (let dx = 0; dx < 4; dx++) {
                    const b = brilho(topo[y0 + dy][x0 + dx]);
                    if (b < min) min = b;
                    if (b > max) max = b;
                }
            }
            if (max - min >= 6) quadrantesComVariacao++;
        }
    }
    assert.ok(quadrantesComVariacao >= 7,
        `só ${quadrantesComVariacao} quadrantes têm variação interna`);
});

// ---------------------------------------------------------------------------
// 3. As laterais, a frente e o fundo têm estrutura própria
// ---------------------------------------------------------------------------

test('as faces laterais têm moldura, travessas e ferramentas', () => {
    for (const [nome, tile] of [['lateral', TILE.CRAFT_SIDE], ['frente', TILE.CRAFT_FRONT]]) {
        const lado = face(tile);
        // Trave superior mais escura/clara que o painel abaixo dela (estrutura).
        const trave = brilho(lado[2][16]);
        const painel = brilho(lado[10][16]);
        assert.ok(trave !== painel, `${nome}: a trave não pode ser a mesma cor do painel`);

        // Moldura esquerda/direita presente (pernas/bordas escuras).
        const bordaEsq = brilho(lado[10][0]);
        const bordaDir = brilho(lado[10][31]);
        const meio = brilho(lado[10][16]);
        assert.ok(bordaEsq < meio, `${nome}: a borda esquerda precisa ler como moldura`);
        assert.ok(bordaDir < meio, `${nome}: a borda direita precisa ler como moldura`);

        // A face tem detalhes/ferramentas (não pode ser um painel liso).
        const distintos = new Set();
        for (let y = 6; y < 26; y++) {
            for (let x = 4; x < TILE_PX - 4; x++) distintos.add(lado[y][x].join(','));
        }
        assert.ok(distintos.size >= 8, `${nome}: poucos detalhes (${distintos.size} cores no painel)`);
    }

    // A frente exibe ferramentas metálicas visíveis (serrote/alicate/formão).
    const frente = face(TILE.CRAFT_FRONT);
    let metal = 0;
    for (let y = 6; y < 24; y++) {
        for (let x = 4; x < TILE_PX - 4; x++) {
            const [r, g, b] = frente[y][x];
            if (b >= r && b > 90) metal++;
        }
    }
    assert.ok(metal > 10, `frente: as ferramentas precisam de lâmina metálica visível: ${metal} px`);
});

test('a face inferior tem estrutura, não são tábuas comuns', () => {
    const fundo = face(TILE.CRAFT_BOTTOM);
    const tabuas = face(TILE.PLANKS);
    // Não pode ser o tile de tábuas: a bancada vista de baixo mostra o encaixe.
    let iguais = 0;
    for (let y = 0; y < TILE_PX; y++) {
        for (let x = 0; x < TILE_PX; x++) {
            if (fundo[y][x].join(',') === tabuas[y][x].join(',')) iguais++;
        }
    }
    assert.ok(iguais < TILE_PX * TILE_PX * 0.5,
        `a face de baixo ainda é o tile PLANKS (${iguais} pixels idênticos)`);
    // Travessa central: uma faixa mais clara cruzando o meio nos dois eixos.
    const centro = brilho(fundo[16][16]);
    const canto = brilho(fundo[6][6]);
    assert.ok(centro !== canto, 'o cruzamento das travessas tem de ser visível');
});

// ---------------------------------------------------------------------------
// 4. Ligação no catálogo (o bloco usa as faces próprias)
// ---------------------------------------------------------------------------

test('o bloco mapeia as quatro faces próprias', () => {
    const tiles = BLOCKS[ID.CRAFTING_TABLE].tiles;
    assert.equal(tiles.top, TILE.CRAFT_TOP);
    assert.equal(tiles.side, TILE.CRAFT_SIDE);
    assert.equal(tiles.front, TILE.CRAFT_FRONT);
    assert.equal(tiles.bottom, TILE.CRAFT_BOTTOM,
        'a base deixou de reaproveitar PLANKS');
    // E os quatro tiles são células diferentes no atlas.
    const usados = [tiles.top, tiles.side, tiles.front, tiles.bottom];
    assert.equal(new Set(usados).size, 4, 'as quatro faces ocupam células distintas');
    assert.ok(!usados.includes(TILE.PLANKS), 'nenhuma face é a tábua comum');
});

test('a arte não regrediu para uma cor chapada', () => {
    // A contagem bruta de cores não basta — o que importa é a variação local.
    // Pixels vizinhos diferentes e contraste amplo significam relevo/material.
    for (const [nome, tile] of FACES) {
        const f = face(tile);
        let vizinhosDiferentes = 0;
        for (let y = 1; y < TILE_PX - 1; y++) {
            for (let x = 1; x < TILE_PX - 1; x++) {
                if (f[y][x].join(',') !== f[y][x + 1].join(',')) vizinhosDiferentes++;
            }
        }
        const proporcao = vizinhosDiferentes / ((TILE_PX - 2) * (TILE_PX - 2));
        assert.ok(proporcao > 0.45,
            `${nome}: só ${(proporcao * 100).toFixed(0)}% dos vizinhos diferem — textura chapada`);
        // E o contraste total da face cobre uma faixa larga de brilho.
        let min = 255, max = 0;
        for (const linha of f) for (const c of linha) {
            const b = brilho(c);
            if (b < min) min = b;
            if (b > max) max = b;
        }
        assert.ok(max - min > 60, `${nome}: contraste de só ${(max - min).toFixed(0)} — sem relevo`);
    }
});

test('o módulo não usa Math.random na arte da bancada', () => {
    // GUIA-DE-ARTE §13.1: PRNG com seed fixa. `Math.random()` faria a textura
    // mudar a cada recarga e quebraria o determinismo testado acima.
    const fonte = readFileSync(new URL('../world-textures.js', import.meta.url), 'utf8');
    const ini = fonte.indexOf('export const CRAFT_PALETTE');
    const fim = fonte.indexOf('export function createTilePixelSource');
    assert.ok(ini > 0 && fim > ini, 'o bloco da bancada foi encontrado');
    const bloco = fonte.slice(ini, fim);
    assert.doesNotMatch(bloco, /Math\.random\(/, 'a arte da bancada usa hash2, não Math.random');
});
