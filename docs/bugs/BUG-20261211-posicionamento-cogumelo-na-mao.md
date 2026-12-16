---
type: bug-report
date: 2026-12-11
status: resolvido
component:
  - "[[player-held-mushroom.js]]"
  - "[[player-held-item.js]]"
  - "[[player-first-person-arms.js]]"
  - "[[held-mushrooms.test]]"
tags: [bug, cogumelo, primeira-pessoa, pivô, enquadramento, three-js]
---

# Posicionamento, pivô e enquadramento dos cogumelos 3D na mão

## Contexto e Sintomas

Os cogumelos vermelho e azul já eram renderizados na mão, mas a pose estava
aplicada diretamente na `THREE.Mesh`. Isso misturava duas responsabilidades: o
objeto que a mão anima e o ajuste fixo de enquadramento do item. O ponto de pega
também ficava na base do voxel (`grip = 0`), em vez de ficar na região do caule
que a mão realmente segura.

Ao revisar a hierarquia completa — câmera da mão → braço/cotovelo → `grip` →
`heldAnchor` → grupo do item — ficou claro que uma atualização de `walk bob`,
`swing` ou troca de slot podia sobrescrever a pose se ela continuasse na malha.
A origem horizontal precisava permanecer no eixo do estipe, sem qualquer
deslocamento residual de coordenada de bloco (`+0,5`).

## Causa Raiz

A implementação anterior tinha esta forma:

```text
heldMushroom (Group neutro)
└── mushroomModel (Mesh com posição, rotação e escala da pose)
```

Além de misturar o nó dinâmico com o nó de apresentação, a origem de pega era a
base do modelo. Para corrigir a altura do pivô sem alterar o enquadramento já
aprovado, não bastava somar um valor em `palm.y`: a rotação YXZ também desloca
X e Z. Foi necessário calcular `palm` como a posição de enquadramento mais
`R * S * grip`.

Não houve alteração necessária em `player-held-item.js`, em
`player-first-person-arms.js`, na animação da mão ou na iluminação. A tocha, a
maçã, a carne e a espada continuaram servindo apenas como referências de
arquitetura e enquadramento.

## Solução Aplicada (Antes e Depois)

### Hierarquia

Depois:

```text
heldMushroom (nó dinâmico: walk bob, swing e troca de slot)
└── mushroomGrip (offset fixo de enquadramento; origem na pega do caule)
    └── mushroomModel (Mesh; posição (0, -grip, 0), rotação 0 e escala 1)
```

O nó externo continua neutro e pode receber as transformações da mão sem que o
offset interno seja apagado. O nó interno guarda `palm`, rotação e escala fixas.
A malha mantém a geometria compartilhada do mundo, sem cópia e sem criar um
`InstancedMesh`.

### Pivô e pose

- `grip` passou de `0` para `0,12`, na parte inferior/média do caule;
- X e Z da malha ficam em zero, centrados no estipe;
- `palm` foi compensado pelo vetor rotacionado e escalado de `grip`, preservando
  a transformação mundial anterior:
  `[0,062859346187, 0,058361986011, 0,004095780619]`;
- escala e inclinação permanecem compartilhadas pelas duas variantes e pelo alias
  legado, que resolve para a variante vermelha.

A correção não toca nos cogumelos colocados no mundo, em suas texturas, na luz,
na tocha ou nos demais itens da mão.

## Confirmação da Solução

### Testes automatizados

`tests/held-mushrooms.test.mjs` passou a localizar a malha pelo nome, em vez de
assumir que ela é filha direta do grupo. O novo teste de pivô verifica, para as
duas cores:

- a hierarquia `heldMushroom → mushroomGrip → mushroomModel`;
- o nó dinâmico neutro e o offset interno com a pose esperada;
- `mesh.position.x = 0`, `mesh.position.z = 0` e `mesh.position.y = -grip`;
- o ponto de pega do caule coincidindo com a origem do nó interno e permanecendo
  dentro da palma;
- o centro horizontal do estipe em `(0, 0)`;
- preservação de posição, rotação e escala internas depois de transformações que
  simulam `walk bob`, `swing` e mudança de escala do nó dinâmico.

As verificações de frustum, plano `near`, mira, rigidez da animação, terceira
pessoa, cópia de material e ciclo de visibilidade continuam ativas.

### Verificação no WebGL real

A cena da mão foi executada em Chromium/SwiftShader, com leitura dos vértices
projetados e dos pixels do framebuffer:

| medida | vermelho | azul |
| --- | ---: | ---: |
| pixels alterados ao equipar | 17.571 | 17.714 |
| NDC X | 0,191 … 0,691 | 0,215 … 0,672 |
| NDC Y | −0,834 … −0,016 | −0,802 … −0,034 |
| Z mais próximo da câmera | −1,029 | −1,014 |
| distância entre pega e origem do nó | 0 | 0 |
| diagnósticos de shader | nenhum | nenhum |

Os vértices ficam no quadrante inferior direito, não cruzam a mira e permanecem
distantes do plano `near` (0,01). Ao trocar para a tocha, o grupo do cogumelo
anterior fica `visible = false`.

### Validação integral

- `npm run stamp`: hashes do módulo atualizados em `index.html`;
- `npm run check`: 471 arquivos verificados e importmap em dia;
- `npm test`: **1979/1979** aprovados;
- `held-torch.test.mjs`, `mushroom-lighting.test.mjs`, `mushroom-model.test.mjs`,
  `first-person-sleeve.test.mjs`, `cache-versioning.test.mjs` e
  `hygiene.test.mjs` permanecem verdes. O arquivo `mushroom-visuals.test.mjs`,
  mencionado no pedido, não existe neste repositório; o teste correspondente é
  `mushroom-model.test.mjs`.

## Regra de Evolução para a IA

1. **Separe o nó de animação do nó de apresentação.** O objeto anexado à mão
   deve aceitar as transformações dinâmicas; o ajuste fixo do item pertence a um
   filho interno.
2. **Pivô é um ponto do modelo, não uma coordenada de voxel.** Centralize o eixo
   horizontal no estipe e desloque a malha pela altura de pega; não reutilize o
   `+0,5` usado para posicionar instâncias no mundo.
3. **Compense a rotação ao mudar a altura de pega.** `palm` deve incluir
   `R * S * grip`; somar somente em Y altera o enquadramento em X e Z.
4. **Teste a transformação e a imagem.** Hierarquia e matrizes corretas não
   provam enquadramento: medir NDC, profundidade, mira e pixels no renderer real.
5. **Ao mudar a hierarquia, revise consumidores por nome.** Cópias para terceira
   pessoa, prévia e troca de material não podem depender de `children[0]` ser uma
   malha.
