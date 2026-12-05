// Coordenada do centro do voxel apontado. Y negativo fica fora do mundo.
export function updateBlockSelection(center, hit) {
    if (hit) center.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    else center.set(0, -2, 0);
}

// Usa os fragmentos da própria superfície, inclusive o recorte alfa das folhas.
// Preserva os efeitos já instalados no material (iluminação e vento).
export function configureBlockSelection(material, center, transformed = false, preserveTint = false) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + (transformed ? '-block-selection-model' : '-block-selection-v2') + (preserveTint?'-tint':'');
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
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSelectionOffset;`).replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
    // Opacidade do branco do destaque reduzida (10%): o bloco selecionado
    // continua marcado, mas o branco fica discreto — menos perceptível,
    // especialmente de noite, onde a superposição fica mais visível.
    if (all(lessThan(abs(vSelectionOffset), vec3(0.5)))) {
        ${preserveTint?'gl_FragColor.rgb *= 1.10;':'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), 0.10);'}
    }`);
    };
}
