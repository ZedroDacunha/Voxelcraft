# TESTES: poda iterativa e halo real nas divisas das cavernas

- **Data:** 08/12/2026 (cobertura da correção em [BUG-20261208-ilha-borda-chunk-cavernas](../bugs/BUG-20261208-ilha-borda-chunk-cavernas.md))
- **Status:** implementado
- **Arquivos:** `tests/caves.test.mjs` (2 testes novos, 1 atualizado), `tests/terrain-worker.test.mjs` (lista de dependências do worker)

## Por que

A poda anterior era testada **dentro de um único chunk**: o teste montava uma
câmara, espalhava fragmentos e conferia quem sobrevivia. Como a implementação
tratava a divisa `x = 0/15`, `z = 0/15` como âncora, nenhum teste conseguia ver
o defeito — a ilha encostada na fronteira "passava" justamente pela regra errada.
Faltava também cobrir o efeito cascata (remover um bloco e órfar o vizinho).

## O que ficou coberto

| Situação | O que o teste exige |
| --- | --- |
| grade contínua `3 × 3` chunks (`48 × 64 × 48`) | **zero** componentes de 1–11 blocos de pedra/minério desconectados no ar, por 6 vizinhos, que não encostem em material estrutural nem na borda do mundo — em duas seeds (`18473`, `991`) |
| divisas internas | os componentes varridos têm `touchesDivisa` registrado; a asserção não depende mais de "estar na borda = preservado" |
| ilha sintética de 1 bloco em `x = 0` com ar no chunk **e** no halo | removida |
| aglomerado sintético de 2 blocos em `x = 15` com ar no chunk **e** no halo | removido |
| ponta vertical de 2 blocos pendurada no teto | os dois saem: o inferior pela Etapa B (>= 5 `AIR`) e o superior no pass seguinte, em cascata |
| piso onde o jogador pisa (sólido abaixo, ar acima) | preservado, junto com o suporte |
| tampo de pedra sob bolsão de `GRAVEL`, isolado no ar | preservado pela Etapa B (apoio estrutural acima) e o cascalho continua intacto |
| fundo do mundo | `y <= 2` continua `STONE` em todas as colunas |
| limiar de ancoragem | cacho de 10 blocos sai; bloco compacto `2 × 2 × 3` (12 voxels) fica |
| ancoragem real na divisa | bloco em `x = 0` ligado ao maciço (vizinhos sólidos) permanece — a divisa não ancora sozinha, a massa ancora |
| propagação de âncora | componente compacta ligada ao maciço pela borda é preservada por inteiro |
| paridade main/worker | o código serializado do worker contém `HALO = 4`, `MIN_ANCHORED_COMPONENT_SIZE = 12`, `MAX_PRUNE_PASSES = 4`, `caveHaloSolid`, `fillCaveHaloColumn`, `caveNeighborIsAir`, `caveCellHasAir`, `isCavePruneRock`, `isCavePruneWater` e `pruneFloatingCaveRocks`; chunks `[0,0]`, `[3,-2]`, `[-7,11]`, `[-2,3]`, `[4,-1]` saem byte a byte iguais nos dois caminhos |

## Como o teste da grade 3×3 funciona

Os 9 chunks são gerados com o mesmo `TerrainGenerator` (portanto com a poda
real, halo incluído) e copiados para um volume único. A varredura faz BFS de 6
vizinhos sobre o volume inteiro e classifica cada componente:

- **tamanho** (`1..11` = candidato a ilha);
- **`touchesStructural`** — encostou em bloco que não é pedra/minério/água
  (grama, terra, areia, cascalho, tronco): apoio legítimo, não é ilha;
- **`touchesEdge`** — alcançou a borda do mundo montado (`x`/`z` = `0` ou `47`),
  onde não há vizinho para conferir; fora do escopo da asserção.

Qualquer componente com `1 <= tamanho <= 11` e sem as duas âncoras acima faz o
teste falhar, listando tamanho, posição e se tocava divisa. Na implementação
anterior o teste falha com ilhas de 1 bloco em `15,5,4`, `17,7,15`, `17,9,16`,
`16,10,1` e `31,10,5` (todas `touchesDivisa: true`) — exatamente o falso
positivo da fronteira. Numa varredura maior (`5 × 5` chunks, cinco seeds) a
implementação anterior deixava **111** ilhas, todas de 1–2 blocos e todas
tocando divisa; com a correção, **0**
(detalhes em [BUG-20261208-ilha-borda-chunk-cavernas](../bugs/BUG-20261208-ilha-borda-chunk-cavernas.md)).

O segundo bloco do teste isola a regra da divisa: cria um chunk só de pedra com
câmara de ar interna e um `shouldCarve` sobrescrito que devolve **ar** para todo
o halo (`y` entre 4 e 20). Sem massa real do outro lado, a ilha de 1 bloco em
`x = 0` e o par em `x = 15` têm de sumir.

## Validação

```bash
npm run check   # sintaxe 345/345 arquivos + importmap em dia
npm test        # 1741 testes, 0 falhas
```

Desempenho da geração com o halo memoizado por coluna: **2,87 ms/chunk**
(64 chunks, seed `18473`, JIT aquecido) contra **3,19 ms/chunk** medidos na
implementação anterior — sem regressão. Varredura ampla de conferência
(`5 × 5` chunks × 7 seeds = 175 chunks): **0** ilhas de 1–11 blocos, contra
**111** na implementação anterior.
