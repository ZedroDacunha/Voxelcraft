---
data: 2026-12-05
status: em-validacao
tipo: desempenho
tags: [mesher, worker, transferable, chunks, pwa]
---

# Mesher em Web Worker com reciclagem de buffers

## Contexto

[[MELHORIA-20261204-mesher-worker-e-upload-budget]] já introduziu o núcleo de malhas em Worker. [[MELHORIA-20261205-otimizacao-cpu-gc-shaders]] preservou rascunhos e orçamento. Restavam a reconstrução síncrona de edições diretas e descarte dos pacotes transferidos.

## O que mudou

- Núcleo de dados isolado de canvas, shaders e geometria de itens, que ficam no módulo de renderização. Halo lateral e diagonal de um voxel, com altura compacta, estados e canais de luz independentes.
- meshVersion monotônica (revision mantida para handoffs); uma tarefa em voo, até duas respostas prontas, Set de chunks sujos. Snapshot criado só no despacho. Rejeição por versão e identidade do chunk antes de aplicar; sem tarefas duplicadas da mesma versão.
- Edição direta e blocos granulares têm prioridade, frustum e distância para exploração. Com Worker disponível não há remalha síncrona de edição; a atualização visual aguarda a resposta. Fallback local permanece por indisponibilidade/erro.
- Transferência explícita sem duplicatas/vazios. Rascunho do Worker nunca é destacado: pacote separado com views compactas e capacidade crescente. Depois de copiar para BufferGeometry própria, o cliente devolve os buffers do pacote, inclusive os obsoletos, ao pool limitado a 32 MiB e três por atributo/tipo. Snapshot de entrada volta ao cliente para reuso.
- Até dois uploads iniciados por frame e janela de 2 ms (orçamento cooperativo de CPU, não mede GPU). PWA v53, aliases versionados e módulos locais offline. Diagnóstico dbg.meshWorker() e dbg.meshVersionAt(x,z).

## Arquivos afetados

Mesher, worker, módulo de renderização, constantes de areia, game, cache/importmap, testes e integração Chromium.

## Validação

Testes de halo, versão, culling, transferência, ping-pong e independência da geometria; teste Chromium de Worker ativo com edição aplicada. CI valida sintaxe, importmap, PWA e suíte Node. A latência real de edição e os picos de frame ainda precisam ser medidos no hardware do jogador; snapshots e uploads continuam tendo custo na thread principal.
