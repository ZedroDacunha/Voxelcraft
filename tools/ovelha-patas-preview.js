import * as THREE from '../vendor/three/three.module.js';
import { createSheepSystemClass, SHEEP_LEG_SPOTS, SHEEP_WANDER_SPEED, SHEEP_FLEE_SPEED, strideAdvance, applySheepLegPose, sheepJointPose, sheepGroundStepMask, applySheepFaceFlash } from '../world-sheep.js';
import { createSheepLegCanvas } from '../src/textures/sheep-leg-textures.js';
import { createCreatureDust, GROUND_DUST_COLORS } from '../world-creature-dust.js';
import { BLOCKS, ID } from '../world-catalog.js';
const canvas=document.querySelector('#view'),renderer=new THREE.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene=new THREE.Scene();scene.background=new THREE.Color(0x869789);
const camera=new THREE.PerspectiveCamera(37,1,.01,20),hemi=new THREE.HemisphereLight(0xf1e9da,0x777f72,1.25),sun=new THREE.DirectionalLight(0xffe8ca,1.7);
sun.position.set(-3,5,4);scene.add(hemi,sun);
const floor=new THREE.Mesh(new THREE.PlaneGeometry(8,8),new THREE.MeshLambertMaterial({color:0x626b47}));floor.rotation.x=-Math.PI/2;floor.position.y=-.004;scene.add(floor);
const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16}),system=new Sheep({scene});
const dust=createCreatureDust({THREE,getScene:()=>scene});
const coat=document.querySelector('#coat'),pace=document.querySelector('#pace'),ground=document.querySelector('#ground'),effects=document.querySelector('#effects'),shorn=document.querySelector('#shorn'),samples=document.querySelector('#samples');
let model,phase=0,amplitude=0,yaw=Math.PI/2,last=0,time=0,hit=-10,drag=false;
function rebuild(){
    if(model){scene.remove(model.group);for(const m of model.faceMaterials.all)m.dispose();model.woolMaterial.dispose();}
    model=system.createModel(coat.value,{sheared:shorn.checked,woolMaterial:system.woolMaterialFor(coat.value)});
    scene.add(model.group);samples.replaceChildren();
    for(const [part,label] of [['leg','Pelo curto e joelho'],['hoof','Queratina e sola']]){
        const figure=document.createElement('figure'),caption=document.createElement('figcaption');
        caption.textContent=label;figure.append(createSheepLegCanvas(coat.value,part),caption);samples.append(figure);
    }
}
coat.onchange=shorn.onchange=rebuild;rebuild();
ground.onchange=()=>floor.material.color.setHex(Number(ground.value)===0?0x626b47:GROUND_DUST_COLORS[Number(ground.value)]);
effects.onchange=()=>{if(!effects.checked)dust.clearGround();};
document.querySelector('#hit').onclick=()=>{hit=time;};
canvas.onpointerdown=e=>{drag=true;canvas.setPointerCapture(e.pointerId);};canvas.onpointerup=canvas.onpointercancel=()=>{drag=false;};canvas.onpointermove=e=>{if(drag)yaw+=e.movementX*.008;};
new ResizeObserver(()=>{const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}).observe(canvas);
renderer.setAnimationLoop(ms=>{
    const dt=Math.min(.05,(ms-last)/1000)*Number(document.querySelector('#slow').value);last=ms;time+=dt;
    const running=pace.value==='run',speed=running?SHEEP_FLEE_SPEED:pace.value==='walk'?SHEEP_WANDER_SPEED:0,previous=phase;
    phase=strideAdvance(phase,speed*dt);amplitude+=((speed>0?1:0)-amplitude)*Math.min(1,8*dt);
    const bob=applySheepLegPose(model,phase,speed,amplitude);
    model.body.position.y=model.bodyY+bob;
    const mask=sheepGroundStepMask(previous,phase,speed*dt,dt,running,true,effects.checked?1:0);
    for(let i=0;i<4;i++)if(mask&(1<<i)){const foot=SHEEP_LEG_SPOTS[i],p=sheepJointPose(Math.floor(phase/Math.PI)*Math.PI,i,speed,amplitude);dust.emitGround(foot.x,.018,foot.z+p.soleZ,2,Number(ground.value));}
    dust.update(dt);applySheepFaceFlash(model,Math.max(0,1-(time-hit)/.22));
    camera.position.set(Math.sin(yaw)*2.25,.75,Math.cos(yaw)*2.25);camera.lookAt(0,.52,0);renderer.render(scene,camera);
});
