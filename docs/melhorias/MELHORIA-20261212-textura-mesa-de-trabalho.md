---
type: melhoria
date: 2026-12-12
status: concluido
component:
  - "[[world-textures.js]]"
  - "[[world-catalog.js]]"
  - "[[crafting-table-texture.test]]"
  - "[[mesa-trabalho-textura-preview.html]]"
tags: [melhoria, textura, procedural, madeira, bancada, atlas, arte]
---

# Textura procedural da Mesa de Trabalho

## Contexto

A bancada de trabalho (`CRAFTING_TABLE`) era a única peça de mobília que ainda
lia como **plástico marrom**. Comparada às tábuas — que têm veio, junta e sombra
de encaixe —, e à fornalha, que tem chapa com remendo e variação de tom, o tampo
e as laterais da bancada eram cor sólida com jitter de ±2 por pixel.

Medido antes da mudança, com `createTilePixelSource()`:

| Face | Cores distintas | O que isso significava |
| --- | --- | --- |
| `CRAFT_TOP` | 1024 | um valor diferente por pixel, mas **nenhuma fibra** |
| `CRAFT_SIDE` | 648 | jitter de ruído, sem estrutura |
| `CRAFT_BOTTOM` | — | era literalmente `TILE.PLANKS` |

A contagem alta de cores enganava: jitter por pixel dá "sujeira", não "matéria".
O que faltava era **direção** (§13.3 do GUIA-DE-ARTE) — veio longitudinal,
junção entre tábuas, chanfro de luz.

Três problemas de arte, não um:

1. **Madeira chapada.** Nenhuma fibra, nenhum chanfro, nenhuma sombra de junta.
2. **Ferramentas ilegíveis.** As formas da face frontal liam como **garrafas**:
   retângulos verticais sem silhueta e sem contraste de metal.
3. **Face inferior ausente.** `bottom: TILE.PLANKS` — vista de baixo, a bancada
   virava um bloco de tábuas comuns.

## O que mudou

### Paleta própria, derivada das tábuas

`CRAFT_PALETTE` parte da âncora do guia (veio `#7b5b33`, sombra `#977443`,
claro `#caa66a`) e desce para a madeira **tratada e usada** de uma bancada —
mais escura que a tábua crua, porque bancada não é pilha de tábuas novas.
Nenhum tom é cor pura: a faixa fica em 1..254 e o azul nunca supera o vermelho,
exceto no aço das ferramentas — que é frio de propósito, e é o que separa a
lâmina do cabo.

### Fibra com direção

`craftGrain()` combina três camadas: ondulação longitudinal (`sin`, para o veio
não sair reto), grão fino por pixel e **mancha de veio** em escala de 6 px. As
faces usam `horizontal = true/false` conforme a peça — o tampo tem veio na
horizontal em metade dos quadrantes e na vertical na outra, como um tampo
marchetado de verdade.

### Topo: moldura e grade 3×3

De fora para dentro:

- moldura de 3 px com **micro-chanfro iluminado** apenas no topo-esquerda (a
  luz vem de um canto — chanfro em todo o perímetro lê como bisel de plástico);
- canal de encaixe de 1 px entre moldura e miolo;
- miolo de 24 px dividido em **nove quadrantes de 8 px exatos**, cada um com
  tonalidade e orientação de veio próprias;
- o sulco é a última coluna/linha de cada quadrante (7), com **pixel de realce**
  de um lado para ler como rebaixo entalhado e não como traço;
- marca de uso por quadrante, com posição, comprimento e orientação sorteados
  por `hash2(q, …)` — **cada uma diferente**.

### Lateral: bancada autoral

Trave superior reforçada, pernas com cavilha de madeira, painel de tábuas
unidas e faixa de couro com rebite de metal. Presas na faixa, três ferramentas
do próprio Voxelcraft: **serrote** (cabo de tábua + lâmina dentada), **malhete**
(cabeça larga sobre cabo curto) e **formão** (cabo, virola escura, lâmina de
aço). Nada da grade de ferramentas do ícone comercial — a silhueta é própria.

### Fundo: estrutura

`TILE.CRAFT_BOTTOM` (novo, id 60) mostra o encaixe: duas travessas cruzadas com
cavilha no cruzamento e o painel de tábuas entre elas.

O id fica em **60**, não no fim do enum, justamente para não renumerar os tiles
do mundo. Os `iconTile` dos itens são derivados em runtime (`nextTile`) e não
são persistidos em save, então a mudança é segura — verificado.

### Sobre `InstancedMesh` e partículas

O ícone 3D de bloco monta o cubo a partir dos **três tiles** do próprio bloco
(`world-block-icons.js`), então a bancada na hotbar já mostra a grade no topo e
as ferramentas nas laterais, sem mudança de código.

A cor das partículas de quebra **não precisou de ajuste**: `inventory-assets.js`
calcula `blockColors[id]` como a **média do tile lateral** em runtime. Como o
lateral ganhou estrutura e a média continua na mesma família de madeira, as
partículas acompanham sozinhas — e passam a acompanhar de verdade se a paleta
mudar no futuro.

## Arquivos afetados

| Arquivo | O que mudou |
| --- | --- |
| `world-textures.js` | `CRAFT_PALETTE`, `craftGrain`, `craftingTopPixel`, `craftingSidePixel`, `craftingBottomPixel`; três `case` no `switch` |
| `world-catalog.js` | `TILE.CRAFT_BOTTOM: 60`; `CRAFTING_TABLE` passa a mapear `bottom: CRAFT_BOTTOM` |
| `tools/mesa-trabalho-textura-preview.html` | preview: três faces, cubo isométrico e comparação |
| `tests/crafting-table-texture.test.mjs` | 10 testes novos |

## Validação

```text
npm run stamp -> carimbado: index.html.
npm run check -> sintaxe: 497/497 arquivos ok
                 importmap: carimbos em dia
                 tudo em dia.
npm test      -> 2172/2172 (eram 2162; +10)
```

Os testes cobrem: determinismo das três faces; nenhum canal fora de 1..254 e
nenhum preto/branco puro; face predominantemente quente (aço como exceção
declarada); moldura mais escura que o miolo; **dois sulcos por eixo, a 8 px
exatos** (grade 3×3 uniforme); nove quadrantes com tons distintos e desgaste
variado; travessa, faixa de couro e metal na lateral; fundo deixando de ser
`PLANKS`; e o módulo sem `Math.random()`.

## Regra de Evolução para a IA

1. **Contagem de cores não mede textura.** 1024 cores por jitter davam uma
   superfície *suja*, não uma madeira. O que mede matéria é a **variação local
   com direção**: vizinhos diferentes *e* um veio que corre num sentido.
2. **Chanfro é direcional.** Luz de um canto, não em todo o perímetro. Chanfro
   simétrico lê como bisel industrial.
3. **Divisão de grade tem de ser exata.** A primeira versão dividia o miolo em
   8/9/11 px; `dentroX` chegava a 8, a coluna central perdia a marca de uso e o
   tampo lia torto. 24 px ÷ 3 = 8, e o sulco ocupa a última coluna.
4. **Reuso de tile é dívida de arte.** `bottom: PLANKS` economizou um id e custou
   a leitura do bloco visto de baixo.
5. **Teste que mede intenção é frágil.** Os primeiros testes falharam porque
   exigiam "toda coluna de sulco 100% escura" — mas o sulco tem realce de
   propósito. Medir a propriedade (escuro na maior parte, na grade certa) é o
   que prende a arte sem prendê-la errado.

## Lição

A bancada não era "lisa" por falta de pixels — tinha 1024 cores. Era lisa por
falta de **direção**. Trocar ruído por fibra exige decidir para onde a madeira
corre, onde a luz bate e onde a peça se junta; ruído não decide nada, e é por
isso que parece plástico.
