// Fonte do núcleo do jogo, para os testes que conferem trechos de código.
//
// A modularização de 2026-12-11 dividiu src/core/game.js em módulos menores.
// Os testes que antes liam só o game.js continuam válidos: este helper devolve
// a concatenação de todos os arquivos do núcleo, na ordem em que o jogo os
// carrega (game.js primeiro, depois o estado e os subsistemas). Assim um trecho
// movido não faz o teste passar por engano nem sumir da vista.
import { readFileSync } from 'node:fs';

export const CORE_FILES = [
    'src/core/game.js',
    'src/core/game-state.js',
    'src/core/game-hud-input.js',
    'src/core/game-block-actions.js',
    'src/core/game-render-environment.js',
    'src/core/game-world-session.js',
];

/** Conteúdo de um arquivo do núcleo (caminho relativo à raiz do repositório). */
export function readCore(file) {
    return readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
}

/** Todos os arquivos do núcleo concatenados, separados por cabeçalho. */
export function readCoreSource() {
    return CORE_FILES
        .map(file => `// ===== ${file} =====\n` + readCore(file))
        .join('\n');
}

/**
 * Fonte do núcleo com a API no formato que os testes antigos esperam:
 * - `game.js` continua com o que ficou nele;
 * - o texto dos módulos entra logo depois, então `source.match(/.../)` acha
 *   tanto o orquestrador quanto o código que migrou.
 */
export const coreSource = readCoreSource;
