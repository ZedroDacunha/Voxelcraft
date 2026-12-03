---
data: 2026-12-03
status: implementado
tipo: refatoração
esfera: higiene e reestruturação
arquivos_principais:
  - src/player/armor/armor-builder.js
  - player-armor.js
  - tools/stamp-importmap.mjs
  - tests/cache-versioning.test.mjs
  - docs/melhorias/MELHORIA-20261031-armadura-cobre.md
  - docs/melhorias/MELHORIA-20261031-armadura-ferro.md
  - docs/melhorias/MELHORIA-20261031-armadura-ouro.md
  - docs/melhorias/MELHORIA-20261031-armadura-diamante.md
---

# Higiene e reestruturação: unificação das armaduras

3 de dezembro de 2026 · Refatoração para eliminar a duplicação entre os arquivos
de peças de armadura (cobre, ferro, ouro, diamante).

## Contexto

As peças de armadura (capacete, peitoral, calça, botas) eram implementadas em
arquivos separados por material — `player-armor-copper-*`, `player-armor-iron-*`,
`player-armor-gold-*`, `player-armor-diamond-*` — além de arquivos de detalhes por
material. Analisando os arquivos, a **geometria das peças é idêntica** entre os
quatro materiais: apenas as **cores dos painéis** mudam. A duplicação era grande
(19 arquivos) e cada material recopiava a mesma lógica de construção, o que
dificultava manter e ajustar a aparência 3D.

Essa refatoração segue o mesmo princípio de outras melhorias do projeto, como as
estruturas de chunk em [[MELHORIA-20261201-cache-de-chunk]] e a animação da
picareta em [[MELHORIA-20261031-animacao-picareta]]: consolidar código repetido
sem alterar o resultado visual. As aparências aprovadas das armaduras são
descritas em [[MELHORIA-20261031-armadura-cobre]],
[[MELHORIA-20261031-armadura-ferro]], [[MELHORIA-20261031-armadura-ouro]] e
[[MELHORIA-20261031-armadura-diamante]].

## O que mudou

### Construtor parametrizado (`src/player/armor/armor-builder.js`)

A geometria base compartilhada foi extraída para um construtor parametrizado que
recebe a **paleta de cores** do material. A paleta é um array de 5 tons
(borda/vão escuro, sombra, tom principal, meio, brilho/reflexo); cada material
definiu sua paleta em `ARMOR_PALETTES`:

- cobre: `[91,42,29] [137,57,31] [182,79,42] [205,105,61] [237,157,105]`
- ferro: `[65,72,77] [96,106,111] [155,168,173] [184,195,199] [239,244,244]`
- ouro: `[88,57,15] [125,82,19] [192,132,27] [218,163,39] [255,226,112]`
- diamante: `[24,88,112] [32,119,145] [62,174,197] [80,196,216] [216,253,255]`

O construtor exporta `buildHelmet`, `buildChest`, `buildLeggings` e `buildBoots`,
todos recebendo `(THREE, model, unit, palette, opts)`. Os nomes dos grupos e a
estrutura de retorno (`setVisible`, `sync`, `groups`) são preservados exatamente,
para não romper as referências e testes.

### Detalhes por material

Os detalhes adicionais (geometria própria de cada minério) foram centralizados na
função `addArmorDetails(THREE, unit, pieces, variant)`, com `variant` em
`'iron' | 'gold' | 'diamond'`. A geometria dos detalhes é reproduzida exatamente
como nos arquivos originais, apenas as cores são derivadas da paleta do material
(com as exceções de brilho específicas do ouro e do diamante).

### `player-armor.js`

O ponto de entrada `createPlayerArmor` agora consome o construtor: cria os quatro
conjuntos (cobre, ferro, ouro, diamante) passando a paleta de cada material e o
`variant` de detalhes. O fluxo de `setEquipment`, `sync` e `dispose` é mantido.

### Remoção dos arquivos redundantes

Os 19 arquivos individuais foram removidos:
`player-armor-copper-{helmet,chest,leggings,boots}.js`,
`player-armor-iron-{capacete,peitoral,calca,botas,details}.js`,
`player-armor-gold-{capacete,peitoral,calca,botas,details}.js`,
`player-armor-diamond-{capacete,peitoral,calca,botas,details}.js`.

### Importmap e versionamento

`tools/stamp-importmap.mjs` passou a varrer **subdiretórios** (`localModules`
recursivo, excluindo `tests`, `tools`, `vendor`, `assets`, `docs`, `icons`), de
modo que `src/player/armor/armor-builder.js` entra no importmap com seu hash. O
teste `cache-versioning.test.mjs` passou a **resolver caminhos relativos** a
partir do diretório do módulo, permitindo imports como
`../../../player-outfit-tecido-textura-preview.js` vindos de subdiretórios.

## Arquivos afetados

- **Novo:** `src/player/armor/armor-builder.js`
- **Modificado:** `player-armor.js`, `tools/stamp-importmap.mjs`,
  `tests/cache-versioning.test.mjs`, `index.html` (importmap re-estampado)
- **Removidos:** os 19 arquivos `player-armor-*` individuais por material
- **Documentação:** `docs/melhorias/MELHORIA-20261203-higiene-e-reestruturacao.md`

## Validação

A aparência 3D atual foi preservada exatamente: a geometria das peças e dos
detalhes é idêntica, apenas as cores são derivadas da paleta.

```bash
npm run check     # sintaxe 342/342 arquivos ok + importmap em dia
npm test          # 1485 testes, 0 falhas
```

Testes específicos executados e passando:

- `tests/copper-armor.test.mjs`
- `tests/iron-armor.test.mjs`
- `tests/gold-armor.test.mjs`
- `tests/diamond-armor.test.mjs`
- `tests/armor-protection.test.mjs`
- `tests/pwa.test.mjs`
- `tests/hygiene.test.mjs`
- `tests/cache-versioning.test.mjs`

Os testes de armadura confirmam que o equipamento visual segue o tronco (não os
braços), restaura o cabelo e a manga, e que os saves antigos continuam abrindo
sem armadura. O `service-worker.js` extrai o importmap dinâmicamente, então o novo
módulo já é coberto pelo cache; o `asset-versions.js` não referencia armadura e
não precisa de alteração.
