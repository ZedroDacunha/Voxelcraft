# Encaixe das faixas da tocha na mão

## Antes

As faixas tinham centros nas alturas 0,44 e 0,58 do modelo. O carvão começava em 0,585. Havia emissores de fogo nas duas faixas, o que destacava os aros soltos em volta do cabo.

## Depois

O modelo usado na primeira e na terceira pessoa tem duas faixas horizontais presas ao carvão. Cada faixa sobressai 0,006 unidade por face e deixa o tecido visível sobre a brasa. A chama nasce no alto do carvão. O pivô de cada labareda fica na base para que a animação possa variar sua altura sem levantá-la.

## Validação

O teste em `tests/held-torch.test.mjs` constrói o modelo com o Three.js do jogo e verifica as duas faixas, sua separação, o relevo nas quatro faces, a altura da base das labaredas e o ciclo de apagar e reacender. A suíte passou com 1.486 testes. O importmap foi atualizado com `npm run stamp` e conferido com `npm run check`.

## Como medir

Equipe a tocha, caminhe e alterne entre primeira e terceira pessoa. Observe a faixa de carvão visível entre as duas voltas de tecido e a base do fogo durante a oscilação. Para comparar o custo de renderização, repita o mesmo percurso com a tocha equipada e confira o FPS médio, o p95 e os quadros acima de 50 ms no painel F3.

## Revisão do alinhamento

A pedido do autor, a revisão recupera o modelo anterior ao PR #227. As duas alturas das faixas são as únicas diferenças no módulo da tocha em relação àquela versão. A faixa horizontal fica em 0,64 e a inclinada em 0,76. Os efeitos de cada faixa já usam essa mesma altura. O teste atualizado verifica o encaixe do tecido e dos nós na altura do carvão, a presença do fogo nas faixas e o ciclo de apagar e reacender.

## Empunhadura

A tocha em primeira pessoa tinha um deslocamento lateral de 0,14 no pivô da mão. Na visão externa, a base do graveto ficava à frente da palma. O ajuste de posição em cada câmera leva o quarto inferior do cabo para dentro da mão direita. O teste usa a geometria da palma e do cabo com o braço e o cotovelo em movimento.
