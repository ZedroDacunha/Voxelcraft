---
data: 2026-12-11
status: concluido
tipo: áudio procedural
esfera: mundo
arquivos_principais:
  - world-ambient-sounds.js
  - src/core/game-render-environment.js
  - src/core/game.js
  - world-audio.js
  - tests/cave-ambient-sounds.test.mjs
---

# Detecção e ressonância da caverna

## Contexto

A Parte 1.1 já tinha uma ambiência subterrânea: `caveAmbienceLevel` olhava luz do
céu e profundidade, e [[world-audio.js]] sintetizava uma camada `cave` grave. O
problema era o critério, não o som.

Aquele cálculo cometia dois erros que o jogador percebe na hora:

- **Casa de tábuas virava caverna.** Telhado de madeira bloqueia `skyLight`; como
  a decisão só olhava luz e altura, um abrigo na superfície ligava a ressonância.
- **A boca da caverna piscava.** Sem memória, cada passo mudava o valor de forma
  discreta e o som entrava e saía em degraus.

Além disso, a leitura da luz mirava uma única célula e nunca olhava o material
ao redor — pedra, tábua e cascalho eram a mesma coisa.

## O que mudou

- **`sampleCaveSurroundings`** percorre um volume de 5 × 5 colunas por quatro
  alturas (piso, pés, corpo e teto) ao redor da cabeça e conta blocos naturais,
  construídos, ar e água. As listas `NATURAL_CAVE_IDS`, `SPELEOTHEM_CAVE_IDS` e
  `BUILT_BLOCK_IDS` vêm de [[world-catalog.js]].
- **`caveFactor`** é puro e instantâneo: exige céu bloqueado, profundidade e
  material natural. Abrigo construído cujo sólido é majoritariamente fabril
  devolve `0` — é o anti-falso-positivo da casa. Corredor fechado de pedra conta
  mesmo raso.
- **`stepCaveFactor`** aplica a histerese (`CAVE_ENTER_LEVEL` 0.35 para entrar,
  `CAVE_EXIT_LEVEL` 0.18 para sair) e amortecimento exponencial por `dt`
  (subir em 1,4 s, descer em 2,6 s). O resultado independe da taxa de quadros.
- **`updateCaveAmbience(dt)`** passa a receber `dt` do laço em [[game.js]] e
  combina a sonda com a leitura de `skyLight`. O estado do fator é criado uma vez
  por sessão; o quadro não aloca nada.
- `caveAmbienceLevel` continua exportada e testada: é o piso histórico, e
  [[tests/caves.test.mjs]] trava o contrato dela.

## Arquivos afetados

- [[world-ambient-sounds.js]] — sonda, fator, histerese e as listas de blocos.
- [[game-render-environment.js]] — leitura de célula vizinha e integração no
  quadro; passou a importar `dt`.
- [[game.js]] — a chamada agora passa `dt`.
- [[world-audio.js]] — sem mudança de código: a camada `cave` já era procedural
  (senoides graves + gotas, `CAVE_RECIPE.gain = 0.026`, passa-baixa em 880 Hz).
- `tests/cave-ambient-sounds.test.mjs` — 16 asserções novas.

## Validação

- `npm run stamp` e `npm run check` limpos.
- `npm test`: **2016/2016** (eram 2000).
- A catraca [[MELHORIA-20261211-modularizacao-game-core]] pegou uma regressão
  real durante o trabalho: um import `../../` quebrado em duas linhas não é
  reescrito por `tests/game-core-load.test.mjs`, que só trata `import ... from
  '...';` inteiro numa linha. O import foi compactado e a asserção registra a
  regra.
- Custo da sonda: 100 leituras por quadro, sem alocação além do objeto de
  retorno.

## Vidro: não existe no catálogo

A especificação cita vidro entre os blocos construídos. O catálogo atual não tem
`ID.GLASS` nem nenhum bloco de vidro (o teste trava `BUILT_BLOCK_IDS.has(ID.GLASS) === false`
para que ninguém invente um ID). Se o vidro entrar no jogo, basta somar o ID à
lista `BUILT_BLOCK_IDS` — a sonda e o fator passam a tratá-lo sem outra mudança.

## Nota sobre a primeira versão da sonda

A amostra inicial olhava `y..y+2` — só para cima. O teste com uma casa de tábuas
passava porque o telhado estava dentro do volume, mas uma caverna com o jogador
de pé no piso contava apenas o teto. A sonda ganhou `CAVE_SAMPLE_FLOOR = 1`: o
piso de pedra pesa tanto quanto o teto para dizer "estou dentro da rocha".
