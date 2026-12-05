// FXAA de qualidade, inspirado na busca de borda do FXAA 3.11.
// Sem composer, MSAA, dependências ou alocações por frame.
// O alvo r160 guarda luz linear; tone mapping e conversão de saída acontecem
// UMA vez no triângulo final, inclusive o CustomToneMapping de brilho do jogo.
export const FXAA_CONFIG = Object.freeze({
    edgeThresholdMin: .0625,
    edgeThresholdMax: .166,
    subpixelQuality: .55,
});

export const FXAA_VERTEX = `
    varying vec2 vUv;
    void main() {
        vUv = position.xy * .5 + .5;
        gl_Position = vec4(position.xy, 0.0, 1.0);
    }
`;

export const FXAA_FRAGMENT = `
    uniform sampler2D tScene;
    uniform vec2 uInvResolution;
    uniform float edgeThresholdMin;
    uniform float edgeThresholdMax;
    uniform float subpixelQuality;
    varying vec2 vUv;

    // Aproxima a percepção de brilho do monitor sem aplicar gama à cor
    // armazenada. O filtro interpola luz linear e só a saída é codificada.
    float luma(vec3 rgb) {
        return dot(sqrt(max(rgb, vec3(0.0))), vec3(0.299, 0.587, 0.114));
    }
    float lumAt(vec2 p) { return luma(texture2D(tScene, p).rgb); }

    void main() {
        vec2 rcp = uInvResolution;
        vec4 center = texture2D(tScene, vUv);
        float m = luma(center.rgb);
        float n = lumAt(vUv + vec2(0.0, rcp.y));
        float s = lumAt(vUv - vec2(0.0, rcp.y));
        float e = lumAt(vUv + vec2(rcp.x, 0.0));
        float w = lumAt(vUv - vec2(rcp.x, 0.0));
        float lo = min(m, min(min(n,s),min(e,w)));
        float hi = max(m, max(max(n,s),max(e,w)));
        float range = hi - lo;
        vec4 result = center;
        // O micro-grão de baixo contraste não chega à busca de bordas.
        if (range >= max(edgeThresholdMin, hi * edgeThresholdMax)) {
            float nw = lumAt(vUv + vec2(-rcp.x, rcp.y));
            float ne = lumAt(vUv + rcp);
            float sw = lumAt(vUv - rcp);
            float se = lumAt(vUv + vec2(rcp.x, -rcp.y));
            float h = 2.0*abs(n+s-2.0*m)+abs(nw+sw-2.0*w)+abs(ne+se-2.0*e);
            float v = 2.0*abs(w+e-2.0*m)+abs(nw+ne-2.0*n)+abs(sw+se-2.0*s);
            bool horizontal = h >= v;
            float sideA = horizontal ? n : e;
            float sideB = horizontal ? s : w;
            bool positive = abs(sideA-m) >= abs(sideB-m);
            float gradient = max(abs(sideA-m), abs(sideB-m));
            float edgeLuma = .5 * (m + (positive ? sideA : sideB));
            vec2 normalStep = horizontal ? vec2(0.0,rcp.y) : vec2(rcp.x,0.0);
            if (!positive) normalStep = -normalStep;
            vec2 tangent = horizontal ? vec2(rcp.x,0.0) : vec2(0.0,rcp.y);
            vec2 start = vUv + normalStep*.5;
            vec2 a = start-tangent, b = start+tangent;
            float da = lumAt(a)-edgeLuma, db = lumAt(b)-edgeLuma;
            float threshold = gradient*.25;
            bool doneA = abs(da)>=threshold, doneB = abs(db)>=threshold;
            // Busca progressiva em ambos os sentidos da aresta. Limite fixo
            // para previsibilidade em WebGL móvel; termina cedo se encontrou.
            for (int i=0; i<5; ++i) {
                if (doneA && doneB) break;
                float stride = i<2 ? 1.5 : (i<4 ? 2.0 : 4.0);
                if (!doneA) { a-=tangent*stride; da=lumAt(a)-edgeLuma; doneA=abs(da)>=threshold; }
                if (!doneB) { b+=tangent*stride; db=lumAt(b)-edgeLuma; doneB=abs(db)>=threshold; }
            }
            float distA = horizontal ? vUv.x-a.x : vUv.y-a.y;
            float distB = horizontal ? b.x-vUv.x : b.y-vUv.y;
            bool useA = distA < distB;
            float closest = useA ? distA : distB;
            float edgeOffset = .5 - closest/max(distA+distB,1e-8);
            // Não cruza a borda se o extremo encontrado estiver do lado
            // errado da luminância central.
            if (((useA ? da : db)<0.0)==(m<edgeLuma) || !(useA ? doneA : doneB)) edgeOffset=0.0;
            float average = (2.0*(n+s+e+w)+nw+ne+sw+se)/12.0;
            float sub = clamp(abs(average-m)/max(range,1e-6),0.0,1.0);
            sub = sub*sub*(3.0-2.0*sub);
            sub = sub*sub*subpixelQuality;
            float offset = clamp(max(edgeOffset,sub),0.0,.5);
            result = texture2D(tScene,vUv+normalStep*offset);
        }
        gl_FragColor = result;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }
`;

/**
 * begin/end envolvem mundo + mão; o HUD DOM não entra no alvo.
 * setEnabled/resize são chamados na mudança de opção, DPR ou resolução,
 * jamais a cada render. Desligar libera o alvo grande, mas retém o programa e o triângulo.
 */
export function createWorldFXAA(THREE, renderer) {
    const size = new THREE.Vector2();
    let requested = false, target = null, geometry = null, material = null, scene = null, camera = null;
    let active = false;
    function release() {
        if (active) renderer.setRenderTarget(null);
        active = false;
        target?.dispose();target=null;
        if(material)material.uniforms.tScene.value=null;
    }
    function resize() {
        if (!requested) return false;
        renderer.getDrawingBufferSize(size);
        const w = Math.max(1, Math.floor(size.x)), h = Math.max(1, Math.floor(size.y));
        const cap = renderer.capabilities?.maxTextureSize ?? Infinity;
        if (w > cap || h > cap) { release(); return false; }
        if (!target) {
            target = new THREE.WebGLRenderTarget(w,h,{
                minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,
                format:THREE.RGBAFormat,type:THREE.UnsignedByteType,
                colorSpace:THREE.LinearSRGBColorSpace,
                depthBuffer:true,stencilBuffer:false,samples:0,generateMipmaps:false,
            });
            target.texture.generateMipmaps=false;
            target.texture.wrapS=target.texture.wrapT=THREE.ClampToEdgeWrapping;
            if(!material){
            geometry=new THREE.BufferGeometry();
            geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
            material=new THREE.ShaderMaterial({
                name:'VoxelCraft FXAA',
                uniforms:{
                    tScene:{value:target.texture},uInvResolution:{value:new THREE.Vector2(1/w,1/h)},
                    edgeThresholdMin:{value:FXAA_CONFIG.edgeThresholdMin},
                    edgeThresholdMax:{value:FXAA_CONFIG.edgeThresholdMax},
                    subpixelQuality:{value:FXAA_CONFIG.subpixelQuality},
                },
                vertexShader:FXAA_VERTEX,fragmentShader:FXAA_FRAGMENT,
                depthTest:false,depthWrite:false,transparent:false,
                blending:THREE.NoBlending,toneMapped:true,
            });
            scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
            const triangle=new THREE.Mesh(geometry,material);
            triangle.frustumCulled=false;scene.add(triangle);
            }else{
                material.uniforms.tScene.value=target.texture;
                material.uniforms.uInvResolution.value.set(1/w,1/h);
            }
        } else if (target.width!==w || target.height!==h) {
            target.setSize(w,h);
            material.uniforms.uInvResolution.value.set(1/w,1/h);
        }
        return true;
    }
    function setEnabled(enabled) {
        const next=Boolean(enabled);
        if (next===requested) return Boolean(target);
        requested=next;
        if (!next) { release(); return false; }
        return resize();
    }
    function begin() {
        active=Boolean(target);
        renderer.setRenderTarget(active?target:null);
        return active;
    }
    function end() {
        if (!active) return false;
        active=false;
        renderer.setRenderTarget(null);
        // O triângulo cobre todo o buffer sem teste de profundidade. Não há
        // clear ou passe intermediário adicional.
        const autoClear=renderer.autoClear;
        renderer.autoClear=false;
        try { renderer.render(scene,camera); }
        finally { renderer.autoClear=autoClear; }
        return true;
    }
    function warmup() {
        if (!target || active) return false;
        const previous=renderer.getRenderTarget?.() ?? null;
        try { begin(); renderer.clear(); end(); return true; }
        finally { active=false; renderer.setRenderTarget(previous); }
    }
    function dispose() { requested=false; release();geometry?.dispose();material?.dispose();geometry=material=scene=camera=null; }
    return { setEnabled,resize,begin,end,dispose,warmup,
        get enabled(){return Boolean(target);},
        get renderTarget(){return target;},
    };
}
