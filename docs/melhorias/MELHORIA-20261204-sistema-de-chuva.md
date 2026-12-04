---
data: 2026-12-04
status: implementado
tipo: melhoria visual e sonora
esfera: clima
arquivos_principais:
  - src/world/world-rain.js
  - src/core/game.js
  - world-audio.js
  - tests/rain-system.test.mjs
  - tools/test-rain-render.mjs
---

# Chuva no mundo

## Contexto

O atlas de [[MELHORIA-20261203-textura-gotas-chuva]] fornece quatro rastros com transparência. A precipitação usa a direção do [[MELHORIA-20261105-vento-no-capim]], a iluminação do [[MELHORIA-20261127-clima-do-ceu]] e as [[MELHORIA-20261127-opcoes-de-efeitos]].

## O que mudou

O mundo começa com tempo aberto. No ciclo natural, os intervalos secos duram de 150 a 360 segundos de simulação e as pancadas de 40 a 120 segundos. A entrada e a saída levam cinco segundos de tempo simulado. O céu, as nuvens, a distância da névoa, a luz direcional e o som acompanham a intensidade. A chuva continua audível ao desligar as partículas.

| Comando | Efeito |
| --- | --- |
| `/clima chuva` ou `/weather rain` | Mantém chuva até outro comando |
| `/clima limpo` ou `/weather clear` | Mantém tempo aberto |
| `/clima auto` ou `/weather auto` | Retoma o ciclo natural |

O chat completa os modos com Tab. Em dupla, o anfitrião controla a intensidade e a transmite com as atualizações de posição. A escolha vale para a sessão.

As gotas ocupam um cilindro de 22 blocos de raio e 24 de altura. Um lote instanciado reutiliza o quad, o atlas e os buffers em todas as qualidades. Em chuva plena há até 450 gotas na escala 75%, 1.200 na escala 100% e 2.200 na máxima. O modo automático usa a escala corrente. Com partículas desligadas ou escala mínima, o lote fica invisível.

O mapa circular de 49 × 49 colunas acompanha a posição inteira do jogador. Um passo horizontal reaproveita as 48 faixas em comum. Edições invalidam a coluna alterada e a carga ou descarga de chunks invalida suas colunas locais. A gota que alcança a superfície volta ao topo. Quando até o topo fica sob a cobertura, a instância fica invisível. Um chunk ainda ausente também bloqueia a precipitação.

O som usa um buffer de ruído filtrado em laço, ligado ao volume principal como em [[MELHORIA-20261104-som-de-agua]]. Um teto acima dos olhos reduz o ganho a 26% do valor externo e leva o filtro de 6.200 a 950 Hz. O áudio suaviza a passagem e silencia ao pausar ou ocultar a aba.

## Arquivos afetados

O emissor, o mapa de cobertura e o ciclo estão em `src/world/world-rain.js`. O jogo os conecta ao terreno, ao vento, ao áudio e ao chat em `src/core/game.js`. A mistura atmosférica usa `world-sky.js` e `world-clouds.js`. Os comandos passam por `world-chat-commands.js`, `world-chat-completion.js` e `world-online.js`. O áudio fica em `world-audio.js`. O service worker usa o cache v31 e obtém a URL versionada do módulo pelo importmap.

## Validação

`tests/rain-system.test.mjs` cobre limites do lote, reuso, cobertura, invalidação, ciclo, som, comandos e pacotes. `tests/sky-climate.test.mjs` compara o céu limpo, a transição e a chuva plena. No teste em navegador, `tools/test-rain-render.mjs` lê pixels e os contadores reais do WebGLRenderer em céu aberto, sob cobertura e com o efeito desligado.

Para medir no aparelho, fixe horário, câmera, qualidade e resolução. Ative F3, execute `/clima chuva`, aguarde a transição e compare com `/clima limpo` no mesmo trecho. Observe FPS médio, p95, quadros acima de 50 ms e chamadas de desenho. Repita sob um telhado, quebre um bloco acima da cabeça e confira a mudança no som e nas gotas.
