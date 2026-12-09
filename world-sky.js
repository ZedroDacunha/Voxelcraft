import { clamp01, smoothstep } from './world-math.js';

/**
 * Direção do sol para uma hora do dia (fração 0..1, onde 0,25 é o meio-dia).
 *
 * Pura de propósito: o menu precisa dela **antes** de desenhar (para abrir com o
 * sol em quadro) e os testes precisam dela sem WebGL. O céu usa a mesma função,
 * então não há duas contas de sol no projeto.
 *
 * O `z = 0.3` fixo é o que dá inclinação à trajetória: sem ele o sol nasceria
 * exatamente a leste, passaria pelo zênite e se poria a oeste, e a luz bateria
 * de frente em tudo ao meio-dia.
 */
export function sunDirectionAt(worldTime, target = { x: 0, y: 0, z: 0 }) {
    const angle = (Number(worldTime) || 0) * Math.PI * 2;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const z = 0.3;
    const length = Math.hypot(x, y, z) || 1;
    target.x = x / length;
    target.y = y / length;
    target.z = z / length;
    return target;
}

// --- Tinta da luz celeste ----------------------------------------------------
// As mesmas cores que o céu e a luz direcional já usam, exportadas para que
// qualquer objeto solto do mundo (partículas de quebra, lascas de batida —
// [[world-particle-lighting.js]]) componha a luz com a **mesma** tinta do céu,
// em vez de inventar uma segunda paleta ou escurecer em cinza chapado.

/** O sol baixo do crepúsculo: `warmLight` do céu e `hemiSkyDusk`. */
export const SKY_SUNSET_HEX = 0xffb070;
/** A luz da lua: `moonLight` do céu. */
export const SKY_MOON_HEX = 0x8fa6ff;

/** Bordas das curvas de dia e crepúsculo — as mesmas do `update` do céu. */
export const SKY_DAY_EDGES = Object.freeze({ low: -0.12, high: 0.28 });
export const SKY_TWILIGHT_EDGES = Object.freeze({ low: 0.025, high: 0.32 });

function srgbToLinear(value) {
    const c = clamp01(value);
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Cor sRGB em RGB linear normalizado pelo canal mais forte: vira **tinta**
 * (matiz pura, sem energia), para a intensidade continuar vindo da curva de
 * luz de quem a aplica. */
function tintFrom(hex) {
    const r = srgbToLinear(((hex >> 16) & 255) / 255);
    const g = srgbToLinear(((hex >> 8) & 255) / 255);
    const b = srgbToLinear((hex & 255) / 255);
    const peak = Math.max(r, g, b) || 1;
    return Object.freeze({ r: r / peak, g: g / peak, b: b / peak });
}

const TINT_WHITE = Object.freeze({ r: 1, g: 1, b: 1 });
const TINT_SUNSET = tintFrom(SKY_SUNSET_HEX);
const TINT_MOON = tintFrom(SKY_MOON_HEX);

/** Quanto da tinta entra: 1 seria o matiz cheio, e o matiz cheio de noite é
 * azul demais para um objeto que precisa continuar lendo como a própria matéria.
 * Metade do caminho entre o branco e a tinta mantém o tom sem virar filtro. */
export const SKY_TINT_SATURATION = 0.55;

/** Tintas da luz celeste: dia neutro, crepúsculo dourado, noite azul-fria. */
export const SKY_LIGHT_TINT_DAY = TINT_WHITE;
export const SKY_LIGHT_TINT_DUSK = Object.freeze({
    r: 1 + (TINT_SUNSET.r - 1) * SKY_TINT_SATURATION,
    g: 1 + (TINT_SUNSET.g - 1) * SKY_TINT_SATURATION,
    b: 1 + (TINT_SUNSET.b - 1) * SKY_TINT_SATURATION,
});
export const SKY_LIGHT_TINT_NIGHT = Object.freeze({
    r: 1 + (TINT_MOON.r - 1) * SKY_TINT_SATURATION,
    g: 1 + (TINT_MOON.g - 1) * SKY_TINT_SATURATION,
    b: 1 + (TINT_MOON.b - 1) * SKY_TINT_SATURATION,
});

/** Fração de dia do céu para a elevação do sol — a mesma curva do `update`. */
export function skyDaylightAt(elevation) {
    return smoothstep(SKY_DAY_EDGES.low, SKY_DAY_EDGES.high, Number(elevation) || 0);
}

/** Quanto o crepúsculo domina: 1 com o sol no horizonte, 0 no zênite/na madrugada. */
export function skyTwilightAt(elevation) {
    return 1 - smoothstep(SKY_TWILIGHT_EDGES.low, SKY_TWILIGHT_EDGES.high, Math.abs(Number(elevation) || 0));
}

/**
 * Tinta da luz celeste para (`day`, `twilight`), escrita em `out` e devolvida:
 * noite → dia, e o crepúsculo puxa para o dourado por cima — a mesma ordem de
 * composição das tintas do céu (`copy(night).lerp(day, day).lerp(dusk, twilight)`).
 * Ao meio-dia devolve exatamente o branco neutro, então o dia de sempre não muda.
 */
export function skyLightTintInto(day, twilight, out = { r: 1, g: 1, b: 1 }) {
    const d = clamp01(Number(day) || 0);
    const t = clamp01(Number(twilight) || 0);
    out.r = (SKY_LIGHT_TINT_NIGHT.r + (SKY_LIGHT_TINT_DAY.r - SKY_LIGHT_TINT_NIGHT.r) * d);
    out.g = (SKY_LIGHT_TINT_NIGHT.g + (SKY_LIGHT_TINT_DAY.g - SKY_LIGHT_TINT_NIGHT.g) * d);
    out.b = (SKY_LIGHT_TINT_NIGHT.b + (SKY_LIGHT_TINT_DAY.b - SKY_LIGHT_TINT_NIGHT.b) * d);
    out.r += (SKY_LIGHT_TINT_DUSK.r - out.r) * t;
    out.g += (SKY_LIGHT_TINT_DUSK.g - out.g) * t;
    out.b += (SKY_LIGHT_TINT_DUSK.b - out.b) * t;
    return out;
}

// Um triângulo na profundidade máxima: o teste de profundidade descarta o céu
// atrás do terreno opaco. A direção depende da câmera que realmente desenha o
// quadro, inclusive em terceira pessoa. Transladar a câmera não move o horizonte.
function createSkyGradient(THREE, uniforms) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        -1, -1, 0, 3, -1, 0, -1, 3, 0,
    ], 3));
    const material = new THREE.ShaderMaterial({
        uniforms,
        depthWrite: false,
        vertexShader: `
            varying vec3 skyRay;
            void main() {
                vec2 scale = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
                skyRay = vec3(position.xy / scale, -1.0) * mat3(viewMatrix);
                gl_Position = vec4(position.xy, 1.0, 1.0);
            }`,
        fragmentShader: `
            uniform vec3 horizon, zenith, sunset, sunDirection;
            uniform float twilight;
            varying vec3 skyRay;
            void main() {
                vec3 ray = normalize(skyRay);
                float height = max(ray.y, 0.0);
                float rise = height / (0.28 + 0.72 * height);
                vec3 sky = mix(horizon, zenith, rise);
                float towardSun = max(dot(ray, sunDirection), 0.0);
                float band = smoothstep(0.0, 0.085, height)
                           * (1.0 - smoothstep(0.10, 0.55, height));
                sky = mix(sky, sunset, twilight * band * towardSun * towardSun);
                gl_FragColor = vec4(sky, 1.0);
                // A gama do Brilho entra antes da conversão de cor, como nos
                // materiais do three — céu e terreno no mesmo expoente.
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
}

export function createWorldSkySystem({
    THREE,
    clamp01,
    smoothstep,
    mulberry32,
    clouds,
    skyColor,
    skyDistance = 250,
    renderDistance,
    chunkSize,
}) {
    const horizonDay = new THREE.Color(skyColor).lerp(new THREE.Color(0xe0eff7), 0.64);
    const horizonNight = new THREE.Color(0x172037);
    const horizonDusk = new THREE.Color(0xc5a1a4);
    const zenithDay = new THREE.Color(0x4388d2);
    const stormDay = new THREE.Color(0x667987);
    const storm = new THREE.Color();
    const zenithDusk = new THREE.Color(0x514d82);
    const nightColor = new THREE.Color(0x070b1c);
    const warmLight = new THREE.Color(SKY_SUNSET_HEX);
    const whiteLight = new THREE.Color(0xffffff);
    const moonLight = new THREE.Color(SKY_MOON_HEX);
    // Tintas do clima: a luz difusa do céu acompanha a cor do próprio céu —
    // dia neutra, crepúsculo quente e noite azul-frio. O dia (1) é exatamente
    // o branco de sempre, então o jogo no meio-dia não muda sem o ciclo.
    const hemiSkyDay = new THREE.Color(0xffffff);
    const hemiGroundDay = new THREE.Color(0x444444);
    const hemiSkyDusk = new THREE.Color(SKY_SUNSET_HEX);
    const hemiGroundDusk = new THREE.Color(0x6a4a35);
    const hemiSkyNight = new THREE.Color(0x2a3d66);
    const hemiGroundNight = new THREE.Color(0x161f33);
    // Mergulhado: a água absorve a luz quente e o horizonte some — a névoa e
    // a luz difusa viram azul profundo, e o fundo da cena acompanha.
    const underwaterSky = new THREE.Color(0x1a4a66);
    const underwaterFog = new THREE.Color(0x0d2e46);
    const hemiSky = new THREE.Color();
    const hemiGround = new THREE.Color();
    const sunDirection = new THREE.Vector3();
    const uniforms = {
        horizon: { value: new THREE.Color() },
        zenith: { value: new THREE.Color() },
        sunset: { value: new THREE.Color(0xffb172) },
        sunDirection: { value: sunDirection },
        twilight: { value: 0 },
    };
    const state = { elevation: 1, day: 1 };
    let gradient = null;
    let sunMesh = null;
    let moonMesh = null;
    let starPoints = null;

    function makeSquareMesh(size, color) {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(size, size),
            new THREE.MeshBasicMaterial({ color, fog: false, depthWrite: false, side: THREE.DoubleSide }),
        );
        mesh.renderOrder = 2;
        mesh.frustumCulled = false;
        return mesh;
    }

    function create(scene) {
        gradient = createSkyGradient(THREE, uniforms);
        scene.add(gradient);
        sunMesh = makeSquareMesh(36, 0xfff2a8);
        moonMesh = makeSquareMesh(26, 0xdfe6f5);
        scene.add(sunMesh, moonMesh);

        const random = mulberry32(4242);
        const positions = new Float32Array(400 * 3);
        for (let i = 0; i < 400; i++) {
            const u = random() * 2 - 1;
            const angle = random() * Math.PI * 2;
            const radius = Math.sqrt(1 - u * u);
            positions[i * 3] = Math.cos(angle) * radius * skyDistance;
            positions[i * 3 + 1] = u * skyDistance;
            positions[i * 3 + 2] = Math.sin(angle) * radius * skyDistance;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        starPoints = new THREE.Points(geometry, new THREE.PointsMaterial({
            color: 0xffffff, size: 2, sizeAttenuation: false, fog: false,
            transparent: true, opacity: 0, depthWrite: false,
        }));
        starPoints.frustumCulled = false;
        scene.add(starPoints);
    }

    function update({ scene, camera, hemiLight, sunLight, handAmbient = null, worldTime,
        fogNear = null, fogFar = null, underwater = false, rainIntensity = 0 }) {
        if (!sunMesh || !moonMesh || !starPoints) return;
        const angle = worldTime * Math.PI * 2;
        sunDirectionAt(worldTime, sunDirection);
        const elevation = sunDirection.y;
        const day = skyDaylightAt(elevation);
        const warm = clamp01(1 - Math.abs(elevation) / 0.3) * 0.9;
        state.elevation = elevation;
        state.day = day;

        const twilight = skyTwilightAt(elevation);
        uniforms.twilight.value = twilight * (1 - 0.9 * rainIntensity);
        uniforms.zenith.value.copy(nightColor).lerp(zenithDay, day).lerp(zenithDusk, twilight);
        uniforms.horizon.value.copy(horizonNight).lerp(horizonDay, day).lerp(horizonDusk, twilight);
        if (rainIntensity > 0) {
            storm.copy(nightColor).lerp(stormDay, day);
            uniforms.zenith.value.lerp(storm, rainIntensity * 0.84);
            uniforms.horizon.value.lerp(storm, rainIntensity * 0.76);
        }
        gradient.visible = !underwater;
        const viewDistance = renderDistance * chunkSize;
        // Quem tem enquadramento próprio (o panorama do menu) manda as distâncias
        // de nevoeiro; o jogo deixa o padrão, que é proporcional ao alcance.
        scene.fog.near = (fogNear ?? viewDistance * 0.55) * (1 - 0.64 * rainIntensity);
        scene.fog.far = (fogFar ?? viewDistance * 0.95) * (1 - 0.36 * rainIntensity);

        // A luz difusa leva a tinta do clima: dia neutra, crepúsculo quente,
        // noite azul-frio. O fundo e a névoa saem do horizonte e, ao mergulhar,
        // viram o azul profundo da água.
        hemiSky.copy(hemiSkyDay).lerp(hemiSkyNight, 1 - day).lerp(hemiSkyDusk, twilight);
        hemiGround.copy(hemiGroundDay).lerp(hemiGroundNight, 1 - day).lerp(hemiGroundDusk, twilight);
        if (underwater) {
            hemiSky.lerp(underwaterSky, 0.65);
            hemiGround.lerp(underwaterSky, 0.4);
        }
        hemiLight.color.copy(hemiSky);
        hemiLight.groundColor.copy(hemiGround);
        hemiLight.intensity = 0.22 + 0.58 * day;
        const skyTint = underwater ? underwaterFog : uniforms.horizon.value;
        scene.fog.color.copy(skyTint);
        scene.background.copy(skyTint);
        if (elevation >= -0.05) {
            sunLight.position.copy(sunDirection).multiplyScalar(50);
            sunLight.color.copy(whiteLight).lerp(warmLight, warm);
            sunLight.intensity = 0.62 * smoothstep(-0.05, 0.2, elevation);
        } else {
            sunLight.position.set(-sunDirection.x * 50, -sunDirection.y * 50, -sunDirection.z * 50);
            sunLight.color.copy(moonLight);
            sunLight.intensity = 0.14 * smoothstep(-0.05, -0.25, elevation);
        }
        sunLight.intensity *= 1 - 0.64 * rainIntensity;
        if (handAmbient) {
            // A mão de primeira pessoa tem a mesma luz difusa do mundo, para o
            // item segurado não ficar num branco de sempre no crepúsculo ou na noite.
            handAmbient.color.copy(hemiSky);
            handAmbient.intensity = 0.38 + 0.37 * day;
        }

        const cameraPosition = camera.position;
        sunMesh.position.copy(cameraPosition).addScaledVector(sunDirection, skyDistance);
        sunMesh.lookAt(cameraPosition);
        moonMesh.position.copy(cameraPosition).addScaledVector(sunDirection, -skyDistance);
        moonMesh.lookAt(cameraPosition);
        sunMesh.visible = elevation > -0.2;
        moonMesh.visible = elevation < 0.2;
        starPoints.position.copy(cameraPosition);
        starPoints.rotation.z = angle;
        starPoints.material.opacity = clamp01((0.35 - day) / 0.35) * 0.9;
        starPoints.visible = starPoints.material.opacity > 0.01;
        clouds?.updateTint?.(day, warm, sunDirection, rainIntensity);
    }

    return {
        create,
        update,
        get elevation() { return state.elevation; },
        get day() { return state.day; },
    };
}
