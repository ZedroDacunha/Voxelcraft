---
type: melhoria
date: 2026-12-11
status: concluido
tags:
  - clima
  - tempestade
  - relampago
  - iluminacao
  - ceu
  - acessibilidade
  - pwa
---

# Tempestade e relâmpagos (Parte 1.1)

## Contexto

O clima do jogo tinha dois estados: `clear` e `rain`. A chuva já tinha vento,
teto por telhado e neblina própria, mas o céu nunca passava de "nuvem cinza
clara": não havia **trovoada**. Também não havia como pedi-la — `/weather`
aceitava `rain`, `clear` e `auto`, e qualquer outra palavra caía no texto de
uso.

Esta parte entrega o **estado climático de tempestade**: a chuva que vira
trovoada, os relâmpagos no céu e o clarão que ilumina o terreno à noite. O som
do trovão é a Parte 1.2 e consome a fila que esta parte deixa pronta
([[world-storm.js]] › `consumeTriggeredLightnings`).

## O que mudou

### 1. Três estados de clima

`createRainWeather` ([[world-rain.js]]) passou a ter um segundo número:

- `intensity` — a chuva de sempre, 0..1, com transição de cinco segundos.
- `stormIntensity` — a tempestade, 0..1, com rampa **assimétrica**: sobe em
  `STORM_RISE_SECONDS` (12 s) e dissipa em `STORM_FALL_SECONDS` (20 s). O tempo
  fecha depressa e abre devagar, como na natureza.

`mode` devolve `clear`, `rain` ou `storm`. `set('storm')` implica chuva máxima:
tempestade sem cortina de água não existe.

No **ciclo natural**, cada frente de chuva nova tem 8% de chance de virar
trovoada (`STORM_GROWTH_CHANCE`) e, quando vira, dura de 45 a 95 s antes de
voltar a ser chuva comum. Medido em 400 sementes e 3600 s de jogo: poucas
frentes viram tempestade, e todas dissipam — nunca fica presa no máximo.

### 2. A chuva responde à tempestade

Em `createWorldRain › update`, o vetor de vento recebe um fator de rajada
(`1 + 1.6 · stormIntensity`) e a queda das gotas acelera
(`1 + 0.35 · stormIntensity`). A inclinação é a mesma do vento de sempre — só
mais forte —, então não há uma segunda conta de vento no projeto.

### 3. Relâmpagos (módulo puro)

`src/world/world-storm.js` não toca em DOM nem em Three.js. O que ele faz:

- **Agenda** relâmpagos a cada 6–18 s enquanto `stormIntensity > 0.35`.
- **Envelope multi-pulso**: clarão principal (peso 1) + 1–2 repiques rápidos
  (0,35 s a 0,11 s de intervalo), com queda exponencial, dentro de uma janela
  total de 0,25–0,45 s.
- **Sorteia** `distance` (35–260 blocos), `azimuth` (círculo inteiro) e o raio
  ramificado (`createBoltShape`).
- **Deixa a fila do trovão**: `consumeTriggeredLightnings()` devolve
  `{ distance, intensity, azimuth }` uma vez por relâmpago. A distância é o
  atraso do som da Parte 1.2 (~343 m/s); a intensidade é a proximidade.

Tudo determinístico por `mulberry32(seed)`: dois mundos com a mesma semente
veem os mesmos raios, e o teste afirma números exatos.

Dois detalhes que o teste pegou:

- **O pico tem de ser amostrado antes de o relógio avançar.** A constante de
  tempo do pulso principal é ~30 ms e um quadro de 60 Hz dura 16 ms; somar o
  `dt` antes de ler fazia o pico nunca aparecer e o relâmpago virar um pisca
  fraco.
- **`flash` volta a zero exato depois do envelope.** A exponencial não chega a
  zero sozinha; sem o corte, o céu nunca poderia apagar o raio "sem resíduo".

### 4. Céu, luz e o feixe do raio

Em [[world-sky.js]]:

- A tempestade escurece mais que a chuva: duas tintas próprias
  (`tempestDay`/`tempestNight`) entram por cima da tinta da chuva, no zênite e
  no horizonte.
- A neblina fecha mais 22% e o sol/lua quase some atrás da nuvem.
- O **clarão** soma no shader do céu (mais no topo que no horizonte), tinge a
  neblina e acende a `HemisphereLight` — é ela que ilumina o relevo e a água à
  noite. No pico, a luz difusa da noite vai de 0,22 para ~2,0. A
  `DirectionalLight` ganha 0,5 de intensidade com a cor do relâmpago.
- A luz **artificial dos blocos** não é tocada: ela continua sendo a RGB
  unificada do mesher ([[world-lighting.js]]), que não depende destas duas
  luzes. O clarão é luz de fora, não uma segunda paleta de caverna.
- O **raio** é um `LineSegments` com buffer de 256 vértices, criado uma vez em
  `create`, na profundidade do céu. `AdditiveBlending`, `depthWrite: false`,
  `depthTest: false` e `fog: false` — brilha por cima das nuvens e não é
  engolido pela neblina da própria tempestade. Só aparece com
  `flash > 0.05`, fica voltado para o `azimuth` e some ao mergulhar (não
  atravessa caverna nem casa: ele é desenhado atrás do terreno, como o céu).

**Zero alocação no laço**: o formato é copiado para o buffer **uma vez por
relâmpago** (`setBolt`), não por quadro; o teste 19 roda 40 quadros de clarão
com a câmera em movimento e confere que geometria, material e array são os
mesmos objetos.

### 5. Comandos e Tab

`/weather thunder`, `/weather storm` e `/clima tempestade` chegam todos ao modo
`storm`. A tabela `WEATHER_WORDS` ganhou as palavras e o autocompletar as herda
sozinho — `/weather th` → `thunder`, `/clima t` → `tempestade`.

Na rede, o modo é sempre o do sistema (`storm`); `tempestade` é tradução de
chat e não é pacote válido. O `pose` do anfitrião passou a levar `storm` junto
de `rain`, e o convidado só acende a tempestade se o pacote trouxer o campo —
um anfitrião antigo não inventa relâmpago.

### 6. Conforto visual

Novo campo em Efeitos: **Clarão do relâmpago** (`Normal`/`Suave`). Em `Suave`
o multiplicador de conforto corta o pico pela metade, mas **o relógio do raio
não muda** — o raio continua desenhado e o trovão da Parte 1.2 continua
sincronizado. É acessibilidade sem perder informação do jogo.

## Arquivos afetados

- `src/world/world-storm.js` — módulo puro novo (agendamento, envelope, raio,
  fila do trovão).
- `src/world/world-rain.js` — `stormIntensity`, `mode`, rampa, ciclo natural,
  rajada e queda das gotas.
- `world-sky.js` — tintas da tempestade, clarão no céu/neblina/luz difusa, feixe
  do raio com buffer fixo.
- `world-clouds.js` — a nuvem escurece com a tempestade e acende no clarão.
- `world-chat-commands.js`, `world-chat-completion.js` — `thunder`, `storm`,
  `tempestade` e as sugestões de Tab.
- `world-online.js`, `src/core/game-world-session.js` — `storm` no `weather` e no
  `pose`.
- `src/core/game.js`, `src/core/game-state.js`,
  `src/core/game-render-environment.js` — criação, passo do tempo,
  `updateSky` e o conforto.
- `world-game-settings.js`, `world-options-view.js`, `index.html` — o campo
  `lightningFlash` e a linha na tela de Efeitos.
- `service-worker.js` — `world-storm.js` na casca offline, `CACHE_VERSION` v70.
- `tests/storm-lightning.test.mjs` — 22 testes novos.
- `tests/rain-system.test.mjs`, `tests/options-effects.test.mjs`,
  `tests/game-settings.test.mjs` — atualizados para os modos novos.

## Validação

- `npm run stamp` → `carimbado: index.html.`
- `npm run check` → `sintaxe: 486/486 arquivos ok`, importmap em dia.
- `npm test` → **2081/2081**, sem falhas (eram 2059).
- Simulação de 90 s quadro a quadro: 7 relâmpagos, pico 0,98, raio desenhado em
  109 quadros e luz difusa da noite a 1,98 no pico.

## Lição

O teste de céu pegou dois erros que a leitura não pegaria: o `&&` devolvendo
`null` (`flashAmount > 0.05 && boltShape && !underwater` fazia `mesh.visible`
virar `null`, não `false`) e o envelope lido depois de avançar o relógio. Um
deles era invisível a olho nu num teste que só comparasse luz; os dois
apareceram porque o teste pergunta **quando** o raio fica visível e **quanto**
de luz sai em cada instante.
