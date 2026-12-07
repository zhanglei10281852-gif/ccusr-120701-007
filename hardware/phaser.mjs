import {createServer} from 'node:net';import {readFileSync,writeFileSync,renameSync} from 'node:fs';import {crc32} from 'node:zlib';
const [head,port='0',disk,referenceDisk]=process.argv.slice(2);if(!['quick','hold'].includes(head))throw Error('actual head');
const tick=head==='quick'?250:400;let s={head,clock:0,boot:1,phase:0,lockedAt:0,pulses:[],readbacks:[],reservations:[]};
try{s=JSON.parse(readFileSync(disk));if(s.head!==head)throw Error('head');s.boot++;s.clock=0;s.lockedAt=600;s.readbacks=[];}catch(e){if(e.code!=='ENOENT')throw e;}
const save=()=>{writeFileSync(disk+'.tmp',JSON.stringify(s));renameSync(disk+'.tmp',disk);};
function act(x){if(x.op==='read')return s;if(x.boot!==s.boot||!Number.isInteger(x.us)||x.us<s.clock)return {error:'boot/time'};
 if(x.op==='rephase'&&Number.isInteger(x.phase)&&x.phase>=0&&x.phase<tick&&x.witness==='actual-clock'){
   s.phase=x.phase;s.lockedAt=x.us+600;s.pulses.push({boot:s.boot,at:x.us,phase:s.phase,lockedAt:s.lockedAt});
 }else if(x.op==='gate'&&head==='quick'&&typeof x.material==='string'&&typeof x.mount==='string'&&typeof x.reference==='string'&&
   x.witness==='reference-contact'&&Number.isInteger(x.from)&&Number.isInteger(x.until)&&x.from>=x.us&&x.until>x.from&&
   !s.reservations.some(r=>x.from<r.until&&r.from<x.until)){
   s.reservations.push({from:x.from,until:x.until,material:x.material,mount:x.mount,reference:x.reference,boot:s.boot});
 }else if(x.op==='run'&&x.us>=s.lockedAt&&Array.isArray(x.signal)&&x.signal.length&&typeof x.material==='string'&&typeof x.mount==='string'&&typeof x.reference==='string'){
   if(!x.signal.every((v,i)=>Number.isInteger(v.us)&&Number.isInteger(v.mv)&&(!i||v.us>x.signal[i-1].us)))return {error:'invalid physical waveform'};
   const authority=referenceDisk?JSON.parse(readFileSync(referenceDisk)):s;
   const gate=authority.reservations.find(r=>r.boot===authority.boot&&r.reference===x.reference&&r.material===x.material&&r.mount===x.mount&&
          r.from<=x.us&&x.us+x.signal.at(-1).us<r.until);
   if(!gate)return {error:'no current actual capture reservation'};
   const origin=x.us;let series=[];
   for(let p=s.phase;p<=x.signal.at(-1).us;p+=tick){
     const j=x.signal.findLastIndex(row=>row.us<=p);
     if(j<0)continue;
     const mv=x.signal[j].mv;const b=Buffer.alloc(16);b.writeUInt16LE(0xd085);b[2]=s.boot;b[3]=head==='quick'?1:2;b.writeUInt16LE((origin+p)&65535,4);
     b.writeUInt16LE(s.phase,6);b.writeInt16LE(mv,8);b.writeUInt16LE(crc32(Buffer.from(x.reference))&65535,10);b.writeUInt32LE(crc32(b.subarray(0,12)),12);series.push(b.toString('hex'));
   }
   s.readbacks.push({boot:s.boot,phase:s.phase,scopeFrom:x.us,material:x.material,mount:x.mount,reference:x.reference,actual:series});
 }else return {error:'not locked/current'};s.clock=x.us;save();return s;
}
const server=createServer(c=>{c.setEncoding('utf8');let b='';c.on('data',p=>{b+=p;if(!b.includes('\n'))return;try{c.end(JSON.stringify(act(JSON.parse(b.split('\n',1)[0])))+'\n');}catch{c.end('{"error":"frame"}\n');}});});save();server.listen(+port,'127.0.0.1',()=>console.log(server.address().port));
