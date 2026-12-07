import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {Scope} from './scope.mjs';
export class FrontEnd {
  constructor(config,scope){this.config=config;this.scope=scope;this.time=0;this.token=0;this.range=null;this.log={probe:[],marks:[]};}
  advance(at){if(!Number.isInteger(at)||at<this.time)throw Error('time');this.time=at;}
  settings(at){const c=this.config;if(at<c.faultTime)return {epoch:1,step:c.stepBefore,anchor:0,bias:c.baseOffset,count:149};if(at<c.lockTime)return {epoch:0,step:0,anchor:c.faultTime,bias:c.shiftOffset,count:0};return {epoch:2,step:c.stepAfter,anchor:c.lockTime,bias:c.shiftOffset,count:149+c.stepBefore*c.faultTime+c.clockJump};}
  clock(at){const s=this.settings(at);return {epoch:s.epoch,tick:(s.count+(at-s.anchor)*s.step)&255};}
  convert(at,mv){const r=this.config.ranges[this.range],s=this.settings(at);const actual=Math.round(mv*r.gainQ8/256)+s.bias;return {adc:Math.max(-r.limit,Math.min(r.limit,actual)),clipped:Math.abs(actual)>r.limit};}
  setRange({at,range,lead}){if(!this.config.ranges[range]||lead!=='contact')throw Error('range contact');this.advance(at);this.range=range;return {token:++this.token,at,range};}
  observe(at){const {epoch,tick}=this.clock(at);const mark={at,epoch,tick,token:this.token,range:this.range,hit:this.config.independentPulse.includes(at),width:1};this.log.marks.push(mark);return mark;}
  mark(at){this.advance(at);if(this.range===null)throw Error('front end disconnected');return this.observe(at);}
  probe({at,load}){const known=this.config.loads[load];if(!known||this.range===null)throw Error('reference load');this.advance(at);const {epoch}=this.clock(at);const probe={at,token:this.token,range:this.range,epoch,load,known,actual:known.map(x=>this.convert(at,x))};this.log.probe.push(probe);return probe;}
  arm(request){return this.scope.arm(request);}
  capture({from,to,channels,token,page}){
    const path=this.scope.connected(page);
    if(!path||path.station!==this.config.station||path.start!==from||path.end!==to||from<this.scope.now)throw Error('no selected physical high route');
    if(this.range===null||!Number.isInteger(to)||to<=from||token!==this.token||!Array.isArray(channels)||!channels.length||new Set(channels).size!==channels.length||channels.some(k=>!Object.hasOwn(this.config.channels,k))||(to-from)*6*channels.length>this.scope.config.bankBytes)throw Error('acquisition');this.advance(from);this.scope.advance(to);this.advance(to);
    for(const at of this.config.independentPulse)if(at>=from&&at<to)this.observe(at);
    return channels.map(channel=>{const b=Buffer.alloc((to-from)*6),clipped=[];for(let j=0;j<to-from;j++){const at=from+j;const {epoch,tick}=this.clock(at),off=j*6;const edge=this.config.independentPulse.reduce((a,x)=>Math.abs(a-at)<Math.abs(x-at)?a:x);const delay=channel==='sense'?0:4;const dt=at-edge-delay;const signal=dt<0?-20:Math.min(96,dt*10);const {adc,clipped:rail}=this.convert(at,signal);b.writeUInt16LE(epoch,off);b[off+2]=tick;b[off+3]=this.config.channels[channel];b.writeInt16LE(adc,off+4);if(rail)clipped.push(j);}
      return {token,range:this.range,channel,page,boot:path.boot,bytes:b.toString('hex'),clipped};});
  }
  evidence(){return structuredClone(this.log);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const scope=new Scope(JSON.parse(fs.readFileSync(new URL('../fixtures/board.json',import.meta.url),'utf8')));const d=new FrontEnd(JSON.parse(fs.readFileSync(process.argv[2],'utf8')),scope);console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,'utf8')).map(({op,args=[]})=>{try{return d[op](...args);}catch(e){return {error:e.message};}}),null,2));}
