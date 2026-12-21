import {storyButton as button,storyNode as node} from './story-ui.js';

const lines={
  1:'第一片記憶找到了！本龍開心得想跳起來！第一次一起找記憶，你覺得怎麼樣？',
  3:'已經找回三片了耶！走了這麼久，累不累呀？哪一刻讓你最難忘？',
  5:'五片都回來了！本龍想陪你再走一段。去最後一站之前，有什麼話想跟我說嗎？'
};
const answers={1:['超有成就感！','有點難耶。'],3:['還走得動！','想休息一下。'],5:['謝謝你陪我。','有點捨不得。']};
const $=id=>document.getElementById(id);
export function startCompanion(api,player){
  let active=true,busy=false,run,ready=false,modal,voice,sending=false,queue=null;
  const life=new AbortController();
  const listen=(name,fn)=>window.addEventListener(name,fn,{signal:life.signal});
  const post=(op,body={})=>api('/api/companion/'+op,{method:'POST',body,wait:false,timeoutMs:32000});
  const stop=()=>{voice?.pause();voice=null;};
  const close=()=>{stop();modal?.close();modal?.remove();modal=null;};
  function open(title){
    close();
    const dialog=node('dialog',undefined,'companion');
    dialog.setAttribute('aria-label',title);
    dialog.oncancel=e=>{e.preventDefault();close();};
    const header=node('header'),avatar=node('img');
    avatar.src='/assets/characters/nailong.png';avatar.alt='';
    header.append(avatar,node('strong',title),button('收起',close));
    dialog.append(header);document.body.append(dialog);dialog.showModal();modal=dialog;
    return dialog;
  }
  function chat(milestone=null){
    const dialog=open('奶龍 · 私人聊天');
    const list=node('div',undefined,'messages'),form=node('form'),field=node('textarea'),send=node('button','送出','primary-button'),status=node('small');
    const key='memory:chat:'+player.id;
    let draft;
    try{draft=JSON.parse(sessionStorage.getItem(key));}catch{}
    field.value=draft?.message||'';field.maxLength=200;field.rows=2;field.placeholder='想跟奶龍說什麼？';
    status.setAttribute('role','status');
    form.append(field,send);dialog.append(list,status,form);
    const bubble=(text,mine=false)=>list.append(node('p',text,mine?'mine':'theirs'));
    const bottom=()=>{list.scrollTop=list.scrollHeight;};
    let current=milestone??draft?.milestone??null;
    function remember(value){draft=value;try{sessionStorage.setItem(key,JSON.stringify(value));}catch{}}
    field.oninput=()=>remember({message:field.value,milestone:current});
    async function deliver(body){
      if(sending)return;
      sending=true;field.disabled=send.disabled=true;status.textContent='奶龍正在回覆…';
      try{
        await post('send',body);
        if(draft?.request_id===body.request_id){remember(null);field.value='';}
        current=null;
      }catch(error){if(dialog===modal){status.replaceChildren(error.message,button('重試',()=>deliver(body)));field.disabled=send.disabled=false;}return;}
      finally{sending=false;}
      if(dialog===modal)await load();
    }
    async function load(){
      field.disabled=send.disabled=true;
      try{
        const {history}=await post('history');
        if(dialog!==modal)return;
        list.replaceChildren();status.textContent='';
        let last;
        for(const item of history){
          if(item.milestone&&last!==item.milestone)bubble(lines[item.milestone]);
          last=item.milestone;bubble(item.message,true);
          if(item.reply)bubble(item.reply);
          else if(item.pending)status.textContent='奶龍正在回覆…';
          else list.append(button('重試回覆',()=>deliver({message:item.message,milestone:item.milestone,request_id:item.request_id})));
          if(item.reply&&item.request_id===draft?.request_id){remember(null);field.value='';}
        }
        if(current){
          if(last!==current)bubble(lines[current]);
          for(const text of answers[current])list.append(button(text,()=>{field.value=text;field.oninput();form.requestSubmit();}));
        }else if(!history.length)bubble('嘿，本龍在這裡！今天想聊點什麼？');
        const pending=history.some(x=>x.pending);
        field.disabled=send.disabled=pending||sending;
        if(pending||sending)setTimeout(()=>{if(dialog===modal)load();},2000);
        bottom();
      }catch(error){status.replaceChildren(error.message,button('重新載入',load));}
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const message=field.value.trim();
      if(send.disabled||!message)return;
      const body=draft?.request_id&&draft.message===message?draft:{message,request_id:crypto.randomUUID(),milestone:current};
      remember(body);bubble(message,true);bottom();deliver(body);
    };
    load();
  }
  function call(n,ring=true){
    const dialog=open(ring?'奶龍來電':'奶龍 · 第 '+n+' 片記憶');
    const content=node('section'),status=node('p');
    dialog.append(content,status);
    const save=op=>post(op,{milestone:n}).then(refresh).catch(()=>{status.replaceChildren('尚未記錄',button('重試',()=>save(op)));});
    function answer(){
      save('answered');
      const audio=new Audio('/assets/milestone-'+n+'.wav');voice=audio;
      const mute=button('靜音',()=>{audio.muted=!audio.muted;mute.textContent=audio.muted?'取消靜音':'靜音';});
      const next=button('略過語音，文字回覆',()=>chat(n),true);
      const done=()=>{next.textContent='文字回覆';mute.hidden=true;};
      audio.onended=done;audio.play().catch(done);
      content.replaceChildren(node('p',lines[n]),mute,next);
    }
    if(!ring){answer();return;}
    content.append(node('h2','第 '+n+' 片記憶'),node('p','奶龍想跟你說說話…'),button('接聽',answer,true),button('略過',()=>{save('skipped');close();}));
  }
  function home(){
    return active&&ready&&!document.hidden&&!modal&&(!run||run.phase==='finished')&&
      document.querySelector('.app-shell[data-page="explore"]:not([inert])')&&
      !document.querySelector('dialog[open],.memory-viewer,.sighting-viewer,.journey-viewer,#checkpoint-overlay:not([hidden]),.memory-card-overlay:not([hidden])');
  }
  async function refresh(){
    if(!active||!ready||busy||document.hidden)return;
    busy=true;
    try{
      const {calls}=await post('calls');
      if(!active)return;
      queue=calls.find(x=>x.status==='new')?.milestone;
      const labels={new:'未接來電',missed:'未接來電',answered:'重聽',skipped:'已略過',archive:'來電紀錄'};
      $('call-log').replaceChildren(...calls.map(({milestone:n,status})=>button('第 '+n+' 片記憶 · '+labels[status],()=>call(n,false))));
      if(queue&&home()){
        const n=queue;
        const {prompted}=await post('prompt',{milestone:n});
        if(prompted&&home())call(n);
        queue=null;
      }
    }catch{/* Retry on the next home check. */}finally{busy=false;}
  }
  $('call-log').replaceChildren();$('private-chat').onclick=()=>chat();
  listen('checkpoint-state',e=>{run=e.detail;if(run?.phase==='finished')refresh();});
  listen('checkpoint-progress',()=>{ready=true;refresh();});
  listen('journey-tab',()=>setTimeout(refresh,100));
  listen('team-checkpoint-activated',close);listen('team-choice-opened',close);
  const timer=setInterval(()=>{if(home()&&queue)refresh();},1200);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();},{signal:life.signal});
  listen('journey-stopped',()=>{active=false;close();life.abort();clearInterval(timer);});
}
