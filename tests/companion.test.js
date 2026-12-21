import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startSqlServer} from './sql-server.js';

test('arrival, custom voting, isolated chat and call claims',async t=>{
 let replies=0,chats=0;
 const {url,db}=await startSqlServer(t,{voting:true,companionAI:async(task,input)=>{if(task==='classify')return input.message==='哈哈'?'unknown':Object.keys(input.options)[0];if(task==='reply'){replies++;return '好呀！';} chats++;if(chats===1)throw Error('offline');return '你好！';}});
 const call=async(path,token,body)=>{const response=await fetch(url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};};
 const users=[];for(let i=0;i<3;i++){const u=(await call('/api/auth/login',null,{team_number:1,device_key:String(i+1).repeat(64),invite_code:'campus-test'})).data;users.push(u);await call('/api/team/name',u.token,{name:'玩家'+i});}
 for(const u of users)await call('/api/team/ready',u.token,{ready:true});for(const u of users)await call('/api/team/vote',u.token,{round:1,candidate:users[0].player.id});
 const [a,b,c]=users,team=(await db.query('select team_id from public.team_members where player_id=$1',[a.player.id])).rows[0].team_id;

 const enter=(user,checkpoint)=>call('/api/game/enter',user.token,{checkpoint});
 const rpc=async(user,op,body={})=>(await call('/api/companion/'+op,user.token,body)).data;
 assert.equal((await enter(b,3)).status,409);
 assert.equal((await enter(a,13)).status,409);
 assert.equal((await enter(a,10)).status,409);
 const run=(await enter(a,3)).data.run;
 assert.equal((await enter(a,3)).data.run.id,run.id);
 const scene={checkpoint:3,run_id:run.id,vote_round:1,message:'真的要彈出去？'};
 assert.ok((await rpc(b,'preview',scene)).error);
 assert.ok((await rpc(a,'preview',{...scene,message:'哈哈'})).error);
 const preview=await rpc(a,'preview',scene);
 assert.equal(preview.choice,'egg',JSON.stringify(preview));
 assert.equal((await db.query('select count(*)::int n from public.story_ballots')).rows[0].n,0);
 const choose=async(u,body)=> (await call('/api/game/choose',u.token,body)).data;
 const opening=await choose(a,{...scene,...preview});
 assert.equal(opening.run.custom.message,scene.message);
 assert.equal(opening.run.ballot.phase,'open');
 assert.ok((await rpc(a,'preview',scene)).error);
 await choose(b,{...scene,choice:'care'});
 const lost=await choose(c,{...scene,choice:'care'});
 assert.equal(lost.run.choice,'care');assert.equal(lost.run.custom,undefined);assert.equal(replies,0);
 const progress=ids=>db.query('update public.team_game_progress set completed_checkpoints=$2::jsonb where team_id=$1',[team,JSON.stringify(ids)]);
 await progress(['2','5','3','6','8']);
 assert.deepEqual((await rpc(a,'history')).calls,[]);
 for(const checkpoint of [7,13]){
  const r=(await enter(a,checkpoint)).data.run;
  const data={checkpoint,run_id:r.id,vote_round:1,message:'我來幫忙！'};
  const chosen=await rpc(a,'preview',data);
  assert.equal(chosen.choice,'help');
  await choose(b,{...data,choice:'help'});
  await choose(a,{...data,...chosen});
  const win=await choose(c,{...data,choice:'tease'});
  assert.equal(win.run.custom.reply,'好呀！',JSON.stringify(win));
  assert.equal((await call('/api/game?follow=1',b.token)).data.run.custom.reply,'好呀！');
 }
 assert.equal(replies,2);
 await progress(['2','5','7','13','6','8','9']);
 const prompt=()=>rpc(a,'prompt',{milestone:3});
 assert.deepEqual((await Promise.all([prompt(),prompt()])).map(x=>x.prompted).sort(),[false,true]);
 assert.deepEqual((await rpc(a,'history')).calls.map(x=>x.status),['missed','missed']);
 assert.equal((await rpc(b,'history')).calls[0].status,'new');
 await rpc(a,'answered',{milestone:3});
 await rpc(b,'skipped',{milestone:3});
 assert.equal((await rpc(a,'history')).calls[0].status,'answered');
 const msg={message:'秘密',request_id:crypto.randomUUID(),milestone:3};
 assert.ok((await rpc(a,'send',msg)).error);
 assert.equal((await rpc(a,'send',msg)).reply,'你好！');
 assert.equal((await rpc(a,'send',msg)).reply,'你好！');assert.equal(chats,2);
 assert.equal((await rpc(a,'history')).history.length,1);
 assert.deepEqual((await rpc(b,'history')).history,[]);
 await progress(['7','13','9','11','12','10']);
 await db.exec("reset role");
 await db.exec(await readFile(new URL('../supabase/companion.sql',import.meta.url),'utf8'));
 assert.deepEqual((await rpc(a,'history')).calls.map(x=>x.milestone),[5,3,1]);
});
