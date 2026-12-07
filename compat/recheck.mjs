import fs from 'node:fs';import {pathToFileURL} from 'node:url';
export function recheck(config, {capture:c,anchor:a,trigger:t}) {
  if(c.mode!=='high'||!c.complete||c.period!==1||c.valid!==c.end-c.start||a.station!==c.station||t.station!==c.station||a.boot!==c.boot||t.boot!==c.boot)throw Error('ineligible capture');
  const clk=config.clocks[c.station];const tclk=config.triggerClocks[c.station];const match=Array.from({length:t.width},(_,i)=>t.timeHint+i).filter(time=>((t.anchor.expanded+(time-t.anchor.time)*tclk.step)&255)===t.stamp);if(match.length!==1)throw Error('ambiguous edge');
  const b=Buffer.from(c.data,'hex');if(b.length!==c.valid*6)throw Error('short DMA');const edge=match[0];if(edge-c.start<30||c.end-edge<30)throw Error('coverage');let crossing=null;
  for(let i=0;i<c.valid;i++){const time=c.start+i;const off=i*6;if(b.readUInt16LE(off)!==c.boot||b[off+2]!==((a.expanded+(time-a.time)*clk.step)&255)||b[off+3]!== (c.station==='A'?1:2))throw Error('stamp');const raw=b.readInt16LE(off+4);if(time>=edge&&crossing===null&&(raw-clk.offset)*256/clk.gainQ8>=40)crossing=time;}
  if(crossing===null)throw Error('crossing');return {station:c.station,sequence:c.sequence,edge,crossing,delay:crossing-edge,valid:c.valid};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(recheck(JSON.parse(fs.readFileSync(new URL('../fixtures/board.json',import.meta.url),'utf8')),JSON.parse(fs.readFileSync(process.argv[2],'utf8')))));
