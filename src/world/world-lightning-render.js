// Renderização volumétrica do raio 3D (Parte 1.3).
//
// O raio da 1.1 era um `LineSegments` sem espessura, posicionado na câmera e
// girado pelo azimute: um template de céu. Aqui ele vira **geometria sólida no
// espaço do mundo** — prismas 3D com espessura real, ancorados nas coordenadas
// que [[world-lightning-bolt.js]] gerou.
//
// ## Duas camadas
//
// O visual do raio no Minecraft não é uma linha: é um miolo branco-azulado
// cercado por um halo azul. Duas leituras ao mesmo tempo, e é a soma delas que
// faz o feixe parecer *emitir* luz em vez de ser pintado:
//
// | Camada | Largura | Cor | Mistura |
// | --- | --- | --- | --- |
// | Núcleo | 0,16–0,24 bloco | `#f4f9ff` | normal, opaco |
// | Aura | 0,42–0,65 bloco | `#7fb2ff` | aditiva, sem profundidade |
//
// ## Zero alocação
//
// Cada camada é um `InstancedMesh` com capacidade fixa ([[BOLT_MAX_SEGMENTS]]).
// Um raio novo reescreve as matrizes de instância **uma vez**; o laço por quadro
// só mexe no deslocamento do grupo e nas opacidades — números, sem objeto novo.
// Todos os `Vector3`/`Quaternion`/`Matrix4` de trabalho são do módulo.

import { BOLT_MAX_SEGMENTS, BOLT_CORE_MAX_WIDTH, BOLT_CORE_MIN_WIDTH, BOLT_GLOW_MAX_WIDTH, BOLT_GLOW_MIN_WIDTH } from './world-lightning-bolt.js';

/** Cores das duas camadas (a mesma referência do guia). */
export const BOLT_CORE_COLOR = 0xf4f9ff;
export const BOLT_GLOW_COLOR = 0x7fb2ff;

/** Opacidade base de cada camada no pulso aceso. */
export const BOLT_CORE_OPACITY = 1;
export const BOLT_GLOW_OPACITY = 0.62;

/**
 * Quantas instâncias cada camada carrega.
 *
 * O mesmo número do buffer de geometria: 18 segmentos. Um cilindro de 4 lados
 * (um prisma quadrado, que é o "voxelizado" que o estilo pede) com 18 instâncias
 * é barato o bastante para nunca precisar mexer no pool.
 */
export const BOLT_INSTANCE_CAPACITY = BOLT_MAX_SEGMENTS;

function makeLayer(THREE, color, opacity, radius, additive) {
    // Cilindro de 4 lados, altura 1, centrado na origem e alinhado em Y: girar
    // e escalar uma instância vira "colocar um prisma entre dois pontos".
    //
    // O raio é **0,5** — a geometria é a unidade, com diâmetro 1. A espessura
    // real (em blocos) entra inteira pela escala da instância. Antes de 1.3.1 o
    // raio vinha de `radius` e a instância escalava por `width` de novo, então a
    // largura final era `width²`: o núcleo de 0,24 bloco saía com 0,057 (quatro
    // vezes mais fino que o pedido) e o feixe quase sumia no mapa.
    const geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 4, 1, true);
    // Guardado para o teste conferir a unidade sem repetir a conta.
    geometry.userData.baseRadius = 0.5;
    const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        // A aura **não escreve profundidade**: ela é luz, e uma camada de luz
        // que tapa o que está atrás deixa de parecer luz. O núcleo escreve, para
        // o raio ainda ocluir o que passa por trás.
        depthWrite: !additive,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        fog: true,
        toneMapped: false,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, BOLT_INSTANCE_CAPACITY);
    // O raio nasce de um ponto e sobe 80 blocos: a esfera de recorte padrão o
    // faria sumir no quadro em que o centro sai da tela.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    return { mesh, material, geometry, radius };
}

/**
 * Cria o renderizador do raio. `scene` é a cena **do mundo** — nunca a câmera.
 *
 * Devolve `{ group, setBolt, update, clear, dispose }`. O `group` fica em
 * `(0, 0, 0)` e as instâncias carregam as coordenadas absolutas: ao caminhar, o
 * raio não vem junto.
 */
export function createLightningRenderer({ THREE, scene }) {
    const group = new THREE.Group();
    // Sem transformação própria: as matrizes das instâncias já estão em
    // coordenadas de mundo. O grupo existe para o deslocamento do pulso, que é
    // o único movimento que ele tem.
    group.matrixAutoUpdate = true;
    scene.add(group);

    const core = makeLayer(THREE, BOLT_CORE_COLOR, BOLT_CORE_OPACITY, BOLT_CORE_MAX_WIDTH * 0.5, false);
    const glow = makeLayer(THREE, BOLT_GLOW_COLOR, BOLT_GLOW_OPACITY, BOLT_GLOW_MAX_WIDTH * 0.5, true);
    group.add(core.mesh, glow.mesh);

    // --- objetos de trabalho, um de cada, nunca recriados -------------------
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const matrix = new THREE.Matrix4();

    let segments = 0;
    let boltBaseY = 0;
    let boltTopY = 0;

    /**
     * Coloca um segmento entre `a` e `b`, com `width` em blocos.
     *
     * O cilindro unitário é girado de Y para a direção do segmento e escalado:
     * XZ pela espessura, Y pelo comprimento. É a conta clássica de "prisma entre
     * dois pontos", feita com objetos do módulo.
     */
    function placeInstance(mesh, index, ax, ay, az, bx, by, bz, width) {
        a.set(ax, ay, az);
        b.set(bx, by, bz);
        direction.subVectors(b, a);
        const length = direction.length();
        if (length < 1e-4) {
            // Segmento degenerado: escala zero em vez de `NaN` na matriz, que
            // contaminaria a instância e poderia fazer o triângulo sumir.
            scale.set(0, 0, 0);
            mid.copy(a);
            quaternion.identity();
        } else {
            mid.addVectors(a, b).multiplyScalar(0.5);
            quaternion.setFromUnitVectors(up, direction.divideScalar(length));
            scale.set(width, length, width);
        }
        matrix.compose(mid, quaternion, scale);
        mesh.setMatrixAt(index, matrix);
    }

    /**
     * Troca o raio desenhado. Chamado **uma vez por relâmpago**.
     *
     * `bolt` é o objeto de [[world-lightning-bolt.js]] › `buildBoltGeometry`.
     * A espessura de cada camada interpola entre a faixa mínima e a máxima pela
     * `width` do segmento — o topo do raio é mais fino que a base, nas duas
     * camadas ao mesmo tempo.
     */
    function setBolt(bolt, pulse) {
        if (!bolt || !bolt.count) {
            clear();
            return false;
        }
        segments = Math.min(bolt.count, BOLT_INSTANCE_CAPACITY);
        boltBaseY = bolt.baseY;
        boltTopY = bolt.topY;
        for (let i = 0; i < segments; i++) {
            const w = Math.max(0, Math.min(1, bolt.width[i]));
            // `w` é 1 na base e cai para cima: largura (mini + (maxi-mini)·w).
            const coreWidth = BOLT_CORE_MIN_WIDTH + (BOLT_CORE_MAX_WIDTH - BOLT_CORE_MIN_WIDTH) * w;
            const glowWidth = BOLT_GLOW_MIN_WIDTH + (BOLT_GLOW_MAX_WIDTH - BOLT_GLOW_MIN_WIDTH) * w;
            placeInstance(core.mesh, i, bolt.ax[i], bolt.ay[i], bolt.az[i], bolt.bx[i], bolt.by[i], bolt.bz[i], coreWidth);
            placeInstance(glow.mesh, i, bolt.ax[i], bolt.ay[i], bolt.az[i], bolt.bx[i], bolt.by[i], bolt.bz[i], glowWidth);
        }
        core.mesh.count = segments;
        glow.mesh.count = segments;
        core.mesh.instanceMatrix.needsUpdate = true;
        glow.mesh.instanceMatrix.needsUpdate = true;
        if (pulse) group.position.set(0, 0, 0);
        return true;
    }

    /**
     * Passo por quadro. `visible` liga/desliga; `shift` é o deslocamento lateral
     * do pulso (blocos); `intensity` modula a opacidade (0..1).
     */
    function update(visible, shift = 0, intensity = 1) {
        const on = visible === true && segments > 0;
        core.mesh.visible = on;
        glow.mesh.visible = on;
        if (!on) return;
        // O deslocamento é do grupo inteiro: mover uma matriz por raio em vez de
        // reescrever 18 por quadro.
        group.position.set(shift, 0, shift * 0.35);
        const level = Math.max(0, Math.min(1, intensity));
        core.material.opacity = BOLT_CORE_OPACITY * level;
        glow.material.opacity = BOLT_GLOW_OPACITY * level;
    }

    function clear() {
        segments = 0;
        core.mesh.count = 0;
        glow.mesh.count = 0;
        core.mesh.visible = false;
        glow.mesh.visible = false;
        group.position.set(0, 0, 0);
    }

    function dispose() {
        group.remove(core.mesh, glow.mesh);
        scene.remove(group);
        core.geometry.dispose();
        core.material.dispose();
        glow.geometry.dispose();
        glow.material.dispose();
        segments = 0;
    }

    return {
        group,
        setBolt,
        update,
        clear,
        dispose,
        get segments() { return segments; },
        get baseY() { return boltBaseY; },
        get topY() { return boltTopY; },
        get coreMesh() { return core.mesh; },
        get glowMesh() { return glow.mesh; },
    };
}
