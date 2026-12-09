# Destaque branco do bloco sob a mira

## Antes

O jogo desenhava uma caixa de linhas escuras do tamanho de um bloco, inclusive em volta de formas finas.

## Depois

O material mistura branco à cor da superfície visível do voxel selecionado: 7% no miolo da face e até 34% na faixa de 0,04 bloco que acompanha as arestas — os pesos e o teto de arte de 245/255 estão em [[MELHORIA-20261208-opacidade-selecao-bloco]] (o passe nasceu com 16% chatos, caiu para 10% e chegou a esse esquema). A mistura acontece depois da iluminação e do corte de transparência. Portas, camas e tochas seguem a geometria do terreno e as folhas conservam os espaços entre os pixels. No capim, a raiz identifica a planta inteira enquanto as pontas balançam. A mira do mouse e o toque usam o alvo de interação do jogo.

## Validação

O teste WebGL lê pixels em dois voxels vizinhos e compara com a cor original após retirar a seleção. Rodar npm test e npm run check.

## Como medir

Compare no F3 a mesma cena e a mesma distância de renderização, alternando a mira entre uma copa de árvore e o céu. Observe o FPS médio, o p95 e os quadros acima de 50 ms. No celular, teste também arrastar a mira e soltar o toque.
