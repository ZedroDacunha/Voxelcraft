// Three r160 compileAsync usa KHR_parallel_shader_compile quando disponível.
// O terceiro argumento é a cena real: luzes, fog, environment e defines iguais.
function nextFrame() { return new Promise(resolve => setTimeout(resolve, 0)); }

export async function precompileWorldShaders(THREE, renderer, {
    passes, batchSize = 12, yieldFrame = nextFrame, onProgress = () => {},
} = {}) {
    const previousTarget = renderer.getRenderTarget?.() ?? null;
    const dummy = new THREE.BufferGeometry();
    dummy.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
    dummy.setAttribute('normal',new THREE.Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3));
    dummy.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
    dummy.setAttribute('color',new THREE.Float32BufferAttribute([1,1,1,1,1,1,1,1,1],3));
    dummy.setAttribute('torchInfluence',new THREE.Float32BufferAttribute([0,0,0,0,0,0],2));
    for (const attr of ['sandConnection','flamePhase','aWindWeight','aWaterTop'])
        dummy.setAttribute(attr,new THREE.Float32BufferAttribute([0,0,0],1));
    // Atributo da luz colorida (Etapa 2 do cogumelo): **só** rgb — a força é a
    // saturação da matiz, derivada no shader, para o programa do terreno não
    // passar dos oito atributos de vértice (o limite mínimo do WebGL1). O
    // default `[1,1,1]` só vale quando o atributo falta; no caminho de
    // compilação antecipada ele existe sempre, então o dummy reproduz o neutro.
    dummy.setAttribute('lightHue',new THREE.Float32BufferAttribute([1,1,1,1,1,1,1,1,1],3));
    let compiled = 0;
    try {
        for (const pass of passes) {
            const { scene, camera, extras = [], target = null } = pass;
            renderer.setRenderTarget?.(target);
            const groups = new Map();
            const collect = object => {
                if (!object.material) return;
                for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                    if (!material) continue;
                    const geometry = object.geometry ?? dummy;
                    const type = object.isInstancedMesh ? 'instanced' : object.isSprite ? 'sprite' :
                        object.isPoints ? 'points' : object.isLineSegments ? 'lines' : object.isLine ? 'line' : 'mesh';
                    const signature = [type, Boolean(object.instanceColor), geometry.isInstancedBufferGeometry,
                        ...Object.entries(geometry.attributes).map(([k,v])=>k+':'+v.itemSize).sort()].join('|');
                    let variants = groups.get(material);
                    if (!variants) groups.set(material, variants = new Map());
                    if (!variants.has(signature)) variants.set(signature,{ material, geometry, type, instanceColor: object.instanceColor });
                }
            };
            scene.traverse(collect); // inclusive pools invisíveis
            for(const object of extras) {
                if(object.isMaterial) collect({material:object,geometry:dummy});
                else if(object.material && !object.traverse) collect(object);
                else object.traverse?.(collect);
            }
            const variants = [...groups.values()].flatMap(v=>[...v.values()]);
            for(let i=0;i<variants.length;i+=batchSize) {
                const warmup = new THREE.Scene();
                for (const v of variants.slice(i,i+batchSize)) {
                    let mesh;
                    if(v.type==='instanced'){
                        mesh=new THREE.InstancedMesh(v.geometry,v.material,1);
                        if(v.instanceColor)mesh.setColorAt(0,new THREE.Color(0xffffff));
                    }else if(v.type==='sprite')mesh=new THREE.Sprite(v.material);
                    else if(v.type==='points')mesh=new THREE.Points(v.geometry,v.material);
                    else if(v.type==='lines')mesh=new THREE.LineSegments(v.geometry,v.material);
                    else if(v.type==='line')mesh=new THREE.Line(v.geometry,v.material);
                    else mesh=new THREE.Mesh(v.geometry,v.material);
                    warmup.add(mesh);
                }
                try {
                    if(typeof renderer.compileAsync==='function')await renderer.compileAsync(warmup,camera,scene);
                    else renderer.compile(warmup,camera,scene);
                    compiled+=warmup.children.length;
                    onProgress(compiled);
                } finally { warmup.clear(); }
                await yieldFrame();
            }
        }
        return compiled;
    } finally {
        renderer.setRenderTarget?.(previousTarget);
        // Nenhum material, textura ou geometria emprestada é descartado.
        dummy.dispose();
    }
}
