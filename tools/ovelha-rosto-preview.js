import * as THREE from '../vendor/three/three.module.js';
import { createSheepSystemClass, applySheepFacePose, applySheepFaceFlash, applySheepChewPose, SHEEP_CHEW_SECONDS, headPoseFor, neckPoseFor, idlePoseFor } from '../world-sheep.js';
import { createSheepFaceCanvas } from '../src/textures/sheep-face-textures.js';
import { ID,BLOCKS } from '../world-catalog.js';
const canvas=document.querySelector('#view'),renderer=new THREE.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene=new THREE.Scene();scene.background=new THREE.Color(0x819387);
const camera=new THREE.PerspectiveCamera(36,1,.01,20);
const hemi=new THREE.HemisphereLight(0xf3e9dc,0x687c72,1.2),sun=new THREE.DirectionalLight(0xffe8d0,1.9);
sun.position.set(-3,5,4);scene.add(hemi,sun);
const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16});
const system=new Sheep({scene});
const coat=document.querySelector('#coat'),shorn=document.querySelector('#shorn'),swatches=document.querySelector('#swatches');
let model,mode='idle',yaw=.35,blinkAt=-10,hitAt=-10,grazeAt=0,last=0,time=0,pasto=0,look=0,drag=false;
function rebuild(){
    if(model){scene.remove(model.group);for(const mat of model.faceMaterials.all)mat.dispose();model.woolMaterial.dispose();}
    model=system.createModel(coat.value,{sheared:shorn.checked,woolMaterial:system.woolMaterialFor(coat.value)});model.id=7;scene.add(model.group);
    swatches.replaceChildren();
    for(const [part,label] of [['face','Pelo facial'],['muzzle','Focinho'],['ear','Interior da orelha']]){
        const figure=document.createElement('figure'),caption=document.createElement('figcaption');
        caption.textContent=label;figure.append(createSheepFaceCanvas(coat.value,part),caption);swatches.append(figure);
    }
}
coat.onchange=shorn.onchange=rebuild;rebuild();
document.querySelector('#blink').onclick=()=>{blinkAt=time;};
document.querySelector('#hit').onclick=()=>{hitAt=time;};
for(const b of document.querySelectorAll('[data-pose]'))b.onclick=()=>{mode=b.dataset.pose;grazeAt=time;for(const k of document.querySelectorAll('[data-pose]'))k.setAttribute('aria-pressed',String(k===b));};
document.querySelector('#night').onchange=e=>{hemi.intensity=e.target.checked?.55:1.2;sun.intensity=e.target.checked?.16:1.9;scene.background.setHex(e.target.checked?0x253442:0x819387);};
canvas.onpointerdown=e=>{drag=true;canvas.setPointerCapture(e.pointerId);};canvas.onpointerup=canvas.onpointercancel=()=>{drag=false;};canvas.onpointermove=e=>{if(drag)yaw+=e.movementX*.008;};
new ResizeObserver(()=>{const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}).observe(canvas);
renderer.setAnimationLoop(ms=>{
    const dt=Math.min(.05,(ms-last)/1000);last=ms;time+=dt;
    const progress=mode==='graze'?Math.min(1,(time-grazeAt)/3):-1;
    const wanted=mode==='graze'?Math.min(1,progress*5,(1-progress)*5):0;
    pasto+=(wanted-pasto)*(1-Math.exp(-10*dt));look+=((mode==='curious'?1:0)-look)*(1-Math.exp(-7*dt));
    const pose=headPoseFor(pasto),hurt=Math.max(0,1-(time-hitAt)/.22);
    model.head.position.set(0,pose.y,pose.z);model.head.rotation.set(pose.rotationX-hurt*.25,.25*look,.11*look);
    const neck=neckPoseFor(pose.y,pose.z);model.neck.position.set(0,neck.y,neck.z);model.neck.rotation.x=neck.rotationX;model.neck.scale.y=neck.length;
    const idle=idlePoseFor(time,model.id,{pasto});
    model.ears.forEach((ear,i)=>ear.rotation.z=ear.userData.baseZ+(i===idle.earSide?idle.ear:0)-ear.userData.side*.45*hurt);
    const phase=(time-blinkAt)/.18,forced=phase>=0&&phase<=1?Math.sin(Math.PI*phase):0;
    applySheepFacePose(model,time,dt,look,mode==='fear',progress,hurt,forced);applySheepFaceFlash(model,hurt);
    const chewing=mode==='graze'&&progress>=.72&&hurt===0?Math.max(0,SHEEP_CHEW_SECONDS-(time-grazeAt-2.16)):0;
    applySheepChewPose(model,chewing);
    // Camera follows the lowered face while preserving the actual geometry.
    const targetY=pose.y+.12;
    camera.position.set(Math.sin(yaw)*1.65,targetY+.26,pose.z+Math.cos(yaw)*1.65);camera.lookAt(0,targetY,pose.z+.08);
    renderer.render(scene,camera);
});
