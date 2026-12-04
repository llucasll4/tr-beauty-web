'use strict';
// Build-only public metadata. No credentials, session data or offline caching.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {generateLanding}=require('./public-landing.cjs');
const root = path.resolve(__dirname, '..', 'dist');
const domain = 'https://trbeautyconcept.com.br';
const title = 'TR Beauty Concept | Nail Design em Diadema';
const description = 'Nail design em Diadema, SP. Conheça os trabalhos do TR Beauty Concept, inspire-se e agende seu atendimento online.';
const theme = '#FDFBF7';

function chunk(type, data) {
  const header = Buffer.alloc(4); header.writeUInt32BE(data.length);
  const bytes = Buffer.concat([Buffer.from(type), data]);
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i=0;i<8;i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  const tail=Buffer.alloc(4); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([header,bytes,tail]);
}
// A crisp monogram using only geometric shapes and the studio palette.
function png(width,height) {
  const header=Buffer.alloc(13); header.writeUInt32BE(width,0); header.writeUInt32BE(height,4);
  header[8]=8; header[9]=2;
  const raw=Buffer.alloc((width*3+1)*height);
  const cx=width/2, cy=height/2, size=Math.min(width,height)*0.78;
  const bronze=[122,101,91], ink=[64,40,22], paper=[253,251,247], nude=[235,227,217], gold=[191,149,98];
  const seg=(x,y,x1,y1,x2,y2,r)=>{
    const dx=x2-x1,dy=y2-y1;
    const t=Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy)));
    return Math.hypot(x-x1-t*dx,y-y1-t*dy)<=r;
  };
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const u=(x+.5-cx)/size,v=(y+.5-cy)/size;
    const radius=Math.hypot(u,v);
    let color=paper;
    if(radius<.46) color=nude;
    if(radius>.415&&radius<.424) color=gold;
    // T and R, with a fine serif-like monogram silhouette.
    if(seg(u,v,-.285,-.16,-.055,-.16,.015)||
       seg(u,v,-.17,-.16,-.17,.19,.015)||
       seg(u,v,-.22,.19,-.12,.19,.011)||
       seg(u,v,.01,-.16,.01,.19,.015)||
       seg(u,v,.01,-.16,.125,-.16,.015)||
       seg(u,v,.125,-.16,.19,-.115,.015)||
       seg(u,v,.19,-.115,.19,-.03,.015)||
       seg(u,v,.19,-.03,.125,.025,.015)||
       seg(u,v,.125,.025,.01,.025,.015)||
       seg(u,v,.08,.025,.215,.19,.015)||
       seg(u,v,-.04,.19,.065,.19,.011)) color=ink;
    if(seg(u,v,-.15,.275,.20,.275,.004)) color=bronze;
    const i=y*(width*3+1)+1+x*3;
    raw[i]=color[0];raw[i+1]=color[1];raw[i+2]=color[2];
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
function write(name,value){fs.writeFileSync(path.join(root,name),value);}
const htmlPath=path.join(root,'index.html');
let html=fs.readFileSync(htmlPath,'utf8');
if(!/<\/head>/i.test(html)||!/<script\b/i.test(html)) throw Error('Expo index.html inesperado: metadados não aplicados.');
html=html.replace(/<html\b[^>]*>/i,tag=>/\blang\s*=/i.test(tag)?tag.replace(/\blang\s*=\s*["'][^"']*["']/i,'lang="pt-BR"'):tag.replace(/>$/,' lang="pt-BR">'));
html=html.replace(/<title>[\s\S]*?<\/title>/i,'');
html=html.replace(/<meta\b[^>]*\bname=["'](?:description|theme-color|apple-mobile-web-app-capable|apple-mobile-web-app-title|twitter:[^"']+)["'][^>]*\/?>/gi,'');
html=html.replace(/<meta\b[^>]*\bproperty=["']og:[^"']+["'][^>]*\/?>/gi,'');
html=html.replace(/<link\b[^>]*\brel=["'](?:canonical|manifest|icon|shortcut icon|apple-touch-icon)["'][^>]*\/?>/gi,'');
const tags=[
  '<title>'+title+'</title>',
  '<meta name="description" content="'+description+'">',
  '<meta name="theme-color" content="'+theme+'">',
  '<link rel="canonical" href="'+domain+'/">',
  '<meta property="og:type" content="website">',
  '<meta property="og:locale" content="pt_BR">',
  '<meta property="og:site_name" content="TR Beauty Concept">',
  '<meta property="og:title" content="'+title+'">',
  '<meta property="og:description" content="'+description+'">',
  '<meta property="og:url" content="'+domain+'/">',
  '<meta property="og:image" content="'+domain+'/social-cover.png">',
  '<meta property="og:image:width" content="1200">',
  '<meta property="og:image:height" content="630">',
  '<meta property="og:image:alt" content="Monograma TR Beauty Concept">',
  '<meta name="twitter:card" content="summary_large_image">',
  '<meta name="twitter:title" content="'+title+'">',
  '<meta name="twitter:description" content="'+description+'">',
  '<meta name="twitter:image" content="'+domain+'/social-cover.png">',
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<link rel="icon" type="image/png" sizes="192x192" href="/tr-icon-v2-192.png">',
  '<link rel="apple-touch-icon" href="/tr-icon-v2-192.png">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="TR Beauty">',
  '<script type="application/ld+json">'+JSON.stringify({'@context':'https://schema.org','@type':'NailSalon',name:'TR Beauty Concept',url:domain+'/',image:domain+'/social-cover.png',telephone:'+55 11 94690-1167',address:{'@type':'PostalAddress',streetAddress:'Rua Santa Cruz, 537',addressLocality:'Diadema',addressRegion:'SP',addressCountry:'BR'},sameAs:['https://www.instagram.com/__thalitanaildesign/']})+'</script>'
].join('\n');
html=html.replace(/<\/head>/i,tags+'\n</head>');
// Human-readable fallback for browsers without JS. Real crawlable public destinations.
html=html.replace(/<\/body>/i,'<noscript><main style="padding:24px;font-family:system-ui;color:#402816"><h1>TR Beauty Concept — Nail design em Diadema</h1><p>Conheça o estúdio e seus procedimentos. O agendamento online requer JavaScript.</p><p><a href="/#nossos-servicos">Serviços de nail design</a> · <a href="/#experiencia">Sobre o estúdio</a> · <a href="/#endereco">Contato e localização</a></p></main></noscript></body>');
html=html.replace(/<\/head>/i,'<meta name="robots" content="noindex,follow">\n</head>');
write('app.html',html);
const manifest={
  id:'/',name:'TR Beauty Concept',short_name:'TR Beauty',description,lang:'pt-BR',
  start_url:'/app',scope:'/',display:'standalone',background_color:theme,theme_color:theme,
  icons:[192,512].map(n=>({src:'/tr-icon-v2-'+n+'.png',sizes:n+'x'+n,type:'image/png',purpose:'any'}))
};
write('manifest.webmanifest',JSON.stringify(manifest,null,2)+'\n');
write('robots.txt','User-agent: *\nAllow: /\nSitemap: '+domain+'/sitemap.xml\n');
write('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+domain+'/</loc></url></urlset>\n');
// Approved logo, resized from the studio's supplied original.
const brandAppIcons={192:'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',512:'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'};
for(const n of [192,512]){
  const icon=Buffer.from(brandAppIcons[n],'base64');
  write('tr-icon-'+n+'.png',icon);
  write('tr-icon-v2-'+n+'.png',icon);
}
write('social-cover.png',png(1200,630));
// No standalone public pages: only the homepage and existing app are generated.
fs.rmSync(path.join(root,'seo'),{recursive:true,force:true});
generateLanding(root);
console.log('TR Beauty: página pública única, SEO, Open Graph, manifest e ícones gerados.');
