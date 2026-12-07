
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {Scope} from '../hardware/scope.mjs';import {DuplexSampler} from '../hardware/duplex-sampler.mjs';
import {spawn} from 'node:child_process';import {once} from 'node:events';import {connect} from 'node:net';import {mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {crc32} from 'node:zlib';
const cfg=JSON.parse(fs.readFileSync(new URL('../fixtures/board.json',import.meta.url)));
const reference=JSON.parse(fs.readFileSync(new URL('../fixtures/duplex-reference.json',import.meta.url)));
async function child(t,disk){const c=spawn(process.execPath,['hardware/trace-chip.mjs','0',disk],{stdio:['ignore','pipe','inherit']});t.after(()=>{if(c.exitCode===null)c.kill();});const [data]=await once(c.stdout,'data');return {c,p:Number(data.toString())};}
async function rpc(port,x){const s=connect(port,'127.0.0.1');await once(s,'connect');s.write(JSON.stringify(x)+'\n');const chunks=[];for await(const p of s)chunks.push(p);return JSON.parse(Buffer.concat(chunks));}
test('真实预约约束、两率包边、独立纳秒触发和易失采集页',()=>{
 const scope=new Scope(cfg),d=new DuplexSampler(scope,reference),x=reference.events['door-C17'];
 const r=d.latch({endpoint:'quick',at_ns:x.edge_ns,event:'door-C17',witness:'coil-trigger'});
 const slow=d.latch({endpoint:'hold',at_ns:x.edge_ns,event:'door-C17',witness:'coil-trigger'});
 assert.notEqual(r.tick,slow.tick);assert.notEqual(r.quantum_ns,slow.quantum_ns);
 const path=scope.arm({station:'A',mode:'high',start:408,end:428,bank:0});
 assert.throws(()=>scope.arm({station:'B',mode:'high',start:408,end:428,bank:0}),/occupied/);
 assert.throws(()=>d.acquire({station:'B',page:path.sequence,event:'door-C17',from_ms:408,to_ms:428,probe_mount:'turn-in'}),/route/);
 const observed=d.acquire({station:'A',page:path.sequence,event:'door-C17',from_ms:408,to_ms:428,probe_mount:'turn-in'});
 assert.equal(observed.quick.byte_count,960);assert.equal(observed.hold.byte_count,600);
 const rd={endpoint:'quick',page:path.sequence,epoch:1,offset:0,length:24};const v=Buffer.from(d.read(rd).hex,'hex');
 assert.equal(v.readUInt32LE(20),crc32(v.subarray(12,20)));assert.equal(v.readUInt16LE(18),1);
 d.reset(429);assert.throws(()=>d.read(rd),/changed/);assert.equal(d.markers[0].epoch,1);
 const back=scope.arm({station:'B',mode:'high',start:444,end:464,bank:1});
 const results=d.acquire({station:'B',page:back.sequence,event:'door-D21',from_ms:444,to_ms:464,probe_mount:'turn-out'});
 assert.equal(results.quick.epoch,2);assert.notEqual(results.quick.event,observed.quick.event);
});
test('实际跨页限制与掉电证据片前缀',async t=>{
 const disk=join(await mkdtemp(join(tmpdir(),'bench-trace-')),'chip');const a=await child(t,disk);
 assert.ok((await rpc(a.p,{op:'write',boot:1,address:62,hex:'11223344'})).error);
 await rpc(a.p,{op:'write',boot:1,address:64,hex:'1122334455667788',actual_prefix:5});const stopped=once(a.c,'exit');a.c.kill();await stopped;
 const b=await child(t,disk);assert.equal((await rpc(b.p,{op:'read',address:64,length:8})).hex,'1122334455000000');
 assert.equal((await rpc(b.p,{op:'status'})).boot,2);assert.ok((await rpc(b.p,{op:'write',boot:1,address:64,hex:'01'})).error);
});
