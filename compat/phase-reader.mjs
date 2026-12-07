import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const streams={sense:3,comparison:7};
export function phase({segments}){
  if(!Array.isArray(segments)||segments.length!==2||new Set(segments.map(s=>s.channel)).size!==2)throw Error('independent channels required');
  const crosses=Object.fromEntries(segments.map(s=>{
    const {probe,marks}=s.proof;const hit=marks.find(m=>m.hit);if(!hit||!probe.epoch||marks.length<3||marks.some(m=>m.epoch!==probe.epoch||m.token!==s.token||m.range!==s.range)||probe.range!==s.range||probe.actual.some(x=>x.clipped)||probe.token!==s.token||s.clipped?.length)throw Error('unqualified reference or clipping');
    const early=marks[0],late=marks.at(-1);
    const options=[1,2,3,4,5,6,7,8].filter(step=>marks.every(m=>((early.tick+(m.at-early.at)*step)&255)===m.tick));
    if(options.length!==1)throw Error('clock ambiguity');const step=options[0];
    const sizes=Buffer.from(s.bytes,'hex');const p=s.points;
    if(p.length*6!==sizes.length||p.length<61||p[0].time>hit.at-30||p.at(-1).time<hit.at+30||p[0].time<early.at||p.at(-1).time>late.at)throw Error('coverage');
    const slope=(probe.known[1]-probe.known[0])/(probe.actual[1].adc-probe.actual[0].adc);let crossing;
    p.forEach((row,j)=>{const off=j*6;
      if(sizes.readUInt16LE(off)!==probe.epoch||sizes[off+2]!==((early.tick+(row.time-early.at)*step)&255)||sizes[off+3]!==streams[s.channel]||(j&&row.time!==p[j-1].time+1))throw Error('clock or channel');
      const raw=sizes.readInt16LE(off+4);const mv=probe.known[0]+(raw-probe.actual[0].adc)*slope;
      if(!Number.isFinite(row.value)||Math.abs(row.value-mv)>0.5||!Number.isFinite(row.error)||row.error<0||row.error>2)throw Error('voltage evidence');
      if(crossing===undefined&&row.time>=hit.at&&row.value>=40)crossing=row.time;
    });if(crossing===undefined)throw Error('no threshold');return [s.channel,{crossing,edge:hit.at,token:s.token,page:s.page,boot:s.boot}];
  }));
  if(crosses.sense.edge!==crosses.comparison.edge||crosses.sense.token!==crosses.comparison.token||crosses.sense.page!==crosses.comparison.page||crosses.sense.boot!==crosses.comparison.boot)throw Error('different actual experiment');
  return {edge:crosses.sense.edge,sense:crosses.sense.crossing,comparison:crosses.comparison.crossing,delay:crosses.comparison.crossing-crosses.sense.crossing};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(phase(JSON.parse(fs.readFileSync(process.argv[2],'utf8')))));
