---
data: 2026-12-03
status: implementado
tipo: melhoria visual
esfera: efeitos climáticos
arquivos_principais:
  - src/textures/rain-textures.js
  - tools/chuva-textura-preview.html
  - tools/chuva-textura-preview.js
  - tests/rain-texture.test.mjs
---

# Gotas de chuva

## Contexto

O ciclo de [[MELHORIA-20261127-clima-do-ceu]] já distingue luz diurna, crepúsculo e noite. Este módulo prepara a textura para uso por um emissor. A simulação está disponível na ferramenta de inspeção. A ocorrência de precipitação durante partidas fica para a etapa de clima.

## O que mudou

A folha de 128 × 128 contém quatro faixas verticais. A cauda ganha espessura e opacidade ao se aproximar da cabeça arredondada. Um filamento claro deslocado para a esquerda sugere refração. Uma semente fixa define as pequenas variações entre as gotas. A transparência chega a zero dentro de cada célula, antes da vizinha.

![Gotas ampliadas sobre xadrez e fundo escuro](imagens/gotas-chuva.png)

## Uso e custo

- Obter a textura com `getRainDropTexture()` ao preparar o material. A instância pertence ao módulo e pode ser compartilhada por vários lotes.
- Usar `{ ...RAIN_MATERIAL_PRESET, map: getRainDropTexture() }` no material. Modular `color` e `opacity` com a iluminação atual. O preview demonstra três combinações com a mesma textura.
- `getRainDropVariantUV(i)` aceita índices de 0 a 3 e fornece offset e escala em U e V. Para quads, aplicar à UV local; para pontos, usar a coordenada local do sprite com Y orientado da base à cauda. Alterar as UVs do lote preserva o mapa compartilhado.
- O preview usa uma geometria instanciada, buffers estáticos e um uniforme de tempo. A opção de zero gotas serve como referência. O custo de mistura dos fragmentos depende da resolução e da sobreposição. Ao integrar um emissor ao mundo, aplicar o controle de partículas e o limite de densidade de [[MELHORIA-20261127-opcoes-de-efeitos]].
- O pré-cache obtém o novo módulo versionado do importmap. O cache passou a v30. A textura é gerada no navegador; o manifesto de imagens de assets conserva os hashes existentes.

## Validação

Os testes comparam os bytes de duas gerações, examinam as quatro bordas de cada célula e a diferença entre cabeça, cauda, halo e filamento. Outro teste conta as criações de canvas e contexto, verifica a identidade da textura e as quatro janelas UV.

Para inspecionar, iniciar `node tools/serve.mjs` e abrir `/tools/chuva-textura-preview.html`. Comparar 0, 128, 512 e 2.048 gotas na mesma janela e no mesmo cenário. O painel indica FPS, intervalo médio entre quadros e chamadas de desenho do preview.
