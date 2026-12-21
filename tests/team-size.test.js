import test from 'node:test';
import assert from 'node:assert/strict';
import {startSqlServer} from './sql-server.js';

test('team size: concurrent last seat, re-login, late joins and checkpoint 11',async t=>{
 const {url,db}=await startSqlServer(t,{voting:true});
 const post=async(path,body,token)=>{
  const response=await fetch(url+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  return {status:response.status,...await response.json()};
 };
 const join=(n,team_number=7)=>post('auth/login',{team_number,device_key:String(n).repeat(64),invite_code:'campus-test'});
 const users=[];
 for(let n=1;n<=5;n++){
  const u=await join(n);users.push(u);
  await post('team/name',{name:'隊員'+n},u.token);
  if(n<3)assert.equal((await post('team/ready',{ready:true},u.token)).code,'TEAM_SIZE');
 }
 const last=await Promise.all([join(6),join(7)]);
 assert.deepEqual(last.map(x=>x.status).sort(),[200,409]);
 const rejected=last.findIndex(x=>x.status===409);
 assert.equal(last[rejected].code,'TEAM_FULL');
 const sixth=last[1-rejected];users.push(sixth);
 assert.equal(sixth.player.player_code,'07-006');
 assert.equal((await join(1)).player.id,users[0].player.id);
 assert.equal((await join(6+rejected,8)).status,200);
 await post('team/name',{name:'第六名'},sixth.token);
 for(const u of users)assert.equal((await post('team/ready',{ready:true},u.token)).status,200);
 assert.equal((await join(8)).code,'TEAM_FULL');
 const a=users[0];
 for(const u of users)assert.equal((await post('team/vote',{round:1,candidate:a.player.id},u.token)).status,200);
 assert.equal((await join(8)).code,'TEAM_FULL');
 assert.equal((await join(1)).team.phase,'elected');
 assert.equal((await db.query("select last_number from public.team_player_counters where team_number=7")).rows[0].last_number,6);
 await db.query("insert into public.checkpoint_runs(team_id,phase,passed) values($1,'finished',true)",[a.team.id]);
 await db.query("insert into public.team_game_progress(team_id,completed_checkpoints) values($1,'[\"1\"]')",[a.team.id]);
 assert.equal((await post('game/enter',{checkpoint:11},a.token)).status,200);
});
