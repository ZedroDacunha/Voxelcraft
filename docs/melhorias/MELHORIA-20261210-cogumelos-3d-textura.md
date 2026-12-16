---
data: 2026-12-10
status: implementado
tipo: gráficos e arte
esfera: mundo
arquivos_principais:
  - src/world/world-cave-features.js
  - src/world/world-cave-features-render.js
  - src/textures/mushroom-textures.js
  - world-textures.js
  - world-catalog.js
  - world-block-icons.js
  - src/core/game.js
  - tests/mushroom-model.test.mjs
tags: [cogumelo, modelo-3d, textura-procedural, atlas, icone, instanciamento, arte]
---

# Cogumelos vermelho e azul — forma 3D volumétrica e textura procedural

Branch `feat/melhoria-cogumelos-3d-textura`. Troca o "haste + três discos" por um
modelo com **anatomia** (raiz, haste, lamelas e chapéu escalonado), uma silhueta
por cor, texturas procedurais próprias e variação por coordenada. A **mecânica de
luz colorida não mudou**: nível 6, espectros, propagação, `mushroomGlowGain`,
`PointLight` da mão — nada disso foi tocado (ver "O que não mudou").

> O pedido chegou cortado na seção 4 (`#b82822`, `#d438…`). A paleta do vermelho
> usa o `#b82822` dado como âncora; o restante da rampa, a do azul, o ícone e os
> testes foram derivados do `GUIA-DE-ARTE.md` §13–§15, como descrito abaixo.

## Contexto

O cogumelo é `render: 'instanced'`: uma geometria por cor (`createGlowMushroomGeometry`)
instanciada em lotes de 4×4 chunks pelo `InstancedBlockManager`. Ele **não** passa
pela malha do chunk, e já era zero `Mesh` por bloco — o pedido de "pipeline nativo,
sem Mesh solto" é satisfeito por esse caminho, que foi mantido. A luz é por
**célula** (`instanceColor`: céu e bloco), então a forma do chapéu não a afeta; o
brilho próprio sai da marca `caveOwnLight` por vértice, e é isso que o modelo novo
precisa preservar.

## O modelo

Medidas em dezesseis-avos de bloco, a partir do centro da célula:

| peça | vermelho (Amanita) | azul (sino) |
| --- | --- | --- |
| raiz | 6 de largura, 1,5 de altura | 5 de largura, 1 de altura |
| haste | 5 de largura, sobe até 6 | **3** de largura, sobe até 7 |
| lamelas | 7 × 1, recuadas sob a aba | 5,5 × 0,75, recuadas |
| chapéu | 3 níveis: 10 → 8 → 4,5 | 4 níveis: 9 → 7 → 4,5 → 2,5 |
| topo | 11,55/16 (0,72) | 11,8/16 (0,74) |

- **Cruz chanfrada.** Cada nível do chapéu são duas caixas que se atravessam: vista
  de cima é um quadrado de cantos cortados, quase um octógono, e o chapéu cabe na
  célula mesmo girado. Os dois braços não ficam na mesma altura (um sobe 0,3/16, e
  na aba o outro desce): nenhuma face de topo ou de fundo fica no plano de outra.
- **Lamelas** são um disco recuado com brilho próprio atenuado (`ownLight` 0,45): a
  aba fica em balanço sobre ele, e a sombra natural vem daí.
- **Broto** (só o azul, 42% das coordenadas por hash): um cogumelinho completo saindo
  da mesma raiz, num lote instanciado próprio (`cave-mushroom-1b@…`) com o **mesmo
  material** — um draw call a mais por lote, nenhum programa novo.
- **Variação por `(x, y, z)`** (`glowMushroomPlacement`, hash puro): deslocamento de
  até ±0,08–0,14 por eixo, giro livre em Y, escala 0,92–1,08. `hash2` só olha `x`
  e `z`, então `y` entra misturado em `z`.
- **Medidas que não se repetem.** Nenhum nível repete uma medida do vizinho: o braço
  alto de uma camada atravessa a seguinte e uma parede rente a outra brigaria pelo
  pixel. O teste de faces coplanares acusa qual par ficou rente.

Custo medido: 94 triângulos (vermelho), 102 (azul), 166 (azul com broto); faces
inteiras dentro de outra caixa são descartadas no construtor.

## Texturas

Cinco tiles, cada um cobrindo uma **projeção** do modelo inteiro (`uvVolumes`): as
camadas de uma cúpula amostram janelas de um mesmo tile e leem como uma peça só.

| tile | id | conteúdo |
| --- | --- | --- |
| `GLOW_MUSHROOM_CAP_RED/BLUE` | 47 / 48 (iguais) | chapéu **de lado**: aba escura, coroa clara, verrugas/poros |
| `GLOW_MUSHROOM_STEM` | 49 (igual) | haste: fibras longitudinais, escura na raiz e sob o chapéu |
| `GLOW_MUSHROOM_CAP_RED_TOP/BLUE_TOP` | **50 / 51** | chapéu **de cima**: cúpula, estrias radiais, verrugas (vermelho) ou poros (azul) |
| `GLOW_MUSHROOM_GILLS` | **52** | lamelas de baixo: estrias radiais, escuras junto da haste |
| `GLOW_MUSHROOM_GILLS_SIDE` | **53** | lamelas de perfil: riscos verticais |

Paleta: haste e lamelas em `#b09f82` / `#cfc0a5` / `#e4dac6`; vermelho de
`#701618` (aba) a `#b82822`, `#d43a2e` e terracota `#e2684a`; azul de `#18327a` a
`#2660be`, `#3c96e6` e gelo `#9fdcff`. Nenhum canal passa de 245 em nenhum pixel,
saturação máxima 0,83 (a trava é 0,9). Tudo é `hash2` com seed fixa — sem
`Math.random` — e o módulo é puro `(x, y) → RGB`.

O atlas tinha 137 tiles em 9 linhas (capacidade 144): os 4 novos ficam na mesma
linha, `ATLAS_ROWS` não muda e as UVs do terreno também não. 47/48/49 mantêm o número.

## Ícone e partículas

O ícone continua sendo o **modelo** desenhado por `createModelIconPixels`, agora
com as projeções (`world-block-icons.js` ganhou `uvVolumes` opcional; sem ele a
caixa é o volume, e cama e blocos saem idênticos). As partículas de quebra tiram a
cor da média do ícone e do tile lateral, então acompanham a paleta nova sem tocar em
`world-break-particles.js`.

## O que não mudou

`CAVE_MUSHROOM_LIGHT = 6`, `LIGHT_SPECTRA`, `world-point-lights.js`,
`world-light-region.js`, `world-lighting.js`, o shader de `configureCaveFeatureLighting`,
`mushroomGlowGain`, a tocha, as flores, o capim, as árvores e o céu. O ganho do
brilho próprio parte do tom mais claro do chapéu (`GLOW_MUSHROOM_CAP_TOP`), que agora
vem da paleta nova; as duas cores continuam com a mesma luminância (diferença < 1%) e
o emissivo do pior pixel (a verruga mais clara) fica abaixo de 0,6 antes do clamp.

## Testes

`tests/mushroom-model.test.mjs` (23): anatomia e silhuetas distintas; broto; variação
determinística (faixas, giro uniforme, `y` no hash, vizinhos sem grade, 42% de
brotos); pegada dentro da célula; geometria leve, sem faces coplanares sobrepostas e
com corte de faces embutidas; projeção planar (UV afim, coroa no centro do tile);
marca de fonte por peça; tiles (ids, determinismo, paleta, fibras, estrias,
verrugas/poros); calibração do brilho; ícone e partículas; e uma integração pelo
`World` real (`refreshChunkDecorations`) com posição, escala, giro, luz por célula,
lote do broto e quebra.

Travas antigas do modelo velho foram atualizadas **mantendo a intenção** (peça 1 = tampa
vermelha, 4 caixas, "as duas cores têm a mesma silhueta", UVs só em 2 tiles).

## Verificação

- `npm run check`: 469 arquivos, importmap em dia (`npm run stamp` executado);
- `npm test`: **1963/1963** (eram 1940);
- `mushroom-lighting`, `glow-mushrooms`, `atlas`, `atlas-draw`, `art-style`,
  `shape-culling`, `block-icon` e os fixtures de malha seguem verdes.
