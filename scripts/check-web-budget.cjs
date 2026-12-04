'use strict';
// Deterministic guard against bundle growth. Not a Lighthouse/field score.
// Count emitted web JS, not source maps. Gzip/Brotli are estimates of wire size.
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const root=path.resolve(__dirname,'..','dist','_expo','static','js','web');
const budget={raw:1800000,gzip:600000};
function walk(dir){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const file=path.join(dir,entry.name);
    return entry.isDirectory()?walk(file):entry.name.endsWith('.js')?[file]:[];
  });
}
const files=walk(root).sort();
if(!files.length)throw Error('No exported web JavaScript found');
const assets=files.map(file=>{
  const bytes=fs.readFileSync(file);
  return {file:path.relative(root,file),raw:bytes.length,gzip:zlib.gzipSync(bytes,{level:9}).length,brotli:zlib.brotliCompressSync(bytes).length};
});
const total=assets.reduce((a,b)=>({raw:a.raw+b.raw,gzip:a.gzip+b.gzip,brotli:a.brotli+b.brotli}),{raw:0,gzip:0,brotli:0});
const report={mode:'all exported web JS, not actual first-load traffic',budget,total,assets};
const out=path.resolve(__dirname,'..','test-artifacts');
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'web-budget.json'),JSON.stringify(report,null,2)+'\n');
console.log('WEB_BUDGET '+JSON.stringify(report));
if(total.raw>budget.raw||total.gzip>budget.gzip){
  console.error('Web JS budget exceeded. Investigate before publishing.');
  process.exitCode=1;
}
