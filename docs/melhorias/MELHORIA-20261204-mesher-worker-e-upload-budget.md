---
data: 2026-12-04
status: em validação
tipo: desempenho
tags: [mesher, worker, webgl, chunks]
---

# Mesher em worker e orçamento de upload

## Contexto
[[MELHORIA-20261201-fila-de-chunks-sujos]], [[MELHORIA-20261201-cache-de-chunk]] e [[MELHORIA-20261201-alocacoes-do-mesher]] preservam a fila bloqueada, cache de consulta e arrays de rascunho. O mesher real ainda rodava em game.js.

## O que mudou
- Núcleo de buffers extraído sem alterar regras de face, UV, AO, água, areia, orientação, portas/camas, tocha e forno. Snapshot de voxels/luz com halo diagonal de uma célula e estados compactos. Arrays próprios transferidos (sem transferir o mundo vivo), um job em voo e duas respostas prontas no máximo. Revisão, identidade do chunk e última revisão já aplicada validadas na chegada e aplicação; resposta concorrente com edição direta não reaplica nem reagenda a malha.
- Fila prioriza edição direta (núcleo local no quadro seguinte) e distância. Worker de módulo sem dependências externas; fallback síncrono por erro/CSP/ausência. Luz ainda recalculada na thread principal. Vegetação permanece na thread principal e é sincronizada antes do snapshot.
- Até dois resultados aplicados por World.update e janela de 2,5 ms para iniciar novos uploads. Mede preparação/atualização CPU, não tempo efetivo GPU: Three.js envia buffers no render. Operação indivisível pode exceder 2,5 ms. A troca atômica de voxel/areia cadente aguarda a confirmação da revisão: o bloco não começa a cair antes de retirar a malha estática; ao pousar fica visível até o voxel definitivo aparecer. Cascatas entram com prioridade intermediária no mesmo orçamento (inclusive no fallback). Isso pode atrasar a animação em fila congestionada, mas evita duplicação e picos de remalha síncrona. Descarregar o chunk conclui os callbacks pendentes.
- Reuso de mesh/geometria quando capacidade permite, update ranges, drawRange, bounds dos dados ativos, descarte ao crescer ou descarregar, matriz estática. Não há greedy meshing novo.
- Cache v47 e resolução dos imports sem query do worker pelo mapa da casca atual; offline pode recorrer ao fallback se o worker falhar.

## Arquivos afetados
[[world-mesher]], [[world-mesher-worker]], [[world-mesh-buffers]], [[world-falling-blocks]], [[game]], [[service-worker]], index.html e testes.

## Validação
Golden de malha anterior preservado, testes de halo, revisão, prioridade, budget, fallback, transferência e geometria. Necessário medir p95/p99 e quadros >50ms em percurso real com F3, mesma resolução e seed. Sem garantia de eliminar todos os stutters.
