---
data: 2026-12-04
status: em validação
tipo: arte procedural
tags: [ovelha, lã, voxel, texturas]
---

# Velo orgânico da ovelha

## Contexto
[[GUIA-DE-ARTE]] pede realismo tátil, micro-relevo e paleta contida. O modelo de [[MELHORIA-20261105-ovelha-aparencia]] tinha nove tufos, mas malhas de cor lisa e quinas retas. [[MELHORIA-20261105-ovelha-la-e-tesoura]], [[MELHORIA-20261106-ovelha-pescoco-grosso]] e [[MELHORIA-20261106-ovelha-vida-parada]] estabelecem contratos de tosquia, gola e respiração.

## O que mudou
- Campo de relevo toroidal 64×64 com semente 20261204, cachos irregulares, sombras internas, cristas direcionais, microfibras cruzadas e três paletas calibradas. O atlas de 32×32 e o fardo de 16×16 amostram a mesma arte.
- CanvasTexture singleton por cor no navegador; DataTexture em Node. O mapa é compensado pelo tint Lambert em espaço linear para não escurecer duas vezes. O material de cada animal continua clonável para o clarão.
- Núcleo maior, nove volumes com bevel compartilhado e normais contínuas, gola sobreposta e topete mais largo. A tosquiada perde os nove tufos/topete, tem núcleo e gola menores e UV mais densa de fibra curta.
- Pivôs de cabeça, pescoço, patas, cauda e lógica de golpe/recrescimento preservados. As malhas antigas e novas compartilham geometrias e texturas; nenhum bake durante o quadro.

## Arquivos afetados
- [[wool-textures]], [[world-textures]], [[world-sheep]]
- index.html, [[service-worker]] (v37)
- tools/ovelha-la-preview.html e .js
- tests/sheep-wool.test.mjs

## Validação
Testes de determinismo, paleta, costura, cache, geometria, tosquia e integração com o atlas/fardo. A ferramenta de preview importa o modelo real e permite alternar cor, luz e pasto. Revisão visual e medição de FPS no navegador ainda necessárias antes do merge.
