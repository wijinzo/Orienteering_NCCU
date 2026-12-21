import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { startSqlServer } from './sql-server.js';

test('mobile-first: group+invite, assigned ID, name, waiting, voting gate, election and unobscured homepage',async(t)=>{
 const {url,db}=await startSqlServer(t);
 const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const aContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const bContext=await browser.newContext({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
 const a=await aContext.newPage(),b=await bContext.newPage(),errors=[];a.on('pageerror',e=>errors.push(e.message));b.on('pageerror',e=>errors.push(e.message));
 await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
 const snap=(page,name)=>page.screenshot({path:fileURLToPath(new URL(`../test-results/${name}.png`,import.meta.url)),fullPage:true});
 async function join(page){await page.goto(url);await page.locator('#login-view').waitFor({state:'visible'});assert.equal(await page.locator('input[name=team_number]').count(),11);assert.equal(await page.locator('#player-code').count(),0);await page.locator('input[name=team_number][value="3"]').check();await page.locator('#invite-code').fill('campus-test');await page.locator('#login-button').click();await page.locator('#team-content').waitFor({state:'visible'});assert.equal(await page.locator('#explore-panel').isVisible(),false);assert.equal(await page.locator('.bottom-nav').isVisible(),false);}
 await a.goto(url);await a.locator('#login-view').waitFor({state:'visible'});await snap(a,'login-mobile');
 await a.locator('input[name=team_number][value="3"]').check();await a.locator('#invite-code').fill('wrong');await a.locator('#login-button').click();await a.locator('#login-error').waitFor({state:'visible'});assert.equal(await a.locator('#home-view').isVisible(),false);
 await join(a);assert.match(await a.locator('#team-name').innerText(),/03-001/);assert.equal(await a.locator('#ready-button').isEnabled(),false);
 await join(b);assert.match(await b.locator('#team-name').innerText(),/03-002/);
 for(const [page,name] of [[a,'小花'],[b,'小樹']]){await page.locator('#adventurer-name').fill(name);await page.locator('#save-name').click();await page.getByText(`已儲存：${name}`,{exact:true}).waitFor();}
 await a.locator('#refresh-team').click();
 await a.getByText('還需要 1 人才能準備出發。',{exact:true}).waitFor();
 assert.equal(await a.locator('#ready-button').isDisabled(),true);
 const c=await browser.newPage({viewport:{width:360,height:740}});
 await join(c);await c.locator('#adventurer-name').fill('小草');await c.locator('#save-name').click();await c.getByText('已儲存：小草',{exact:true}).waitFor();
 await a.locator('#ready-button').click();await a.getByText('已準備 1／3 人',{exact:true}).waitFor();await snap(a,'waiting-mobile');
 await a.reload();await a.locator('#team-content').waitFor({state:'visible'});assert.equal(await a.locator('#explore-panel').isVisible(),false);
 await c.locator('#ready-button').click();await b.locator('#ready-button').click();for(const page of [a,b])await page.locator('#vote-form').waitFor({state:'visible'});
 await snap(a,'voting-mobile');
 for(const page of [a,b,c]){await page.getByRole('radio',{name:/小花/}).check();await page.locator('#vote-button').click();}
 for(const page of [a,b])await page.locator('#explore-panel').waitFor({state:'visible'});
 assert.equal(await a.locator('#role-label').innerText(),'隊長');await b.locator('#refresh-team').click({force:true}).catch(()=>{});
 await db.query("update public.prologue_runs set finished_at=now()");
 await db.query("insert into public.prologue_runs(team_id,finished_at) select id,now() from public.teams on conflict do nothing");
 for(const {id} of (await db.query('select id from public.players')).rows)await a.evaluate(id=>localStorage.setItem('memory:sightings:'+id+':intro','true'),id);
 await a.reload();await a.locator('#explore-panel').waitFor({state:'visible'});assert.equal(await a.locator('#role-label').innerText(),'隊長');
 for(const width of [320,360,390,430,768]){
  await a.setViewportSize({width,height:width===320?568:844});
  assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`horizontal overflow at ${width}`);
  await a.locator('#mission-action').scrollIntoViewIfNeeded();
  const button=await a.locator('#mission-action').boundingBox(),nav=await a.locator('.bottom-nav').boundingBox();
  assert.ok(button.y+button.height<=nav.y+1,`mission covered at ${width}`);
  await snap(a,`home-${width}`);
 }
 await a.setViewportSize({width:390,height:844});
 await snap(a,'home-route-initial');
 await a.locator('.bottom-nav [data-tab=team]').click();await a.locator('#leader-result').waitFor({state:'visible'});assert.match(await a.locator('#leader-result').innerText(),/小花/);
 assert.deepEqual(errors,[]);
});
