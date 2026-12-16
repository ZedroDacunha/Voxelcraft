---
data: 2026-12-04
status: em validação
tipo: renderização e desempenho
tags: [fxaa, webgl, shaders, gráficos, pwa]
---

# FXAA — suavização de serrilhado

## Contexto
O renderer do jogo e do panorama usam Three.js r160 com antialias nativo desativado. [[world-render-resolution]] controla o buffer de 360p a 4K; [[world-graphics-quality]] adapta a escala. [[world-game-settings]] e [[world-options-view]] persistem as preferências. [[world-brightness]] usa CustomToneMapping.

## O que mudou
- Passe de tela cheia com um triângulo, alvo RGBA8 linear + depth, sem MSAA, filtro linear, sem mipmaps. Busca de borda inspirada em FXAA 3.11 (oito vizinhos, saída antecipada, busca limitada, teste de sinal e subpixel 0,55). Limiar mínimo 0,0625 e relativo 0,166. É uma implementação compacta, não a distribuição oficial NVIDIA nem uma reprodução bit a bit.
- A cena e a mão entram no mesmo alvo; a mão mantém clearDepth e some na pausa. O HUD e o blur CSS não são filtrados. R160 não aplica tone mapping a alvos comuns: o triângulo final aplica gama e conversão de saída uma vez. Como o alvo é RGBA8 linear, pode haver diferenças sutis em gradações escuras, altas luzes e composição transparente comparadas ao render direto.
- A opção Suavização (FXAA) fica em Gráficos, ligada por padrão em todos os presets, incluindo Média. Em automático desliga no piso da escala ou após três reduções sem ganho; volta ao recuperar 0,15 de escala acima do piso (ou o teto menor disponível). Se o teto já for o piso, oito leituras boas reativam o filtro. Quando a adaptação congela por falta de ganho, a supressão permanece até escolher novamente o modo. Preferência salva permanece intacta. Manual sempre respeita a escolha. A resolução fixa mantém o tamanho escolhido; o bypass de emergência ainda vale.
- Alvo redimensionado apenas em mudança de tamanho/qualidade/DPR. Recursos liberados ao desligar, sair da página ou esconder o panorama. Sem alocações de geometria/material por quadro, sem novos objetos por bloco. Off: framebuffer padrão, sem passe extra. Um alvo 4K RGBA8 sozinho usa cerca de 31,6 MiB mais profundidade e overhead de driver.
- Panorama reaproveita o pipeline e o toggle, sem alimentar a adaptação do mundo com sua cadência intencional de 30 FPS.

## Arquivos afetados
[[world-fxaa]], [[game]], [[menu-background]], [[world-game-settings]], [[world-graphics-quality]], [[world-options-view]], index.html, [[service-worker]] v44, tests/fxaa.test.mjs.

## Validação
Testes de ciclo de vida, dimensões, recurso único, bypass, ordem mundo/mão, persistência, emergência, DPR e estrutura GLSL. O pré-cache vem do importmap carimbado. A CI de navegador inclui leitura de pixels em Chromium/SwiftShader: borda diagonal, contagem de draw calls e brilho. Inspeção visual em hardware real e medição de FPS ainda são necessárias.
