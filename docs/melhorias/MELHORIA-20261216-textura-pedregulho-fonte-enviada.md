# Textura do Pedregulho a partir da imagem enviada

**Data:** 2026-12-16

**Estado:** implementada nesta branch

## Mudança

A textura procedural de `COBBLE` foi substituída pela imagem enviada como referência. O PNG original fica em `assets/cobble-atlas-v1.png`, byte a byte, com 1248×832 e SHA-256 `090c09c6e363b0d6b7fcdbef0c81d6d6f4da7e2ded55af2c59c44fc1998e729e`.

A folha é lida como seis recortes quadrados de 416×416, organizados em 3×2 e associados às seis normais do bloco. O atlas do jogo continua com tiles de 32×32: cada pixel do tile usa o texel central do grupo de 13×13 correspondente (nearest-neighbor). Portanto, o arquivo original não é redimensionado nem substituído; o tile 32×32 é a representação derivada que o jogo renderiza.

## Integração

- `world-cobble-textures.js` fornece tanto o fallback síncrono em Node quanto o carregamento do PNG original no navegador.
- O mesher escolhe a região associada à face; um deslocamento cíclico determinístico por bloco distribui os seis recortes em paredes sem alterar a fonte.
- Ícone 3D e lascas de quebra amostram a mesma família de pixels.
- A versão do asset, o cache offline e `tools/pedregulho-textura-preview.html` acompanham a integração.

## Validação

`tests/cobble-textures.test.mjs` confere o hash e as dimensões do original, os 6.144 texels derivados contra os pontos exatos da fonte, o roteamento das seis faces, UVs, ícone, partículas e URL versionada. Validação completa: `npm test` 2215/2215, `npm run check` 509/509, `npm run stamp -- --check` e `git diff --check` sem erros.
