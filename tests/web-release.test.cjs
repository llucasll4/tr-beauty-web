const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
test('release generates index metadata, install manifest and valid PNG dimensions',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tr-web-'));
  try {
    fs.mkdirSync(path.join(tmp,'scripts'));fs.mkdirSync(path.join(tmp,'dist'));
    const script=path.join(tmp,'scripts','prepare-web-release.cjs');
    fs.copyFileSync(path.join(__dirname,'..','scripts','prepare-web-release.cjs'),script);
    const index=path.join(tmp,'dist','index.html');
    fs.writeFileSync(index,'<!DOCTYPE html><html lang="en"><head><title>Old</title></head><body><div id="root"></div><script src="/_expo/main.js" defer></script></body></html>');
    execFileSync(process.execPath,[script]);
    const html=fs.readFileSync(index,'utf8');
    assert.match(html,/lang="pt-BR"/);
    assert.match(html,/property="og:image" content="https:\/\/trbeautyconcept\.com\.br\/social-cover\.png"/);
    assert.match(html,/rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html,/<script src="\/_expo\/main.js" defer>/);
    assert.match(html,/"@type":"NailSalon"/);
    assert.equal((html.match(/<title>/g)||[]).length,1);
    const manifest=JSON.parse(fs.readFileSync(path.join(tmp,'dist','manifest.webmanifest'),'utf8'));
    assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');
    assert.equal(manifest.theme_color,'#FAF9F4');assert.equal(manifest.background_color,'#FAF9F4');
    for(const [name,w,h] of [['tr-icon-192.png',192,192],['tr-icon-512.png',512,512],['social-cover.png',1200,630]]){
      const png=fs.readFileSync(path.join(tmp,'dist',name));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);
    }
    assert.match(fs.readFileSync(path.join(tmp,'dist','robots.txt'),'utf8'),/Sitemap:/);
    assert.match(fs.readFileSync(path.join(tmp,'dist','sitemap.xml'),'utf8'),/https:\/\/trbeautyconcept\.com\.br\//);
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});
