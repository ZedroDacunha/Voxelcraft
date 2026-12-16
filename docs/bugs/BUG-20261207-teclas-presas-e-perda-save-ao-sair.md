---
type: bug-report
date: 2026-12-07
status: resolvido
severity: media
component:
  - "[[game-pointer-lock.js]]"
  - "[[world-save-manager.js]]"
  - "[[world-save-worker.js]]"
tags: [bug, inputs, pointer-lock, save, indexeddb, quota, lifecycle]
---

# Teclas presas e perda de save ao sair

## Contexto e Sintomas

Perder foco pode impedir a entrega de keyup/mouseup. Abrir inventário ou chat pode deixar estados de movimento e mineração ativos. Fechar uma aba antes do debounce pode perder progresso; cota cheia impede o commit.

## Causa Raiz

A limpeza de input dependia de alguns caminhos de UI e do unlock indireto, sem listener global de foco. O save de saída era incondicional, sem revisão suja/confirmada, e a cota só disparava erro permanente sem tentar recuperar espaço.

## Solução Aplicada

- Reset DOM-free centraliza flags, conjunto de teclas, mineração e uso; blur, hidden, perda do lock real e transições de UI usam a mesma limpeza. Autorepeat antigo não ressuscita movimento.
- Revisões sujas e confirmadas distinguem mudanças de gravações já concluídas. Flush cancela debounce/retry, usa o build que assenta areia/cascalho e mantém lease até commit; hidden antecipa a escrita, pagehide força fallback local quando necessário. BFCache mantém a sessão. Listeners são removidos no encerramento.
- Cota: escrita protegida por lease tenta uma vez após excluir exclusivamente o backup rotativo do próprio mundo quando o principal é conhecido como válido; nunca exclui principal, importação, rejeitado ou outro mundo. Se persistir, alerta recomenda exportar ou apagar mundos antigos.
- O fechamento abrupto do processo do navegador não pode garantir a conclusão de IndexedDB; o flush é best effort e começa em hidden, antes do pagehide.
- O snapshot também devolve itens do cursor e da grade de craft para o inventário serializado, convertendo excedentes em drops recuperáveis sem modificar a sessão viva. Antes de concluir o carregamento, o lifecycle não grava um mundo parcialmente inicializado.
- Cache v57 e regressões automatizadas.

## Regra de Evolução para a IA

> Toda transição de foco/UI deve usar o reset centralizado de inputs. Toda persistência deve tratar explicitamente QuotaExceededError e pagehide, preservar a posse do lease, limitar recuperação a uma tentativa e nunca excluir o save principal para liberar espaço.

## Conexões no Obsidian

- [[game-pointer-lock.js]]
- [[world-save-manager.js]]
- [[world-save-worker.js]]
- [[world-save-lock.js]]
- [[BUG-20261104-save-falha-silenciosa]]
