import assert from 'node:assert/strict';import {choose,source} from './picker.mjs';import {decision} from './queue-run.mjs';
const r=(id,more={})=>({id,url:'https://example.org/'+id,rank:+id,labels:[],blockers:[],status:'todo',board:true,...more});
const rows=[r('1',{priority:'P0'}),r('2',{priority:'P0',blockers:['1']}),r('3',{priority:'P1',sequence:2}),r('4',{priority:'P1',sequence:1}),r('5',{status:'blocked'}),r('6',{unboarded:true}),r('7',{labels:['needs-review']})];
const p={queueScope:{allowed:'project',held:{1:'requires review'},limit:2}};const reader=(_,opts)=>choose(rows,opts);
assert.equal((await decision({},p,[],reader)).next.id,'4');assert.equal((await decision({},p,['4'],reader)).next.id,'3');assert.equal((await decision({},p,['4','3'],reader)).next,null);
assert.deepEqual(choose(rows,{allowed:[]}).remaining,[]);assert.deepEqual(choose(rows.reverse(),{held:p.queueScope.held}).remaining,['4','3']);
await assert.rejects(source({queue:{repo:'o/r'}},async()=>({errors:['unavailable']})));
console.log('PASS: priority, sequence, held, dependent, board and label exclusions, stable order, scoped allow-list, consumed tickets, finite cap and unreadable source.');
