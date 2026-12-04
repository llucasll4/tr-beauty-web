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
    fs.copyFileSync(path.join(__dirname,'..','scripts','public-seo-pages.cjs'),path.join(tmp,'scripts','public-seo-pages.cjs'));
    fs.copyFileSync(path.join(__dirname,'..','scripts','public-landing.cjs'),path.join(tmp,'scripts','public-landing.cjs'));
    fs.mkdirSync(path.join(tmp,'assets','public'),{recursive:true});
    fs.copyFileSync(path.join(__dirname,'..','assets','public','thalita-banner-1600.webp'),path.join(tmp,'assets','public','thalita-banner-1600.webp'));
    const index=path.join(tmp,'dist','index.html');
    fs.writeFileSync(index,'<!DOCTYPE html><html lang="en"><head><title>Old</title></head><body><div id="root"></div><script src="/_expo/main.js" defer></script></body></html>');
    execFileSync(process.execPath,[script]);
    const html=fs.readFileSync(path.join(tmp,'dist','app.html'),'utf8');
    const landing=fs.readFileSync(index,'utf8');
    assert.match(landing,/href="\/app" aria-label="Abrir meu perfil e aplicativo"/);
    assert.match(landing,/href="\/app\?agendar=1"/);
    assert.match(landing,/href="\/app\?galeria=1"/);
    assert.match(landing,/Unhas impecáveis\.<br>Um cuidado só seu\./);
    assert.match(landing,/<img src="\/studio\/thalita-banner-1600\.webp" width="1600" height="750"/);
    assert.match(landing,/<div class="editorial-stage"><header class="editorial-header">/);
    assert.match(landing,/<a class="editorial-cta" href="\/app">Acesse o App<\/a>/);
    assert.match(landing,/href="\/contato#endereco">Endereço/);
    assert.match(landing,/href="\/sobre">O Studio/);
    assert.doesNotMatch(landing,/storage\/v1\/object\/public\/portfolio\//);
    const portrait=fs.readFileSync(path.join(tmp,'dist','studio','thalita-banner-1600.webp'));
    assert.equal(portrait.toString('ascii',0,4),'RIFF');
    assert.equal(portrait.toString('ascii',8,12),'WEBP');
    assert.equal(portrait.length,12704);
    const digest=require('node:crypto').createHash('sha1').update(Buffer.from('blob '+portrait.length+'\0')).update(portrait).digest('hex');
    assert.equal(digest,'23c3a781637379dc358e5771bea781c818abac11');
    assert.doesNotMatch(landing,/<script[^>]*src=|_expo\/static|service_role/);
    assert.match(html,/name="robots" content="noindex,follow"/);
    assert.match(html,/lang="pt-BR"/);
    assert.match(html,/property="og:image" content="https:\/\/trbeautyconcept\.com\.br\/social-cover\.png"/);
    assert.match(html,/rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html,/<script src="\/_expo\/main.js" defer>/);
    assert.match(html,/"@type":"NailSalon"/);
    assert.equal((html.match(/<title>/g)||[]).length,1);
    const manifest=JSON.parse(fs.readFileSync(path.join(tmp,'dist','manifest.webmanifest'),'utf8'));
    assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/app');assert.equal(manifest.id,'/');
    for(const [name,w,h] of [['tr-icon-192.png',192,192],['tr-icon-512.png',512,512],['social-cover.png',1200,630]]){
      const png=fs.readFileSync(path.join(tmp,'dist',name));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);
    }
    assert.match(fs.readFileSync(path.join(tmp,'dist','robots.txt'),'utf8'),/Sitemap:/);
    const sitemap=fs.readFileSync(path.join(tmp,'dist','sitemap.xml'),'utf8');
    const {routes}=require('../scripts/public-seo-pages.cjs');
    const config=require('../vercel.json');
    assert.equal(config.rewrites.find(x=>x.source==='/app').destination,'/app.html');
    assert.equal(config.rewrites.find(x=>x.source==='/(.*)').destination,'/app.html');
    assert.equal((sitemap.match(/<loc>/g)||[]).length,7);
    assert.match(html,/<noscript>[\s\S]*href="\/servicos"/);
    const titles=new Set(),descriptions=new Set();
    for(const route of routes){
      const rewrite=config.rewrites.find(r=>r.source===route);
      assert.equal(rewrite.destination,'/seo'+route+'.html');
      assert(config.rewrites.indexOf(rewrite)<config.rewrites.findIndex(r=>r.source==='/(.*)'));
      const page=fs.readFileSync(path.join(tmp,'dist','seo'+route+'.html'),'utf8');
      assert(page.includes('<link rel="canonical" href="https://trbeautyconcept.com.br'+route+'">'));
      assert(sitemap.includes('<loc>https://trbeautyconcept.com.br'+route+'</loc>'));
      assert.equal((page.match(/<h1>/g)||[]).length,1);
      assert.equal((page.match(/<title>/g)||[]).length,1);
      assert.match(page,/href="\/app\?agendar=1"/);
      assert.doesNotMatch(page,/<script\b(?! type="application\/ld\+json")|_expo\/static|aggregateRating|reviewCount|service_role/);
      const data=JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      assert(data['@graph'].some(x=>x['@type']==='NailSalon'));
      titles.add(page.match(/<title>(.*?)<\/title>/)[1]);
      descriptions.add(page.match(/name="description" content="([^"]+)"/)[1]);
    }
    assert.equal(titles.size,6);assert.equal(descriptions.size,6);
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});
