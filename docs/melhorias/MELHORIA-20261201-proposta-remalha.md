# Orçamento de remalha por quadro

1 de dezembro de 2026 · Proposta para aprovação. Estimativas em dias de engenharia para uma pessoa familiarizada com o projeto, incluindo testes e revisão em desktop e celular.

## Antes

O prazo de 7 ms é consultado entre chunks. Uma chamada a `meshChunk` que começa perto do prazo pode terminar depois dele. Geração e iluminação também consomem tempo, portanto o p95 do F3, sozinho, não identifica o responsável por um pico.

## Alternativas

| Opção | Organização e benefício esperado | Riscos e esforço estimado |
| --- | --- | --- |
| A. Seções verticais de 16 blocos | O chunk de 64 blocos passa a ter quatro seções. Uma edição interna normalmente agenda só a seção afetada. A fila pode ceder entre seções. | 4–7 dias. Mais malhas e chamadas de desenho. Uma seção isolada ainda pode ultrapassar o prazo. Revisar a ordem das superfícies transparentes e a liberação das geometrias. |
| B. Mesher em Web Worker | A thread principal prepara um retrato imutável dos dados. O worker monta arrays e transfere os buffers de saída para criar BufferGeometry na thread principal. | 7–12 dias. Cópias de entrada, memória em trânsito, latência, upload na GPU e resultados obsoletos. Um worker dedicado pode disputar CPU com o worker do terreno no celular. |

**A.** O invalidante deve considerar faces, amostras diagonais de oclusão e luz acima e abaixo da divisão, inclusive nos chunks vizinhos. Propagação de luz pode sujar várias seções após uma única edição. A profundidade da água amostra a coluna abaixo da superfície, portanto uma edição no fundo pode invalidar a seção da água longe da seção editada. Capim suspenso, chamas e limites dos lotes precisam conservar a ordem dos efeitos. Unir resultados na ordem original e validar grupos e transparência antes de alterar a unidade de desenho.

**B.** O retrato inclui voxels do centro e halo dos vizinhos, ausência de vizinhos, luz de céu e bloco, facings, portas, camas, alvos de areia animada, fornos ativos e baús abertos. O mundo conserva seus arrays vivos para física e edições. Transferir cópias de entrada ou buffers de um pool, nunca destacar o ArrayBuffer usado pelo mundo. Manter a correção do capim e as mutações na thread principal. Limitar tarefas simultâneas, combinar edições repetidas e conferir geração do chunk e revisões das dependências antes de instalar uma resposta. Prever descarregamento, falha e fallback síncrono.

## Validação e ordem recomendada

1. Medir primeiro a duração individual de geração, luz, malha e instalação em um perfil do navegador. Separar a entrada em terreno novo das edições em terreno já carregado.
2. Se o custo dominante for remalhar após edições locais, prototipar A sob opção de desenvolvimento. Comparar os bytes concatenados, a continuidade de faces e luz nas emendas e o número de chamadas de desenho. Testar água, folhas e chamas em movimento.
3. Considerar B se o p95 continuar limitado pela CPU da malha, sobretudo na geração inicial. Comparar também tempo entre edição e exibição, pico de memória, descarte de tarefas obsoletas e custo de upload. As etapas 1 a 5 já implementadas fornecem a base de comparação.

## Como medir

No mesmo dispositivo, save, câmera e qualidade fixa, fazer pelo menos três percursos iguais por versão. Registrar FPS médio, p95 e quadros acima de 50 ms do F3, com janelas de igual duração. Repetir editando nos níveis 15/16 e 31/32, junto à água e a uma fonte de luz. A escolha final depende desses resultados e da aprovação do projeto.
