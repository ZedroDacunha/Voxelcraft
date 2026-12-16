---
data: 2026-12-04
status: implementado
tipo: melhoria visual
esfera: texturas de terreno
arquivos_principais:
  - src/textures/block-textures.js
  - world-break-particles.js
  - tools/cascalho-textura-preview.html
  - tests/gravel-block.test.mjs
---

# Cascalho de margem de rio

## Contexto

O gerador anterior já distribuía sementes em Voronoi. O raio independente de cada pedra, porém, deixava os contornos pouco relacionados com os vizinhos. Duas camadas de ruído por texel e pontos claros inclusive nas frestas competiam com o relevo em 32 × 32. O atlas já chamava a função correta. A areia vem de `sandPixel`, a grama de `world-ground-textures.js` e o cascalho de `gravelPixel`. As três rotas se encontram em `createTilePixelSource`, usada pela fábrica de atlas que `game.js` importa.

## O que mudou

A distância às bissetrizes dos vizinhos define a largura de cada seixo. A suavização no encontro de três pedras arredonda os cantos e expõe o saibro. Pares de sementes, deslocamentos periódicos e uma cor por célula distribuem pedras estreitas e largas entre ardósias, taupes e calcários. Cada seixo recebe luz no alto à esquerda e sombra em sua borda inferior direita.

No saibro, três tons terrosos se misturam lentamente. Sobre as pedras, o mesmo par de escalas da areia (2 × 2 e 1 texel) acrescenta granulado fino. Os pontos de quartzo ficam afastados das frestas. O cálculo usa coordenadas periódicas nos dois eixos. O primeiro acesso gera e guarda os 3.072 bytes RGB do tile. A escala segue o [[GUIA-DE-ARTE]], a [[MELHORIA-20261203-textura-areia]] e a [[MELHORIA-20261203-granulado-no-terreno]].

O terreno, o bloco em queda e o ícone de inventário leem a mesma arte. As lascas de cascalho usam o material do terreno e seis recortes de quatro por quatro texels desse tile. Todos os fragmentos compartilham a geometria de recorte.

![Comparação do cascalho, mosaico, materiais em contato e ícone](imagens/cascalho-voronoi.png)

## Arquivos afetados

- `src/textures/block-textures.js` contém o gerador e seu cache.
- `world-break-particles.js` e `src/core/game.js` ligam as lascas ao material do mundo.
- `tools/cascalho-textura-preview.html` desenha o tile, o mosaico 6 × 6, os quatro materiais encostados e o ícone extraídos do atlas final, após a quantização do jogo.
- `index.html` registra os hashes gerados por `npm run stamp`. O cache do `service-worker.js` passou para v33. O PNG de comparação pertence à documentação.
- `tests/gravel-block.test.mjs` cobre textura, catálogo, ícone, lascas e geração.

## Validação

- Dois bakes independentes coincidiram nos 1.024 texels. Os testes medem o contraste nas duas juntas do mosaico, a continuidade dos tons entre pixels próximos e a sequência luz, flanco e fenda em três seixos.
- Os testes das lascas verificam o material compartilhado e as coordenadas UV das seis faces dentro do tile de cascalho.
- `npm run check` aprovou 312 arquivos e os carimbos do importmap. A suíte completa passou nos 1.537 testes.
- Para conferir a arte em escala, inicie `npm start` e abra `/tools/cascalho-textura-preview.html`.
