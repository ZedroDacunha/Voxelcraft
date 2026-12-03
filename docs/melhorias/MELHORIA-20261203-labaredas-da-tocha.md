# Labaredas da tocha na mão

## Antes

A animação encolhia o sprite em torno do centro. Nas fases curtas, a base subia e deixava uma fresta entre o fogo e seu ponto de origem. A largura e a altura variavam juntas.

## Depois

Cada labareda gira em torno de sua base. Ao crescer, ela se estreita e a ponta oscila para os lados. A textura traz um núcleo claro, um corpo dourado e bordas âmbar que afinam até a ponta. O carvão e as duas faixas usam seus pontos de emissão originais.

## Validação

O teste de movimento confere que os emissores permanecem fixos enquanto a altura e a inclinação das pontas variam. A imagem compara o aglomerado central isolado em três instantes iguais, com a mesma sequência aleatória. É uma composição das texturas e poses do jogo sobre fundo escuro.

![Aglomerado central da chama antes e depois](fogo-tocha-comparacao.png)

## Como medir

Equipe a tocha, observe o fogo sobre o carvão e nas duas faixas e alterne as câmeras. Para comparar o custo de renderização, faça o mesmo percurso nas duas versões e confira o FPS médio, o p95 e os quadros acima de 50 ms no painel F3.
