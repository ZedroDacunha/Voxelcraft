# Luz do céu nas faces do terreno

## Antes

O terreno recebia a iluminação Lambert e o sombreado de cada vértice. O shader já animava tochas e fornalhas.

## Depois

Nas áreas expostas de dia, a orientação da face em relação ao sol modula a cor. A luz direta ganha um tom quente e a sombra aberta recebe um tom de céu. O cálculo usa a cor e a normal que a malha já envia para a GPU. A intensidade diminui em locais escuros e perto de emissores. A aplicação ocorre na passagem existente, antes de interpolar a cor do vértice.

## Validação

O teste WebGL lê um pixel do mesmo material com sol de frente, sol atrás, luz local e noite. Compara com o shader original e confere as chamadas de desenho. Rodar npm test e npm run check para validar os módulos e o importmap.

## Como medir

Use o mesmo save, posição, direção, horário, resolução e distância de renderização nas duas versões. Depois de carregar os chunks, compare no F3 o FPS médio, o p95 e os quadros acima de 50 ms por um minuto. Repita no celular. A contagem de chamadas do teste mede o custo estrutural, não o tempo da GPU no jogo.
