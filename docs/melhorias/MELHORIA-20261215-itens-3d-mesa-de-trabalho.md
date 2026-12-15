---
type: melhoria
status: concluido
date: 2026-12-15
area: crafting-table
---

# Itens 3D sobre o tampo da bancada de trabalho

## Contexto
A [[MELHORIA-20261215-bancada-sem-camera-de-ombro]] deixou a bancada (`CRAFTING_TABLE`) em
primeira pessoa com um painel compacto transparente, e o gancho `setCraftingGridChangeHandler`
já emitia as mudanças da grade 3×3 — mas o tampo em si continuava vazio: o jogador via a grade
na UI e nada sobre o bloco no mundo. Esta melhoria é a **Parte 2** da bancada imersiva: os
nove quadrantes da grade ganham representação 3D em cima do tampo, espelhando `craftInv.slots`
em tempo real (clique, arraste com botão direito, shift-clique, livro de receitas e consumo do
craft).

## O que mudou
- **Novo [[src/player/crafting-table-items.js]]** (fábrica de estado, sem DOM e sem importar
  Three/estado — `THREE`, `scene`, catálogo, construtores de geometria, `spritePixels`,
  materiais e o gancho de luz entram por parâmetro):
  - `createCraftingTableItemDisplay({ THREE, scene, items, blocks, buildCubeGeo, buildSpriteGeo,
    spritePixels, createTallGrassGeometry, materials, lightObject })` com grupo raiz em
    `(tableX + 0.5, tableY + 1.0, tableZ + 0.5)`, girado por `snapCraftingTableYaw`.
  - `craftingSlotLocalOffset(slotIndex, out)`: centro de cada quadrante 0..8 no espaço local
    (`row = floor(i/3)`, `col = i%3`, offsets `±4.5/16 m = ±0.28125 m`, tampo 16×16).
  - `snapCraftingTableYaw(playerX, playerZ, tableX, tableZ)`: múltiplo de 90° da direção
    jogador→mesa, para a coluna 0..2 (esq→dir) e a linha 0..2 (fundo→frente) casarem com a
    grade da UI.
  - **Blocos** (`itemRenderMode === 'cube'`/`block.tiles`): `buildCubeGeo(block.tiles, 0.165)`
    (ou `createTallGrassGeometry` escalada para blocos `instanced`), apoiados em y=0 com o centro
    da base em `0.0825 + 0.002`; pilhas de 1/2..15/16+ contagens viram 1/2/3 camadas.
  - **Itens/ferramentas** (`item.sprite`): `spritePixels(item.sprite.kind, item.sprite.mat)` +
    `buildSpriteGeo(pixels, 0.015, 0.015)`, deitados (`rotation.x = -Math.PI/2`) com diagonal
    orgânica própria por quadrante e até 3 camadas quando `count > 1`.
  - Cache de `BufferGeometry` por item (`blk:<id>` / `spr:<id>`); materiais recebidos
    (`solid`, `cutout`, `liquid`, `tallGrass`, `sprite`) **clonados dentro do display** e
    iluminados por `lightObject(root, tableX + 0.5, tableY + 1.15, tableZ + 0.5)` — os materiais
    globais do mundo ficam intocados.
  - Pop-in de ~110 ms (escala 0.35→1.0, ease-out cúbico) ao preencher ou alterar um quadrante.
  - `getSlotWorldPosition(slotIndex, out)` (centro do quadrante no mundo, já com giro do tampo)
    — insumo do braço articulado da Parte 3.
  - `clear()` (esvazia e sai da cena sem descartar caches) e `dispose()` (descarta geometrias
    cacheadas e materiais clonados, sem vazamentos).
- **[[src/core/game-hud-input.js]]**: abrir a bancada (`type === 'crafting'`) inicializa
  `lastCraftGridSnapshot` e emite `{ action: 'open', station, slots, changes: [] }`;
  `renderInventory()` compara o snapshot com `lastCraftGridSnapshot` e, a cada alteração da
  grade, emite `{ ...change, station, changes: [change] }` (os campos do diff — `action`,
  `toSlot`, `fromSlot`, `itemId`, `craftN`, `result` — seguem no topo do payload, como antes);
  o fechamento (`closeCraftingTablePanel`, usado por `closeInventory` e por `die`) emite
  `{ action: 'close', station: null, slots: Array(9).fill(null), changes: [] }` **antes** de
  limpar `craftingTableOpen`/`craftingTableStation`.
- **[[src/core/game.js]]**: instancia `createCraftingTableItemDisplay` (com
  `textureTools.spritePixels` do estado, `world.material`/`world.itemCutoutMaterial`/
  `world.water.material`/`tallGrassMaterial`/`spriteMaterial` e `lightWorldObject`) em
  `initGameplayAssets` e conecta `setCraftingGridChangeHandler(handleCraftingGridChange)`; em
  `animate()`, `updateCraftingTableItems(dt)` sincroniza a grade (`craftInv.slots`) enquanto
  `isCraftingTableOpen() && inventoryOpen` e faz `clear()` imediato se a bancada fechar ou o
  bloco no mundo deixar de ser `CRAFTING_TABLE`.
- **[[src/core/game-state.js]]**: expõe `textureTools` (o `createTextureTools(THREE)`) para o
  orquestrador usar `spritePixels` sem duplicar a fábrica.
- **[[service-worker.js]]**: `./src/player/crafting-table-items.js` entra no `MINIMUM_SHELL`
  (precache offline) e `CACHE_VERSION` sobe para `v75`.
- **[[index.html]]**: carimbo do importmap via `npm run stamp`.
- **Testes**: novo [[tests/crafting-table-items.test.mjs]] (offsets 0..8 simétricos e dentro do
  tampo, yaw nos quatro cardeais, `setStation`, `syncSlots`, empilhamento por contagem, ramo
  `instanced`, pop-in, `getSlotWorldPosition`, `clear`/`dispose`, isolamento dos materiais
  globais e ausência de vazamentos); [[tests/crafting-camera.test.mjs]] atualizado para o novo
  contrato (evento `open`, payload com `station`/`slots`/`changes` e evento `close`).

## Arquivos afetados
- [[src/player/crafting-table-items.js]]
- [[src/core/game-hud-input.js]]
- [[src/core/game.js]]
- [[src/core/game-state.js]]
- [[service-worker.js]]
- [[index.html]]
- [[tests/crafting-table-items.test.mjs]]
- [[tests/crafting-camera.test.mjs]]
- [[docs/melhorias/MELHORIA-20261215-itens-3d-mesa-de-trabalho.md]]
- [[docs/bugs/BUG-20261215-itens-3d-bancada-visibilidade.md]] (rodada seguinte: visibilidade)

## Validação
- `npm run stamp`: `index.html` carimbado.
- `npm run check`: sintaxe ok; importmap e versões em dia.
- `npm test`: suíte completa 100% verde (0 falhas).
- `node --test tests/crafting-table-items.test.mjs`: 10 testes na entrega original (hoje 12, ver
  [[BUG-20261215-itens-3d-bancada-visibilidade]]).
- `node --test tests/crafting-camera.test.mjs`: 5 testes, 0 falhas.

> [!warning] Correção seguinte (PR #333)
> Na primeira rodada os itens ainda não apareciam no jogo: faltava enquadrar o olhar no tampo,
> `vertexColors` estava ligado em material clonado sem atributo `color` (folhas/vidro pretos) e
> faltava sync imediata na init. Tudo isso, com testes e medições, está em
> [[BUG-20261215-itens-3d-bancada-visibilidade]]. `CACHE_VERSION` hoje é `v76`.

Validação manual visual recomendada (não executada neste ambiente): abrir a bancada no mundo,
confirmar os itens nos nove quadrantes do tampo na orientação certa para o lado de onde o
jogador abriu, empilhar 2+ e 16+ itens para ver as camadas, trocar a grade e observar o
pop-in, e fechar a bancada para ver o tampo esvaziar sem sobrar nada na cena.
