// `smoothstep` é usado no escopo do módulo (as curvas do ciclo exportadas); o
// `clamp01` do `update` vem injetado na fábrica, como sempre foi.
import { smoothstep } from './world-math.js';
import { LIGHTNING_DISTANCE_MIN } from './src/world/world-storm.js';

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

// --- Cores e curvas do ciclo, exportadas -------------------------------------
// O céu é a única fonte de verdade da luz do mundo: ele escreve a cada quadro a
// cor e a intensidade da `HemisphereLight` e da `DirectionalLight` da cena
// (dia neutro, crepúsculo dourado, noite azul-fria, e já com chuva, tempestade e
// mergulho aplicados). Quem desenha sem luzes — as partículas de quebra e as
// lascas de batida, em `MeshBasicMaterial`
// ([[world-particle-lighting.js]]) — lê **essas luzes**, em vez de inventar uma
// segunda paleta ou de escurecer em cinza chapado. As constantes e as curvas
// abaixo são as que o próprio `update` usa.

/** O sol baixo do crepúsculo: `warmLight` do céu e `hemiSkyDusk`. */
export const SKY_SUNSET_HEX = 0xffb070;
/** A luz da lua: `moonLight` do céu. */
export const SKY_MOON_HEX = 0x8fa6ff;

/** Bordas das curvas de dia e crepúsculo — as mesmas do `update` do céu. */
export const SKY_DAY_EDGES = Object.freeze({ low: -0.12, high: 0.28 });
export const SKY_TWILIGHT_EDGES = Object.freeze({ low: 0.025, high: 0.32 });

/** Fração de dia do céu para a elevação do sol — a mesma curva do `update`. */
export function skyDaylightAt(elevation) {
    return smoothstep(SKY_DAY_EDGES.low, SKY_DAY_EDGES.high, Number(elevation) || 0);
}

/** Quanto o crepúsculo domina: 1 com o sol no horizonte, 0 no zênite/na madrugada. */
export function skyTwilightAt(elevation) {
    return 1 - smoothstep(SKY_TWILIGHT_EDGES.low, SKY_TWILIGHT_EDGES.high, Math.abs(Number(elevation) || 0));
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
            uniform vec3 horizon, zenith, sunset, sunDirection, flash;
            uniform float twilight, flashAmount;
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
                // O clarão lava o céu de cima para baixo: o topo (onde o raio
                // mora) acende mais que o horizonte, como na natureza.
                sky += flash * flashAmount * (0.45 + 0.55 * height);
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

// --- Raio --------------------------------------------------------------------
//
// O raio é um `LineSegments` com buffer **fixo**: o formato vem pronto do módulo
// puro ([[world-storm.js]]) em coordenadas de céu normalizadas (-1..1) e aqui só
// se copia para o atributo, quando um relâmpago começa. No laço de quadro não
// há alocação: nem geometria, nem material, nem vetor.
//
// O tamanho máximo é o do raio mais comprido que o módulo puro sorteia (15
// segmentos no tronco + 3 ramos de 5) — de propósito folgado, porque um buffer
// curto demais cortaria o raio em silêncio.
const BOLT_MAX_VERTICES = 256;

function createBoltMesh(THREE, skyDistance) {
    const positions = new Float32Array(BOLT_MAX_VERTICES * 3);
    const geometry = new THREE.BufferGeometry();
    const attribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', attribute);
    geometry.setDrawRange(0, 0);
    // Aditivo e sem profundidade: o raio brilha por cima das nuvens e não é
    // engolido pelo fundo do céu. `fog: false` para ele não desaparecer na
    // neblina da própria tempestade.
    const material = new THREE.LineBasicMaterial({
        color: 0xdce8ff, transparent: true, opacity: 0, depthWrite: false,
        depthTest: false, blending: THREE.AdditiveBlending, fog: false,
    });
    const mesh = new THREE.LineSegments(geometry, material);
    mesh.name = 'Relâmpago';
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.visible = false;
    mesh.scale.setScalar(skyDistance * 0.92);
    return { mesh, geometry, material, attribute, positions };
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
    // A tempestade comum parte da tinta da chuva e desce mais: nuvem de
    // trovoada é mais escura que a cortina de água de sempre, e a diferença
    // tem de aparecer no céu, no horizonte e na luz difusa — não só na chuva.
    const tempestDay = new THREE.Color(0x2f3b45);
    const tempestNight = new THREE.Color(0x03050c);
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
        // Clarão do relâmpago: a mesma cor para o céu (somada no shader) e para
        // a luz difusa (que ilumina o terreno). Um relâmpago não é branco puro:
        // o canal ionizado puxa para o violeta-azulado.
        flash: { value: new THREE.Color(0xdce8ff) },
        flashAmount: { value: 0 },
    };
    const state = { elevation: 1, day: 1, storm: 0, flash: 0 };
    let gradient = null;
    let sunMesh = null;
    let moonMesh = null;
    let starPoints = null;
    let bolt = null;
    // O relâmpago que está no buffer: o formato e onde ele fica no céu. Trocar
    // de raio é só reescrever o buffer (uma vez por raio, não por quadro).
    let boltShape = null;
    let boltAzimuth = 0;
    let boltDistance = LIGHTNING_DISTANCE_MIN;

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

        bolt = createBoltMesh(THREE, skyDistance);
        scene.add(bolt.mesh);
    }

    /**
     * Copia o formato sorteado para o buffer do raio. Chamado **uma vez por
     * relâmpago** (não por quadro) — é o único ponto que escreve no atributo.
     */
    function setBolt(shape, azimuth, distance) {
        if (!bolt || !shape) return;
        boltShape = shape;
        boltAzimuth = azimuth;
        boltDistance = distance;
        const { positions, attribute, geometry } = bolt;
        const main = shape.main;
        let count = 0;
        const half = Math.min(main.length, BOLT_MAX_VERTICES * 3);
        positions.set(main.subarray(0, half), 0);
        count += half / 3;
        if (shape.branches) {
            for (const branch of shape.branches) {
                if (count >= BOLT_MAX_VERTICES) break;
                const room = (BOLT_MAX_VERTICES - count) * 3;
                const part = branch.subarray(0, Math.min(branch.length, room));
                positions.set(part, count * 3);
                count += part.length / 3;
            }
        }
        geometry.setDrawRange(0, count);
        attribute.needsUpdate = true;
    }

    function update({ scene, camera, hemiLight, sunLight, handAmbient = null, worldTime,
        fogNear = null, fogFar = null, underwater = false, rainIntensity = 0,
        stormIntensity = 0, flash = 0, lightning = null }) {
        if (!sunMesh || !moonMesh || !starPoints) return;
        // O clarão chega já com o conforto aplicado ([[world-storm.js]] cuida
        // disso): aqui ele só é usado. O teto evita que um pulso some demais e
        // estoure o branco do tonemapping.
        const flashAmount = clamp01(Math.min(1, Number(flash) || 0));
        const stormLevel = clamp01(Number(stormIntensity) || 0);
        state.storm = stormLevel;
        state.flash = flashAmount;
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
        // A tempestade puxa a tinta para a nuvem de trovoada: o mesmo par
        // dia/noite, mais escuro que a chuva, entrando por cima dela.
        if (stormLevel > 0) {
            storm.copy(tempestNight).lerp(tempestDay, day);
            uniforms.zenith.value.lerp(storm, stormLevel * 0.62);
            uniforms.horizon.value.lerp(storm, stormLevel * 0.54);
        }
        gradient.visible = !underwater;
        const viewDistance = renderDistance * chunkSize;
        // Quem tem enquadramento próprio (o panorama do menu) manda as distâncias
        // de nevoeiro; o jogo deixa o padrão, que é proporcional ao alcance.
        // A tempestade fecha a neblina mais que a chuva: o horizonte some e o
        // raio pode aparecer **acima** dela (ele é desenhado sem fog).
        const fogStorm = 1 - 0.22 * stormLevel;
        scene.fog.near = (fogNear ?? viewDistance * 0.55) * (1 - 0.64 * rainIntensity) * fogStorm;
        scene.fog.far = (fogFar ?? viewDistance * 0.95) * (1 - 0.36 * rainIntensity) * fogStorm;

        // A luz difusa leva a tinta do clima: dia neutra, crepúsculo quente,
        // noite azul-frio. O fundo e a névoa saem do horizonte e, ao mergulhar,
        // viram o azul profundo da água.
        hemiSky.copy(hemiSkyDay).lerp(hemiSkyNight, 1 - day).lerp(hemiSkyDusk, twilight);
        hemiGround.copy(hemiGroundDay).lerp(hemiGroundNight, 1 - day).lerp(hemiGroundDusk, twilight);
        if (underwater) {
            hemiSky.lerp(underwaterSky, 0.65);
            hemiGround.lerp(underwaterSky, 0.4);
        }
        // O clarão acende a luz difusa do mundo inteiro — é ele que ilumina o
        // relevo e a água à noite. A cor puxa para o azul-violeta do canal
        // ionizado e a intensidade sobe em cima da chuva, que já escureceu.
        // Fica na `hemiLight` porque ela é a luz "de fora" (céu e chão); a luz
        // artificial dos blocos continua sendo a RGB unificada do mesher, que
        // não depende destas duas.
        if (flashAmount > 0) {
            hemiSky.lerp(uniforms.flash.value, 0.72 * flashAmount);
            hemiGround.lerp(uniforms.flash.value, 0.42 * flashAmount);
        }
        hemiLight.color.copy(hemiSky);
        hemiLight.groundColor.copy(hemiGround);
        hemiLight.intensity = (0.22 + 0.58 * day) + flashAmount * (1.35 + 0.65 * (1 - day));
        const skyTint = underwater ? underwaterFog : uniforms.horizon.value;
        scene.fog.color.copy(skyTint);
        // O clarão lava a neblina também: é ela que cobre o terreno no meio da
        // tempestade, e sem isso o céu acenderia e o mundo continuaria escuro.
        // Debaixo d'água não há relâmpago a iluminar — a água o engole.
        if (flashAmount > 0 && !underwater) {
            scene.fog.color.lerp(uniforms.flash.value, 0.55 * flashAmount);
        }
        scene.background.copy(scene.fog.color);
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
        // Na tempestade o disco do sol/lua está atrás da nuvem: a direcional
        // quase some. O clarão devolve um pouco dessa luz, mas difusa (a cor é
        // a do relâmpago, não a do sol).
        sunLight.intensity *= 1 - 0.55 * stormLevel;
        sunLight.intensity += flashAmount * 0.5;
        if (flashAmount > 0) sunLight.color.lerp(uniforms.flash.value, 0.6 * flashAmount);
        if (handAmbient) {
            // A mão de primeira pessoa tem a mesma luz difusa do mundo, para o
            // item segurado não ficar num branco de sempre no crepúsculo ou na noite.
            handAmbient.color.copy(hemiSky);
            handAmbient.intensity = 0.38 + 0.37 * day;
        }

        uniforms.flashAmount.value = flashAmount;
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
        // O raio só existe enquanto o clarão está de pé e a tempestade o
        // sustenta. `lightning` é o pacote do módulo puro: um raio novo troca o
        // buffer; o mesmo raio só é reposicionado na câmera.
        if (bolt) {
            // Booleanos explícitos: `&&` devolve o operando, e um `boltShape`
            // nulo faria `visible` virar `null` (three.js desenha, mas o teste e
            // o resto do código leem "falso como verdadeiro").
            const visible = flashAmount > 0.05 && boltShape !== null && !underwater;
            bolt.mesh.visible = visible;
            if (visible) {
                // O raio fica no horizonte voltado para `azimuth`, na altura das
                // nuvens: quem está dentro de casa ou de uma caverna não o vê
                // atravessando o teto — ele é desenhado atrás do terreno (o céu
                // é o fundo) e some junto com o resto do céu.
                bolt.mesh.position.copy(cameraPosition);
                bolt.mesh.rotation.set(0, boltAzimuth, 0);
                // Longe, ele fica discreto; perto, impõe. A opacidade segue
                // `flashAmount` para o pisca terminar junto com a luz.
                const near = 1 - Math.min(1, Math.max(0,
                    (boltDistance - LIGHTNING_DISTANCE_MIN) / (260 - LIGHTNING_DISTANCE_MIN)));
                bolt.material.opacity = Math.min(1, flashAmount * (0.55 + 0.45 * near));
            }
            if (lightning) setBolt(lightning.shape, lightning.azimuth ?? 0, lightning.distance ?? LIGHTNING_DISTANCE_MIN);
        }
        clouds?.updateTint?.(day, warm, sunDirection, rainIntensity, stormLevel, flashAmount);
    }

    return {
        create,
        update,
        /** Troca o raio desenhado (uma vez por relâmpago). */
        setBolt,
        get elevation() { return state.elevation; },
        get day() { return state.day; },
        /** Quanto de tempestade o céu está pintando (0..1). */
        get storm() { return state.storm; },
        /** O clarão em curso (0..1, já sem o conforto). */
        get flash() { return state.flash; },
        /** O objeto do raio, para o teste conferir o buffer sem WebGL. */
        get bolt() { return bolt; },
    };
}
