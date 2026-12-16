import * as THREE from '../vendor/three/three.module.js';
import { createWoolCanvas } from '../src/textures/wool-textures.js';
import { createSheepSystemClass, headPoseFor, neckPoseFor, SHEEP_TUFTS } from '../world-sheep.js';
import { BLOCKS, ID } from '../world-catalog.js';

const samples = document.querySelector('#samples');
for (const [coat, label] of [['white','Marfim'],['gray','Cinza quente'],['black','Grafite']]) {
    const source = createWoolCanvas(coat), canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    for (let y=0;y<2;y++) for(let x=0;x<2;x++) ctx.drawImage(source,x*64,y*64);
    const figure = document.createElement('figure'), caption = document.createElement('figcaption');
    caption.textContent = label; figure.append(canvas, caption); samples.append(figure);
}
const canvas = document.querySelector('#model'), renderer = new THREE.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x849889);
const camera = new THREE.OrthographicCamera(-2.4,2.4,1.4,-1.4,.1,30);
camera.position.set(0,2.2,5.4); camera.lookAt(0,.55,0);
const hemi = new THREE.HemisphereLight(0xf3f2df,0x777b68,1.35), sun = new THREE.DirectionalLight(0xffe5c5,2.0);
sun.position.set(-3,5,4); scene.add(hemi,sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(12,8),new THREE.MeshLambertMaterial({color:0x526449}));
floor.rotation.x=-Math.PI/2; floor.position.y=-.006; scene.add(floor);
const Sheep = createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16});
const system = new Sheep({scene});
let models=[], spin=true, yaw=.65;
const coatSelect=document.querySelector('#coat'), lightSelect=document.querySelector('#light'), poseSelect=document.querySelector('#pose');
function rebuild() {
    for(const model of models) {scene.remove(model.group);for(const mat of model.faceMaterials.all) mat.dispose();}
    models=[system.createModel(coatSelect.value),system.createModel(coatSelect.value,{sheared:true})];
    models.forEach((model,i)=>{model.group.position.x=i?1.12:-1.12;scene.add(model.group);});
}
coatSelect.onchange=rebuild; rebuild();
lightSelect.onchange=()=>{
    const mode=lightSelect.value;
    hemi.intensity=mode==='night'?.62:mode==='dusk'?.95:1.35;
    sun.intensity=mode==='night'?.20:mode==='dusk'?.85:2;
    sun.color.setHex(mode==='night'?0x9eb8ef:mode==='dusk'?0xffc086:0xffe5c5);
    scene.background.setHex(mode==='night'?0x273a45:mode==='dusk'?0x9a8770:0x849889);
};
document.querySelector('#spin').onclick=e=>{spin=!spin;e.currentTarget.textContent=spin?'Pausar rotação':'Girar';};
new ResizeObserver(()=>{const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);camera.left=-Math.max(2,1.3*w/h);camera.right=-camera.left;camera.top=1.3;camera.bottom=-1.3;camera.updateProjectionMatrix();}).observe(canvas);
let last=0;
renderer.setAnimationLoop(ms=>{
    const dt=Math.min(.05,(ms-last)/1000);last=ms;if(spin)yaw+=dt*.35;
    for(const model of models) {
        model.group.rotation.y=yaw;
        const pose=headPoseFor(poseSelect.value==='graze'?1:0);
        model.head.position.y=pose.y;model.head.position.z=pose.z;model.head.rotation.x=pose.rotationX;
        const neck=neckPoseFor(pose.y,pose.z);
        model.neck.position.y=neck.y;model.neck.position.z=neck.z;model.neck.rotation.x=neck.rotationX;model.neck.scale.y=neck.length;
        const breath=.012*Math.sin(ms*.001*Math.PI*2*.42);
        model.body.position.y=model.bodyY+breath;
        model.tufts.forEach((tuft,i)=>{tuft.position.y=SHEEP_TUFTS[i].y+breath;});
    }
    renderer.render(scene,camera);
});
