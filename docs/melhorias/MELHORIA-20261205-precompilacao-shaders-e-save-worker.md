---
data: 2026-12-05
status: em-validacao
tipo: melhoria de performance
arquivos_principais:
  - world-shader-precompile.js
  - world-save-worker.js
  - world-save-manager.js
  - world-save-lock.js
  - src/core/game.js
---

# Pré-compilação de shaders e save em Worker

## Contexto

Após [[MELHORIA-20261205-otimizacao-fxaa-e-dpr]] e [[MELHORIA-20261205-iluminacao-vertices-tochas]], os stutters restantes podem vir da compilação JIT e das gravações IndexedDB. Three r160 oferece compileAsync.

## O que mudou

- Durante o loading, aquece variantes de materiais reais, pools ocultos e amostras de factories, com cena alvo real e seus defines. Lotes com yield; fallback compile; FXAA aquece o passe. Somente geometria dummy é descartada. Variantes futuras não previstas ainda podem compilar durante o jogo.
- Snapshot separa packing de deltas do estado vivo; cópias de buffers vão por transferables. O worker codifica Uint16Array v1 e grava principal, backup e metadados na transação protegida pelo mesmo lease. O token evita duplicar backup em fallback após perda de confirmação.
- O manager mantém uma gravação em andamento e um único pedido pendente. Erro ou timeout encerra worker e reutiliza o mesmo snapshot no fluxo local. Saída voluntária aguarda confirmação; pagehide tenta gravação local sem prometer durabilidade quando o navegador encerra a página.
- Importação, exportação, reset e leitura mantêm o esquema atual. PWA v50.

## Arquivos afetados

- Módulos acima, codec, cliente do worker, FXAA, partículas, service worker, importmap e testes.

## Validação

- CI: npm test, npm run check e integração WebGL. Medir tempo de loading, p95 de quadros e duração de save em hardware real; ainda sem benchmark.
