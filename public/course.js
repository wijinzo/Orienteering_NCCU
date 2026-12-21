import {storyButton as button,storyNode as node} from './story-ui.js';

function mapImage(){
  const img=node('img');
  img.alt='政大定向地圖，標示地點 1 至 13';
  img.draggable=false;
  const retry=button('地圖載入失敗，重新載入',()=>{img.src='/assets/course.jpg?retry='+Date.now();});
  retry.hidden=true;
  img.onload=()=>{retry.hidden=true;img.hidden=false;};
  img.onerror=()=>{img.hidden=true;retry.hidden=false;};
  img.src='/assets/course.jpg';
  return [img,retry];
}
function zoom(){
  const dialog=node('dialog',undefined,'course-dialog'), stage=node('div'),bar=node('footer');
  const [img,retry]=mapImage();
  let scale=1,x=0,y=0;
  const pointers=new Map();
  function paint(){
    const bound=(v,max)=>Math.min(max,Math.max(-max,v));
    x=bound(x,stage.clientWidth*(scale-1)/2);
    y=bound(y,stage.clientHeight*(scale-1)/2);
    img.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
  }
  function change(factor,cx=0,cy=0){
    const next=Math.max(1,Math.min(8,scale*factor));
    x=cx+(x-cx)*next/scale;y=cy+(y-cy)*next/scale;scale=next;paint();
  }
  const distance=([a,b])=>b?Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY):0;
  stage.onpointerdown=e=>{stage.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);};
  stage.onlostpointercapture=e=>pointers.delete(e.pointerId);
  stage.onpointermove=e=>{
    const old=pointers.get(e.pointerId);
    if(!old)return;
    const before=distance([...pointers.values()]);
    pointers.set(e.pointerId,e);
    const [a,b]=pointers.values();
    if(before)change(distance([a,b])/before,(a.clientX+b.clientX-stage.clientWidth)/2,(a.clientY+b.clientY-stage.clientHeight)/2);
    else{x+=e.clientX-old.clientX;y+=e.clientY-old.clientY;paint();}
  };
  stage.onwheel=e=>{e.preventDefault();change(e.deltaY<0?1.3:1/1.3);};
  stage.append(img,retry);
  bar.append(button('縮小',()=>change(1/1.5)),button('放大',()=>change(1.5)),button('重設',()=>change(0)),button('關閉',()=>dialog.close()));
  dialog.append(stage,bar);document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();dialog.showModal();
}
for(const box of document.querySelectorAll('.course')){
  box.append(...mapImage(),button('放大查看',zoom));
}
for(const name of ['team-checkpoint-activated','team-choice-opened','journey-stopped'])
  window.addEventListener(name,()=>document.querySelector('.course-dialog')?.close());
