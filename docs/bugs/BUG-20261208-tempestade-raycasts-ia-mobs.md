---
type: bug-report
date: 2026-12-08
status: resolvido
severity: media
component:
  - "[[ai-sensor-budget.js]]"
tags:
  - voxelcraft
  - ia
  - performance
  - raycast
---

# Tempestade de raycasts na IA de mobs

## Contexto e Sintomas

Em populações simultâneas de zumbis e ovelhas, a percepção podia concentrar sondagens de linha de visão e buscas volumétricas no mesmo quadro. Zumbis avaliavam LOS repetidamente durante a atualização e procuravam abrigo em intervalos curtos; ovelhas distribuíam as varreduras por entidade, mas sem um limite compartilhado entre os sistemas.

## Causa Raiz

O escalonamento temporal era local a cada entidade. Não havia orçamento global para limitar o custo agregado de LOS e das varreduras espaciais. A percepção também não reutilizava o resultado recente de LOS quando jogador, revisão do mundo e posição permaneciam praticamente estáveis.

## Solução Aplicada

- Criado [[ai-sensor-budget.js]] com limites iniciais de 18 LOS e 2 varreduras volumétricas por frame; o reset ocorre no loop principal e é idempotente quando a atualização dos zumbis recebe o mesmo frame.
- Zumbis passaram a reutilizar LOS por até 210 ms, condicionado à revisão do mundo e a deslocamentos inferiores a 0,35 bloco tanto do jogador quanto do observador; dano recebido invalida o cache imediatamente.
- A busca por sombra consome orçamento volumétrico e roda em intervalos escalonados de 0,65–0,90 s; a caça a ovelhas consome orçamento de LOS.
- Ovelhas passaram a escalonar a percepção de predadores em 0,25–0,35 s e a busca de recursos em 0,45–0,65 s, respeitando o orçamento compartilhado.
- Líderes compartilham o destino de pasto/abrigo com as seguidoras, evitando buscas redundantes.
- O cooldown de chamada de horda é de 5 s também para os receptores; um zumbi alertado não retransmite o evento no mesmo ciclo.
- Cache do service worker incrementado para garantir atualização da casca.

## Regra de Evolução para a IA

Toda sondagem cara deve consumir o orçamento global antes de executar. A percepção deve usar cache com critérios explícitos de invalidação; decisões de grupo devem ser calculadas pelo líder e compartilhadas. Não criar arrays, vetores ou closures por quadro.

## Conexões no Obsidian

- [[ai-sensor-budget.js]]
- [[zombie-ai.js]]
- [[sheep-ai.js]]
