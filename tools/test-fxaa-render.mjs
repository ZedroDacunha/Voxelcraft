// Executado no Chromium/SwiftShader pela CI, não é dependência do jogo.
import * as THREE from '../vendor/three/three.module.js';
import {createWorldFXAA} from '../src/world/world-fxaa.js';
import {installBrightnessToneMapping,gammaForBrightness} from '../world-brightness.js';
export function testFXAARender(){
    const renderer=new THREE.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
    let width=128,height=96;
    renderer.setPixelRatio(1);renderer.setSize(width,height,false);
    renderer.autoClear=false;renderer.info.autoReset=false;
    const scene=new THREE.Scene();scene.background=new THREE.Color(0x000000);
    const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);camera.position.z=2;
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([-.9,-.8,0,.85,-.7,0,-.3,.9,0],3));
    const material=new THREE.MeshBasicMaterial({color:0xffffff});
    scene.add(new THREE.Mesh(geometry,material));
    const fxaa=createWorldFXAA(THREE,renderer),gl=renderer.getContext();
    function draw(enabled){
        fxaa.setEnabled(enabled);
        renderer.info.reset();fxaa.begin();renderer.clear();renderer.render(scene,camera);fxaa.end();
        const pixels=new Uint8Array(width*height*4);
        gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let edge=0;
        for(let i=0;i<pixels.length;i+=4)if(pixels[i]>8&&pixels[i]<247)edge++;
        const at=(Math.floor(height/2)*width+Math.floor(width/2))*4;
        const center=Array.from(pixels.slice(at,at+3));
        return {edge,center,calls:renderer.info.render.calls,error:gl.getError()};
    }
    try{
        const before=draw(false),after=draw(true);
        installBrightnessToneMapping(THREE.ShaderChunk);
        renderer.toneMapping=THREE.CustomToneMapping;
        renderer.toneMappingExposure=gammaForBrightness(1.5);
        material.color.setRGB(.24,.48,.72);
        const directColor=draw(false),filteredColor=draw(true);
        const target=fxaa.renderTarget;
        width=96;height=64;renderer.setSize(width,height,false);fxaa.resize();
        if(fxaa.renderTarget!==target || target.width!==width || target.height!==height)throw new Error('FXAA resize recriou o alvo ou usou tamanho incorreto');
        const resized=draw(true);
        if(resized.calls!==2 || resized.error!==gl.NO_ERROR || resized.center.some((v,i)=>Math.abs(v-directColor.center[i])>2))throw new Error('FXAA WebGL falhou após resize');
        return {before,after,directColor,filteredColor,resized};
    }finally{fxaa.dispose();geometry.dispose();material.dispose();renderer.dispose();renderer.forceContextLoss();}
}
