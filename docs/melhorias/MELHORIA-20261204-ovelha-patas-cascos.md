---
data: 2026-12-04
status: em validação
tipo: arte e animação procedural
tags: [ovelha, patas, poeira, criaturas]
---

# Ovelha — patas, cascos e poeira (Subparte 1.2)

## Contexto
[[MELHORIA-20261204-melhoria-la-ovelha]] e [[MELHORIA-20261204-ovelha-rosto-expressivo]] definem velo e rosto. As canelas ainda usavam lã e cascos eram cubos inteiros. A passada por distância de [[world-sheep]] segue o princípio de [[world-gait]].

## O que mudou
- Mapas 32×32 de pelo curto (três cores) e queratina (um mapa comum), sombra do joelho, transição do punho e sola. Gerador determinístico e cache singleton, sem canvas por bicho. Materiais individuais integram o flash de [[world-mob-hit]] e a limpeza da entidade.
- Casco de dois dígitos chanfrados com fenda real à frente e ponte atrás, um único mesh e o envelope original (0,17 × 0,08 × 0,17). A canela termina dentro do casco, sem preencher a fenda. Mantidos os quatro pivôs e nomes hoof/shin.
- Poeira no cruzamento de fase de cada diagonal, só na fuga acima de 0,90 bloco/s, com apoio no chão e até 18 blocos do jogador. Posição interpolada no contato, leitura do voxel sob cada casco; grama, terra, areia e cascalho. Uma ou duas partículas por contato conforme qualidade, vida de 0,42 s; sem emitir em degraus durante arco/planeio, água ou passeio. O pool de [[world-creature-dust]] é o mesmo do Mofim, com rampas de cor pré-criadas. Partículas desligadas limpam o pool.
- Preview usa modelo, texturas e fase reais em uma esteira de inspeção, com controles de cor, passada, solo, golpe e tosquia. O preview não é uma simulação completa de navegação.

## Arquivos afetados
- [[world-sheep]], [[sheep-leg-textures]], [[world-creature-dust]]
- [[sheep-entity]], [[game]], [[service-worker]] (v39), index.html
- tools/ovelha-patas-preview.html e .js
- tests/sheep-legs.test.mjs

## Validação
Testes determinísticos de textura, cache, raio pela fenda, altura de apoio, contatos diagonais, qualidade, cor e tempo de vida da poeira, fuga real, flash e descarte. A inspeção visual e medição de FPS no navegador ainda são necessárias antes do merge.
