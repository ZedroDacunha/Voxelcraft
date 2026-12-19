---
type: melhoria
status: concluido
date: 2026-12-16
area: player
---

# Pose de agachamento no esqueleto do personagem — Parte 2

## Contexto

A Parte 1 preparou uma API comum para compor animações sobre os pivôs reais do
personagem. O agachamento ainda achatava toda a raiz em Y, diminuindo também os
membros e deformando o braço da bancada. Esta etapa troca esse squash por uma
pose visual articulada, mantendo a altura física e a câmera sob controle da
física já existente.

## O que mudou

- **[[src/player/player-crouch-pose.js]]** calcula o peso por
  `(H_STAND - player.height) / (H_STAND - H_CROUCH)`, limita-o a `0..1` e o
  atenua por `1 - swimState.blend`. A pose fixa é composta com
  `applyPlayerPose(..., { mode: 'add' })`; os dados de pose são reutilizados e
  não há vetores, grupos ou outros objetos alocados por quadro.
- O tronco desce `0,27` bloco e inclina `0,30` radiano para a frente. Cabeça e
  ombros acompanham a ponta do tronco na hierarquia existente, sem reparentar
  juntas; a cabeça mantém sua orientação e o olhar não acompanha a inclinação.
  A rotação dos ombros é aditiva, preservando passada, mineração, item equipado,
  espada e comida.
- Os quadris recebem uma flexão pequena para conservar as pernas inteiras e os
  pés próximos ao chão. A pose também descreve flexão opcional de joelhos; no
  modelo atual, que não tem pivôs de joelho, essas juntas permanecem ausentes e
  são ignoradas com segurança.
- **[[src/core/game-render-environment.js]]** restaura a pose no início do
  quadro, mantém `playerModel.root.scale` em `(1, 1, 1)` e aplica o agachamento
  depois da passada/poses de itens e combate. `playerArmor.sync()` continua
  depois da composição em primeira e terceira pessoa. O alinhamento existente
  da primeira pessoa usa os ombros já rebaixados.
- **[[tests/player-crouch-pose.test.mjs]]** cobre pesos em pé/agachado/nado,
  composição aditiva, continuidade tronco-cabeça-ombros, pés, joelhos opcionais,
  passada, escalas, reset entre quadros, armadura e ordem de integração.
  **[[tests/player-first-person-body.test.mjs]]** valida folga da câmera e
  visibilidade do corpo com a escala unitária.
- Os testes da bancada agora usam a pose real de agachamento e confirmam que o
  IK continua rígido com a raiz unitária. Nenhuma alteração foi necessária em
  **[[src/player/crafting-table-arm.js]]**; os comprimentos dos ossos e a
  ocultação/alinhamento existentes de primeira pessoa foram preservados.
- **[[tests/pwa.test.mjs]]** verifica que o novo módulo entra no importmap e na
  descoberta offline do service worker.

## Preservação de escopo

Não foram alterados `player-physics.js`, AABB, `H_STAND`, `H_CROUCH`,
`EYE_STAND`, `EYE_CROUCH`, câmera, receitas, ovelhas, zumbis ou áudio. A
hierarquia do modelo não foi reparentada, nenhuma escala de junta é modificada
pela pose e os joelhos continuam opcionais. A armadura continua sincronizada
após a pose; o braço da bancada conserva comprimentos rígidos.

## Arquivos afetados

- `src/player/player-crouch-pose.js`
- `src/core/game-render-environment.js`
- `tests/player-crouch-pose.test.mjs`
- `tests/player-first-person-body.test.mjs`
- `tests/crafting-table-arm.test.mjs`
- `tests/pwa.test.mjs`
- `index.html` (gerado por `npm run stamp`)
- `docs/melhorias/MELHORIA-20261219-pose-agachado-esqueleto.md`

## Validação

- `npm run stamp` — importmap carimbado com a URL versionada do módulo novo.
- `npm run check` — sintaxe `532/532`; importmap e carimbos em dia.
- `npm test` — `2275/2275` testes aprovados.
- `git diff --check` — sem erros.
