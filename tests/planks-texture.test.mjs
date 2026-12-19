// A textura das tábuas segue a referência de madeira castanha: cursos baixos,
// juntas desencontradas, fibra longitudinal e pequenas marcas naturais.
import test from 'node:test';
import assert from 'node:assert/strict';

import { TILE, TILE_PX } from '../world-catalog.js';
import { createTilePixelSource } from '../world-textures.js';

const pixel = createTilePixelSource();
const brilho = ([r, g, b]) => r + g + b;

function face() {
    return Array.from({ length: TILE_PX }, (_, y) =>
        Array.from({ length: TILE_PX }, (_, x) => pixel(TILE.PLANKS, x, y)));
}

test('as tábuas são determinísticas, quentes e mantêm os canais em faixa segura', () => {
    const imagem = face();
    assert.deepEqual(imagem[13][17], createTilePixelSource()(TILE.PLANKS, 17, 13));

    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const [r, g, b] = imagem[y][x];
        assert.ok(r >= 1 && r <= 254 && g >= 1 && g <= 254 && b >= 1 && b <= 254,
            `(${x},${y}) tem canal fora de 1..254: ${r},${g},${b}`);
        assert.ok(r > g && g > b, `(${x},${y}) mantém o castanho quente: ${r},${g},${b}`);
    }
});

test('a face tem oito cursos com junta escura e chanfro mais claro', () => {
    const imagem = face();
    const mediana = (cores) => cores.map(c => c[0]).sort((a, b) => a - b)[Math.floor(cores.length / 2)];

    for (let course = 0; course < 8; course++) {
        const seamY = course * 4;
        const seam = imagem[seamY];
        const bevel = imagem[seamY + 1];
        assert.ok(mediana(bevel) > mediana(seam) + 30,
            `curso ${course}: a luz do chanfro separa a junta escura`);
    }
});

test('as pontas dos cursos alternam e não formam emendas verticais contínuas', () => {
    const juntas = [[10, 21], [3, 13, 24], [10, 21, 29], [3, 13, 24],
        [10, 21], [3, 13, 24], [10, 21, 29], [3, 13, 24]];

    for (let course = 0; course < juntas.length; course++) {
        for (const x of juntas[course]) {
            assert.ok(pixel(TILE.PLANKS, x, course * 4 + 2)[0] < 100,
                `curso ${course}: junta escura em x=${x}`);
        }
    }

    const juntaPar = pixel(TILE.PLANKS, 10, 2);
    const madeiraNoCursoSeguinte = pixel(TILE.PLANKS, 10, 6);
    assert.ok(brilho(juntaPar) < brilho(madeiraNoCursoSeguinte),
        'a junta do curso par não continua pelo curso seguinte');
});

test('a madeira tem fibra variada, sem virar uma chapa lisa', () => {
    const imagem = face();
    const coresInternas = new Set();
    for (let y = 0; y < TILE_PX; y++) {
        if (y % 4 < 2) continue;
        for (let x = 0; x < TILE_PX; x++) coresInternas.add(imagem[y][x].join(','));
    }
    assert.ok(coresInternas.size >= 18, `fibra e nós variam em ${coresInternas.size} tons`);
});
