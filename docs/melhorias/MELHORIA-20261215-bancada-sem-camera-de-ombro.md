---
type: melhoria
status: concluido
date: 2026-12-15
area: crafting-table
---

# Bancada em 1ª pessoa: painel compacto sem transição de câmera

## Contexto
Depois da [[MELHORIA-20261214-crafting-camera-ombro]], abrir a bancada (`CRAFTING_TABLE`) ainda
tirava a câmera dos olhos do jogador: uma transição de ~320 ms levava a vista para trás/acima
do ombro e o fechamento precisava de outra transição de volta. O resultado era movimento de
câmera indesejado, mão escondida e um retorno que dependia de estado de `leaving`.

## O que mudou
- **Câmera removida por completo**: `src/core/game.js` não atualiza nem aplica mais pose de
  câmera de bancada (`craftingCam.update`, `applyCraftingCamPose`), não força corpo visível e
  não bloqueia a 3ª pessoa. A vista segue exatamente onde o jogador interagiu, em 1ª pessoa
  (ou na 3ª pessoa escolhida por ele), com a mão normalmente renderizada.
- **Mundo ambiente preservado**: `craftingAmbient` continua ligando céu, chuva, bichos,
  partículas e fornalhas enquanto `isCraftingTableOpen() && inventoryOpen` em single-player;
  a física/input do jogador seguem bloqueados pelo inventário aberto.
- **HUD (`src/core/game-hud-input.js`)**:
  - Abrir bancada do mundo (`type === 'crafting'`) valida as coords do bloco
    (`CRAFTING_TABLE`), guarda `craftingTableStation = { x, y, z }`, liga `craftingTableOpen`,
    inicializa `lastCraftGridSnapshot` e põe as classes `crafting-table-compact-mode` e
    `crafting-table-open` no `document.body` — sem tocar em `camera.position`/`camera.rotation`.
  - Fechar limpa `craftingTableOpen`, `craftingTableStation` e as duas classes na hora (sem
    animação de `leaving`); no desktop pede o pointer lock no gesto e, se o navegador recusar
    (cooldown do Esc), volta à 1ª pessoa sem abrir o menu de pausa.
  - `isCraftingTableOpen()`, `getCraftingTableStation()`, `setCraftingGridChangeHandler()` e
    `emitCraftingGridChange()` continuam exportados para a etapa futura de itens 3D sobre o tampo.
  - Removidos `getCraftingCamera`, `openCraftingTableCamera`, `closeCraftingTableCamera`,
    `cancelCraftingTableCamera` e a linha `Bancada cam:` do F3 (e `window.dbg.craftingCamera`).
- **`src/player/crafting-camera.js`** virou só utilitários puros: `craftingTableFocus`,
  `snapshotCraftingGrid`, `craftingGridChanged`, `buildCraftingGridChange`. Controlador,
  poses e interpolação saíram.
- **`src/core/game-state.js`**: `syncPauseMenu` voltou ao caminho simples (sem o ramo
  `craftingLeaving`); `setPauseMenuShown` segue exportado para o fechamento da bancada.
- **`src/core/game-world-session.js`**: `trySleep` não cancela mais câmera (não há câmera para
  cancelar) e `onLookMove` não tem mais guarda de `leaving`.
- **CSS mantido**: `inventory.css` (layout compacto em `crafting-table-compact-mode`) e
  `styles.css` (retícula escondida em `crafting-table-open`) sem alterações.
- **Testes**: `tests/crafting-camera.test.mjs` reescrito — utilitários puros, contrato de
  integração e harness dinâmico que abre/fecha a bancada (inclusive com cooldown do Esc e
  fechamento por morte) e verifica que `craftingTableOpen`, `craftingTableStation` e as classes
  ficam ativos enquanto `camera.position`/`camera.rotation`/`look` não mudam.

## Arquivos afetados
- [[src/core/game-hud-input.js]]
- [[src/core/game.js]]
- [[src/core/game-state.js]]
- [[src/core/game-world-session.js]]
- [[src/player/crafting-camera.js]]
- [[tests/crafting-camera.test.mjs]]
- [[index.html]] (carimbo do importmap via `npm run stamp`)
- [[docs/bugs/BUG-20261215-itens-3d-bancada-visibilidade.md]] (rodada seguinte: enquadramento do olhar)

## Validação
- `npm run check`: sintaxe ok; importmap em dia (o número de arquivos cresceu com a Parte 2).
- `npm test`: suíte completa 100% verde (0 falhas).
- `node --test tests/crafting-camera.test.mjs`: 5 testes, 0 falhas.

> [!note] Atualização posterior
> O enquadramento do olhar ao abrir/fechar a bancada (tween de ~150 ms mirando o tampo,
> `pitch <= -0.48`, sem mover `camera.position`) e a correção de visibilidade dos itens 3D
> (`vertexColors`/`frustumCulled`/sync imediata) estão em
> [[BUG-20261215-itens-3d-bancada-visibilidade]] (PR #333).
