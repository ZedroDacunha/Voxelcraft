---
data: 2026-12-05
status: em-validacao
tipo: correção visual e performance
arquivos_principais:
  - src/world/world-lighting.js
  - world-lighting-effects.js
  - src/player/player-lighting.js
  - src/core/game.js
---

# Iluminação de tocha no personagem

## Contexto

[[MELHORIA-20261205-iluminacao-vertices-tochas]] retirou as PointLights estáticas, mas o jogador não recebia a amostragem dos voxels. A mão pertence a outra cena. [[MELHORIA-20261205-precompilacao-shaders-e-save-worker]] aquece agora os materiais do avatar com a variante nova.

## O que mudou

- Amostra trilinear do torso e olhos ou pés/torso/cabeça; fator solar separado e constante de suavização de 100 ms.
- Uniforme comum aos materiais exclusivos do avatar (pele, cabelo, roupa, quatro armaduras e braços clonados). Itens segurados usam cópias isoladas; sprites emissivos da chama permanecem intactos.
- A contribuição direta reutiliza a intensidade da única PointLight, com saturação suave; ajuste do offset da luz real. A água desativa a fonte segurada.
- Curva âmbar não linear compartilhada entre terreno e objetos, em espaço linear. AO, propagação, dados da malha e contagem de luzes preservados; sem novos passes. O shader acrescenta pequena aritmética, não custo GPU literalmente zero.
- PWA v51, importmap e testes.

## Arquivos afetados

- Iluminação, personagem, criaturas, integração, PWA, testes unitários e prova WebGL.

## Validação

- npm test e npm run check via CI; prova WebGL de pele do braço e corpo à noite, luz colocada e segurada.
- Conferir estética da manga, cabelo, armaduras, texturas e contraste em mundo real. Ganho de FPS e aparência em hardware real ainda não medidos.
