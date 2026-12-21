import test from 'node:test';import assert from 'node:assert/strict';import {chromium,expect} from '@playwright/test';import {readFile,mkdir} from 'node:fs/promises';import {startSqlServer} from './sql-server.js';

test('saved private letter can be reopened from records after refresh without generating it again',{timeout:60000},async t=>{
 const {url,db}=await startSqlServer(t,{voting:true});const call=async(path,token,body)=>{const r=await fetch(url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});return r.json();};
 const user=await call('/api/auth/login',null,{mode:'solo',name:'回憶收藏家',device_key:'a'.repeat(64),invite_code:'campus-test'});const team=user.team.id;
 const opening=(await db.query("insert into public.prologue_runs(team_id,choices,finished_at) values($1,'{\"help\":\"yes\",\"depart\":\"ready\"}',clock_timestamp()) returning id",[team])).rows[0].id;
 await db.query("insert into public.team_game_progress(team_id,completed_checkpoints) values($1,'[\"11\",\"13\",\"9\",\"12\",\"7\",\"10\"]')",[team]);
 await db.query('insert into public.memory_reconstruction(team_id,completed_at) values($1,clock_timestamp())',[team]);
 const run=(await db.query("insert into public.checkpoint10_runs(team_id,phase) values($1,'finished') returning id",[team])).rows[0].id;
 await db.query('insert into public.checkpoint10_readers(run_id,player_id) values($1,$2)',[run,user.player.id]);await db.query("insert into public.checkpoint10_reflections(run_id,player_id,choice) values($1,$2,'remember')",[run,user.player.id]);
 const note='和朋友一起吃飯、聊天，走過政大的每個角落。\n謝謝你們陪我，把那些普通的日子變成珍貴的回憶！',letter='嘿嘿，讀到你和朋友一起吃飯、聊天的回憶，本龍也好想拉張椅子坐下來！\n\n下次聚餐，記得給本龍留個位子。那些一起走過的路，還有笑到停不下來的時刻，都值得好好收在心裡。\n\n以後想起這段日子，就翻開這封信吧。本龍會在記憶之境，陪你把這些回憶收好。';
 await db.query("insert into public.checkpoint10_notes(run_id,player_id,body,ai_reply,ai_reply_at) values($1,$2,$3,$4,'2026-11-17T02:00:00Z')",[run,user.player.id,note,letter]);await db.query('insert into public.team_current_checkpoint(team_id,checkpoint,run_id) values($1,10,$2)',[team,run]);

 await db.query("insert into public.call_receipts(team_id,milestone,player_id,status) select team_id,milestone,$2,'skipped' from public.journey_calls where team_id=$1",[team,user.player.id]);
 const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
 const mutations=[];
 page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/api/game/'))mutations.push(request.url());});
 await page.addInitScript(({user,opening})=>{
  localStorage.setItem('nccu-orienteering.token',user.token);
  localStorage.setItem('memory:sightings:'+user.player.id+':intro','true');
  localStorage.setItem('memory:opening:'+user.player.id+':'+opening+':done','true');
 },{user,opening});
 for(let attempt=0;attempt<2;attempt++){
  await page.goto(url);
  await expect(page.locator('#role-label')).toContainText('冒險者');
  if(await page.locator('#checkpoint-overlay').isVisible())await page.locator('#game-close').click();
  await page.locator('.bottom-nav [data-tab=records]').click();
  await page.getByRole('button',{name:'重讀奶龍的信',exact:true}).click();
  await expect(page.locator('#game-body')).toContainText('奶龍留給你的一封信');
  const first=await page.locator('#game-body .story-copy').innerText();
  assert.ok(letter.includes(first));
  await page.locator('#game-body .story-next').click();
  await page.getByRole('button',{name:'上一頁',exact:true}).click();
  await expect(page.locator('#game-body .story-copy')).toHaveText(first);
  await page.getByRole('button',{name:'從頭重讀',exact:true}).click();
  await expect(page.locator('#game-body .story-copy')).toHaveText(first);
  await page.locator('#game-close').click();
 }
 assert.deepEqual(mutations,[]);
 assert.equal((await db.query('select ai_reply from public.checkpoint10_notes where player_id=$1',[user.player.id])).rows[0].ai_reply,letter);
});
