---
type: melhoria
date: 2026-12-11
status: concluido
tags:
  - clima
  - tempestade
  - trovao
  - audio
  - webaudio
  - mobs
  - ia
  - camera
  - acessibilidade
  - pwa
---

# Trovões procedurais e reação dos mobs (Parte 1.2)

## Contexto

A [[MELHORIA-20261211-tempestade-e-relampagos|Parte 1.1]] entregou o relâmpago
visual: o céu fecha, o raio desenha o feixe e o clarão ilumina o terreno. Mas a
tempestade era **muda**. O raio caía, mostrava o clarão, e nada mais acontecia —
nem o trovão chegava depois, nem a fauna percebia que o céu havia estourado a
cem passos dela.

Esta parte fecha o loop sensorial em três frentes: o **som** do trovão (com
atraso físico pela distância), a **atenuação** (longe e sob telhado) e a
**reação** dos três mobs que já têm IA de susto.

## O que mudou

### 1. O trovão chega depois do clarão

A luz viaja a 300 000 km/s e o som a 340 m/s; a diferença é o que faz o trovão
ser dramático. [[world-thunder.js]] é o módulo puro que faz essa conta e nada
mais:

```text
delay  = clamp(distância × 0,016 s, 0,15 s, 4,2 s)
gain   = 0,06 + 0,94 × (1 − distância/300)^2,2
cutoff = 240 + 4360 × (1 − t)^2,4   Hz   (t = distância/300)
```

O resultado: um raio a 10 blocos toca em 0,16 s; a 100, em 1,6 s; no horizonte
de 300 blocos, em 4,2 s. O som **não** atrasa o trovão por um relógio próprio
— ele é agendado na fila e o jogo o bombeia a cada quadro, então pausar, trocar
de save ou abrir o menu não desincroniza nada.

### 2. Três camadas, não um `play()`

O estalo seco de um raio próximo e o ribombar abafado de um distante são
fenômenos diferentes. `playThunder` monta três camadas e deixa a distância
decidir quais existem:

| Camada | O que é | Alcance |
| --- | --- | --- |
| **Estalo** (*crack*) | ruído passa-alta 320 Hz, ataque ~55–110 ms | só `< 26` blocos |
| **Estrondo** (*boom*) | ruído em laço, lowpass que **cai** durante 1,8–4,2 s, LFO de envelope | sempre |
| **Rolagem** (*rolling*) | 2–3 reflexões em 180/390/680 ms, cada uma mais abafada | sempre |

A queda do corte no estrondo é o que dá a sensação de "rolar para longe": o
filtro desce de ~4 kHz para ~240 Hz ao longo da camada. A rolagem são os ecos
que voltam das encostas — cada reflexão perde agudos, porque o ar e o terreno
comem os harmônicos altos primeiro.

Todas as camadas são **variação de uma semente** (`mulberry32(seed ^ 0x7a1d)`):
o mesmo raio tocado duas vezes soa igual (reprodutível em teste), mas dois raios
diferentes nunca soam iguais — nem em duração, nem em corte, nem em atraso de
eco. É o que separa um trovão de um MP3 em loop.

O estalo, o estrondo e os ecos passam por um **compressor compartilhado**
(`createThunderBus`: threshold −14 dB, knee 12, ratio 3,5:1), ligado ao
`state.master`. O pico de cada camada é `profile.gain × THUNDER_PEAK (0,62) ×
volume do jogo`; o compressor segura a soma dos três picos abaixo do teto, para
o celular do jogador não clipar no raio próximo. O barramento é criado **uma
vez** e reaproveitado em todos os trovões — não há nó novo por som.

O volume efetivo respeita `effectiveVolume()`, ou seja, o volume do jogo, o
mudo e o "áudio desligado" da tela de opções. Pausa e menu não tocam: o
`game.js` só bombeia a fila enquanto `worldRunning || inventoryOpen` (a mesma
regra da chuva e do resto do laço).

### 3. A fila e a limpeza

`createThunderQueue()` é um **anel pré-alocado** de `THUNDER_QUEUE_LIMIT = 12`
entradas. `schedule(now, distância, intensidade, perfil)` calcula o vencimento
(`now + perfil.delay`) e insere ordenado; `advance(now)` devolve quantas
venceram; `ready(i)` lê a entrada; `consume(n)` as tira; `clear()` zera tudo.

Duas limpezas importam:

- **Clima abriu de vez** (`stormIntensity === 0`) → `clear()`, para o último
  trovão de uma tempestade que já dissipou não ribombar num céu limpo.
- **Troca de mundo/save**: o `thunderQueue` é recriado junto com o resto do
  estado do mundo.

A fila limita a 12 trovões pendentes — mais que os ~8 de uma tempestade longa —
e descarta o mais antigo quando enche. Sem isso, uma tempestade com relâmpagos
rápidos acumularia um coral de trovoes atrasados.

### 4. Abrigo: o telhado que já existia

O trovão usa o **mesmo mapa de teto da chuva** (`world.rain.ceilings`), não um
novo raio de abrigo. `rainShelteredForThunder()` pergunta se há bloco acima dos
olhos do jogador exatamente como o rain pergunta se a gota o atinge. Sob teto:

```text
gain   × 0,42
cutoff × 0,33
```

A transição é suave porque os fatores são aplicados ao perfil já calculado pela
distância — não há um "liga/desliga" no meio do trovão.

### 5. A fauna nota

[[world-storm-reaction.js]] é o contrato entre o raio e os mobs: o raio arma
uma **reação** (`armStormReaction`) com a posição do impacto; cada mob pergunta
se está no raio; e, no fim do quadro, `consumeStormReaction` zera a reação para
ela não disparar de novo no quadro seguinte. As três reações:

| Mob | Raio | O que faz | O que **não** faz |
| --- | --- | --- | --- |
| **Ovelha** | 28 | interrompe a pastagem, orelhas para trás, balido de susto, corre em grupo para longe do impacto | não contagia em cadeia infinita |
| **Mofim** | 26 | susto curto (2,4 s), chilreio agudo, foge na direção oposta ao clarão | não foge para sempre |
| **Zumbi** | 24 | caminha cauteloso rumo ao estrondo (`investigating`) | **não foge** |

O ponto do desenho é o **reaproveitamento**. Nenhuma criatura ganhou um
segundo sistema de susto:

- A ovelha passa pela `predatorAlert` (a mesma propagação da fuga de zumbi):
  uma ovelha do rebanho alerta as vizinhas **uma vez**, com atraso de
  0,18–0,45 s e alcance de 6 blocos. O contágio morre aí — é o que impede a
  "onda de pânico" de atravessar o mapa inteiro.
- O Mofim passa pelo `scare`, que já agenda `chirpPending = 'startle'` e
  respeita `SCARE_DURATION`.
- O zumbi passa pelo `alertZombieBySound(..., 'storm')`, que já existia para
  passos e portas. A entrada `storm: 24` entrou na tabela `ZOMBIE_SOUND_RADIUS`.
  Ele investiga, e a mesma regra de sempre: quem **vê** o jogador não troca de
  alvo, e quem está tomando sol não abandona a sombra.

Zumbis fora do raio, e mobs fora do raio, não sabem que o raio caiu.

### 6. Sem alocação no quadro

Nada de `new Vector3`, array ou closure dentro do `update(dt)`:

- `STORM_THREAT` (ovelha) e `STORM_ORIGIN` (Mofim) são objetos de módulo
  escritos por `stormThreatFor(out, ...)` — um `out` reaproveitado.
- `withinStormRange` compara números ao quadrado; a diagonal ser círculo e não
  quadrado é testada.
- A fila é um anel fixo de 12; `advance`/`ready`/`consume` não alocam.
- O perfil do trovão é calculado **no disparo do raio** (8 vezes por
  tempestade), nunca no laço.
- O `game.js` pergunta `storm.pendingTriggers > 0` antes de drenar: o quadro
  sem relâmpago não chega a chamar o `consume` (ver a lição, abaixo).

### 7. Micro-tremor de câmera em raios próximos

Um raio a menos de 22 blocos sacode o chão, e a câmera sente — mas o tremor é
**só imagem**. [[world-thunder-shake.js]] é puro: recebe distância e tempo,
devolve dois ângulos. Não conhece `THREE`, câmera nem configurações, então a
curva inteira é testável sem navegador.

**Onde ele existe.** Curva quadrática inversa, com platô em ≤ 6 blocos e zero
exato em 22:

```text
amount(d) = 1                              d ≤ 6
          = (1 − (d−6)/16)²                6 < d < 22
          = 0                              d ≥ 22
peak(d)   = 0,25° + (0,9° − 0,25°) · amount(d)
```

O zero tem de ser **exato**: um resíduo de 0,0001° a 22 blocos seria um arrepio
que o jogador sente sem ouvir nada que o justifique. Sob abrigo, o pico cai para
65% (os ~35% do pedido), reaproveitando `rainShelteredForThunder()` — o mesmo
teto que decide o abafamento do som.

**A forma.** Dois regimes somados, para não haver degrau na emenda:

| Regime | Duração | Forma |
| --- | --- | --- |
| **Tranco** | 0 – 60 ms | `cos` de 0 a π/2, positivo, apaga até zero |
| **Vibração grave** | 60 – 400 ms | senoides lentas (5,5 e 3,7 Hz) × `exp(−9·t)` |

O tranco vale 1 no instante zero — isso garante **pico no primeiro quadro**. As
senoides começam em zero; sem o tranco, a primeira amostra seria `peak · 0` e o
jogador veria um arrepio fraco antes do forte, que é o oposto de uma pancada.
O `roll` alterna de sinal **por raio** (contador de módulo, não por instância):
dois raios seguidos não sacodem para o mesmo lado.

**O que ele não toca.** A rotação entra na `swimCamera` — a *câmera visual* —,
pelo mesmo caminho que o jolt de dano: `rotateX(pitch)` e `rotateZ(roll)` antes
de `updateMatrixWorld`. A `camera` (olhos, raycast, mira) fica intacta, a
posição do jogador não muda um milímetro e o olhar por mouse/toque não sabe que
o tremor existe. É a diferença entre sacudir a **imagem** e sacudir o **jogador**.

**Quando não há tremor.** A condição de ligar é
`cameraBob !== 'off' && !reducedMotion && !pauseMenuShown && !dead && playing() && !sleep.active`.
Com a opção *Balanço da câmera* desligada o tremor **não arma** — nem residual:
o raio que caiu com a opção desligada é descartado (`thunderShakePending = -1`),
senão o tremor apareceria do nada quando o jogador religasse a opção. Em pausa,
morte, carregamento ou `prefers-reduced-motion`, `resetThunderShake` zera os seis
campos na hora, sem esperar o envelope.

**Limpeza.** `clearThunderSchedule()` zera a fila de som, o raio pendente e o
tremor de uma vez. É chamado na saída do mundo, na troca de save, na saída da
partida online e no respawn — este último é o que importa no dia a dia: sair do
mundo recarrega a página hoje, mas o respawn **não**, e um trovão agendado não
pode ribombar sobre um jogador que já voltou à vida.

### 8. PWA

`service-worker.js` ganhou os dois módulos na casca offline e
`CACHE_VERSION` subiu para **v71**, para um cliente com a casca v70 não ficar
com o `game.js` novo e sem o `world-thunder.js`. `npm run stamp` recarimbou o
importmap.

## Arquivos afetados

- `src/world/world-thunder.js` — **novo**: atraso, ganho, corte, abrigo e a
  fila do trovão.
- `src/world/world-storm-reaction.js` — **novo**: raios da fauna, a reação
  armada/consumida e `withinStormRange`.
- `world-audio.js` — `playThunder`, `createThunderBus`, `playThunderLayer`,
  `NOISE_BUFFER_SECONDS`, `THUNDER_PEAK`/`THUNDER_RUMBLE`/`THUNDER_ECHO_DELAYS`
  e a limpeza do barramento no `dispose`.
- `world-sheep.js`, `world-creature.js` — o parâmetro `storm` no `update` e o
  bloco de reação que reaproveita `predatorAlert`/`scare`.
- `src/entities/zombie-ai.js` — `storm: 24` em `ZOMBIE_SOUND_RADIUS`.
- `src/core/game.js` — a fila, o relógio do trovão, `rainShelteredForThunder`,
  o agendamento no `consumeTriggeredLightnings`, o bombeamento no laço, o
  `clear` no clima limpo e o encaminhamento da reação aos três mobs.
- `src/world/world-thunder-shake.js` — **novo**: a curva, o envelope de dois
  regimes e o estado pré-alocado do tremor.
- `service-worker.js` — os três módulos na casca, `CACHE_VERSION` v72.
- `tests/thunder-and-mob-reaction.test.mjs` — **20 testes novos**.
- `tests/thunder-camera-shake.test.mjs` — **17 testes novos** do tremor.
- `src/world/world-storm.js` — `pendingTriggers` e o array vazio
  reaproveitado em `consumeTriggeredLightnings` (o `splice` por quadro).
- `tests/storm-lightning.test.mjs` — **21º teste**: o quadro sem raio não
  aloca a fila.

## Validação

- `npm run stamp` → `carimbado: index.html.`
- `npm run check` → `sintaxe: 486/486 arquivos ok`, importmap e caches em dia.
- `npm test` → **2119/2119**, sem falhas (eram 2081: +20 trovão/fauna,
  +1 alocação, +17 tremor de câmera).
- Simulação do tremor a 60 Hz: pico de 0,794° a 4 blocos, 0,516° sob abrigo,
  0,256° a 18, **0,000° a 22 e a 40**, 24 quadros de tremor (0,4 s) e zero com
  *Balanço da câmera* desligado.
- Simulação de 120 s quadro a quadro: 8 relâmpagos → 8 trovoes tocados, fila
  zerada no fim, 31 fontes de áudio; atrasos de 1,04 s (65 blocos) a 3,71 s
  (232 blocos), acompanhando a distância.
- Fronteiras dos raios: ovelha 28✓/29✗, Mofim 26✓/27✗, zumbi 24✓/25✗ — dentro
  inclusivo, um bloco além fora.

## Lição

Três testes erraram primeiro por culpa do teste, não do código, e os três
apontavam na mesma direção: **assumir índice ou posição em vez de medir**.

- O teste do estrondo pegava a fonte `[antes + 1]` como se o estalo sempre
  existisse; a 30 blocos ele não existe, e a "duração do estrondo" virava a de
  um eco. Passou a fixar a distância de 10 (onde o estalo está garantido) e a
  localizar o filtro **pela rampa exponencial**, não pela posição.
- O teste da diagonal usava `0,7072 × r`, que dá 1,00027 × r — 0,03% **fora**
  do círculo. A conta do jogo estava certa; o teste que estava errado. Passou a
  usar 0,70 e 0,76, com a distância escrita no comentário.
- Dois testes procuravam código de ovelha e Mofim no `game.js`, mas ele mora em
  `world-sheep.js`/`world-creature.js`. O teste agora lê o arquivo onde a
  lógica vive.

O quarto, encontrado na revisão do diff e não por um teste que falhasse, foi
um **vazamento de alocação por quadro**: `consumeTriggeredLightnings()` fazia
`triggers.splice(0, triggers.length)` incondicionalmente. Com a fila vazia,
`splice(0, 0)` devolve um `[]` **novo** — e essa função é chamada 60 vezes por
segundo, no `animate()`, contra ~8 relâmpagos por tempestade. Eram milhares de
arrays por tempestade para dizer "nada". A correção tem três partes: um array
congelado devolvido quando não há raio, um `pendingTriggers` para o chamador
nem entrar no `consume`, e um teste que exige **identidade** entre duas
leituras vazias (`assert.equal(vazio1, vazio2)`) — verificado contra o código
antigo, que falha como deve. Um teste que só checasse `length === 0` passaria
com o bug.

O quinto foi um **bug de design que o teste pegou antes do jogador**: a
alternância do sentido do tranco era `shake.sign = -shake.sign`, por instância.
Duas instâncias criadas juntas nascem com `sign: 1`, então alternam para `-1`
juntas — e sacodem para o mesmo lado. O jogador percebe a repetição porque
compara um trovão com o anterior, e a instância é recriada ao entrar no mundo.
A correção é um contador de módulo (`thunderShakeStrikes`): o sentido alterna
entre **raios**, não entre objetos. O teste usa duas instâncias novas justamente
para não passar por acidente.

Há também uma lição de sequência: ao inserir `clearThunderSchedule()` logo
depois de `clearSuffocationFeedback()`, quebrei o invariante
`release() → clearSuffocationFeedback() → reload()` que o teste de imersão
garante (`tests/touch-immersive.test.mjs`). O caminho certo **não era afrouxar
a regex do teste**, e sim mover a chamada para antes do `release()` — a ordem
importa de verdade (soltar a tela cheia antes de recarregar), e o teste estava
certo em exigi-la.

O caso do `source.loop` vale guardar também: ele era decidido por
`duration > buffer.duration * 0,95`, e o buffer falso de teste não tem
`duration` — `undefined`, comparação falsa, sem laço. O trovão de 3 s teria
reproduzido 0,5 s de ruído e **parado no silêncio**. O teste não pegou por causa
do código de teste errado antes; passou a perguntar `loop === true` e a decisão
agora vem de `NOISE_BUFFER_SECONDS`, a constante do buffer, não do objeto que
pode ser um stub.
