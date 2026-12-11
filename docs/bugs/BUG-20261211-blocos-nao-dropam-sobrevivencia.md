---
type: bug-report
date: 2026-12-11
status: resolvido
component:
  - "[[game.js]]"
  - "[[game-state.js]]"
  - "[[game-block-actions.js]]"
  - "[[survival-block-drops.test]]"
tags: [bug, drops, sobrevivencia, modularizacao, geometria, mesher, setter]
---

# Blocos quebrados não dropam no modo sobrevivência

## Contexto e Sintomas

Ao quebrar qualquer bloco no modo **sobrevivência**, a célula sumia, as
partículas e o som saíam normalmente, mas **nenhum item caía no chão** — nem
terra, que tem 100% de chance de drop.

O sintoma enganava em três frentes:

1. A tabela de drops do catálogo estava **correta** (terra → terra, grama →
   terra, pedra → pedregulho, minérios → item próprio).
2. O portão do drop em `breakBlock` estava **correto**:
   `if (!isCreative() && harvest && drop && Math.random() < dropChance)`.
3. A física dos itens no chão (`updateItemEntities`) era **chamada** a cada
   quadro, e o laço de mineração atingia `mining.progress >= 1` e chamava
   `breakBlock`.

Ou seja, todas as peças visíveis funcionavam — o item simplesmente nunca
existia.

## Causa Raiz

Uma ponta solta da modularização de 2026-12-11
([[MELHORIA-20261211-modularizacao-game-core]]): o `game-state.js` precisa
montar a malha do drop com dois construtores de geometria que **moram no
mesher**, mas o mesher é criado no `game.js` — e os dois módulos não podem se
importar (o estado é raiz do grafo, o `game.js` está acima dele).

A solução arquitetural foi o estado guardar os construtores em variáveis e
receber o valor por setter:

```js
// src/core/game-state.js
export let buildSpriteGeo = null;
export let buildCubeGeo = null;
export let buildHeldBedGeo = null;
export function setBuildSpriteGeo(valor) { buildSpriteGeo = valor; }
export function setBuildCubeGeo(valor) { buildCubeGeo = valor; }
export function setBuildHeldBedGeo(valor) { buildHeldBedGeo = valor; }
```

O `game.js` criava o mesher e desestruturava os três — mas **nunca chamava os
setters**:

```js
// src/core/game.js (antes da correção)
const mesher = createMesher(THREE, { /* ... */ });
const { buildCubeGeo, buildSpriteGeo, buildHeldBedGeo } = mesher;   // só locais
// nenhum setBuildCubeGeo(buildCubeGeo) — ficaram null para sempre
```

Com os três presos em `null`, `getItemGeometry()` — chamado por
`spawnItemEntity` **antes** do `itemEntities.push` — lançava:

```text
TypeError: buildCubeGeo is not a function
```

A exceção abortava `breakBlock` naquele ponto exato, depois de o bloco já ter
sido removido do mundo e antes de o item ser empilhado. Resultado: bloco
quebrado, drop perdido, sem erro visível na tela.

### Alcance real

O mesmo defeito atingia mais dois caminhos, todos pelo mesmo par
construtor-nulo:

| Caminho | Construtor | Sintoma |
| --- | --- | --- |
| `spawnItemEntity` → `getItemGeometry` | `buildCubeGeo` / `buildSpriteGeo` | **nenhum bloco dropa** |
| `refreshHeldItem` (bloco na mão) | `buildCubeGeo` | item na mão sem malha |
| `refreshHeldItem` (cama na mão) | `buildHeldBedGeo` | cama na mão sem malha |

### Por que os testes não pegaram

- Os testes de **texto** (`readCoreSource`) acham o nome `buildCubeGeo` no
  lugar, então o trecho parecia ligado.
- O test loader do núcleo (`game-core-load`) importa só os cinco módulos, sem
  o `game.js` (que abre WebGL) — então a ligação nunca era exercitada.
- Nenhum teste chamava `getItemGeometry` nem `spawnItemEntity`.

## Correção

`src/core/game.js` passou a **repassar ao estado** o que o mesher devolve,
logo depois de criá-lo:

```js
const { buildCubeGeo, buildSpriteGeo, buildHeldBedGeo } = mesher;
setBuildCubeGeo(buildCubeGeo);
setBuildSpriteGeo(buildSpriteGeo);
setBuildHeldBedGeo(buildHeldBedGeo);
```

Os três setters entraram no import de `./game-state.js`. Nada mais mudou: o
portão do drop, as regras de ferramenta ([[world-tool-rules.js]]), a tabela do
catálogo ([[world-catalog.js]]) e o comportamento do modo criativo continuam
intactos.

## Testes

Novo [[survival-block-drops.test]], 8 casos:

1. **Terra, grama, madeira, areia e cascalho** dropam em sobrevivência com a
   mão vazia.
2. **O item que cai é o da tabela**, não o bloco quebrado (grama → terra,
   pedra → pedregulho), e todo `drop` do catálogo existe em `ITEMS`.
3. **Pedra e minérios** respeitam [[world-tool-rules.js]]: sem picareta não
   colhem nem dropam (e o tempo de quebra cai na penalidade de 5×), com
   picareta de tier suficiente colhem e dropam.
4. **Chance de drop**: folhas caem a 6%, o resto sempre.
5. **Criativo não gera drop nenhum**, sobrevivência gera.
6. **`getItemGeometry` de verdade**, no carregador do núcleo: sem a ligação
   estoura em todos os três caminhos; com ela, desenha bloco, sprite e cama.
7. **Contrato da modularização**: o `game.js` importa e chama os três setters
   depois do `createMesher` — a guarda que impede a regressão.

O teste 6 reproduz o defeito original (`TypeError: buildCubeGeo is not a
function`) e prova a correção no mesmo código que roda em produção.

## Validação

- `npm run stamp` → `carimbado: index.html.`
- `npm run check` → `sintaxe: 484/484 arquivos ok` e `importmap: carimbos em dia`
- `npm test` → **2059/2059**, sem falhas (eram 2051 antes do teste novo)

## Lição

Setter exportado e nunca chamado é um `null` silencioso. O compilador não
reclama porque a variável **existe**; o teste de texto não reclama porque o
nome **está lá**. O que pega o problema é exercitar o caminho real — importar o
módulo e chamar a função que usa o valor. Foi o que o teste 6 passou a fazer.
