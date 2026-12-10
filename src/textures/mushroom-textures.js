// Texturas procedurais dos cogumelos luminosos (vermelho e azul).
//
// Cada função é pura `(x, y) → [r, g, b]` num tile de `TILE_PX` × `TILE_PX`,
// sem DOM e sem `Math.random()`: todo o grão vem de `hash2` com seed fixa
// (GUIA-DE-ARTE.md §13.1), então a mesma textura sai em todo mundo e em toda
// recarga. O atlas as chama por `createTilePixelSource` e o ícone do item as
// amostra pelo mesmo caminho.
//
// ## Cinco tiles, um modelo
//
// O cogumelo é feito de caixas empilhadas (haste, lamelas, três ou quatro níveis
// de chapéu). Para as camadas lerem como **uma** cúpula — e não como bolos
// empilhados, cada um com a textura inteira espremida dentro —, o modelo mapeia
// cada tile por **projeção planar** (`uvVolumes`, ver `world-cave-features.js`):
//
// | tile | o que é | projeção |
// | --- | --- | --- |
// | `CAP_*_TOP` | o chapéu visto **de cima** (vermelho com verrugas, azul com poros) | planta do chapéu inteiro |
// | `CAP_*` | o chapéu visto **de lado**: aba escura embaixo, coroa clara em cima | elevação, isotrópica |
// | `GILLS` | a face de baixo: lamelas em **estrias radiais** a partir da haste | planta do chapéu |
// | `GILLS_SIDE` | as lamelas de perfil, riscos verticais | caixa própria |
// | `STEM` | a haste: **fibras longitudinais**, escura na raiz e sob o chapéu | elevação da haste |
//
// ## Cor (GUIA-DE-ARTE.md §13.2 e §14)
//
// Nenhuma primária pura, nenhum branco estourado: o tom mais alto de qualquer
// pixel fica abaixo de 250. O vermelho é carmesim com terracota nas luzes
// (`#b82822` → `#e2684a`); o azul é cobalto com gelo na coroa (`#2660be` →
// `#9fdcff`); a haste e as lamelas são o creme-marfim `#e4dac6`/`#cfc0a5`/
// `#b09f82`. A paleta foi calibrada para a luz da caverna: o brilho próprio do
// chapéu (`world-cave-features-render.js`) parte do tom mais claro do chapéu
// (`CAP_TOPS`), e as verrugas ficam logo acima dele — leem como mancha clara
// sem virar um buraco branco no escuro.
import { TILE_PX } from '../../world-catalog.js';
import { hash2, smoothstep } from '../../world-math.js';
import { GLOW_MUSHROOM_SHAPES } from '../world/world-cave-features.js';

/** Rampa de cada cor de chapéu, do tom da aba (escuro) ao da coroa (claro). */
export const MUSHROOM_CAP_PALETTES = Object.freeze([
    // Vermelho — Amanita: carmesim fechado, carmesim, vermelho vivo, terracota.
    Object.freeze([[112, 22, 24], [184, 40, 34], [212, 58, 46], [226, 104, 74]]),
    // Azul — cobalto fechado, cobalto, azul-céu, gelo.
    Object.freeze([[24, 50, 122], [38, 96, 190], [60, 150, 230], [159, 220, 255]]),
]);

/** O tom **mais claro** do chapéu de cada cor (sRGB 0..255): é a luz que o
 * brilho próprio precisa equalizar entre as duas variantes. */
export const MUSHROOM_CAP_TOPS = Object.freeze(MUSHROOM_CAP_PALETTES.map(p => p[p.length - 1]));

/** Creme-marfim da haste e das lamelas, do escuro ao claro: `#b09f82`, `#cfc0a5`, `#e4dac6`. */
export const MUSHROOM_STEM_PALETTE = Object.freeze([[176, 159, 130], [207, 192, 165], [228, 218, 198]]);

// Verruga das Amanitas e poro do azul: claros, mas nunca brancos (§13.2).
const WART_RED = Object.freeze([236, 226, 204]);
const PORE_BLUE = Object.freeze([186, 230, 250]);

const clamp01 = value => (value < 0 ? 0 : value > 1 ? 1 : value);
const clampByte = value => Math.max(0, Math.min(245, Math.round(value)));

/** Interpola a paleta em `t` (0..1) — sem degrau: o grão decide o tom, não a faixa. */
function ramp(palette, t) {
    const last = palette.length - 1;
    const scaled = clamp01(t) * last;
    const index = Math.min(last - 1, Math.floor(scaled));
    const fraction = scaled - index;
    const from = palette[index], to = palette[index + 1];
    return [
        from[0] + (to[0] - from[0]) * fraction,
        from[1] + (to[1] - from[1]) * fraction,
        from[2] + (to[2] - from[2]) * fraction,
    ];
}

/** Ruído de valor suave (retícula `hash2`, interpolação cúbica): o macrorrelevo. */
function valueNoise(x, y, cell, seed) {
    const gx = x / cell, gy = y / cell;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed);
    const c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed);
    const top = a + (b - a) * sx, bottom = c + (d - c) * sx;
    return top + (bottom - top) * sy;
}

/**
 * Manchas claras espalhadas numa grade com **deslocamento por célula** (nunca
 * uma malha regular): devolve a cobertura 0..1 do pixel, com 1 px de borda suave.
 * É a verruga do vermelho e o poro do azul.
 */
function scatter(u, v, { cell, density, radius, seed, limit = Infinity, centerX = 16, centerY = 16 }) {
    const gx0 = Math.floor(u / cell), gy0 = Math.floor(v / cell);
    let cover = 0;
    for (let gy = gy0 - 1; gy <= gy0 + 1; gy++) {
        for (let gx = gx0 - 1; gx <= gx0 + 1; gx++) {
            if (hash2(gx, gy, seed) >= density) continue;
            const px = (gx + 0.22 + 0.56 * hash2(gx, gy, seed + 1)) * cell;
            const py = (gy + 0.22 + 0.56 * hash2(gx, gy, seed + 2)) * cell;
            if (Math.hypot(px - centerX, py - centerY) > limit) continue;
            const r = radius[0] + (radius[1] - radius[0]) * hash2(gx, gy, seed + 3);
            cover = Math.max(cover, clamp01((r + 0.5 - Math.hypot(u - px, v - py)) / 1.0));
        }
    }
    return cover;
}

function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const finish = (color, grain) => [clampByte(color[0] + grain), clampByte(color[1] + grain), clampByte(color[2] + grain * 0.85)];

// Cada variante tem a própria fisionomia (índices 0 = vermelho, 1 = azul).
const CAP_LOOK = Object.freeze([
    Object.freeze({ seed: 6101, dome: 1.35, fibres: 22, mottle: 0.2, spots: { cell: 7, density: 0.62, radius: [0.95, 1.9] } }),
    Object.freeze({ seed: 6203, dome: 1.9, fibres: 30, mottle: 0.14, spots: { cell: 6, density: 0.5, radius: [0.65, 1.25] } }),
]);

/**
 * O chapéu **visto de cima**: a cúpula inteira num círculo no centro do tile.
 * Mais claro no meio (a cúpula alta), escuro na borda; estrias radiais finas,
 * manchas de macrorrelevo e, por cima, as verrugas (vermelho) ou os poros (azul).
 */
export function mushroomCapTopPixel(x, y, variant = 0) {
    const look = CAP_LOOK[variant] ?? CAP_LOOK[0];
    const palette = MUSHROOM_CAP_PALETTES[variant] ?? MUSHROOM_CAP_PALETTES[0];
    const u = x + 0.5, v = y + 0.5;
    const nx = (u - 16) / 16, nz = (v - 16) / 16;
    const r = Math.min(1.4, Math.hypot(nx, nz));
    const angle = Math.atan2(nz, nx);
    // Cúpula: 1 no centro, 0 na borda; a luz vem de cima e da esquerda (§5).
    let t = 0.1 + 0.8 * (1 - Math.pow(Math.min(1, r), look.dome));
    t += (-nx - nz) * 0.05;
    t += (valueNoise(u, v, 5, look.seed) - 0.5) * look.mottle * 2;
    t += Math.sin(angle * look.fibres + valueNoise(u, v, 7, look.seed + 5) * 3.2) * 0.045 * Math.min(1, r * 1.5);
    t += (hash2(x, y, look.seed + 9) - 0.5) * 0.1;
    if (r > 0.86) t -= (r - 0.86) * 1.5;      // contorno tingido da aba, nunca preto
    let color = ramp(palette, t);
    const cover = scatter(u, v, { ...look.spots, seed: look.seed + 40, limit: 14.5 });
    if (cover > 0) {
        const mark = variant === 0 ? WART_RED : PORE_BLUE;
        // A borda da verruga escurece um pouco: sombra interna, não um carimbo chapado.
        const edge = 1 - 0.1 * (1 - cover);
        color = mix(color, [mark[0] * edge, mark[1] * edge, mark[2] * edge], cover * (variant === 0 ? 0.92 : 0.82));
    }
    return finish(color, (hash2(x, y, look.seed + 17) - 0.5) * 6);
}

/**
 * O chapéu **visto de lado** (os lados de cada nível). A elevação é isotrópica
 * (a mesma densidade de pixels por bloco na horizontal e na vertical): o chapéu
 * ocupa a parte de baixo do tile e as linhas de cima repetem o tom da coroa —
 * o modelo nunca as amostra. Aba escura embaixo, coroa clara em cima, e uma
 * linha de sombra no rebordo da aba.
 */
export function mushroomCapSidePixel(x, y, variant = 0) {
    const look = CAP_LOOK[variant] ?? CAP_LOOK[0];
    const palette = MUSHROOM_CAP_PALETTES[variant] ?? MUSHROOM_CAP_PALETTES[0];
    const shape = GLOW_MUSHROOM_SHAPES[variant] ?? GLOW_MUSHROOM_SHAPES[0];
    const u = x + 0.5, v = y + 0.5;
    const pixelsPerUnit = TILE_PX / (2 * shape.caps[0].half);
    const capHeight = shape.caps.reduce((sum, layer) => sum + layer.h, 0);
    // Altura sobre a base da aba, em fração do chapéu (0 = aba, 1 = coroa).
    const height = clamp01(((TILE_PX - v) / pixelsPerUnit) / capHeight);
    let t = 0.08 + 0.82 * Math.pow(smoothstep(0, 1, height), 0.85);
    t += (valueNoise(u, v, 4, look.seed + 60) - 0.5) * look.mottle * 1.6;
    t += (hash2(x, y, look.seed + 61) - 0.5) * 0.1;
    // Rebordo da aba: a linha de baixo do chapéu, a mais escura da peça.
    t -= Math.max(0, 1 - (TILE_PX - v) / (pixelsPerUnit * 0.9)) * 0.22;
    let color = ramp(palette, t);
    // Só o chapéu real leva marca: as linhas de cima do tile não são amostradas.
    const covered = (TILE_PX - v) / pixelsPerUnit <= capHeight + 0.4;
    if (covered) {
        const cover = scatter(u, v, { ...look.spots, seed: look.seed + 70, cell: look.spots.cell + 1 });
        if (cover > 0) {
            const mark = variant === 0 ? WART_RED : PORE_BLUE;
            color = mix(color, mark, cover * (variant === 0 ? 0.85 : 0.7));
        }
    }
    return finish(color, (hash2(x, y, look.seed + 62) - 0.5) * 6);
}

/**
 * Lamelas vistas **de baixo**: a trama de estrias radiais que vai da haste à
 * borda do chapéu. As estrias convergem e se apagam no centro (onde encontram a
 * haste), que também escurece: oclusão natural sob o chapéu.
 */
export function mushroomGillsPixel(x, y) {
    const u = x + 0.5, v = y + 0.5;
    const nx = (u - 16) / 16, nz = (v - 16) / 16;
    const r = Math.hypot(nx, nz);
    const angle = Math.atan2(nz, nx);
    const sharp = smoothstep(0.08, 0.5, r);
    const blade = Math.abs(Math.sin(angle * 17 + valueNoise(u, v, 6, 6301) * 0.7));
    let t = 0.3 + 0.5 * (0.5 + (blade - 0.5) * sharp);
    t -= (1 - smoothstep(0, 0.42, r)) * 0.3;               // oclusão junto da haste
    t -= smoothstep(0.88, 1, r) * 0.18;                    // beirada sombreada
    t += (hash2(x, y, 6307) - 0.5) * 0.12;
    return finish(ramp(MUSHROOM_STEM_PALETTE, t), 0);
}

/** Lamelas de perfil: riscos verticais, mais escuras no alto (sob a aba). */
export function mushroomGillsSidePixel(x, y) {
    const u = x + 0.5, v = y + 0.5;
    const streak = valueNoise(u / 1.3, v / 22, 1, 6401);
    const blade = 0.5 + 0.5 * Math.sin(u * 2.3 + streak * 2.2);
    const lower = v / TILE_PX;                              // 0 no alto, 1 embaixo
    let t = 0.1 + 0.42 * lower + 0.3 * blade;
    t += (hash2(x, y, 6403) - 0.5) * 0.1;
    return finish(ramp(MUSHROOM_STEM_PALETTE, t), 0);
}

/**
 * A haste: fibras **longitudinais** (ruído esticado na vertical), mais escura na
 * raiz e na junção sob o chapéu. A elevação cobre da base às lamelas, então o
 * escurecimento do alto do tile é o encaixe sob o chapéu.
 */
export function mushroomStemPixel(x, y) {
    const u = x + 0.5, v = y + 0.5;
    const wobble = Math.sin(v * 0.23 + hash2(Math.floor(u / 5), 0, 6501) * 6) * 0.9;
    const fibre = valueNoise((u + wobble) / 1.7, v / 11, 1, 6503);
    const fine = valueNoise((u + wobble * 0.6) / 0.95, v / 6, 1, 6507);
    let t = 0.5 + (fibre - 0.5) * 0.95 + (fine - 0.5) * 0.4;
    const top = 1 - smoothstep(0, 0.2, v / TILE_PX);        // sob o chapéu
    const root = smoothstep(0.82, 1, v / TILE_PX);          // na raiz
    t -= top * 0.4 + root * 0.32;
    if (hash2(x, y, 6509) > 0.985) t -= 0.28;               // pontinhos escuros
    t += (hash2(x, y, 6511) - 0.5) * 0.08;
    return finish(ramp(MUSHROOM_STEM_PALETTE, t), 0);
}
