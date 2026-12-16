---
data: 2026-12-04
status: em validação
tipo: criaturas e animação procedural
tags: [ovelha, cordeiro, rebanho]
---

# Ovelha — Parte 3: cordeiros

## Contexto
[[MELHORIA-20261105-ovelha-rebanho]], [[MELHORIA-20261204-melhoria-la-ovelha]], [[MELHORIA-20261204-ovelha-rosto-expressivo]], [[MELHORIA-20261204-ovelha-patas-cascos]] e [[MELHORIA-20261204-ovelha-mastigacao-e-curiosidade]] estabelecem os contratos do modelo, pasto e comportamento.

## O que mudou
- Até um cordeiro no último lugar de um bando natural efetivo de 3–4, chance determinística de 45%, cor da primeira adulta e teto global de seis.
- Crescimento de 480 s de jogo ativo, +12 s por mordida bem-sucedida, escala inicial 0,62, núcleo mais compacto, cabeça 28% maior em proporção, patas relativamente longas, velo curto. Tufos e topete entram nos últimos 35% sem substituir o modelo. Nenhuma nova textura.
- Referência adulta do mesmo bando, troca se sumir, distância normal de 1 bloco, alvo protegido atrás da adulta na fuga, impulso visual de até 0,055 bloco, passada por distância escalada. Preserva navegação local e degrau de 1 bloco. O kit de mira usa AABB juvenil projetada no mundo; não existe solver AABB físico de criaturas na base, então a colisão com terreno continua por célula.
- Tesoura não funciona até fase adulta; drop juvenil zero. Balido com pitchScale de até 1,45 e duração proporcionalmente menor na síntese e amostra, preservando a atenuação. Golpe mantém kit e escala.
- Preview compara adulto e cordeiro com slider de crescimento, cores e passada.

## Arquivos afetados
[[world-sheep]], [[world-mob-hit]], [[world-audio]], [[sheep-entity]], [[game]], [[service-worker]], index.html, tools/ovelha-cordeiro-preview.html e .js, tests/sheep-lamb.test.mjs e tests/sheep.test.mjs (assinatura do callback de áudio).

## Validação
Testes de anatomia, nascimento, crescimento, referência adulta, degrau, mira, tosquia, drop, fuga, pausa, atenuação e pitch na síntese e na amostra. Cache v41 e hashes recalculados. Inspeção visual e medição de FPS ainda necessárias.
