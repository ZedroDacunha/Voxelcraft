---
data: 2026-12-06
status: pendente-validacao-integrada
tipo: melhoria de comportamento
esfera: criaturas
arquivos_principais:
  - src/entities/zombie-ai.js
  - src/entities/zombie-entity.js
  - world-zombie-test.js
  - tests/zombie-ai.test.mjs
---

# IA inteligente do zumbi

## Contexto

O controlador anterior já tinha BFS plano, degraus, recuo, visão por DDA e dano com temporização, mas não cone frontal, memória, audição ou busca de sombra. O contrato existente de combate e ausência de drops são preservados. A nova percepção integra a fuga do rebanho descrita em [[MELHORIA-20261206-ia-inteligente-ovelha]].

## O que mudou

Cone de 120 graus, alcance adaptado à luz, postura e corrida, LOS por voxel; som de corrida, colocação, quebra e porta com investigação; memória de última posição e busca de 2,5–3,5 s ao chegar. O chamado da horda avisa ociosos próximos sem retransmissão automática. Flanqueamento temporário desaparece perto do alcance de ataque.

Amanhecer com céu exposto provoca dano solar periódico e busca de sombra até 11 blocos, incluindo água com apoio. A sondagem angular e BFS limitado usam buffers por entidade; o kit de degrau continua limitando subida/descida a um bloco. O catálogo atual não contém lava: o suporte rejeita um ID de lava quando definido ou marcado como hazard. Portas fechadas recebem som de pancada e pulso visual de malha sobreposta (a sobreposição oscila no impacto; a geometria estática do chunk não é deformada). Caça secundária segue a ovelha, sem alterar o contrato de dano/drops do rebanho.

O controlador legado continua acessível aos testes existentes. O novo caminho evita alocar vetores, arrays e closures por quadro nas decisões táticas; ainda há alocações preexistentes na animação, colisão, spawn e caminhos legados utilizados pelos testes. Medição real de desempenho pendente.

## Arquivos afetados

- `src/entities/zombie-ai.js`: memória, percepção, horda, busca de sombra, navegação.
- `src/entities/zombie-entity.js`: integração do mundo, audição, sol, portas e presa.
- `world-zombie-test.js`: movimento tático sem confundir memória com LOS de combate.
- `world-zombie-visibility.js`, `world-zombie-spawn.js`, `world-zombie-step.js`: reuso de raio, iteração e buffers do passo.
- `world-audio.js`, `src/core/game.js`: sons e eventos de jogo.
- `tests/zombie-ai.test.mjs`: sete cenários de teste.
- `index.html`: hashes de módulos alterados.

## Validação

Executar `npm run stamp`, `npm run check` e `npm test` antes de publicar commit, conforme requisito. A integração completa e FPS ainda não foram confirmados.
