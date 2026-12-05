import { buildChunkMeshBuffers,meshResultTransfers } from './world-mesher.js';

const scratch={};
self.onmessage=({data})=>{
    try{
        const result=buildChunkMeshBuffers(data.snapshot,scratch);
        self.postMessage({jobId:data.jobId,result},meshResultTransfers(result));
    }catch(error){
        self.postMessage({jobId:data.jobId,error:String(error)});
    }
};
