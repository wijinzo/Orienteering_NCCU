import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {startSqlServer} from './sql-server.js';
const password='late-name-admin-test-password';
async function setup(t){
 const s=await startSqlServer(t,{voting:true,config:{adminPassword:password}});
 const call=async(path,user,body)=>{const response=await fetch(s.url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(user?{Authorization:`Bearer ${user.token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};};
 const join=async key=>(await call('/api/auth/login',null,{team_number:3,device_key:key.repeat(64),invite_code:'campus-test'})).data;
 const a=await join('a'),b=await join('b'),third=await join('e');for(const [user,name] of [[a,'小花'],[b,'小樹'],[third,'小草']]){await call('/api/team/name',user,{name});}
 for(const user of [a,b,third])await call('/api/team/ready',user,{ready:true});
 return {...s,call,join,a,b,third};
}
test('late first-time naming during voting preserves identity, voters, ballots and other readiness',async t=>{
 const s=await setup(t);await s.call('/api/team/vote',s.a,{round:1,candidate:s.a.player.id});
 const late=await s.join('c'),before=(await s.call('/api/team',s.a)).data.team;
 assert.equal(before.phase,'voting');assert.equal(before.electors.length,3);
 const named=await s.call('/api/team/name',late,{name:'後來加入的人'});assert.equal(named.status,200);assert.equal(named.data.team.voted_count,1);assert.deepEqual(named.data.team.electors,before.electors);
 assert.equal(named.data.team.members.find(member=>member.id===s.a.player.id).ready,true);
 assert.equal((await s.call('/api/team/name',late,{name:'試著改名'})).status,409);
 const resumed=await s.join('c');assert.equal(resumed.player.id,late.player.id);assert.equal(resumed.player.player_code,late.player.player_code);assert.equal(resumed.team.members.find(member=>member.id===late.player.id).name,'後來加入的人');
 await s.call('/api/team/vote',s.third,{round:1,candidate:s.a.player.id});await s.call('/api/team/vote',s.b,{round:1,candidate:s.a.player.id});assert.equal((await s.call('/api/team',late)).data.team.leader_id,s.a.player.id);
});
test('rejoining an elected team can name its existing player without resetting games or relaxing admin eligibility',async t=>{
 const s=await setup(t);for(const user of [s.a,s.b,s.third])await s.call('/api/team/vote',user,{round:1,candidate:s.a.player.id});
 const entered=(await s.call('/api/game/enter',s.a,{checkpoint:1,code:'ABCDEFGH'})).data.run;
 for(const user of [s.a,s.b,s.third])await s.call('/api/game/choose',user,{checkpoint:1,run_id:entered.id,choice:'hint'});
 const late=await s.join('d'),resumed=await s.join('d');assert.equal(late.player.id,resumed.player.id);
 const admin=(await s.call('/api/admin/login',null,{password})).data;
 const action={action:'leader',request_id:randomUUID(),team_id:late.team.id,leader_id:late.player.id,expected_leader:s.a.player.id,reason:'驗證未命名仍不可接任'};
 assert.equal((await s.call('/api/admin/action',admin,action)).data.code,'INVALID_LEADER');
 const named=await s.call('/api/team/name',resumed,{name:'重新加入的小龍'});assert.equal(named.status,200);assert.equal(named.data.team.leader_id,s.a.player.id);assert.equal(named.data.team.phase,'elected');
 const current=(await s.call('/api/game?checkpoint=1',s.a)).data.run;assert.equal(current.id,entered.id);assert.equal(current.phase,'loading');assert.equal(current.total,3);assert.equal(current.choice,'hint');
 const original=(await s.call('/api/team',s.a)).data.team;assert.equal(original.members.find(member=>member.id===s.a.player.id).name,'小花');
 assert.equal((await s.call('/api/team/name',s.a,{name:'不能趁機改名'})).status,409);
 await s.db.exec('reset role;');await s.db.exec(await readFile(new URL('../supabase/late-names.sql',import.meta.url),'utf8'));await s.db.exec('set role anon;');
 await assert.rejects(s.db.query("select public.team_action('test-activity',$1,'name','{\"name\":\"越權\"}')",[late.player.id]),/permission denied/);
});
