---
type: melhoria
status: concluida
date: 2026-12-18
area: world-textures
---

# Textura da pedra copiada do atlas de referência

## Fonte e resolução

A textura veio da imagem anexada pelo usuário: PNG RGB de **1248×832 px**, copiado sem recompactação nem edição (`SHA-256 37fc2c57c6aa667b885c1dec68b235b57fd59a9129dbf7abb5b0a5a2d0db4cbd`). A imagem é um atlas 3×2 com células de 416×416 px, uma para cada direção da pedra.

A engine mantém seus tiles em 32×32 px. No render, cada recorte de 416×416 é reduzido em escala inteira 13:1 com `imageSmoothingEnabled = false` (nearest-neighbor). O fallback síncrono conserva a mesma amostragem: pega o texel central de cada grupo 13×13, sem média, recoloração, quantização, desenho procedural ou retoque de bordas. Assim, o PNG original permanece intacto no repositório e o jogo usa os mesmos pixels de origem no limite 32×32 do atlas global.

## O que mudou

- **[[assets/stone-atlas-v1.png]]**: contém a imagem recebida byte a byte. As seis células mantêm a ordem do atlas: +Z, +X, +Y, −Z, −X, −Y.
- **[[world-stone-textures.js]]**: descreve os recortes de 416×416, fornece o fallback RGB determinístico de 96×64 e mapeia cada recorte para o tile lógico correspondente. O teste compara os 6.144 texels lógicos com a amostra central exata da imagem.
- **[[world-textures.js]]**: reduz os seis recortes para os slots 32×32 do atlas sem suavização; também preserva os valores RGB exatos das seis faces no caminho de fallback. Ícones, fundo dos minérios, lascas e espeleotemas continuam usando as funções compartilhadas da pedra.
- **[[world-catalog.js]]**, **[[src/world/world-geometry.js]]** e **[[src/world/world-mesher.js]]**: preservam o roteamento direcional para os seis tiles.
- **[[world-block-icons.js]]** e **[[world-break-particles.js]]**: mantêm faces e paletas de lascas alinhadas ao tile real atingido.
- **[[service-worker.js]]**: cache atualizado para `v83`, para disponibilizar a nova imagem também no modo offline. `[[asset-versions.js]]` e `[[index.html]]` têm os hashes atualizados por `npm run stamp`.
- **[[tools/pedra-textura-preview.html]]**: mostra o atlas convertido na escala do jogo, as seis faces, mosaicos de repetição literal e o encaixe em cavernas.
- **[[tests/stone-textures.test.mjs]]** e **[[tests/atlas-draw.test.mjs]]**: verificam o hash do PNG original, a amostragem pixel a pixel, dimensões e coordenadas das células, redução sem blur, atlas/UVs, ícone, partículas e cache offline.

## Validação

- `npm run stamp` — passou; a versão do PNG é `37fc2c57c6` e os hashes do importmap estão em dia.
- Testes direcionados — `114/114` aprovados, incluindo amostragem, recortes, UVs, ícones, minérios, espeleotemas e PWA.
- `npm test` — `2209/2209` aprovados.
- `npm run check` — sintaxe `507/507`; importmap, versões de cache e imagens em dia.
- `git diff --check` — sem erros.
