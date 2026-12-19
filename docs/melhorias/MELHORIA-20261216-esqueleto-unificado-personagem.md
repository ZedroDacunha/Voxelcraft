---
type: melhoria
status: concluido
date: 2026-12-16
area: player
---

# Esqueleto unificado do personagem — Parte 1

## Contexto

As animações já dirigem os pivôs reais de [[src/player/player-model.js]] e os
cotovelos adicionados por [[src/player/player-locomotion.js]], mas faltava uma
interface comum para identificar as juntas, guardar o repouso e compor poses.
Esta etapa prepara a Parte 2 sem redesenhar o personagem nem mudar a pose que o
jogo apresenta hoje.

## O que mudou

- **[[src/player/player-skeleton.js]]**: módulo puro, sem dependência de Three,
  que liga os nomes canônicos aos mesmos nós `Object3D`. `jointNames` é uma lista
  fixa; o repouso guarda posição e rotação de cada junta presente, exceto `root`.
- `resetPlayerPose` restaura posição e rotação sem tocar na raiz física ou em
  qualquer escala. `applyPlayerPose` oferece composição aditiva e interpolação
  a partir do repouso, também sem alterar escala ou alocar dados por quadro.
- **[[src/core/game.js]] e [[src/core/game-state.js]]**: o esqueleto é criado
  logo após `rigLocomotion` e fica disponível pelo binding/setter de estado.
- **[[src/core/game-render-environment.js]]**: a pose de repouso é restaurada no
  início de cada composição; as animações atuais seguem aplicadas na mesma
  ordem. `playerArmor.sync()` permanece no fim dos caminhos de 1ª e 3ª pessoa.
- **[[tests/player-skeleton.test.mjs]]**: cobre referências reais, juntas
  opcionais ausentes, reset, modos `add`/`set`, pesos e preservação de escala.
- **[[tests/pwa.test.mjs]]**: confirma que o módulo versionado entra no importmap
  e que o service worker descobre os módulos pelo `index.html`.

## Preservação de escopo

O modelo deste branch tem seis pivôs principais e dois cotovelos criados pelo
rig; não possui joelhos, portanto `leftKnee` e `rightKnee` ficam `null` com
segurança. Nenhum nó foi reparentado e a hierarquia do personagem não mudou.

`[[src/player/player-first-person-body.js]]` ficou intacto: continuam iguais a
ocultação de cabeça, braços e `chest-*-pivot`, os ângulos `rotation.z` das pernas
e o cálculo `model.leftArm.position.y * model.root.scale.y`. A linha de
agachamento `playerModel.root.scale.y = player.height / H_STAND` permanece
inalterada. Não foram modificados proporções, UVs ou animações existentes.

## Arquivos afetados

- `src/player/player-skeleton.js`
- `src/core/game.js`
- `src/core/game-state.js`
- `src/core/game-render-environment.js`
- `tests/player-skeleton.test.mjs`
- `tests/pwa.test.mjs`
- `index.html` (gerado por `npm run stamp`)
- `docs/melhorias/MELHORIA-20261216-esqueleto-unificado-personagem.md`

## Validação

- `npm run stamp` — o módulo entrou no importmap com hash; o worker o inclui na
  descoberta offline feita a partir do `index.html`.
- `npm run check` — sintaxe `530/530`; importmap e carimbos em dia.
- `npm test` — `2268/2268` testes aprovados.
- `git diff --check` — sem erros.
