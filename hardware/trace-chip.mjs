
import {createServer} from 'node:net';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
const [port='0',path]=process.argv.slice(2);if(!path)throw Error('trace chip file required');
let state={boot:1,bytes:Array(8192).fill(0),writes:[]};
try{state=JSON.parse(readFileSync(path));state.boot++;}catch(e){if(e.code!=='ENOENT')throw e;}
function save(){writeFileSync(path+'.pending',JSON.stringify(state));renameSync(path+'.pending',path);}
function apply(x){
 if(x.op==='status')return {boot:state.boot,writes:state.writes};
 if(!Number.isInteger(x.address)||x.address<0)return {error:'address'};
 if(x.op==='read'&&Number.isInteger(x.length)&&x.length>=1&&x.address+x.length<=state.bytes.length)return {hex:Buffer.from(state.bytes.slice(x.address,x.address+x.length)).toString('hex')};
 if(x.op!=='write'||x.boot!==state.boot||typeof x.hex!=='string'||!/^(?:[a-f0-9]{2})+$/i.test(x.hex))return {error:'generation or write'};
 const bytes=Buffer.from(x.hex,'hex'),end=x.address+bytes.length,n=x.actual_prefix??bytes.length;
 if(end>state.bytes.length||Math.floor(x.address/64)!==Math.floor((end-1)/64)||!Number.isInteger(n)||n<0||n>bytes.length)return {error:'physical page'};
 for(let i=0;i<n;i++)state.bytes[x.address+i]=bytes[i];
 state.writes.push({boot:state.boot,address:x.address,wanted:bytes.length,physical:n});save();return state.writes.at(-1);
}
const server=createServer(s=>{s.setEncoding('utf8');let b='';s.on('data',x=>{b+=x;if(!b.includes('\n'))return;
 try{s.end(JSON.stringify(apply(JSON.parse(b.split('\n',1)[0])))+'\n');}catch{s.end('{"error":"input"}\n');}
});});save();server.listen(+port,'127.0.0.1',()=>console.log(server.address().port));
