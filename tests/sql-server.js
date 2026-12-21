import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createApp } from '../server/app.js';
import { testConfig } from './helpers.js';
import { createHash } from 'node:crypto';
export async function startSqlServer(t,{companionAI,classifier,letterWriter,voting=false,config={}}={}){
 const db=new PGlite();
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to service_role;');
 for(const file of ['schema.sql','teams.sql','registration.sql','checkpoint1.sql','checkpoint11.sql','checkpoint2.sql','checkpoint13.sql','checkpoint3.sql','checkpoint9.sql','checkpoint4.sql','checkpoint12.sql','checkpoint5.sql','checkpoint7.sql','memories.sql','checkpoint10.sql','detours.sql','story-votes.sql','team-checkpoint.sql','prologue.sql','story-archive.sql','achievements.sql','leave-team.sql','solo.sql','team-recovery.sql','admin.sql','late-names.sql','companion.sql','team-size.sql'])await db.exec(await readFile(new URL(`../supabase/${file}`,import.meta.url),'utf8'));
 await db.exec('set role service_role;');
 for(const [id,code] of [[1,'ABCDEFGH'],[2,'BCDEFGHJ'],[8,'JKLMNPQR'],[11,'STUVWXYZ'],[13,'WXYZABCD']])await db.query("insert into public.checkpoint_codes(activity_id,checkpoint_id,code_hash) values('test-activity',$1,$2)",[id,createHash('sha256').update(code).digest('hex')]);
 const rpc=async(sql,args)=>(await db.query(sql,args)).rows[0]?.r;
 const repository={
 companion:(id,action,payload={})=>rpc("select public.companion_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 adminOverview:(offset=0)=>rpc("select public.admin_overview('test-activity',$1) r",[offset]),
 adminLogs:(offset=0)=>rpc("select public.admin_logs('test-activity',$1) r",[offset]),
 adminAction:(actor,request,action,team,payload)=>rpc("select public.admin_game_action('test-activity',$1,$2,$3,$4,$5::jsonb) r",[actor,request,action,team,JSON.stringify(payload)]),
 registerSolo:(hash,name)=>rpc("select public.register_solo_player('test-activity',$1,$2) r",[hash,name]),
 leaveTeam:id=>rpc("select public.leave_team('test-activity',$1) r",[id]),
 achievements:id=>rpc("select public.get_achievements('test-activity',$1) r",[id]),
 prologueAction:(id,action,payload={})=>rpc("select public.prologue_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 storyArchive:id=>rpc("select public.story_archive('test-activity',$1) r",[id]),
 detourAction:(id,action,payload={})=>rpc("select public.detour_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 game10Action:(id,action,payload={})=>rpc("select public.checkpoint10_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 memoryAction:(id,action,payload={})=>rpc("select public.memory_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 game7Action:(id,action,payload={})=>rpc("select public.checkpoint7_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 game5Action:(id,action,payload={})=>rpc("select public.checkpoint5_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 game12Action:(id,action,payload={})=>rpc("select public.checkpoint12_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 game4Action:(id,action,payload={})=>rpc("select public.checkpoint4_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 game9Action:(id,action,payload={})=>rpc("select public.checkpoint9_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
  game3Action:(id,action,payload={})=>rpc("select public.checkpoint3_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
  game13Action:(id,action,payload={})=>rpc("select public.checkpoint13_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
  game2Action:(id,action,payload={})=>rpc("select public.checkpoint2_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
  resolveCode:hash=>rpc("select public.resolve_checkpoint_code('test-activity',$1) r",[hash]),
  game11Action:(id,action,payload={})=>rpc("select public.checkpoint11_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
  gameAction:(id,action,payload={})=>rpc("select public.checkpoint1_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
  register:(number,hash)=>rpc("select public.register_team_player('test-activity',$1,$2) r",[number,hash]),
  getPlayer:id=>rpc('select to_jsonb(p) r from public.players p where id=$1 and exists(select 1 from public.team_members m where m.player_id=p.id)',[id]),
  getProgress:id=>rpc("select to_jsonb(p)-'player_id' r from public.player_progress p where player_id=$1",[id]),
  saveProgress:async(id,value)=>{await db.query('update public.player_progress set current_checkpoint=$2,completed_checkpoints=$3::jsonb,choices=$4::jsonb where player_id=$1',[id,value.current_checkpoint,JSON.stringify(value.completed_checkpoints),JSON.stringify(value.choices)]);return repository.getProgress(id);},
  teamAction:(id,action,payload={})=>rpc("select public.team_action('test-activity',$1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]),
 };
 if(voting){
 repository.followGame=(id,checkpoint=0)=>rpc("select public.extended_game_action('test-activity',$1,$2,'get','{\"follow\":true}'::jsonb) r",[id,checkpoint]);
 const detourBase=repository.detourAction;repository.detourAction=(id,action,payload={})=>action==='enter'?rpc("select public.extended_game_action('test-activity',$1,$2,$3,$4::jsonb) r",[id,payload.checkpoint,action,JSON.stringify(payload)]):detourBase(id,action,payload);

 repository.gameAction=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,1,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game2Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,2,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game3Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,3,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game4Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,4,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game5Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,5,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game7Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,7,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game9Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,9,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game10Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,10,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game11Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,11,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game12Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,12,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 repository.game13Action=(id,action,payload={})=>rpc("select public.extended_game_action('test-activity',$1,13,$2,$3::jsonb) r",[id,action,JSON.stringify(payload)]);
 }
 const server=createApp({companionAI,config:{...testConfig,...config},repository,...(classifier?{classifier}:{}),...(letterWriter?{letterWriter}:{})}).listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await db.close();});
 return {url:`http://127.0.0.1:${server.address().port}`,db};
}

// Legacy small teams already exploring at upgrade keep their leader. Only use this
// fixture for gameplay scenarios that specifically need one or two participants.
export async function seedExistingTeam(db,leader){
 const result=await db.query(`update public.teams t set state=state||jsonb_build_object('phase','elected','round',1,'leader_id',$1::text)
 where id=(select team_id from public.team_members where player_id=$1::uuid)
 and state->>'phase'='lobby' and jsonb_array_length(state->'members') between 1 and 2 returning id`,[leader.player.id]);
 if(!result.rows.length)throw Error('Expected a legacy team of one or two players');
}
