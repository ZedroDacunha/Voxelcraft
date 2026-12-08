---
type: melhoria
date: 2026-12-08
status: concluido
component: [[world-online.js]]
tags:
  - multiplayer
  - webrtc
  - sincronizacao
  - pwa
  - testes
---

# Sincronização multiplayer WebRTC e higiene PWA

## Contexto

O canal WebRTC já sincronizava blocos, clima, chat e posição, mas os inventários de baús e fornalhas permaneciam locais. Drops também eram criados e coletados sem uma identidade compartilhada, permitindo divergência entre anfitrião e convidado. O envio contínuo de poses não tinha uma fila segura para mensagens críticas e as falhas ICE/NAT eram apresentadas como uma desconexão genérica.

## O que mudou

- Adicionado estado versionado de containers: o host mantém a revisão autoritativa, responde a solicitações de snapshot, valida revisões recebidas e replica slots e estado de combustível/preparo da fornalha.
- A simulação de fornalhas fica sob autoridade do host durante partidas online; o convidado aplica os snapshots recebidos e não avança o progresso localmente.
- Drops online recebem `dropId` atribuído pelo host. Solicitações de criação vindas do convidado são convertidas em IDs autoritativos; a coleta é confirmada uma única vez e replicada aos dois clientes.
- O DataChannel verifica `readyState`, limita poses a 64 KiB de buffer e mantém FIFO para mensagens críticas. Falhas ICE/conexão e ausência de candidatos exibem orientação sobre NAT/firewall e alternativa de outra rede/Wi-Fi.
- Encerramento limpa filas, estado de sala, callbacks e timers de drenagem/ICE/sinalização.
- Importmap do `index.html` foi atualizado com os hashes dos módulos alterados. O service worker já deriva o pré-cache dos módulos do importmap; `asset-versions.js` permaneceu inalterado porque nenhum PNG foi modificado.
- A auditoria manteve os módulos de roupa com nome de proposta em `src/player/`: eles são importados pelo outfit efetivamente usado pelo jogo. A cobertura de higiene agora protege essas dependências contra remoção acidental.

## Arquivos afetados

- `world-online.js`, `world-online-menu.js`, `src/core/game.js`.
- `tests/online-sync.test.mjs`, `tests/hygiene.test.mjs`.
- `index.html`.
- `service-worker.js` e `asset-versions.js` foram auditados; não precisaram de alteração de conteúdo.

## Validação

- `npm run stamp`: executado pelo CI; carimbo reproduzível aprovado.
- `npm test`: 1730 testes aprovados, 0 falhas, 0 ignorados.
- `npm run check`: aprovado; sintaxe de 343/343 arquivos e importmap/carimbos em dia.
- O workflow também executa a partida online em dois navegadores; o resultado desse job fica registrado no PR.

## Conexões no Obsidian

- [[world-online.js]]
- [[world-online-menu.js]]
- [[world-furnace-rules.js]]
- [[service-worker.js]]
