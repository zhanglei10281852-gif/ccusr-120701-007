
import {crc32} from 'node:zlib';
const MS=1_000_000;
export class DuplexSampler {
  constructor(scope,cfg){this.scope=scope;this.cfg=cfg;this.epoch=1;this.pages=new Map();this.markers=[];}
  metadata(n,ns){
    const h=this.cfg.heads[n];const tick=(h.origin+Math.floor(ns/h.quantum_ns))&65535;
    return {endpoint:n,tick,epoch:this.epoch,quantum_ns:h.quantum_ns};
  }
  latch({endpoint,at_ns,event,witness}){
    if(!Object.hasOwn(this.cfg.heads,endpoint)||witness!=='coil-trigger'||this.cfg.events[event]?.edge_ns!==at_ns)throw Error('no physical edge');
    const h=this.cfg.heads[endpoint];const at=at_ns+h.actual_delay_ns;
    const r={...this.metadata(endpoint,at),event,identity:this.cfg.events[event].fixture};
    this.markers.push(r);return structuredClone(r);
  }
  anchor(endpoint,reference_ns){
    if(!Object.hasOwn(this.cfg.heads,endpoint)||!Number.isSafeInteger(reference_ns))throw Error('anchor');
    const h=this.cfg.heads[endpoint];return {...this.metadata(endpoint,reference_ns),external_bound_ns:[reference_ns-h.anchor_error_ns,reference_ns+h.anchor_error_ns]};
  }
  acquire({station,page,event,from_ms,to_ms,probe_mount}){
    const c=this.cfg.events[event],link=this.scope.connected(page);
    if(!c||!link||link.station!==station||link.start!==from_ms||link.end!==to_ms||link.boot!==this.scope.boot||probe_mount!==c.mount)throw Error('no actual route');
    if(!(from_ms*MS<=c.edge_ns&&c.edge_ns<to_ms*MS))throw Error('trigger outside physical route');
    this.scope.advance(to_ms);
    for(const [endpoint,h] of Object.entries(this.cfg.heads)){
      const begin=from_ms*MS+h.aperture_ns,count=Math.ceil((to_ms*MS-begin)/h.sample_period_ns);
      const tag=this.epoch*256+page;const bytes=Buffer.alloc(count*12);
      for(let i=0;i<count;i++){
        const ns=begin+i*h.sample_period_ns,t=this.metadata(endpoint,ns).tick,off=i*12;
        const elapsed=ns-c.edge_ns-h.actual_delay_ns-c.differential_delay_ns[endpoint];
        const signedMv=elapsed<0?-10:Math.min(110,-10+Math.floor(elapsed/10000))*c.direction;
        const wire=Math.round(signedMv*h.digital_gain)+h.bias;
        bytes.writeUInt16LE(tag,off);bytes.writeUInt16LE(t,off+2);bytes.writeInt16LE(wire,off+4);
        bytes.writeUInt16LE(i,off+6);bytes.writeUInt32LE(crc32(bytes.subarray(off,off+8)),off+8);
      }
      this.pages.set(endpoint,{page,boot:link.boot,epoch:this.epoch,event,mount:probe_mount,fixture:c.fixture,bytes});
    }
    return Object.fromEntries(Object.entries(this.cfg.heads).map(([n])=>[n,this.inspect(n)]));
  }
  inspect(endpoint){
    const r=this.pages.get(endpoint);if(!r)return null;const {bytes,...header}=r;
    return {...header,byte_count:bytes.length};
  }
  read({endpoint,page,epoch,offset,length}){
    const r=this.pages.get(endpoint);
    if(!r||r.page!==page||r.epoch!==epoch||!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<1||length>144||offset+length>r.bytes.length)throw Error('actual page changed or invalid burst');
    return {endpoint,offset,page,epoch,hex:r.bytes.subarray(offset,offset+length).toString('hex')};
  }
  reset(at_ms){this.scope.reset(at_ms);this.epoch++;this.pages.clear();return this.epoch;}
}
