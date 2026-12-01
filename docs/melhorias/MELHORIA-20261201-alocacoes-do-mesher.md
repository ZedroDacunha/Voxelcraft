# Menos alocações no laço de voxels

1 de dezembro de 2026 · Implementado em `World.meshChunk`, em `game.js`.

## Antes

Cubos comuns criavam listas temporárias para forma e orientação. Cada canto devolvia um array de quatro números. Cada face verificava duas vezes o mesmo vizinho. A areia construía a chave mesmo sem animação ativa.

## Depois

As duas listas padrão são constantes congeladas. A oclusão escreve em quatro floats locais à chamada do mesher, lidos imediatamente. As leituras de luz usam os acessores existentes diretamente. A face passa o tipo do vizinho à regra de ocultação e a areia só consulta o conjunto quando há alvos.

## Validação

Antes da edição do mesher, foram gravados os bytes de duas malhas e suas chamas, usando as sementes 42 e 137 no gerador real. O terreno de cada caso tem oito vizinhos, iluminação determinística e blocos adicionados para cobrir areia parada e animada, água corrente e fonte, folhas contíguas, tocha de parede, duas metades de porta e cama, forno aceso e baú aberto. Os arquivos compactados em `tests/fixtures/` vêm do mesher da base `237519d`.

O teste descompacta a referência e compara todos os bytes dos atributos, índices e grupos, inclusive UVs de água, influência de tocha, fase da chama e máscara do forno. O código usa a classe World do jogo, Three.js e BufferGeometry em Node. A inicialização de DOM e a apresentação em WebGL ficam fora deste teste. A asserção de integração em `shape-culling.test.mjs` acompanha a nova assinatura interna de `solid`. Passaram 1.479 testes e a verificação de sintaxe e cache.

## Como medir

Com o F3 aberto, percorra o mesmo terreno e remova ou recoloque blocos junto à água, areia e folhas. Compare o tempo de malha, o FPS médio, o p95 e os quadros acima de 50 ms em janelas iguais. Separe a geração inicial dos percursos já carregados.
