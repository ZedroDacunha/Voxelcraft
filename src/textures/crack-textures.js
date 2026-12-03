// Textura procedural da rachadura de mineração: desenha, em canvas, as
// ramificações de uma rachadura em estações progressivas. Função puramente
// funcional — a THREE não entra (o canvas é puro); a volta do `THREE` para
// montar a `CanvasTexture` é deixada ao chamador (`game.js`), que tem o
// `scene` e o estado do jogo.
//
// Extraída de `src/core/game.js` para o fatiamento da geração procedural de
// texturas (`src/textures/`). O padrão visual não muda: as mesmas 7
// ramificações, as mesmas células, a mesma progressão por estação.

import { mulberry32 } from '../../world-math.js';

/**
 * Gera o canvas da textura de rachadura e as células que a compõem.
 *
 * `deps` carrega `TILE_PX` (tamanho do tile em px) e `CRACK_STAGES` (quantas
 * estações de progressão). O canvas tem largura `CRACK_STAGES * TILE_PX` e
 * altura `TILE_PX` — cada estação ocupa uma faixa vertical do tile.
 *
 * Devolve `{ canvas, cellSize, grid, cells }`, onde `cells` são as coordenadas
 * `[cx, cy]` (em células) pintadas, em ordem.
 */
export function createCrackCanvas(deps) {
    const { TILE_PX, CRACK_STAGES } = deps;
    const cell = 2, grid = TILE_PX / cell;
    const rnd = mulberry32(77);
    const branches = [];
    for (let b = 0; b < 7; b++) {
        let fx = grid / 2, fy = grid / 2;
        let a = (b / 7) * Math.PI * 2 + rnd() * 0.6;
        const path = [];
        for (let k = 0; k < 12; k++) {
            fx += Math.cos(a); fy += Math.sin(a);
            a += (rnd() - 0.5) * 0.9;
            path.push([Math.round(fx), Math.round(fy)]);
        }
        branches.push(path);
    }
    const cells = [], seen = new Set();
    for (let k = 0; k < 12; k++) {
        for (const path of branches) {
            const [cx, cy] = path[k];
            const key = cx + ',' + cy;
            if (cx < 0 || cy < 0 || cx >= grid || cy >= grid || seen.has(key)) continue;
            seen.add(key);
            cells.push([cx, cy]);
        }
    }
    const canvas = document.createElement('canvas');
    canvas.width = CRACK_STAGES * TILE_PX;
    canvas.height = TILE_PX;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    for (let st = 0; st < CRACK_STAGES; st++) {
        const n = Math.ceil(cells.length * (st + 1) / CRACK_STAGES);
        for (let k = 0; k < n; k++) ctx.fillRect(st * TILE_PX + cells[k][0] * cell, cells[k][1] * cell, cell, cell);
    }
    return { canvas, cellSize: cell, grid, cells };
}
