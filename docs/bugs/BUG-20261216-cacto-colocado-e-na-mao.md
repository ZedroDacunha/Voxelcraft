---
type: bug-report
date: 2026-12-16
status: resolvido
area: cactus-rendering
tags: [bug, cacto, deserto, geometria, iluminacao, primeira-pessoa]
---

# Cacto colocado e na mão: forma, espinhos, escala e iluminação

## Contexto e sintomas

O cacto do deserto ficava com a textura lateral esticada nas colunas altas e a
silhueta parecia um poste, sem relevo nos espinhos do atlas. Na mão, o modelo
usava a forma de um saguaro de três blocos em escala uniforme `0,4`, chegando a
`1,2` unidade de altura. Cactos colocados também podiam aparecer escuros: a
instância recebia a luz das células que ocupa, embora o cacto seja sólido e essas
células não sejam alcançadas pela propagação atual.

## Causas raiz

1. `cactusBoxes(height)` descrevia o tronco como uma única caixa alta. O builder
   aplicava o tile lateral inteiro a essa caixa, comprimindo o padrão na largura
   e esticando-o verticalmente.
2. O atlas contém detalhes bege claros de espinhos, mas o modelo tinha apenas
   haste e braços; nada projetava esses detalhes para fora da silhueta.
3. `refreshChunkDecorations` e `refreshDecorationLight` amostravam somente as
   células ocupadas pelo cacto. Como `ID.CACTUS` é sólido, a luz do céu e a luz de
   bloco não se propagam por ele; a leitura permanecia em zero mesmo com luz nas
   faces vizinhas.
4. A geometria-base é compartilhada pelo cache de `createDesertFeatureGeometry`.
   Os caminhos de item, mão e prévia chamavam `.scale()` diretamente nela, o que
   podia redimensionar também a geometria usada pelas instâncias colocadas.

## Solução aplicada

- O tronco agora é construído em segmentos de um voxel, cada um com o próprio
  mapeamento UV. As faces de contato entre segmentos continuam ocultas.
- Foram adicionados espinhos cúbicos pequenos e alternados nos quatro lados.
  Cada face escolhe o UV do tile direcional correspondente: `+X`/`+Z` usam o
  texel `(6, 2)`, `-X`/`-Z` usam `(25, 2)` e as faces `+Y`/`-Y`, `(15, 2)`;
  a face inferior de contato é omitida. O PNG original não foi alterado nem
  duplicado.
- A luz do cacto é calculada pelas quatro células laterais de ar de cada nível,
  mais a célula acima do topo. O máximo de cada nível é promediado pela altura da
  coluna, e a luz é reavaliada quando muda; sondas que cruzam a divisa também
  atualizam o cacto dono do chunk vizinho. A colisão continua sólida.
- `createDesertFeatureDisplayGeometry` clona a geometria compartilhada antes de
  escalá-la. A mão usa um segmento de altura `1` na escala `0,54`; itens dropados
  usam `0,42` e a prévia da bancada `0,22`. Terceira pessoa continua clonando a
  malha da mão sem alterar a geometria.

## Regressões cobertas

`tests/cactus-render.test.mjs` verifica UVs repetidas por segmento, espinhos fora
da haste com texel do atlas conferido por direção, dimensões compactas do cacto
na mão, isolamento da geometria colocada contra escala in-place e iluminação
colocada/atualizada através de uma divisa de chunk — inclusive quando o chunk da
sonda é descarregado. Os testes anteriores de textura, orientação, ícone, colisão
e item segurado permanecem como cobertura de compatibilidade.

## Confirmação

- `node --test tests/cactus-render.test.mjs tests/cactus-textures.test.mjs tests/world-desert.test.mjs tests/player-held-item.test.mjs tests/cave-features.test.mjs tests/cave-speleothems.test.mjs tests/mushroom-model.test.mjs tests/unified-rgb-lighting.test.mjs tests/light-region.test.mjs tests/chunk-cache.test.mjs tests/mesher-worker-pool.test.mjs`: **134/134 aprovados**.
- `npm run stamp`: carimbos do importmap atualizados.
- `npm run check`: **517/517 arquivos** e importmap em dia.
- `npm test`: **2239/2239 aprovados**.

## Regra de evolução

1. Nunca escale in-place uma geometria retornada por um cache compartilhado; faça
   uma cópia para itens, prévias e modelos da mão.
2. Decorações sólidas não podem ler somente as células que ocupam para obter luz;
   amostre suas superfícies expostas e mantenha atualizações corretas na divisa
   entre chunks.
3. Em modelos em voxel, repita os tiles por segmento de altura. Preserve a folha
   original e reutilize seus texels para detalhes adicionais.
