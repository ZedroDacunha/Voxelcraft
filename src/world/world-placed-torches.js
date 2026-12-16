// A arte e a animação pertencem à tocha da mão. O mundo só instancia a peça e
// escolhe o ponto de apoio. As luzes do cenário continuam no pool de emissores.
import { createHeldTorch, updateHeldTorch } from '../../world-held-torch.js';
import { BLOCKS } from './world-catalog.js';
import { configureBlockSelection } from '../../world-block-selection.js';
import { CHUNK_SIZE } from '../../world-save-settings.js';

// As línguas, brasas e halos são aditivos. Com a mesma textura, podem ser
// desenhados juntos usando os centros, cores e rotações dos sprites originais.
function batchSprites(THREE, sprites) {
    const first = sprites[0];
    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('uv', quad.attributes.uv);
    function attribute(name, size) {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(size * sprites.length), size);
        geometry.setAttribute(name, a.setUsage(THREE.DynamicDrawUsage));
        return a;
    }
    const offset = attribute('torchOffset', 3), shape = attribute('torchShape', 4);
    const tint = attribute('color', 4);
    geometry.instanceCount = sprites.length;
    const material = new THREE.MeshBasicMaterial({
        map: first.material.map, blending: first.material.blending, vertexColors: true,
        transparent: true, depthWrite: false, fog: first.material.fog,
    });
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
            attribute vec3 torchOffset;
            attribute vec4 torchShape;`).replace('#include <project_vertex>', `
            vec4 mvPosition = modelViewMatrix * vec4(torchOffset, 1.0);
            vec2 corner = vec2(position.x, position.y + 0.5 - torchShape.w) * torchShape.xy;
            float c = cos(torchShape.z), s = sin(torchShape.z);
            mvPosition.xy += mat2(c, s, -s, c) * corner * length(modelMatrix[0].xyz);
            gl_Position = projectionMatrix * mvPosition;`);
    };
    const mesh = new THREE.Mesh(geometry, material);
    // A GPU expande o quad em torno dos emissores acima do bastão.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
    function update() {
        for (let i = 0; i < sprites.length; i++) {
            const sp = sprites[i], m = sp.material;
            offset.setXYZ(i, sp.position.x, sp.position.y, sp.position.z);
            shape.setXYZW(i, sp.scale.x, sp.scale.y, m.rotation, sp.center.y);
            tint.setXYZW(i, m.color.r, m.color.g, m.color.b, m.opacity);
        }
        offset.needsUpdate = shape.needsUpdate = tint.needsUpdate = true;
    }
    return { mesh, update };
}

function placedModel(THREE, selectionCenter, selectionGlow) {
    const torch = createHeldTorch(THREE);
    const template = new THREE.Group();
    // O carvão e o cabo têm o mesmo eixo local, ligeiramente fora da origem.
    template.position.set(-torch.coal.position.x, 0, -torch.coal.position.z);
    for (const part of torch.group.children) {
        if (!part.isLight && !part.isSprite) template.add(part.clone());
    }
    if (selectionCenter) {
        const materials = new Set();
        template.traverse(part => { if (part.material) materials.add(part.material); });
        for (const material of materials) configureBlockSelection(material, selectionCenter, true, false, selectionGlow);
    }
    const batches = [torch.fire, torch.embers, torch.glows].map(parts =>
        batchSprites(THREE, parts.map(part => part.sprite)));
    for (const batch of batches) template.add(batch.mesh);

    function instance() {
        const pivot = new THREE.Group();
        pivot.scale.copy(torch.group.scale);
        const body = template.clone();
        pivot.add(body);
        // A fumaça usa transparência normal. Cada puff mantém a ordenação
        // por distância do Three; só a transformação local é compartilhada.
        for (const { sprite } of torch.smoke) {
            const copy = sprite.clone();
            copy.matrixAutoUpdate = false;
            copy.matrix = sprite.matrix;
            body.add(copy);
        }
        return pivot;
    }
    function update(now, dt) {
        updateHeldTorch(torch, now, dt);
        for (const batch of batches) batch.update();
        for (const { sprite } of torch.smoke) sprite.updateMatrix();
    }
    return { instance, update };
}

export function createPlacedTorches(THREE, scene, selectionCenter, selectionGlow) {
    let model, count = 0, previousTime;
    const wallAngle = Math.atan(0.35);
    function remove(chunk) {
        if (!chunk.torchModels) return;
        for (const object of chunk.torchModels.values()) scene.remove(object);
        count -= chunk.torchModels.size;
        chunk.torchModels = null;
    }
    function sync(chunk, cells) {
        if (!cells?.length) { remove(chunk); return; }
        model ??= placedModel(THREE, selectionCenter, selectionGlow);
        const previous = chunk.torchModels;
        const next = new Map();
        for (const [x, y, z, type] of cells) {
            const key = x + (z + y * CHUNK_SIZE) * CHUNK_SIZE;
            let object = previous?.get(key);
            if (object) previous.delete(key);
            else {
                object = model.instance();
                scene.add(object);
                count++;
            }
            const direction = BLOCKS[type].orientation;
            const dx = direction?.[0] ?? 0, dz = direction?.[1] ?? 0;
            object.position.set(chunk.cx * CHUNK_SIZE + x + 0.5 - dx * 0.48,
                y + (direction ? 0.02 : 0), chunk.cz * CHUNK_SIZE + z + 0.5 - dz * 0.48);
            object.rotation.set(dz * wallAngle, 0, -dx * wallAngle);
            next.set(key, object);
        }
        remove(chunk);
        chunk.torchModels = next;
    }
    function update(now) {
        if (count > 0) model.update(now, Math.min(0.05, (now - (previousTime ?? now)) / 1000));
        previousTime = now;
    }
    return { sync, remove, update };
}
