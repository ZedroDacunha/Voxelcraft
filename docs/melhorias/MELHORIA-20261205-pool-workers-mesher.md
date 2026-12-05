---
data: 2026-12-05
status: em-validacao
tipo: desempenho
tags: [mesher, workers, chunks, multithread, pwa]
---

# Pool paralelo de workers do mesher

## Contexto

[[MELHORIA-20261205-world-mesher-web-worker]] retirou a remalha de edição da thread principal e introduziu reciclagem de buffers. [[MELHORIA-20261205-otimizacao-cpu-gc-shaders]] manteve o orçamento de frame. Um único worker podia limitar a vazão de chunks.

## O que mudou

- Pool de 1 a 4 workers, padrão clamp(hardwareConcurrency - 2, 1, 4), reserva para jogo e geração do terreno. Override de diagnóstico `?mesherWorkers=2`. Um build em voo por worker; despacha para slots livres dentro do orçamento de CPU.
- Sets HIGH/NORMAL na thread principal, snapshot lazy da revisão mais recente no despacho; promoção e coalescência por identidade do chunk, distância/frustum. HIGH ultrapassa NORMAL pendente; não cancela CPU já iniciada. Nenhum segundo build simultâneo do mesmo chunk.
- Respostas verificadas por meshVersion e identidade, inclusive após unload/reload. Obsoletas não tocam GPU; reciclagem para o worker de origem. Scratch de entrada independente por slot, transferList deduplicada. Pool de pacotes livres limitado globalmente a 32 MiB (dividido pelos workers); rascunhos, buffers em trânsito e geometria não entram nesse limite.
- Ready HIGH/NORMAL separadas. Até duas aplicações por quadro; uma HIGH pode iniciar fora do teto de 2 ms, restantes dentro do orçamento cooperativo. Backpressure limita pacotes em voo/prontos a duas vezes a capacidade. Sem alteração na geometria ou shaders.
- Erro ou timeout de um worker redistribui trabalho; falha total mantém fallback síncrono. Dispose termina todos e limpa filas; pagehide encerra também terreno, exceto BFCache.
- F3 desktop/toque: workers ocupados/ativos, HIGH/NORMAL pendentes/prontos, obsoletas, média de meshing (CPU do worker incluindo packing). PWA v54.

## Arquivos afetados

- `src/world/world-mesher-pool.js`, `src/world/world-mesher-worker.js`, `src/core/game.js`.
- Service worker, importmap, testes e integração Chromium.

## Validação

- Testes de concorrência simulada com structuredClone real, prioridade, coalescência, rejeição obsoleta, reciclagem, fallback e encerramento.
- Chromium com dois workers forçados e teste de edição aplicada. CI verifica npm test e npm run check. Medições de p95, vazão e memória no notebook ainda pendentes; não se promete ganho linear nem ausência absoluta de spikes.
