# Evita a varredura de decorações em chunks sem capim

1 de dezembro de 2026 · Implementado nos métodos `finishGeneratedChunk`, `setBlock` e `refreshChunkDecorations` de World.

## Antes

Cada remalha removia as instâncias antigas e percorria todas as colunas até a altura máxima, mesmo em um chunk de areia sem plantas.

## Depois

Ao instalar um chunk, o mundo conta o capim no array de voxels com `indexOf`, depois de aplicar as edições salvas. Tanto a geração síncrona quanto o worker passam por esse ponto. O contador pertence apenas ao chunk em memória. Colocações, remoções e correções via `setBlock` atualizam o total quando o tipo muda.

Um chunk sem plantas e sem instâncias anteriores retorna imediatamente. Se a última planta foi removida, a limpeza das antigas instâncias e a atualização dos limites do lote ainda ocorrem. A varredura normal nos chunks com capim conserva a ordem de visita, variantes e correções de plantas suspensas.

## Validação

O teste usa um acesso a dados que lança erro para detectar qualquer leitura de voxel no caminho vazio. Também cobre edição salva, replantio, planta sem apoio, correção de altura com nova remalha, posição, rotação, escala e limites de lote. Passaram 1.483 testes e a verificação de sintaxe e cache.

## Como medir

Compare no F3 duas sequências iguais de colocação e remoção de blocos, uma em areia ou pedra, outra em terreno com capim. Use o mesmo save e compare o p95, os quadros acima de 50 ms e o FPS médio. Observe também o tempo de geração inicial, quando o contador é preenchido.
