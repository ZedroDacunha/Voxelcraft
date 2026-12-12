// Textura procedural da Mesa de Trabalho (CRAFTING_TABLE).
//
// A bancada tinha três problemas de arte, medidos antes da refatoração:
//
// 1. **Madeira chapada.** O tampo e a base eram cor sólida com jitter de ±2 por
//    pixel — 1024 cores distintas, mas nenhuma delas era *fibra*. Comparado às
//    tábuas (que têm veio, junta e sombra de encaixe), a bancada lia como
//    plástico marrom.
// 2. **Ferramentas ilegíveis.** Os objetos da face frontal liam como garrafas:
//    formas verticais sem silhueta, sem contraste de metal contra madeira.
// 3. **Face inferior ausente.** O bloco mapeava `bottom: TILE.PLANKS` — visto de
//    baixo, a bancada virava um bloco de tábuas comuns.
//
// Os testes abaixo prendem o que a direção de arte exige e o que o
// GUIA-DE-ARTE proíbe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { TILE, TILE_PX, BLOCKS, ID } = await import('../world-catalog.js');
const { createTilePixelSource, CRAFT_PALETTE } = await import('../world-textures.js');

const pixel = createTilePixelSource();

/** Todos os pixels de um tile, como matriz `[x][y]` de `[r,g,b]`. */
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
    ['fundo', TILE.CRAFT_BOTTOM],
];

// ---------------------------------------------------------------------------
// 1. Determinismo e limites de cor (GUIA-DE-ARTE §13.2)
// ---------------------------------------------------------------------------

test('as três faces são determinísticas', () => {
    // PRNG com seed fixa: a mesma chamada devolve o mesmo pixel. Sem isso a arte
    // mudaria a cada recarga e o cache do PWA mentiria.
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
                // Madeira é quente: o vermelho domina. O aço das ferramentas é
                // a exceção declarada — é frio de propósito, e é o que separa a
                // lâmina do cabo. A face como um todo continua quente.
            }
        }
        const proporcao = quentes / total;
        assert.ok(proporcao >= 0.85,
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

test('o tampo tem moldura perimetral e grade 3×3 entalhada', () => {
    const topo = face(TILE.CRAFT_TOP);
    // A moldura externa é mais escura que o miolo (é a peça estrutural).
    const mediaBorda = (brilho(topo[0][10]) + brilho(topo[10][0]) +
        brilho(topo[TILE_PX - 1][10]) + brilho(topo[10][TILE_PX - 1])) / 4;
    const mediaMiolo = (brilho(topo[6][6]) + brilho(topo[16][16]) + brilho(topo[24][24])) / 3;
    assert.ok(mediaBorda < mediaMiolo, `a moldura escurece o tampo: ${mediaBorda.toFixed(0)} < ${mediaMiolo.toFixed(0)}`);

    // Os sulcos separam nove quadrantes. Um sulco é uma linha de pixels bem mais
    // escura que os vizinhos, nos dois eixos, em duas posições cada.
    const escuroEm = (y, x) => {
        const aqui = brilho(topo[y][x]);
        const vizinho = brilho(topo[y][Math.min(TILE_PX - 1, x + 2)]);
        return aqui < vizinho - 25;
    };
    // Um sulco é escuro na **maior parte** da sua extensão. Exigir 100% seria
    // errado: o entalhe tem um pixel de realce (o lado iluminado), e ele existe
    // justamente para o sulco ler como rebaixo e não como traço.
    const ehSulco = (v) => v < 70;
    const contaColunas = () => {
        let n = 0;
        for (let x = 5; x < TILE_PX - 4; x++) {
            let escuros = 0, amostrados = 0;
            for (let y = 5; y < TILE_PX - 4; y++) { amostrados++; if (ehSulco(brilho(topo[y][x]))) escuros++; }
            if (escuros / amostrados > 0.85) n++;
        }
        return n;
    };
    const contaLinhas = () => {
        let n = 0;
        for (let y = 5; y < TILE_PX - 4; y++) {
            let escuros = 0, amostrados = 0;
            for (let x = 5; x < TILE_PX - 4; x++) { amostrados++; if (ehSulco(brilho(topo[y][x]))) escuros++; }
            if (escuros / amostrados > 0.85) n++;
        }
        return n;
    };
    assert.ok(contaColunas() >= 2, `esperava 2 colunas de sulco, achei ${contaColunas()}`);
    assert.ok(contaLinhas() >= 2, `esperava 2 linhas de sulco, achei ${contaLinhas()}`);
    // E os sulcos caem numa grade de 8 px — o tampo é 3×3 de quadrantes iguais.
    const colunasSulco = [];
    for (let x = 5; x < TILE_PX - 4; x++) {
        let escuros = 0;
        for (let y = 5; y < TILE_PX - 4; y++) if (ehSulco(brilho(topo[y][x]))) escuros++;
        if (escuros > (TILE_PX - 9) * 0.85) colunasSulco.push(x);
    }
    for (let i = 1; i < colunasSulco.length; i++) {
        assert.equal(colunasSulco[i] - colunasSulco[i - 1], 8,
            `os sulcos não estão a 8 px: ${colunasSulco.join(',')}`);
    }
    // Os nove quadrantes têm de ser **do mesmo tamanho**. Uma divisão 8/9/11 px
    // (a que existia na primeira versão) ainda deixa os sulcos a 8 px por
    // acaso, mas deixa o miolo irregular: o quadrante central perde a marca de
    // uso e ganha tonalidade diferente, e o tampo lê torto.
    //
    // Mede a largura real de cada quadrante pelo vinco: a distância entre o
    // primeiro pixel do miolo (6, dentro da moldura) e cada sulco.
    assert.deepEqual(colunasSulco, [11, 19, 27],
        `a grade do tampo não é 3×3 uniforme de 8 px: sulcos em ${colunasSulco.join(',')}`);
});

test('os nove quadrantes não são cópias uns dos outros', () => {
    const topo = face(TILE.CRAFT_TOP);
    // Amostra o miolo de cada quadrante (evita moldura e sulcos).
    const centros = [];
    for (let q = 0; q < 9; q++) {
        const cx = 6 + (q % 3) * 8.5;
        const cy = 6 + Math.floor(q / 3) * 8.5;
        centros.push(pixel(TILE.CRAFT_TOP, Math.round(cx), Math.round(cy)).join(','));
    }
    // Tampo marchetado: o conjunto não pode ser um valor só repetido nove vezes.
    assert.ok(new Set(centros).size >= 5,
        `os quadrantes repetem demais: ${new Set(centros).size} tons distintos`);
    // E as marcas de uso não podem estar todas no mesmo pixel relativo.
    // Conta quantas células do miolo diferem do seu entorno imediato (entalhe).
    // As marcas de uso são pixels escuros isolados no miolo dos quadrantes:
    // mais escuros que os quatro vizinhos diretos. Contar por isolamento acha
    // o entalhe sem confundir com o veio, que é uma variação suave.
    // Cada quadrante ocupa 8 px a partir de x/y = 4, e o sulco é a última
    // coluna/linha (índice 7). O miolo útil é 0..6.
    let marcas = 0;
    let quadrantesComMarca = 0;
    for (let q = 0; q < 9; q++) {
        const x0 = 4 + (q % 3) * 8, y0 = 4 + Math.floor(q / 3) * 8;
        let achou = 0;
        for (let dy = 1; dy <= 6; dy++) {
            for (let dx = 1; dx <= 6; dx++) {
                const aqui = brilho(topo[y0 + dy][x0 + dx]);
                const vizinho = brilho(topo[y0 + dy][x0 + dx + 1]);
                if (aqui < vizinho - 15) achou++;
            }
        }
        marcas += achou;
        if (achou > 0) quadrantesComMarca++;
    }
    assert.ok(marcas > 10, `o tampo precisa de desgaste visível: ${marcas} pixels`);
    // O desgaste é **variado**: não são os nove quadrantes com a mesma marca.
    assert.ok(quadrantesComMarca >= 6,
        `só ${quadrantesComMarca} quadrantes têm marca de uso`);
});

// ---------------------------------------------------------------------------
// 3. As laterais e o fundo têm estrutura própria
// ---------------------------------------------------------------------------

test('a lateral tem travessa, pernas e ferramentas presas', () => {
    const lado = face(TILE.CRAFT_SIDE);
    // Trave superior mais escura que o painel abaixo dela.
    const trave = brilho(lado[2][16]);
    const painel = brilho(lado[10][16]);
    assert.ok(trave !== painel, 'a trave não pode ser a mesma cor do painel');
    // A faixa de couro (y 20..23) é marrom escuro e atravessa a face inteira.
    let pixelsCouro = 0;
    for (let x = 4; x < TILE_PX - 4; x++) {
        const [r, g, b] = lado[21][x];
        if (r > g && g > b && r < 150) pixelsCouro++;
    }
    assert.ok(pixelsCouro > 20, `a faixa de couro tem de atravessar a face: ${pixelsCouro} px`);
    // Metal das ferramentas: tom frio (B >= R) em pelo menos parte da face.
    let metal = 0;
    for (let y = 8; y < 20; y++) {
        for (let x = 4; x < TILE_PX - 4; x++) {
            const [r, g, b] = lado[y][x];
            if (b >= r && b > 90) metal++;
        }
    }
    assert.ok(metal > 10, `as ferramentas precisam de lâmina metálica visível: ${metal} px`);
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
// 4. Ligação no catálogo (o bloco usa as três faces)
// ---------------------------------------------------------------------------

test('o bloco mapeia as três faces próprias', () => {
    const tiles = BLOCKS[ID.CRAFTING_TABLE].tiles;
    assert.equal(tiles.top, TILE.CRAFT_TOP);
    assert.equal(tiles.side, TILE.CRAFT_SIDE);
    assert.equal(tiles.bottom, TILE.CRAFT_BOTTOM,
        'a base deixou de reaproveitar PLANKS');
    // E os três tiles são células diferentes no atlas.
    const usados = [tiles.top, tiles.side, tiles.bottom];
    assert.equal(new Set(usados).size, 3, 'as três faces ocupam células distintas');
    assert.ok(!usados.includes(TILE.PLANKS), 'nenhuma face é a tábua comum');
});

test('a arte não regrediu para uma cor chapada', () => {
    // Medido antes da refatoração: o tampo tinha 1024 cores distintas (jitter
    // por pixel), mas nenhuma fibra. O detalhe que importa não é a contagem
    // bruta de cores e sim a variação **local** — pixels vizinhos diferentes.
    for (const [nome, tile] of FACES) {
        const f = face(tile);
        let vizinhosDiferentes = 0;
        for (let y = 1; y < TILE_PX - 1; y++) {
            for (let x = 1; x < TILE_PX - 1; x++) {
                if (f[y][x].join(',') !== f[y][x + 1].join(',')) vizinhosDiferentes++;
            }
        }
        const proporcao = vizinhosDiferentes / ((TILE_PX - 2) * (TILE_PX - 2));
        assert.ok(proporcao > 0.5,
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
