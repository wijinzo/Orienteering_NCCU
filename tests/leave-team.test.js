import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startSqlServer} from './sql-server.js';

test('leave removes wrong registration, invalidates tokens, releases device and resets readiness without reusing numbers',async t=>{
 const {url,db}=await startSqlServer(t);
 const migration=await readFile(new URL('../supabase/leave-team.sql',import.meta.url),'utf8');
 await db.exec('reset role;');await db.exec(migration);await db.exec('set role service_role;');
 const call=async(path,token,body)=>{const res=await fetch(url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:res.status,data:await res.json()};};
 const join=async(key,team=1)=>(await call('/api/auth/login',null,{team_number:team,device_key:key.repeat(64),invite_code:'campus-test'})).data;
 const a=await join('a'),b=await join('b');
 await call('/api/team/name',a.token,{name:'小龍'});await call('/api/team/ready',a.token,{ready:true});
 assert.equal((await call('/api/team/leave',null,{confirm:true})).status,401);
 assert.equal((await call('/api/team/leave',b.token,{confirm:false})).status,400);
 assert.equal((await call('/api/team/leave',b.token,{confirm:true,player_id:a.player.id})).status,400);
 const other=await db.query("select public.leave_team('other-activity',$1) r",[b.player.id]);assert.equal(other.rows[0].r.left,true);
 assert.equal((await call('/api/me',b.token)).status,200);
 assert.equal((await call('/api/team/leave',b.token,{confirm:true})).status,200);
 assert.equal((await call('/api/me',b.token)).status,401);
 const team=(await call('/api/team',a.token)).data.team;
 assert.equal(team.members.length,1);assert.equal(team.members[0].id,a.player.id);assert.equal(team.members[0].ready,false);
 const replacement=await join('b',4);assert.equal(replacement.player.player_code,'04-001');assert.notEqual(replacement.player.id,b.player.id);
 assert.equal((await call('/api/team/leave',replacement.token,{confirm:true})).status,200);
 const newB=await join('b');assert.equal(newB.player.player_code,'01-003');
 assert.equal((await db.query('select count(*)::int n from public.player_progress where player_id=$1',[b.player.id])).rows[0].n,0);
 await db.exec('reset role;set role anon;');
 await assert.rejects(db.query("select public.leave_team('test-activity',$1)",[a.player.id]),/permission denied/);
});

test('leave during captain voting restarts remaining ballots; stale votes and post-election departure are blocked',async t=>{
 const {url}=await startSqlServer(t);
 const call=async(path,token,body)=>{const res=await fetch(url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:res.status,data:await res.json()};};
 const join=async key=>(await call('/api/auth/login',null,{team_number:2,device_key:key.repeat(64),invite_code:'campus-test'})).data;
 const players=await Promise.all(['c','d','e','f'].map(join));
 for(const [i,p] of players.entries()){await call('/api/team/name',p.token,{name:'玩家'+i});await call('/api/team/ready',p.token,{ready:true});}
 const [a,b,c,d]=players;await call('/api/team/vote',b.token,{round:1,candidate:a.player.id});
 await call('/api/team/leave',a.token,{confirm:true});
 const state=(await call('/api/team',b.token)).data.team;
 assert.equal(state.phase,'voting');assert.equal(state.round,2);assert.equal(state.voted_count,0);assert.equal(state.electors.length,3);assert.ok(!state.candidates.includes(a.player.id));
 assert.equal((await call('/api/team/vote',c.token,{round:1,candidate:b.player.id})).status,409);
 for(const p of [b,c,d])assert.equal((await call('/api/team/vote',p.token,{round:2,candidate:b.player.id})).status,200);
 assert.equal((await call('/api/team/leave',c.token,{confirm:true})).data.code,'TEAM_LOCKED');
 assert.equal((await call('/api/me',c.token)).status,200);
 assert.equal((await call('/api/team',c.token)).data.team.leader_id,b.player.id);
});

test('dropping below three cancels voting and invalidates stale votes after refilling',async t=>{
 const {url}=await startSqlServer(t);
 const call=async(path,body,user)=>{
  const res=await fetch(url+'/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+user.token}:{})},body:JSON.stringify(body)});
  return res.json();
 };
 const join=key=>call('auth/login',{team_number:1,device_key:key.repeat(64),invite_code:'campus-test'});
 const users=await Promise.all(['a','b','c'].map(join));
 const ready=async()=>{
  for(const [i,u] of users.entries()){
   await call('team/name',{name:'隊員'+i},u);
   await call('team/ready',{ready:true},u);
  }
 };
 await ready();
 const [a,b,c]=users;
 assert.equal((await call('team',undefined,a)).team.phase,'voting');
 await call('team/leave',{confirm:true},c);
 const after=(await call('team',undefined,a)).team;
 assert.equal(after.phase,'lobby');assert.ok(after.members.every(m=>!m.ready));
 users[2]=await join('d');await ready();
 const round=(await call('team',undefined,a)).team.round;
 assert.equal(round,2);
 assert.ok((await call('team/vote',{round:1,candidate:b.player.id},a)).error);
});
