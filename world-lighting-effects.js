import { clamp01, smoothstep } from './world-math.js';

// Temperatura em RGB linear (núcleo #ffcf87, meio #f2994a, borda #a85520).
// A curva usa o nível interpolado, sem alterar propagação, malhas ou draw calls.
export const WARM_LIGHT_GLSL = `
vec3 voxelWarmLight(float level) {
    float t = clamp(level, 0.0, 1.0);
    vec3 amber = mix(vec3(0.392, 0.091, 0.014), vec3(0.888, 0.319, 0.068), smoothstep(0.0, 0.5, t));
    vec3 tint = mix(amber, vec3(1.0, 0.624, 0.242), smoothstep(0.5, 1.0, t));
    return tint * (t * (0.72 + 0.28 * t));
}
`;

/** Peso do emissivo quente nos materiais de objeto — o mesmo `0.86` que o GLSL
 * acima aplica em `totalEmissiveRadiance += albedo * (0.86 * voxelWarmLight(...))`. */
export const WARM_LIGHT_WEIGHT = 0.86;

/**
 * `voxelWarmLight` em JavaScript, termo a termo: a tradução exata da curva
 * GLSL acima (mesmos três marcos de cor, mesmos `smoothstep`, mesmo ganho
 * `t * (0.72 + 0.28t)`), para quem precisa da temperatura quente **sem shader**
 * — as partículas de quebra e as lascas de batida
 * ([[world-particle-lighting.js]]) compõem a própria cor em JS.
 *
 * Escreve em `out` (`{ r, g, b }` em RGB linear) e o devolve: nenhuma alocação
 * por chamada, como o resto do módulo — nem quando o chamador omite o `out`.
 */
const warmOutScratch = { r: 0, g: 0, b: 0 };

export function warmLightRGB(level, out = warmOutScratch) {
    const t = clamp01(Number.isFinite(level) ? level : 0);
    const low = smoothstep(0, 0.5, t);
    const high = smoothstep(0.5, 1, t);
    const gain = t * (0.72 + 0.28 * t);
    out.r = ((0.392 + (0.888 - 0.392) * low) + (1.0 - (0.392 + (0.888 - 0.392) * low)) * high) * gain;
    out.g = ((0.091 + (0.319 - 0.091) * low) + (0.624 - (0.091 + (0.319 - 0.091) * low)) * high) * gain;
    out.b = ((0.014 + (0.068 - 0.014) * low) + (0.242 - (0.014 + (0.068 - 0.014) * low)) * high) * gain;
    return out;
}

/** Coeficientes do tremor de chama do terreno (`configureTorchFlicker`): o GLSL
 * multiplica a influência por `1 + 0.035·sin(t·8.7) + 0.02·sin(t·13.1 + 1.2)`.
 * Exportados para a mesma oscilação existir em JS sem virar uma segunda verdade
 * — [[tests/break-particles-lighting.test.mjs]] amarra os dois lados. */
export const TORCH_FLICKER = Object.freeze({ a: 0.035, wa: 8.7, b: 0.02, wb: 13.1, phase: 1.2 });

/** Envelope do tremor das tochas colocadas, no instante `time` (segundos). */
export function torchFlickerAt(time) {
    const t = Number.isFinite(time) ? time : 0;
    return 1 + TORCH_FLICKER.a * Math.sin(t * TORCH_FLICKER.wa) + TORCH_FLICKER.b * Math.sin(t * TORCH_FLICKER.wb + TORCH_FLICKER.phase);
}

/** Composição comum a jogador, criaturas e drops. Não altera cor/textura
 * original nem emissive da chama. Uniforme estável: nenhuma recompilação
 * ao alternar tocha, armadura ou intensidade da luz. */
export function configureVoxelObjectLighting(material, uniform, source = material) {
    const key=source.customProgramCacheKey();
    // Materiais derivados do terreno não têm os atributos de chunk em
    // criaturas/itens. Evita declarar duas vezes voxelWarmLight.
    const fromTerrain=key.startsWith('voxel-terrain-daylight')||key.startsWith('voxel-torch-flicker');
    const original=fromTerrain ? null : source.onBeforeCompile;
    material.onBeforeCompile=function(shader,renderer){
        original?.call(this,shader,renderer);
        shader.uniforms.uVoxelObjectLight=uniform;
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
            '#include <common>\nuniform vec2 uVoxelObjectLight;\n'+WARM_LIGHT_GLSL)
            .replace('#include <color_fragment>',
            '#include <color_fragment>\nvec3 voxelObjectAlbedo=diffuseColor.rgb;\ndiffuseColor.rgb *= uVoxelObjectLight.x;');
        if(material.isMeshBasicMaterial){
            shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
                'outgoingLight += voxelObjectAlbedo * (0.86 * voxelWarmLight(uVoxelObjectLight.y));\n#include <opaque_fragment>');
        }else{
            shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
                '#include <emissivemap_fragment>\ntotalEmissiveRadiance += voxelObjectAlbedo * (0.86 * voxelWarmLight(uVoxelObjectLight.y));');
        }
    };
    material.customProgramCacheKey=()=>key+'-voxel-object-light-v2';
}
export function voxelObjectMaterial(material) {
    return material && (material.isMeshLambertMaterial || material.isMeshStandardMaterial ||
        material.isMeshPhongMaterial || material.isMeshBasicMaterial);
}
/** Texture identity is not a shader define. Only actual map variant changes
 * require invalidation (presence, channel or video decode). */
export function syncVoxelMaterialMap(copy,source){
    const before=copy.map,next=source.map;
    if(before===next)return;
    const changed=Boolean(before)!==Boolean(next)||before?.channel!==next?.channel||
        Boolean(before?.isVideoTexture)!==Boolean(next?.isVideoTexture)||
        (next?.isVideoTexture&&before?.colorSpace!==next.colorSpace);
    copy.map=next;
    if(changed)copy.needsUpdate=true;
}
export function setVoxelObjectLight(uniform, light) {
    uniform.value.set(0.20+0.80*light.sky,Math.min(1,Math.max(0,light.block)));
}
export function configureTorchFlicker(material, skyUniforms) {
    material.onBeforeCompile = shader => {
        shader.uniforms.uTorchTime = { value: 0 };
        shader.vertexShader = shader.vertexShader.replace(
            '#include <common>',
            '#include <common>\nuniform float uTorchTime;\nattribute float torchInfluence;\nattribute float furnaceFlame;\nvarying float vTorchInfluence;\nvarying float vFurnaceFlame;'
        );
        shader.vertexShader = shader.vertexShader.replace(
            '#include <color_vertex>',
            '#include <color_vertex>\nvTorchInfluence = torchInfluence;\nvFurnaceFlame = furnaceFlame;'
        );
        if (skyUniforms) {
            shader.uniforms.uTerrainDay = skyUniforms.daylight;
            shader.uniforms.uTerrainSun = skyUniforms.lightDirection;
            shader.vertexShader = shader.vertexShader.replace('#include <common>',
                '#include <common>\nuniform float uTerrainDay;\nuniform vec3 uTerrainSun;');
            // O verde da cor de vértice guarda a luminosidade antes do tom quente da tocha.
            // As malhas de chunk estão alinhadas com os eixos do mundo.
            shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
                float exposure = smoothstep(0.18, 0.80, color.g) * (1.0 - torchInfluence);
                float sunFacing = clamp(dot(normal, uTerrainSun), 0.0, 1.0);
                vec3 tint = mix(vec3(-0.045, 0.0, 0.095), vec3(0.095, 0.028, -0.045), sunFacing);
                vColor.rgb *= 1.0 + tint * (uTerrainDay * exposure * (1.0 - furnaceFlame));`);
        }
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <common>',
            '#include <common>\nuniform float uTorchTime;\nvarying float vTorchInfluence;\nvarying float vFurnaceFlame;\n'+WARM_LIGHT_GLSL
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\nfloat torchFlicker = 1.0 + vTorchInfluence * (0.035 * sin(uTorchTime * 8.7) + 0.02 * sin(uTorchTime * 13.1 + 1.2));\nfloat fireMask = smoothstep(0.16, 0.48, voxelTorchAlbedo.r - voxelTorchAlbedo.b);\nfloat firePulse = 0.91 + 0.13 * sin(uTorchTime * 10.0 + vMapUv.y * 47.0 + vMapUv.x * 11.0);\ndiffuseColor.rgb *= 1.0 + vFurnaceFlame * fireMask * (firePulse - 1.0);'
        );
        // Lambert: emissão da textura em luz linear, independente do sol/lua.
        // O canal já incorpora AO; captura a cor do atlas antes da cor de céu.
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
            'vec3 voxelTorchAlbedo = diffuseColor.rgb;\n#include <color_fragment>');
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\n totalEmissiveRadiance += voxelTorchAlbedo * (0.86 * voxelWarmLight(vTorchInfluence * torchFlicker));\n totalEmissiveRadiance += voxelTorchAlbedo * (0.48 * vFurnaceFlame * fireMask * firePulse);');
        material.userData.torchFlickerShader = shader;
    };
    material.customProgramCacheKey = () => skyUniforms ? 'voxel-terrain-daylight-v4-warm' : 'voxel-torch-flicker-v8-warm';
}

export function configureTorchFlameAnimation(material) {
    material.onBeforeCompile = shader => {
        shader.uniforms.uFlameTime = { value: 0 };
        shader.vertexShader = shader.vertexShader.replace(
            '#include <common>',
            '#include <common>\nuniform float uFlameTime;\nattribute float flamePhase;'
        );
        shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nfloat flameTip = uv.y * uv.y;\ntransformed.x += flameTip * (0.018 * sin(uFlameTime * 7.0 + flamePhase + position.x * 9.0 + position.z * 6.0));\ntransformed.z += flameTip * (0.012 * sin(uFlameTime * 5.3 + flamePhase * 1.37 + position.x * 5.0 + position.z * 8.0));'
        );
        material.userData.flameAnimationShader = shader;
    };
    material.customProgramCacheKey = () => 'voxel-torch-flame-animation-v1';
}

export function updateWorldLightingEffects(flameMaterial, flickerMaterials, time) {
    if (flameMaterial) {
        const flamePulse = 0.95 + 0.05 * Math.sin(time * 9.4);
        flameMaterial.color.setRGB(flamePulse, flamePulse * 0.96, flamePulse * 0.9);
        const flameShader = flameMaterial.userData.flameAnimationShader;
        if (flameShader) flameShader.uniforms.uFlameTime.value = time;
    }
    for (const material of flickerMaterials) {
        const shader = material.userData.torchFlickerShader;
        if (shader) shader.uniforms.uTorchTime.value = time;
    }
}
