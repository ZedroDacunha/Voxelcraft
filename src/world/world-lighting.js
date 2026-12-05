// Propagação de luz solar: a reconstrução da coluna de sky light de um chunk.
// Função puramente funcional — opera apenas no `chunk` e nas tabelas de
// catálogo; não toca no estado do jogo e não cria dependência circular com
// `game.js`.
//
// Extraída de `src/core/game.js` para o fatiamento do subsistema de iluminação
// (`src/world/`). O comportamento não muda: a mesma coluna, a mesma atenuação.

/**
 * Reconstrói a coluna de sky light de um chunk a partir de cima (céu) para
 * baixo. O valor inicial é 15 (luz total); cada bloco oprimível (folha, água)
 * reduz a luz em 1; cada bloco sólido zera a coluna.
 *
 * `chunk` precisa de `data`, `skyLight` e `lightChanged`. As tabelas
 * `BLOCKS`, `ID`, `WORLD_HEIGHT` e a função `idx` entram por parâmetro.
 */
export function rebuildSkyLightColumn(chunk, lx, lz, deps) {
    const { WORLD_HEIGHT, ID, BLOCKS, idx, WaterSystem } = deps;
    let light = 15;
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
        const i = idx(lx, y, lz);
        const type = chunk.data[i];
        let value = 0;
        if (type === 0 || BLOCKS[type]?.render === 'torch') value = light;
        else if (type === ID.LEAVES || WaterSystem.isBlock(type)) {
            value = light;
            light = Math.max(0, light - 1);
        } else if (BLOCKS[type]?.solid !== false) {
            light = 0;
        }
        if (chunk.skyLight[i] !== value) {
            chunk.skyLight[i] = value;
            chunk.lightChanged = true;
        }
    }
}

/** Interpola os canais em torno dos centros de oito voxels, sem misturá-los.
 * Células ausentes não são consideradas iluminadas artificialmente. */
export function sampleVoxelLight(x, y, z, read, out = { sky: 0, block: 0 }) {
    const bx = Math.floor(x - 0.5), by = Math.floor(y - 0.5), bz = Math.floor(z - 0.5);
    const tx = x - 0.5 - bx, ty = y - 0.5 - by, tz = z - 0.5 - bz;
    let sky = 0, block = 0, weight = 0;
    for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? tx : 1-tx) * (dy ? ty : 1-ty) * (dz ? tz : 1-tz);
        if (w === 0) continue;
        const cell = read(bx+dx, by+dy, bz+dz);
        if (!cell) continue;
        sky += w * cell.sky;
        block += w * cell.block;
        weight += w;
    }
    out.sky = weight ? sky / (15*weight) : 0;
    out.block = weight ? block / (15*weight) : 0;
    return out;
}

/** Média de quatro amostras; duas paredes fecham a diagonal. */
export function averageCornerLight(center, sideA, sideB, diagonal, opaqueA, opaqueB) {
    return (center + sideA + sideB + (opaqueA && opaqueB ? 0 : diagonal)) / 60;
}
