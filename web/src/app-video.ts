// Continuous AVC access units over the existing authenticated peer transport.
// WebCodecs decodes actual encoded frames (no image interpolation or FPS counter
// inflation). The caller owns authorization and has to stop on a revoked grant.
export type VideoUnit = {sequence:number; ptsUs:number; key:boolean; data:string};
export type VideoBatch = {codec:string; reset:boolean; units:VideoUnit[]; width:number; height:number; fps:number; epoch:string};
export const canDecodeAppVideo = () => typeof VideoDecoder!=='undefined' && typeof EncodedVideoChunk!=='undefined';

export class AppVideoDecoder {
  private decoder?:VideoDecoder;
  private generation=0;
  private last=0;
  private config='';
  private waitingKey=true;
  private times:number[]=[];
  private pending:VideoFrame[]=[];
  private basePts=0;
  private baseWall=0;
  private raf=0;
  private closed=false;
  private presented=0;
  constructor(private canvas:HTMLCanvasElement,private error:()=>void,private painted:()=>void=()=>{}) {}
  get cursor(){return this.last}
  get frames(){return this.presented}
  get fps(){
    const now=performance.now();
    while(this.times.length&&this.times[0]<now-3000)this.times.shift();
    return this.times.length<2?'—':((this.times.length-1)*1000/Math.max(1,this.times.at(-1)!-this.times[0])).toFixed(1);
  }
  private clearPresentation(){
    cancelAnimationFrame(this.raf);this.raf=0;
    this.pending.forEach(frame=>frame.close());this.pending=[];
    this.basePts=this.baseWall=0;
  }
  private tick(gen:number) {
    if(this.raf)return;
    this.raf=requestAnimationFrame(now=>{
      this.raf=0;
      if(this.closed||gen!==this.generation)return;
      // If the link stalls, drop old decoded frames rather than building a
      // lagging queue. Otherwise present every genuine frame at its PTS.
      const due=(f:VideoFrame)=>this.baseWall+(f.timestamp-this.basePts)/1000;
      while(this.pending.length>1 && due(this.pending[1])<=now)this.pending.shift()!.close();
      if(this.pending.length&&due(this.pending[0])<=now){
        const next=this.pending.shift()!;
        try{
          if(this.canvas.width!==next.displayWidth||this.canvas.height!==next.displayHeight){
            this.canvas.width=next.displayWidth;this.canvas.height=next.displayHeight;
          }
          this.canvas.getContext('2d',{alpha:false})?.drawImage(next,0,0);
          this.canvas.hidden=false;
          this.painted();
          this.times.push(now);this.presented++;
          while(this.times.length&&this.times[0]<now-3000)this.times.shift();
        }finally{next.close();}
      }
      if(this.pending.length)this.tick(gen);
    });
  }
  private reset(codec:string,width:number,height:number) {
    const gen=++this.generation;
    if(this.decoder?.state!==undefined&&this.decoder.state!=='closed')this.decoder.close();this.clearPresentation();
    this.waitingKey=true;
    this.times=[];
    this.decoder=new VideoDecoder({output:frame=>{
      if(this.closed||gen!==this.generation){frame.close();return;}
      const now=performance.now();
      if(!this.baseWall||!this.pending.length&&now-(this.baseWall+(frame.timestamp-this.basePts)/1000)>150){
        this.basePts=frame.timestamp;this.baseWall=now+35;
      }
      this.pending.push(frame);
      // A small decoded queue holds real frames, not repeated images.
      while(this.pending.length>12)this.pending.shift()!.close();
      this.tick(gen);
    },error:()=>{if(!this.closed&&gen===this.generation)this.error();}});
    this.decoder.configure({codec,codedWidth:width,codedHeight:height,optimizeForLatency:true,hardwareAcceleration:'no-preference'});
  }
  push(batch:VideoBatch) {
    if(this.closed||!canDecodeAppVideo())return false;
    if(!/^avc1\.[\da-f]{6}$/i.test(batch.codec) || !Number.isInteger(batch.width) || !Number.isInteger(batch.height) ||
      batch.width<2 || batch.width>3840 || batch.height<2 || batch.height>2160 ||
      !Array.isArray(batch.units)||batch.units.length>60||typeof batch.epoch!=='string'||batch.epoch.length>80)
      return false;
    const config=JSON.stringify([batch.codec,batch.width,batch.height,batch.epoch]);
    if(config!==this.config||batch.reset){
      this.config=config;this.reset(batch.codec,batch.width,batch.height);this.last=0;
    }
    for(const unit of batch.units){
      if(!Number.isSafeInteger(unit.sequence)||unit.sequence<1||unit.sequence<=this.last||
        !Number.isSafeInteger(unit.ptsUs)||unit.ptsUs<0||typeof unit.key!=='boolean'||
        typeof unit.data!=='string'||unit.data.length>1_800_000)return false;
      if(this.last&&unit.sequence!==this.last+1){
        this.reset(batch.codec,batch.width,batch.height);
      }
      this.last=unit.sequence;
      if(this.waitingKey&&!unit.key)continue;
      if(this.decoder!.decodeQueueSize>24){
        // Don't accumulate seconds of lag. Only an independent encoded key
        // frame may restart decoding after dropping delta frames.
        this.reset(batch.codec,batch.width,batch.height);
        if(!unit.key)continue;
      }
      let bytes:Uint8Array;
      try {bytes=Uint8Array.from(atob(unit.data),c=>c.charCodeAt(0));}
      catch{return false;}
      this.decoder!.decode(new EncodedVideoChunk({type:unit.key?'key':'delta',timestamp:unit.ptsUs,data:bytes}));
      this.waitingKey=false;
    }
    return true;
  }
  close(){
    this.closed=true;++this.generation;
    if(this.decoder?.state!==undefined&&this.decoder.state!=='closed')this.decoder.close();this.clearPresentation();
    this.canvas.hidden=true;this.canvas.width=this.canvas.height=0;
    this.times=[];
  }
}
