---
data: 2026-12-05
status: em-validacao
tipo: melhoria de performance
esfera: renderização GPU
arquivos_principais:
  - src/world/world-fxaa.js
  - world-render-resolution.js
  - world-graphics-quality.js
  - src/core/game.js
---

# Otimização FXAA e DPR automático

## Contexto

Após [[MELHORIA-20261204-mesher-worker-e-upload-budget]], o foco é o custo por pixel do [[MELHORIA-20261204-fxaa-pos-processamento]]. O renderer já nasce sem MSAA e o alvo já não usa stencil, mipmaps ou multisampling.

## O que mudou

- Janela nativa: teto DPR 1 com FXAA, 1,25 em máxima e monitor de alta densidade com largura física estimada acima de 2560. Sem FXAA, 1,25 ou 1,5 na máxima com margem sustentada de FPS e CPU (proxy, não medição da GPU).
- O bypass temporário não eleva o teto. Histerese de 2,75 s para redução e 5,5 s para recuperação; FXAA retorna antes de elevar o DPR. Aba oculta interrompe a janela.
- ?pr=1 trava DPR nativo em 1. Resoluções fixas preservam os pixels, salvo limite físico da GPU conforme [[MELHORIA-20261105-resolucao-do-jogo]].
- Inverso da resolução calculado apenas na criação ou resize do alvo. Thresholds, cor, bypass, mão e menus preservados.

## Arquivos afetados

- FXAA, resolução, qualidade e game.js; service-worker v48, importmap atualizado.
- Testes unitários de DPR, histerese e uniformes; prova WebGL em tools/test-fxaa-render.mjs estendida para resize.

## Validação

- CI do PR executa npm test, npm run check e a prova WebGL em Chromium/SwiftShader. Resultados devem ser verificados antes do merge.
- Comparar FPS, frame time, nitidez de materiais e menus no notebook real. Nenhum ganho de FPS foi medido ainda.
