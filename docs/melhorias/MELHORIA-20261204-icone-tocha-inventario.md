---
data: 2026-12-04
status: em validação
tipo: arte de interface
tags: [tocha, pixel-art, inventário, hotbar]
---

# Ícone autoral da tocha no inventário

## Contexto
[[GUIA-DE-ARTE]] exige grade 16×16, alpha binário, identidade própria e madeira das tábuas. [[MELHORIA-20261107-cabo-de-tabua]] fixa a rampa comum. [[MELHORIA-20261202-faixas-da-tocha]], [[MELHORIA-20261203-labaredas-da-tocha]] e [[MELHORIA-20261204-tocha-colocada]] definem o carvão, as duas faixas e a chama do modelo 3D. O sprite anterior ainda era gerado em world-textures.js por linhas horizontais de cor.

## O que mudou
- Grade autoral fixa com 59 pixels preenchidos, ponta assimétrica, um pixel de margem transparente e haste central. Não há PRNG, AA ou halo semitransparente: a luminosidade é desenhada dentro da grade.
- Cabo usa CABO_PALETA (mesmas tábuas), com sombra marrom tingida, veio e luz superior/esquerda. Cabeça de carvão com duas faixas de fixação e fissuras de brasa #e85d1a e #ff8c24. Chama #f26a1b, #ffb833 e #fff2a6.
- Fonte única createTorchSpritePixels em item-textures.js; world-textures.js usa o cache de sprites e dobra cada pixel 2×2 na célula existente de 32 px. inventory-assets extrai a mesma célula para a classe CSS de inventário, hotbar e resultado da receita. O código legado de recorte da tocha na mão era inalcançável e foi removido; os modelos 3D e a iluminação não mudaram.
- Preview em 1×, 4×, 8× e 16×, comparação com picareta, pá, espada e maçã, usando o atlas e as classes de slot reais.

## Arquivos afetados
[[item-textures]], [[world-textures]], [[game]], index.html, [[service-worker]] v45, tools/tocha-icone-preview.html e .js, tests/torch-icon.test.mjs.

## Validação
Grade, determinismo, margem, continuidade da peça, paletas, alpha do atlas 2×, cache e extração do CSS. Testes de arte e modelos existentes preservados. Inspeção no navegador e avaliação estética final necessárias.
