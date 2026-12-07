---
type: bug-report
date: 2026-12-07
status: resolvido
severity: media
component:
  - "[[world-falling-blocks.js]]"
  - "[[player-physics.js]]"
  - "[[world-creature-base.js]]"
tags: [bug, fisica, aabb, areia, cascalho, sufocamento, criaturas]
---

# Colisão e sufocamento no pouso de areia e cascalho

## Contexto e Sintomas

Blocos granulares podiam solidificar dentro da hitbox do jogador ou dos mobs. A tentativa genérica de desentalar e o recuo não respeitavam a penetração por eixo; o zumbi nem participava do callback. O movimento normal recusava qualquer posição ainda parcialmente sobreposta, e não havia dano de sufocamento.

## Causa Raiz

A resolução de movimento supunha que a AABB começava livre. O pouso usava uma procura genérica de posições livres e uma aproximação de distância para criaturas, sem conferir todas as células da AABB nem o percurso até a saída. A cabeça soterrada não tinha relógio próprio.

## Solução Aplicada

- Callback pós-commit usa interseção AABB e translação varrida: degrau raso com espaço acima, saída lateral mínima e, sem saída, mantém a posição. Nunca resolve soterramento movendo para baixo.
- Subpassos que começam em sobreposição podem reduzir a penetração por eixo, sem invadir outro voxel nem aprofundar a colisão existente. Porta e cama conservam colisão especial.
- Jogador, Mofim, ovelha/cordeiro e zumbi usam envelopes próprios. Criaturas soterradas cedem a IA normal à saída cardinal determinística. O dano ambiental passa pelo kit de dano/morte de cada espécie.
- Cabeça dentro de sólido opaco acumula 0,85 s por ponto de dano; sair do bloco zera o timer. Um quadro longo não causa rajada. Armadura não mitiga sufocamento, e a tela de morte identifica a causa.
- O assentamento antecipado para salvar usa o mesmo callback. Os novos helpers usam escalares e scratch reutilizável, sem vetores ou listas por quadro.
- Cache v58 e testes de regressão.

## Regra de Evolução para a IA

> Sempre que um bloco dinâmico solidificar no grid, resolver a interseção AABB com percurso varrido e saída segura. Nunca empurrar a entidade para baixo nem liberar entrada em nova parede para escapar de uma sobreposição. Dano de sufocamento deve usar relógio por entidade e o pipeline ambiental existente, sem alocações no loop de colisão.

## Conexões no Obsidian

- [[world-falling-blocks.js]]
- [[player-physics.js]]
- [[world-creature-base.js]]
- [[world-mob-hit.js]]
- [[world-zombie-test.js]]
