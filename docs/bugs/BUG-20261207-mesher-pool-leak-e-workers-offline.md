---
type: bug-report
date: 2026-12-07
status: resolvido
severity: alta
component:
  - "[[world-mesher-pool.js]]"
  - "[[world-mesher-worker.js]]"
  - "[[service-worker.js]]"
tags: [bug, mesher, workers, performance, vram, pwa, offline]
---

# Cancelamento de malhas, transferências e cache de workers

## Contexto e Sintomas

Chunks que saem da janela ativa podem ter builds em curso ou resultados ainda não enviados à GPU. Transferências de snapshots e pacotes de malha precisam aceitar views com memória em comum. Workers de módulo são carregados sem query, fora do importmap da página.

## Causa Raiz

A proteção por identidade/revisão já existia, mas a invalidação de unload não incrementava a revisão explicitamente nem marcava o job em voo como cancelado. A entrada de upload dependia do chamador, e o chunk descarregado mantinha a referência da malha descartada. A coleta de buffers já filtrava duplicatas por lista; a regra agora é centralizada em Set, incluindo o retorno combinado e a reciclagem. O cache explícito não incluía o gerador de terreno nem todo o grafo de dependências dos workers.

## Solução Aplicada

- Cancelamento remove HIGH/NORMAL e resultados prontos, incrementa a revisão e impede reaplicação ou reagendamento de jobs cancelados. O slot permanece ocupado até resposta ou timeout.
- O mapa de chunks é a autoridade no pool e no upload. A geometria do chunk descarregado é descartada e sua referência anulada, sem criar geometria para resultados obsoletos.
- Coleta de transferíveis com Set, excluindo buffers vazios, destacados e SharedArrayBuffer. Views aliased retornadas não são reutilizadas em dois campos de scratch.
- Cache v56: URLs sem query dos três workers e seus imports transitivos explícitos. Preserva o importmap versionado.
- Regressões de filas pendentes/prontas, cancelamento em voo, recarga de coordenada, descarte de geometria, structuredClone e pré-cache offline.

## Regra de Evolução para a IA

> Nunca enviar ArrayBuffers sem deduplicação via Set; excluir buffers vazios, destacados e não transferíveis. Nunca adicionar um worker sem incluir seu arquivo e os imports transitivos no service-worker.js. No unload, cancelar jobs antes de qualquer upload futuro e validar identidade no mapa antes de tocar na GPU.

## Conexões no Obsidian

- [[world-mesher-pool.js]]
- [[world-mesher-worker.js]]
- [[service-worker.js]]
- [[MELHORIA-20261205-pool-workers-mesher]]
