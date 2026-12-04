import {pick} from './picker.mjs';
export function validScope(p){const q=p.queueScope;if(!q||!(q.allowed==='project'||(Array.isArray(q.allowed)&&q.allowed.every(x=>typeof x==='string')))||!Number.isInteger(q.limit)||q.limit<1||q.limit>100||!q.held||typeof q.held!=='object'||Array.isArray(q.held)||Object.values(q.held).some(v=>typeof v!=='string'||!v.trim()))throw Error('Invalid reviewed queue scope');return q;}
export async function decision(c,p,visited,reader=pick,{sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,stopped=()=>false}={}){
 const q=validScope(p);
 if(visited.length>=q.limit)return {next:null,reason:'ticket limit reached'};
 const gate=()=>{if(stopped())throw Error('Queue stop requested');if(now()>=p.deadline)throw Error('Queue deadline reached');};
 for(let attempt=0;;attempt++){
  gate();
  let result;
  try{result=await reader(c,{allowed:q.allowed,held:q.held,visited});}
  catch(e){
   // Repeat only the ticket-source read. Never repeat worker submission or tool effects.
   const msg=e.stderr||e.message||'';
   if(attempt>=2||!/(?:HTTP\s+(?:502|503|504)\b|ECONNRESET|ETIMEDOUT|EAI_AGAIN|TLS handshake timeout|connection reset by peer|Issue list changed; retry read)/i.test(msg))throw e;
   gate();const delay=250*2**attempt;if(now()+delay>=p.deadline)throw Error('Queue deadline reached');
   await sleep(delay);continue;
  }
  gate();return result;
 }
}
export function instruction(x){return 'Current ticket selected by the project queue: '+x.url+'. Work only within the admission below and all product holds. Read the latest handback before any write; if it is stale, held, already fulfilled or unauthorised, record the reason and mark this ticket blocked or done. Do not work other tickets yourself. Use work_loop ready only for unfinished work on this ticket; done or blocked advances the queue. A project-wide pause uses paused.';}

// Only an unfinished, still eligible ticket may be resumed under a saved admission.
export async function verifyQueueResume(c,p,state,reader=pick){
 const q=validScope(p),id=state.queueCurrent?.id,visited=state.queueVisited;
 if(state.queueRequest!==p.requestId||!id||!Array.isArray(visited)||visited.at(-1)!==id||new Set(visited).size!==visited.length||visited.length>q.limit)throw Error('Queue checkpoint mismatch');
 if(q.allowed!=='project'&&!q.allowed.includes(id))throw Error('Saved ticket outside admitted scope');
 const d=await decision(c,{...p,queueScope:{...q,allowed:[id]}},visited.slice(0,-1),reader);
 if(d.next?.id!==id||d.next.url!==state.queueCurrent.url)throw Error('Saved ticket is no longer eligible; reconcile before resuming');
}
