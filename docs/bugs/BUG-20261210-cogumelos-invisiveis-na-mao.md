---
type: bug-report
date: 2026-12-10
status: resolvido
component:
  - "[[world-lighting-effects.js]]"
  - "[[player-held-mushroom.js]]"
  - "[[game.js]]"
  - "[[held-mushrooms.test]]"
tags: [bug, cogumelo, primeira-pessoa, shader, webgl, three-js, iluminacao]
---

# Cogumelos vermelho e azul invisíveis na mão

## Contexto e Sintomas

Ao selecionar `RED_GLOW_MUSHROOM` ou `BLUE_GLOW_MUSHROOM` na hotbar, o item 3D
não aparecia na mão em primeira pessoa. O modelo existia na cena (`Group` e
`Mesh` com `visible = true`), não havia `InstancedMesh` envolvido, e o problema
não era uma falha de carregamento da textura.

A investigação foi feita no jogo real, em Chromium com WebGL/SwiftShader, e não
somente pela leitura do código. Antes da correção, o quadro da `handScene` tinha
**zero pixels novos** ao trocar para o cogumelo; a tocha, no mesmo procedimento,
alterava 91.524 pixels. A projeção também mostrava que a pose inicial deixava o
modelo praticamente fora do quadro em repouso.

## Causa Raiz

Havia duas causas, uma principal e uma de enquadramento:

1. **Dupla injeção de `WARM_LIGHT_GLSL` no shader da mão.** O material do
   cogumelo, criado por `createCaveFeatureMaterial`, já injeta a função GLSL
   `voxelWarmLight(float level)` por meio de `configureCaveFeatureLighting`.
   Quando `playerLighting.syncHeld` cria a cópia isolada do material para a mão,
   `configureVoxelObjectLighting` encadeia o hook original e injeta o mesmo bloco
   novamente. O programa do cogumelo falhava na compilação com:

   ```text
   ERROR: 0:158: 'voxelWarmLight' : function already has a body
   ```

   O Three.js mantinha o objeto na cena, mas o programa inválido não rasterizava
   o modelo. O diagnóstico ficava armazenado em `renderer.info.programs`, e não
   aparecia como exceção JavaScript. Um Lambert sem os hooks desenhava o mesmo
   cogumelo normalmente, confirmando que geometria, UV, textura e hierarquia não
   eram a causa.

2. **Pose baixa demais.** A pose anterior (`grip: 0.10`, `palm.y: -0.01`) deixava
   a base do modelo abaixo da borda inferior da câmera em repouso. Depois de
   medir a cadeia real (câmera da mão, braço, `grip` e âncora), a base da haste
   passou a ficar na palma (`grip: 0`), com um pequeno deslocamento lateral para
   preservar a zona livre da mira.

A análise das outras hipóteses descartou: atributo `color` ausente (a geometria
possui `position`, `normal`, `uv`, `color` e `caveOwnLight`), `InstancedMesh`,
recorte de frustum e módulos ausentes no importmap.

## Solução Aplicada (Antes e Depois)

### `world-lighting-effects.js`

Antes: `configureVoxelObjectLighting` sempre concatenava `WARM_LIGHT_GLSL` depois
de chamar o hook de origem.

Depois: o hook verifica se `vec3 voxelWarmLight(float level)` já existe no shader
e só injeta o bloco quando ele ainda não está presente. Tocha, espada, blocos e
demais materiais que não tinham a função continuam recebendo exatamente o mesmo
código de antes. O brilho próprio do cogumelo e a luz do jogador continuam
compondo o mesmo shader, agora compilável.

### `src/player/player-held-mushroom.js`

- O `Group` nasce explicitamente com `visible = true`;
- a pose passou a apoiar a base da haste na palma e a deslocar o item 0,035 para
  o lado, sem afastar a empunhadura da mão.

Nenhuma geometria ou textura foi duplicada: a mão continua usando a geometria
compartilhada de `world.caveFeatureAssets`.

### `src/core/game.js`

`refreshHeldItem` agora marca `heldMesh.visible = false` quando o item anterior é
um cogumelo, antes de removê-lo da âncora. Assim uma referência antiga não pode
continuar exibindo o cogumelo depois da troca. O item novo continua sendo criado
pelo mesmo ramo de `refreshHeldItem`.

Não foram alterados os cogumelos colocados no mundo, sua iluminação, a tocha, a
maçã, a carne, a cama, a espada ou o balanço da câmera.

## Confirmação da Solução

### No WebGL real

O procedimento foi repetido no jogo, com renderização da `handScene` e leitura dos
pixels do framebuffer:

| etapa | evidência |
| --- | --- |
| vermelho equipado | 26.175 pixels alterados em relação ao quadro sem o item |
| azul equipado | 26.267 pixels alterados |
| vermelho → azul | o grupo vermelho anterior fica `visible = false`; um só cogumelo visível |
| azul → tocha | o grupo azul anterior fica `visible = false`; nenhum cogumelo visível |
| tocha → slot vazio | nenhum cogumelo visível |
| programa do cogumelo | sem diagnóstico de erro GLSL após a correção |

A captura mostra haste, lamelas e chapéu volumétrico nas duas cores, inclusive no
escuro. A luz pontual continua sendo a única luz da mão, com a cor do item
selecionado; nenhuma luz nova foi criada.

### Testes automatizados

`tests/held-mushrooms.test.mjs` ganhou asserções para:

- `position`, `normal`, `uv`, `color` e `caveOwnLight` íntegros, contagem
  consistente, `Box3` não vazio, `boundingSphere` finito e `THREE.Mesh` comum;
- `visible = true` no grupo novo e o caminho de `visible = false` na troca;
- exatamente **uma** declaração de `vec3 voxelWarmLight(float level)` no shader
  composto da mão. A asserção falha quando a correção é revertida.

Resultados finais:

- `npm run check`: 486 arquivos verificados, importmap em dia;
- `npm test`: **1978/1978** aprovados;
- `npm run stamp`: hashes atualizados em `index.html`;
- `held-torch.test.mjs`, `mushroom-lighting.test.mjs`, `mushroom-model.test.mjs`,
  `cache-versioning.test.mjs`, `pwa.test.mjs` e `hygiene.test.mjs` permanecem
  verdes. O arquivo `mushroom-visuals.test.mjs`, citado no pedido, não existe no
  repositório; o equivalente é `mushroom-model.test.mjs`.

## Regra de Evolução para a IA

1. **Composição de shaders precisa ser idempotente.** Antes de injetar uma
   função GLSL compartilhada, verifique se o hook de origem já a forneceu. Um
   material pode passar por mais de um `onBeforeCompile` quando é clonado para a
   mão.
2. **Não aceite `visible = true` como prova de renderização.** Conferir o
   programa em `renderer.info.programs` e, quando possível, medir pixels do
   framebuffer. Falha de compilação pode deixar um objeto perfeitamente válido na
   cena e ainda assim produzir zero pixels.
3. **Geometria de item instanciado não é automaticamente incompatível com
   `THREE.Mesh`.** Validar atributos e material separadamente antes de trocar a
   arquitetura; o problema aqui era a composição do shader, não a geometria
   compartilhada.
4. **Enquadramento deve ser medido na cadeia real da mão.** A posição local do
   item não basta: câmera, braço, `grip`, escala e gesto alteram a projeção.
5. **Trocar de slot é um ciclo de vida.** Esconder e desanexar o item anterior,
   criar o item correto visível e restaurar a luz; nunca deixar duas variantes
   ativas ao mesmo tempo.
