import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
export class Scope {
  constructor(config) { this.config=config;this.now=0;this.boot=1;this.seq=0;this.pages=new Map();this.arms=[]; }
  clock(station,channel,time) {const c=(channel==='trigger'?this.config.triggerClocks:this.config.clocks)[station];return c.origin+c.step*time;}
  anchor(station,channel,time) {return {station,channel,time,boot:this.boot,expanded:this.clock(station,channel,time)};}
  trigger(station,time) { const hit=this.config.triggers[station].find(t=>t===time);if(hit===undefined)throw Error('no edge');return {station,boot:this.boot,timeHint:time-(time%4),width:4,stamp:this.clock(station,'trigger',time)&255,anchor:this.anchor(station,'trigger',time-4)}; }
  key(s,m,b){return `${m==='high'?'shared':s}:${m}:${b}`;}
  connected(sequence){const path=this.arms.find(a=>a.sequence===sequence&&a.mode==='high'&&a.boot===this.boot);return path?{station:path.station,start:path.start,end:path.end,boot:path.boot,bank:path.bank}:null;}
  arm({station,mode,start,end,bank}) {
    if(!this.config.clocks[station]||!this.config.periods[mode]||!Number.isInteger(start)||!Number.isInteger(end)||bank<0||bank>=this.config.banks||start<this.now||start>=end)throw Error('range');
    const n=Math.ceil((end-start)/this.config.periods[mode]);
    if(n*6>this.config.bankBytes)throw Error('page size');
    if(mode==='high'&&!this.config.highAvailable.some(([a,b])=>start>=a&&end<=b))throw Error('high path disconnected');
    if(this.arms.some(a=>a.boot===this.boot&&a.start<end&&a.end>start&&(this.key(station,mode,bank)===a.key||(mode==='high'&&a.mode==='high'))))throw Error('channel occupied');
    const a={station,mode,start,end,bank,key:this.key(station,mode,bank),boot:this.boot,sequence:++this.seq,valid:0,storage:Buffer.alloc(n*6),settled:false};this.arms.push(a);return {sequence:a.sequence,boot:a.boot};
  }
  value(s,t){const k=this.config.clocks[s];const hit=this.config.triggers[s].reduce((a,b)=>Math.abs(a-t)<Math.abs(b-t)?a:b);const d=t-hit;const physical=d<0?-20+(t%7):Math.min(72,12*d);return Math.round(physical*k.gainQ8/256)+k.offset;}
  advance(time) {
    if(time<this.now)throw Error('time regressed');
    for(const a of this.arms.filter(a=>a.boot===this.boot&&!a.settled).sort((a,b)=>a.start-b.start)){
      const p=this.config.periods[a.mode];while(a.start+a.valid*p<Math.min(time,a.end)){
        const t=a.start+a.valid*p;const offset=a.valid*6;a.storage.writeUInt16LE(a.boot,offset);a.storage[offset+2]=this.clock(a.station,'sample',t)&255;a.storage[offset+3]=a.station==='A'?1:2;a.storage.writeInt16LE(this.value(a.station,t),offset+4);a.valid++;this.pages.set(a.key,a);
      }
      if(time>=a.end){a.settled=true;a.notice=a.end+7+(a.station==='B'?5:0);}
    }this.now=time;return {time,notices:this.arms.filter(a=>a.notice!==undefined&&a.notice<=time).map(({sequence,boot,notice})=>({sequence,boot,notice}))};
  }
  read(station,mode,bank){const a=this.pages.get(this.key(station,mode,bank));if(!a)return null;return {station:a.station,mode:a.mode,bank,boot:a.boot,sequence:a.sequence,start:a.start,end:a.end,period:this.config.periods[a.mode],valid:a.valid,complete:a.valid===a.storage.length/6,notice:a.notice??null,data:a.storage.subarray(0,a.valid*6).toString('hex')};}
  release(station,mode,bank,seq){const k=this.key(station,mode,bank);if(this.pages.get(k)?.sequence!==seq)throw Error('changed page');this.pages.delete(k);return true;}
  reset(time){this.advance(time);this.boot++;this.pages.clear();return {boot:this.boot,time};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const s=new Scope(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));const ops=JSON.parse(fs.readFileSync(0,'utf8'));console.log(JSON.stringify(ops.map(({op,args=[]})=>{try{return s[op](...args);}catch(e){return {error:e.message};}}),null,2));}
