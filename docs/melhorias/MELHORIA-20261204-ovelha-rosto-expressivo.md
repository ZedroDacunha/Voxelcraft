---
data: 2026-12-04
status: em validação
tipo: arte e animação procedural
tags: [ovelha, rosto, criaturas]
---

# Rosto expressivo da ovelha — subparte 1.1

## Contexto
[[MELHORIA-20261204-melhoria-la-ovelha]] já estabeleceu o velo orgânico. A cabeça conservava pele lisa, olhos fixos e orelhas em caixas. [[GUIA-DE-ARTE]], [[MELHORIA-20261106-ovelha-pescoco-grosso]] e [[MELHORIA-20261106-ovelha-vida-parada]] orientam a continuidade.

## O que mudou
- Nove mapas 32×32 de pele, focinho e interior da orelha nas três cores. Semente fixa, pelo curto, narinas e boca discretas, cache singleton; sem canvas por animal.
- Focinho chanfrado com projeção de 0,105 bloco e mandíbula. Centro original da mordida preservado.
- Dois olhos com íris, pupila horizontal, reflexo e pálpebra que desce. Piscadas de 180 ms com fase e período por id, também na descida para pastar, mordida e golpe.
- Orelhas articuladas pela raiz: interior rosa queimado, postura amortecida de curiosidade/fuga, tremor Z original preservado.
- Materiais clonados por ovelha, flash individual do kit [[world-mob-hit]], reutilização na tosquia e descarte na morte/despawn sem descartar mapas compartilhados. Velo, topete, respiração, pescoço e patas mantidos.

## Arquivos afetados
- [[world-sheep]], [[sheep-face-textures]], [[service-worker]], index.html
- tools/ovelha-rosto-preview.html e .js, tools/ovelha-la-preview.js
- tests/sheep-face.test.mjs

## Validação
Testes de arte determinística, paletas, mapa singleton, anatomia, ciclos independentes, postura, tosquia, golpe e descarte. Preview usa o modelo real e permite mudar luz, cor, tosquia e expressão. PWA v38. Inspeção visual no navegador ainda necessária.
