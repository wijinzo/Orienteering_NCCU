// Explicit local demo only; never used by npm start or as a production fallback.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server/app.js';
import { randomBytes } from 'node:crypto';
try { process.loadEnvFile('.env'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to service_role;');
for(const file of ['schema.sql','teams.sql','registration.sql','checkpoint1.sql','checkpoint11.sql','checkpoint2.sql','checkpoint13.sql','checkpoint3.sql','checkpoint9.sql','checkpoint4.sql','checkpoint12.sql','checkpoint5.sql','checkpoint7.sql','memories.sql','checkpoint10.sql','detours.sql','story-votes.sql','team-checkpoint.sql','prologue.sql','story-archive.sql','achievements.sql','leave-team.sql','solo.sql','team-recovery.sql','admin.sql','late-names.sql','companion.sql','team-size.sql'])await db.exec(await readFile(new URL(`../supabase/${file}`,import.meta.url),'utf8'));
await db.exec('set role service_role;');
const rpc=async(sql,args)=>(await db.query(sql,args)).rows[0]?.result;
const repository={
 companion:(id,action,payload={})=>rpc("select public.companion_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 adminOverview:(offset=0)=>rpc("select public.admin_overview('local-demo',$1) result",[offset]),
 adminLogs:(offset=0)=>rpc("select public.admin_logs('local-demo',$1) result",[offset]),
 adminAction:(actor,request,action,team,payload)=>rpc("select public.admin_game_action('local-demo',$1,$2,$3,$4,$5::jsonb) result",[actor,request,action,team,JSON.stringify(payload)]),
 registerSolo:(hash,name)=>rpc("select public.register_solo_player('local-demo',$1,$2) result",[hash,name]),
 leaveTeam:id=>rpc("select public.leave_team('local-demo',$1) result",[id]),
 achievements:id=>rpc("select public.get_achievements('local-demo',$1) result",[id]),
 prologueAction:(id,action,payload={})=>rpc("select public.prologue_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 storyArchive:id=>rpc("select public.story_archive('local-demo',$1) result",[id]),
 detourAction:(id,action,payload={})=>rpc("select public.detour_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game10Action:(id,action,payload={})=>rpc("select public.checkpoint10_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 memoryAction:(id,action,payload={})=>rpc("select public.memory_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game7Action:(id,action,payload={})=>rpc("select public.checkpoint7_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game5Action:(id,action,payload={})=>rpc("select public.checkpoint5_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game12Action:(id,action,payload={})=>rpc("select public.checkpoint12_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game4Action:(id,action,payload={})=>rpc("select public.checkpoint4_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game9Action:(id,action,payload={})=>rpc("select public.checkpoint9_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game3Action:(id,action,payload={})=>rpc("select public.checkpoint3_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game13Action:(id,action,payload={})=>rpc("select public.checkpoint13_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 game2Action:(id,action,payload={})=>rpc("select public.checkpoint2_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 resolveCode:hash=>rpc("select public.resolve_checkpoint_code('local-demo',$1) result",[hash]),
 game11Action:(id,action,payload={})=>rpc("select public.checkpoint11_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 gameAction:(id,action,payload={})=>rpc("select public.checkpoint1_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
 register:(number,hash)=>rpc("select public.register_team_player('local-demo',$1,$2) result",[number,hash]),
 login:code=>rpc("select public.login_player('local-demo',$1) result",[code]),
 getPlayer:id=>rpc('select to_jsonb(p) result from public.players p where id=$1 and exists(select 1 from public.team_members m where m.player_id=p.id)',[id]),
 getProgress:id=>rpc("select to_jsonb(p)-'player_id' result from public.player_progress p where player_id=$1",[id]),
 saveProgress:async(id,value)=>{await db.query('update public.player_progress set current_checkpoint=$2,completed_checkpoints=$3::jsonb,choices=$4::jsonb where player_id=$1',[id,value.current_checkpoint,JSON.stringify(value.completed_checkpoints),JSON.stringify(value.choices)]);return repository.getProgress(id);},
 teamAction:(id,action,payload={})=>rpc("select public.team_action('local-demo',$1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]),
};
 repository.gameAction=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,1,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game2Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,2,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game3Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,3,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game4Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,4,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game5Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,5,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game7Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,7,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game9Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,9,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game10Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,10,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game11Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,11,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game12Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,12,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.game13Action=(id,action,payload={})=>rpc("select public.extended_game_action('local-demo',$1,13,$2,$3::jsonb) result",[id,action,JSON.stringify(payload)]);
 repository.followGame=(id,checkpoint=0)=>rpc("select public.extended_game_action('local-demo',$1,$2,'get','{\"follow\":true}'::jsonb) result",[id,checkpoint]);
 const detourBase=repository.detourAction;repository.detourAction=(id,action,payload={})=>action==='enter'?rpc("select public.extended_game_action('local-demo',$1,$2,$3,$4::jsonb) result",[id,payload.checkpoint,action,JSON.stringify(payload)]):detourBase(id,action,payload);
const port=Number(process.argv[2]??3000);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('預覽連接埠不正確。');
createApp({config:{adminPassword:process.env.ADMIN_PASSWORD,activityId:'local-demo',inviteCode:'memory-demo',tokenSecret:randomBytes(48).toString('base64url'),ttlDays:7,openaiApiKey:process.env.OPENAI_API_KEY,openaiModel:process.env.OPENAI_MODEL,supportIgAccount:process.env.SUPPORT_IG_ACCOUNT?.trim(),supportContactText:process.env.SUPPORT_CONTACT_TEXT?.trim()},repository}).listen(port,'127.0.0.1',error=>{
 if(error){
  console.error(error.code==='EADDRINUSE'
   ? `無法啟動：連接埠 ${port} 已被佔用。請改用 node tools/local-preview.mjs ${port+1}`
   : `無法啟動本機預覽：${error.code??error.message}`);
  process.exitCode=1;
  return;
 }
 console.log(`Local demo http://127.0.0.1:${port} | invite: memory-demo | test data resets on restart`);
});
