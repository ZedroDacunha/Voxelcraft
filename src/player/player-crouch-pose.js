// Pose visual de agachamento sobre os pivôs existentes. O corpo físico continua
// definindo a altura real; este módulo só compõe deltas no esqueleto lógico.
import { H_CROUCH, H_STAND } from '../world/world-constants.js';
import { PLAYER_MODEL_HEIGHT } from './player-model.js';
import { applyPlayerPose } from './player-skeleton.js';

export const CROUCH_TORSO_LEAN = 0.30;
export const CROUCH_TORSO_DROP = 0.27;
export const CROUCH_HIP_PITCH = -0.12;
export const CROUCH_KNEE_FLEX = 0.24;

// A borda superior do tronco liga diretamente aos pivôs da cabeça/ombros.
// Estes valores são dimensões do rig atual, não da caixa AABB física.
const TORSO_LINK_HEIGHT = PLAYER_MODEL_HEIGHT * 12 / 32;
const ADDITIVE_POSE_OPTIONS = Object.freeze({ mode: 'add' });

// Reutilizada por applyPlayerPose: nenhum objeto é criado no caminho por quadro.
const crouchPose = {
    torso: { py: -CROUCH_TORSO_DROP, rx: CROUCH_TORSO_LEAN },
    head: { py: 0, pz: 0 },
    leftShoulder: { py: 0, pz: 0, rx: CROUCH_TORSO_LEAN },
    rightShoulder: { py: 0, pz: 0, rx: CROUCH_TORSO_LEAN },
    leftHip: { rx: CROUCH_HIP_PITCH },
    rightHip: { rx: CROUCH_HIP_PITCH },
    leftKnee: { rx: CROUCH_KNEE_FLEX },
    rightKnee: { rx: CROUCH_KNEE_FLEX },
};

function clamp01(value) {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** Peso visual derivado da altura física e atenuado durante o nado. */
export function crouchPoseWeight(height, swimBlend = 0) {
    if (!Number.isFinite(height) || !(H_STAND > H_CROUCH)) return 0;
    const physicalWeight = clamp01((H_STAND - height) / (H_STAND - H_CROUCH));
    return physicalWeight * (1 - clamp01(swimBlend));
}

/** Aplica a pose aditivamente; resetPlayerPose deve preceder a passada. */
export function applyCrouchPose(skeleton, height, swimBlend = 0) {
    const weight = crouchPoseWeight(height, swimBlend);
    if (weight <= 0) return 0;

    // A cabeça fica na ponta do tronco inclinado, mas mantém a própria
    // orientação: como são irmãos na hierarquia, não precisa de contrarrotação.
    // Ajustar o delta base antes de aplicar o peso mantém cabeça/ombros ligados
    // ao topo do tronco também durante o fade do nado, sem alocar vetores.
    const angle = CROUCH_TORSO_LEAN * weight;
    const followY = -CROUCH_TORSO_DROP * weight + TORSO_LINK_HEIGHT * (Math.cos(angle) - 1);
    const followZ = TORSO_LINK_HEIGHT * Math.sin(angle);
    crouchPose.head.py = followY / weight;
    crouchPose.head.pz = followZ / weight;
    crouchPose.leftShoulder.py = crouchPose.head.py;
    crouchPose.leftShoulder.pz = crouchPose.head.pz;
    crouchPose.rightShoulder.py = crouchPose.head.py;
    crouchPose.rightShoulder.pz = crouchPose.head.pz;

    applyPlayerPose(skeleton, crouchPose, weight, ADDITIVE_POSE_OPTIONS);
    return weight;
}
