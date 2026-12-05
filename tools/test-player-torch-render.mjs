import * as THREE from '../vendor/three/three.module.js';
import { createPlayerModel } from '../src/player/player-model.js';
import { createFirstPersonArms } from '../src/player/player-first-person-arms.js';
import { rigLocomotion } from '../src/player/player-locomotion.js';
import { createPlayerLighting } from '../src/player/player-lighting.js';

// Renderiza o material real da pele nas duas variantes. A prova usa
// uma superfície branca/pele plana para isolar o efeito de luz da pose.
export function testPlayerTorchRender(){
    const renderer=new THREE.WebGLRenderer(),target=new THREE.WebGLRenderTarget(16,16);
    const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,4);
    camera.position.z=2;
    const model=createPlayerModel(THREE),rig=rigLocomotion(THREE,model),lighting=createPlayerLighting(THREE);
    lighting.prepareModel(model.root);
    const arms=createFirstPersonArms(THREE,model,rig);
    const geometry=new THREE.PlaneGeometry(2,2),face=new THREE.Mesh(geometry,model.head.getObjectByName('face').material);
    scene.add(face,new THREE.AmbientLight(0xffffff,.2));
    renderer.setRenderTarget(target);
    const pixel=new Uint8Array(4);
    function sample(material,sky,block,held=0){
        face.material=material;lighting.update({sky,block},held);
        renderer.render(scene,camera);renderer.readRenderTargetPixels(target,8,8,1,1,pixel);
        return [...pixel];
    }
    try{
        const results={};
        for(const [name,mat] of [['body',model.head.getObjectByName('face').material],['arm',arms.right.getObjectByName('hand').material]]){
            results[name]={dark:sample(mat,0,0),placed:sample(mat,0,.85),held:sample(mat,0,0,1.05),day:sample(mat,1,0)};
        }
        return results;
    }finally{geometry.dispose();model.dispose();target.dispose();renderer.dispose();renderer.forceContextLoss();}
}
