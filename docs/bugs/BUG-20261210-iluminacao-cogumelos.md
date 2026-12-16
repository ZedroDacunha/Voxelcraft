---
type: bug-report
status: resolvido
date: 2026-12-10
severity: alta
component:
  - "[[world-light-region.js]]"
  - "[[src/core/game.js]]"
  - "[[src/world/world-mesher.js]]"
tags: [bug, iluminacao, luz-colorida, cogumelo, divisa-de-chunk, tocha, mesher]
---

# Cogumelos azul e vermelho: luz cortada na divisa de chunk e matiz caindo para o âmbar da tocha

Fecha o pedido da branch `fix/iluminacao-cogumelos-azul-vermelho`.

## Contexto e Sintomas

A Etapa 2 ([[MELHORIA-20261209-cogumelos-luz-colorida-etapa-2]]) deu aos cogumelos
vermelho (153) e azul (154) um espectro próprio: o nível viaja no `blockLight` de
sempre e a matiz viaja em três bytes por célula (`blockLightColor`), que o mesher
transforma no atributo `lightHue` e o shader usa na emissão.

O efeito **dependia da posição**. Com o cogumelo em algumas coordenadas a parede
ficava perfeita; em outras a mesma luz aparecia com o nível intacto mas **sem
matiz** — e o shader, na ausência de cor, aplica a curva âmbar (`voxelWarmLight`),
então o azul virava laranja de tocha com **corte reto** exatamente na divisa.
Reproduzido com o `World` real antes de qualquer edição:

| cena | célula do outro lado da divisa |
| --- | --- |
| azul em `x=15`, vizinho em `x=16` | `L5 rgb[0,0,0]` (sem cor) |
| azul em `x=8, z=17` + tocha em `z=5` (chunk `0,0`) | `L4 rgb[0,0,0]` — era `rgb[33,84,168]` |
| azul em `(8,8)` dentro da luz de uma tocha em `(9,8)` | `0` células coloridas no mundo inteiro |
| cogumelo em `x=15, z=8` | cor pintada em `chunk (0,1)` (mundo `z=24`), que **não é** o vizinho |

O nível escalar nunca esteve errado — a falha era toda do canal de cor.

## Causa Raiz

Quatro defeitos no caminho de cor, todos anteriores a qualquer número de
intensidade:

1. **A região não tinha coordenadas.** `propagateBlockLightSpectrum` deduzia a
   grade pelo **número** de chunks: `round(sqrt(n))` colunas e índice
   `cz * colunas + cx`. Nenhum produtor entregava isso: `collectChunkRegion`
   monta a lista com `dx` externo (X e Z **trocados**) e ainda **pula** chunk não
   carregado (a grade quebra), e a edição local entregava caixas 2×1, lidas como
   1 coluna × 2 linhas. O nível atravessava a divisa corretamente; a cor ia para
   o chunk errado — ou nenhum.
2. **A edição local só rodava a cor quando o nível mudava** (`if (changed.size)`).
   Cogumelo colocado **dentro da luz de uma tocha** não alterava uma célula de
   nível, então `changed` ficava vazio e o cogumelo nascia — e morria — sem cor.
3. **A passada local zerava os chunks que mudavam e re-semeava só as fontes
   deles.** Os vizinhos, que não tiveram nível alterado, viravam "chunk vazio":
   a cor de um cogumelo do chunk ao lado sumia ao editar uma tocha no chunk
   (medido: `rgb[33,84,168]` → `[0,0,0]` em `z=15..13`).
4. **O halo do relight de bloco era zerado e reescrito.** `rebuildSkyLight`
   gravava a cor no anel externo (`blockRegion`), cujas fontes de fora não estão
   na lista: a cor da borda externa era apagada e não refazia.

Havia ainda um quinto efeito colateral: um chunk cuja **só cor** mudou não era
remalhado (`lightChanged` ficava falso), então a correção existia no buffer e não
chegava à tela.

## Solução Aplicada (Antes e Depois)

### `world-light-region.js` (só `propagateBlockLightSpectrum`)

| antes | depois |
| --- | --- |
| grade deduzida de `round(sqrt(n))` | cada chunk diz onde está (`cx`, `cz`); a divisa é resolvida por coordenada, ordem e forma da região deixam de importar |
| chunk ausente era invisível para o BFS | chunk fora da região **bloqueia** a luz, como um chunk não carregado bloqueia o nível |
| gravava o halo e apagava o que sobrou | `colorOut[i] = null` = **somente leitura**: lê fontes e oclusão, não é tocado |
| zerava todos os arrays e reescrevia | **reconciliação**: só o que mudou é escrito; `scratch.changedChunks` lista os chunks que mudaram |
| rastro (`painted`) no `scratch` de quem chamou | rastro por **identidade do array** (`WeakMap`), independente do caminho que pintou |
| acumuladores (alguns MB) alocados sempre | alocados só quando existe fonte colorida; sem elas a passada só apaga o rastro |

### `src/core/game.js` (só o caminho de cor)

- `rebuildSkyLight` grava a cor **só no alvo** (`regionIndex`), lê do halo e
  **sempre** roda a passada (sem fonte colorida ela apenas limpa o rastro) e
  marca `lightChanged` nos chunks cuja cor mudou, para remalhar;
- `rebuildLocalLight` passou a chamar a cor quando `changed.size || color` — a
  fila (`queueLocalLight`) agora recebe `color` quando a edição envolve um
  bloco com `lightSpectrum` (cogumelo), e preserva a marca se a mesma célula
  for editada duas vezes antes do quadro de luz;
- `propagateSpectrumRegion` + `emptySpectrumChunk` (a "região esparsa" que fingia
  chunk vazio) viraram `propagateSpectrumAround(x, z)`: caixa de chunks carregados
  cobrindo o alcance da maior fonte colorida + anel de leitura, sem nenhum chunk
  falso.

### O que **não** mudou (deliberado)

- nenhuma constante de emissão: `CAVE_MUSHROOM_LIGHT = 6`, `LIGHT_SPECTRA.red`
  e `LIGHT_SPECTRA.blue` intactos;
- tocha, ciclo dia/noite, céu, luz da mão e a malha da tocha: nenhuma linha
  tocada;
- `PointLight`: continua existindo **uma** só (a do item na mão). O cogumelo
  colocado é luz de **vértice** — a medida real (anel → `torchInfluence` do piso)
  é `0,33 · 0,27 · 0,20 · 0,13 · 0,07 · 0,02 · 0`, contra `0,87` da tocha no 1º
  bloco (38%) e `0,67` a 4 blocos: ilumina o chão, as paredes ao lado e o teto
  com a própria cor, mais delicada e localizada do que uma tocha, e não cria luz
  dinâmica nova (nada de custo de shader nem de FPS).

## Confirmação da Solução

`tests/mushroom-lighting.test.mjs` (25 testes) roda o `World` **real**
(`tests/helpers/world-fixture.mjs`), com malhas reais, e compara tudo com um
**oráculo independente** (BFS em coordenadas de mundo, sem noção de chunk):

- **18 dos 25 falham no código anterior e passam depois** (verificado com
  `git stash` da correção): ordem/da forma da região, caixa 2×1, `colorOut` nulo,
  rastro com scratch trocado, carga em 17 posições críticas (`lx/lz` = `0`,
  `15`, cantos, origem e negativos) para as duas cores, chegada progressiva em
  4 ordens, chunk ausente, terreno em degraus que cruzam a divisa,
  colocar/quebrar/recolocar, troca azul↔vermelho, 15 combinações
  cogumelo+tocha em 3 ordens, edição de tocha no chunk vizinho, cobertura com
  bloco sólido, remalhagem, piso das duas malhas da divisa e brilho;
- `npm test`: **1940/1940**;
- `npm run check`: 467 arquivos + importmap em dia (`npm run stamp` executado
  porque `index.html`, `src/core/game.js` e `world-light-region.js` mudaram);
- custo medido (reconstrução real): o kernel de cor ficou **mais barato**
  (4,42 ms contra 4,83 ms por reconstrução com 6 cogumelos/chunk) e o
  `rebuildLocalLight` de uma tocha mudou de 2,62 ms para 2,59 ms; sem cogumelos
  a passada de cor só apaga rastro e não aloca nada.

## Regra de Evolução para a IA

1. **A região de luz não tem forma, tem coordenadas.** Nunca deduzir a grade de
   chunks a partir do comprimento do array (`sqrt`, `cz*colunas+cx`): ler
   `chunk.cx`/`chunk.cz` e tratar chunk ausente como bloqueio de luz, não como
   "não existe".
2. **Nível é intensidade, matiz é cor** (regra de
   [[BUG-20261209-luz-cogumelos-rgb-etapa-1]]): o relight de cor tem de rodar
   quando a **cor** muda — edição de fonte colorida, mesmo que o `blockLight`
   não mude em nenhuma célula.
3. **Quem não pode ser reescrito entra como somente leitura** (`colorOut[i] =
   null`): apagar e refazer uma região cujas fontes estão incompletas corta a
   luz na borda. Zero exceção, mesmo "só no halo".
4. **O rastro pertence ao dado, não ao chamador** (`WeakMap` por array): dois
   caminhos de relight com `scratch` diferentes não podem confiar no mesmo rastro.
5. **Reconciliar, não zerar**: gravar só o que mudou e devolver a lista de chunks
   alterados — quem consome a cor (malha) precisa ser notificado mesmo quando o
   nível escalar não mudou.
6. **Custo por pilha, não por pressa**: acumuladores do kernel só existem com
   fonte colorida; sem ela, a passada é uma varredura de limpeza.
7. **Nunca adicionar `PointLight` para bloco de mundo**: a única luz dinâmica é
   a da mão (`world-point-lights.js`), e o teste
   `PointLight: continua existindo uma só` trava isso.
