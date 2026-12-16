---
data: 2026-12-04
status: em validação
tipo: efeitos climáticos
tags: [chuva, webgl, desempenho]
---

# Impactos das gotas de chuva

## Contexto
A chuva local de [[MELHORIA-20261204-sistema-de-chuva]] reciclava gotas ao atingir a altura do teto, mas o contato não tinha efeito. [[MELHORIA-20261127-opcoes-de-efeitos]] define o portão de partículas.

## O que mudou
Atlas procedural POT 128×64, coroa vertical e anel horizontal, bake singleton, margens transparentes, filtro linear e sem mipmaps. O cache 49×49 passou a armazenar também o tipo da superfície. O impacto exige cruzamento descendente de gota visível a até 16 blocos, sem emissão na geração/reciclagem lateral ou no limite inferior do volume. Fontes livres usam altura nominal 0,88; água corrente usa o nível do voxel (não a interpolação individual das quinas). O pool usa um InstancedMesh adicional com 90/220/420 instâncias, matrizes e atributos pré-alocados. A cor e opacidade acompanham dia e intensidade; desligar partículas limpa imediatamente. O áudio usa microgotas no buffer de chuva existente, com o filtro de abrigo já aplicado. A água mantém sua geometria e shader: a ondulação é um sprite horizontal, não uma simulação de fluido.

## Arquivos afetados
- [[world-rain]] e [[rain-textures]]
- [[game]], [[world-audio]], [[service-worker]], index.html
- tools/chuva-textura-preview.html e .js; tools/test-rain-render.mjs
- tests/rain-splash.test.mjs e tests/rain-system.test.mjs

## Validação
Testes de atlas, cache, cruzamento, matriz horizontal/vertical, limites, reuso, edição de teto e desligamento. Preview animado usa os sprites reais do atlas, com vista superior do anel. PWA v36; hashes atualizados. A medição de FPS e a inspeção visual no navegador precisam ser realizadas antes do merge. O limite de qualidade 0,5 conserva a regra original de chuva desligada.
