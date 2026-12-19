// A fase avança meia volta por contato no chão. O relógio é o dos passos.
const PLAYER_UNIT = 1.8 / 32;
const TWO_PI = Math.PI * 2;

// Parâmetros visuais: transições exponenciais, independentes da taxa de quadros.
export const PLAYER_POSE_RATES = Object.freeze({
    crouch: 8.5,
    airborne: 10,
    falling: 8,
    landing: 7.5,
    look: 8.5,
    idle: 2.4,
    run: 9,
});

const EMPTY_POSE_INPUT = Object.freeze({});

function clamp01(value) {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function safeFrameTime(dt) {
    return Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0;
}

function damp(current, target, rate, dt) {
    return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/**
 * Suaviza a altura visual dos olhos com o mesmo tempo de resposta das juntas
 * de agachamento, sem tocar na altura física usada pela colisão.
 */
export function smoothPlayerEyeHeight(current, target, dt) {
    const currentValue = Number.isFinite(current) ? current : (Number.isFinite(target) ? target : 0);
    const targetValue = Number.isFinite(target) ? target : currentValue;
    return damp(currentValue, targetValue, PLAYER_POSE_RATES.crouch, safeFrameTime(dt));
}

// A fase avança meia volta por contato no chão. O relógio é o dos passos.
export function createLocomotion() {
    return { foot: 0, run: 0 };
}

export function advanceLocomotion(state, steps, running, dt) {
    const time = safeFrameTime(dt);
    const target = running ? 1 : 0;
    state.foot = (state.foot + steps) % 2;
    state.run += (target - state.run) * (1 - Math.exp(-PLAYER_POSE_RATES.run * time));
    return state;
}

/** Estado reutilizável das transições visuais do corpo; criado uma vez por sessão. */
export function createPlayerPoseSmoothing() {
    return {
        crouch: 0,
        air: 0,
        falling: 0,
        landing: 0,
        lookPitch: 0,
        idle: 0,
        idlePhase: 0,
        fallSpeed: 0,
        wasGrounded: null,
    };
}

/**
 * Avança os blends visuais sem Three.js, sem alterar a física e sem alocar
 * objetos por quadro. `input` pode ser um registro persistente do chamador.
 */
export function advancePlayerPoseSmoothing(state, dt, input = EMPTY_POSE_INPUT) {
    const time = safeFrameTime(dt);
    const onGround = Boolean(input.onGround);
    const swimming = clamp01(input.swimBlend) > 0.55;
    const airborne = typeof input.airborne === 'boolean' ? input.airborne : !onGround;
    const verticalVelocity = Number.isFinite(input.verticalVelocity) ? input.verticalVelocity : 0;
    const targetCrouch = clamp01(input.crouchWeight);
    const targetAir = airborne && !swimming ? 1 : 0;
    const gaitAmplitude = Number.isFinite(input.gaitAmplitude) ? Math.max(0, input.gaitAmplitude) : 0;
    const targetIdle = onGround && !swimming && gaitAmplitude < 0.08 ? 1 : 0;
    const targetFalling = targetAir && verticalVelocity < -0.35
        ? clamp01((-verticalVelocity - 0.35) / 4.5)
        : 0;
    const targetLook = Number.isFinite(input.lookPitch)
        ? Math.max(-1.2, Math.min(1.2, input.lookPitch))
        : 0;

    state.crouch = clamp01(damp(state.crouch, targetCrouch, PLAYER_POSE_RATES.crouch, time));
    state.air = clamp01(damp(state.air, targetAir, PLAYER_POSE_RATES.airborne, time));
    state.falling = clamp01(damp(state.falling, targetFalling, PLAYER_POSE_RATES.falling, time));
    state.lookPitch = damp(state.lookPitch, targetLook, PLAYER_POSE_RATES.look, time);
    state.idle = clamp01(damp(state.idle, targetIdle, PLAYER_POSE_RATES.idle, time));
    state.landing *= Math.exp(-PLAYER_POSE_RATES.landing * time);

    const wasGrounded = state.wasGrounded;
    if (wasGrounded === false && onGround && !swimming && state.air > 0.04) {
        const impact = Math.max(0, -state.fallSpeed);
        const landingWeight = Math.max(0.2, clamp01((impact - 0.4) / 5.5));
        state.landing = Math.max(state.landing, landingWeight);
    }

    if (targetAir && verticalVelocity < state.fallSpeed) {
        state.fallSpeed = verticalVelocity;
    } else if (!targetAir) {
        state.fallSpeed = 0;
    }
    state.wasGrounded = onGround;

    state.idlePhase = (state.idlePhase + time * 0.78) % TWO_PI;
    if (!Number.isFinite(state.idlePhase)) state.idlePhase = 0;
    return state;
}

/** Converte blends visuais em deltas reutilizáveis para applyPlayerPose. */
export function playerPoseSmoothingPose(state, out = {}) {
    const air = clamp01(state?.air);
    const falling = clamp01(state?.falling);
    const landing = clamp01(state?.landing);
    const idle = clamp01(state?.idle);
    const lookPitch = Number.isFinite(state?.lookPitch) ? state.lookPitch : 0;
    const phase = Number.isFinite(state?.idlePhase) ? state.idlePhase : 0;
    const breath = Math.sin(phase) * 0.006 * idle - 0.025 * landing;
    const shoulderSplay = 0.10 * air + 0.24 * falling;
    const elbowFlex = 0.10 * air + 0.16 * falling + 0.12 * landing;
    const hipPitch = -0.07 * air - 0.10 * falling + 0.025 * landing;
    const kneeFlex = 0.16 * air + 0.22 * falling + 0.42 * landing;

    const torso = out.torso ??= {};
    torso.py = breath;
    torso.rx = 0.055 * falling + 0.035 * landing;
    const head = out.head ??= {};
    head.py = breath;
    head.rx = -lookPitch * 0.28;
    const leftShoulder = out.leftShoulder ??= {};
    leftShoulder.py = breath;
    leftShoulder.rz = -shoulderSplay;
    const rightShoulder = out.rightShoulder ??= {};
    rightShoulder.py = breath;
    rightShoulder.rz = shoulderSplay;
    const leftElbow = out.leftElbow ??= {};
    leftElbow.rx = elbowFlex;
    const rightElbow = out.rightElbow ??= {};
    rightElbow.rx = elbowFlex;
    const leftHip = out.leftHip ??= {};
    leftHip.rx = hipPitch;
    const rightHip = out.rightHip ??= {};
    rightHip.rx = hipPitch;
    const leftKnee = out.leftKnee ??= {};
    leftKnee.rx = kneeFlex;
    const rightKnee = out.rightKnee ??= {};
    rightKnee.rx = kneeFlex;
    return out;
}

function legAngle(state, phase) {
    return state.foot * Math.PI + phase / 2;
}

// A cabeça acompanha o apoio de cada pé, com menos excursão que o quadril.
export function groundCameraPose(state, phase, amplitude, out = {}) {
    const angle = legAngle(state, phase);
    const support = Math.sin(angle);
    const compression = Math.cos(angle) ** 2;
    const run = state.run;
    out.amplitude = amplitude;
    out.sway = amplitude * (0.022 - 0.008 * run) * support;
    out.roll = amplitude * (0.0035 - 0.001 * run) * support;
    out.bobY = -amplitude * (0.032 + 0.016 * run) * compression *
        (1 - 0.4 * run * (1 - compression));
    return out;
}

export function groundPose(state, phase, amplitude, out = {}) {
    const weight = Math.min(1, Math.max(0, amplitude));
    const angle = legAngle(state, phase);
    const run = state.run;
    const reach = Math.cos(angle);
    const passing = Math.sin(angle);
    const stride = weight * (0.48 + 0.39 * run);
    const armSwing = weight * (0.39 + 0.32 * run) * Math.cos(angle - 0.16);
    const liftMax = 0.038 + 0.105 * run;

    out.leg = stride * reach;
    out.arm = armSwing;
    // A perna de retorno sobe enquanto a de apoio passa sob o quadril.
    out.liftLeft = weight * Math.max(0, passing) ** 2 * liftMax;
    out.liftRight = weight * Math.max(0, -passing) ** 2 * liftMax;
    out.kneeLeft = weight * (0.08 + 0.22 * run) * Math.max(0, passing);
    out.kneeRight = weight * (0.08 + 0.22 * run) * Math.max(0, -passing);
    out.elbowLeft = -weight * (0.14 + 0.73 * run + 0.11 * reach);
    out.elbowRight = -weight * (0.14 + 0.73 * run - 0.11 * reach);
    out.lean = weight * (0.035 + 0.15 * run);
    out.twist = weight * (0.045 + 0.07 * run) * reach;
    out.roll = weight * 0.031 * passing;
    // Compensação vertical pelo arco da perna rígida e suspensão da corrida.
    out.height = -0.675 * (1 - Math.cos(stride * reach)) + weight * run * 0.048 * passing ** 2;
    return out;
}

function footPitchOffset(hipPitch, kneePitch, upperLength, lowerLength) {
    return upperLength * (Math.cos(hipPitch) - 1)
        + lowerLength * (Math.cos(hipPitch + kneePitch) - 1);
}

// A divisão acompanha a junção entre o ombro verde e a manga de linho.
// Os joelhos são pivôs vazios; a geometria atual recebe pesos de pele no
// esqueleto lógico, sem criar uma segunda cópia visível das pernas.
function getOrCreatePivot(THREE, parent, name, y) {
    let pivot = parent.children.find(child => child.name === name);
    if (!pivot) {
        pivot = new THREE.Group();
        pivot.name = name;
        parent.add(pivot);
    }
    pivot.position.set(0, y, 0);
    pivot.scale.set(1, 1, 1);
    return pivot;
}

export function rigLocomotion(THREE, model) {
    const elbows = [model.leftArm, model.rightArm].map((arm, index) => {
        const sleeve = arm.getObjectByName('sleeve-3d-preview');
        const elbow = getOrCreatePivot(THREE, arm, index === 0 ? 'left-elbow-pivot' : 'right-elbow-pivot', -5 * PLAYER_UNIT);
        for (const mesh of [sleeve?.getObjectByName('sleeve'), sleeve?.getObjectByName('cuff'),
            arm.getObjectByName('hand'), arm.getObjectByName('heldItem')]) {
            if (mesh && mesh.parent !== elbow) elbow.attach(mesh);
        }
        return elbow;
    });
    const knees = [
        getOrCreatePivot(THREE, model.leftLeg, 'left-knee-pivot', -6 * PLAYER_UNIT),
        getOrCreatePivot(THREE, model.rightLeg, 'right-knee-pivot', -6 * PLAYER_UNIT),
    ];
    const upperLegLength = 6 * PLAYER_UNIT;
    const lowerLegLength = 6 * PLAYER_UNIT;
    return {
        THREE,
        elbows,
        knees,
        hipY: model.leftLeg.position.y,
        upperLegLength,
        lowerLegLength,
        lifts: [0, 0],
    };
}

/**
 * A base (nado, golpe, posição e orientação) é aplicada pelo chamador por
 * quadro. As pernas conservam o apoio ao flexionar quadril e joelho.
 */
export function applyGroundPose(model, rig, pose, weight = 1) {
    model.leftLeg.rotation.x += pose.leg * weight;
    model.rightLeg.rotation.x -= pose.leg * weight;
    model.leftArm.rotation.x -= pose.arm * weight;
    model.rightArm.rotation.x += pose.arm * weight;

    const liftLeft = pose.liftLeft * weight;
    const liftRight = pose.liftRight * weight;
    const leftKnee = rig.knees?.[0] ?? null;
    const rightKnee = rig.knees?.[1] ?? null;
    if (leftKnee) leftKnee.rotation.x = pose.kneeLeft * weight;
    if (rightKnee) rightKnee.rotation.x = pose.kneeRight * weight;
    if (rig.lifts) {
        rig.lifts[0] = liftLeft;
        rig.lifts[1] = liftRight;
    }

    const upper = rig.upperLegLength ?? 0;
    const lower = rig.lowerLegLength ?? 0;
    model.leftLeg.position.y = rig.hipY + liftLeft
        + weight * footPitchOffset(model.leftLeg.rotation.x, leftKnee?.rotation.x ?? 0, upper, lower);
    model.rightLeg.position.y = rig.hipY + liftRight
        + weight * footPitchOffset(model.rightLeg.rotation.x, rightKnee?.rotation.x ?? 0, upper, lower);
    rig.elbows[0].rotation.x = pose.elbowLeft * weight;
    rig.elbows[1].rotation.x = pose.elbowRight * weight;
    model.root.rotation.x += pose.lean * weight;
    model.root.rotation.z = pose.roll * weight;
    model.root.position.y += pose.height * weight * model.root.scale.y;
    model.torso.rotation.y = pose.twist * weight;
    model.head.rotation.x = -pose.lean * weight * 0.74;
}
