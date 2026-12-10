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
    fs.copyFileSync(path.join(__dirname,'..','scripts','public-landing.cjs'),path.join(tmp,'scripts','public-landing.cjs'));
    fs.mkdirSync(path.join(tmp,'assets','public'),{recursive:true});
    fs.copyFileSync(path.join(__dirname,'..','assets','public','thalita-banner-1600.webp'),path.join(tmp,'assets','public','thalita-banner-1600.webp'));
    fs.copyFileSync(path.join(__dirname,'..','assets','public','thalita-banner-hq.avif'),path.join(tmp,'assets','public','thalita-banner-hq.avif'));
    fs.copyFileSync(path.join(__dirname,'..','assets','public','thalita-rebeca-918.avif'),path.join(tmp,'assets','public','thalita-rebeca-918.avif'));
    const screenshots=Array.from({length:4},(_,i)=>'google-review-'+(i+1)+'.webp');
    const reviewDir=path.join(__dirname,'..','assets','public','reviews');
    fs.mkdirSync(path.join(tmp,'assets','public','reviews'),{recursive:true});
    for(const name of screenshots){
      const source=path.join(reviewDir,name);
      assert(fs.existsSync(source),'Missing original Google screenshot '+name);
      fs.copyFileSync(source,path.join(tmp,'assets','public','reviews',name));
    }
    const index=path.join(tmp,'dist','index.html');
    fs.writeFileSync(index,'<!DOCTYPE html><html lang="en"><head><title>Old</title></head><body><div id="root"></div><script src="/_expo/main.js" defer></script></body></html>');
    execFileSync(process.execPath,[script]);
    const html=fs.readFileSync(path.join(tmp,'dist','app.html'),'utf8');
    const landing=fs.readFileSync(index,'utf8');
    assert.match(landing,/href="\/app" aria-label="Abrir meu perfil e aplicativo"/);
    assert.match(landing,/href="\/app\?agendar=1"/);
    assert.match(landing,/href="\/app\?galeria=1"/);
    assert.match(landing,/<h1>Nail design em Diadema<\/h1>/);
    assert.equal((landing.match(/<h1>/g)||[]).length,1);
    assert.match(landing,/<img src="\/studio\/thalita-banner-1600\.webp" width="1600" height="750"/);
    assert.match(landing,/<div class="editorial-stage"><header class="editorial-header">/);
    assert.match(landing,/<a class="editorial-cta" href="\/app\?agendar=1">Consulte horários disponíveis<\/a>/);
    assert.match(landing,/<div class="editorial-conversion"><a class="editorial-cta" href="\/app\?agendar=1">Consulte horários disponíveis<\/a><p class="editorial-no-account">Um cuidado feito para você\.<\/p><p class="opening-notice" id="opening-notice">Agendamentos pelo site somente para atendimentos a partir de 01\/01\/2027\.<\/p><\/div>/);
    assert.match(landing,/href="#endereco">Endereço/);
    assert.match(landing,/href="#experiencia">O Studio/);
    assert.match(landing,/href="#nossa-profissional">Especialista/);
    assert.match(landing,/href="#contato">Contato/);
    assert.match(landing,/id="endereco"/);
    assert.ok(landing.includes('<a class="editorial-brand" href="/" aria-label="TR Beauty Concept, início"><b>TR BEAUTY</b><span>NAIL DESIGN</span></a>'));
    assert.ok(landing.includes('<a class="studio-footer-brand" href="/" aria-label="TR Beauty Concept, início"><b>TR BEAUTY</b><span>NAIL DESIGN</span></a>'));
    const footer=landing.slice(landing.indexOf('<section class="studio-address"'),landing.indexOf('</footer>')+9);
    assert.match(footer,/<h2 id="address-title">ENDEREÇO<\/h2>/);
    assert.match(footer,/<footer class="studio-footer" id="contato"/);
    assert.match(footer,/href="https:\/\/wa\.me\/5511946901167" aria-label="WhatsApp"><svg/);
    assert.match(footer,/href="https:\/\/www\.instagram\.com\/__thalitanaildesign\/" aria-label="Instagram"><svg/);
    assert.match(footer,/href="\/app">Área da cliente e preferências de privacidade/);
    assert.doesNotMatch(footer.replace(/<[^>]*>/g,''),/5511946901167|94690-1167|horário|HORÁRIO|WhatsApp:/i);
    assert.match(landing,/Rua Santa Cruz, 537/);
    assert.match(landing,/google\.com\/maps\/search/);
    for(const slug of ['alongamento-f1','banho-de-gel','esmaltacao-em-gel']){
      assert(landing.includes('href="#'+slug+'"'));
      assert(landing.includes('<details class="care-menu-item" id="'+slug+'">'));
    }
    assert.doesNotMatch(landing,/href="\/(?:servicos|sobre|contato)(?:[\/#"])/);
    assert.match(landing,/id="public-portfolio"/);
    assert.equal((landing.match(/<div class="portfolio-slide" data-original=/g)||[]).length,6,'Six real portfolio images in initial HTML');
    assert.equal((landing.match(/<a class="portfolio-inspiration" href="\/app\?galeria=1"/g)||[]).length,6,'Snapshot links fall back to the public gallery');
    assert.doesNotMatch(landing,/<div class="portfolio-placeholder">/);
    assert.match(landing,/works\/variants\/d95f78f4-a68b-4ac6-83d1-47a1823cabfd\/feed\.webp/);
    assert.match(landing,/aria-label="Foto anterior"/);
    assert.match(landing,/aria-label="Próxima foto"/);
    assert.doesNotMatch(landing,/data-playback|portfolio-playback/);
    assert.match(landing,/aria-keyshortcuts="Space ArrowLeft ArrowRight"/);
    assert.match(landing,/html,body\{background:#402816\}main\{background:#FAF9F5\}/);
    assert.match(landing,/env\(safe-area-inset-bottom,0px\)/);
    assert.match(landing,/border-top:2px solid #fff/);
    assert.match(landing,/SPEED=42/);
    assert.match(landing,/RESUME_DELAY=2500/);
    assert.match(landing,/id="nossos-servicos"/);
    assert.match(landing,/id="nossa-profissional"/);
    assert.match(landing,/id="avaliacoes"/);
    assert.doesNotMatch(landing,/<a href="#avaliacoes">Avaliações<\/a>/);
    assert.doesNotMatch(landing,/Cada atendimento tem uma história/);
    assert.equal((landing.match(/<article class="review-entry screenshot-review">/g)||[]).length,4);
    for(const name of screenshots){
      const source=fs.readFileSync(path.join(reviewDir,name));
      assert.equal(source.toString('ascii',0,4),'RIFF');
      assert.equal(source.toString('ascii',8,12),'WEBP');
      assert.deepEqual(fs.readFileSync(path.join(tmp,'dist','studio','reviews',name)),source);
      assert(landing.includes('src="/studio/reviews/'+name+'"'));
    }
    assert.match(landing,/id="duvidas"/);
    const policyCopy=["Como funcionam o cancelamento e o reagendamento?","Imprevistos acontecem, e tudo bem! Para reagendar ou cancelar, avise com pelo menos 24 horas de antecedência, direto na aba Reservas da sua conta ou pelo WhatsApp. Assim conseguimos oferecer o horário para outra cliente.","Em caso de cancelamento com menos de 24 horas ou ausência sem aviso, um novo agendamento ou reagendamento só será confirmado mediante o pagamento de um sinal de 50% do valor do serviço.","Atrasos de até 15 minutos são tolerados. Acima disso, o atendimento pode ser reduzido ou reagendado, conforme a agenda do dia.","Se acontecer algo urgente, fale com a gente pelo WhatsApp, que buscamos a melhor solução."];
    const settings=fs.readFileSync(path.join(__dirname,'..','ClientSettings.js'),'utf8');
    for(const paragraph of policyCopy){assert(landing.includes(paragraph),'Missing landing cancellation policy text');assert(settings.includes(paragraph),'Missing app cancellation policy text');}
    assert(!landing.includes('Como altero meu agendamento?'),'Old cancellation FAQ replaced');
    assert.match(landing,/href="\/privacidade\.html">Aviso de Privacidade/);
    const privacy=fs.readFileSync(path.join(tmp,'dist','privacidade.html'),'utf8');
    assert.match(privacy,/<h1>Aviso de Privacidade<\/h1>/);
    assert.match(privacy,/Análise opcional de navegação/);
    assert.match(privacy,/Fotografias e portfólio/);
    assert.doesNotMatch(landing,/aggregateRating|reviewCount|Karine Ramos|Beatriz Esthefany|Karina Melo|Giovanna Gi/);
    assert.match(landing,/rest\/v1\/studio_testimonials/);
    assert.doesNotMatch(landing,/rest\/v1\/appointment_reviews|rest\/v1\/review_publication_requests/);
    assert(landing.indexOf('id="nossos-servicos"')<landing.indexOf('id="nossa-profissional"'));
    assert.match(landing,/Cuidado feito<br>por quem <em>ama\.<\/em>/);
    assert.match(landing,/<h3 class="artist-name">Thalita Rebeca<span/);
    assert.match(landing,/class="artist-book" href="\/app\?agendar=1"/);
    assert.match(landing,/<img src="\/studio\/thalita-rebeca-918\.avif" width="918" height="1600"/);
    const artistPortrait=fs.readFileSync(path.join(tmp,'dist','studio','thalita-rebeca-918.avif'));
    assert.equal(require('node:crypto').createHash('sha1').update(Buffer.from('blob '+artistPortrait.length+'\0')).update(artistPortrait).digest('hex'),'a85099612d8d482dbe9a450834db5e124ebf0801');
    assert.equal((landing.match(/<details class="care-menu-item" id="/g)||[]).length,3);
    assert.match(landing,/Um ritual\.<br><em>Infinitas formas\.<\/em>/);
    assert.match(landing,/class="care-menu-all" href="\/app\?agendar=1"/);
    assert.doesNotMatch(landing,/Escolha seu próximo cuidado/);
    assert.match(landing,/requestAnimationFrame\(frame\)/);
    assert.match(landing,/id="experiencia"/);
    assert.match(landing,/Conheça o studio\.<br><em>Atendimento individual\.<\/em>/);
    assert.doesNotMatch(landing,/<a class="experience-cta"/);
    assert.match(landing,/rest\/v1\/services/);
    assert.match(landing,/Quarta, sexta e sábado: das 08h/);
    assert.match(landing,/rest\/v1\/portfolio_photos/);
    const portrait=fs.readFileSync(path.join(tmp,'dist','studio','thalita-banner-1600.webp'));
    assert.equal(portrait.toString('ascii',0,4),'RIFF');
    assert.equal(portrait.toString('ascii',8,12),'WEBP');
    assert.equal(portrait.length,12704);
    const digest=require('node:crypto').createHash('sha1').update(Buffer.from('blob '+portrait.length+'\0')).update(portrait).digest('hex');
    assert.equal(digest,'23c3a781637379dc358e5771bea781c818abac11');
    assert.match(landing,/<source type="image\/avif" srcset="\/studio\/thalita-banner-hq\.avif">/);
    const high=fs.readFileSync(path.join(tmp,'dist','studio','thalita-banner-hq.avif'));
    assert.equal(high.toString('ascii',4,12),'ftypavif');
    assert.equal(high.length,19287);
    assert.equal(require('node:crypto').createHash('sha1').update(Buffer.from('blob '+high.length+'\0')).update(high).digest('hex'),'7a91d3756613ec360f071477d70a3e11a6f129ea');
    assert.doesNotMatch(landing,/<script[^>]*src=|_expo\/static|service_role/);
    assert.match(html,/name="robots" content="noindex,follow"/);
    assert.match(html,/lang="pt-BR"/);
    assert.match(html,/property="og:image" content="https:\/\/trbeautyconcept\.com\.br\/studio\/thalita-banner-1600\.webp"/);
    assert.match(html,/rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html,/<script src="\/_expo\/main.js" defer>/);
    assert.match(html,/"@type":"NailSalon"/);
    assert.equal((html.match(/<title>/g)||[]).length,1);
    const manifest=JSON.parse(fs.readFileSync(path.join(tmp,'dist','manifest.webmanifest'),'utf8'));
    assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/app');assert.equal(manifest.id,'/');
    assert.deepEqual(manifest.icons.map(x=>x.src),['/tr-icon-v2-192.png','/tr-icon-v2-512.png']);
    for(const page of [html,landing]) assert.ok(page.includes('rel="apple-touch-icon" href="/tr-icon-v2-192.png"'));
    const expectedHashes={192:'bd881900e64e1e88d55f119376849abc680b2ae4aaf18a6d6b336325e6f7ff48',512:'b4ec2766be8207e2ea8d92e366c38cb9ecca814eb73a74d58ea67adbca97aa7f'};
    for(const n of [192,512]){
      const icon=fs.readFileSync(path.join(tmp,'dist','tr-icon-v2-'+n+'.png'));
      assert.equal(require('node:crypto').createHash('sha256').update(icon).digest('hex'),expectedHashes[n]);
      assert.deepEqual(icon,fs.readFileSync(path.join(tmp,'dist','tr-icon-'+n+'.png')));
    }
    for(const page of [html,landing]){
      assert.ok(page.includes('property="og:image" content="https://trbeautyconcept.com.br/studio/thalita-banner-1600.webp"'));
      assert.ok(page.includes('property="og:image:width" content="1600"'));
      assert.ok(page.includes('property="og:image:height" content="750"'));
      assert.ok(page.includes('name="twitter:image" content="https://trbeautyconcept.com.br/studio/thalita-banner-1600.webp"'));
      assert.doesNotMatch(page,/Monograma TR Beauty Concept/);
    }
    for(const cover of ['social-cover.png','social-cover-v2.png']) assert.deepEqual(fs.readFileSync(path.join(tmp,'dist',cover)),fs.readFileSync(path.join(tmp,'dist','tr-icon-v2-512.png')));
    for(const [name,w,h] of [['tr-icon-192.png',192,192],['tr-icon-512.png',512,512],['social-cover.png',512,512],['social-cover-v2.png',512,512]]){
      const png=fs.readFileSync(path.join(tmp,'dist',name));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);
    }
    assert.match(fs.readFileSync(path.join(tmp,'dist','robots.txt'),'utf8'),/Sitemap:/);
    const sitemap=fs.readFileSync(path.join(tmp,'dist','sitemap.xml'),'utf8');
    const config=require('../vercel.json');
    assert.equal(config.rewrites.find(x=>x.source==='/app').destination,'/app.html');
    assert(!config.rewrites.some(x=>x.source==='/(.*)'),'Unknown URLs must not load SPA');
    assert.equal(config.rewrites.find(x=>x.source==='/app/').destination,'/app.html');
    const missing=fs.readFileSync(path.join(tmp,'dist','404.html'),'utf8');
    assert.match(missing,/Página não encontrada/);
    assert.match(missing,/name="robots" content="noindex,follow"/);
    assert.match(landing,/<title>Nail Design em Diadema \| TR Beauty Concept<\/title>/);
    assert.match(landing,/"@type":"OfferCatalog"/);
    assert.match(landing,/"@type":"Service"/);
    assert.equal((sitemap.match(/<loc>/g)||[]).length,1);
    assert.match(sitemap,/<loc>https:\/\/trbeautyconcept\.com\.br\/<\/loc>/);
    assert.match(html,/<noscript>[\s\S]*href="\/#nossos-servicos"/);
    assert.equal(fs.existsSync(path.join(tmp,'dist','seo')),false);
    const destinations={"/servicos":"/#nossos-servicos","/servicos/alongamento-f1":"/#alongamento-f1","/servicos/banho-de-gel":"/#banho-de-gel","/servicos/esmaltacao-em-gel":"/#esmaltacao-em-gel","/sobre":"/#experiencia","/contato":"/#endereco"};
    for(const [source,destination] of Object.entries(destinations)){
      const redirect=config.redirects.find(r=>r.source===source);
      assert.equal(redirect.destination,destination);
      assert.equal(redirect.permanent,true);
      assert(landing.includes('id="'+destination.slice(2)+'"'));
      assert(!config.rewrites.some(r=>r.source===source));
    }
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});

test('public reviews render only explicitly approved real-content entries and escape text',()=>{
  const {renderPublicReviews}=require('../scripts/public-landing.cjs');
  assert.match(renderPublicReviews([]),/Em breve, este espaço/);
  assert.equal((renderPublicReviews().match(/<article class="review-entry">/g)||[]).length,4);
  const fixture=[{published:true,name:'TESTE <nome>',quote:'TESTE <script>alert(1)</script>',rating:4,source:'TESTE fonte'},{published:false,name:'private fixture',quote:'private fixture',rating:5},{published:true,name:'invalid fixture',quote:'invalid fixture',rating:6}];
  const html=renderPublicReviews(fixture);
  assert.equal((html.match(/<article class="review-entry">/g)||[]).length,1);
  assert.match(html,/4 de 5 estrelas/);
  assert.match(html,/TESTE &lt;nome&gt;/);
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<script>|private fixture|invalid fixture|reviews-empty/);
});
