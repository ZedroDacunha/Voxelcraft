---
type: melhoria
date: 2026-12-11
status: concluido
tags: [iluminacao, rgb, voxel, mesher, workers, refactor, performance]
arquivos_principais:
  - "[[world-lighting.js]]"
  - "[[world-light-region.js]]"
  - "[[world-mesher.js]]"
  - "[[world-mesher-worker.js]]"
  - "[[world-mesher-pool.js]]"
  - "[[game.js]]"
---

# Unificação da iluminação RGB e limpeza do game

## Contexto

O motor tinha duas representações paralelas para a luz artificial: `blockLight`
com intensidade escalar e `blockLightColor` com três bytes de matiz. O nível e a
matiz já eram propagados por `world-light-region.js`, incluindo o halo e a
reconciliação de bordas corrigida em [[BUG-20261031-luz-fronteira]], mas cada
consumidor relia os bytes à própria maneira. O `game.js` também tinha leituras
duplicadas para entidades e espeleotemas.

A migração foi feita sem quebrar os contratos de save, os fixtures do `World` ou
o caminho visual já validado em [[MELHORIA-20261209-cogumelos-luz-colorida-etapa-2]].

## O que mudou

### Formato canônico

`src/world/world-lighting.js` agora concentra:

- `packRgbLight`/`unpackRgbLight`: R em bits 8–11, G em bits 4–7 e B em bits
  0–3, quatro bits por canal, em `Uint16Array`;
- `createRgbLightBuffer` e `readPackedRgbLight`;
- `syncChunkRgbLighting`, que atualiza `chunk.blockLightRgb` depois da
  reconstrução regional;
- `getBlockLightEmission` para os blocos emissivos e
  `getHeldLightEmission` para o item segurado;
- `sampleRgbLightingAt`, uma amostragem trilinear reutilizável de céu, intensidade,
  matiz e canais RGB.

Também foi corrigido um defeito encontrado pela nova tabela:
`spectrumColor(null)` devolvia `WARM_COLOR` multiplicado pela escala uma segunda
vez, produzindo `[64516, 64516, 64516]` para a tocha. A fonte quente agora volta
corretamente a `[254, 254, 254]`.

A matiz antiga continua disponível como view de compatibilidade para o shader e
para saves. `blockLight` escalar não foi convertido em um campo de significado
diferente: ele continua sendo a intensidade usada pelo BFS; `blockLightRgb` é o
pacote canônico dos três canais. Assim não há truncamento de B nem mudança de
interpretação dos saves antigos.

### Mesher e workers

`extractChunkMeshSnapshot` passa a incluir `lightRgb` no halo completo. O array
viaja em `SNAPSHOT_KEYS`, no `snapshotBuffers` do worker e no recycle do pool. O
pool usa `Uint16Array` especificamente para `lightRgb`, em vez de reconstruir o
buffer como `Uint8Array`.

A matiz legada continua sendo transportada junto, portanto a geração inicial e a
remalha incremental produzem os mesmos vértices que antes, agora com o pacote RGB
disponível para os consumidores canônicos.

### `game.js`

- `Chunk` ganha `blockLightRgb` e o alias morto `blockLightColorFlat` foi removido;
- `rebuildSkyLight` e `rebuildLocalLight` sincronizam o pacote depois da
  propagação;
- `spectrumSourceAt` usa `getBlockLightEmission` em vez de chamar a tabela antiga
  diretamente;
- `readObjectLight` e a leitura de luz dos espeleotemas usam `readRgbLightCell`,
  eliminando as duas implementações manuais de normalização de matiz;
- `sampleVoxelLight` virou uma fachada de `sampleRgbLightingAt`, preservando o
  formato de saída antigo (`deepEqual` dos consumidores existentes). Quem precisa
  de `rgb`/`packed` usa a API nova.

Não houve alteração no teto de uma `PointLight` na mão, na propagação escalar,
na separação entre fogo pulsante e bioluminescência estável ou na curva de luz
dos cogumelos colocados.

### PWA

`world-point-lights.js` entrou na casca explícita do service worker porque agora
é uma dependência transitiva da API canônica usada pelo grafo do mesher. O
importmap foi atualizado com `npm run stamp`.

## Arquivos afetados

| arquivo | mudança |
| --- | --- |
| `src/world/world-lighting.js` | formato Uint16, emissores, sincronização e amostragem RGB |
| `src/core/game.js` | buffer canônico, emissores unificados, remoção de leituras duplicadas |
| `src/world/world-mesher.js` | `lightRgb` no snapshot e no halo |
| `src/world/world-mesher-worker.js` | repasse do `lightRgb` no retorno |
| `src/world/world-mesher-pool.js` | reciclagem preservando `Uint16Array` |
| `world-light-spectrum.js` | correção da conversão da fonte quente |
| `service-worker.js` | dependência offline de `world-point-lights.js` |
| `tests/helpers/world-fixture.mjs` | bindings da API canônica no `World` real |
| `tests/unified-rgb-lighting.test.mjs` | nova suíte de nove testes |
| `index.html` | hashes do importmap |

## Validação

A nova suíte `tests/unified-rgb-lighting.test.mjs` cobre:

- round-trip de todos os canais em 16 bits, incluindo valores acima de um byte;
- emissão de tocha, fornalha, cogumelos e itens segurados;
- sincronização sem apagar nível ou matiz;
- amostragem reutilizável e mistura vermelho + azul + âmbar;
- transferência do `Uint16Array` completo no snapshot e no worker, com paridade
  de vértices entre worker e thread principal;
- quebra de fontes luminosas sem resíduo RGB ou de matiz;
- consumo compartilhado por partículas e criaturas;
- ausência do alias morto e o limite de uma `PointLight`.

Resultados finais:

- `npm run stamp`: hashes atualizados;
- `npm run check`: 472 arquivos verificados e importmap em dia;
- `npm test`: **1990/1990** aprovados, incluindo `glow-mushrooms`,
  `light-dither`, `point-lights`, `player-torch-lighting`,
  `break-particles-lighting`, `pwa`, `cache-versioning` e `hygiene`.
