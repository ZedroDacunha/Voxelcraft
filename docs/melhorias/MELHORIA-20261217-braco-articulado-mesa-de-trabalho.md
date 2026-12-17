---
type: melhoria
date: 2026-12-17
status: concluido
area: crafting-table
---

## Contexto

Com a câmera em primeira pessoa preservada e os itens 3D já visíveis sobre o tampo da [[crafting-table-items.js|Mesa de Trabalho]] (Parte 2 da bancada imersiva), faltava o feedback físico do personagem manipulando os nove quadrantes (`3×3`). A Parte 3 adiciona o braço direito articulado alcançando a grade a cada interação na bancada.

## O que mudou

- Criado [[crafting-table-arm.js]] (sem DOM nem dependências diretas de Three/estado global):
  - Solucionador puro de cinemática inversa de dois ossos `solveTwoBoneArmIK({ shoulder, target, upperLen, lowerLen, poleHint })` com *clamp* suave (`<= (upperLen + lowerLen) * 0.985` e mínimo seguro), evitando `NaN` ou dobras invertidas.
  - Função `sampleArmArc(from, to, t, arcHeight, out)` com *ease-in-out* cúbico e arco parabólico positivo em `Y` para não atravessar blocos apoiados no tampo.
  - Factory `createCraftingTableArm(...)` com hierarquia em espaço de mundo (`upperArm`, `forearm`, `handTipAnchor`), manga/pele alinhadas ao [[player-model.js]], ombreira opcional para o peitoral equipado ([[player-armor.js]]), iluminação voxel via `lightObject`, fila limitada (máx. 5 gestos) com coalescência e aceleração (`~0.18 s` quando há fila, `~0.24–0.32 s` em gesto isolado), suporte a `fill`, `empty`, `move`, `swap`, `craft`, `open` e `close`, e ciclo de vida limpo (`clear` / `dispose`).
- Integrado em [[game.js]]:
  - Inicialização preguiçosa `initCraftingTableArm()` espelhando `initCraftingTableItems()`, usando `craftingTableItems.getSlotWorldPosition` e miniaturas isoladas.
  - `handleCraftingGridChange(change)` mantém a sincronização de [[crafting-table-items.js]] intacta e encaminha o evento ao braço.
  - `updateCraftingTableArm(dt, thirdViewActive)` roda no `animate()` após `updatePlayerBody`: suprime `handScene` em 1ª pessoa enquanto `craftingTableArm.isActive()` está ativo e, em 3ª pessoa, usa a âncora real do ombro direito ocultando temporariamente `playerModel.rightArm` / `chest-right-pivot` para evitar braços duplicados.
- Atualizado [[service-worker.js]] (`MINIMUM_SHELL` com `./src/player/crafting-table-arm.js` e `CACHE_VERSION` incrementada para `v80`) e recarimbado `index.html` com `npm run stamp`.
- Criados testes automatizados em [[crafting-table-arm.test.mjs]].

## Arquivos afetados

- `src/player/crafting-table-arm.js` (novo)
- `src/core/game.js`
- `service-worker.js`
- `index.html` (gerado por `npm run stamp`)
- `tests/crafting-table-arm.test.mjs` (novo)
- `docs/melhorias/MELHORIA-20261217-braco-articulado-mesa-de-trabalho.md` (novo)

## Validação

- `npm run stamp` — importmap e versões de cache atualizados.
- `npm run check` — sintaxe e importmap validados.
- `npm test` — suíte completa aprovada (incluindo `tests/crafting-table-arm.test.mjs`, `tests/crafting-table-items.test.mjs`, `tests/crafting-camera.test.mjs`, `tests/cache-versioning.test.mjs`, `tests/pwa.test.mjs` e `tests/hygiene.test.mjs`).
