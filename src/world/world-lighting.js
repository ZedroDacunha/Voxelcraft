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
        if (type === 0) value = light;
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
