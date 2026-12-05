import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const repoRE=/^[\w.-]+\/[\w.-]+$/;
const norm=v=>String(v??'').trim().toLowerCase();
const priority=v=>({urgent:0,high:1,medium:2,normal:2,low:3}[norm(v)]??(/^(?:p)?\d+$/.test(norm(v))?Number(norm(v).replace(/^p/,'')):Infinity));
export async function gh(args,{host}={}){
 if(host&&args[0]==='api')args=[...args,'--hostname',host];
 const r=await exec('gh',args,{timeout:25000,maxBuffer:16*1024*1024,env:{...process.env,GH_PROMPT_DISABLED:'1',...(host?{GH_HOST:host}:{})}});
 return JSON.parse(r.stdout);
}
export async function source(c,api=gh){
 const q=c.queue;if(!q)throw Error('No ticket source registered');
 if(q.local){const folder=path.resolve(c.cwd,q.local),files=(await fs.readdir(folder,{withFileTypes:true})).filter(x=>x.isFile()).map(x=>x.name).filter(x=>/^[\w-]+\.md$/.test(x)).sort();return files.map((x,i)=>({id:x,url:path.join(folder,x),rank:i,labels:[],blockers:[],status:'local',local:true}));}
 if(!repoRE.test(q.repo))throw Error('Invalid repository');
 const [owner,repo]=q.repo.split('/');
 const board=async()=>{if(!q.board)return null;
 const b=await api(['project','item-list',String(q.board),'--owner',owner,'--limit','10000','--format','json']);
 if(!Array.isArray(b.items)||!Number.isSafeInteger(b.totalCount)||b.items.length!==b.totalCount||b.items.some(x=>!x.content?.type||x.content.type==='REDACTED'||x.content.type==='Redacted'))throw Error('Incomplete project board');
 const cards=b.items.flatMap((x,i)=>x.content.repository===q.repo&&x.content.type==='Issue'?[[x.content.number,{...x,rank:i}]]:[]);const m=new Map(cards);if(m.size!==cards.length||cards.some(([n])=>!Number.isSafeInteger(n)||n<1))throw Error('Ambiguous project board');return m};
 const issues=async()=>{let cursor=null,out=[],count;const seen=new Set();do{
 const query='query($owner:String!,$repo:String!,$cursor:String){repository(owner:$owner,name:$repo){issues(first:75,states:OPEN,after:$cursor){totalCount pageInfo{endCursor hasNextPage} nodes{number url labels(first:100){totalCount nodes{name}} blockedBy(first:100){totalCount nodes{state url}}}}}}';
 const r=await api(['api','graphql','-f','query='+query,'-f','owner='+owner,'-f','repo='+repo,...cursor?['-f','cursor='+cursor]:[]]);
 const page=r?.data?.repository?.issues;if(r.errors||!page||!Array.isArray(page.nodes)||typeof page.pageInfo?.hasNextPage!=='boolean'||!Number.isSafeInteger(page.totalCount)||page.totalCount<0)throw Error('Incomplete issues');
 count??=page.totalCount;if(count!==page.totalCount)throw Error('Issue list changed; retry read');
 out.push(...page.nodes);cursor=page.pageInfo.hasNextPage?page.pageInfo.endCursor:null;if(page.pageInfo.hasNextPage&&(!cursor||seen.has(cursor)))throw Error('Incomplete issue pagination');seen.add(cursor);
 }while(cursor);if(out.length!==count||new Set(out.map(x=>x.number)).size!==count)throw Error('Incomplete issue set');return out;};
 const [b,rows]=await Promise.all([board(),issues()]);
 return rows.map(x=>{if(!Number.isSafeInteger(x.number)||x.number<1||x.url?.toLowerCase()!==('https://github.com/'+q.repo+'/issues/'+x.number).toLowerCase()||!Array.isArray(x.labels?.nodes)||x.labels.nodes.some(l=>typeof l?.name!=='string'||!l.name.trim())||!Array.isArray(x.blockedBy?.nodes)||x.labels.nodes.length!==x.labels.totalCount||x.blockedBy.nodes.length!==x.blockedBy.totalCount||x.blockedBy.nodes.some(d=>!d?.state||!d.url))throw Error('Incomplete dependencies or labels');
 const a=b?.get(x.number),labels=x.labels.nodes.map(l=>norm(l.name));
 return {id:String(x.number),url:x.url,labels,blockers:x.blockedBy.nodes.filter(d=>d.state!=='CLOSED').map(d=>d.url),status:norm(a?.status),lifecycle:norm(a?.lifecycle),priority:a?.priority??labels.find(l=>/^p\d+$/.test(l)),sequence:a?.sequence,rank:a?.rank??x.number,unboarded:!!b&&!a,board:!!b};});
}
// A GitHub state ranks work. It never supplies execution authority.
// A scoped grant can authorise a set of tickets or the full board under its written operating limits.
export function choose(rows,{allowed,held={},visited=[]}={}){
 if(allowed!==undefined&&allowed!=='project'&&!Array.isArray(allowed))throw Error('Bad queue scope');
 const skipped=[],ok=[];
 const seq=x=>typeof x==='number'&&Number.isFinite(x)?x:Infinity;
 for(const x of [...rows].sort((a,b)=>priority(a.priority)-priority(b.priority)||seq(a.sequence)-seq(b.sequence)||a.rank-b.rank||a.id.localeCompare(b.id))){
 const deny=x.labels?.find(l=>/^(?:(?:status|state)\s*:\s*)?(?:blocked|on hold|hold|paused|needs[- ]human|needs[- ]review|in review|awaiting review|quarantined|wontfix|do not start)$/.test(l.replace(/[-_]+/g,' ')));
 const why=held[x.id]|| (visited.includes(x.id)?'already handled in this admission':null)|| (x.blockers.length?'depends on '+x.blockers.join(', '):null)||deny||(x.unboarded?'missing board membership':null)||(x.board&&!['todo','ready','in progress','in-progress'].includes(x.status)?'board status: '+(x.status||'unset'):null)||(['paused','accepted','waiting approval','quarantined','blocked','in review','completed'].includes(x.lifecycle)?'lifecycle: '+x.lifecycle:null)||(Array.isArray(allowed)&&!allowed.includes(x.id)?'outside admitted scope':null);
 if(why)skipped.push({id:x.id,reason:why});else ok.push(x);
 }
 return {next:ok[0]?{id:ok[0].id,url:ok[0].url}:null,remaining:ok.map(x=>x.id),skipped};
}
export async function pick(c,policy){return choose(await source(c),policy);}
