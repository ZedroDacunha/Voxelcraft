// O cogumelo luminoso na mão: o **modelo 3D do mundo**, não o ícone extrudado.
//
// Até aqui o cogumelo seguia o caminho genérico de sprite: o ícone 32×32 virava
// uma placa chata na mão. Agora a mão mostra o mesmo cogumelo que cresce na
// caverna — raiz, haste fibrosa, lamelas e o chapéu em níveis, com as verrugas
// creme do vermelho e os poros ciano do azul — porque **é a mesma geometria**
// (`world.caveFeatureAssets.geometries.mushroom[variante]`, compartilhada com os
// lotes instanciados) e o mesmo atlas.
//
// ## O que é novo aqui
//
// - **Um material por cor**, criado uma vez. É o material do cogumelo do mundo
//   (`createCaveFeatureMaterial`), então o chapéu leva o mesmo brilho próprio —
//   espectro do bloco, ganho calibrado — que o faz legível no escuro; só o
//   `glow` é menor (`HELD_MUSHROOM_GLOW`): na mão o reforço é **sutil**, e mais
//   evidente no azul bioluminescente. A haste não emite nada: reflete o que chega.
// - **A pose**: a haste atravessa a palma e o chapéu fica à vista, inclinado para
//   longe da mira (`HELD_MUSHROOM_POSE`).
//
// ## O que não é novo
//
// Nenhuma luz é criada aqui. A luz suave da cor do cogumelo é a `PointLight`
// única de `world-point-lights.js` (`HELD_LIGHTS`), recolorida por
// `updateHeldPointLight` e zerada ao trocar de item. E o `playerLighting.syncHeld`
// continua trocando o material de cada malha da mão por uma **cópia isolada**
// (soma a luz do jogador sem tocar no material compartilhado): é por isso que o
// cogumelo do mundo não é afetado por este.
//
// Sem alocação por quadro: tudo é criado ao equipar (`build`), e o balanço da
// passada, o gesto de usar e a troca de slot vêm da âncora da mão (`heldAnchor`),
// que o jogo já anima.
import { CAVE_MUSHROOM_LIGHT, LIGHT_SPECTRA } from '../../world-catalog.js';
import { GLOW_MUSHROOM_VARIANTS, glowMushroomVariantOfBlock } from '../world/world-cave-features.js';
import { createCaveFeatureMaterial, mushroomGlowGain } from '../world/world-cave-features-render.js';
import { GLOW_MUSHROOM_CAP_TOP } from '../../world-textures.js';

/**
 * Quanto do brilho próprio do mundo o chapéu mantém na mão (0..1), por cor.
 *
 * No mundo o brilho calibrado (`MUSHROOM_GLOW_TARGET`) é a única luz do chapéu no
 * breu. Na mão o jogador também o vê ao sol e perto de tochas, e somar o brilho
 * inteiro à luz da cena estourava os tons mais claros do vermelho. O azul fica
 * mais alto: é o bioluminescente, e o seu espectro é o que menos energia carrega.
 */
export const HELD_MUSHROOM_GLOW = Object.freeze([0.7, 1.0]);

/**
 * Pose na âncora da mão (`heldAnchor`, na palma): `scale` do modelo (1 = o
 * tamanho de uma célula), `rotation` (Euler YXZ, radianos), `grip` a altura da
 * haste, no modelo, que vai para a palma, e `palm` onde a palma está na âncora.
 *
 * A mão mede cerca de 0,2 × 0,22 × 0,11 em volta da âncora e o punho cobriria a
 * haste inteira, então o cogumelo é pego **pela raiz**: a base da haste fica no
 * topo do punho e a coluna sobe livre, à vista, com o chapéu acima dela. A
 * inclinação (de frente e para a direita) afasta o chapéu da mira.
 */
export const HELD_MUSHROOM_POSE = Object.freeze({
    scale: 0.54,
    rotation: Object.freeze([0.3, 0.55, -0.34]),
    grip: 0.0,
    palm: Object.freeze([0.035, 0.0, 0.0]),
});

/** Índice da cor (0 = vermelho, 1 = azul) do item, ou -1 se ele não é um cogumelo luminoso. */
export function heldMushroomVariant(item) {
    return item?.block ? glowMushroomVariantOfBlock(item.block) : -1;
}

/**
 * Os modelos de cogumelo da mão. `assets` é `world.caveFeatureAssets` (a
 * geometria vem de lá, sem cópia) e `atlas` a textura do terreno. `pose` existe
 * para o teste e a ferramenta de enquadramento; o jogo usa `HELD_MUSHROOM_POSE`.
 */
export function createHeldMushrooms(THREE, assets, atlas, pose = HELD_MUSHROOM_POSE) {
    const materials = GLOW_MUSHROOM_VARIANTS.map((variant, index) => {
        const tint = LIGHT_SPECTRA[variant.spectrum];
        const glow = Math.min(1, CAVE_MUSHROOM_LIGHT / 15) * HELD_MUSHROOM_GLOW[index];
        return createCaveFeatureMaterial(THREE, atlas, {
            glow, tint, tintGain: mushroomGlowGain(tint, GLOW_MUSHROOM_CAP_TOP[variant.spectrum]),
        });
    });
    // A pose é a mesma nas duas cores; a conta do deslocamento roda uma vez.
    const { scale, rotation, grip, palm } = pose;
    const euler = new THREE.Euler(rotation[0], rotation[1], rotation[2], 'YXZ');
    const offset = new THREE.Vector3(0, grip * scale, 0).applyEuler(euler);
    const position = new THREE.Vector3(palm[0], palm[1], palm[2]).sub(offset);

    return {
        materials,
        /**
         * Um cogumelo novo para a mão. O `Group` externo fica na identidade — a
         * terceira pessoa e a prévia do inventário o clonam e zeram posição,
         * rotação e escala do item — e a pose mora na malha filha, então o
         * clone sai igual nas três vistas. Geometria e material são compartilhados.
         */
        build(variant) {
            const index = GLOW_MUSHROOM_VARIANTS[variant] ? variant : 0;
            const group = new THREE.Group();
            group.name = 'heldMushroom';
            group.visible = true;
            group.userData.isMushroomModel = true;
            group.userData.variant = index;
            const mesh = new THREE.Mesh(assets.geometries.mushroom[index], materials[index]);
            mesh.name = 'mushroomModel';
            mesh.rotation.copy(euler);
            mesh.scale.setScalar(scale);
            mesh.position.copy(position);
            group.add(mesh);
            return group;
        },
        /** Só os materiais da mão: a geometria é do mundo e continua dele. */
        dispose() { for (const material of materials) material.dispose(); },
    };
}
