// Only game controls. System navigation, power, app switching and IME text are excluded.
const codes:Record<string,number> = {
  ArrowUp:19,ArrowDown:20,ArrowLeft:21,ArrowRight:22,Space:62,Enter:66,Backspace:67,
  Tab:61,Escape:111,ShiftLeft:59,ShiftRight:60,ControlLeft:113,ControlRight:114,
  AltLeft:57,AltRight:58,Comma:55,Period:56,Minus:69,Equal:70,Slash:76,Semicolon:74,
};
for(let i=0;i<26;i++) codes['Key'+String.fromCharCode(65+i)]=29+i;
for(let i=0;i<10;i++) codes['Digit'+i]=7+i;
for(let i=0;i<12;i++) codes['F'+(i+1)]=131+i;
const padKeys=[96,97,99,100,102,103,104,105,109,108,106,107,19,20,21,22];

export function coordinates(box:DOMRect,w:number,h:number,angle:number,x:number,y:number,drag:boolean) {
  if(!w || !h || !box.width || !box.height) return;
  const side=angle%180!==0;
  const scale=Math.min(box.width/(side?h:w),box.height/(side?w:h));
  const dx=x-box.left-box.width/2, dy=y-box.top-box.height/2;
  const [u,v]=angle===90?[dy,-dx]:angle===180?[-dx,-dy]:angle===270?[-dy,dx]:[dx,dy];
  const a=.5+u/(scale*w), b=.5+v/(scale*h);
  if(!drag && (a<0 || a>1 || b<0 || b>1)) return;
  return {x:Math.max(0,Math.min(1,a)),y:Math.max(0,Math.min(1,b))};
}

export function controls(stage:HTMLElement, dimensions:()=>number[], enabled:()=>boolean,
                         send:(op:string,data?:Record<string,unknown>)=>void) {
  const pointers=new Map<number,number>();
  let active=false, padHandle=0, axes='', buttons:boolean[]=[];
  const held = new Set<number>();
  const key=(code:number,pressed:boolean,meta=0)=>{
    if(held.has(code)===pressed) return;
    if(pressed) held.add(code); else held.delete(code);
    send('event',{kind:'key',code,pressed,meta});
  };
  function release(){
    if(active) send('release');
    active=false;
    cancelAnimationFrame(padHandle);
    held.clear(); pointers.clear(); buttons=[]; axes='';
    stage.classList.remove('native-active');
  }
  function pad(){
    if(!active || !enabled() || document.activeElement!==stage) { release(); return; }
    const gamepad=navigator.getGamepads?.().find(p=>p?.mapping==='standard');
    if(gamepad) {
      const value=Array.from({length:4},(_,i)=>Math.round((gamepad.axes[i]||0)*100)/100);
      if(value.join()!==axes) { axes=value.join(); send('event',{kind:'pad',axes:value}); }
      padKeys.forEach((code,i)=>{
        const pressed=!!gamepad.buttons[i]?.pressed;
        if(pressed!==!!buttons[i]) { buttons[i]=pressed; key(code,pressed); }
      });
    } else if(axes) { release(); return; }
    padHandle=requestAnimationFrame(pad);
  }
  const select=()=>{
    if(active) return;
    stage.focus({preventScroll:true});
    active=true;
    stage.classList.add('native-active');
    send('focus');
    padHandle=requestAnimationFrame(pad);
  };
  function point(e:MouseEvent,drag=false){
    const [w,h,angle]=dimensions();
    return coordinates(stage.getBoundingClientRect(),w,h,angle,e.clientX,e.clientY,drag);
  }
  stage.tabIndex=0;
  stage.onblur=release;
  stage.oncontextmenu=e=>e.preventDefault();
  stage.onpointerdown=e=>{
    const xy=point(e);
    if(!enabled() || !xy || e.button!==0 || pointers.size>=10) return;
    e.preventDefault();
    select();
    stage.setPointerCapture(e.pointerId);
    let pointer=0;
    while([...pointers.values()].includes(pointer)) pointer++;
    pointers.set(e.pointerId,pointer);
    send('event',{kind:'down',pointer,mouse:e.pointerType==='mouse',...xy});
  };
  stage.onpointermove=stage.onpointerup=(e:PointerEvent)=>{
    const pointer=pointers.get(e.pointerId);
    if(pointer===undefined) return;
    const xy=point(e,true);
    if(!enabled() || !xy) { release(); return; }
    const up=e.type==='pointerup';
    send('event',{kind:up?'up':'move',pointer,...xy});
    if(up) pointers.delete(e.pointerId);
  };
  stage.onpointercancel=stage.onlostpointercapture=(e:PointerEvent)=>{
    if(pointers.has(e.pointerId)) release();
  };
  stage.onwheel=e=>{
    const xy=point(e);
    if(!enabled() || !xy || !active) return;
    e.preventDefault();
    send('event',{kind:'wheel',delta:-Math.sign(e.deltaY),...xy});
  };
  stage.onkeydown=stage.onkeyup=(e:KeyboardEvent)=>{
    if(!enabled() || !active || !codes[e.code] || e.metaKey || e.isComposing) return;
    e.stopPropagation(); e.preventDefault();
    if(!e.repeat) key(codes[e.code],e.type==='keydown',Number(e.shiftKey)+2*Number(e.altKey)+4096*Number(e.ctrlKey));
  };
  return release;
}
