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
 * Curva quente **tingida** pela matiz do cogumelo — o mesmo termo do shader com
 * a cor da fonte no lugar do âmbar.
 *
 * `warm` é o vetor de `voxelWarmLight(level)` (âmbar âmbar-dourado na
 * intensidade certa), `hue` a matiz 0..1 interpolada do vértice e `strength`
 * quanto dela misturar (0 = âmbar puro, 1 = matiz pura). O resultado é
 * reescalado para o pico do âmbar: trocar a cor **não** troca a intensidade —
 * o vermelho e o azul nascem com a mesma luminância que a tocha daria naquele
 * nível, sem estourar a cena e sem apagar o chapéu.
 *
 * A normalização pelo pico é também o que impede o branco: vermelho + azul no
 * mesmo vértice dá uma matiz magenta, não a soma dos três canais.
 *
 * ## Dois canais, não um: a chama cintila, o cogumelo não
 *
 * `voxelTerrainEmission` recebe a curva **com** o tremor (o canal quente) e a
 * curva **sem** ele (a base do canal frio). A matiz da bioluminescência é
 * aplicada na versão estável: a tocha pulsa, o cogumelo brilha constante. Antes
 * as duas coisas vinham no mesmo vetor e a parede do cogumelo cintilava junto
 * com a chama ao lado.
 *
 * A **força** não viaja como atributo: ela é a saturação da própria matiz
 * (`(pico - mínimo) / pico`). Uma célula quente chega com `[1,1,1]` e força 0,
 * uma de cogumelo com `[1,0.22,0.18]` e força 0.82 — o mesmo número que o
 * mesher calculava, sem gastar o quarto componente. Isso importa: o programa do
 * terreno já usava **oito** atributos de vértice, o limite mínimo do WebGL1, e
 * um nono derrubava a compilação no SwiftShader do CI (tela preta em todos os
 * testes de pixel).
 */
export const HUE_LIGHT_GLSL = `
float voxelHueStrengthOf(vec3 hue) {
    float peak = max(max(hue.r, hue.g), hue.b);
    float floorValue = min(min(hue.r, hue.g), hue.b);
    return peak > 0.0001 ? (peak - floorValue) / peak : 0.0;
}

// Emissao do terreno em DOIS canais independentes - cor e intensidade:
//
//   cor       - a matiz da amostra: ambar (chama) misturada com a do cogumelo
//               na forca strength (a saturacao do vLightHue);
//   intensidade - a do canal ESTAVEL (sem tremor), acrescida do excesso do canal
//               quente proporcional a quanto da amostra ainda e' chama (1-s).
//
// A parte colorida nao tem tremor nenhum; a parte de chama tem o tremor INTEIRO.
// Uma amostra so de cogumelo (s = 1) brilha constante, mesmo com uma tocha
// encostada; uma so de tocha (s = 0) reproduz o caminho quente exatamente; e uma
// parede meio a meio cintila metade do que a chama cintila - que e' o que se ve'
// de uma parede meio iluminada por chama, meio por cogumelo.
// Anti-banda (MELHORIA-20261127-antibandas-de-luz): a luz de bloco tem 16
// niveis inteiros, entao a transicao entre dois deles e' um degrau visivel na
// face. O ruido e' um hash da POSICAO DA TELA (por pixel, nao por vertice),
// amplitude de meio nivel (1/16 / 2), aplicado SO no canal quente: a
// bioluminescencia e' estavel por definicao e nao pode tremelicar.
//
// O hash nao e' simetrico em (0,1): a media medida em 512x512 e' 0,4995, nao
// 0,5. O termo constante tira essa media, senao o caminho quente ganhava um vies
// de brilho de graca e o "byte a byte" da tocha deixava de valer.
float voxelLightDither(vec2 fragCoord) {
    float n = fract(sin(dot(fragCoord, vec2(12.9898, 78.233))) * 43758.5453);
    return (n - 0.4995) * 0.0625;
}

vec3 voxelTerrainEmission(vec3 warm, vec3 steady, vec3 hue, float strength) {
    float s = clamp(strength, 0.0, 1.0);
    float peak = max(max(hue.r, hue.g), hue.b);
    vec3 hueTint = peak > 0.0001 ? hue / peak : vec3(1.0);
    float warmPeak = max(max(warm.r, warm.g), warm.b);
    float steadyPeak = max(max(steady.r, steady.g), steady.b);
    vec3 flameTint = warmPeak > 0.0001 ? warm / warmPeak : vec3(1.0);
    vec3 tint = mix(flameTint, hueTint, s);
    // Intensidade: a base estavel mais o excedente do tremor, na fatia de chama.
    float magnitude = steadyPeak + (warmPeak - steadyPeak) * (1.0 - s);
    return tint * magnitude;
}
`;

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
    const fromTerrain=key.startsWith('voxel-terrain-daylight')||key.startsWith('voxel-torch-flicker');
    const original=fromTerrain ? null : source.onBeforeCompile;
    material.onBeforeCompile=function(shader,renderer){
        original?.call(this,shader,renderer);
        shader.uniforms.uVoxelObjectLight=uniform;
        shader.uniforms.uVoxelObjectHue={value:uniform.hue};
        // O material de origem pode já ter injetado a curva quente (é o caso do
        // cogumelo: `configureCaveFeatureLighting` e este hook compõem o mesmo
        // shader na cópia da mão). Injetar `WARM_LIGHT_GLSL` duas vezes produzia
        // `function already has a body`, o programa não compilava e o THREE.Mesh
        // simplesmente não aparecia. Materiais que ainda não têm a função seguem
        // recebendo exatamente o mesmo bloco de antes.
        const warmLight = shader.fragmentShader.includes('vec3 voxelWarmLight(float level)') ? '' : WARM_LIGHT_GLSL;
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
            '#include <common>\nuniform vec2 uVoxelObjectLight;\nuniform vec4 uVoxelObjectHue;\n'+warmLight)
            .replace('#include <color_fragment>',
            '#include <color_fragment>\nvec3 voxelObjectAlbedo=diffuseColor.rgb;\ndiffuseColor.rgb *= uVoxelObjectLight.x;');
        const emission=`vec3 objectWarm=voxelWarmLight(uVoxelObjectLight.y);\n            float objectPeak=max(max(uVoxelObjectHue.r,uVoxelObjectHue.g),uVoxelObjectHue.b);\n            vec3 objectColored=mix(objectWarm,objectPeak*uVoxelObjectHue.rgb,uVoxelObjectHue.a);`;
        if(material.isMeshBasicMaterial){
            shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
                emission+'\n            outgoingLight += voxelObjectAlbedo * (0.86 * objectColored);\n#include <opaque_fragment>');
        }else{
            shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
                '#include <emissivemap_fragment>\n'+emission+'\n            totalEmissiveRadiance += voxelObjectAlbedo * (0.86 * objectColored);');
        }
    };
    material.customProgramCacheKey=()=>key+'-voxel-object-light-v3-rgb';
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
    const hue=light.hue;
    const strength=Number.isFinite(light.hueStrength)?Math.max(0,Math.min(1,light.hueStrength)):0;
    uniform.hue.set(hue?.[0]??1,hue?.[1]??1,hue?.[2]??1,strength);
}
export function configureTorchFlicker(material, skyUniforms) {
    // A malha do terreno ganha o atributo `lightHue` (matiz da luz artificial,
    // 4 bytes por vértice: RGB 0..1 + força). A cama na mão e as nuvens usam o
    // mesmo material **sem** o atributo — o `defaultAttributeValues` cobre isso
    // com a constante "quente" e uma força zero, então nunca falta buffer.
    material.defaultAttributeValues ??= {};
    // `vec3` e não `vec4`: a força da matiz é a **saturação** do próprio RGB
    // (ver `HUE_LIGHT_GLSL`), então o quarto componente era um atributo inteiro
    // a mais num programa que já tinha oito — o limite mínimo do WebGL1.
    material.defaultAttributeValues.lightHue = [1, 1, 1];
    material.onBeforeCompile = shader => {
        shader.uniforms.uTorchTime = { value: 0 };
        shader.vertexShader = shader.vertexShader.replace(
            '#include <common>',
            '#include <common>\nuniform float uTorchTime;\n// `torchInfluence` é vec2: x = luz da tocha, y = fogo da fornalha. Os dois\n// dividiam atributos separados e o programa do terreno chegava a oito slots —\n// o limite mínimo do WebGL1 — antes de a matiz do cogumelo entrar.\nattribute vec2 torchInfluence;\nattribute vec3 lightHue;\nvarying float vTorchInfluence;\nvarying float vFurnaceFlame;\nvarying vec3 vLightHue;'
        );
        shader.vertexShader = shader.vertexShader.replace(
            '#include <color_vertex>',
            '#include <color_vertex>\nvTorchInfluence = torchInfluence.x;\nvFurnaceFlame = torchInfluence.y;\nvLightHue = lightHue;'
        );
        if (skyUniforms) {
            shader.uniforms.uTerrainDay = skyUniforms.daylight;
            shader.uniforms.uTerrainSun = skyUniforms.lightDirection;
            shader.vertexShader = shader.vertexShader.replace('#include <common>',
                '#include <common>\nuniform float uTerrainDay;\nuniform vec3 uTerrainSun;');
            // O verde da cor de vértice guarda a luminosidade antes do tom quente da tocha.
            // As malhas de chunk estão alinhadas com os eixos do mundo.
            shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
                float exposure = smoothstep(0.18, 0.80, color.g) * (1.0 - torchInfluence.x);
                float sunFacing = clamp(dot(normal, uTerrainSun), 0.0, 1.0);
                vec3 tint = mix(vec3(-0.045, 0.0, 0.095), vec3(0.095, 0.028, -0.045), sunFacing);
                vColor.rgb *= 1.0 + tint * (uTerrainDay * exposure * (1.0 - torchInfluence.y));`);
        }
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <common>',
            '#include <common>\nuniform float uTorchTime;\nvarying float vTorchInfluence;\nvarying float vFurnaceFlame;\nvarying vec3 vLightHue;\n'+WARM_LIGHT_GLSL+HUE_LIGHT_GLSL
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\nfloat torchFlicker = 1.0 + vTorchInfluence * (0.035 * sin(uTorchTime * 8.7) + 0.02 * sin(uTorchTime * 13.1 + 1.2));\nfloat fireMask = smoothstep(0.16, 0.48, voxelTorchAlbedo.r - voxelTorchAlbedo.b);\nfloat firePulse = 0.91 + 0.13 * sin(uTorchTime * 10.0 + vMapUv.y * 47.0 + vMapUv.x * 11.0);\ndiffuseColor.rgb *= 1.0 + vFurnaceFlame * fireMask * (firePulse - 1.0);'
        );
        // Lambert: emissão da textura em luz linear, independente do sol/lua.
        // O canal já incorpora AO; captura a cor do atlas antes da cor de céu.
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
            'vec3 voxelTorchAlbedo = diffuseColor.rgb;\n#include <color_fragment>');
        // Cogumelo vermelho/azul: a **matiz** do vértice entra no lugar da
        // curva âmbar, na força interpolada. `caveHue` (a saturação de
        // `vLightHue`) só é > 0 perto de um cogumelo — o resto do mundo usa o
        // mesmo termo `voxelWarmLight` de sempre, com o termo colorido zero.
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
             // vec3 e nao float: voxelWarmLight devolve a cor ambar inteira, e o
             // GLSL recusa atribuir um vec3 a float — o programa nao compilava e
             // o canvas ficava preto. O ramo neutro do ternario tambem e vec3.
             vec3 caveWarm = voxelWarmLight(vTorchInfluence * torchFlicker);
             vec3 caveSteady = voxelWarmLight(vTorchInfluence);
             float caveHue = voxelHueStrengthOf(vLightHue);
             vec3 caveTint = voxelTerrainEmission(caveWarm, caveSteady, vLightHue, caveHue);
             // Anti-banda: modula a INTENSIDADE (nunca a matiz) e so no canal
             // quente - o cogumelo continua estavel. O dither e' uma FRACAO do
             // nivel (meio nivel de luz); dividir pelo pico converte o que era
             // absoluto em fracao, mas o pico pode ser ZERO (uma face sem tocha
             // nenhuma, onde so o ceu ilumina) — e divisao por zero em GLSL da
             // Inf, que vira NaN e pinta a face de preto. A guarda preserva as
             // faces sem luz artificial, exatamente como antes do dither.

             float cavePeak = max(max(caveSteady.r, caveSteady.g), caveSteady.b);
             if (cavePeak > 0.0001) caveTint *= 1.0 + voxelLightDither(gl_FragCoord.xy) / cavePeak * (1.0 - caveHue);
             totalEmissiveRadiance += voxelTorchAlbedo * (0.86 * caveTint);
             totalEmissiveRadiance += voxelTorchAlbedo * (0.48 * vFurnaceFlame * fireMask * firePulse);`);
        material.userData.torchFlickerShader = shader;
    };
    material.customProgramCacheKey = () => skyUniforms ? 'voxel-terrain-daylight-v6-warm' : 'voxel-torch-flicker-v10-warm';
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
