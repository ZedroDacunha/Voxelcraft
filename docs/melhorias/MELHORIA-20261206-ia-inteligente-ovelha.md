---
data: 2026-12-06
status: pendente-validacao-integrada
tipo: melhoria de comportamento
esfera: criaturas
arquivos_principais:
  - world-sheep.js
  - src/entities/sheep-ai.js
  - src/entities/sheep-entity.js
  - src/core/game.js
  - tests/sheep-ai.test.mjs
---

# IA inteligente da ovelha

## Contexto

A ovelha já tinha comportamento social, pastagem, percepção visual e fuga. O objetivo é ampliar a percepção ambiental sem substituir as animações e a física do kit de criaturas. Relacionado a [[GUIA-DE-ARTE]].

## O que mudou

- Sondagem local de terreno a cada meio bloco, com desvio angular e limite de subida/queda de um bloco. Água rasa só durante pânico de predador; não há natação em água profunda.
- Busca local por grama com iluminação suficiente e memória circular de seis células, propagada dentro do rebanho após uma mordida real.
- Detecção de zumbis até nove blocos, com alerta curto, fuga e aviso atrasado sem retransmissão do mesmo alerta.
- Busca de cobertura até nove blocos na chuva; passo e raio de passeio reduzidos à noite.
- Eleição de adulta, separação social e sondagens escalonadas. A IA nova usa armazenamento reutilizável; a lógica de animação preexistente ainda tem suas próprias alocações.
- Busca por caminho direto seguro, não um sistema A*: obstáculos complexos podem impedir a localização de um recurso.

## Arquivos afetados

- `src/entities/sheep-ai.js`: decisões e consultas locais.
- `world-sheep.js`: integração com estados, mordidas e deslocamento.
- `src/entities/sheep-entity.js`: balido de alerta, reutilizando o áudio de proximidade.
- `src/core/game.js`: dados de chuva, zumbis e luz, passados no frame reutilizado.
- `tests/sheep-ai.test.mjs`: testes unitários das funções novas.
- `index.html`: importmap sincronizado para os módulos alterados.

## Validação

A versão isolada do pacote passou nos cinco testes unitários. A publicação na branch de feature foi autorizada antes da validação integrada. Executar `npm run stamp`, `npm run check` e `npm test` na raiz; compatibilidade com a suíte anterior e medição de FPS em WebGL permanecem pendentes. Não mesclar à main antes de validar.

### Primeira execução da CI e correção

A CI inicial do PR #280 passou no teste multiplayer em dois navegadores e em 1665/1667 testes Node. Duas regressões em `sheep.test.mjs`: um alvo bloqueado permitia deslocamento lateral imediato e o cache de direção social interferia no alerta ao jogador. A correção invalida o cache quando muda o destino ou o estado de fuga, verifica o rumo original antes da repulsão, interrompe o passo ao rejeitar um alvo e adia o desvio para a próxima decisão. O atraso de reação conserva o rumo original. Os testes existentes permanecem inalterados; nova execução da CI necessária.
