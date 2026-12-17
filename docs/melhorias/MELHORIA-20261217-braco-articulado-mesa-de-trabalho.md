---
type: melhoria
date: 2026-12-17
status: concluido
area: crafting-table
---

## Contexto

Com a câmera em primeira pessoa preservada e os itens 3D já visíveis sobre o tampo da [[crafting-table-items.js|Mesa de Trabalho]] (Parte 2 da bancada imersiva), faltava o feedback físico do personagem manipulando os nove quadrantes (`3×3`). A Parte 3 adiciona o braço direito articulado alcançando a grade a cada interação na bancada.

## O que mudou

- Refatorado [[crafting-table-arm.js]] (sem DOM nem dependências diretas de Three/estado global) para reutilizar diretamente o braço real do personagem e eliminar qualquer deformação elástica:
  - **Reúso direto do modelo real**: dirige `playerModel.rightArm` e `locomotionRig.elbows[1]` (sem malhas substitutas nem rig paralelo), preservando as texturas/roupas de [[player-outfit.js]], a iluminação voxel (`playerLighting`) e a sincronia da armadura equipada via `playerArmor.sync()`.
  - **Âncora da miniatura**: o item manipulado da grade fica acoplado em `handTipAnchor` (`crafting-hand-tip`), filho do cotovelo real; `playerHeldItem.anchor` é ocultado apenas durante o gesto ativo e restaurado ao terminar/`clear()`.
  - **Zero esticamento / zero escala dinâmica**: `measureRightArmLengths` lê `upperLen` (`5 * unit = 0.28125 m`) e `lowerLen` (`7 * unit = 0.39375 m`) diretamente dos pivôs/geometria reais; `solveTwoBoneArmIK` limita estritamente a mão em `[minReach, (upperLen + lowerLen) * 0.985]` garantindo `|elbow - shoulder| === upperLen` e `|hand - elbow| === lowerLen` (`±1e-4`), sem `NaN`; `scale.set(1, 1, 1)` fica travado em `rightArm`, `elbow` e `handTipAnchor`, orientados apenas por bases ortonormais puras sem torção nem cisalhamento.
  - **Alcance distante**: para quadrantes além de `maxReach` (`2 m`, `4 m`, `6 m`), apenas o tronco inclina suavemente para frente (`torso.rotation.x <= 0.35 rad`) deslocando o ombro rigidamente sobre a cintura (`waistY = torso.position.y`).
  - Fila limitada (máx. 5 gestos) com coalescência e aceleração (`~0.18 s` quando há fila, `~0.24–0.32 s` em gesto isolado), suporte a `fill`, `empty`, `move`, `swap`, `craft`, `open` e `close`, e ciclo de vida limpo (`clear` / `dispose` sem descartar geometrias do `playerModel`).
- Atualizado [[game.js]]:
  - `initCraftingTableArm()` passa `playerModel`, `locomotionRig.elbows[1]`, `playerArmor` e `playerHeldItem?.anchor` (removendo `hideThirdPersonRightArm`, `restoreThirdPersonRightArm` e `getCraftingArmAppearance`).
  - `updateCraftingTableArm(dt, thirdViewActive)` roda no `animate()` após `updatePlayerVoxelLight` (preservando os contratos de [[crafting-camera.test.mjs]]): em 1ª pessoa mostra apenas `rightArm` (e `chest-right-pivot` quando o peitoral está equipado), mantém `head`, `leftArm`, `chest-left-pivot` e `handScene` ocultos, e compensa agachamento em `root.position.y` mantendo `root.scale = (1, 1, 1)`. Em 3ª pessoa, o IK é resolvido no espaço local rígido de `root`.
  - Se houver troca de câmera (1ª ↔ 3ª pessoa) durante o gesto, `startedInThirdPerson` impede restaurar um snapshot de visibilidade do modo anterior.
- Mantido [[service-worker.js]] (`v80` com `./src/player/crafting-table-arm.js` em `MINIMUM_SHELL`) e recarimbado `index.html` com `npm run stamp`.
- Atualizados os testes automatizados em [[crafting-table-arm.test.mjs]] usando `createPlayerModel`, `rigLocomotion`, `createPlayerHeldItem`, `createPlayerArmor` e `createFirstPersonBody` reais.

## Arquivos afetados

- `src/player/crafting-table-arm.js`
- `src/core/game.js`
- `index.html` (gerado por `npm run stamp`)
- `tests/crafting-table-arm.test.mjs`
- `docs/melhorias/MELHORIA-20261217-braco-articulado-mesa-de-trabalho.md`

## Validação

- `npm run stamp` — importmap e versões de cache atualizados.
- `npm run check` — sintaxe e importmap validados (`502/502 arquivos ok`).
- `npm test` — suíte completa aprovada (`2177/2177`, incluindo `tests/crafting-table-arm.test.mjs`, `tests/player-model.test.mjs`, `tests/player-first-person-body.test.mjs`, `tests/crafting-table-items.test.mjs`, `tests/crafting-camera.test.mjs`, `tests/cache-versioning.test.mjs`, `tests/pwa.test.mjs` e `tests/hygiene.test.mjs`).
