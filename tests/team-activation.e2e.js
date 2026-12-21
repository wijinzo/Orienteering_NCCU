import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium,expect} from '@playwright/test';
import {startSqlServer} from './sql-server.js';

test('captain entry auto replaces member old story/call/pending request; call art preserves aspect ratio', {timeout:90000},async t=>{
 const {url,db}=await startSqlServer(t,{voting:true});
 const api=async(path,token,body)=>{const r=await fetch(url+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 const users=[];for(let i=0;i<3;i++){const u=(await api('/api/auth/login',null,{team_number:4,device_key:String(i+1).repeat(64),invite_code:'campus-test'})).data;users.push(u);await api('/api/team/name',u.token,{name:i?'隊員'+i:'隊長'});}
 for(const u of users)await api('/api/team/ready',u.token,{ready:true});for(const u of users)await api('/api/team/vote',u.token,{round:1,candidate:users[0].player.id});
 const team=(await db.query('select team_id from public.team_members where player_id=$1',[users[0].player.id])).rows[0].team_id;
 await db.query("insert into public.team_game_progress(team_id,completed_checkpoints) values($1,'[\"1\",\"2\",\"4\"]')",[team]);
 await db.query("update public.team_game_progress set choices=jsonb_build_object('branch_1_detour',true) where team_id=$1",[team]);
 await db.query("insert into public.checkpoint_runs(team_id,phase,passed) values($1,'finished',false)",[team]);
 await db.query("insert into public.checkpoint_codes(activity_id,checkpoint_id,code_hash) values('test-activity',3,$1)",[createHash('sha256').update('CDEFGHJK').digest('hex')]);
 assert.equal((await api('/api/game/enter',users[0].token,{checkpoint:13,code:'WXYZABCD'})).status,200);
 const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const pages=[],errors=[];
 for(let i=0;i<2;i++){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await context.addInitScript(({token,id})=>{localStorage.setItem('nccu-orienteering.token',token);localStorage.setItem(`memory:sightings:${id}:intro`,'true');const NativeAudio=window.Audio;window.testAudios=[];window.Audio=function(...args){const audio=new NativeAudio(...args);window.testAudios.push(audio);return audio;};},{token:users[i].token,id:users[i].player.id});
  const page=await context.newPage();page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)});pages.push(page);await page.goto(url);await expect(page.locator('#checkpoint-overlay')).toHaveAttribute('data-checkpoint','13');await expect(page.locator('#checkpoint-overlay')).toBeVisible();
 }
 const [a,b]=pages;
 // Reading independently never advances the other player's local story cursor.
 const before=await a.locator('.story-copy').innerText();await b.locator('.story-next').click();assert.equal(await a.locator('.story-copy').innerText(),before);
 async function enter(page,cp){if(await page.locator('#checkpoint-overlay').isVisible())await page.locator('#game-close').click();await page.locator('.bottom-nav [data-tab=explore]').click();await page.locator('.petal>span').nth([8,11].includes(cp)?0:cp===13?1:2).evaluate(el=>el.parentElement.click());await page.locator('#mission-action').click();await expect(page.locator('#checkpoint-overlay')).toHaveAttribute('data-checkpoint',String(cp));await expect(page.locator('#checkpoint-overlay')).toBeVisible();}
 await enter(a,8);await expect(b.locator('#checkpoint-overlay')).toHaveAttribute('data-checkpoint','8',{timeout:6000});await expect(b.locator('.detour-answer')).toBeVisible();
 await expect(b.locator('.detour-play-status')).toContainText('開啟手機音量');
 console.log('PASS: member automatically leaves old 13 story and receives point 8 call without clicking');
 // Check source/art/avatar/control geometry across portrait and short screens.
 await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
 for(const [width,height] of [[320,568],[390,844],[480,720]]){
  await b.setViewportSize({width,height});
  const image=await b.locator('.detour-call-art').boundingBox(),avatar=await b.locator('.detour-phone-avatar').boundingBox(),button=await b.locator('.detour-phone-button').boundingBox();
  assert.ok(Math.abs(image.width/image.height-879/1790)<.002,'phone art stretched');assert.ok(Math.abs(avatar.width/avatar.height-1)<.03,'avatar squashed');assert.ok(button.y+button.height<=height+1,'call control off screen');
  assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await b.screenshot({path:fileURLToPath(new URL(`../test-results/call-ratio-${width}.png`,import.meta.url))});
 }
 await b.setViewportSize({width:390,height:844});
 await b.locator('.detour-answer').click();await expect(b.locator('.detour-hang')).toBeVisible();await expect.poll(()=>b.evaluate(()=>window.testAudios.some(audio=>!audio.paused))).toBe(true);
 // Only captain completion unlocks 11. Member stays in own call while captain reads.
 await a.locator('.detour-answer').click();await a.locator('.detour-hang').click();await a.getByRole('button',{name:'繼續看訊息 ▾',exact:true}).click();await a.getByRole('button',{name:'看完了，開放下一站',exact:true}).click();await expect(a.locator('#checkpoint-overlay')).toBeHidden();
 assert.equal(await b.evaluate(()=>window.testAudios.some(audio=>!audio.paused)),true);
 // Force the exact race: an old GET starts during the next entry POST, then returns last.
 let releaseEnter,releaseRead,sawEnter=false,sawRead=false;
 const entryGate=new Promise(resolve=>{releaseEnter=resolve;}),readGate=new Promise(resolve=>{releaseRead=resolve;});
 await a.route('**/api/game/enter',async route=>{sawEnter=true;await entryGate;await route.continue();});
 await a.route('**/api/game?checkpoint=8&follow=1',async route=>{const response=await route.fetch();sawRead=true;await readGate;await route.fulfill({response}).catch(()=>{});});
 const entering=enter(a,11);await expect.poll(()=>sawEnter).toBe(true);await expect.poll(()=>sawRead).toBe(true);releaseEnter();await entering;releaseRead();
 await a.unroute('**/api/game/enter');await a.unroute('**/api/game?checkpoint=8&follow=1');await a.waitForTimeout(200);assert.equal(await a.locator('#checkpoint-overlay').getAttribute('data-checkpoint'),'11');
 await expect(b.locator('#checkpoint-overlay')).toHaveAttribute('data-checkpoint','11',{timeout:6000});await expect(b.locator('.detour-root')).toHaveCount(0);assert.equal(await b.evaluate(()=>window.testAudios.every(audio=>audio.paused)),true);
 console.log('PASS: 8 → 11 auto transition stops old audio and replaces the phone UI');
 // Hold a member mutation on old point 11. The next activation must still preempt it.
 for(let i=0;i<15&&!await b.locator('#game-body .story-controls button:not(.story-next)').count();i++)await b.locator('#game-body .story-next').click();
 let release,seen=false;const gate=new Promise(resolve=>{release=resolve;});await b.route('**/api/game/choose',async route=>{seen=true;await gate;await route.continue().catch(()=>{});});
 await b.getByRole('button',{name:'六隻奶蛙，交給我們！',exact:true}).click();await expect.poll(()=>seen).toBe(true);
 await enter(a,3);await expect(b.locator('#checkpoint-overlay')).toHaveAttribute('data-checkpoint','3',{timeout:6000});await expect(b.locator('#game-body .story-next')).toBeEnabled();release();
 await b.waitForTimeout(500);assert.equal(await b.locator('#checkpoint-overlay').getAttribute('data-checkpoint'),'3');await expect(b.locator('#story-vote-panel')).toHaveCount(0);
 await b.screenshot({path:fileURLToPath(new URL('../test-results/team-latest-task.png',import.meta.url))});
 console.log('PASS: new activation replaces old pending submit and late completion cannot revert it');
 const current=(await db.query('select * from public.team_current_checkpoint where team_id=$1',[team])).rows[0];assert.equal(current.checkpoint,3);
 assert.equal((await api('/api/game/enter',users[1].token,{checkpoint:13,code:'WXYZABCD'})).data.code,'LEADER_REQUIRED');assert.equal((await db.query('select activation_id from public.team_current_checkpoint where team_id=$1',[team])).rows[0].activation_id,current.activation_id);
 const repeated=await api('/api/game/enter',users[0].token,{checkpoint:3,code:'CDEFGHJK'});assert.equal(repeated.data.activation.id,current.activation_id);
 await db.exec('set role authenticated;');await assert.rejects(db.query('select * from public.team_current_checkpoint'),/permission denied/);
 assert.deepEqual(errors,[]);
});
