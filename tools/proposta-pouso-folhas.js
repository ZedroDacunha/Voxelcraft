// Parte 4: opções de permanência e desaparecimento das folhas após o pouso.
// Prévia ilustrativa sobre ilha plana; não altera a simulação do jogo.
import { FALLING_LEAF_MOTIONS, sampleFallingLeafMotion } from './proposta-movimento-folhas.js';
import { WIND_LEAF_SCENARIOS } from './proposta-emissao-vento.js';

const PERIOD = 90;
const GROUND_Y = 1;
const LEAF_GROUND_Y = GROUND_Y + 0.012;
const CONTACT_Y = 1.27;
const PROGRESS_AT_CONTACT = (2.98 - CONTACT_Y) / 2.04;
const motion = FALLING_LEAF_MOTIONS[3];
const events = WIND_LEAF_SCENARIOS[1].events;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

export const LANDING_STYLES = [
    {
        id: 'rapido', badge: 'Pouso 1 · Breve', tag: 'Some logo',
        title: '1 — Desaparece rápido',
        description: 'A folha permanece por meio segundo na grama e some suavemente.',
        hold: 0.5, fade: 0.5,
    },
    {
        id: 'equilibrado', badge: 'Pouso 2 · Médio', tag: 'Permanência leve',
        title: '2 — Equilibrado',
        description: 'A folha permanece por 1,5 segundo na grama antes de desaparecer aos poucos.',
        hold: 1.5, fade: 0.8,
    },
    {
        id: 'demorado', badge: 'Pouso 3 · Demorado', tag: 'Mais tempo no chão', recommended: true,
        title: '3 — Demorado',
        description: 'A folha permanece por 3 segundos na grama e desaparece aos poucos.',
        hold: 3, fade: 1.2,
    },
];

function safePosition(event, p) {
    let x = event.x + p.x + 1.25;
    const z = clamp(event.z + p.z - 1.15, -2.22, 2.22);
    if (Math.abs(event.z) < 0.86 && event.x - 0.22 < 0.78 && event.x + 0.47 > -0.78) {
        x = (event.x < 0 ? -1.26 : 1.06) + p.x + 1.25;
    }
    return { x: clamp(x, -2.22, 2.22), z };
}

export function sampleLanding(style, time) {
    const t = (Number.isFinite(time) ? Math.max(0, time) : 0) % PERIOD;
    const hold = Math.max(0, Number(style?.hold) || 0);
    const fade = Math.max(0.001, Number(style?.fade) || 0.001);
    const result = [];
    for (let id = 0; id < events.length; id++) {
        const event = events[id];
        const age = (t - event.time + PERIOD) % PERIOD;
        const landingTime = motion.duration * event.speed * PROGRESS_AT_CONTACT;
        const sinceLanding = age - landingTime;
        if (sinceLanding >= hold + fade) continue;
        const p = sampleFallingLeafMotion(motion, Math.min(age / event.speed, motion.duration * PROGRESS_AT_CONTACT), 0);
        const pos = safePosition(event, p);
        const landed = sinceLanding >= 0;
        const groundOpacity = !landed
            ? 0
            : sinceLanding <= hold
                ? 1
                : clamp(1 - (sinceLanding - hold) / fade, 0, 1);
        const flyingOpacity = landed ? 0 : clamp(p.opacity, 0, 1);
        result.push({
            id,
            x: pos.x,
            y: Math.max(CONTACT_Y, p.y - 0.14),
            z: pos.z,
            groundY: LEAF_GROUND_Y,
            rotation: p.rotation + event.rotation,
            width: p.width,
            flyingOpacity,
            groundOpacity,
        });
    }
    return result;
}
