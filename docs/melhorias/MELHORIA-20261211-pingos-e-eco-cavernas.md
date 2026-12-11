---
data: 2026-12-11
status: concluido
tipo: áudio procedural
esfera: mundo
arquivos_principais:
  - world-ambient-sounds.js
  - world-audio.js
  - world-block-materials.js
  - src/audio/sound-engine.js
  - src/core/game-render-environment.js
  - src/core/game-hud-input.js
  - tests/cave-ambient-sounds.test.mjs
---

# Pingos e eco das cavernas

## Contexto

A Parte 1.1 deu à caverna um colchão grave contínuo e um `caveFactor` com
histerese ([[MELHORIA-20261211-deteccao-e-ressonancia-caverna]]). Faltavam os
dois sinais que fazem o ouvido reconhecer uma gruta: a **gota** isolada com
cauda de eco e a **reflexão** que dá corpo aos passos e à picareta.

O jogo não versiona arquivos de som: tudo é sintetizado em [[world-audio.js]].
Qualquer camada nova tinha de seguir a mesma regra — nada de `fetch` de áudio.

## O que mudou

- **Agendador determinístico de gotas** em [[world-ambient-sounds.js]]:
  `dripRateFor`, `nextDripInterval`, `createDripState` e `stepDrips`, com PRNG
  `mulberry32(DRIP_SEED)` — sem `Math.random()`. As gotas só existem acima de
  `DRIP_MIN_CAVE_FACTOR = 0.35`; ao ar livre o contador fica em zero.
- **Sensibilidade a estalactites**: `countNearbyStalactites` varre um cubo de
  6 blocos em torno da cabeça a cada 0,25 s (não por quadro) contando
  `STALACTITE`/`STALACTITE_TIP` de [[world-cave-speleothems.js]]. Cada uma perto
  acelera o ritmo por uma curva exponencial que satura em 2,4×.
- **Síntese da gota** em [[world-audio.js]]: `playDrip` monta impacto + duas
  reflexões (`DRIP_PARTS`), cada reflexão mais grave, mais fraca e em panorama
  oposto, com filtro passa-baixa. `StereoPannerNode` quando existe.
- **Eco dos impactos**: `caveEchoGain` e `caveEchoDelay` (55–85 ms) calculam o
  ganho do slapback a partir de `caveFactor` e da **dureza acústica** do material
  (`materialHardnessFor`: pedra 1, grama 0,12, lã 0,05). Acima de
  `CAVE_ECHO_MIN_FACTOR = 0.45` o eco aparece.
- **Envio único no grafo**: `ensureCaveEcho` cria **um** delay + filtro ligados
  em paralelo ao master. O que muda por impacto é o ganho do envio, nunca a
  topologia — zero alocação por som.

## Arquivos afetados

- [[world-ambient-sounds.js]] — agendador, curvas de ritmo e ganho do eco.
- [[world-audio.js]] — `playDrip`, `ensureCaveEcho`, `setCaveEcho`, `DRIP` e
  `DRIP_PARTS`; o `dispose` solta as referências do envio.
- [[world-block-materials.js]] — `MATERIAL_HARDNESS` e `materialHardnessFor`.
- [[sound-engine.js]] — `getCaveFactor` e `materialHardness` opcionais; o eco é
  avisado antes de cada passo e de cada batida de mineração.
- [[game-render-environment.js]] — agendador no laço, contagem de estalactites e
  o gancho que expõe o nível ao motor de som.
- [[game-hud-input.js]] — `setCaveFactorReader`, porque o render já importa este
  módulo e o caminho inverso criaria ciclo.
- `tests/cave-ambient-sounds.test.mjs` — 11 asserções novas (27 no total).

## Validação

- `npm run stamp` e `npm run check` limpos.
- `npm test`: **2026/2026** (eram 2016).
- `tests/ambient-sounds.test.mjs` e `tests/block-sounds.test.mjs` passam sem
  alteração: `getCaveFactor` e `materialHardness` são opcionais no motor.
- Um teste novo monta um contexto de áudio **completo** (com `createDelay` e
  `createStereoPanner`) e exercita `playDrip` e `setCaveEcho` de verdade,
  provando 3 osciladores por gota, panoramas opostos e silêncio no volume 0.

## Dois erros meus que os testes pegaram

**`ReferenceError: context is not defined`.** Chamei `ensureCaveEcho(context)`
dentro de `ensureContext`, onde a variável se chama `state.context`. O erro foi
engolido pelo `try/catch`, que marca `state.failed = true` e desliga o áudio
inteiro. O sintoma foi "nenhum som toca", não uma exceção visível — só apareceu
porque o teste do motor de ambiente exercita o caminho real.

**Import de `../../` quebrado em duas linhas**, pela segunda vez nesta base. A
catraca [[MELHORIA-20261211-modularizacao-game-core]] só reescreve `import ...
from '...';` inteiro numa linha. Agora há uma asserção dedicada que verifica a
mesma regra e foi validada reintroduzindo o defeito.

## Nota sobre custo

Por quadro o caminho é: 100 leituras de célula da sonda da Parte 1.1, o
agendador de gotas (duas comparações) e, a cada impacto, uma escrita de ganho.
A varredura de estalactites é a cada 0,25 s. Nenhum buffer é alocado no laço; os
nós da gota existem só quando ela toca, uma vez a cada poucos segundos.
