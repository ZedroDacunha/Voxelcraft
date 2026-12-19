---
type: melhoria
status: concluido
date: 2026-12-16
area: desert-cactus
---

# Cacto: espinhos 3D alinhados às aréolas do PNG

## Contexto
Os espinhos anteriores eram caixas largas, colocadas em seis coordenadas fixas por face. Elas não seguiam as aréolas claras da textura, ultrapassavam a silhueta fina do cacto e repetiam o mesmo arranjo em todas as faces.

## O que mudou
- **Âncoras do PNG real, sem DOM** (`src/world/world-cactus-spines.js`): cada tile direcional é lido por `cactusFacePixel` e seus componentes creme 8-conectados são agrupados deterministicamente. O sampler headless é a mesma fonte de texels do atlas e, na auditoria, coincidiu com a folha `assets/cactus-atlas-v1.png` em todos os 32×32 texels das seis faces.
- **UV até a haste estreita**: cada centroide subpixel é projetado pela tabela compartilhada `FACES`, com sinal/rotação por face e o crop real de `ATLAS_UV_PAD_PX`. A projeção usa os limites existentes `[0.29, 0, 0.29]`–`[0.71, 1, 0.71]`; a raiz recua 0,004 bloco para dentro.
- **Silhueta fina e fechada**: cada aréola recebe um tufo determinístico de duas ou três agulhas triangulares fechadas (quatro triângulos cada), com base de 0,0073–0,0096, comprimento de 0,0420–0,0880 e ápice pontual. O atributo de cor usa palha/marfim sRGB convertido para linear.
- **Malha e LOD** (`src/world/world-desert-render.js`): as agulhas são anexadas à mesma `BufferGeometry` da coluna, não criam um mesh por espinho, e recebem o mesmo material/luz voxel por instância. Um dither progressivo as esmaece entre 24 e 42 blocos; arbustos compartilham o shader com fade zero. A geometria de exibição clonada continua incluindo os espinhos para drops, item segurado e prévia da bancada.
- **Preview** (`tools/cacto-espinhos-preview.html`): compara alturas 2/3/4, permite orbitar e testar o fade, e mostra os seis tiles com os centroides de raiz sobrepostos. Não acrescenta sombra de contato nem AO de chão.
- **PWA e testes**: o preview e os módulos novos entram no fallback offline; o cache do service worker sobe para v85. `tests/cactus-spines.test.mjs` cobre origem PNG/determinismo, alinhamento UV (erro ≤0,5 texel), orientação, fechamento, medidas, paleta, reutilização e orçamento de triângulos.

## Escopo preservado
A textura/PNG, a altura do cacto, a colisão, o dano e a propagação de luz/AO do chão não mudaram. `world-lighting.js` e `world-light-region.js` não foram alterados; `tests/cactus-ground-lighting.test.mjs` segue como verificação de compatibilidade.

## Arquivos afetados
- [[src/world/world-cactus-spines.js]]
- [[src/world/world-desert-render.js]]
- [[tools/cacto-espinhos-preview.html]]
- [[tests/cactus-spines.test.mjs]]
- [[tests/cactus-render.test.mjs]]
- [[tests/cactus-textures.test.mjs]]
- [[tests/pwa.test.mjs]]
- [[service-worker.js]]
- [[index.html]] (importmap/hash gerado por `npm run stamp`)

## Validação
- `npm run stamp`: importmap atualizado; `npm run check`: 523/523 arquivos de sintaxe ok, carimbos em dia.
- `npm test`: 2258 testes passaram, 0 falhas; inclui `tests/cactus-ground-lighting.test.mjs`.
- Medição determinística no porte 4: 407 raízes, 929 agulhas, 3716 triângulos de espinho (3790 na geometria total) e erro máximo de mapeamento `7.95e-15` texel.
- Dimensões observadas: base 0,00730–0,00960; comprimento 0,04202–0,08798; recuo 0,004 bloco.
