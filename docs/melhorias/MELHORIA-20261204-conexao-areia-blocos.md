---
data: 2026-12-04
status: em validação
tipo: arte procedural e malha
tags: [areia, terreno, atlas, connected-textures]
---

# Conexão visual da areia

## Contexto
[[GUIA-DE-ARTE]], [[MELHORIA-20261203-textura-areia]] e [[MELHORIA-20261203-granulado-no-terreno]] definem paleta, grão e continuidade da areia. A borda entre materiais era seca. O mesher de chunk continua em game.js; [[world-mesher]] concentra os helpers puros e a configuração visual.

## O que mudou
- Máscara de oito direções em dois bytes (nível igual e um acima), apenas no topo exposto de grama, terra, pedra e cascalho. Areia enterrada sob sólido não conecta no mesmo nível. Franja de cerca de 6–11 texels, mais curta nos degraus, cantos arredondados por união suave de distâncias e grãos individuais determinísticos.
- Atlas auxiliar de máscaras 512×512 RGBA, R = nível igual, G = nível acima, 256 combinações cada, cache singleton. A cor é o próprio tile SAND na UV local do atlas original, antes de AO, cor de vértice, tocha e fog. Nenhuma alteração de tamanho/UV do atlas principal, nenhum quad adicional, material ou grupo de draw call.
- Um Uint16 por vértice, preenchido na reconstrução do chunk e reutilizado no scratch. Custo adicional de shader e memória existe, mas sem polling de vizinhos por frame. As alterações de areia remalham chunks visíveis afetados, inclusive diagonais; a gravidade usa o mesmo caminho setBlock/remeshGranular. Chunks ausentes ficam para a fila normal.
- Preview lado a lado com a arte real, máscara e iluminação Lambert, sem simulação completa do mundo.

## Arquivos afetados
[[block-textures]], [[texture-atlas]], [[world-mesher]], [[game]], [[world-mesh-buffers]], index.html, [[service-worker]] v43, tools/areia-conexao-preview.html e .js, tests/sand-connection.test.mjs e helper do golden (o atributo novo é verificado separadamente; bytes antigos continuam iguais).

## Validação
Máscaras cardeais/diagonais/desnível, elegibilidade, grãos e cor, orientação do atlas auxiliar, cache, composição do shader, malha real, compatibilidade do golden. Revisão visual e medição de FPS ainda necessárias.
