import test from 'node:test';
import assert from 'node:assert/strict';
import { startSqlServer } from './sql-server.js';

test('real SQL/API: auto assignment, idempotent concurrent joins, names before ready, election and reconnect',async(t)=>{
 const {url,db}=await startSqlServer(t);
 async function call(path,{body,token}={}){const response=await fetch(url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};}
 const signup=key=>call('/api/auth/login',{body:{team_number:3,device_key:key.repeat(64),invite_code:'campus-test'}});
 const same=await Promise.all([signup('a'),signup('a')]);assert.equal(same[0].data.player.id,same[1].data.player.id);
 const a=same[0].data,b=(await signup('b')).data;
 assert.equal(a.player.player_code,'03-001');assert.equal(b.player.player_code,'03-002');assert.equal(a.team.phase,'lobby');
 assert.equal((await call('/api/team/ready',{token:a.token,body:{ready:true}})).status,409);
 assert.equal((await call('/api/team/name',{token:a.token,body:{name:'指南山小隊員'}})).status,200);
 await call('/api/team/ready',{token:a.token,body:{ready:true}});
 const c=(await signup('c')).data;
 let state=(await call('/api/team',{token:a.token})).data.team;
 assert.ok(state.members.every(m=>!m.ready));
 await call('/api/team/name',{token:b.token,body:{name:'小花'}});await call('/api/team/name',{token:c.token,body:{name:'小樹'}});
 await Promise.all([a,b,c].map(p=>call('/api/team/ready',{token:p.token,body:{ready:true}})));
 state=(await call('/api/team',{token:a.token})).data.team;assert.equal(state.phase,'voting');
 const late=(await signup('d')).data;
 assert.equal(late.team.electors.length,3);
 const votes=await Promise.all([a,b,c].map(p=>call('/api/team/vote',{token:p.token,body:{round:1,candidate:b.player.id}})));
 assert.ok(votes.every(r=>r.status===200));
 state=(await call('/api/team',{token:a.token})).data.team;assert.equal(state.phase,'elected');assert.equal(state.leader_id,b.player.id);
 assert.equal((await signup('a')).data.player.id,a.player.id);
 assert.equal((await signup('a')).data.team.leader_id,b.player.id);
 assert.equal((await call('/api/auth/login',{body:{team_number:4,device_key:'a'.repeat(64),invite_code:'campus-test'}})).status,409);
 for(const n of [1,10]){const r=await call('/api/auth/login',{body:{team_number:n,device_key:String(n===1?'e':'f').repeat(64),invite_code:'campus-test'}});assert.equal(r.status,200);assert.equal(Number(r.data.team.code),n);}
 await db.exec('reset role;set role anon;');
 await assert.rejects(db.query('select * from public.player_devices'),/permission denied/);
 await assert.rejects(db.query("select public.register_team_player('test-activity',1,$1)",['f'.repeat(64)]),/permission denied/);
});
