---
data: 2026-12-04
status: em validação
tipo: animação procedural
tags: [ovelha, joelho, marcha, criaturas]
---

# Ovelha — joelhos articulados

## Contexto
[[MELHORIA-20261106-ovelha-andar]] e [[MELHORIA-20261106-passada-e-balanco]] usam fase por distância. [[MELHORIA-20261204-ovelha-patas-cascos]] introduziu pelo curto, casco bipartido e poeira; [[MELHORIA-20261204-ovelha-cordeiros]] definiu escala juvenil.

## O que mudou
- Quatro cadeias leg (quadril/ombro) → knee (a 0,20 bloco) → shin e hoof, com upperLeg no quadril. Altura de repouso 0,40 bloco e casco 0,08, geometrias compartilhadas, UVs do pelo divididas no joelho.
- Cinemática planar de dois elos: na fase de apoio, o alvo longitudinal recua pela distância real, o quadril ajusta a altura pela extensão da cadeia e a sola fica horizontal no plano de apoio. No balanço, o joelho flexiona ~28° na caminhada e ~50° na fuga, com extensão suave antes do contato. As patas traseiras têm variação de fase interna ao balanço, preservando os contatos diagonais.
- Microflexão de 6° no contato, bob do tronco derivado da altura dos quadris (cabeça estabilizada e gola fixa para preservar a pastagem e o alerta), flexão frontal adicional de até 16° no arco de subida e leve flexão durante pastagem. Repouso retorna a zero. O cálculo é visual em terreno plano local, não IK com sondagem individual de voxel nem trava de pé em curvas.
- Cordeiros usam escala uniforme do rig e largura compensada nas malhas, mantendo as proporções e o apoio. Os materiais existentes participam do kit [[world-mob-hit]]. Poeira mantém a fase e usa a posição longitudinal do casco.
- Preview de perfil com 1×, 0,5× e 0,25×. Preview de crescimento também usa a cadeia articulada.

## Arquivos afetados
[[world-sheep]], index.html, [[service-worker]] (v42), tools/ovelha-patas-preview.html e .js, tools/ovelha-cordeiro-preview.js, tests/sheep.test.mjs (hierarquia intencionalmente alterada), tests/sheep-knee-animation.test.mjs.

## Validação
Testes de hierarquia, altura, amplitude, fase, sola transformada em adultos e cordeiros, degrau, pastagem, repouso e flash individual. Inspeção visual no navegador ainda necessária.
