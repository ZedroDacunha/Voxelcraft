// Executado no Chromium/SwiftShader pela CI, não é dependência do jogo.
import * as THREE from '../vendor/three/three.module.js';
import {createWorldFXAA} from '../src/world/world-fxaa.js';
import {installBrightnessToneMapping,gammaForBrightness} from '../world-brightness.js';
export function testFXAARender(){
    const renderer=new THREE.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
    renderer.setPixelRatio(1);renderer.setSize(128,96,false);
    renderer.autoClear=false;renderer.info.autoReset=false;
    const scene=new THREE.Scene();scene.background=new THREE.Color(0x000000);
    const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);camera.position.z=2;
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([-.9,-.8,0,.85,-.7,0,-.3,.9,0],3));
    const material=new THREE.MeshBasicMaterial({color:0xffffff});
    scene.add(new THREE.Mesh(geometry,material));
    const fxaa=createWorldFXAA(THREE,renderer),gl=renderer.getContext(),pixels=new Uint8Array(128*96*4);
    function draw(enabled){
        fxaa.setEnabled(enabled);
        renderer.info.reset();fxaa.begin();renderer.clear();renderer.render(scene,camera);fxaa.end();
        gl.readPixels(0,0,128,96,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let edge=0;
        for(let i=0;i<pixels.length;i+=4)if(pixels[i]>8&&pixels[i]<247)edge++;
        const center=Array.from(pixels.slice((48*128+64)*4,(48*128+64)*4+3));
        return {edge,center,calls:renderer.info.render.calls,error:gl.getError()};
    }
    try{
        const before=draw(false),after=draw(true);
        installBrightnessToneMapping(THREE.ShaderChunk);
        renderer.toneMapping=THREE.CustomToneMapping;
        renderer.toneMappingExposure=gammaForBrightness(1.5);
        material.color.setRGB(.24,.48,.72);
        const directColor=draw(false),filteredColor=draw(true);
        return {before,after,directColor,filteredColor};
    }finally{fxaa.dispose();geometry.dispose();material.dispose();renderer.dispose();renderer.forceContextLoss();}
}
