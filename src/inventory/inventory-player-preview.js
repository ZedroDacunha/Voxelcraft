import { createPlayerModel, PLAYER_MODEL_HEIGHT } from '../player/player-model.js';
import { createPlayerArmor } from '../player/player-armor.js';
import { rigLocomotion } from '../player/player-locomotion.js';
import { createPlayerHeldItem, applyThirdPersonHeldArmPose } from '../player/player-held-item.js';

export const INVENTORY_PLAYER_INITIAL_ANGLE = -0.55;

/** Renderiza uma vez no contexto do jogo, sem criar um segundo WebGLRenderer. */
export function renderInventoryPlayer({ THREE, renderer, canvas, angle = INVENTORY_PLAYER_INITIAL_ANGLE, armor = [], heldItem = null }) {
    const width = 144, height = 192;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D indisponível para o personagem');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6c6c60, 2));
    const light = new THREE.DirectionalLight(0xffffff, 1.4);
    light.position.set(3, 5, 4);
    scene.add(light);
    const model = createPlayerModel(THREE);
    if (heldItem?.id && heldItem?.mesh) {
        const held = createPlayerHeldItem(THREE, model.rightArm);
        const rig = rigLocomotion(THREE, model);
        held.update(heldItem.id, heldItem.mesh, heldItem.flame ?? null, Boolean(heldItem.isSprite), Boolean(heldItem.isTool));
        applyThirdPersonHeldArmPose(model, rig, true);
    }
    const equipment = createPlayerArmor(THREE, model, PLAYER_MODEL_HEIGHT/32);
    equipment.setEquipment(armor);
    scene.add(model.root);
    model.root.rotation.y = Number.isFinite(angle) ? angle : INVENTORY_PLAYER_INITIAL_ANGLE;
    const camera = new THREE.PerspectiveCamera(25.5, width / height, 0.1, 10);
    camera.position.set(0, 1.15, 5);
    camera.lookAt(0, 0.9, 0);
    const target = new THREE.WebGLRenderTarget(width, height);
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const previous = renderer.getRenderTarget();
    try {
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(scene, camera);
        const pixels = new Uint8Array(width * height * 4);
        renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
        canvas.width = width;
        canvas.height = height;
        const image = context.createImageData(width, height);
        // WebGL lê de baixo para cima; canvas escreve de cima para baixo.
        for (let y = 0; y < height; y++) {
            const start = (height - 1 - y) * width * 4;
            image.data.set(pixels.subarray(start, start + width * 4), y * width * 4);
        }
        context.putImageData(image, 0, 0);
    } finally {
        renderer.setRenderTarget(previous);
        target.dispose();
        equipment.dispose();
        model.dispose();
    }
}
