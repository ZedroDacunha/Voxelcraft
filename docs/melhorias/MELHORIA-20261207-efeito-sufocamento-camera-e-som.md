---
data: 2026-12-07
status: implementado
tipo: melhoria visual e sonora
esfera: jogador
arquivos_principais:
  - src/core/game-suffocation-feedback.js
  - src/player/player-physics.js
  - src/core/game.js
  - world-audio.js
  - world-gait.js
  - tests/suffocation-feedback.test.mjs
---

# Efeito de sufocamento: câmera e som

## Contexto

A câmera dentro de voxel opaco podia revelar o subsolo pelo near plane. O dano da correção [[BUG-20261207-colisao-e-sufocamento-pouso-areia-cascalho]] precisa de feedback específico, sem modificar a colisão de [[player-physics.js]] e [[world-falling-blocks.js]].

## O que mudou

- ID do voxel exato dos olhos e câmera visual, com o mesmo predicado do dano físico.
- Overlay opaco: tile lateral extraído do atlas real no carregamento, cache singleton por ID, escala pixelada, vinheta e brilho local. Sem canvas/encode no RAF; mira e HUD acima.
- Gemido do pipeline de [[world-damage-sounds.js]] mais compressão sintetizada. Lowpass de 650 Hz e atenuação de 0,48 para sons do mundo, inclusive laços ativos; UI e dano mantêm saída direta e volume geral. Roteamento restaurado na saída.
- Tranco amortecido de 180 ms na câmera visual e no mosaico (sem abrir as bordas do overlay), e flash específico. Respeita cameraBob, hurtFlash e prefers-reduced-motion, conforme [[world-game-settings.js]]. Limpeza na saída, morte, respawn, teleporte e ocultação/saída da página.
- Cache PWA v59, sem áudio externo novo.

## Arquivos afetados

- game-suffocation-feedback.js, player-physics.js, game.js, world-gait.js, world-damage-sounds.js, world-audio.js.
- index.html, styles.css, service-worker.js, CI e testes.

## Validação

Testes de regressão cobrem ID, cache, cadência, opções, reset, grafo Web Audio e cobertura real do overlay no navegador. CI executa npm run stamp (idempotência), npm test e npm run check, além de multiplayer em job separado. Percepção audiovisual em hardware real requer conferência em jogo.
