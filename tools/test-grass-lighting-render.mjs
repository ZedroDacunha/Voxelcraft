import * as THREE from '../vendor/three/three.module.js';
import { createTallGrassGeometry,createTallGrassMaterial,configureTallGrassLighting,tallGrassTextureUrl,TALL_GRASS_VARIANTS } from '../world-tall-grass.js';
import { configureWindSway } from '../world-wind.js';
import { configureBlockSelection } from '../world-block-selection.js';
import { InstancedBlockManager } from '../world-instanced-manager.js';

// PNG verdadeiro, shader e InstancedMesh do jogo; médias dos pixels cobertos.
export async function testGrassLightingRender(){
    const texture=await new THREE.TextureLoader().loadAsync(tallGrassTextureUrl(TALL_GRASS_VARIANTS[1].file));
    const renderer=new THREE.WebGLRenderer({antialias:false});
    const target=new THREE.WebGLRenderTarget(64,64),scene=new THREE.Scene();
    const camera=new THREE.OrthographicCamera(-.6,.6,.6,-.6,.1,8);
    const center=new THREE.Vector3(0,-2,0),geometry=createTallGrassGeometry({THREE});
    const material=createTallGrassMaterial(THREE,texture);
    configureWindSway(material);configureTallGrassLighting(material);configureBlockSelection(material,center,false,true);
    const manager=new InstancedBlockManager(THREE,scene,{maxCapacity:2});
    const mesh=manager.registerType('grass',geometry,material);
    manager.addInstance('grass',[.5,0,.5],null,1,[1,0,1]);
    const hemi=new THREE.HemisphereLight(0xffffff,0x333333,1),sun=new THREE.DirectionalLight(0xffffff,.6);
    sun.position.set(0,10,0);scene.add(hemi,sun);
    renderer.setRenderTarget(target);renderer.setClearColor(0,0);
    const pixels=new Uint8Array(64*64*4);
    function sample(sky,block,day,side=1,selected=false){
        mesh.instanceColor.setXYZ(0,sky,block,1);mesh.instanceColor.needsUpdate=true;
        hemi.intensity=.18+.82*day;sun.intensity=.6*day;
        center.set(.5,selected?.5:-2,.5);
        camera.position.set(.5,.24,.5+3*side);camera.lookAt(.5,.24,.5);
        renderer.render(scene,camera);renderer.readRenderTargetPixels(target,0,0,64,64,pixels);
        let r=0,g=0,b=0,n=0;
        for(let k=0;k<pixels.length;k+=4)if(pixels[k+3]>0){r+=pixels[k];g+=pixels[k+1];b+=pixels[k+2];n++;}
        if(!n)throw Error('capim sem pixels');
        return [r/n,g/n,b/n].map(x=>Math.round(x*100)/100);
    }
    try{return {day:sample(1,0,1),back:sample(1,0,1,-1),selected:sample(1,0,1,1,true),
        night:sample(1,0,0),dark:sample(0,0,0),torch:sample(0,1,0)};}
    finally{manager.dispose();geometry.dispose();material.dispose();texture.dispose();target.dispose();renderer.dispose();renderer.forceContextLoss();}
}
