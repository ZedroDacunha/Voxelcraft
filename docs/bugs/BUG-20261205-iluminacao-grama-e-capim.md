---
type: bug-report
status: resolvido
component:
  - "[[Texturas de grama]]"
  - "[[Iluminação voxel]]"
tags: [bug, grama, capim, iluminacao, ao]
---

# Capim preto e quadriculado no chão de grama

## Contexto e Sintomas

Após [[MELHORIA-20261205-iluminacao-vertices-tochas]], tufos escuros/cinza e diferenças de luminosidade entre blocos de grama foram relatados.

## Causa Raiz

O capim é `TALL_GRASS` com render instanciado e não pertence aos buffers cutout dos chunks. A reconstrução vertical não copiava skylight para o voxel da planta (embora a propagação lateral já trate sólidos falsos como ar). O mesher considerava instanced como AO de bloco cheio, escurecendo os vizinhos do tufo. O material de capim não tinha vertexColors nem os canais locais de luz; normais horizontais e inversão DoubleSide geravam contraste direcional; destaque branco reduzia saturação. PNGs e atlas não foram substituídos.

## Solução Aplicada

- AO comum a terreno e panorama: capim não sólido é transparente como ar; folhas continuam com AO parcial. A coluna de céu conserva nível no voxel do capim. Halo e amostras de canto permanecem simétricos.
- Geometria real de capim com tint verde linear e normais para cima. Canais sky/block coletados do próprio voxel durante atualização da decoração; instanceColor transporta esses níveis e mantém a geometria compartilhada. Crescimento e swap-and-pop preservam canais.
- Shader Lambert compõe tint com luminância da textura (raiz quadrada em linear para recuperar meios-tons dos PNGs escuros) e céu, luz artificial quente independente da noite e tremor. Corrige normal traseira, preserva vento, recorte alfa e highlight multiplicativo. Warm-up inclui variante instanciada com cor.
- PWA v55; testes Node de AO/halo, shader e instâncias, integração Chromium com PNG real.

## Regra de Evolução para a IA

> Não trate vegetação instanciada não sólida como oclusor. Amostre luz na célula da planta, não na raiz abaixo do terreno. Preserve cor por instância ao mover slots e nunca adicione PointLights para corrigir tint. Não confunda capim PNG com folhas cutout do atlas.

Relacionados: [[BUG-20261105-textura-da-grama]], [[MELHORIA-20261205-pool-workers-mesher]].
