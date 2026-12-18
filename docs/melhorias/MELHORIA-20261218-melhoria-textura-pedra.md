---
type: melhoria
status: concluida
date: 2026-12-18
area: world-textures
---

# Textura natural da pedra · folha STONE

## Contexto

A pedra do terreno, o fundo dos minérios e a base cromática dos espeleotemas precisam compartilhar o mesmo material. Esta melhoria incorpora a folha natural **STONE** anexada ao atlas do Voxelcraft: seis faces edge-to-edge em uma grade 3×2, com células de 32×32 px. A origem de 1248×832 px foi amostrada por nearest-neighbor (fator inteiro 13), com calibração discreta da paleta e correção mínima das emendas. As estratificações, microfissuras e variações minerais foram mantidas sem blur ou ruído aleatório novo.

A conversão final é um PNG RGB opaco de 96×64 px. Os seis tiles fecham em 32×32: as bordas opostas de cada célula são iguais, sem costura quando repetidas. A paleta discreta fica entre RGB 80 e 184, sem preto ou branco puros; as 17 cores efetivamente usadas são neutras-frias com variações quentes contidas.

## O que mudou

- **[[assets/stone-atlas-v1.png]]**: folha final 3×2 de 96×64 px, sem canal alpha e com nearest-neighbor. A auditoria automatizada compara os 6.144 texels com a representação determinística para Node/headless e verifica opacidade, paleta e wrapping.
- **[[world-stone-textures.js]]**: fallback puro, determinístico e síncrono (`(x,y) → RGB`), mapa de seis faces e URL da imagem com o hash de `?v=` vindo de `[[asset-versions.js]]`. A folha é a fonte visual compartilhada por pedra, ícone, minérios, lascas e espeleotemas.
- **[[world-catalog.js]]**: slots 64 e 65 recebem as laterais +X e −Z; +Z mantém `STONE`, −X mantém `STONE_ALT`, topo/base permanecem nos slots 62/63. A pedra mantém os tiles de topo, lateral e base, com `iconRight` para o cubo de inventário mostrar uma segunda face distinta.
- **[[src/world/world-geometry.js]]** e **[[src/world/world-mesher.js]]**: roteiam a normal de cada face para um dos seis tiles sem aleatoriedade de orientação e sem alterar a malha ou os UVs dos outros blocos.
- **[[world-textures.js]]**: a fonte determinística de pixels alimenta os tiles, o ícone, o fundo dos minérios e `speleothemPixel`. No navegador, o PNG versionado substitui os seis recortes no canvas do atlas após carregar; sem `Image`/DOM, o fallback continua completo. A banda de deposição dos espeleotemas passou de 10% para 9% para manter a variação dentro do limite de 12,5% com a nova base mineral.
- **[[world-block-icons.js]]**: a projeção isométrica aceita laterais de ícone independentes sem interferir no roteamento do mundo.
- **[[world-break-particles.js]]**: as lascas de impacto escolhem a paleta pelo vetor normal e pelo tile real da face atingida. Os estilhaços da quebra continuam derivados da cor média do tile lateral da própria pedra.
- **[[service-worker.js]]**: cache `v82`, PNG adicionado a `IMAGES` e preview incluído na casca offline. `[[index.html]]` e `[[asset-versions.js]]` são regenerados por `npm run stamp`.
- **[[tools/pedra-textura-preview.html]]**: comparação da folha, seis faces ampliadas, mosaicos 6×6 por face, laterais alternadas, COBBLE/FURNACE/GRAVEL/DIRT/SAND e exemplo de encaixe de espeleotema.
- **[[tests/stone-textures.test.mjs]]** e **[[tests/pwa.test.mjs]]**: validam a folha PNG, tiles/UVs, seamless, ícone 3D, partículas e cache offline.

## Arquivos afetados

- [[assets/stone-atlas-v1.png]]
- [[world-stone-textures.js]]
- [[world-catalog.js]]
- [[world-textures.js]]
- [[src/world/world-geometry.js]]
- [[src/world/world-mesher.js]]
- [[world-block-icons.js]]
- [[world-break-particles.js]]
- [[service-worker.js]]
- [[asset-versions.js]]
- [[index.html]]
- [[tools/pedra-textura-preview.html]]
- [[tests/stone-textures.test.mjs]]
- [[tests/atlas-draw.test.mjs]]
- [[tests/ore-textures.test.mjs]]
- [[tests/copper-texture.test.mjs]]
- [[tests/iron-texture.test.mjs]]
- [[tests/gold-texture.test.mjs]]
- [[tests/diamond-texture.test.mjs]]
- [[tests/pwa.test.mjs]]
- [[tests/cave-speleothems.test.mjs]]
- [[docs/melhorias/MELHORIA-20261218-melhoria-textura-pedra.md]]

## Validação

- `npm run stamp` — concluído após as últimas mudanças; `index.html` e `asset-versions.js` atualizados. O hash da folha é `8060d4ef8b`.
- `npm run check` — passou: sintaxe `507/507` e importmap/versões em dia.
- Suíte direcionada — passou `161/161`, incluindo arte/paleta, PNG e seams, atlas/UVs, ícones, lascas, minérios, caves/espeleotemas, PWA/cache e higiene.
- `npm test` — passou: `2209/2209`.
- Preview servido na porta `4173`: HTML, módulos da folha e PNG versionado responderam HTTP 200. O sandbox não dispõe de Chromium nem Playwright; a inspeção automatizada do render do DOM/canvas no navegador não foi possível nesta execução.
