# Remoção do granulado nas sombras dos blocos

## Antes

O material dos blocos somava um valor entre −0,03 e +0,03 à cor de cada fragmento conforme sua posição na tela. A variação atingia inclusive faces com textura e iluminação uniformes e ficava especialmente perceptível nas sombras.

## Depois

A cor da superfície vem da textura e da iluminação. O shader continua aplicando a oscilação da luz da tocha e o pulso da fornalha. Sua chave de compilação e o importmap foram atualizados.

## Validação

Em uma superfície uniforme de 128 × 128 pixels, comparei o trecho do shader de terreno antes e depois em OpenGL ES, com a gama do jogo. A face passou a ter uma única cor em cada uma das três configurações verificadas (50%, 100% e 200%). O teste de regressão verifica que a modulação da cor dos blocos independe da coordenada do pixel na tela.

## Como medir

Na mesma caverna, mire uma face escura, altere o brilho nas opções e mova a câmera devagar. Observe a textura da parede e a transição da luz ao redor da tocha.
