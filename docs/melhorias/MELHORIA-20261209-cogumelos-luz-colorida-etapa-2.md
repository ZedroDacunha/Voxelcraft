---
data: 2026-12-09
status: implementado
tipo: gráficos e arte
esfera: mundo
arquivos_principais:
  - world-catalog.js
  - world-light-spectrum.js
  - world-light-region.js
  - world-textures.js
  - src/world/world-cave-features.js
  - src/world/world-cave-features-render.js
  - src/world/world-cave-speleothems.js
  - world-lighting-effects.js
  - world-mesh-buffers.js
  - src/world/world-mesher.js
  - world-save-codec.js
  - world-point-lights.js
  - src/core/game.js
  - tests/glow-mushrooms.test.mjs
tags: [iluminacao, luz-colorida, cogumelo, cavernas, shader, mesher, save, performance]
---

# Cogumelos luminosos com cor — Etapa 2: dois blocos, duas luzes

9 de dezembro de 2026 · A Etapa 1 pôs um cogumelo na caverna com a cor do chapéu
sorteada. A Etapa 2 transforma essa decoração em **luz de verdade**: existem dois
blocos (vermelho 153, azul 154), cada um com espectro próprio no catálogo, e a
parede vizinha responde na cor certa. Um aglomerado vermelho ilumina rubi; a
estalactite ao lado tinge a própria luz; a mão do jogador, segurando o cogumelo,
acende a PointLight única na cor dele (não há segunda luz — é recolorir a mesma).

A âncora do pedido vivia em `feat/cogumelos-luz-colorida-etapa-2`; esta sessão
trabalha na branch fixa `arena/55dc1da6-voxelcraft`, então o nome pedido fica
registrado aqui, no commit e no corpo do PR.

## Contexto

A Etapa 1 tinha um bloco só (`GLOW_MUSHROOM`, ID 150) e a cor era decidida no
**render** (`glowMushroomVariantAt` sorteava por célula) — o bloco no mundo era
sempre o mesmo. Três consequências:

- **Dois cogumelos vizinhos saíam de cores diferentes**, porque o sorteio era por
  célula e não por aglomerado. O pedido da Etapa 2 é explícito: um aglomerado tem
  **uma cor**, e a alternância acontece ao longo da galeria, não a cada voxel.
- **A luz era âmbar em todo lugar.** O canal de luz artificial era um escalar
  0..15 e o shader convertia o nível na curva quente (`voxelWarmLight`,
  [[world-lighting-effects.js]]). Um cogumelo azul acendia a parede de laranja.
- **O ID 150 era bloco e item ao mesmo tempo**, o que impedia `BLOCKS[150]` e
  `ITEMS[150]` de divergirem — e o pin de catálogo proíbe ID compartilhado.

## O que mudou

### Catálogo: dois blocos, um item cada

`world-catalog.js` ganhou `BLOCKS[153]` e `BLOCKS[154]`, ambos com `light: 6`
(o mesmo `CAVE_MUSHROOM_LIGHT`), `render: 'instanced'`, `solid: false`,
`opaque: false`, `collectible: false` e `lightSpectrum: 'red' | 'blue'`. O
`LIGHT_SPECTRA` é a fonte única da cor:

| chave | rgb (0..1) |
|---|---|
| `red`  | `[1, 0.22, 0.18]` |
| `blue` | `[0.2, 0.5, 1]` |

O 150 **deixa de ser um bloco**: vira `LEGACY_GLOW_MUSHROOM_ID` (o número histórico
continua existindo no `ID`, para o save antigo). `ITEMS[150]` aponta para o bloco
153, então uma pilha antiga de "cogumelo turquesa" replanta vermelho.

### Bolsão de cor: 8×8 colunas, aglomerado inteiro

`mushroomPocketAt(wx, wz, seed)` decide a cor por bloco de 8×8 colunas:

```js
hash2(Math.floor(wx / 8), Math.floor(wz / 8), seed + 41017) < 0.5 ? 0 : 1
```

O gerador ([[world-cave-features.js]]) sorteia o bolsão **uma vez por âncora** e
repassa a variante para `placeMushroomCluster(..., variant)`, que planta as 1–3
células todas com o mesmo bloco. Uma célula na borda do bloco de 8×8 herda a cor
do aglomerado a que pertence — é por isso que o teste de geração agrupa por
âncora, e não por célula. O `mushroomPocketAt` é serializado no worker de terreno
junto com `GLOW_MUSHROOM_VARIANTS` (chamado dentro do `placeMushroomCluster`).

### Luz com cor: kernel esparso e atributo de vértice

O nível continua viajando no BFS de sempre (`blockLight`, Uint8 0..15). A **cor**
viaja em três bytes por célula (`chunk.blockLightColor`, 0..254, com 254 como
"cheio" para o zero do array nunca se confundir com branco). O kernel
`propagateBlockLightSpectrum` ([[world-light-region.js]]) é **esparso**: só as
células que a luz colorida alcança entram nos acumuladores, então o custo é o
volume do cogumelo (algumas centenas de células), não os 147 mil voxels da região.
O benchmark do caminho de cor ficou em ~41 ms para a região inteira com o kernel
original O(células); a versão esparsa é a que roda.

No mesher a cor entra por um atributo de **3 floats por vértice** (`lightHue`,
RGB), porque `colors` é o canal cinza do AO/luz celeste e não pode carregar matiz
(o `chunk-mesh-bytes` exige R==G==B). A **força** não viaja: é a saturação do
próprio RGB, calculada no shader — o programa do terreno já usava oito atributos
de vértice, o limite mínimo do WebGL1. O `GEOMETRY_ATTRIBUTES` de
[[world-mesh-buffers.js]] declara o atributo, o pool/worker o transportam e o
dummy do precompile o reproduz com o neutro `[1,1,1]`.

No shader ([[world-lighting-effects.js]]):

```glsl
vec3 caveWarm   = voxelWarmLight(vTorchInfluence * torchFlicker); // chama, com tremor
vec3 caveSteady = voxelWarmLight(vTorchInfluence);               // base, sem tremor
float caveHue   = voxelHueStrengthOf(vLightHue);                 // saturação da matiz
vec3 caveTint   = voxelTerrainEmission(caveWarm, caveSteady, vLightHue, caveHue);
totalEmissiveRadiance += voxelTorchAlbedo * (0.86 * caveTint);
```

`voxelTerrainEmission` troca a matiz **sem trocar a luminância** — o pico do
âmbar é preservado, então trocar a cor não faz a parede clarear nem escurecer.
Sem fonte colorida na amostra, `caveHue` é 0 e o caminho é o de antes, **byte a
byte**.

Duas versões desta conta foram corrigidas no
[[BUG-20261209-luz-cogumelos-rgb-etapa-1]]: a força da matiz deixou de viajar
como quarto componente (virou a **saturação** do RGB, que é o que libera o
atributo de vértice) e a emissão passou a separar os dois canais — a chama
cintila, o cogumelo não. O canal **quente** leva o tremor; o **frio** usa a base
estável e por isso não cintila nem quando uma tocha está encostada.

Verificação numérica do pipeline completo (caverna de teste, malha real):

| cena | vértices com força > 0 | força máx | matiz no pico |
|---|---|---|---|
| sem cogumelo | 0 | 0 | — |
| cogumelo vermelho | 168 | 0.819 | `[1, 0.22, 0.181]` |
| cogumelo azul | 168 | 0.799 | `[0.201, 0.5, 1]` |

### Invalidação do cache de fontes

A lista curta de fontes coloridas de um chunk é cacheada (`chunk.spectrumSources`)
e remontada quando o bloco muda: `setBlock` agora faz
`chunk.spectrumSources = undefined` em **qualquer** troca de tipo (não só quando a
luz muda), e a edição de um emissor local — tocha, lanterna, cogumelo — vai pelo
caminho barato do `rebuildLocalLight`, cujo raio de 14 células cobre o alcance 6
dos cogumelos com folga.

### Texturas e render da decoração

`world-textures.js` ganhou duas paletas de verdade: `MUSHROOM_CAP_RED`
(`[143,31,42] → [255,89,100]`) e `MUSHROOM_CAP_BLUE`
(`[18,64,122] → [159,220,255]`), com tiles 47 e 48 (haste 49). O grão não estoura
mais o byte: as paletas topam em 255 no pico e o jitter passou a ser limitado por
`clamp(0..255)` — antes um chapéu com pico 255 saía 260 no `pixel()` e o teste de
"sem cor estourada" pegava (o bug era real, não só de teste).

O render da decoração ([[world-cave-features-render.js]]) monta **um material por
variante**, com `uCaveTint` = `LIGHT_SPECTRA[variant.spectrum]` e a cache key
versionada (`cave-feature-light-v2-…`) para o three não reaproveitar programa de
uma cor na outra. As duas cores compartilham a silhueta (`glowMushroomBoxes`),
porque a Etapa 2 muda só o chapéu — a silhueta própria fica para a Etapa 3.

### Estalactites tingidas e a mão

`averageSpeleothemLight` ([[world-cave-speleothems.js]]) lê o `tint` da célula e
devolve `hue` + `hueStrength`; o `packInstanceLightTinted` empacota a matiz junto
do nível, e a estalactite perto de um cogumelo lê rubi/cobalto em vez de âmbar.

A luz da mão continua sendo **uma só** PointLight (nunca um segundo
`THREE.PointLight`): `HELD_LIGHTS` ganhou 153 (`0xff4a52`) e 154 (`0x4aa8ff`), com
`base: 0.22`, `distance: 4.5` — ~11% da tocha, fraca por projeto, porque o
cogumelo é decoração e não fonte portátil.

### Partículas

O farelo da quebra também responde à cor: `sampleVoxelLight` coleta `hue`/
`hueStrength` ponderados pelo **nível** de cada célula da trilinear, e
`particleLightInto` ([[world-particle-lighting.js]]) passa a matiz pela cor quente
com `tintWarmLight`. Sem célula colorida a força é 0 e o caminho é o âmbar de
sempre; `readObjectLight` só toca no array de saída quando o chunk tem cor e nível
> 0, então o custo normal é uma comparação.

### Save

`world-save-codec.js` ganhou `LEGACY_BLOCK_MAP`/`LEGACY_ITEM_MAP` (`{150: 153}`) e
`migrateLegacyBlock`/`migrateLegacyItem`, aplicados nas edições e no
`sanitizeStack`. O formato do save v1 **não muda**: um mundo antigo abre com os
cogumelos turquesa/âmbar convertidos em vermelhos, e os novos 153/154 são gravados
como qualquer outro bloco.

## Custo

- **Kernel de cor**: esparso; roda só quando a região tem fonte **colorida**
  (`refreshSpectrumSources` → `chunk.coloredSpectrum`). Num mundo de tochas e
  fornalhas, a passada inteira fica desligada.
- **Atributo de vértice**: +4 floats por vértice (16 bytes). O rascunho do mesher
  e o pool de pacotes já o dimensionam (`meshVertexBufferLength`).
- **Particles**: uma comparação no caso comum (`hueStrength` 0) e nenhuma alocação
  no caminho quente.
- **Cache do three**: dois programas por variante de decoração (o cache key
  versiona a cor), compilados uma vez no aquecimento (`world-shader-precompile.js`).

## Testes

- `tests/glow-mushrooms.test.mjs` (**novo**, 19 testes): catálogo dos dois blocos,
  legado 150, espectro e `tintWarmLight`/`mixSpectra`, bolsão 8×8, geração
  (cor por âncora, sem mistura), propagação de cor, luz da mão, atributos do
  mesher, shader, render por variante, espeleotemas e o save.
- `tests/cave-features.test.mjs`: os pins antigos do cogumelo único trocados pelos
  dois blocos (`isGlowMushroom` em vez de `=== ID.GLOW_MUSHROOM`), aglomerado por
  variante e o pin de textura das duas paletas.
- `tests/vertex-torch-lighting.test.mjs`: o `out` do `sampleVoxelLight` inclui
  `hue`/`hueStrength` (nulos sem célula colorida).
- `tests/pwa.test.mjs`: `world-light-spectrum.js` e `world-light-region.js` entram
  no `MINIMUM_SHELL`; `CACHE_VERSION` sobe para `v66`.

Suíte completa: **1883 testes, 1883 passam**. `npm run check`: 466/466 arquivos.

## Arquivos

| arquivo | mudança |
|---|---|
| `world-catalog.js` | 153/154, `LIGHT_SPECTRA`, `LEGACY_GLOW_MUSHROOM_ID`, tiles 47/48/49 |
| `world-light-spectrum.js` | **novo** — `COLOR_FULL`, `WARM_COLOR`, `spectrumColor`, `tintWarmLight`, `mixSpectra`, `blockLightSource` |
| `world-light-region.js` | `propagateBlockLightSpectrum` (esparso) |
| `world-mesh-buffers.js` | `lightHue` em `GEOMETRY_ATTRIBUTES`/rascunho |
| `src/world/world-mesher.js` (+worker, +pool) | `lightHue` no snapshot e no resultado |
| `world-lighting-effects.js` | `attribute vec4 lightHue`, `voxelHueLight`, `vLightHueStrength` |
| `world-shader-precompile.js` | dummy `lightHue` neutro |
| `src/world/world-cave-features.js` | variantes, `mushroomPocketAt`, `isGlowMushroom`, `glowMushroomVariantOfBlock` |
| `src/world/world-cave-features-render.js` | material por variante com tint |
| `src/world/world-cave-speleothems.js` | `packInstanceLightTinted`, `hue`/`hueStrength` |
| `world-textures.js` | paletas red/blue, grão limitado por `clamp` |
| `world-point-lights.js` | 153/154 em `HELD_LIGHTS` |
| `world-particle-lighting.js` | matiz na cor quente das partículas |
| `src/world/world-lighting.js` | `sampleVoxelLight` coleta `hue`/`hueStrength` |
| `world-save-codec.js` | migração 150 → 153 |
| `src/core/game.js` | `readObjectLight` com matiz, invalidação do cache de cor, `rebuildLocalLight` para emissor local |
| `tools/cavernas-preview.html` | prévia mostra os dois cogumelos e a contagem por cor |
| `service-worker.js` | `v66`, casca com os módulos de cor |
