// Esqueleto lógico sobre os pivôs reais do modelo. `head` também é o pivô de
// pescoço já existente; joelhos e cotovelos vêm do rig e não duplicam aliases.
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
const KNEE_SKIN_BLEND_HALF_UNITS = 0.45;

function clamp01(value) {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function smooth01(value) {
    const t = clamp01(value);
    return t * t * (3 - 2 * t);
}

function clipPolygonByY(vertices, plane, keepAbove) {
    if (!vertices.length) return [];
    const output = [];
    let previous = vertices[vertices.length - 1];
    let previousInside = keepAbove ? previous.y >= plane : previous.y <= plane;
    for (let i = 0; i < vertices.length; i++) {
        const current = vertices[i];
        const currentInside = keepAbove ? current.y >= plane : current.y <= plane;
        if (currentInside !== previousInside) {
            const denominator = current.y - previous.y;
            const t = denominator === 0 ? 0 : (plane - previous.y) / denominator;
            output.push(interpolateVertex(previous, current, t, plane));
        }
        if (currentInside) output.push(current);
        previous = current;
        previousInside = currentInside;
    }
    return output;
}

function interpolateVertex(a, b, t, y) {
    const attributes = {};
    for (const name of Object.keys(a.attributes)) {
        const from = a.attributes[name];
        const to = b.attributes[name];
        const values = new Array(from.length);
        for (let i = 0; i < values.length; i++) values[i] = from[i] + (to[i] - from[i]) * t;
        attributes[name] = values;
    }
    return { attributes, y };
}

/**
 * Insere uma faixa de vértices no joelho e acrescenta pesos de pele à geometria
 * existente. Posições, faces externas e UVs originais ficam intactas em repouso.
 */
function addKneeSkinAttributes(THREE, geometry, matrixToLeg, kneeY, blendHalf) {
    const position = geometry?.getAttribute?.('position');
    if (!position || position.itemSize < 3 || geometry.getAttribute('skinIndex')) return false;

    const attributeNames = Object.keys(geometry.attributes);
    const sourceAttributes = geometry.attributes;
    const sourceIndex = geometry.index;
    const sourceCount = sourceIndex ? sourceIndex.count : position.count;
    const drawRange = geometry.drawRange;
    const drawStart = Math.max(0, drawRange?.start ?? 0);
    const drawEnd = Math.min(sourceCount, drawStart + (Number.isFinite(drawRange?.count) ? drawRange.count : sourceCount));
    const sourceGroups = geometry.groups.length
        ? geometry.groups
        : [{ start: 0, count: sourceCount, materialIndex: 0 }];
    const result = Object.create(null);
    for (const name of attributeNames) result[name] = [];
    result.skinIndex = [];
    result.skinWeight = [];
    const resultGroups = [];
    const point = new THREE.Vector3();

    function readVertex(index) {
        const attributes = {};
        for (const name of attributeNames) {
            const attribute = sourceAttributes[name];
            const values = new Array(attribute.itemSize);
            const offset = index * attribute.itemSize;
            for (let i = 0; i < attribute.itemSize; i++) values[i] = attribute.array[offset + i];
            attributes[name] = values;
        }
        const p = attributes.position;
        point.set(p[0], p[1], p[2]).applyMatrix4(matrixToLeg);
        return { attributes, y: point.y };
    }

    function appendPolygon(polygon) {
        if (polygon.length < 3) return;
        for (let i = 1; i < polygon.length - 1; i++) {
            for (const vertex of [polygon[0], polygon[i], polygon[i + 1]]) {
                for (const name of attributeNames) result[name].push(...vertex.attributes[name]);
                const upper = smooth01((vertex.y - (kneeY - blendHalf)) / (2 * blendHalf));
                result.skinIndex.push(0, 1, 0, 0);
                result.skinWeight.push(upper, 1 - upper, 0, 0);
            }
        }
    }

    for (const group of sourceGroups) {
        const start = Math.max(group.start, drawStart);
        const end = Math.min(sourceCount, group.start + group.count, drawEnd);
        const resultStart = result.position.length / position.itemSize;
        for (let i = start; i + 2 < end; i += 3) {
            const triangle = [0, 1, 2].map(offset => readVertex(sourceIndex ? sourceIndex.getX(i + offset) : i + offset));
            appendPolygon(clipPolygonByY(triangle, kneeY + blendHalf, true));
            const middle = clipPolygonByY(triangle, kneeY + blendHalf, false);
            appendPolygon(clipPolygonByY(middle, kneeY - blendHalf, true));
            appendPolygon(clipPolygonByY(triangle, kneeY - blendHalf, false));
        }
        const resultCount = result.position.length / position.itemSize - resultStart;
        if (geometry.groups.length && resultCount > 0) {
            resultGroups.push({ start: resultStart, count: resultCount, materialIndex: group.materialIndex });
        }
    }

    if (!result.position.length) return false;
    geometry.setIndex(null);
    for (const name of attributeNames) {
        const source = sourceAttributes[name];
        const values = result[name];
        const attribute = new THREE.BufferAttribute(new source.array.constructor(values), source.itemSize, source.normalized);
        attribute.name = source.name;
        attribute.setUsage(source.usage);
        attribute.gpuType = source.gpuType;
        geometry.setAttribute(name, attribute);
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(result.skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(result.skinWeight, 4));
    geometry.clearGroups();
    for (const group of resultGroups) geometry.addGroup(group.start, group.count, group.materialIndex);
    geometry.setDrawRange(0, result.position.length / position.itemSize);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return true;
}

function expandSkinnedBounds(THREE, skinned, knee) {
    const position = skinned.geometry.getAttribute('position');
    const skinWeight = skinned.geometry.getAttribute('skinWeight');
    const kneeLocal = new THREE.Vector3()
        .setFromMatrixPosition(knee.matrixWorld)
        .applyMatrix4(new THREE.Matrix4().copy(skinned.matrixWorld).invert());
    const vertex = new THREE.Vector3();
    let maximumKneeRadius = 0;
    for (let i = 0; i < position.count; i++) {
        if (skinWeight.getY(i) <= 0) continue;
        vertex.fromBufferAttribute(position, i);
        maximumKneeRadius = Math.max(maximumKneeRadius, vertex.distanceTo(kneeLocal));
    }

    // O culling do Three.js não recalcula limites de SkinnedMesh quando os ossos
    // mudam. Margem de 2r cobre a rotação máxima de cada vértice no joelho.
    const deformationMargin = maximumKneeRadius * 2;
    skinned.computeBoundingBox();
    skinned.computeBoundingSphere();
    skinned.boundingBox.expandByScalar(deformationMargin);
    skinned.boundingSphere.radius += deformationMargin;
}

function replaceWithSkinnedMesh(THREE, mesh, skeleton, knee) {
    const parent = mesh.parent;
    if (!parent) return null;
    const index = parent.children.indexOf(mesh);
    if (index < 0) return null;
    const skinned = new THREE.SkinnedMesh(mesh.geometry, mesh.material);
    // SkinnedMesh.copy espera outra SkinnedMesh; usamos a cópia base de Mesh
    // para preservar os atributos do objeto comum antes de vincular o rig.
    THREE.Mesh.prototype.copy.call(skinned, mesh, false);
    parent.children[index] = skinned;
    skinned.parent = parent;
    while (mesh.children.length) skinned.add(mesh.children[0]);
    mesh.parent = null;
    skinned.updateMatrixWorld(true);
    skinned.bind(skeleton, skinned.matrixWorld);
    expandSkinnedBounds(THREE, skinned, knee);
    return skinned;
}

function bindLegMeshes(THREE, model, leg, knee) {
    if (!THREE?.Skeleton || !THREE?.SkinnedMesh || !THREE?.Vector3 || !leg || !knee) return null;
    model.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton([leg, knee]);
    skeleton.calculateInverses();
    skeleton.update();
    const legInverse = new THREE.Matrix4().copy(leg.matrixWorld).invert();
    const kneeY = knee.position.y;
    const blendHalf = Math.abs(kneeY) * (KNEE_SKIN_BLEND_HALF_UNITS / 6);
    const meshes = [];
    leg.traverse(part => { if (part.isMesh && !part.isSkinnedMesh) meshes.push(part); });

    for (const mesh of meshes) {
        if (mesh.geometry?.morphAttributes && Object.keys(mesh.geometry.morphAttributes).length) continue;
        mesh.updateWorldMatrix(true, false);
        const matrixToLeg = new THREE.Matrix4().copy(legInverse).multiply(mesh.matrixWorld);
        if (!addKneeSkinAttributes(THREE, mesh.geometry, matrixToLeg, kneeY, blendHalf)) continue;
        replaceWithSkinnedMesh(THREE, mesh, skeleton, knee);
    }
    return skeleton;
}

/** Liga os nomes canônicos aos mesmos Object3D usados pelo jogo. */
export function createPlayerSkeleton(playerModel, locomotionRig = null) {
    const joints = {
        root: playerModel.root,
        torso: playerModel.torso ?? null,
        head: playerModel.head ?? null,
        // Pescoço e cabeça reutilizam o pivô real já posicionado na base da cabeça.
        neck: playerModel.neck ?? playerModel.head ?? null,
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
    if (joints.neck && joints.neck === joints.head && rest.head) rest.neck = rest.head;

    const skeleton = {
        joints,
        rest,
        jointNames,
        locomotionRig,
        legLengths: {
            upper: locomotionRig?.upperLegLength ?? 0,
            lower: locomotionRig?.lowerLegLength ?? 0,
        },
        skin: null,
    };
    if (locomotionRig?.THREE && joints.leftKnee && joints.rightKnee) {
        skeleton.skin = [
            bindLegMeshes(locomotionRig.THREE, playerModel, joints.leftHip, joints.leftKnee),
            bindLegMeshes(locomotionRig.THREE, playerModel, joints.rightHip, joints.rightKnee),
        ];
    }
    return skeleton;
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
    if (skeleton.locomotionRig?.lifts) {
        skeleton.locomotionRig.lifts[0] = 0;
        skeleton.locomotionRig.lifts[1] = 0;
    }
}

/** Mantém o ponto inferior das pernas apoiado após flexões de quadril/joelho. */
export function compensatePlayerFeet(skeleton, supportWeight = 1) {
    if (!skeleton?.joints || !skeleton?.rest) return;
    const rig = skeleton.locomotionRig;
    const weight = clamp01(supportWeight);
    const upper = skeleton.legLengths?.upper ?? 0;
    const lower = skeleton.legLengths?.lower ?? 0;
    const hips = [skeleton.joints.leftHip, skeleton.joints.rightHip];
    const knees = [skeleton.joints.leftKnee, skeleton.joints.rightKnee];
    const names = ['leftHip', 'rightHip'];

    for (let i = 0; i < 2; i++) {
        const hip = hips[i];
        const rest = skeleton.rest[names[i]];
        if (!hip || !rest) continue;
        const kneePitch = knees[i]?.rotation.x ?? 0;
        const lift = Number.isFinite(rig?.lifts?.[i]) ? rig.lifts[i] : 0;
        const correction = upper * (Math.cos(hip.rotation.x) - 1)
            + lower * (Math.cos(hip.rotation.x + kneePitch) - 1);
        hip.position.y = rest.py + lift + weight * correction;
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
        if (!jointPose && !(name === 'head' && pose.neck && joints.neck === joint)) continue;
        if (!joint || (setMode && !rest?.[name])) continue;
        const restPose = setMode ? rest[name] : null;
        const neckAliasPose = name === 'head' && joints.neck === joint ? pose.neck : null;

        for (let j = 0; j < poseFields.length; j++) {
            const field = poseFields[j];
            let value = jointPose?.[field];
            const neckValue = neckAliasPose?.[field];
            if (Number.isFinite(neckValue)) value = (Number.isFinite(value) ? value : 0) + neckValue;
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
