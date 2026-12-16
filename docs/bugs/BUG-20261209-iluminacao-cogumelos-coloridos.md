---
type: bug-report
status: resolvido
date: 2026-12-09
tags:
  - iluminação
  - RGB
  - cavernas
---

# Iluminação colorida dos cogumelos em elementos dinâmicos

## Contexto e Sintomas

Na etapa 3, entidades dinâmicas do subsolo — jogador, zumbis, ovelhas, itens
soltos, estalactites, estalagmites e fragmentos — precisam acompanhar o espectro
RGB propagado por `RED_GLOW_MUSHROOM` e `BLUE_GLOW_MUSHROOM`. Uma leitura escalar
legada de `blockLight` perde a matiz e devolve iluminação neutra/quente. Sem céu
nem luz de bloco, o piso deve continuar escuro.

O problema estende os casos registrados em
[[BUG-20261208-iluminacao-estalactites-brilhando]] e
[[BUG-20261209-particulas-claras-caverna-fechada]], além da propagação descrita em
[[BUG-20261209-luz-cogumelos-rgb-etapa-1]] e
[[BUG-20261209-luz-cogumelos-render-e-mao-etapa-2]].

## Causa Raiz

O nível escalar `blockLight` expressa intensidade, não cor. A informação de
espectro está armazenada separadamente em `blockLightColor`; consumidores que
usam somente o escalar não conseguem distinguir a luz vermelha da azul. Materiais
de objeto e shaders de formações também têm contratos de iluminação próprios,
portanto atualizar apenas o terreno não basta.

## Solução Aplicada

Os consumidores agora amostram `blockLightColor` junto ao nível local. A matiz
é ponderada pelo nível de bloco, mantida em buffers/uniformes reutilizáveis e
aplicada à emissão de jogador, criaturas, itens e fragmentos. Nas formações, o
RGB amostrado em `averageSpeleothemLight` é codificado no canal B de
`instanceColor` e decodificado pelo shader. Emissão colorida não altera o piso:
sem céu e sem nível de bloco os objetos continuam escuros. Nenhuma luz pontual
adicional foi criada para cogumelos.

A cobertura de regressão correspondente vive em
[[tests-glow-mushrooms.test]], [[tests-cave-speleothems.test]] e
[[tests-break-particles-lighting.test]].

## Regra de Evolução para a IA

1. `blockLight` é intensidade, não matiz: ao implementar iluminação colorida,
   ler também `blockLightColor` no mesmo índice e preservar a magnitude original.
2. Não inferir cor pela proximidade geométrica nem adicionar luzes dinâmicas
   avulsas; a propagação RGB do mundo é a fonte de verdade.
3. Leituras ausentes, não finitas ou fora do domínio são escuras, nunca um fallback
   branco ou diurno.
4. Manter a regressão de caverna fechada: com céu e luz de bloco zerados, objetos
   e fragmentos permanecem escuros.
