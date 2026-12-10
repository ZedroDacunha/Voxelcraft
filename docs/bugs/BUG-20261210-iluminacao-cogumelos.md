---
type: bug-report
status: resolvido
date: 2026-12-10
component:
  - "[[world-light-region.js]]"
  - "[[game.js]]"
  - "[[world-point-lights.js]]"
tags:
  - iluminação
  - cogumelos-luminosos
  - RGB
  - chunks
---

# Iluminação azul/vermelha dos cogumelos entre chunks

## Contexto e Sintomas

`BLUE_GLOW_MUSHROOM` e `RED_GLOW_MUSHROOM` emitem luz de bloco nível 6 e seus
canais RGB são propagados separadamente de `blockLight`. Em posições internas
os cogumelos tingiam a pedra; perto de algumas fronteiras/cantos de chunk a cor
podia terminar no chunk errado, criando uma quebra espacial ou retornando ao
aspecto quente/neutro do canal escalar. O efeito dependia da orientação da
fronteira, da posição do cogumelo e das amostras da face.

As tochas próximas também precisavam continuar usando a iluminação quente já
existente, sem apagar ou sobrescrever o espectro do cogumelo. O cenário recebe o
brilho ambiental pela propagação voxel, sem criar luzes pontuais por cogumelo.

## Causa Raiz

`buildLightRegions()` obtém os chunks através de `collectChunkRegion()`, cuja
ordem é X externo e Z interno. Já `propagateSpectrumRegion()` pode montar uma
região na ordem Z externo e X interno. O kernel de cor inferia coordenadas com
`columns = sqrt(chunks)` e interpretava todo array como uma grade row-major
(Z externo, X interno). Ao atravessar a borda, usava assim o índice do chunk
vizinho transposto. A luz escalar consultava chunks por coordenada real; a
cor, por índice presumido — daí a divergência localizada.

Não há um RGB empacotado em uma palavra que perca o bit azul: `blockLight` é um
byte de intensidade por célula e `blockLightColor` são três bytes separados,
transferidos ao mesher como `hue`. A falha era o mapeamento de vizinhos no BFS de
cor. O jogo tem uma única `PointLight` para o item segurado; cogumelos colocados
iluminam o ambiente pelo canal voxel já existente.

## Solução Aplicada (Antes e Depois)

**Antes:** a travessia entre chunks calculava `targetChunk` a partir da posição
no array e de uma grade quadrada inferida. Em regiões com ordem ou lacunas
inesperadas, os vizinhos X/Z podiam ser trocados ou não encontrados.

**Depois:** o kernel cria mapas reutilizáveis de `cx/cz` para índice de chunk e
resolve cada travessia horizontal pela coordenada real. Isso suporta as duas
ordens existentes e regiões parciais; chunks ausentes continuam sem receber luz.
O cálculo dos canais e o nível de emissão não mudam. A tocha não participa da
semeadura cromática e sua luz escalar/quente continua intacta.

A iluminação suave próxima permanece no mapa `blockLight` do cogumelo (nível 6)
e nos canais RGB correspondentes. Não se adicionou nem aumentou o pool de
`PointLight`, o alcance da tocha ou o brilho da mão.

## Confirmação da Solução

`[[tests/mushroom-lighting.test.mjs]]` reproduz as duas ordens de chunks usadas
pelo jogo e testa azul/vermelho em centros, bordas, cantos, coordenadas negativas
e alturas distintas. Também verifica a continuidade através de fronteiras,
coexistência com tochas, atenuação local e quebra/recolocação usando o mesmo
scratch e os mesmos buffers. Os canais dominantes permanecem dominantes e a cor
antiga é limpa antes de semear a nova.

Validação concluída: `npm run stamp`, `npm run check` e `npm test` passam; a
suíte registra **1.919 testes aprovados, 0 falhas**.

## Regra de Evolução para a IA

1. Nunca deduzir coordenadas espaciais a partir da posição em um array de chunks
   sem garantir e testar a ordem de enumeração. Preferir índice por `(cx, cz)`.
2. Testar luz nas quatro direções das bordas, nos cantos, com coordenadas
   negativas, regiões parciais e diferentes ordens de entrada.
3. Intensidade e espectro são canais independentes: `blockLight` não substitui
   `blockLightColor`. Uma fonte quente não deve apagar a matiz cromática.
4. Cogumelos colocados usam a propagação voxel para iluminar o cenário. Não
   adicionar `PointLight` por fonte nem alterar o pool/luz da mão para compensar
   um erro de amostragem ou de travessia.
