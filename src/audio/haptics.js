// Vibração (haptics) do jogo.
//
// A síntese dos padrões (duração, folga mínima, gatilho por evento) vive em
// `world-haptics.js`; este módulo só **liga** esses padrões ao aparelho: só
// vibra no modo toque, com a opção ligada e só onde o navegador sabe vibrar
// (o Safari do iPhone não sabe). Guarda o estado de "último pulso" para o
// passo não vibrar mais rápido do que a folga permite.
//
// O controlo da opção (ligar/desligar ao mudar as configurações) é feito pelo
// jogo através de `setHapticOn`; a função `haptic` lê esse estado a cada chamada,
// então uma mudança no ESC entra no efeito na hora, sem recarregar.

import { canVibrate, createHapticState, hapticPattern } from '../../world-haptics.js';

/**
 * Cria o controlador de vibração.
 *
 * @param {object} deps
 * @param {boolean} deps.touchMode       só vibra no modo toque
 * @param {Navigator} deps.navigator     aparelho que vibra (ou não)
 * @param {boolean} deps.initialOn       estado inicial da opção de vibração
 * @returns {{ haptic: (event: string) => void, stopHaptics: () => void, setHapticOn: (on: boolean) => void }}
 */
export function createHaptics({ touchMode, navigator, initialOn }) {
    const hapticState = createHapticState();
    let hapticOn = initialOn;

    function haptic(event) {
        if (!touchMode || !hapticOn || !canVibrate(navigator)) return;
        const pattern = hapticPattern(event, hapticState, { now: performance.now() });
        if (pattern) navigator.vibrate(pattern);
    }

    // Cancelar é diferente de "não vibrar": um padrão longo (dano) pode estar no
    // meio quando o jogador pausa ou morre, e ele não pode continuar no bolso.
    function stopHaptics() {
        if (canVibrate(navigator)) navigator.vibrate(0);
    }

    function setHapticOn(on) {
        hapticOn = on;
    }

    return { haptic, stopHaptics, setHapticOn };
}
