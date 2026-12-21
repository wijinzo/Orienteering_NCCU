import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startSqlServer} from './sql-server.js';

test('mobile arrival, map, call, chat and custom reply', {timeout:60000},async t=>{
 const {db,url}=await startSqlServer(t,{voting:true,companionAI:async task=>task==='classify'?'care':task==='chat'?'本龍也很開心！':'一起加油！'});
 const user=await (await fetch(url+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'solo',name:'小雨',device_key:'f'.repeat(64),invite_code:'campus-test'})})).json();
 const team=(await db.query('select team_id from public.team_members where player_id=$1',[user.player.id])).rows[0].team_id;
 await db.query('insert into public.prologue_runs(team_id,finished_at) values($1,now())',[team]);
 await db.query("insert into public.team_game_progress(team_id,completed_checkpoints) values($1,'[\"2\",\"13\"]')",[team]);
 const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(6000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
 await page.addInitScript(({token,player})=>{
   localStorage.setItem('nccu-orienteering.token',token);
   localStorage.setItem('memory:sightings:'+player.id+':intro','true');
 },user);
 await page.goto(url);
 const click=text=>page.getByRole('button',{name:text,exact:true}).click();
 const audioRequests=[];
 page.on('request',r=>{if(r.url().includes('/milestone-'))audioRequests.push(r.url());});
 await click('接聽');
 await expect(page.locator('.companion .messages')).toContainText('第一片記憶');
 assert.deepEqual(audioRequests,[]);
 const field=page.locator('.companion form textarea');
 const send=page.locator('.companion form button');
 await expect(field).toBeEnabled();
 for(const width of [320,390,768,360]){
  await page.setViewportSize({width,height:740});
  const inputBox=await field.boundingBox(),buttonBox=await send.boundingBox();
  assert.ok(buttonBox.width<=70 && buttonBox.height>=44);
  assert.ok(inputBox.width>=buttonBox.width*3 && inputBox.x+inputBox.width<buttonBox.x);
  assert.ok(buttonBox.x+buttonBox.width<=width);
 }
 await click('超有成就感！');
 await expect(page.locator('.messages')).toContainText('本龍也很開心！');
 await page.locator('.companion header button').click();
 await page.reload();
 await page.locator('.course summary').click();
 await click('放大查看');await click('放大');await click('重設');await click('關閉');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.locator('.petal>span').nth(2).evaluate(el=>el.parentElement.click());
 await page.locator('#mission-action').click();
 await expect(page.locator('#checkpoint-overlay')).toHaveAttribute('data-checkpoint','3');
 for(let i=0;i<15&&!await page.locator('#free-answer').isVisible();i++)await page.locator('#game-body .story-next').click();
 await page.fill('#free-answer textarea','奶蛋會痛嗎？');
 await page.waitForTimeout(1500);
 await expect(page.locator('#free-answer textarea')).toHaveValue('奶蛋會痛嗎？');
 await click('看看奶龍怎麼理解');
 await click('確認送出');
 await expect(page.locator('#story-choice-result')).toContainText('奶蛋會痛嗎？');
 await page.locator('#story-choice-result button').click();
 await page.locator('#game-body .story-next').click();
 await expect(page.locator('#game-body')).toContainText('一起加油！');
 assert.deepEqual(errors,[]);
});
