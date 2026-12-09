// Coordenada do centro do voxel apontado. Y negativo fica fora do mundo.
export function updateBlockSelection(center, hit) {
    if (hit) center.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    else center.set(0, -2, 0);
}

// Miolo da face: branco discreto o bastante para textura, cor de vértice e luz do
// bloco continuarem legíveis (faixa de projeto 0,06–0,12).
export const BLOCK_SELECTION_FILL = 0.07;

// Contorno traçado na faixa colada às arestas do voxel (faixa de projeto
// 0,28–0,40): é ele que segura a leitura do alvo no breu da caverna e sobre
// blocos que já nascem claros, onde o miolo sozinho some.
export const BLOCK_SELECTION_EDGE = 0.34;

// Espessura do contorno em fração de bloco: 4% da face, o que dá ~4 px a quatro
// blocos e ~2 px no limite do alcance — fino de perto, visível de longe, sem
// engrossar a caixa nem inflar a geometria do voxel.
export const BLOCK_SELECTION_EDGE_WIDTH = 0.04;

// Teto de arte do GUIA-DE-ARTE §13.2 (245/255) já no espaço de saída: o branco do
// destaque cede lugar ao detalhe em vez de estourar areia no sol, lã branca e vidro.
export const BLOCK_SELECTION_CEILING = 245 / 255;

// Usa os fragmentos da própria superfície, inclusive o recorte alfa das folhas.
// Preserva os efeitos já instalados no material (iluminação e vento).
export function configureBlockSelection(material, center, transformed = false, preserveTint = false) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + (transformed ? '-block-selection-model-v3' : '-block-selection-v3') + (preserveTint?'-tint':'');
    // Literais com casas fixas para o GLSL bater com as constantes exportadas.
    const fill = BLOCK_SELECTION_FILL.toFixed(2), edge = BLOCK_SELECTION_EDGE.toFixed(2);
    const margin = (0.5 - BLOCK_SELECTION_EDGE_WIDTH).toFixed(4);
    const ramp = (BLOCK_SELECTION_EDGE / BLOCK_SELECTION_EDGE_WIDTH).toFixed(4);
    const ceiling = BLOCK_SELECTION_CEILING.toFixed(4);
    // Peso do branco por fragmento. O maior eixo de |offset| é o da normal da face
    // visível (ela mora na divisa da célula); descontá-lo faz o contorno correr só
    // ao longo das arestas, em vez de pintar a face inteira de branco.
    const weightFn = `float blockSelectionWeight(vec3 selOffset, vec3 selColor) {
    vec3 selExcess = max(abs(selOffset) - vec3(${margin}), 0.0);
    float selBand = selExcess.x + selExcess.y + selExcess.z - max(selExcess.x, max(selExcess.y, selExcess.z));
    float selWash = max(${fill}, min(${edge}, selBand * ${ramp}));
    float selBright = max(selColor.r, max(selColor.g, selColor.b));
    return min(selWash, max(0.0, (${ceiling} - selBright) / max(0.0001, 1.0 - selBright)));
}`;
    material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        shader.uniforms.uSelectionCenter = { value: center };
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
uniform vec3 uSelectionCenter;
varying vec3 vSelectionOffset;`).replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
    // A raiz identifica o tufo inteiro, inclusive a ponta deslocada pelo vento.
    vSelectionOffset = modelMatrix[3].xyz - uSelectionCenter + instanceMatrix[3].xyz + vec3(0.0, 0.5, 0.0);
#else
    // Uma face na divisa pertence ao bloco atrás da sua normal.
    vSelectionOffset = (modelMatrix[3].xyz - uSelectionCenter) + ${transformed ? 'mat3(modelMatrix) * (position - normal * 0.0001)' : 'position - normal * 0.0001'};
#endif`);
        // O destaque é um passe no shader do próprio terreno: nada é desenhado por
        // cima, então não há malha, material transparente nem draw call extra.
        const note = preserveTint
            ? '    // Capim e folhagem: só um ganho de brilho, sem branco por cima —\n    // o verde natural do tufo não pode ser lavado pelo destaque.'
            : `    // Branco em ${fill} no miolo da face, subindo a ${edge} só no contorno\n    // das arestas: a textura e a luz do bloco continuam legíveis e o alvo\n    // segue evidente no breu e em blocos quase brancos.`;
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSelectionOffset;${preserveTint ? '' : '\n' + weightFn}`).replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
${note}
    if (all(lessThan(abs(vSelectionOffset), vec3(0.5)))) {
        ${preserveTint?'gl_FragColor.rgb *= 1.10;':'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), blockSelectionWeight(vSelectionOffset, gl_FragColor.rgb));'}
    }`);
    };
}
