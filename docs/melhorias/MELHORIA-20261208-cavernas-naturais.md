---
data: 2026-12-08
status: em validação
tipo: geração procedural
esfera: mundo
arquivos_principais:
  - world-caves.js
  - world-terrain.js
  - world-terrain-worker.js
  - world-math.js
  - world-audio.js
  - world-ambient-sounds.js
  - src/core/game.js
  - tests/caves.test.mjs
---

# Cavernas naturais subterrâneas

## Contexto

O terreno usava uma escavação 2D estreita, sem câmaras amplas e sem um contrato dedicado à continuidade entre chunks. A geração precisava continuar determinística na thread principal e no worker, preservando os saves existentes. A iluminação solar e artificial já é calculada por [[world-lighting.js]], enquanto areia e cascalho usam a física de [[world-falling-blocks.js]].

## O que mudou

- Novo [[world-caves.js]] puro: túneis 3D pela interseção de dois campos de ruído independentes e câmaras elipsoidais orgânicas entre Y=6 e Y=26.
- O campo é avaliado em coordenadas absolutas; não há sementes locais nem bordas especiais por chunk. O fundo até Y=2 permanece sólido.
- Entradas são favorecidas em encostas secas, sem abrir deliberadamente o leito de rios e lagos.
- A escavação acontece após terreno e minérios e antes da vegetação. Minérios expostos permanecem apoiados; areia e cascalho mantêm uma camada de pedra estrutural.
- O worker recebe as mesmas funções do gerador 3D. A coluna de céu existente bloqueia a luz solar e as tochas continuam no canal artificial.
- Nova ambiência WebAudio com ressonância grave e gotas espaçadas; a intensidade segue o skyLight real e o volume/mute globais.
- Preview em [[cavernas-preview.html]] com cortes horizontal e vertical numa área de 8 × 8 chunks.
- O codec continua no formato v1; os deltas de chunks salvos não são regenerados nem descartados.

## Correção posterior — pedras flutuantes\n\nA poda determinística de componentes subterrâneos pequenos é registrada em [[BUG-20261208-pedras-flutuando-cavernas]]. O passo executa após a escavação e antes da vegetação, preservando componentes ancorados e continuidade conservadora nas bordas de chunks.\n\n## Arquivos afetados

- world-caves.js, world-math.js, world-terrain.js e world-terrain-worker.js.
- world-audio.js, world-ambient-sounds.js, src/core/game.js e service-worker.js.
- index.html, tests/caves.test.mjs e tests/terrain-worker.test.mjs.
- tools/cavernas-preview.html.

## Validação

- Testes de paridade main/worker byte a byte, continuidade na divisa, fundo estrutural, suporte de areia/cascalho, minério apoiado e spawn na superfície.
- CI da branch executará npm run stamp, npm test e npm run check. A percepção de áudio, as entradas em encostas e o custo em hardware real ainda exigem conferência no navegador.
