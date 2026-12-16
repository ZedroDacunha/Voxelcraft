---
data: 2026-12-04
status: em validação
tipo: animação e comportamento
tags: [ovelha, pastagem, rebanho, criaturas]
---

# Ovelha — Parte 2: mastigação e curiosidade

## Contexto
[[MELHORIA-20261105-ovelha-pastando]], [[MELHORIA-20261105-ovelha-rebanho]] e [[MELHORIA-20261106-ovelha-olhar]] definem mordida única, recrescimento, liderança e olhar amortecido. [[MELHORIA-20261204-ovelha-rosto-expressivo]] fornece mandíbula e orelhas articuladas.

## O que mudou
- Mordida bem-sucedida arma 2,8 s de mastigação, reservados para a subida e cabeça erguida, com ritmo de 3 Hz, movimento lateral/vertical da mandíbula, focinho e orelhas. A pose de repouso é recuperada exatamente; susto, fuga ou golpe aceito cancelam imediatamente, inclusive no bando. Mantidos os tempos de pasto, terra e bônus de lã.
- A isca vem do slot selecionado real do inventário, não do modelo visual da mão. Maçã, sementes de trigo e capim alto são reconhecidos; trigo maduro só se o catálogo vier a defini-lo. Nenhum item é consumido.
- Até 7,8 blocos, se jogador não estiver correndo agressivamente, ovelha olha, aproxima a 0,72 bloco/s e freia até 2,2 blocos. A distância é limitada antes de chamar a física original, inclusive em quadros longos. Guardar item, sair do raio ou susto encerra interesse. Liderança e alvos do passeio não são substituídos; retorno usa o seletor normal do rebanho.
- A aproximação usa a navegação local existente, não um novo pathfinding nem uma simulação de colisões entre ovelhas. O preview do rosto demonstra a mastigação.

## Arquivos afetados
- [[world-sheep]], [[game]], [[service-worker]], index.html
- tools/ovelha-rosto-preview.js
- tests/sheep-behavior.test.mjs

## Validação
Testes do catálogo, mordida, bônus, mandíbula, susto, golpe, rebanho, distância segura, troca de item, corrida e raio. PWA v40, hashes atualizados. Inspeção visual no navegador permanece necessária.
