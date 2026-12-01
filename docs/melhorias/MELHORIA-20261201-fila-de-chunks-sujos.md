# Evita varrer a borda ociosa

1 de dezembro de 2026 · Implementado em `World.update`, `finishGeneratedChunk`, `meshChunk` e `unloadFar`.

## Antes

A condição de distância já vinha antes de `hasAllNeighbors`. Mesmo assim, o mundo alocava candidatos, percorria a borda e chamava a ordenação a cada quadro parado.

## Depois

O mundo registra o tamanho da fila apenas quando uma busca completa acha zero candidatos. Enquanto a busca está bloqueada, adicionar um membro novo muda o tamanho. Descarregar ou instalar chunks, iniciar uma malha ou mudar de chunk com o jogador invalida o registro. Editar um membro já bloqueado não muda sua distância nem seus vizinhos. Se existe trabalho e o prazo do quadro acaba, a fila continua ativa para o quadro seguinte. A ordenação só ocorre a partir de dois candidatos e conserva a comparação original.

## Validação

O teste de agendamento usa o método de atualização real e verifica a borda, a ausência de consultas repetidas, a chegada do último vizinho e uma edição com o jogador parado. Passaram 1.481 testes. Sintaxe e cache em dia.

## Como medir

No F3, espere o terreno ficar pronto, observe uma janela parado e depois atravesse uma divisa de chunk. Repita no mesmo save e compare FPS médio, p95 e quadros acima de 50 ms, com o mesmo tempo de observação.
