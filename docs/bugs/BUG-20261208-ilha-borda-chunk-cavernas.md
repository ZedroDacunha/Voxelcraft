---
type: bug-report
date: 2026-12-08
status: resolvido
severity: media
component:
  - "[[Geração de cavernas]]"
  - "[[Terreno procedural]]"
tags:
  - bug-report
  - voxel
  - cavernas
  - geração-procedural
  - fronteira-de-chunk
  - bfs
---

# Ilhas de 1–2 blocos na divisa de chunk e poda iterativa das cavernas

## 📌 Contexto e Sintomas

Depois da primeira poda de pedras flutuantes
([BUG-20261208-pedras-flutuando-cavernas](BUG-20261208-pedras-flutuando-cavernas.md))
continuaram aparecendo blocos e colunas de **1 a 2 `STONE`** suspensos no vazio
das cavernas — quase sempre encostados nas divisas `x = 0`, `x = 15`, `z = 0` ou
`z = 15`, e algumas pontas penduradas no teto que sobravam depois de um bloco
vizinho ser removido.

Medição que reproduz o sintoma: grade contínua de `5 × 5` chunks
(`80 × 64 × 80`) varrida com BFS de 6 vizinhos, contando componentes de
pedra/minério de 1 a 11 blocos que não encostam em material estrutural nem na
borda do mundo.

| Seed | Ilhas de 1–11 blocos | Tocando divisa de chunk | De 1–2 blocos |
| --- | --- | --- | --- |
| 18473 | 16 | 16 | 16 |
| 991 | 25 | 25 | 25 |
| 7781 | 29 | 29 | 29 |
| 424242 | 26 | 26 | 26 |
| 1 | 15 | 15 | 15 |
| **total** | **111** | **111 (100%)** | **111 (100%)** |

Ou seja: todo caso residual era um bloco (ou par) encostado numa divisa
`x = 0/15` ou `z = 0/15`. Depois da correção, a mesma varredura nas mesmas cinco
seeds devolve **0** ilhas.

## 🔍 Causa Raiz

Três defeitos independentes, todos na poda:

1. **Falso positivo na divisa.** `visitCavePruneNeighbor()` marcava
   `anchored = true` para qualquer vizinho fora do chunk (`nx < 0`, `nx >= 15`,
   `nz < 0`, `nz >= 15`) e o BFS repetia a regra ao visitar `px === 0 ||
   px === CHUNK_SIZE - 1`. A fronteira era tratada como *halo conservador*, mas
   o efeito prático era o oposto: uma ilha de 1–2 blocos que encostasse na
   divisa nunca era removida, ainda que o chunk vizinho tivesse **ar** naquela
   posição. A divisa virou um esconderijo.
2. **Limiar baixo e busca interrompida cedo.** `MAX_COMPONENT_CHECK = 10`
   preservava cachos de 10–11 blocos e a condição `allExposed` deixava passar
   componentes encostados em água.
3. **Poda de passe único.** A limpeza rodava uma vez. Remover um bloco de uma
   ponta podia deixar o vizinho sozinho no ar (ilha nova de 1–2 blocos) sem
   que ninguém reavaliasse o resultado — nem no mesmo chunk, nem no vizinho.

## 🛠️ Solução Aplicada

Tudo em [`world-caves.js`](../../world-caves.js), sem nenhuma alocação no loop
quente (os buffers `pruneVisited`, `pruneQueue` e `pruneHalo` já nascem
pré-alocados no `CaveGenerator`, dimensionados para `24 × H × 24`).

### 1. Halo real através das fronteiras (`HALO = 4`)

O BFS passa a operar num volume estendido `ext = CHUNK_SIZE + 2 * HALO = 24` em
X e Z (`24 × WORLD_HEIGHT × 24`), com o chunk no centro (`ex = lx + 4`). O halo
é preenchido pela **mesma função determinística pura** da escavação —
`heightAt`, `riverStrengthAt`, `baseHeightAt`, `biomeAt`, `shouldCarve` e
`hash2` — reproduzindo inclusive a regra de entrada em encosta
(`surfaceDrop >= 4`, `river < 0.42`, célula 12×12), o topo estrutural
(`y > maxY`) e o teto protegido sob areia/cascalho das margens e desertos.

- A coluna do halo é preenchida **sob demanda** e memoizada (`2` = desconhecida
  em `caves.pruneHalo`): a poda só paga o ruído 3D das colunas que o BFS
  realmente alcança. Custo medido (64 chunks, seed `18473`, JIT aquecido):
  **2,87 ms/chunk** contra 3,19 ms/chunk da versão sem halo — ou seja, sem
  regressão. A primeira implementação, que preenchia o halo inteiro de saída
  (320 colunas × 64 níveis de ruído 3D por chunk), custava 5,66 ms/chunk e foi
  descartada em favor do memo por coluna.
- Ancora **apenas** quem alcançar a borda externa do halo (`ex`/`ez` em `0` ou
  `23`, isto é, `-4` ou `19` em coordenadas locais do chunk) **ou** atingir
  `MIN_ANCHORED_COMPONENT_SIZE = 12` voxels sólidos conectados. As divisas
  `0`/`15` deixaram de ser critério.
- Água (fonte e os 7 fluxos) não ancora: não é suporte estrutural. Terra,
  grama, areia, cascalho, tronco e o sólido do halo ancoram — é massa real do
  vizinho.

### 2. Conectividade estritamente ortogonal (6 faces)

Só `+X, -X, +Y, -Y, +Z, -Z`. Nenhum vizinho de aresta ou de vértice entra na
busca: blocos que se tocam apenas pela quina parecem flutuar no ar mesmo
estando "conectados".

### 3. Poda iterativa em cascata (`MAX_PRUNE_PASSES = 4`)

```js
for (let pass = 0; pass < MAX_PRUNE_PASSES; pass++) {
    let removed = 0;
    visited.fill(0);
    // Etapa A: componentes < 12 sem alcançar a borda externa do halo
    // Etapa B: pontas de 1 bloco (STONE com >= 5 vizinhos AIR), piso preservado
    if (removed === 0) break;
}
```

- **Etapa A** remove componentes de pedra/minério com menos de 12 voxels que não
  alcancem a borda externa do halo nem encostem em material estrutural ou no
  fundo `y <= 2`. Componentes ancorados propagam a marca (`visited = 2`) para
  que buscas seguintes que os toquem também preservem.
- **Etapa B** remove saliências de 1 bloco: `STONE` com **>= 5** vizinhos
  cardeais `AIR`. Duas proteções:
  - **piso** — se o bloco de baixo é sólido (não ar, não água), não é ponta
    pendurada e permanece, exatamente onde o jogador pisa;
  - **apoio estrutural** — se qualquer um dos 4 lados ou o topo é material
    estrutural (grama, terra, `SAND`, `GRAVEL`, tronco, ou sólido do halo =
    massa real do vizinho), o bloco permanece. Sem isto a poda derrubaria a
    tampinha de pedra que sustenta um bolsão de areia/cascalho, furando o teto
    protegido que a etapa de escavação acabou de garantir.
  `caveNeighborKind()` classifica cada vizinho em ar / água / pedra-minério /
  estrutural, então as duas regras saem de uma única leitura por face.
- O loop repete até estabilizar (máximo 4 passes, early-break quando
  `removed === 0`), então remover uma ponta nunca deixa uma ilha órfã de 1–2
  blocos no mesmo chunk.

### 4. Ordem no pipeline

`TerrainGenerator.fill()` → terreno + veios de minério (`OreGenerator`) →
`carveCavesForChunk()` (escavação **com** a proteção de teto sob `SAND`/
`GRAVEL`) → `pruneUnsupportedCaveOres()` (minério sem apoio vira `STONE`) →
`pruneFloatingCaveRocks()` (poda iterativa com halo, que limpa pedra **e**
minério juntos) → vegetação. Assim não sobram "tampinhas" isoladas de 1–2
blocos sob bolsões de areia/cascalho, e nenhum minério flutuante escapa da
poda. O fundo `y <= 2` permanece intacto em todas as etapas (a escavação começa
em `y = 3`, a poda também, e o halo marca `y <= 2` como sólido).

### 5. Paridade main/worker

`world-terrain-worker.js` injeta agora `HALO`, `MIN_ANCHORED_COMPONENT_SIZE`,
`MAX_PRUNE_PASSES`, `isCavePruneRock`, `isCavePruneWater`, `fillCaveHaloColumn`,
`caveHaloSolid`, `caveNeighborIsAir`, `caveCellHasAir` e
`pruneFloatingCaveRocks`. O helper antigo `visitCavePruneNeighbor` (que
continha o falso positivo da divisa) foi removido. O teste de paridade
byte a byte continua valendo para `[0,0]`, `[3,-2]`, `[-7,11]` e
`[18473,0,0]`, `[18473,-2,3]`, `[991,4,-1]`.

## ✅ Validação

- `tests/caves.test.mjs`
  - **novo:** *poda em cascata remove pontas e não deixa ilha órfã de 1–2
    blocos* — ponta vertical de 2 blocos pendurada no teto sai em cascata; o
    piso com suporte permanece; `y <= 2` intacto.
  - **novo:** *grade 3×3 contínua não deixa ilhas de 1–11 blocos nas divisas
    (halo real)* — gera `3 × 3` chunks adjacentes num volume único de
    `48 × 64 × 48` e exige **zero** componentes de 1–11 blocos desconectados no
    ar (6 vizinhos), sem tocar material estrutural nem a borda do mundo; depois
    verifica ilhas sintéticas de 1 e 2 blocos encostadas nas divisas oeste e
    leste, com halo de ar, sendo removidas.
  - **atualizado:** *poda ilhas subterrâneas pequenas e preserva componentes
    ancorados* — limiar 12 (cacho de 10 sai, bloco compacto 2×2×3 = 12 fica) e
    a divisa só preserva quem tem conexão real com o maciço.
- `tests/terrain-worker.test.mjs` — a lista de dependências do worker inclui as
  novas funções e constantes da poda.
- Ambos os testes novos **falham** na implementação anterior (ilhas de 1 bloco
  com `touchesDivisa: true`), ou seja, cobrem exatamente a regressão.

```bash
npm run check   # sintaxe 345/345 + importmap em dia
npm test        # 1741 testes, 0 falhas
```

## 🤖 Regra de Evolução para a IA

> Fronteira de chunk **não é** âncora: é apenas o limite do buffer. Para decidir
> suporte em geração procedural por chunk, avalie a conectividade num volume
> estendido (halo) preenchido pela mesma função determinística pura do gerador e
> ancore só na borda externa do halo ou por tamanho mínimo do componente. Use
> vizinhança ortogonal (6 faces), poda iterativa em cascata até estabilizar
> (com early-break), preserve piso e fundo, memoíze o halo por coluna para não
> pagar ruído 3D à toa, reutilize buffers tipados e injete toda função nova no
> worker para manter a paridade byte a byte.

## 🔗 Relações

- [[BUG-20261208-pedras-flutuando-cavernas]]
- [[TESTES-20261208-poda-iterativa-cavernas]]
- [[MELHORIA-20261208-cavernas-naturais]]
- [[world-caves.js]]
- [[world-terrain.js]]
- [[world-terrain-worker.js]]
- [[world-ore-generation.js]]
