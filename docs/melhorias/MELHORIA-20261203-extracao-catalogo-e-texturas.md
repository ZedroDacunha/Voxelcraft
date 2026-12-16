---
data: 2026-12-03
status: implementado
tipo: refatoração
esfera: modularização
arquivos_principais:
  - src/world/world-catalog.js
  - src/textures/block-textures.js
  - src/textures/ore-textures.js
  - src/textures/item-textures.js
  - src/textures/texture-atlas.js
  - src/textures/crack-textures.js
  - src/core/game.js
  - service-worker.js
  - index.html
---

# Extração do catálogo e das texturas (`src/world/` e `src/textures/`)

3 de dezembro de 2026 · Refatoração para concluir a extração do catálogo de
mundo e isolar a geração procedural de texturas e ícones em `src/textures/`,
continuando o fatiamento iniciado em
[[MELHORIA-20261203-extracao-subsistemas-world]].

## Contexto

A refatoração anterior já havia fatiado `src/core/game.js` em
`src/world/` (mesher, água, iluminação, constantes, geometria). O catálogo de
mundo (blocos, itens, receitas, fornalha, cama, portas) e a arte procedural
(texturas de blocos, minérios, ferramentas, atlas) já viviam em módulos raiz
consolidados (`world-catalog.js`, `world-textures.js`, `world-mineral-textures.js`,
`world-tool-textures.js`, `world-tree-textures.js`, `world-trunk-textures.js`) —
não estavam inline em `game.js`. O objetivo aqui é consolidar esses conteúdos
em caminhos canônicos (`src/world/`, `src/textures/`), extrair a única rotina de
canvas ainda presente em `game.js` (a rachadura de mineração) e sincronizar o
pré-cache do PWA.

## O que mudou

### 1. `src/world/world-catalog.js` — conclusão do catálogo

**Facade canônica** que agrupa o catálogo e as regras de interação num único
namespace sob `src/world/`, sem duplicar nenhuma tabela. Re-exporta:

- `world-catalog.js` — `BLOCKS`, `ITEMS`, `ID`, `TILE`, `RECIPES`, `SMELT`,
  `FUEL`, `atlasUV`, `atlasUVInto`, `atlasCell`, `atlasTileRect`,
  `matchRecipe` e as constantes de atlas (definições de blocos, itens,
  opacidade/transparência, receitas).
- `world-furnace-rules.js` — regras de fornalha (`stepFurnace`, `furnaceChunk`).
- `world-bed.js` — regras da cama (`bedPart`, `bedCells`, `bedColor`, ...).
- `world-door.js` — regras das portas (`woodDoorPart`, `woodDoorType`, ...).

As assinaturas públicas não mudam: os testes `catalog.test.mjs`,
`furnace-rules.test.mjs`, `bed.test.mjs`, `interaction-rules.test.mjs` e
`survival-rules.test.mjs` continuam a importar dos módulos raiz, que continuam
funcionando. O `game.js` passou a importar o catálogo de
`src/world/world-catalog.js`.

### 2. `src/textures/` — arte procedural e atlas

Quatro módulos canônicos, também como **facades** (agrupam a arte já
externalizada, sem duplicar rotinas de desenho) e um módulo com a única
rotina de canvas extraída de `game.js`:

- **`src/textures/block-textures.js`** — texturas de blocos sólidos, terreno,
  grama, árvores/troncos e portas. Re-exporta `createTilePixelSource`,
  `stonePixel` (`world-textures.js`), `trunkBarkPixel`/`trunkEndPixel`
  (`world-trunk-textures.js`) e `BALANCED_TREE_TEXTURES`
  (`world-tree-textures.js`).
- **`src/textures/ore-textures.js`** — minérios sobre pedra (carvão, cobre,
  ferro, ouro, diamante). Re-exporta `oreMaskFor`, `createMineralOrePixel`,
  `isMineralOreTile`, `createMineralSpritePixels`, `createCoalItemSpritePixels`
  e as máscaras/classes de ícone (`world-mineral-textures.js`).
- **`src/textures/item-textures.js`** — sprites de ferramentas (picareta,
  machado, pá, espada, tesoura) e tabelas de material/classe/paleta
  (`world-tool-textures.js`). Os sprites gerais de itens (maçã, carne,
  lingotes, minérios brutos e ícones 3D de bloco) são fornecidos por
  `createTextureTools`, do atlas.
- **`src/textures/texture-atlas.js`** — montagem do atlas e renderização de
  ícones 3D de blocos no inventário. Re-exporta `createTextureTools(THREE)`
  (`world-textures.js`), que devolve `spritePixels`, `createAtlasTexture` e
  `createNoiseTexture`.
- **`src/textures/crack-textures.js`** — **extraída de `game.js`**: a geração
  do canvas da rachadura de mineração (`createCrackCanvas`), função puramente
  funcional (a `THREE`/`scene` ficam em `game.js`). A criação da `CanvasTexture`
  e do mesh permanece em `game.js`, que chama `createCrackCanvas`.

O `game.js` passou a importar `createTextureTools` de
`src/textures/texture-atlas.js` e `createCrackCanvas` de
`src/textures/crack-textures.js`. **Redução de `src/core/game.js`: 6262 → 6234
linhas (−28).**

Os ~25 testes de arte/textura (`*-texture.test.mjs`, `atlas*.test.mjs`,
`tool-art*.test.mjs`, `shears-art.test.mjs`, `block-icon.test.mjs`,
`apple-icon.test.mjs`, `art-style.test.mjs`) importam diretamente dos módulos
raiz, que não mudaram; nenhum faz leitura estática de `game.js` para essas
funções, então nenhum teste precisou ser alterado.

### 3. Sincronização PWA

O `service-worker.js` já extrai todos os arquivos do `index.html` via
`pageFilesFromHtml` (importmap). Após o re-stamp (`node
tools/stamp-importmap.mjs`), todos os módulos novos entram no pré-cache
offline com `?v=<hash>`:

- `src/world/`: `world-catalog.js`, `world-constants.js`, `world-geometry.js`,
  `world-lighting.js`, `world-mesher.js`, `world-water.js`.
- `src/textures/`: `block-textures.js`, `crack-textures.js`,
  `item-textures.js`, `ore-textures.js`, `texture-atlas.js`.

Não há caminhos antigos inexistentes; `asset-versions.js` (gerado, só cobre
PNGs de `assets/`) não precisa de alterações. Os testes `pwa.test.mjs`,
`cache-versioning.test.mjs` e `service-worker-runtime.test.mjs` validam os novos
caminhos sem falhas.

## Validação

- `node tools/check.mjs`: **304/304** arquivos com sintaxe ok, importmap carimbado
- `npm test`: **1495 testes, 0 falhas** (incluindo `pwa.test.mjs`,
  `cache-versioning.test.mjs`, `service-worker-runtime.test.mjs` e
  `hygiene.test.mjs`)

## Relação com outras melhorias

- [[MELHORIA-20261203-extracao-subsistemas-world]] — fatiamento de
  `src/core/game.js` em `src/world/` (mesher, água, iluminação)
- [[MELHORIA-20261203-modularizacao-world]] — extração inicial de
  `src/world/` (constantes e geometria pura)
- [[MELHORIA-20261203-estrutura-src]] — reestruturação que criou `src/`
