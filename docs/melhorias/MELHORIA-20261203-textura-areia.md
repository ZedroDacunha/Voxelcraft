---
data: 2026-12-03
status: implementado
tipo: melhoria visual
esfera: texturas de terreno
arquivos_principais:
  - src/textures/block-textures.js
  - world-textures.js
  - tools/areia-textura-preview.html
  - service-worker.js
---

# Textura procedural da areia

## Contexto

A areia variava a luminosidade de uma única base amarela. A rampa autoral segue o [[GUIA-DE-ARTE]] e usa a resolução real do atlas de terreno, 32 × 32 texels. Conforme [[MELHORIA-20261203-granulado-no-terreno]], o detalhe fica preso ao material durante o movimento da câmera.

## O que mudou

O bege dourado é o tom predominante. O ocre marca pequenas depressões e dois cremes distinguem a areia clara dos grãos esparsos de quartzo. Dois campos de ruído com sementes fixas distribuem grupos de 2 × 2 e grãos individuais. Uma onda periódica de fase variável inclina discretamente a distribuição dos tons. As bordas seguem o mesmo campo que o interior.

O bloco colocado, a areia em queda e o ícone usam o tile SAND do atlas. A projeção do inventário aplica as três intensidades de luz habituais ao mesmo desenho.

![Tile, mosaico, ícone e materiais vizinhos](imagens/textura-areia.png)

## Arquivos afetados

- `src/textures/block-textures.js` contém a função da areia. `world-textures.js` encaminha o tile para ela na fábrica usada por `src/textures/texture-atlas.js`.
- `tools/areia-textura-preview.html` desenha o tile, o mosaico, os materiais vizinhos e o ícone diretamente das fontes do jogo.
- `index.html` registra os hashes dos módulos. `service-worker.js` guarda o preview em sua própria URL, preservando a página inicial offline. O gerador de `asset-versions.js` confirmou os hashes existentes das imagens de `assets/`, conforme [[BUG-20261105-textura-da-grama]].
- `tests/sand-texture.test.mjs` e `tests/service-worker-runtime.test.mjs` cobrem a arte, a leitura do ícone e o cache.

## Validação

- Revisão do mosaico de 6 × 6 e do ícone em 32 × 32. O teste mede a diferença entre pixels nas costuras e no interior nos dois eixos.
- 89 testes direcionados de arte, atlas, ícones, versionamento, PWA e higiene passaram. A suíte completa passou nos 1.499 testes.
- `node tools/check.mjs` validou 305 arquivos e os carimbos do importmap.
- Para rever no navegador, iniciar `node tools/serve.mjs` e abrir `/tools/areia-textura-preview.html`.
