---
data: 2026-12-08
status: implementado
tipo: geração procedural e arte
esfera: mundo
arquivos_principais:
  - src/world/world-cave-features.js
  - src/world/world-cave-features-render.js
  - world-catalog.js
  - world-textures.js
  - world-block-materials.js
  - world-terrain.js
  - world-terrain-worker.js
  - src/core/game.js
  - tools/cavernas-preview.html
  - service-worker.js
  - tests/cave-features.test.mjs
---

# Formações de pedra e cogumelos luminosos nas cavernas

8 de dezembro de 2026 · Etapa 1 da atmosfera subterrânea: estalactites,
estalagmites e aglomerados de cogumelos que brilham no escuro.

## Contexto

As cavernas passaram a existir de verdade em [[MELHORIA-20261208-cavernas-naturais]]
(galerias 3D e câmaras elipsoidais) e ficaram limpas de ilhas flutuantes em
[[BUG-20261208-ilha-borda-chunk-cavernas]]. O que sobrou foi um vazio estético:
paredes nuas, piso liso e escuridão uniforme. Uma câmara de 8 blocos de
pé-direito lê como um salão de concreto, não como uma caverna — e, sem nenhum
ponto de luz além da tocha do jogador, não existe motivo para olhar para longe.

O contrato que esta etapa tinha de respeitar já estava dado pelo capim alto
([[world-tall-grass.js]]): decoração instanciada com um draw call por tipo de
malha, luz empacotada no `instanceColor` e módulo de regras puro, testável fora
do navegador. A luz de bloco vem exclusivamente de `BLOCKS[type].light`
([[world-lighting.js]]), então um bloco luminoso novo não exige nenhum ponto de
luz extra na cena.

## O que mudou

### Módulo puro de decoração — `src/world/world-cave-features.js`

Sem DOM, sem THREE, sem `Math.random()`: só `hash2` de [[world-math.js]] e as
tabelas de [[world-catalog.js]]. É o mesmo arquivo que o worker de terreno
serializa, então main thread e worker não podem divergir.

| Regra | Valor | Por quê |
| --- | --- | --- |
| `minHeadroom` | 5 blocos | formação só nasce em câmara/salão de verdade |
| `minClearance` | 3 blocos | sobra vão para andar e pular depois das pontas |
| `spireHeights` | 0,38 · 0,62 · 0,86 | curta, média e alongada |
| `spireDensity` | 0,30 | fração das colunas elegíveis que ganha espinha |
| `mushroomDensity` | 0,04 | âncoras de aglomerado por coluna |
| `mushroomMaxY` | 28 | camadas médias e profundas, nunca a superfície |
| `mushroomClusterMax` | 3 | aglomerado de 1 a 3 cogumelos |
| `lightLevel` | 6 | tocha é 14, lanterna de mofim é 13 |

- **Espinhas**: a corrida de ar da coluna precisa ter piso **e** teto de pedra.
  A estalagmite ocupa a célula do piso, a estalactite a do teto, e cada uma só é
  escrita se o vão que sobra entre as duas pontas (descontado o comprimento real
  de cada variação) continuar `>= 3`. Nada é escrito em `y <= 2`.
- **Cogumelos**: piso de pedra, `y <= 28` e `columnHasNoSkylight` — há um bloco
  sólido entre a célula e a superfície, que é exatamente o que zera a coluna em
  `rebuildSkyLightColumn`. O aglomerado nasce de uma **âncora** decidida só pelas
  coordenadas de mundo (hash mínimo da vizinhança 3×3), então a mesma moita
  aparece igual em qualquer ordem de geração e nunca invade o chunk vizinho.
- **Geometria em caixas puras**: `caveSpireBoxes()` devolve quatro degraus
  afilados em dezesseis-avos (base larga → ponta fina), com o `ENCAIXE` de 0,5/16
  herdado das peças da cama ([[world-bed.js]]); `glowMushroomBoxes(variant)`
  devolve haste fina e clara + chapéu em três degraus arredondados.

### Catálogo, texturas e sons

- `ID.STALACTITE = 148`, `ID.STALAGMITE = 149`, `ID.GLOW_MUSHROOM = 150`;
  `TILE.GLOW_MUSHROOM_CAP = 47`, `..._CAP_AMBER = 48`, `..._STEM = 49`;
  `CAVE_MUSHROOM_LIGHT = 6` exportado de [[world-catalog.js]].
- Os três blocos são `render: 'instanced'`, `solid: false`, `opaque: false`: o
  mesher os pula, a luz do céu os atravessa e eles não fazem sombra de canto
  (`isAirLikeVegetation` e `voxelOcclusionWeight` já tratavam o caso).
- Espinhas: `hardness 1.2`, `tool: 'pickaxe'`, `drop: null` — quebram com a
  picareta **ou à mão**, com partícula e som de pedra, e só liberam o espaço.
- Cogumelo: `hardness 0.1`, `drop: ID.GLOW_MUSHROOM`, `light: 6`. O item é
  declarado à mão (não `collectible`) porque o ícone é o **modelo**, não um cubo
  — o mesmo arranjo da porta e da cama.
- [[world-textures.js]]: os três tiles novos saem de `glowMushroomCapPixel` e
  `glowMushroomStemPixel`. O turquesa vem do ciano-gelo do diamante e o âmbar do
  amarelo quente do ouro ([[GUIA-DE-ARTE.md]] §14.3); o brilho do domo é
  deslocado para cima e para a esquerda (§5), as lamelas aparecem como estrias na
  metade de baixo e nenhum canal estoura (§13.2). O ícone do item usa
  `createModelIconPixels` com as mesmas caixas do mundo: ícone e decoração não
  têm como divergir.
- [[world-block-materials.js]]: espinhas em `stone`, cogumelo em `grass` — passo,
  quebra e colocação já saem com o som certo.

### Render instanciada

`src/world/world-cave-features-render.js` (lado de render, separado do módulo
puro) constrói as geometrias a partir das caixas e descarta as faces de baixo
encobertas — sem isso a base de cada degrau ficaria coplanar com a pedra e
piscaria. Estalactite e estalagmite **compartilham a mesma malha**: a primeira é
a segunda girada 180° em X e pendurada em `y + 1`. O comprimento entra como
escala em Y, então as três variações não custam geometria nem material.

- `createCaveFeatureAssets(THREE, atlas, { mushroomLight })` devolve uma
  geometria de espinha + uma por cor de cogumelo, todas no atlas do terreno.
- `configureCaveFeatureLighting` usa o contrato do capim: `instanceColor.r` =
  céu/15, `.g` = luz de bloco/15. A rocha quase some no breu
  (`0,12 + 0,88 · céu`), a tocha aquece via `voxelWarmLight`
  ([[world-lighting-effects.js]]) e o cogumelo soma `uCaveGlow = 6/15` — brilha
  sozinho sem virar um buraco branco na tela.
- [[src/core/game.js]]: `World.refreshChunkDecorations` ganhou um ramo de
  decoração ao lado do capim, com `addCaveFeatureInstance` (lotes
  `cave-spire@bx,bz` e `cave-mushroom-{variante}@bx,bz` no
  [[world-instanced-manager.js]], swap-and-pop na quebra) e
  `caveFeatureSupported` (minerou a pedra que segurava, a formação vai junto —
  o mesmo critério que o capim usa para se remover). O contador
  `chunk.caveFeatureCount` mantém a varredura pulada em chunk sem decoração.

### Replantio

`canPlantGlowMushroom({ support, skyLight, below }, ID)` é a regra pura: apoio de
pedra, terra, grama, pedregulho ou cascalho, célula livre e `skyLight === 0`. O
`useHeldItem` do jogo a consulta antes de colocar, e avisa
"O cogumelo precisa de pedra ou terra, no escuro" quando ela falha — o cogumelo é
criatura de caverna e não vira enfeite de jardim.

### Sincronia, saves e preview

- [[world-terrain.js]] chama `generateCaveFeatures(chunk, this, heights)` no fim
  do `fill()`, depois de escavar e podar; [[world-terrain-worker.js]] serializa
  `CAVE_FEATURE_RULES` como JSON e as seis funções do módulo, na ordem em que se
  chamam. O teste de paridade compara os dois byte a byte em cinco seeds.
- A decoração é voxel de verdade, então as edições do jogador (quebrar espinha,
  replantar cogumelo) persistem pelo caminho existente de
  [[world-save-codec.js]], sem mudar o formato v1.
- [[cavernas-preview.html]] pinta as espinhas em mineral claro (mais claro no
  teto, para a seção vertical mostrar de onde penduram) e os cogumelos na cor do
  chapéu sorteada pela seed; a legenda ganhou quatro entradas e o status conta
  espinhas e cogumelos do volume.
- [[service-worker.js]]: os dois módulos novos na casca offline e
  `CACHE_VERSION` de `v61` para `v62`.

## Arquivos afetados

- **Novos**: `src/world/world-cave-features.js`,
  `src/world/world-cave-features-render.js`, `tests/cave-features.test.mjs`.
- **Catálogo e arte**: `world-catalog.js`, `world-textures.js`,
  `world-block-materials.js`.
- **Geração**: `world-terrain.js`, `world-terrain-worker.js`.
- **Jogo**: `src/core/game.js`, `tests/helpers/world-fixture.mjs`.
- **Ferramentas e PWA**: `tools/cavernas-preview.html`, `service-worker.js`,
  `index.html` (carimbo do importmap).

## Validação

`tests/cave-features.test.mjs` — 23 testes:

- pureza do módulo (sem `Math.random()`, sem THREE, sem DOM) e serialização do
  worker;
- **paridade main ↔ worker** byte a byte em cinco seeds, com contagem de
  decoração por chunk;
- estalactite presa em teto de pedra e estalagmite apoiada em piso de pedra,
  sempre abaixo da superfície;
- **pé-direito >= 5** e **vão livre >= 3** medidos célula a célula, descontando
  o comprimento real de cada variação (a caminhada trata a decoração como ar,
  porque ela é `solid: false`);
- cogumelos só no escuro, sobre pedra, em `y <= 28`, todos pertencentes a um
  aglomerado ancorado; âncoras nunca vizinhas e independentes do chunk;
- `placeMushroomCluster` planta de 1 a 3 e nunca sobrescreve célula ocupada;
- luz do cogumelo na faixa 5–6, menor que tocha e lanterna; coleta, drop e
  replantio;
- caixas afiladas dentro do voxel, três comprimentos crescentes, as duas cores de
  chapéu aparecendo no mundo;
- geometria (contagem de faces sem as bases encobertas, normais, UVs dentro do
  tile), shader (canais de luz, `uCaveGlow`, chaves de programa distintas),
  **um `InstancedMesh` por tipo com swap-and-pop** usando o THREE de `vendor/`;
- a decoração não muda a luz do mundo (`rebuildSkyLightColumn`,
  `voxelOcclusionWeight`);
- ida e volta no save com espinha quebrada e cogumelo replantado;
- tiles novos sem magenta de fallback, com dezenas de tons (sem banding) e sem
  saturação estourada; ícone do item dentro da célula do atlas.

Rodado: `node tools/stamp-importmap.mjs`, `npm run check` (346/346 arquivos,
importmap em dia) e `npm test` (**1764/1764**).

Custo de geração (64 chunks, 5 rodadas, mediana): **2,86 ms/chunk com a
decoração** e 3,02 ms/chunk com a chamada removida — a passada está dentro do
ruído da medição, porque só percorre colunas que já estavam em memória e decide
tudo com `hash2`.

Falta conferir no navegador, que é o que nenhum teste alcança: o brilho do
cogumelo no escuro real (o `uCaveGlow` foi calibrado no papel), a leitura das
espinhas contra a parede de pedra e o FPS em cavernas grandes.
