---
type: melhoria
date: 2026-12-17
status: concluido
area: crafting-table
---

## Contexto

Após o refactor para reutilizar o braço real do personagem ([[MELHORIA-20261217-braco-articulado-mesa-de-trabalho]]) e a correção de iluminação na mesa de trabalho ([[BUG-20261217-iluminacao-blocos-e-braco-bancada]]), este polimento refina a transição visual, a coalescência da fila, o anti-clipping, o encaixe da miniatura na mão por categoria e o feedback sonoro procedural no instante do toque com o tampo.

## O que mudou

- **[[crafting-table-arm.js]]**:
  - **Transição contínua e paridade no frame 0**: `computeRestLocal` reposicionado para o canto inferior direito em 1ª pessoa (`restRightArmPos + (0.05, -0.52, +0.26)`), reduzindo salto na entrada/saída com `handScene`; materiais unificados e ocultação de `playerHeldItem` entram já no primeiro quadro ativo e são integralmente restaurados ao encerrar, fechar (`close`) ou quebrar a bancada.
  - **Fila inteligente e ritmo**: `MAX_QUEUE` reduzido de `5` para `3`; pares opostos ainda pendentes (`fill` + `empty` no mesmo slot e `move` A→B + `move` B→A) se anulam; atualizações pendentes no mesmo slot são substituídas in-place; `craft` limpa pendentes redundantes de arranjo e roda mais curto e expressivo (`CRAFT_DURATION = 0.22 s` contra `0.28 s` em `fill`/`empty` e `0.32 s` em `move`). Em rajadas, o tempo acelera progressivamente (`FAST_DURATION = 0.18 s`, `BURST_DURATION = 0.13 s`).
  - **IK rígido e anti-clipping**: `scale.set(1, 1, 1)` travado em `rightArm`, `elbow` e `handTipAnchor` em qualquer distância (`2 m`, `4 m`, `6 m`) e no agachamento; trava vertical explícita (`HAND_MIN_CLEARANCE_Y = 0.055`) impede que a mão ou a miniatura atravessem `y = tableY + 1.0` nos slots `0..8`; `_poleDynamic` ajusta levemente o cotovelo na coluna esquerda sem inversões bruscas; `playerArmor.sync()` roda sempre após escrever a pose IK.
  - **Encaixe da miniatura por categoria**: exportada `computeArmPreviewTransform(category)` com offsets/rotações próprios para `block`, `tool`, `plant` e `flat`, sempre à frente dos dedos sem atravessar a manga.
  - **Callback `onContact`**: dispara uma única vez por gesto no instante exato do toque (`place`, `pickup`, `craft`).
- **[[world-audio.js]] e [[sound-engine.js]]**:
  - Receitas procedurais leves em `SOUND_RECIPES`: `'craft-place'`, `'craft-pickup'` e `'craft-done'` (`repeat: 2`, `gap: 0.045`).
  - Método `playCraftingTableSound(kind)` com cooldown curto (`65 ms`, permitindo `craft` cortar o cooldown de toques menores), variação sutil de pitch (`0.94..1.06`) e tolerância total à ausência de `AudioContext`.
- **[[crafting-table-items.js]]**:
  - Adicionado `pulseSlot(slotIndex, startScale)` para um leve *pop* de assentamento no item produzido/pousado sem mexer na iluminação nem nas dimensões da grade.
- **[[game-hud-input.js]] e [[game.js]]**:
  - `playCraftingTableSound` reexportado por [[game-hud-input.js]] e conectado a `onContact` em [[game.js]] junto com `display.pulseSlot(...)`.
  - `createArmItemPreview` classifica cada item em `block`, `tool`, `plant` ou `flat` usando `computeArmPreviewTransform`.

## Preservação de escopo

- Mantidas intactas a correção de iluminação de [[BUG-20261217-iluminacao-blocos-e-braco-bancada]], a escala rígida `(1, 1, 1)`, zero alocações por quadro, receitas, física de blocos, câmera (`crafting-camera.js`), CSS e inventário comum (`E`).

## Arquivos afetados

- `src/player/crafting-table-arm.js`
- `src/player/crafting-table-items.js`
- `src/audio/sound-engine.js`
- `world-audio.js`
- `src/core/game-hud-input.js`
- `src/core/game.js`
- `index.html` (gerado por `npm run stamp`)
- `tests/crafting-table-arm.test.mjs`
- `tests/crafting-table-items.test.mjs`
- `docs/melhorias/MELHORIA-20261217-polimento-braco-bancada.md`

## Validação

- `npm run stamp` — importmap e versões de cache atualizados.
- `npm run check` — sintaxe e carimbos verificados.
- `npm test` — suíte completa executada sem falhas.
