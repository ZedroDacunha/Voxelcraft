---
data: 2026-12-04
status: em validação
tipo: melhoria de física
---

# Física granular unificada

Antes, areia usava interpolação de uma célula já gravada e cascalho usava entidade física. Agora ambos passam pelo [[world-falling-blocks]], com propriedade hasGravity no catálogo. Edições acionam a fila; geração natural não aciona avalanches. Uma hesitação de 60 ms precede o primeiro desprendimento, com intervalo de 45 ms na coluna. A queda usa aceleração de 30 blocos/s², limite de 24 e resistência da água com terminal de 6.

O pouso usa a base do cubo, assentamento de 105 ms e compressão vertical de 12%. A entidade só sai após gravar o voxel e reconstruir a malha visível. Casos incompatíveis geram drop do tipo correto. O material da queda é iluminado pelos canais de luz do chunk; impacto usa som da família com ganho e pitch dependentes da altura e partículas respeitam a opção existente. O efeito de água é um pequeno conjunto de partículas claras, não uma simulação de ondulação.

O pool reaproveita meshes e geometrias por tipo e o teto de 96 impede que a fila seja descartada sob carga. O save assenta também a fila. A autoridade online é o host; a animação não é replicada como entidade no convidado.

## Validação

Testes de pilhas mistas, drops, save, suporte opaco, velocidade terminal, entrada na água e assentamento foram acrescentados em tests/gravel-gravity.test.mjs. O teste de malha da semente 137 passou a representar a origem desocupada da areia, verifica a face vizinha exposta e usa um snapshot SHA-256; a semente 42 mantém a referência binária original. Revisão visual e validação completa pela CI são necessárias antes do merge.
