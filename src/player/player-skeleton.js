// Esqueleto lógico fino sobre os pivôs já existentes. Não cria nem reparenta
// objetos: as animações atuais continuam usando a mesma hierarquia do modelo.
export const jointNames = Object.freeze([
    'root',
    'torso',
    'head',
    'leftShoulder',
    'rightShoulder',
    'leftElbow',
    'rightElbow',
    'leftHip',
    'rightHip',
    'leftKnee',
    'rightKnee',
]);

const poseFields = Object.freeze(['px', 'py', 'pz', 'rx', 'ry', 'rz']);
const defaultPoseOptions = Object.freeze({});

/** Liga os nomes canônicos aos mesmos Object3D usados pelo jogo. */
export function createPlayerSkeleton(playerModel, locomotionRig = null) {
    const joints = {
        root: playerModel.root,
        torso: playerModel.torso ?? null,
        head: playerModel.head ?? null,
        leftShoulder: playerModel.leftArm ?? null,
        rightShoulder: playerModel.rightArm ?? null,
        leftElbow: locomotionRig?.elbows?.[0] ?? null,
        rightElbow: locomotionRig?.elbows?.[1] ?? null,
        leftHip: playerModel.leftLeg ?? null,
        rightHip: playerModel.rightLeg ?? null,
        leftKnee: locomotionRig?.knees?.[0] ?? playerModel.leftKnee ?? null,
        rightKnee: locomotionRig?.knees?.[1] ?? playerModel.rightKnee ?? null,
    };
    const rest = {};

    for (let i = 1; i < jointNames.length; i++) {
        const name = jointNames[i];
        const joint = joints[name];
        if (!joint) continue;
        rest[name] = {
            px: joint.position.x,
            py: joint.position.y,
            pz: joint.position.z,
            rx: joint.rotation.x,
            ry: joint.rotation.y,
            rz: joint.rotation.z,
        };
    }

    return { joints, rest, jointNames };
}

/** Restaura a pose inicial sem tocar na raiz física nem na escala. */
export function resetPlayerPose(skeleton) {
    if (!skeleton?.joints || !skeleton.rest) return;
    const { joints, rest } = skeleton;

    for (let i = 1; i < jointNames.length; i++) {
        const name = jointNames[i];
        const joint = joints[name];
        const pose = rest[name];
        if (!joint || !pose) continue;
        joint.position.x = pose.px;
        joint.position.y = pose.py;
        joint.position.z = pose.pz;
        joint.rotation.x = pose.rx;
        joint.rotation.y = pose.ry;
        joint.rotation.z = pose.rz;
    }
}

/** Compõe deltas ou interpola a partir do repouso, sem alterar escalas. */
export function applyPlayerPose(skeleton, pose, weight = 1, { mode = 'add' } = defaultPoseOptions) {
    if (!pose || weight === 0 || !Number.isFinite(weight) || !skeleton?.joints) return;

    const setMode = mode === 'set';
    const blend = setMode ? Math.min(1, Math.max(0, weight)) : weight;
    const { joints, rest } = skeleton;

    for (let i = 1; i < jointNames.length; i++) {
        const name = jointNames[i];
        const jointPose = pose[name];
        const joint = joints[name];
        if (!jointPose || !joint || (setMode && !rest?.[name])) continue;
        const restPose = setMode ? rest[name] : null;

        for (let j = 0; j < poseFields.length; j++) {
            const field = poseFields[j];
            const value = jointPose[field];
            if (!Number.isFinite(value)) continue;
            const target = field[0] === 'p' ? joint.position : joint.rotation;
            const component = field[1];
            if (setMode) {
                const restValue = restPose[field];
                if (!Number.isFinite(restValue)) continue;
                const destination = restValue + value;
                target[component] += (destination - target[component]) * blend;
            } else {
                target[component] += value * weight;
            }
        }
    }
}
