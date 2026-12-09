---
type: bug-report
date: 2026-12-09
status: resolvido
severity: media
component:
  - "[[crack-textures.js]]"
  - "[[world-block-crack.js]]"
tags:
  - voxelcraft
  - mineracao
  - rachadura
  - arte
  - textura-procedural
---

# Corte reto e abrupto das rachaduras nas bordas da face do bloco

Pedido original registrado como `fix/corte-bordas-rachaduras` (a sessão trabalha
na branch fixa `arena/a0130f3c-voxelcraft`, então o nome pedido fica aqui, no
commit e no corpo do PR).

## Contexto e Sintomas

Durante a mineração, nos estágios avançados (sobretudo 7–9), as fissuras que
caminhavam para as bordas superior e laterais da face terminavam **cortadas a
rego**: um sulco grosso (núcleo escuro + rebordo claro de 1 px) interrompido no
meio do traço exatamente na linha do UV (`x = 0`, `x = size`, `y = 0`,
`y = size`), como se a fratura batesse numa parede de vidro. Dois efeitos
compostos:

1. o corte guilhotinado na emenda do tile, que o olho lê como defeito do bloco
   (e não como dano), porque nenhuma fratura real termina cheia numa borda;
2. perto das arestas, a moldura clara do destaque de seleção lavava o contraste
   das pontas que sobravam, apagando justamente o fim da fratura.

Um terceiro sintoma, da mesma família: o ponto de impacto nascia deslocado do
centro (jitter de até ±2,25 px), o que empurrava o leque de ramos para um lado e
multiplicava os ramos que morriam cedo numa borda específica — quase sempre o
topo.

## Causa Raiz

Em `src/textures/crack-textures.js`, o `walk` parava o ramo no limite do tile
(`borderPx`) **sem atenuar nada**: a última amostra antes da aresta carregava a
mesma meia-largura e profundidade de qualquer amostra do meio do quadro, então o
carimbo do sulco chegava cheio à linha do UV. Não havia nenhuma função de
margem, e o nascimento das pontas de aresta não era escalonado — uma fratura
podia encostar na borda já no estágio 4, com o sulco largo. O jitter do impacto
(`(rnd() - 0.5) * 4.5` por eixo) completava o quadro descentrando a rede.

Na integração (`src/world/world-block-crack.js`), o decalque usava
`polygonOffsetFactor/Units = -2` e `renderOrder` padrão (0): viés suficiente para
a face do bloco, mas sem prioridade declarada sobre o passe opaco do terreno —
onde o branco do destaque de seleção ([[world-block-selection.js]]) é desenhado
— deixando as pontas perto das arestas disputarem contraste com a moldura clara.

## Solução Aplicada

- **Impacto centrado e leque equilibrado**: o jitter do ponto de impacto caiu
  para `impactJitterPx = 1.0` px e o leque primário ganhou um giro global
  pequeno sobre o passo exato de `2π / branches` — os seis ramos cobrem os quatro
  quadrantes e crescem equilibrados para cima, para baixo e para os lados.
- **Taper de margem** (`edgeTaper = 14%` do tile, dentro dos 12–15% pedidos):
  `edgeFade(x, y)` mede a distância às quatro bordas e, na faixa, escala a
  meia-largura (`edgeWidthMin = 0.34`) e a profundidade/alfa (`edgeDepthMin =
  0.45`) de cada amostra. A fratura que caminha para a borda afina e esmaece aos
  poucos; o que toca a linha do UV é ponta fina e suavizada.
- **Pontas de aresta só nos estágios 8–9**: o ramo que encosta na aresta tem o
  nascimento da ponta adiado para `edgeBirthMin = 0.86` (+ espalhamento de
  0.06), com o atraso escalado ao longo do ramo (a raiz guarda o próprio
  nascimento, então a ordem monotônica dentro do ramo não muda). Antes disso a
  margem fica limpa.
- **Contrato de acumulação fechado no assado**: quando o sulco alarga e engole
  um pixel que o rebordo iluminava, a composição perdia uma fração invisível de
  alfa; agora cada estágio herda o alfa máximo já visto no pixel — dano não
  regride de um quadro para o seguinte.
- **Prioridade visual sobre a moldura de seleção**: `polygonOffsetFactor` e
  `polygonOffsetUnits` foram para **−3** e a malha ganhou `renderOrder =
  CRACK_TUNING.renderOrder` (2): o decalque compõe à frente do branco do
  destaque (que é do passe opaco do terreno) e depois de céu/nuvem, antes da
  chuva — as pontas não são lavadas pela moldura.
- **Medidas novas em `crackStageStats`**: `edgeLineInk` (pontas visíveis na
  linha da aresta), `edgeLineMaxAlpha` e `edgeLineMaxRun` (a corrida contígua de
  núcleo escuro em cada um dos quatro lados — a "espessura do corte"), além de
  `edgeBandInk` para a faixa de margem.

## Validação

- `tests/block-break-cracks.test.mjs` (16 testes, todos verdes):
  - estágios 0–7 sem nenhuma ponta visível na linha da aresta; 8–9 com pontas
    visíveis finas;
  - em **todos** os estágios, `edgeLineMaxRun <= 2` px de núcleo na linha e
    `edgeLineMaxAlpha <= 65%` do alfa de núcleo — o corte grosso guilhotinado
    não existe mais, medido nos quatro lados;
  - faixa de margem dentro dos 12–15% do tile e impacto a ≤ 1 px do centro, com
    o leque primário cobrindo os quatro quadrantes;
  - `polygonOffset === -3` aplicado em `factor`/`units` e `renderOrder` próprio
    na malha;
  - os contratos anteriores continuam travados: densidade monotônica 0→9, alfa
    por pixel nunca regredindo, reset imediato, hitboxes, luz do voxel e 600
    quadros sem alocação.
- `npm run check` e `npm test` 100% antes do commit; inspeção visual da folha
  sobre pedra confirma as pontas afinando nas margens e o leque centrado.
- Arte e regra documentadas no [[GUIA-DE-ARTE]] §16; a mudança completa está em
  [[MELHORIA-20261209-animacao-rachaduras-quebra]].
