---
type: melhoria
date: 2026-12-11
status: concluido
tags:
  - performance
  - workers
  - backpressure
  - pwa
---

# Coordenador de workers e backpressure

## Contexto

O pool de malha ([world-mesher-pool.js]]) já dimensionava por núcleos e limitava
`readyCount()+inFlight.size >= 2*capacity`, mas cada subsistema fazia a própria
conta. Nada coordenava o **conjunto**: durante um flush crítico do IndexedDB
([world-save-worker.js]) a malha de exploração continuava disputando CPU, e na
abertura do mundo os quatro workers de malha subiam ao mesmo tempo que a
compilação de shaders — a tempestade de *parse* que se sente como engasgo logo
após entrar.

## O que mudou

**Orçamento único ([[worker-coordinator.js]]).** `computeWorkerBudget` lê
`navigator.hardwareConcurrency` (fallback 4), reserva 2 núcleos — um para a
thread principal, um para terreno/save — e prende o resultado a 1..4. Aceita
`?workers=N` como override.

**Envolve o pool, não o substitui.** O coordenador responde duas perguntas e
mais nada: "posso despachar NORMAL agora?" e "quantos jobs simultâneos?". As
filas, o snapshot e o `drain` continuam sendo do pool — por isso os 16 testes
antigos seguem valendo sem passar coordenador nenhum.

**Backpressure por save crítico.** [[world-save-manager.js]] avisa nos seis
pontos onde `criticalSave` muda (três inícios, três fins). Sob `SAVE`, o NORMAL
é retido e o HIGH passa inteiro. Há timeout de segurança de 2,5 s avaliado na
consulta, não por timer: se a transação morrer em silêncio, a próxima pergunta
já devolve `OK`.

**Backpressure por frame.** `notifyFrameTime` alimenta uma média exponencial. Um
pico isolado acima de 22 ms entra como pressão mesmo antes da média subir; a
saída exige estabilizar abaixo de 15,5 ms. Sob pressão `maxInFlightPerWorker`
cai de 2 para 1 e o NORMAL é cadência de um por frame.

**Warmup escalonado.** O pool nasce com **um** worker e agenda os demais por
`requestIdleCallback` (ou `setTimeout` de 150 ms no Node). `dispose()` cancela
todos os pendentes antes de terminar slots, então sair para o menu durante o
carregamento não deixa worker nascendo depois.

**Telemetria no F3.** `formatTelemetry()` produz uma linha com núcleos,
`mesher ativos/alvo`, modo (`OK`/`FRAME`/`SAVE`), NORMAL adiados e a média de
quadro. Entra nos dois painéis (desktop e toque).

## Arquivos afetados

- [[worker-coordinator.js]] — novo, puro, sem DOM nem `Worker`.
- [[world-mesher-pool.js]] — `staggered`, `scheduleWarmup`, `coordinator`.
- [[world-save-worker.js]] / `world-save-manager.js` — aviso de save crítico.
- `src/core/game.js` — `notifyFrameTime(rawDt * 1000)` no laço.
- `src/core/game-hud-input.js` — linha do F3.
- `src/core/game-world-session.js` — pool criado via coordenador, `?workers=N`.
- `service-worker.js`, `index.html`, `tests/worker-coordinator.test.mjs`.

## Validação

- `npm run stamp` e `npm run check` limpos.
- `npm test`: **2052/2052** (eram 2027; +25).
- `tests/mesher-worker-pool.test.mjs` passa **sem alteração** — o coordenador é
  opcional e, sem ele, o pool se comporta exatamente como antes.
- Cenários exercitados no pool real: sem pressão despacha 2; `FRAME` despacha
  1; `SAVE` despacha 0 NORMAL e 1 HIGH; aliviado, volta a 2.

## A tabela da especificação contradizia a própria fórmula

A especificação pedia 2 mesher workers com 3 núcleos e 3 com 6, mas também
mandava reservar 1 núcleo para a thread principal e 1 para os workers de fundo:
`3 - 2 = 1` e `6 - 2 = 4`, não 2 e 3. A fórmula é a regra; a tabela era a
contradição. O código segue a fórmula — que é a que `mesherPoolSize` já aplica e
que 16 testes travam — e há asserção comparando as duas funções em 1..32
núcleos, para nunca divergirem.

## Duas armadilhas de teste

**Telemetria com chave `mode`.** O objeto de telemetria tinha uma chave `mode`
que sombreava o método `mode()` do coordenador quando lido por `formatTelemetry`.
A chave virou `flow`.

**`navigator.hardwareConcurrency` existe no Node 22.** O teste que esperava
fallback de 4 para `undefined` falhava porque o Node reporta 2 núcleos neste
ambiente — o código estava certo e o teste errado. O fallback agora é verificado
removendo `navigator`, não passando `undefined`.
