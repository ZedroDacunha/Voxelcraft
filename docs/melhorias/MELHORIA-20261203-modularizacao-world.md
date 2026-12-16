---
data: 2026-12-03
status: implementado
tipo: refatoração
esfera: modularização e higiene
arquivos_principais:
  - src/world/world-constants.js
  - src/world/world-geometry.js
  - src/menu/menu-music.js
  - src/core/game.js
  - service-worker.js
  - tests/helpers/chunk-mesh-fixture.mjs
  - tests/helpers/world-fixture.mjs
---

# Modularização do mundo e ajuste fino de higiene

3 de dezembro de 2026 · Refatoração para concluir ajustes residuais da
reestruturação anterior ([[MELHORIA-20261203-estrutura-src]]) e iniciar o
fatiamento modular de `src/core/game.js` (~302 KB).

## Contexto

A reestruturação anterior ([[MELHORIA-20261203-estrutura-src]]) moveu 42
módulos da raiz para `src/`, deixando a raiz com apenas os arquivos de
configuração e os 121 módulos `world-*.js`. Ainda restavam dois ajustes
residuais: o `menu-music.js` permanecia na raiz, e o `game.js` continuava
contendo tabelas de dados e funções puras do mundo que poderiam ser extraídas
para módulos dedicados — o primeiro passo do fatiamento modular do núcleo.

## O que mudou

### 1. Ajuste fino de higiene

**`menu-music.js` movido para `src/menu/menu-music.js`** — o último módulo
não-`world-*` que ainda restava na raiz. Atualizadas as referências:

- `world-menu.js` (importa `./src/menu/menu-music.js`)
- `tests/menu-music.test.mjs` (importa `../src/menu/menu-music.js`)
- `index.html` (importmap regenerado)
- `src/menu/menu-music.js` — o caminho do asset `assets/music/menu.mp3` foi
  ajustado de `./assets/...` para `../../assets/...`, pois o `import.meta.url`
  agora resolve a partir de `src/menu/`.

**Auditoria dos 8 arquivos proposta/preview em `src/player/`** — os 7
`player-outfit-proposta-*.js` e o `player-outfit-tecido-textura-preview.js`
foram auditados. Todos são importados pelo jogo:

- `player-outfit.js` importa as 7 propostas (`previewTunic`, `previewSleeves`,
  `previewVCollar`, `previewBelt`, `addGarmentDetails`, `previewTrousers`,
  `previewBoots`)
- `armor-builder.js` e as propostas importam `pixelFabric`/`fabricBox` do
  tecido-preview

Nenhum é referenciado por `tools/` ou `tests/`. **Todos permanecem em
`src/player/`** — nenhum a mover ou remover.

### 2. Extração do subsistema de mundo (`src/world/`)

Duas categorias de código puramente funcional foram extraídas de
`src/core/game.js` para módulos dedicados, **sem alteração de comportamento**:

**`src/world/world-constants.js`** — tabelas de dados imutáveis:

- Física do jogador (`GRAVITY`, `JUMP_SPEED`, `WALK_SPEED`, `SPRINT_SPEED`,
  `CROUCH_SPEED`, `PLAYER_RADIUS`, `H_STAND`, `H_CROUCH`, `EYE_STAND`,
  `EYE_CROUCH`, `WATER_LEVEL`)
- Regras de sobrevivência (`SPRINT_MIN_HUNGER`, `INVULN_TIME`)
- Ciclo dia/noite (`DAY_LENGTH`)
- Terrain e biomas (`BIOME`, `TREE_CHANCE_FOREST`, `TREE_CHANCE_PLAINS`)
- Renderização (`ACTIVE_FURNACE_LIGHT`, `BLOCK_LIGHT_GAIN`, `BLOCK_LIGHT_MAX`,
  `SKY_COLOR`, `FRAME_BUDGET_MS`)

**`src/world/world-geometry.js`** — funções puras de geometria:

- `TORCH_PARTS`, `NO_SHAPES`, `NO_ORIENTATION` (tabelas de dados)
- `doorPartShape(type, facing)` — descreve a forma geométrica de uma parte de
  porta de madeira
- `variantTile(tile, wx, y, wz)` — escolhe a variante de textura por hash das
  coordenadas do mundo

O `game.js` agora importa essas constantes e funções, mantendo o mesmo
comportamento. O `TERRAIN_CONFIG` permanece em `game.js` pois combina valores
importados com `CHUNK_SIZE`, `WORLD_HEIGHT` e `ID` locais.

**`service-worker.js`** — os novos arquivos `src/world/*.js` são extraídos
automaticamente do importmap via `pageFilesFromHtml`, então o cache offline
já cobre os módulos novos sem ajuste manual.

**Testes** — `tests/helpers/chunk-mesh-fixture.mjs` foi atualizado para
importar `TORCH_PARTS`, `doorPartShape`, `variantTile`, `NO_SHAPES`,
`NO_ORIENTATION`, `BIOME`, `TREE_CHANCE_FOREST`, `TREE_CHANCE_PLAINS`,
`ACTIVE_FURNACE_LIGHT`, `BLOCK_LIGHT_GAIN` e `BLOCK_LIGHT_MAX` dos novos
módulos, e ajustar os marcadores de `section()` para a nova estrutura do
`game.js`.

## Validação

- `node tools/check.mjs`: **304/304** arquivos com sintaxe ok, importmap carimbado
- `npm test`: **1495 testes, 0 falhas**

## Relação com outras melhorias

- [[MELHORIA-20261203-estrutura-src]] — reestruturação que moveu os módulos
  para `src/` e criou o `src/menu/`, `src/inventory/`, `src/player/`
- [[MELHORIA-20261203-higiene-e-reestruturacao]] — unificação das armaduras,
  que criou `src/player/armor/`
- [[MELHORIA-20261202-faixas-da-tocha]] — faixas de áudio, cujo
  `menu-music.js` foi movido nesta refatoração
