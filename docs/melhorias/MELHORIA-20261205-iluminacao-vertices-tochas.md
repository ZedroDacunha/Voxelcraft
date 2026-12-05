---
data: 2026-12-05
status: em-validacao
tipo: melhoria de performance
esfera: iluminação voxel
arquivos_principais:
  - src/world/world-mesher.js
  - world-lighting-effects.js
  - world-light-region.js
  - world-point-lights.js
  - src/core/game.js
---

# Iluminação suave de tochas por vértice

## Contexto

[[MELHORIA-20261204-mesher-worker-e-upload-budget]] já oferece remalha assíncrona. [[MELHORIA-20261204-tocha-colocada]] reaproveita o modelo da mão, mas o mundo ainda varria emissores para duas PointLights; o modelo da mão também tinha um anel de luzes.

## O que mudou

- RGB guarda céu e AO; o atributo torchInfluence guarda média artificial com AO. A emissão quente usa a textura e independe do sol e da lua; o tremor permanece no shader.
- Só uma PointLight para o item da mão (tocha ou lanterna já existente), sempre na cena, zerada quando guardada/submersa. A antena do Mofim mantém o brilho próprio, sem iluminar o terreno dinamicamente.
- [[MELHORIA-20261202-faixas-da-tocha]]: preserva malha e efeitos; cabo, faixas e carvão usam emissão.
- Tocha e transições de fornalha: recomputação Manhattan de raio 14, fronteira externa preservada e remalha prioritária somente onde houve diferença e no halo necessário. Uma edição emissiva por quadro; geração e mudanças de oclusão usam caminho regional existente.
- Ovelhas, Mofins, zumbis e drops amostram céu/luz artificial em oito voxels, com materiais isolados por objeto.

## Arquivos afetados

- Módulos de iluminação, modelo de tocha, mesher, base de criaturas, integração do jogo, testes, importmap e PWA v49.

## Validação

- CI: npm test, npm run check e integração WebGL em dois navegadores; conferir resultados antes de merge.
- Medir frame time, FPS, nitidez e gradiente em cavernas/noite, múltiplas tochas e fornalhas no notebook real. Não há medição de FPS ainda.
