import { configureVoxelObjectLighting, setVoxelObjectLight, voxelObjectMaterial, syncVoxelMaterialMap } from '../../world-lighting-effects.js';
import { heldLightWarmth } from '../../world-point-lights.js';

/** Materiais do avatar são exclusivos do jogador e compartilhados com as
 * cópias da manga/armadura em primeira pessoa. Itens usam cópias isoladas,
 * pois o original pode pertencer ao terreno, inventário ou outro mob. */
export function createPlayerLighting(THREE) {
    const uniform=Object.assign({value:new THREE.Vector2(1,0),hue:new THREE.Vector4(1,1,1,0)});
    const modelMaterials=new WeakSet(), heldCopies=new Map(), sharedCopies=new Map(), heldParts=[];
    const composed={sky:1,block:0,hue:null,hueStrength:0};
    let heldId=-1;
    function prepareModel(root) {
        root.traverse(part=>{
            if(!part.isMesh)return;
            for(const material of Array.isArray(part.material)?part.material:[part.material]){
                if(!voxelObjectMaterial(material)||modelMaterials.has(material))continue;
                modelMaterials.add(material);
                configureVoxelObjectLighting(material,uniform);
            }
        });
    }
    function clearHeld(){
        for(const {part,original,replacement} of heldParts)if(part.material===replacement)part.material=original;
        heldParts.length=0;
        heldId=-1;
        for(const [source,copy] of heldCopies)if(!sharedCopies.has(source))copy.dispose();
        heldCopies.clear();
    }
    function syncHeld(id,first,third) {
        if(id===heldId)return;
        clearHeld();heldId=id;
        const clone=source=>{
            if(!voxelObjectMaterial(source)||modelMaterials.has(source))return source;
            let copy=heldCopies.get(source);
            if(!copy){
                copy=sharedCopies.get(source)??source.clone();
                // A malha da mão não contém torchInfluence/furnaceFlame.
                // O efeito voxel do objeto substitui o hook de terreno,
                // sem modificar o material compartilhado.
                if(!sharedCopies.has(source))configureVoxelObjectLighting(copy,uniform,source);
                heldCopies.set(source,copy);
            }
            return copy;
        };
        const collect=part=>{
            if(!part.isMesh)return; // sprites da chama são auto-iluminados
            const original=part.material;
            const replacement=Array.isArray(original)?original.map(clone):clone(original);
            part.material=replacement;
            heldParts.push({part,original,replacement});
        };
        first?.traverse(collect);third?.traverse(collect);
    }
    function update(light, heldIntensity=0){
        // A contribuição direta da mão reaproveita a candela tremulante da
        // PointLight real, normalizada pelo pico dos itens que iluminam: não
        // soma energia ilimitadamente e não encosta no teto (o tremor do braço,
        // da manga e do item continua visível em vez de congelar saturado).
        const held=heldLightWarmth(heldIntensity);
        composed.sky=light.sky;
        composed.block=1-(1-light.block)*(1-held);
        composed.hue=light.hue; composed.hueStrength=light.hueStrength??0;
        setVoxelObjectLight(uniform,composed);
        for(const [source,copy] of heldCopies){
            copy.color.copy(source.color);
            if(copy.emissive){copy.emissive.copy(source.emissive);copy.emissiveIntensity=source.emissiveIntensity;}
            copy.opacity=source.opacity;
            syncVoxelMaterialMap(copy,source);
        }
    }
    function warmupMaterials(sources){
        const copies=[];
        for(const source of sources){
            if(!voxelObjectMaterial(source))continue;
            let copy=sharedCopies.get(source);
            if(!copy){copy=source.clone();configureVoxelObjectLighting(copy,uniform,source);sharedCopies.set(source,copy);}
            copies.push(copy);
        }
        return copies;
    }
    function dispose(){clearHeld();for(const copy of sharedCopies.values())copy.dispose();sharedCopies.clear();}
    return {prepareModel,syncHeld,update,clearHeld,warmupMaterials,dispose,uniform};
}
