---
data: 2026-12-05
status: em-validacao
tipo: melhoria de performance
esfera: CPU, memória e GPU
arquivos_principais:
  - src/core/game.js
  - src/world/world-mesher.js
  - world-mesh-buffers.js
  - world-performance-samples.js
---

# Orçamento de CPU, pooling e shaders estáveis

## Contexto

[[MELHORIA-20261204-mesher-worker-e-upload-budget]] moveu o mesher para Worker. [[MELHORIA-20261205-precompilacao-shaders-e-save-worker]] aqueceu GLSL. [[MELHORIA-20261205-iluminacao-vertices-tochas]] deixou uma única PointLight.

## O que mudou

- Set deduplicado e seleção incremental por prioridade, frustum e distância. Teto cooperativo de 3,5 ms para iniciar trabalho de malha e até dois jobs normais, com uma exceção de interação direta. Operações iniciadas não são preemptíveis; geração, iluminação e física têm custos separados.
- Snapshot e saída emprestada no fallback síncrono, cache de formas, AO sem leitura duplicada, buffers de GPU com capacidade geométrica ao crescer e count/drawRange vivos. Worker mantém saída isolada transferível: nunca transfere scratch reutilizável.
- Cache de quatro chunks, invalidação na geração/descarte, raio DDA com saída reutilizável, pool de alvos de sombra, opções de frame persistentes, rascunhos de iluminação local/regional. Física conserva testes precisos de colisão; teto da chuva já possui cache por coluna invalidado na edição.
- Pré-compila variantes comuns de item com iluminação voxel, canvas e alvo FXAA; bypass libera alvo grande e mantém programa. Textura equivalente não invalida shader. PointLight única e constante em todos os presets. Novas variantes ainda podem compilar.
- F3 desktop/touch e dbg.performance(): mesherMs, pendências incluindo Worker, programas GLSL. PWA v52.

## Arquivos afetados

Game, mesher, buffers, luz regional, DDA, sombras, materiais de objetos, FXAA, pré-aquecimento, telemetria, importmap e testes.

## Validação

Testes Node, check e integração em navegador via CI. Validar byte a byte, budget, identidade dos buffers, contagem de luzes e programa de FXAA. Medir p95 e contagem de programas em caminhada/mineração/chuva e mudanças de item no hardware real. Não há benchmark ainda; não se afirma zero GC total nem ausência absoluta de spikes.
