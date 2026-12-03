// Helpers de imersão em água: a fração do corpo dentro da água, derivada da
// altura da superfície calculada pelos métodos puros da classe `WaterSystem`
// (que mora em `world-water.js`, na raiz). Função puramente funcional — o
// `world` e a própria `WaterSystem` entram por parâmetro, sem dependência do
// estado do jogo e sem dependência circular com `game.js`.
//
// Extraída de `src/core/game.js` para o fatiamento do subsistema de água
// (`src/world/`). O comportamento não muda: a mesma superfície, a mesma fração.

/**
 * Fração da imersão do corpo (0 a 1) na água em `(x, y, z)`. O corpo tem
 * altura `halfHeight * 2`; o ponto de referência é o centro do corpo.
 *
 * `world` é o objeto de mundo (só precisa de `getBlock`); `WaterSystem` é a
 * classe da raiz cujos métodos `isBlock` e `surfaceAt` fazem a conta.
 */
export function waterImmersionAt(world, x, y, z, halfHeight, WaterSystem) {
    const bx = Math.floor(x), by = Math.floor(y - halfHeight + 0.001), bz = Math.floor(z);
    const type = world.getBlock(bx, by, bz);
    if (!WaterSystem.isBlock(type)) return 0;
    const surface = by + WaterSystem.surfaceAt((ix, iy, iz) => world.getBlock(ix, iy, iz), x, by, z);
    return Math.max(0, Math.min(1, (surface - (y - halfHeight)) / (halfHeight * 2)));
}
