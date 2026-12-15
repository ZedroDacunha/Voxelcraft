---
type: melhoria
status: substituido
date: 2026-12-14
area: crafting-table
---

# Câmera de ombro e UI compacta na bancada

> **Substituída em 2026-12-15** por [[MELHORIA-20261215-bancada-sem-camera-de-ombro]]: a transição de câmera sobre o ombro foi removida por completo. A bancada fica em 1ª pessoa e só o painel compacto permanece.

## Contexto
Ao interagir com a bancada de trabalho ([[crafting-table-3x3]] / `CRAFTING_TABLE`), a câmera em primeira pessoa ficava colada no bloco e a UI de inventário ocupava a tela inteira, escondendo o tampo 3x3. Isso dificultava entender a relação entre o bloco no mundo e a grade de crafting.

Esta melhoria implementa a Parte 1 da experiência imersiva da bancada: transição suave de câmera para um enquadramento de ombro (over-the-shoulder) e layout compacto da UI, mantendo a lógica real de crafting/inventário intacta.

## O que mudou
- Criado o módulo puro [[src/player/crafting-camera.js]] com:
  - cálculo determinístico do foco no centro do tampo da bancada (`x+0.5, y+1.0, z+0.5`);
  - cálculo da pose da câmera atrás/acima do ombro do jogador, mirando o tampo (pitch para baixo na faixa alvo);
  - recuo seguro da câmera quando há blocos sólidos entre o tampo e a posição desejada (`pullCameraOutOfSolids`);
  - controlador de transição com `ease-in-out` (~320 ms, dependente de `dt`) para entrada e retorno à 1ª pessoa;
  - estado explícito de visão de bancada (`isCraftingViewActive`) para ocultar a mão em 1ª pessoa;
  - utilitários de snapshot/diff da grade 3x3 e payload do hook `onCraftingGridChange`.
- Integrado o fluxo de abertura/fechamento da bancada em [[src/core/game-hud-input.js]]:
  - ao abrir `CRAFTING_TABLE` do mundo, entra em estado dedicado de bancada (`isCraftingTableOpen`) e inicia a câmera de ombro;
  - ao fechar por `E`/`ESC`/botão fechar, a UI fecha e a câmera retorna suavemente para a pose FPP antes de restaurar o controle/pointer lock no desktop;
  - em toque, o fechamento respeita o fluxo existente (sem pointer lock);
  - guarda de segurança cancela animação pendente em transições/sessão e evita conflito ao abrir inventário normal durante retorno.
- Atualizado [[src/core/game-block-actions.js]] para passar as coordenadas do bloco da bancada ao abrir o inventário da estação.
- Atualizado [[src/core/game.js]] para aplicar a pose da câmera de bancada no loop de render, manter o corpo do jogador visível no enquadramento e esconder a mão de 1ª pessoa durante a visão da bancada.
- Ajustado [[styles.css]] para esconder a retícula durante `crafting-table-open`.
- Ajustado [[inventory.css]] para modo compacto da bancada (`crafting-table-compact-mode`): painel ancorado à direita, menor, translúcido, com 3x3 + seta + resultado, mini-inventário 3x9 e hotbar 1x9; livro de receitas como popover discreto no lado direito (sem cobrir o tampo); responsivo para telas menores.
- Registrado o módulo no cache PWA em [[service-worker.js]] e atualizado o carimbo de importmap em [[index.html]] via `npm run stamp`.
- Adicionado teste determinístico [[tests/crafting-camera.test.mjs]] cobrindo pose de ombro, recuo por colisão, transição suave de entrada/retorno e emissão de mudanças da grade (`onCraftingGridChange` payload).

## Arquivos afetados
- [[src/player/crafting-camera.js]]
- [[src/core/game-hud-input.js]]
- [[src/core/game-block-actions.js]]
- [[src/core/game.js]]
- [[inventory.css]]
- [[styles.css]]
- [[service-worker.js]]
- [[index.html]]
- [[tests/crafting-camera.test.mjs]]
- [[docs/melhorias/MELHORIA-20261214-crafting-camera-ombro.md]]

## Validação
- `npm run check`: passou (sintaxe + importmap/carimbos em dia).
- `npm test`: passou 100% (`2178` testes, `0` falhas).
- `node --test tests/crafting-camera.test.mjs`: passou (`6` testes, `0` falhas).

Validação manual visual recomendada (não executada neste ambiente): abrir bancada no mundo, confirmar enquadramento sobre o ombro com tampo visível, fechar com `E`/`ESC`/`X` e validar retorno suave à 1ª pessoa; abrir inventário normal com `E` fora da bancada para confirmar comportamento original.
