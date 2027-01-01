type Board=Record<string,any>;
const number=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const near=(a:unknown,b:unknown,t:number)=>number(a)&&number(b)&&Math.abs(a-b)<=t;
const angle=(b:Board)=>number(b.aimDeg)?b.aimDeg:number(b.aimAngle)?b.aimAngle:null;
const deltaAngle=(a:number,b:number)=>Math.abs((((a-b+180)%360)+360)%360-180);
const equalOptional=(x:unknown,y:unknown,t:number)=>(x==null&&y==null)||near(x,y,t);
const equalArray=(x:any,y:any,t:number)=>Array.isArray(x)&&Array.isArray(y)&&x.length===y.length&&x.every((v:unknown,i:number)=>near(v,y[i],t));

/** Prediction data is associated with real game capture, never the JPEG in a
 * browser. Exact matching frame IDs are authoritative. For different
 * timestamped frames keep only geometrically equivalent stationary input. */
export function matchedBoardGeometry(b:Board,frame:Board):boolean{
  if(b.source!=='ANDROID_GAME_CAPTURE'||b.stationary!==true||b.complete!==true||
      frame.source!=='ANDROID_GAME_CAPTURE'||frame.stationary!==true||frame.complete!==true)return false;
  if(!equalOptional(b.powerPct,frame.powerPct,.01))return false;
  if(typeof frame.frameId==='string'&&frame.frameId===b.frameId)return true;
  const aim=angle(b),predAim=angle(frame);
  if(aim===null||predAim===null||deltaAngle(aim,predAim)>.20||!near(b.capturedMs,frame.capturedMs,1500))return false;
  if(!equalOptional(b.power,frame.power,.015)||!equalOptional(b.powerPct,frame.powerPct,.01)||!equalOptional(b.cueAngle,frame.cueAngle,.20))return false;
  if(!equalArray(b.tablePx,frame.tablePx,2))return false;
  if(!Array.isArray(b.pockets)||!Array.isArray(frame.pockets)||b.pockets.length!==frame.pockets.length||!b.pockets.every((p:any,i:number)=>equalArray(p,frame.pockets[i],.006)))return false;
  // New senders include spin explicitly, even when no spin is visible. Old
  // senders can show an exact-frame prediction but cannot use fallback.
  if(!Object.hasOwn(b,'spin')||!Object.hasOwn(frame,'spin'))return false;
  if(b.spin!=null||frame.spin!=null){if(!equalArray(b.spin,frame.spin,.015))return false;}
  if(!Array.isArray(b.balls)||!Array.isArray(frame.balls)||b.balls.length!==frame.balls.length)return false;
  const unmatched=new Set<number>(frame.balls.map((_:unknown,i:number)=>i));
  return b.balls.every((ball:Board)=>{
    const match=[...unmatched].find(i=>{const f=frame.balls[i];return ball.number===f.number&&ball.displayNumber===f.displayNumber&&near(ball.radius,f.radius,.004)&&near(ball.x,f.x,.006)&&near(ball.y,f.y,.006);});
    if(match===undefined)return false;unmatched.delete(match);return true;
  });
}
