import * as THREE from '../vendor/three/three.module.js';
import {createSheepSystemClass,applyLambGrowth,lambBounce,applySheepLegPose,strideAdvance,applySheepFacePose} from '../world-sheep.js';
import {ID,BLOCKS} from '../world-catalog.js';
const canvas=document.querySelector('#view'),renderer=new THREE.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene=new THREE.Scene();scene.background=new THREE.Color(0x819487);
const camera=new THREE.OrthographicCamera(-2,2,1.25,-1.25,.1,20);camera.position.set(0,1.8,5);camera.lookAt(0,.55,0);
const sun=new THREE.DirectionalLight(0xffead3,1.8);sun.position.set(-3,5,4);scene.add(sun,new THREE.HemisphereLight(0xf1eddf,0x68756b,1.3));
const floor=new THREE.Mesh(new THREE.PlaneGeometry(12,8),new THREE.MeshLambertMaterial({color:0x60734e}));floor.rotation.x=-Math.PI/2;floor.position.y=-.004;scene.add(floor);
const Sheep=createSheepSystemClass({THREE,ID,BLOCKS,CHUNK_SIZE:16}),system=new Sheep({scene});
const coat=document.querySelector('#coat'),growth=document.querySelector('#growth'),pace=document.querySelector('#pace');
let adult,lamb,time=0,phase=0,last=0;
function rebuild(){
    for(const m of [adult,lamb])if(m){scene.remove(m.group);for(const mat of m.faceMaterials.all)mat.dispose();}
    adult=system.createModel(coat.value);lamb=system.createModel(coat.value,{isBaby:true});
    adult.group.position.x=-.92;lamb.group.position.x=.92;scene.add(adult.group,lamb.group);
    adult.id=1;lamb.id=2;
}
coat.onchange=rebuild;rebuild();
new ResizeObserver(()=>{const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);camera.left=-Math.max(1.8,1.15*w/h);camera.right=-camera.left;camera.top=1.15;camera.bottom=-1.15;camera.updateProjectionMatrix();}).observe(canvas);
renderer.setAnimationLoop(ms=>{
    const dt=Math.min(.05,(ms-last)/1000);last=ms;time+=dt;
    const p=Number(growth.value)/100;applyLambGrowth(lamb,p);
    document.querySelector('#value').value=growth.value+'%';document.querySelector('#label').textContent=p===1?'Adulta':'Cordeiro';
    const speed=pace.value==='run'?1.55:pace.value==='walk'?.55:0;phase=strideAdvance(phase,speed*dt);
    for(const m of [adult,lamb]){
        m.group.rotation.y=.65+time*.25;
        const bob=applySheepLegPose(m,phase/(m.sizeScale??1),speed,speed?1:0);m.body.position.y=m.bodyY+bob;
        m.group.position.y=m.isBaby?lambBounce(phase,1,speed,p):0;
        applySheepFacePose(m,time,dt,.2,false);
    }
    renderer.render(scene,camera);
});