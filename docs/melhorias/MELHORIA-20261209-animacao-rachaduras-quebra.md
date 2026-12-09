---
data: 2026-12-09
status: implementado
tipo: gráficos e arte
esfera: mundo
arquivos_principais:
  - src/textures/crack-textures.js
  - src/world/world-block-crack.js
  - src/core/game.js
  - world-break-particles.js
  - tools/rachaduras-preview.html
  - tests/block-break-cracks.test.mjs
tags: [mineracao, rachadura, textura-procedural, arte, iluminacao, performance]
---

# Animação e arte das rachaduras ao quebrar blocos

9 de dezembro de 2026 · A progressão de dano da mineração deixa de ser um carimbo
preto de dez células e vira **matéria quebrando**: uma única rede de fraturas que
se estende golpe a golpe, com sulco profundo, rebordo de luz de 1 px, opacidade
contínua, pulso de impacto a cada batida do braço e cor que acompanha a luz do
voxel mirado. O pedido original vivia em `feat/animacao-rachaduras-quebra`; esta
sessão trabalha na branch fixa `arena/a0130f3c-voxelcraft`, então o nome pedido
fica registrado aqui, no commit e no corpo do PR.

## Contexto

O decalque antigo (`createCrackCanvas` em `src/textures/crack-textures.js`,
consumido direto por `src/core/game.js`) desenhava sete ramificações numa grade
de células de 2 px e pintava tudo com um único `rgba(0,0,0,0.7)`: traço preto
chapado, sem profundidade, sem relação com a luz, sempre num cubo `1.003` —
inclusive em volta de camas, portas e estalactites, cujas hitboxes não são um
cubo. A troca de estágio era discreta e seca (`offset.x = floor(progress*10)/10`)
e nada reagia ao golpe do braço: o som da batida existia
([[world-audio]]/`playMiningHits`), mas a fratura não.

As regras de arte do projeto ([[GUIA-DE-ARTE]] §12–§14) pedem o contrário:
relevo com luz de cima/esquerda, PRNG com seed fixa (§13.1), nada de cor pura ou
estourada (§13.2) e coerência entre mundo, ícone e UI (§15). Rachadura é sulco na
matéria — e sulco tem fundo e rebordo, não contorno.

## O que mudou

**Textura (`src/textures/crack-textures.js`, reescrito).** Folha de
`320×32` (10 quadros de `32×32`, o passo do atlas), assada **uma vez** em cache
singleton (`crackSheet()`), sem DOM e sem `Math.random()`: só `mulberry32(77)` e
`hash2`. A fratura é **uma rede só** — ponto de impacto, seis ramificações
primárias em zigue-zague (onda em volta do rumo + kinks ocasionais, para a linha
andar em vez de enrolar), fissuras finas, linhas de clivagem secundárias e
terciárias, e bolsões/lasca no núcleo. Cada amostra carrega `birth` (progresso em
que nasce), meia-largura e profundidade, então o estágio *n* contém o *n−1*
inteiro: a tinta de qualquer pixel só cresce (testado). Os três atos pedidos
saem daí: 0–2 trincas finas irradiando do impacto, 3–6 clivagem rumo às bordas,
7–9 sulco aberto com bolsões escuros e fraturas encostadas nas arestas do quadro.
Profundidade por composição: núcleo quase-preto azulado semitransparente
(sombra, não preto fechado) + **dois rebordos de 1 px** — claro no lado que pega
luz (baixo/direita), escuro no oposto — o par gravura/relevo do §5 invertido,
porque sulco não é aresta erguida. A folha vira `DataTexture` Nearest sem mipmap
(`getCrackTexture`, origem inferior como a máscara de areia); `createCrackCanvas`
fica só para ferramentas.

**Animação (`src/world/world-block-crack.js`, novo).** O decalque passa a ser um
módulo com contrato próprio:

- *Estágio + curva contínua*: `crackStageFor(progress)` escolhe o quadro e
  `crackOpacity(progress, pulse)` sobe de `0.34` a `0.96` numa curva que mistura
  ease e linear — sem salto seco entre quadros;
- *Pulso de golpe*: cada batida do braço (`countStrikes` em
  [[world-hand-animation]]) soma pulso que decai com τ ≈ **90 ms**, reforçando
  opacidade e dando micro-escala de 2,2% na caixa; e cospe **2–3 lascas** da face
  atingida pela nova opção `origin`/`direction` de `spawn` em
  [[world-break-particles]];
- *Luz do voxel*: a cor vem de `sampleVoxelLight` amostrada **na face miradas**
  (meio voxel para fora), suavizada com o mesmo τ = 100 ms da luz do jogador e
  convertida pela fórmula dos blocos em queda (`BLOCK_LIGHT_GAIN`/`MAX`, calor de
  tocha, frio de noite), cortada em `lightCeiling = 1` para nunca estourar o teto
  de arte;
- *Hitbox real*: cubo para blocos cheios (pedra, terra, minério, fornalha, baú,
  folhas); união das caixas de `cachedBlockShapes` para cama e porta; o cone do
  `roll` das cavernas (`world.speleothemRollFor`, o mesmo do render) para
  estalactites/estalagmites, cobrindo inclusive a célula do par; e **nada** para
  o que não tem volume (tocha, flor, muda, cogumelo, água) — cubo de rachadura
  flutuando em volta de um cabo de tocha lê como defeito;
- *Rotação discreta de UV*: 0/90/180/270° por face, derivados de
  `hash3(x, y, z, face)` — blocos vizinhos não mostram a fratura carimbada;
- *Reset imediato*: `clear()` esconde e zera no mesmo quadro (soltar o botão,
  trocar de alvo, quebrar, abrir inventário/chat, dormir, morrer — o portão
  `updateCrackVisual` no `game.js` cobre todos);
- *Zero alocação no rAF*: geometria, textura, atributo de UV, `Color`, objetos
  de luz e arrays de lasca nascem uma vez; o laço só escreve números
  (`polygonOffsetFactor/Units = -2`, `transparent`, `depthWrite: false`).

**Jogo (`src/core/game.js`).** `createCrackAssets` agora monta o módulo e liga os
provedores do jogo (luz, `daylightForObjects`, `getBlockFacing`,
`speleothemRollFor`, lascas); `updateMining` só aponta o alvo e o progresso;
`updateHand` avisa os golpes; `updateCrackVisual(dt)` fecha o quadro depois de
`updateHand`. `cachedBlockShapes` e `cellYSpan` ganharam `export` para o módulo
ler as formas sem duplicar cache.

**Empacotamento.** `service-worker.js` lista os dois módulos e a prévia no
`MINIMUM_SHELL` e sobe para `v64`; `npm run stamp` recarimbou `index.html`.

## Arquivos afetados

- `src/textures/crack-textures.js` — reescrito: rede única, sulco+rebordo, singleton, `DataTexture`, estatísticas por estágio;
- `src/world/world-block-crack.js` — novo: curva de opacidade, pulso, luz, hitboxes, rotação de UV, reset;
- `src/core/game.js` — integração (`createCrackAssets`, `updateMining`, `updateHand`, `updateCrackVisual`, `speleothemRollForCrack`);
- `world-break-particles.js` — `spawn(..., { origin, direction })` para o farelo do golpe;
- `src/world/world-mesher.js` / `src/world/world-cave-speleothems-render.js` — `cachedBlockShapes` e `cellYSpan` exportados;
- `tools/rachaduras-preview.html` — novo: 10 estágios lado a lado + simulação animada (Pedra, Madeira, Minério de Diamante, Terra) com velocidade de ferramenta e luz dia/tarde/noite/caverna/tocha;
- `tests/block-break-cracks.test.mjs` — novo: 14 testes do contrato inteiro;
- `tests/block-sounds.test.mjs` — regex atualizada para a cadência que agora também pulsa a rachadura;
- `service-worker.js`, `index.html` — casca offline e carimbos;
- `GUIA-DE-ARTE.md` — §16, a régua de arte das rachaduras.

## Validação

- `npm run check`: **462/462** arquivos (sintaxe + importmap/carimbos em dia);
- `npm test`: **1827/1827**, incluindo os 14 novos
  (`tests/block-break-cracks.test.mjs`): folha 320×32 singleton e determinística
  (dois assados idênticos, seed diferente ⇒ desenho diferente); densidade de
  tinta monotônica 0→9 com cobertura < 5% no estágio 0, arestas só no fim e
  rebordo de 1 px presente; alfa por pixel nunca regredindo entre estágios;
  curva de opacidade monotônica e contínua; pulso decaindo a zero em ~1 s com
  micro-escala indo e voltando; reset imediato nos quatro caminhos; hitbox de
  cubo/cama/porta/cone e `hide` sem volume; cor no breu = sombra mínima, tocha
  esquenta sem passar de 1; **600 quadros com identidade de objetos estável e
  uma escrita por quadro** em `Color`/`position`/`scale`; rotação de UV
  determinística e variada; lascas 2→3→2 na normal da face; módulos no importmap,
  no `MINIMUM_SHELL` e no jogo;
- Inspeção visual da arte em montagens locais (pedra, madeira, minério de
  diamante, terra, tábuas e pedregulho × 10 estágios, e pedra × estágios × cinco
  iluminações) antes de fechar os números de `CRACK_ART`;
- Prévia navegável em `tools/rachaduras-preview.html` (servida localmente,
  HTTP 200), que lê os mesmos módulos do jogo.

Relacionados: [[MELHORIA-20261208-opacidade-selecao-bloco]] (o realce que marca o
bloco mirado, irmão deste decalque), [[GUIA-DE-ARTE]] §13 e §16.
