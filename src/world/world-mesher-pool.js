import { meshVersionOf,compareMeshPriority,meshSnapshotTransfers,meshResultTransfers,createDirtyMeshSelector,
    MAX_MESH_UPLOADS_PER_FRAME,MESH_UPLOAD_BUDGET_MS } from './world-mesher.js';

export const MAX_MESHER_WORKERS=4;
export const MESH_POOL_RECYCLE_BYTES=32*1024*1024;
export function mesherPoolSize(cores=globalThis.navigator?.hardwareConcurrency,override){
    const available=Number.isFinite(cores)&&cores>0?Math.floor(cores):4;
    const recommended=Math.max(1,available-2); // reserva jogo e terreno
    const requested=Number.isFinite(override)&&override>0?Math.floor(override):recommended;
    return Math.max(1,Math.min(MAX_MESHER_WORKERS,requested));
}

// `requestIdleCallback` só existe no navegador; `setTimeout` cobre o resto e o
// Node dos testes. O retorno de ambos é uma função de cancelamento.
function defaultWarmupScheduler(callback,delayMs){
    if(typeof globalThis.requestIdleCallback==='function'){
        const id=globalThis.requestIdleCallback(callback,{timeout:Math.max(1,delayMs)});
        return()=>globalThis.cancelIdleCallback?.(id);
    }
    const id=setTimeout(callback,Math.max(0,delayMs));
    return()=>clearTimeout(id);
}

const INPUT_KEYS=['voxels','sky','light','states','hue','lightRgb'];
const inputArrayForKey=(key,buffer)=>key==='lightRgb'?new Uint16Array(buffer):new Uint8Array(buffer);
function mesherWorkerUrl(){
    const url=new URL('./world-mesher-worker.js',import.meta.url);
    const v=new URL(import.meta.url).searchParams.get('v');
    if(v)url.searchParams.set('v',v);
    return url;
}
/** HIGH preempta a fila NORMAL, não aborta trabalho CPU já em execução.
 * Um slot por worker, snapshots apenas no despacho; pump e drain por frame. */
export function createMesherPool({
    size,cores,workerFactory=()=>new Worker(mesherWorkerUrl(),{type:'module'}),
    current,eligible=()=>true,snapshot,apply,redirty=()=>{},now=()=>performance.now(),
    timeoutMs=20000,
    // Warmup escalonado: com `staggered`, nasce só 1 worker e os demais entram
    // aos poucos. `scheduleWarmup` é injetável para o teste controlar o relógio
    // sem esperar timers de verdade.
    staggered=false,scheduleWarmup=defaultWarmupScheduler,warmupGapMs=150,
    // Envolvido por fora: o coordenador **não** substitui as filas nem o
    // snapshot; ele só responde "posso despachar NORMAL agora?" e "quantos
    // jobs simultâneos?". Sem coordenador, o comportamento é o de antes.
    coordinator=null,
}){
    const capacity=mesherPoolSize(cores,size);
    const slots=[],high=new Set(),normal=new Set(),highReady=new Map(),normalReady=new Map(),inFlight=new Map();
    let nextId=1,disposed=false,completed=0,recycled=0,stale=0,failed=0,poolReused=0,totalMs=0,timed=0;
    let pcx=0,pcz=0,visible=null;
    const visibleNow=c=>visible?visible(c):true;
    const canPick=c=>current(c)&&!inFlight.has(c)&&eligible(c,pcx,pcz);
    const highSelector=createDirtyMeshSelector(high,canPick,visibleNow,now);
    const normalSelector=createDirtyMeshSelector(normal,canPick,visibleNow,now);
    function wake(){highSelector.invalidate();normalSelector.invalidate();}
    const readyCount=()=>highReady.size+normalReady.size;
    function workerCount(){let count=0;for(const slot of slots)if(slot.worker)count++;return count;}
    const valid=job=>!job.cancelled&&current(job.chunk)&&meshVersionOf(job.chunk)===job.version&&job.chunk.appliedMeshRevision!==job.version;
    function recycle(job){
        const worker=job.slot.worker;
        if(!worker||!job.pooled)return;
        const transfer=meshResultTransfers(job.result);
        if(!transfer.length)return;
        try{worker.postMessage({kind:'recycle',result:job.result},transfer);recycled++;}
        catch{ /* buffers exclusivos podem ser coletados sem afetar a geometria */ }
    }
    function removeReady(chunk){
        const job=highReady.get(chunk)??normalReady.get(chunk);
        if(!job)return null;
        highReady.delete(chunk);normalReady.delete(chunk);
        return job;
    }
    function hasCurrent(chunk){
        const version=meshVersionOf(chunk);
        return high.has(chunk)||normal.has(chunk)||inFlight.get(chunk)?.version===version||
            (highReady.get(chunk)??normalReady.get(chunk))?.version===version;
    }
    function enqueue(chunk,priority=chunk.meshPriority??0){
        if(disposed||!workerCount()||!current(chunk))return false;
        chunk.meshPriority=Math.max(chunk.meshPriority??0,priority);
        const queued=high.has(chunk)||normal.has(chunk);
        const ready=highReady.get(chunk)??normalReady.get(chunk);
        if(ready){
            if(valid(ready)){
                if(chunk.meshPriority>=1&&normalReady.has(chunk)){
                    normalReady.delete(chunk);highReady.set(chunk,ready);
                }
                return true;
            }
            removeReady(chunk);stale++;recycle(ready);
        }
        if(inFlight.get(chunk)?.version===meshVersionOf(chunk))return true;
        if(chunk.appliedMeshRevision===meshVersionOf(chunk))return true;
        if(chunk.meshPriority>=1){normal.delete(chunk);high.add(chunk);}
        else if(!queued)normal.add(chunk);
        wake();return true;
    }
    function requeue(chunk){
        if(!disposed&&current(chunk)&&chunk.appliedMeshRevision!==meshVersionOf(chunk)){
            if(!enqueue(chunk))redirty(chunk);
        }
    }
    // O chunk pode sair antes da resposta do worker. O slot continua ocupado
    // até a resposta (ou timeout), mas o job nunca volta à fila nem à cena.
    function cancelChunk(chunk){
        const version=meshVersionOf(chunk)+1;
        chunk.meshVersion=chunk.revision=version;
        high.delete(chunk);normal.delete(chunk);
        const active=inFlight.get(chunk);
        if(active)active.cancelled=true;
        const job=removeReady(chunk);
        if(job){stale++;recycle(job);}
        wake();
    }
    function invalidate(chunk){
        if(current(chunk)){enqueue(chunk);return;}
        cancelChunk(chunk);
    }
    function stopSlot(slot){
        const worker=slot.worker;slot.worker=null;
        if(worker){worker.onmessage=worker.onerror=worker.onmessageerror=null;worker.terminate();}
        const job=slot.job;slot.job=null;slot.scratch={};
        if(job)inFlight.delete(job.chunk);
        return job;
    }
    function fail(slot,event){
        if(!slot.worker)return;
        event?.preventDefault?.();failed++;
        const job=stopSlot(slot);
        if(job&&!job.cancelled)requeue(job.chunk);
        if(!workerCount()){
            for(const chunk of high)requeue(chunk);
            for(const chunk of normal)requeue(chunk);
            for(const ready of highReady.values())requeue(ready.chunk);
            for(const ready of normalReady.values())requeue(ready.chunk);
            high.clear();normal.clear();highReady.clear();normalReady.clear();
        }
        wake();
    }
    function receive(slot,data){
        const job=slot.job;
        if(disposed||!job||data?.jobId!==job.id)return;
        if(data.error||!data.result||(data.meshVersion??data.result.meshVersion??data.result.revision)!==job.version||
            (data.result.meshVersion??data.result.revision)!==job.version){fail(slot);return;}
        slot.job=null;inFlight.delete(job.chunk);completed++;
        const scratchBuffers=new Set();
        for(const key of INPUT_KEYS){
            const buffer=data.snapshotBuffers?.[key]?.buffer;
            if(!(buffer instanceof ArrayBuffer)||!buffer.byteLength||scratchBuffers.has(buffer))continue;
            scratchBuffers.add(buffer);slot.scratch[key]=inputArrayForKey(key,buffer);
        }
        if(Number.isFinite(data.poolReused)){poolReused+=Math.max(0,data.poolReused-slot.reused);slot.reused=data.poolReused;}
        if(Number.isFinite(data.meshingMs)&&data.meshingMs>=0){totalMs+=data.meshingMs;timed++;}
        job.result=data.result;job.pooled=data.pooled;
        if(valid(job)){
            high.delete(job.chunk);normal.delete(job.chunk);
            (job.chunk.meshPriority>=1?highReady:normalReady).set(job.chunk,job);
        }else{stale++;recycle(job);if(!job.cancelled)requeue(job.chunk);}
        wake();
    }
    // Cria um slot e sobe o worker. Devolve `false` quando a fábrica falhou —
    // quem chama decide se para o warmup ou tenta o próximo.
    function spawnSlot(index){
        const slot={worker:null,job:null,scratch:{},reused:0};
        try{
            const worker=workerFactory(index);slot.worker=worker;
            worker.onmessage=({data})=>receive(slot,data);
            worker.onerror=event=>fail(slot,event);worker.onmessageerror=event=>fail(slot,event);
            slots.push(slot);
            syncCoordinator();
            return true;
        }catch{stopSlot(slot);return false;}
    }
    // Timers/callbacks pendentes do warmup. `cancelWarmup` esvazia esta lista,
    // então `dispose()` durante o carregamento não deixa worker órfão nascendo
    // depois que o jogador voltou ao menu.
    const warmupCancels=[];
    function cancelWarmup(){
        while(warmupCancels.length){
            const cancel=warmupCancels.pop();
            try{cancel();}catch{/* já disparado */ }
        }
    }
    if(staggered&&capacity>1){
        // Boot imediato com **um** worker: o spawn precisa de malha já no
        // primeiro quadro, sem competir com o parse dos módulos de todos os
        // outros workers ao mesmo tempo.
        if(!spawnSlot(0)){/* sem workers: o jogo cai no mesher síncrono */}
        else if(!disposed){
            for(let i=1;i<capacity;i++){
                const cancel=scheduleWarmup(()=>{
                    if(disposed){cancelWarmup();return;}
                    spawnSlot(i);
                },warmupGapMs*i);
                if(typeof cancel==='function')warmupCancels.push(cancel);
            }
        }
    }else{
        for(let i=0;i<capacity;i++){if(!spawnSlot(i))break;}
    }
    function pump(x,z,deadline=Infinity,frustum=null){
        if(disposed)return 0;
        if(x!==pcx||z!==pcz||frustum!==visible){pcx=x;pcz=z;visible=frustum;wake();}
        for(const slot of slots)if(slot.job&&now()-slot.job.started>timeoutMs)fail(slot);
        // Orçamento do coordenador: o teto de jobs simultâneos cai de 2 para 1
        // sob pressão, e o NORMAL pode ser cadência ou bloqueado (save crítico).
        const perWorker=coordinator?coordinator.maxInFlightPerWorker():2;
        const cap=perWorker*capacity;
        const normalBlocked=coordinator?!coordinator.allowsNormal():false;
        let normalSent=0;
        let sent=0;
        for(const slot of slots){
            if(now()>=deadline||readyCount()+inFlight.size>=cap)break;
            if(!slot.worker||slot.job)continue;
            let chunk=highSelector.next(pcx,pcz,deadline);
            // Só recorre ao NORMAL quando não há HIGH pendente e o coordenador
            // permite. HIGH nunca é retido: quebrar bloco tem que responder.
            // `high.size` vazio já significa "nada de HIGH esperando slot". Um
            // HIGH **pronto** (em `highReady`) não é impedimento: ele está
            // esperando upload, não worker, e sem esta checagem o NORMAL
            // ficaria parado atrás de uma fila que já foi vazia.
            if(!chunk&&!normalBlocked&&!high.size){
                if(coordinator&&normalSent>=coordinator.normalAllowance()){
                    // Cadência batida: para o pump deste quadro; o próximo
                    // frame reabre a janela.
                    break;
                }
                chunk=normalSelector.next(pcx,pcz,deadline);
                if(chunk)normalSent++;
            }
            if(!chunk||now()>=deadline){if(chunk)wake();break;}
            high.delete(chunk);normal.delete(chunk);wake();
            let packet;
            try{packet=snapshot(chunk,slot.scratch);}
            catch{requeue(chunk);break;}
            // A decoração pode ter corrigido voxels e reativado esta entrada.
            high.delete(chunk);normal.delete(chunk);wake();
            const version=packet.meshVersion??packet.revision;
            if(!current(chunk)||version!==meshVersionOf(chunk)){requeue(chunk);continue;}
            const job={id:nextId++,chunk,version,slot,started:now()};
            slot.job=job;inFlight.set(chunk,job);
            try{
                const transfer=meshSnapshotTransfers(packet); // Set no coletor compartilhado
                slot.worker.postMessage({kind:'build',jobId:job.id,meshVersion:version,snapshot:packet,
                    poolBytes:Math.floor(MESH_POOL_RECYCLE_BYTES/capacity)},transfer);
                slot.scratch={};sent++;
            }catch{fail(slot);}
        }
        return sent;
    }
    function pickReady(queue,x,z,frustum){
        let best=null;
        for(const job of queue.values())if(!best||compareMeshPriority(job.chunk,best.chunk,x,z,frustum)<0)best=job;
        if(best)queue.delete(best.chunk);
        return best;
    }
    function drain(x,z,max=MAX_MESH_UPLOADS_PER_FRAME,budget=MESH_UPLOAD_BUDGET_MS,frustum){
        if(disposed||max<=0)return 0;
        const start=now();let count=0;
        while(readyCount()&&count<max){
            const urgent=count===0&&highReady.size>0;
            if(!urgent&&now()-start>=budget)break;
            const job=pickReady(highReady,x,z,frustum)??pickReady(normalReady,x,z,frustum);
            if(!valid(job)){stale++;recycle(job);if(!job.cancelled)requeue(job.chunk);continue;}
            try{if(apply(job.chunk,job.result)!==false)count++;}
            finally{recycle(job);}
        }
        return count;
    }
    // Registro só depois do warmup: `workerCount()` lê `slots`, que precisa
    // existir antes. Com warmup escalonado o número real cresce depois, e quem
    // atualiza é `setPoolActive` — mas o alvo já está correto desde aqui.
    function syncCoordinator(){
        coordinator?.setPoolActive?.('mesher',workerCount());
    }
    coordinator?.registerPool?.('mesher',{active:workerCount(),target:capacity});
    syncCoordinator();
    function dispose(){
        if(disposed)return;
        disposed=true;
        // Antes de tudo: nenhum worker novo pode nascer depois deste ponto.
        cancelWarmup();
        coordinator?.unregisterPool?.('mesher');
        for(const slot of slots)stopSlot(slot);
        high.clear();normal.clear();highReady.clear();normalReady.clear();inFlight.clear();wake();
    }
    return {enqueue,invalidate,cancelChunk,hasCurrent,pump,drain,dispose,terminate:dispose,
        get available(){return !disposed&&workerCount()>0;},
        get pending(){return high.size+normal.size+inFlight.size+readyCount();},
        get stats(){return {available:this.available,workers:workerCount(),busy:inFlight.size,
            high:high.size,normal:normal.size,highReady:highReady.size,normalReady:normalReady.size,
            pending:this.pending,completed,recycled,stale,failed,poolReused,averageMs:timed?totalMs/timed:0};},
    };
}
