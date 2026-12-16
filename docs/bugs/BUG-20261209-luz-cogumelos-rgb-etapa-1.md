---
type: bug-report
date: 2026-12-09
status: resolvido
severity: alta
component:
  - "[[world-light-region.js]]"
  - "[[world-lighting-effects.js]]"
  - "[[world-mesher.js]]"
  - "[[game.js]]"
tags: [bug, iluminacao, luz-colorida, cogumelo, shader, worker, performance]
---

# Cogumelos luminosos: cor lavada pela tocha, luz fantasma e chunk gerado apagado

Fecha a [[MELHORIA-20261209-cogumelos-luz-colorida-etapa-2]]. A âncora do pedido
era a branch `fix/iluminacao-cogumelos-etapa-1-core-rgb`; esta sessão trabalha na
branch fixa `arena/55dc1da6-voxelcraft`, então o nome pedido fica registrado
aqui, no commit e no corpo do PR.

## Contexto e sintomas

A Etapa 2 entregou dois cogumelos (153 vermelho, 154 azul) com espectro próprio,
cor por bolsão 8×8 e a matiz viajando até o vértice. Os testes unitários
passavam (1884/1884), mas o comportamento **no jogo** tinha três defeitos que
nenhum deles media:

- **O azul sumia ao lado de uma tocha.** A parede em volta de um cogumelo azul
  ficava **cinza**. Medido no kernel: a célula do cogumelo dava
  `[197, 197, 197]` — saturação **0,000** — com uma tocha a uma célula de
  distância, contra `[51, 127, 254]` de saturação 0,799 sozinho. Perto de uma
  tocha a bioluminescência simplesmente não existia;
- **Chunk gerado nascia apagado.** Uma caverna recém-gerada com tocha e
  cogumelo ficava com `blockLight` **e** `blockLightColor` zerados; a luz só
  aparecia depois que o jogador quebrava ou colocava algo por perto;
- **Luz fantasma ao quebrar.** Remover o cogumelo limpava a cor só quando o
  caminho de relight completo era o mesmo **e** reusava o mesmo scratch. Pelo
  caminho local (edição de emissor solto) a cor pintada continuava lá.

Um quarto item, do pedido original, era a curva antibanda: a
[[MELHORIA-20261127-antibandas-de-luz]] estava documentada como implementada, mas
**nunca existiu no shader** — `git log -S "gl_FragCoord"` não acha nenhum commit,
e `tests/light-dither.test.mjs` chegou a proibir `gl_FragCoord` para "provar" que
o dither não existia.

## Causa raiz

### 1. A cor era uma média entre fontes (por isso a tocha lavava o azul)

O kernel somava as cores numa média ponderada pela intensidade, com a tocha
votando **branco** em nível 14 e o cogumelo votando o próprio espectro em nível
6:

```
acc = 254·14 + 51·6, 254·14 + 127·6, 254·14 + 254·6
média = (3556, 4318, 5080) ÷ 20 → (178, 216, 254) ÷ pico → (0,70, 0,85, 1,0)
```

O vermelho medido subiu de 51 para 178 — a tocha **reforça** os canais que a
fonte colorida tem baixos, e a média normalizada pelo pico lava justamente a
matiz. A saturação cai de 0,799 para 0,000.

### 2. `lightSourceChunks` só era atualizado por edição salva

`finishGeneratedChunk` só chamava `refreshLightSourceChunk` quando
`hasEditedLightSource` era verdadeiro — ou seja, quando uma **edição persistida
do save** tinha posto uma fonte. Um chunk gerado pelo terreno com tocha,
fornalha acesa ou cogumelo nunca entrava em `lightSourceChunks`, e
`rebuildSkyLight` usa exatamente essa marca para decidir se propaga luz de bloco
(`hasBlockEmitter`). Sem a marca a propagação inteira era pulada: nível 0, cor 0,
canvas escuro até a primeira interação.

### 3. O rastro da cor não atravessava os dois caminhos de relight

`propagateBlockLightSpectrum` guarda em `scratch.painted` as células que pintou,
para limpar só elas na passada seguinte. O caminho de região
(`rebuildSkyLight` → `propagateSpectrum`) e o caminho local
(`rebuildLocalLight` → `propagateSpectrumRegion`) usam **scratch diferentes e
layouts de índice diferentes**. O `painted` de um não quer dizer nada no outro,
e a passada local via `painted` nulo devolvia 0 fontes **sem limpar nada**.

### 4. A emissão misturava os canais (e o cogumelo herdava o tremor da chama)

O shader fazia `mix(âmbar, tint·pico, força)`. Duas consequências: o tremor da
tocha (`vTorchInfluence × torchFlicker`) entrava no argumento da curva âmbar
**antes** da matiz, então o cogumelo cintilava junto; e a mistura puxava a cor
final para o âmbar conforme a fração de chama.

### 5. As quatro amostras RGB do mesher apontavam para um único vetor reutilizado

`hueAt()` preenchia e devolvia sempre o mesmo `Float32Array`. Os argumentos
`h0`, `h1`, `h2` e `h3` de `averageCornerHue()` eram, portanto, aliases: quando a
média começava, todos continham a cor da última amostra (canto diagonal). O
gradiente dos outros cantos era descartado, o que podia fazer o canal azul
aparecer em triângulos rígidos ou com a cor espacialmente deslocada.

A investigação também confirmou que não havia um RGB empacotado em inteiro a
truncar: intensidade é um `Uint8Array` por célula, espectro são três bytes/célula
no `blockLightColor`, e o snapshot/worker transfere `hue` como array separado.
O defeito estava no alias no mesher, não em `& 0xff`, shifts ou cópia do buffer.

## Correção

### Cada canal é independente — mas a fonte quente não vota

Duas mudanças de doutrina, nesta ordem:

1. **Máximo por canal, não média.** Cada fonte espalha cada componente do seu
   espectro com a própria atenuação, e a célula guarda o **maior** valor que
   aquele canal recebeu. Uma fonte mais forte pode **reforçar** um canal, nunca
   apagar o de outra. Sozinho isso levou a saturação de 0,000 para 0,773 — mas
   ainda deixava a matiz para o cinza, porque a tocha é branca em nível 14.
2. **Fonte quente não participa.** O kernel semeia **só fonte colorida**
   (`source.spectrum`); tocha, fornalha e lanterna ficam de fora. A luz delas é
   o canal escalar — o `blockLight` e a curva âmbar do shader — e a
   bioluminescência é um canal próprio. Foi isso que devolveu o azul inteiro:
   saturação **0,799** com a tocha encostada, igual a sozinho.

O BFS de cor agora tem fila, visita e atenuação próprias (não herda mais os
buckets do nível), e o alcance é o **nível de emissão da fonte** — não o
`blockLight` da célula. Antes, um cogumelo dentro da luz de uma tocha tinha
nível 14 na célula e acendia 14 células de azul em vez de 6.

### Remoção sem rastro, nos dois caminhos

- O rastro é apagado no início de **toda** passada quando os buffers de saída
  são os mesmos (`scratch.paintedOut`); quando não são, cai num `fill(0)` linear
  — alguns MB, custo desprezível — e a garantia é absoluta, sem precisar saber
  quem pintou antes;
- Terminada a limpeza, todo emissor colorido restante na região **é re-semeado**
  (o laço de fontes sempre repassa a lista inteira). Não há re-semeadura só de
  borda porque a região do relight já é a que o nível cobre: o halo de
  `buildLightRegions` põe os chunks externos no array, e o raio da fonte (6 para
  o cogumelo, 13 para a fornalha) nunca alcança além dele.

### Chunk gerado nasce com luz

`finishGeneratedChunk` chama `refreshLightSourceChunk` **sempre** (a variável
`hasEditedLightSource` deixou de existir) e põe os oito vizinhos já carregados
em `lightDirty`, porque um emissor do vizinho pode alcançar a borda nova — o
mesmo raciocínio do [[BUG-20261031-luz-fronteira]].

### Shader: dois canais, um pulsante e um estável

```glsl
vec3 caveWarm   = voxelWarmLight(vTorchInfluence * torchFlicker); // chama, com tremor
vec3 caveSteady = voxelWarmLight(vTorchInfluence);               // base, sem tremor
float caveHue   = voxelHueStrengthOf(vLightHue);                 // saturação
vec3 caveTint   = voxelTerrainEmission(caveWarm, caveSteady, vLightHue, caveHue);
```

`voxelTerrainEmission` devolve `tint × magnitude`, onde a matiz é o âmbar
misturado com a do cogumelo na força, e a magnitude é a **base estável** mais o
excedente do tremor **na fatia de chama** (`1 − força`). Números medidos:

| amostra | sRGB | tremor que chega |
|---|---:|---:|
| só tocha (força 0) | `[219, 131, 49]` | 6,5% (o caminho de sempre) |
| cogumelo azul sozinho | `[26, 34, 59]` | 0,4% |
| cogumelo azul + tocha | `[92, 134, 216]` | **0,0%** |
| força 0, byte a byte | idêntico ao `voxelWarmLight` | — |

### Anti-banda de verdade (e estável no cogumelo)

Um hash da **posição da tela** (`fract(sin(dot(fragCoord, …)) × 43758.5453)`),
amplitude de meio nível de luz (`1/16 ÷ 2 = 0,0625`), centrado na **média
medida** do hash (0,4995, não 0,5 — o viés de 0,5% do hash virava brilho de
graça no caminho quente). Ele modula só a **intensidade** e é multiplicado por
`(1 − força)`: a chama ganha o ruído que mascara o degrau dos 16 níveis, o
cogumelo continua estável. O fator médio medido é **1,00013**.

### Canais RGB independentes no vértice do mesher

O mesher agora copia as quatro amostras de `hueAt()` para quatro buffers
reutilizáveis antes de fazer `averageCornerHue()`. Assim cada peso corresponde ao
seu próprio canto, sem alocação por face nem aliasing. O canal azul permanece no
terceiro byte de `blockLightColor`, no snapshot `hue` e no atributo `lightHue`;
nenhuma operação bitwise/mascara de byte foi necessária.

## Validação

```bash
node tools/stamp-importmap.mjs
npm run check     # 466/466 arquivos, importmap em dia
node --test       # 1893 testes, 1893 passam
```

Testes novos em `tests/glow-mushrooms.test.mjs` (27 no arquivo):

| teste | o que prende |
|---|---|
| a tocha ao lado não lava a cor do cogumelo | saturação > 0,7 com e sem tocha; a cor é **a mesma** com tocha (ela não participa) |
| dois cogumelos vizinhos somam magenta | vermelho e azul sobrevivem no próprio voxel; o meio tem os três canais e não branqueia |
| quebrar o cogumelo limpa sem rastro | região, kernel local com scratch novo e **reuso** do scratch da região; varredura de 14×6×14 células |
| o nível da cor é o da fonte | cogumelo na luz de uma tocha não acende além do próprio nível (6) |
| o worker recebe os três canais RGB e o halo | snapshot do halo com R/G/B da coluna do vizinho; vértice com azul herdado; **paridade byte a byte** entre o handler do worker e a thread principal |
| todo chunk gerado registra as fontes | `lightSourceChunks` após gerar e, depois do relight, nível > 0 e saturação > 0,7 na primeira malha |
| a cor atravessa a conversão de espaço de cor | `ColorManagement` em linear, atlas em sRGB, canal dividido por 254 (não 255) |

`tests/light-dither.test.mjs` deixou de proibir `gl_FragCoord` (era o pin que
"provava" a ausência do dither) e passou a prendê-lo: hash da posição do pixel,
amplitude de meio nível, média corrigida, restrito ao canal quente e só na
intensidade — mais um teste de que o ruído **não** usa posição de objeto,
UV ou normal.

`tests/cave-speleothems.test.mjs` e `tests/glow-mushrooms.test.mjs` foram
atualizados para `voxelTerrainEmission`/`caveWarm`/`caveSteady`.

## Arquivos

| arquivo | mudança |
|---|---|
| `world-light-region.js` | kernel de cor: máximo por canal, só fonte colorida semeia, BFS próprio com atenuação da fonte, limpeza por `painted`/`paintedOut` com `fill` de segurança |
| `world-lighting-effects.js` | `voxelTerrainEmission` (matiz + magnitude), `caveWarm`/`caveSteady`, `voxelLightDither`, keys `-v6-warm`/`-v10-warm` |
| `src/core/game.js` | `finishGeneratedChunk` registra as fontes e reacende os vizinhos; `hasEditedLightSource` removido |
| `tests/glow-mushrooms.test.mjs` | 7 testes novos (26 → 27) |
| `tests/light-dither.test.mjs` | doutrina corrigida: dither de posição é o pedido, não o proibido |
| `tests/cave-speleothems.test.mjs` | pins da curva nova |
| `service-worker.js` | `v68` |

## Limitações conhecidas

- A cor é semeada só por fontes **coloridas**; uma tocha sozinha continua sem
  `blockLightColor` (o caminho quente do shader não precisa dela). Se a Etapa 3
  quiser tingir de fogo, o canal quente já está separado e pronto;
- O dither é um hash de tela: em telas de altíssima densidade a amplitude de
  meio nível continua a mesma (é fração de nível, não de pixel), mas o padrão
  fica mais fino — o que é o desejado;
- A limpeza por `fill` roda quando o relight local e o de região se alternam, o
  que acontece em toda edição de emissor. Medido em Node, 9 chunks por passada:
  **0,4 MB** por `fill` (o `blockLightColor` de 3 bytes por célula) e **0,55 ms**
  por passada no pior caso, contra **0,27 ms** quando o rastro por `painted` é
  reaproveitado. Os dois cabem no orçamento de luz por quadro (uma região por
  quadro); o caminho comum — editar e ser relitado pelo mesmo caminho — é o
  barato.
