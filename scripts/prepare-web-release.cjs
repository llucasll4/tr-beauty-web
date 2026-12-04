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
  '<link rel="icon" type="image/png" sizes="192x192" href="/tr-icon-192.png">',
  '<link rel="apple-touch-icon" href="/tr-icon-192.png">',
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
  icons:[192,512].map(n=>({src:'/tr-icon-'+n+'.png',sizes:n+'x'+n,type:'image/png',purpose:'any'}))
};
write('manifest.webmanifest',JSON.stringify(manifest,null,2)+'\n');
write('robots.txt','User-agent: *\nAllow: /\nSitemap: '+domain+'/sitemap.xml\n');
write('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+domain+'/</loc></url></urlset>\n');
for(const n of [192,512]) write('tr-icon-'+n+'.png',png(n,n));
write('social-cover.png',png(1200,630));
// No standalone public pages: only the homepage and existing app are generated.
fs.rmSync(path.join(root,'seo'),{recursive:true,force:true});
generateLanding(root);
console.log('TR Beauty: página pública única, SEO, Open Graph, manifest e ícones gerados.');
