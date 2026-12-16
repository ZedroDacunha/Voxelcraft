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
 * A origem do nó interno (`mushroomGrip`) é o ponto inferior/médio do caule, não
 * o centro do voxel: a geometria tem x/z = 0 no estipe e a malha é deslocada por
 * `-grip` para que esse ponto fique na palma. O nó externo continua livre para a
 * animação da mão. A inclinação sutil para frente e para dentro mantém o chapéu e
 * o caule visíveis sem entrar na mira.
 */
export const HELD_MUSHROOM_POSE = Object.freeze({
    scale: 0.54,
    rotation: Object.freeze([0.3, 0.55, -0.34]),
    // Altura do caule que fica na palma, em unidades do modelo. O ponto não é
    // mais a base do voxel: fica na parte inferior/média do estipe.
    grip: 0.12,
    // `palm` = posição de enquadramento + R * S * grip. Os decimais preservam
    // a transformação mundial já aprovada enquanto o pivô sobe para o caule.
    palm: Object.freeze([0.062859346187, 0.058361986011, 0.004095780619]),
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
    // A pose é a mesma nas duas cores. Ela mora no nó interno, nunca no nó que a
    // mão anima: o caule é o eixo local (x = z = 0) e `grip` é a altura de pega.
    const { scale, rotation, grip, palm } = pose;
    const euler = new THREE.Euler(rotation[0], rotation[1], rotation[2], 'YXZ');

    return {
        materials,
        /**
         * Um cogumelo novo para a mão. `heldMushroom` é o nó dinâmico anexado à
         * âncora (walk bob, swing e troca de slot podem transformá-lo livremente).
         * `mushroomGrip` é o nó fixo de enquadramento: sua origem é o ponto de
         * pega no estipe e sua posição é a palma. A malha fica abaixo dele com
         * rotação e escala identitárias, deslocada apenas para que esse ponto
         * coincida com a origem do nó de pega. Assim a geometria continua sendo a
         * mesma do mundo e nenhuma atualização de animação apaga a pose.
         */
        build(variant) {
            const index = GLOW_MUSHROOM_VARIANTS[variant] ? variant : 0;
            const group = new THREE.Group();
            group.name = 'heldMushroom';
            group.visible = true;
            group.userData.isMushroomModel = true;
            group.userData.variant = index;

            const gripNode = new THREE.Group();
            gripNode.name = 'mushroomGrip';
            gripNode.position.set(palm[0], palm[1], palm[2]);
            gripNode.rotation.copy(euler);
            gripNode.scale.setScalar(scale);

            const mesh = new THREE.Mesh(assets.geometries.mushroom[index], materials[index]);
            mesh.name = 'mushroomModel';
            // O modelo já tem x/z centrados no estipe; só a altura da pega é
            // subtraída. Não há resíduo de coordenada de bloco (+0,5).
            mesh.position.set(0, -grip, 0);
            mesh.rotation.set(0, 0, 0);
            mesh.scale.set(1, 1, 1);
            gripNode.add(mesh);
            group.add(gripNode);
            return group;
        },
        /**
         * Monta o cogumelo no **mesmo** `heldAnchor` usado pela maçã e pela
         * tocha. A montagem acontece só ao equipar/trocar de slot; o `updateHand`
         * continua sendo o único dono de walk bob, nado, swing e dip. Não há um
         * segundo relógio nem alocação por quadro.
         */
        mount(anchor, variant) {
            const group = this.build(variant);
            anchor.add(group);
            return group;
        },
        /** Só os materiais da mão: a geometria é do mundo e continua dele. */
        dispose() { for (const material of materials) material.dispose(); },
    };
}
