# Balanço da câmera na caminhada e na corrida

## Antes

As pernas alternavam o apoio a cada contato. A câmera repetia o deslocamento para os dois lados dentro de um único passo.

## Depois

Na primeira pessoa, a câmera usa o mesmo pé de apoio, a mesma fase e a mesma transição de corrida das pernas. No meio do passo, o peso vai para o lado do pé apoiado. No contato seguinte a câmera chega ao ponto mais baixo e começa a se deslocar para o outro lado. Na caminhada a descida chega a 3,2 cm e na corrida a 6 cm. Na corrida o deslocamento lateral diminui. O balanço continua disponível em Efeitos.

## Validação

Os testes de locomoção verificam a continuidade na troca de pé, o lado de apoio, a amplitude da corrida e o retorno ao repouso. Rodar npm test e npm run check.

## Como medir

Em primeira pessoa, caminhe sobre grama, olhe para as pernas e alterne caminhada, corrida e repouso. Cada contato deve coincidir com uma descida, com apenas um ciclo lateral completo a cada dois passos. Repita com o balanço desligado. Para comparar desempenho, use o mesmo percurso e distância de renderização e confira no F3 o FPS médio, o p95 e os quadros acima de 50 ms.
