---
data: 2026-12-03
status: implementado
tipo: refatoração
esfera: modularização
arquivos_principais:
  - src/world/world-mesher.js
  - src/world/world-water.js
  - src/world/world-lighting.js
  - src/core/game.js
  - service-worker.js
  - tests/bed-hand.test.mjs
  - tests/helpers/chunk-mesh-fixture.mjs
---

# Extração dos subsistemas de mundo (`src/world/`)

3 de dezembro de 2026 · Refatoração para aprofundar o fatiamento modular de
`src/core/game.js` (~301 KB) em subsistemas coesos de `src/world/`, continuando
o trabalho iniciado em [[MELHORIA-20261203-modularizacao-world]].

## Contexto

A refatoração anterior ([[MELHORIA-20261203-modularizacao-world]]) extraiu
constantes e funções de geometria pura (`world-constants.js`,
`world-geometry.js`). O `src/core/game.js`, porém, ainda concentrava construtores
de malha, helpers de imersão em água e a reconstrução da coluna de luz solar —
subsistemas com identidade própria, puramente funcionais, que podiam sair do
núcleo sem alterar o comportamento do jogo.

## O que mudou

### 1. Subsistemas extraídos para `src/world/`

Três módulos novos, todos **funcionalmente puros** (dependências e `THREE`
entram por parâmetro, sem dependência circular com `game.js`):

**`src/world/world-mesher.js`** — construtores de geometria:
- `createMesher(THREE, deps)` — factory que devolve `createTorchFlameTexture`,
  `buildTorchFlameGeometry`, `buildHeldTorchFlameGeometry`, `buildCubeGeo`,
  `buildSpriteGeo` e `buildHeldBedGeo`.
- Extraído de `game.js`: as funções de tocha (textura da chama, geometria da
  chama no chunk e da tocha na mão) e os construtores de caixa de bloco, sprite
  de item e cama na mão. A aparência da malha não muda — o mesmo canto, a
  mesma UV.

**`src/world/world-water.js`** — imersão em água:
- `waterImmersionAt(world, x, y, z, halfHeight, WaterSystem)` — fração do corpo
  dentro da água, derivada da altura da superfície de `WaterSystem`. A função
  recebe `WaterSystem` por parâmetro para não depender do estado do jogo.

**`src/world/world-lighting.js`** — luz solar:
- `rebuildSkyLightColumn(chunk, lx, lz, deps)` — reconstrói a coluna de sky
  light de um chunk de cima para baixo. O método `World.rebuildSkyLightColumn`
  delega a esta função puramente funcional.

O `game.js` importa e desempenha esses módulos via `const mesher =
createMesher(...)` e imports diretos. A redução total de `src/core/game.js` foi
de **6384 → 6262 linhas (−122)**.

### 2. Catálogo de mundo (`world-catalog.js`)

O task prevê `src/world/world-catalog.js` (blocos, itens, receitas, fornalha,
cama, portas, opacidade). **Não foi criado**: essas definições já vivem em
módulos raiz consolidados e importados por 86+ arquivos — `world-catalog.js`
(blocos/itens/receitas/opacidade), `world-furnace-rules.js` (fornalha),
`world-bed.js` (cama) e `world-door.js` (portas). Nenhuma dessas definições
está inline em `game.js`, então não há conteúdo a extrair; duplicar o catálogo
criaria dois lugares com a mesma tabela. A decisão é documentada aqui e não
afeta o fatiamento.

### 3. Sincronização PWA

Os novos arquivos `src/world/*.js` são extraídos automaticamente do importmap
via `pageFilesFromHtml` (`service-worker.js`), que lê a lista de arquivos do
próprio `index.html`. Após o re-stamp do importmap (`node
tools/stamp-importmap.mjs`), os cinco módulos de `src/world/`
(`world-constants.js`, `world-geometry.js`, `world-lighting.js`,
`world-mesher.js`, `world-water.js`) já aparecem com `?v=<hash>` e entram no
cache offline, sem caminhos obsoletos. Nada manual a fazer em `service-worker.js`
ou `asset-versions.js`.

### 4. Limpeza das propostas (`src/player/`)

Auditoria dos 8 arquivos `player-outfit-proposta-*.js` e
`player-outfit-tecido-textura-preview.js`: **todos são importados pelo jogo** —
`src/player/player-outfit.js` importa as 7 propostas (`previewTunic`,
`previewSleeves`, `previewVCollar`, `previewBelt`, `addGarmentDetails`,
`previewTrousers`, `previewBoots`) e `src/player/armor/armor-builder.js` importa
`pixelFabric`/`fabricBox` do tecido-preview. Nenhum é referenciado por
`tools/`. **Permanecem em `src/player/`** — nenhum a mover, nenhum a remover.

### 5. Testes ajustados

Dois testes faziam leitura estática de `src/core/game.js` buscando código que
foi movido; foram atualizados para o novo módulo, como prevê o task:
- `tests/bed-hand.test.mjs` — agora verifica `function buildHeldBedGeo` em
  `src/world/world-mesher.js` e que `game.js` o desempenha.
- `tests/helpers/chunk-mesh-fixture.mjs` — instancia o `createMesher` do novo
  módulo e fornece `buildTorchFlameGeometry` via bindings; o marcador de
  `section()` mudou de `function createTorchFlameTexture` para `const
  worldClouds` (função removida de `game.js`).

## Validação

- `node tools/check.mjs`: **304/304** arquivos com sintaxe ok, importmap carimbado
- `npm test`: **1495 testes, 0 falhas** (incluindo `pwa.test.mjs`,
  `cache-versioning.test.mjs`, `service-worker-runtime.test.mjs` e
  `hygiene.test.mjs`)

## Relação com outras melhorias

- [[MELHORIA-20261203-modularizacao-world]] — extração inicial de
  `src/world/` (constantes e geometria pura)
- [[MELHORIA-20261203-estrutura-src]] — reestruturação que criou `src/`
- [[MELHORIA-20261203-higiene-e-reestruturacao]] — unificação das armaduras
