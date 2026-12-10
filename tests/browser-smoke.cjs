'use strict';

/**
 * TR Beauty Concept browser smoke test. Runs only against a local, disposable
 * Expo web export with fake Supabase data — never signs in to production.
 * Requires NODE_PATH pointing at a globally installed, pinned playwright.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..', 'dist');
const artifacts = path.resolve(__dirname, '..', 'test-artifacts');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ttf': 'font/ttf',
};
const testServices = [{
  id: '00000000-0000-4000-8000-000000000101',
  name: 'Banho de Gel', description: 'Serviço de exemplo para o teste',
  category: 'unhas', active: true, price: 120, duration_minutes: 90,
  redeem_points: 300, maintenance_interval_days:21,
}, {
  id: '00000000-0000-4000-8000-000000000102',
  name: 'Alongamento', description: 'Outro exemplo do teste',
  category: 'unhas', active: true, price: 160, duration_minutes: 120,
  redeem_points: 400, maintenance_interval_days:null,
}];

function localServer() {
  const server = http.createServer((req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      // Match the configured legacy redirects before SPA fallback.
      const config=require('../vercel.json');
      const redirect=config.redirects?.find(rule=>rule.source===pathname);
      if(redirect){res.writeHead(redirect.permanent?308:307,{location:redirect.destination});res.end();return;}
      const rewrite=config.rewrites.find(rule=>rule.source===pathname);
      let file = path.resolve(root, '.' + (rewrite?.destination||pathname));
      if (!file.startsWith(root + path.sep) && file !== root) {
        res.writeHead(403); res.end(); return;
      }
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      let status=200;
      if (!fs.existsSync(file)||!fs.statSync(file).isFile()) {file=path.join(root,'404.html');status=404;}
      const type = mime[path.extname(file)] || 'application/octet-stream';
      res.writeHead(status, {'content-type': type, 'cache-control': 'no-store'});
      fs.createReadStream(file).pipe(res);
    } catch (error) {
      res.writeHead(500);
      res.end('Static server failed');
    }
  });
  return server;
}

function jwt(payload) {
  return [
    Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),
    Buffer.from(JSON.stringify(payload)).toString('base64url'),
    'test-signature',
  ].join('.');
}
function fakeSession(role) {
  const id = role === 'admin'
    ? '00000000-0000-4000-8000-000000000002'
    : '00000000-0000-4000-8000-000000000001';
  const issued = Math.floor(Date.now() / 1000);
  const user = {
    id, aud: 'authenticated', role: 'authenticated',
    email: role + '@browser-test.invalid',
    created_at: new Date().toISOString(),
    app_metadata: {provider: 'email', providers: ['email']},
    user_metadata: {full_name: role === 'admin' ? 'Admin Teste' : 'Cliente Teste'},
  };
  return {
    access_token: jwt({sub:id, role:'authenticated', aud:'authenticated', iat:issued, exp:issued + 86400}),
    refresh_token: 'browser-test-refresh',
    token_type: 'bearer',
    expires_in: 86400, expires_at: issued + 86400,
    user,
  };
}

async function mockSupabase(page, role) {
  let noShowRecorded = false;
  let marketingOptIn = role === 'campaign-consented';
  let campaignCreated = false;
  let campaignStatus = 'draft';
  await page.route('https://example.supabase.co/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const entity = url.pathname.split('/').pop();
    const accept = request.headers()['accept'] || '';
    let data = [];
    let code = 200;
    if (url.pathname.includes('/storage/v1/object/public/portfolio/')) {
      await route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=','base64')});
      return;
    }
    if (url.pathname.includes('/auth/v1/user')) {
      data = fakeSession(role || 'client').user;
    } else if (url.pathname.includes('/auth/v1/')) {
      data = {message:'Authentication unavailable in local smoke tests'};
      code = 400;
    } else if (url.pathname.includes('/rest/v1/rpc/')) {
      data = entity === 'get_my_loyalty'
        ? {balance:role==='retention-reward'?350:0,enabled:true,lifetime_points:role==='retention-reward'?350:0}
        : entity === 'get_my_vip_summary' ? {lifetime_points:role==='retention-reward'?350:0}
        : entity === 'growth_funnel_summary' ? {days:request.postDataJSON()?.p_days||7,stages:{home_view:10,booking_started:7,service_selected:5,auth_started:4,auth_completed:3,availability_view:3,slot_selected:2,booking_submitted:2}}
        : entity === 'public_available_slots' ? [{starts_at:request.postDataJSON().p_date+'T23:00:00.000Z'}]
        : entity === 'available_slots' ? (role==='public-return'?[{starts_at:request.postDataJSON().p_date+'T23:00:00.000Z'}]:[])
        : entity === 'available_reschedule_slots' ? [{
            starts_at:(request.postDataJSON()?.p_date||'2030-03-15')+'T15:00:00.000Z',
          }]
        : entity === 'reschedule_appointment'
          ? '00000000-0000-4000-8000-000000009998'
        : entity === 'p4_marketing_summary' ? {
            consented:marketingOptIn?1:0,
            published:campaignStatus==='published'?1:0,
            drafts:campaignCreated&&campaignStatus==='draft'?1:0,
          }
        : entity === 'p4_operational_metrics' ? {
            year:2026,month:11,timezone:'America/Sao_Paulo',
            minutes:{capacity:10200,booked:4000,blocked:120},
            metrics:{bookings:10,cancelled:1,rescheduled:2,
              completed:4,confirmed_no_shows:noShowRecorded?1:0,
              unreviewed_confirmed:noShowRecorded?0:1,unconfirmed_past:0,
              attended_or_absent:noShowRecorded?5:4},
            review:[{
              id:'00000000-0000-4000-8000-000000008881',
              starts_at:'2026-11-10T12:00:00Z',
              ends_at:'2026-11-10T13:00:00Z',
              client:'Cliente Fictícia',
              service:'Banho de Gel',status:'confirmed',
              no_show_id:noShowRecorded
                ? '00000000-0000-4000-8000-000000008889':null,
            }],
            review_limit:40,
          }
        : entity === 'p6_financial_dashboard' ? {
            metrics:{completed:1,revenue:120,ticket:120,clients:1,
              confirmed:0,confirmed_value:0,pending:0,cancelled:0},
            series:[],services:[],
          }
        : entity === 'p3_delivery_health' ? {
            as_of:'2026-11-12T13:40:00Z',overdue_threshold_minutes:15,
            total_overdue:1,total_failed:1,issues_limit:20,
            channels:[
              {channel:'email',pending:2,overdue:1,processing:0,sent:4,
                failed:0,skipped:1,last_sent_at:'2026-11-12T12:00:00Z'},
              {channel:'whatsapp',pending:0,overdue:0,processing:0,sent:0,
                failed:1,skipped:0,last_sent_at:null},
            ],
            recent_issues:[
              {channel:'whatsapp',event_type:'booking_confirmed',status:'failed',
                scheduled_for:'2026-11-12T11:00:00Z',
                processed_at:'2026-11-12T11:01:00Z',attempts:1},
              {channel:'email',event_type:'reminder_24h',status:'pending',
                scheduled_for:'2026-11-12T11:00:00Z',processed_at:null,attempts:0},
            ],
          }
        : entity === 'p3_financial_snapshot' ? {
            metrics:{estimated_completed:120,registered_for_services:30,
              unrecorded:90,received_in_period:30,rent_reserve:6,after_rent:24,completed_count:1},
            appointments:[{id:'00000000-0000-4000-8000-000000008888',
              service:'Banho de Gel',client:'Cliente Fictícia',
              starts_at:'2026-11-12T16:00:00Z',price:120,registered:30,remaining:90}],
            receipts:[{id:'00000000-0000-4000-8000-000000009999',
              appointment_id:'00000000-0000-4000-8000-000000008888',
              client:'Cliente Fictícia',service:'Banho de Gel',amount:30,rent_reserve:6,after_rent:24,
              method:'pix',received_at:'2026-11-12T17:00:00Z'}],
            appointments_limit:60,receipts_limit:40,
          } : {};
    } else {
      switch (entity) {
        case 'services': data = testServices; break;
        case 'studio_testimonials': data = []; break;
        case 'review_publication_requests': data = []; break;
        case 'vip_settings': data = accept.includes('vnd.pgrst.object')?{silver_points:500,gold_points:1000}:[{silver_points:500,gold_points:1000}]; break;
        case 'business_hours': data = [2,3,4,5,6].map(weekday => ({weekday,enabled:true})); break;
        case 'profiles':
          data = {
            id: (role === 'admin' ? fakeSession('admin') : fakeSession('client')).user.id,
            role: role === 'admin' ? 'admin' : 'client',
            phone: '11999999999',
            full_name: role === 'admin' ? 'Admin Teste' : 'Cliente Teste',
            avatar_path: null,
          };
          if (!accept.includes('vnd.pgrst.object')) data = [data];
          break;
        case 'account_deletion_requests':
          data = role === 'admin' ? [{
            id:'00000000-0000-4000-8000-000000007777',
            user_id:'00000000-0000-4000-8000-000000000001',
            created_at:'2026-11-11T12:00:00Z',
            status:'pending',response_note:null,handled_at:null,
          }] : [];
          break;
        case 'portfolio_photos':
          data=role==='gallery'?Array.from({length:8},(_,i)=>({
            id:'00000000-0000-4000-8000-000000000'+String(500+i),
            title:'Inspiração teste '+(i+1),caption:'Foto fictícia de teste',
            image_path:'works/test-'+(i+1)+'.png',extra_image_paths:[],like_count:0,
            image_variants:i===0?{'works/test-1.png':{thumb:'works/variants/test-1/thumb.webp',feed:'works/variants/test-1/feed.webp',detail:'works/variants/test-1/detail.webp'}}:{},
            service_id:testServices[i%2].id,sort_order:i,created_at:new Date(Date.UTC(2026,0,20-i)).toISOString(),
          })):[];
          break;
        case 'notifications':
        case 'admin_notifications':
          data = [];
          break;
        case 'appointments':
          if(role==='retention-history'&&(url.searchParams.get('select')||'').includes('price_at_booking')){
            data=[{
              id:'00000000-0000-4000-8000-000000008896',client_id:'00000000-0000-4000-8000-000000000001',
              service_id:testServices[1].id,starts_at:new Date(Date.now()-20*86400000).toISOString(),ends_at:new Date(Date.now()-20*86400000+7200000).toISOString(),status:'completed',price_at_booking:160,points_redeemed:null,services:{name:'Alongamento'}
            },{
              id:'00000000-0000-4000-8000-000000008897',client_id:'00000000-0000-4000-8000-000000000001',
              service_id:'00000000-0000-4000-8000-000000000999',starts_at:new Date(Date.now()-40*86400000).toISOString(),ends_at:new Date(Date.now()-40*86400000+3600000).toISOString(),status:'completed',price_at_booking:70,points_redeemed:null,services:{name:'Serviço antigo'}
            }];
          }else if((role==='maintenance'||role==='maintenance-booked')
              && (url.searchParams.get('status')||'').includes('completed')){
            data=[{
              id:'00000000-0000-4000-8000-000000008894',
              service_id:'00000000-0000-4000-8000-000000000101',
              client_id:'00000000-0000-4000-8000-000000000001',
              ends_at:new Date(Date.now()-19*86400000).toISOString(),
              status:'completed',
              services:{id:'00000000-0000-4000-8000-000000000101',
                name:'Banho de Gel',active:true,maintenance_interval_days:21},
            }];
          }else if(role==='maintenance-booked' &&
              (url.searchParams.get('status')||'').includes('pending')){
            data=[{
              id:'00000000-0000-4000-8000-000000008895',
              service_id:'00000000-0000-4000-8000-000000000101',
              client_id:'00000000-0000-4000-8000-000000000001',
              starts_at:new Date(Date.now()+7*86400000).toISOString(),
              status:'confirmed',
              services:{name:'Banho de Gel'},
            }];
          }else{
            data = role === 'reschedule' ? [{
              id:'00000000-0000-4000-8000-000000008881',
              client_id:'00000000-0000-4000-8000-000000000001',
              starts_at:new Date(Date.now()+14*86400000).toISOString(),
              ends_at:new Date(Date.now()+14*86400000+90*60000).toISOString(),
              status:'confirmed',price_at_booking:120,points_redeemed:null,
              services:{name:'Banho de Gel'}
            }] : [];
          }
          break;
        case 'appointment_no_shows':
          if (request.method()==='POST') noShowRecorded=true;
          data=[];
          break;
        case 'marketing_campaigns': {
          const saved={id:'00000000-0000-4000-8000-000000003333',
            title:'Novidade especial TR Beauty',
            body:'Uma novidade delicada está esperando por você no nosso estúdio.',
            cta:'book',status:campaignStatus,duration_days:30,
            created_at:'2026-11-13T12:00:00Z',
            published_at:campaignStatus==='draft'?null:'2026-11-13T13:00:00Z',
            expires_at:'2026-12-13T13:00:00Z',
          };
          if(request.method()==='POST'){
            campaignCreated=true; data=[];
          }else if(request.method()==='PATCH'){
            campaignStatus=request.postDataJSON()?.status||campaignStatus;
            data=[{id:saved.id,status:campaignStatus}];
          }else if(role==='admin'){
            data=campaignCreated?[{...saved,status:campaignStatus}]:[];
          }else if(marketingOptIn&&role==='campaign-consented'){
            data=[{...saved,status:'published'}];
          }else{
            data=[];
          }
          if(accept.includes('vnd.pgrst.object')&&Array.isArray(data)){
            data=data[0]||null;
          }
          break;
        }
        case 'client_care_preferences':
          if(request.method()==='POST'){
            const fields=request.postDataJSON()||{};
            if(Object.prototype.hasOwnProperty.call(fields,'marketing_opt_in'))
              marketingOptIn=!!fields.marketing_opt_in;
            data=[];
          }else{
            const row={marketing_opt_in:marketingOptIn,
              marketing_consented_at:marketingOptIn?'2026-11-13T12:00:00Z':null,
              app_alerts_enabled:true,service_style:'sem_preferencia',
              favorite_drink:'sem_preferencia'};
            data=accept.includes('vnd.pgrst.object')?row:[row];
          }
          break;
        case 'points_ledger':
        default: data = [];
      }
    }
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'content-range': '0-0/0',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range',
    };
    await route.fulfill({
      status: code,
      headers,
      body: request.method() === 'HEAD' ? '' : JSON.stringify(data),
    });
  });
}

async function testPage(browser, baseUrl, name, options, run) {
  const {testRole, ...contextOptions} = options;
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const failures = [];
  page.on('pageerror', e => failures.push(e?.stack || String(e)));
  page.on('crash', () => failures.push('Chromium renderer crashed'));
  page.on('response', response => {
    if (response.url().startsWith(baseUrl) && response.status() >= 400)
      failures.push('App asset HTTP ' + response.status() + ': ' + response.url());
  });

  if (options.testRole) {
    const session = fakeSession(options.testRole);
    await page.addInitScript(sessionJson => {
      window.localStorage.setItem('sb-example-auth-token', sessionJson);
    }, JSON.stringify(session));
  }
  await mockSupabase(page, options.testRole);
  const start = Date.now();

  try {
    const response = await page.goto(new URL('/app',baseUrl).href, {waitUntil:'domcontentloaded',timeout:30000});
    assert.equal(response.status(), 200, name + ': initial HTML must be 200');
    await run(page);
    await page.waitForTimeout(350);
    assert.deepEqual(failures, [], name + ': no uncaught JavaScript errors or missing app assets');
    assert((await page.locator('body').innerText()).trim().length >= 80,
      name + ': the page cannot be blank');
    console.log('PASS ' + name + ' (' + (Date.now() - start) + 'ms)');
  } catch (error) {
    fs.mkdirSync(artifacts, {recursive: true});
    const screenshot = path.join(artifacts, name.replaceAll(/[^a-z0-9_-]/gi, '-') + '.png');
    await page.screenshot({path:screenshot,fullPage:true,timeout:5000}).catch(()=>{});
    const body = await page.locator('body').innerText({timeout:1500}).catch(()=>'(unavailable)');
    console.error('FAIL ' + name + ': ' + String(error));
    console.error('Body excerpt: ' + body.slice(0,1200));
    console.error('Browser exceptions: ' + failures.join('\n').slice(0,4500));
    console.error('Screenshot saved at ' + screenshot);
    throw error;
  } finally {
    await context.close();
  }
}

async function main() {
  assert(fs.existsSync(path.join(root, 'index.html')), 'Run npm run build before browser tests');
  const server = localServer();
  await new Promise((resolve,reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/';
  let browser;
  try {
    browser = await chromium.launch({headless:true});
    // Public homepage remains readable without JS; retired pages redirect.
    const seoContext=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:720}});
    const seoPage=await seoContext.newPage();
    try{
      for(const redirect of require('../vercel.json').redirects.filter(r=>!r.source.startsWith('/seo/')&&!r.source.endsWith('/'))){
        const response=await seoPage.goto(new URL(redirect.source,baseUrl).href);
        assert.equal(response.status(),200);
        assert.equal(new URL(seoPage.url()).pathname,'/');
        assert.equal(new URL(seoPage.url()).hash,redirect.destination.slice(1));
        assert.equal(await seoPage.locator('h1').count(),1);
        assert.equal(await seoPage.locator('link[rel="canonical"]').getAttribute('href'),'https://trbeautyconcept.com.br/');
        assert.equal(await seoPage.locator('script[src]').count(),0);
      }
      const missing=await seoPage.goto(new URL('/endereco-inexistente-seo-test',baseUrl).href);
      assert.equal(missing.status(),404);
      await seoPage.getByRole('heading',{name:'Página não encontrada'}).waitFor({state:'visible'});
      const app=await seoPage.goto(new URL('/app/',baseUrl).href);
      assert.equal(app.status(),200);
      assert.equal(await seoPage.locator('meta[name="robots"]').getAttribute('content'),'noindex,follow');
      const privacy=await seoPage.goto(new URL('/privacidade',baseUrl).href);
      assert.equal(privacy.status(),200);
      await seoPage.getByRole('heading',{name:'Aviso de Privacidade'}).waitFor({state:'visible'});
      console.log('PASS single-page-static-and-legacy-redirects-and-real-404');
    }finally{await seoContext.close();}
    // Verify the guest does not fetch the administrative screen chunk at startup.
    await testPage(browser,baseUrl,'guest-startup-no-admin-chunk',{viewport:{width:390,height:844}},async page=>{
      await page.getByText('Unhas impecáveis. Um momento só seu.',{exact:true}).waitFor({state:'visible',timeout:25000});
      const scripts=await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/_expo/static/js/web/')).map(e=>e.name));
      assert(scripts.length>0,'Entry scripts were loaded');
      assert(!scripts.some(s=>/\/AdminScreen-[^/]+\.js(?:$|\?)/i.test(s)),'Admin screen must not load for guests');
    });
    await testPage(browser,baseUrl,'public-landing-profile-and-booking',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true},async page=>{
        await page.clock.setFixedTime(new Date('2026-12-09T15:00:00Z'));
        await page.goto(baseUrl);
        await page.locator('.editorial-conversion').getByText('Um cuidado feito para você.',{exact:true}).waitFor({state:'visible'});
        assert.equal((await page.locator('.editorial-conversion').innerText()).trim().replace(/\s+/g,' '),'Consulte horários disponíveis Um cuidado feito para você. Agendamentos pelo site somente para atendimentos a partir de 01/01/2027.');
        assert.equal(await page.getByRole('heading',{level:1,name:'Nail design em Diadema'}).count(),1);
        assert.equal(await page.locator('script[src]').count(),0,'No Expo bundle on marketing page');
        const portrait=page.locator('.editorial-hero img');
        await portrait.waitFor({state:'visible'});
        await page.waitForFunction(()=>document.querySelector('.editorial-hero img')?.naturalWidth===1600);
        assert((await portrait.evaluate(img=>img.currentSrc)).endsWith('/studio/thalita-banner-hq.avif'),'Chromium uses the improved banner');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No mobile overflow');
        assert.equal(await page.getByRole('link',{name:'Consulte horários disponíveis',exact:true}).getAttribute('href'),'/app?agendar=1');
        await page.getByLabel('Serviços',{exact:true}).click();
        await page.getByRole('link',{name:'Todos os serviços',exact:true}).click();
        await page.locator('#nossos-servicos').getByRole('heading',{name:'Um ritual. Infinitas formas.'}).waitFor({state:'visible'});
        assert.equal(new URL(page.url()).hash,'#nossos-servicos');
        await page.goto(baseUrl);
        await page.getByRole('link',{name:'Abrir meu perfil e aplicativo'}).click();
        await page.getByText('Unhas impecáveis. Um momento só seu.',{exact:true}).waitFor({state:'visible'});
        assert.equal(new URL(page.url()).pathname,'/app');
        await page.getByText(/Agendamentos pelo site somente para atendimentos a partir de 01\/01\/2027/).waitFor({state:'visible'});
        await page.goto(baseUrl);
        await page.getByRole('link',{name:'Consulte horários disponíveis',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
        assert.equal(new URL(page.url()).pathname,'/app');
        await page.goto(baseUrl);
        await page.getByRole('link',{name:'Endereço',exact:true}).click();
        await page.locator('#endereco').waitFor({state:'visible'});
        assert.equal(new URL(page.url()).hash,'#endereco');
        await page.goto(baseUrl);
        await page.getByRole('link',{name:'Consulte horários disponíveis',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
        await page.goto(baseUrl);
        await page.getByRole('link',{name:'Ver galeria',exact:true}).click();
        await page.getByRole('button',{name:'Explorar',exact:true}).waitFor({state:'visible'});
      });
    // The public first fold must adapt to wide and short desktop browsers.
    for(const viewport of [{width:1280,height:720},{width:1440,height:900},{width:1024,height:600},{width:320,height:640},{width:320,height:568},{width:390,height:667},{width:390,height:844},{width:430,height:932}]){
      await testPage(browser,baseUrl,'editorial-responsive-'+viewport.width+'x'+viewport.height,{viewport},async page=>{
        await page.goto(baseUrl);
        await page.waitForFunction(()=>document.querySelector('.editorial-hero img')?.naturalWidth===1600);
        const geometry=await page.evaluate(()=>{
          const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom};};
          return {width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,stage:rect('.editorial-stage'),header:rect('.editorial-header'),hero:rect('.editorial-hero'),photo:rect('.editorial-hero img'),cta:rect('.editorial-cta'),copy:rect('.editorial-conversion'),tagline:rect('.editorial-no-account'),headerPosition:getComputedStyle(document.querySelector('.editorial-header')).position,objectFit:getComputedStyle(document.querySelector('.editorial-hero img')).objectFit};
        });
        assert(geometry.scrollWidth<=viewport.width,'No horizontal overflow');
        assert(Math.abs(geometry.hero.w-viewport.width)<=1,'Hero spans the entire viewport');
        {
          assert.equal(geometry.headerPosition,'absolute','Header overlays the hero on desktop AND mobile');
          assert(Math.abs(geometry.hero.y-geometry.header.y)<=1,'Header and hero share the top edge');
          assert.equal(geometry.objectFit,'cover','Full-width landscape photo retains its aspect ratio');
          assert(geometry.cta.bottom<=viewport.height,'CTA visible in first fold');
          assert(geometry.cta.y>=geometry.header.bottom,'CTA below navigation');
          assert(geometry.copy.y>=geometry.header.bottom,'Commercial copy does not overlap the menu');
          assert(geometry.copy.bottom<=viewport.height,'All conversion content is visible in the first fold');
          assert(geometry.tagline.y>=geometry.cta.bottom&&geometry.tagline.bottom<=viewport.height,'Small tagline below CTA and above fold');
          assert(Math.abs(geometry.photo.w-geometry.hero.w)<=1&&Math.abs(geometry.photo.h-geometry.hero.h)<=1,'Banner fills stage without side margins');
          assert(await page.locator('.editorial-hero img').evaluate(img=>img.naturalWidth===1600&&img.naturalHeight===750),'Original landscape aspect ratio preserved');
        }
        if(viewport.width<760){
          const mobile=await page.evaluate(()=>{
            const header=document.querySelector('.editorial-header'),nav=document.querySelector('.editorial-nav'),brand=document.querySelector('.editorial-brand'),profile=document.querySelector('.editorial-profile');
            const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
            return {background:getComputedStyle(header).backgroundColor,nav:rect(nav),brand:rect(brand),profile:rect(profile),links:[...nav.querySelectorAll(':scope>a,:scope>details>summary')].map(rect),divider:document.querySelector('#public-portfolio').getBoundingClientRect().top-document.querySelector('.editorial-stage').getBoundingClientRect().bottom};
          });
          assert.equal(mobile.background,'rgba(0, 0, 0, 0)','No detached beige header');
          assert(geometry.hero.h>=viewport.height*.88&&geometry.hero.h<=viewport.height,'Integrated first fold fills mobile viewport');
          assert(mobile.brand.right<=mobile.profile.left+1,'Logo and profile do not overlap');
          assert.equal(mobile.links.length,5);
          assert(mobile.links.every(r=>r.left>=-1&&r.right<=viewport.width+1&&Math.abs(r.top-mobile.links[0].top)<=1),'Five menu items fit one row');
          assert(Math.abs(mobile.divider)<=1,'Gallery starts directly after cover');
          const nav=page.locator('.editorial-nav');
          await nav.getByLabel('Serviços',{exact:true}).click();
          const menu=nav.getByRole('link',{name:'Banho de gel',exact:true});await menu.waitFor({state:'visible'});
          const bounds=await menu.boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=viewport.width+1,'Dropdown fits mobile');
          await menu.click();
          assert.equal(new URL(page.url()).hash,'#banho-de-gel');
          assert.equal(await page.locator('#banho-de-gel').evaluate(e=>e.open),true);
          await page.goto(baseUrl);
        }
        await page.getByRole('link',{name:'Consulte horários disponíveis',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
      });
    }
    for(const viewport of [{width:390,height:844},{width:1280,height:720}]){
      await testPage(browser,baseUrl,'public-portfolio-carousel-'+viewport.width,{viewport,reducedMotion:'reduce'},async page=>{
        let reads=0;
        await page.route('https://example.supabase.co/rest/v1/portfolio_photos?*',async route=>{
          const request=route.request();const u=new URL(request.url());
          if(u.searchParams.get('select')!=='id,title,image_path,extra_image_paths,image_variants')return route.fallback();
          reads++;
          assert.equal(request.method(),'GET');
          assert.equal(request.headers().authorization,undefined,'No session credential needed');
          await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
            {id:'1',title:'Trabalho 1',image_path:'works/one.png',extra_image_paths:['works/extra.png'],image_variants:{'works/one.png':{feed:'works/variants/one/feed.webp'}}},
            ...Array.from({length:5},(_,i)=>({id:String(i+2),title:'Trabalho '+(i+2),image_path:'works/photo-'+(i+2)+'.png',extra_image_paths:[],image_variants:{}}))
          ])});
        });
        await page.goto(baseUrl);
        const gallery=page.locator('#public-portfolio');await gallery.scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>document.querySelectorAll('.portfolio-slide img').length===7);
        assert.equal(reads,1);
        assert.equal(await gallery.locator('img').first().getAttribute('src'),'https://example.supabase.co/storage/v1/object/public/portfolio/works/variants/one/feed.webp');
        assert.equal(await gallery.locator('img[loading="lazy"]').count(),7);
        const rail=gallery.locator('.portfolio-rail');const before=await rail.evaluate(e=>e.scrollLeft);
        await gallery.getByRole('button',{name:'Próxima foto',exact:true}).click();
        await page.waitForFunction(x=>document.querySelector('.portfolio-rail').scrollLeft>x+10,before);
        await gallery.getByRole('button',{name:'Foto anterior',exact:true}).click();
        await page.waitForFunction(()=>document.querySelector('.portfolio-rail').scrollLeft<=2);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      });
    }
    for(const viewport of [{width:390,height:844},{width:1280,height:720}]){
      await testPage(browser,baseUrl,'portfolio-visible-when-api-fails-'+viewport.width,{viewport,reducedMotion:'reduce'},async page=>{
        await page.route('https://example.supabase.co/rest/v1/portfolio_photos?*',r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}));
        await page.goto(baseUrl);
        const section=page.locator('#public-portfolio');await section.scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>[...document.querySelectorAll('.portfolio-slide img')].some(i=>i.complete&&i.naturalWidth>0));
        await page.waitForTimeout(250);
        assert.equal(await section.locator('.portfolio-slide:not([hidden])').count(),6);
        assert.equal(await section.locator('.portfolio-link').isVisible(),false);
        const geometry=await page.evaluate(()=>{const hero=document.querySelector('.editorial-stage').getBoundingClientRect(),rail=document.querySelector('.portfolio-rail').getBoundingClientRect(),slide=document.querySelector('.portfolio-slide').getBoundingClientRect();return {gap:rail.top-hero.bottom,rail:rail.width,slide:slide.width};});
        assert(Math.abs(geometry.gap-2)<=1,'Only a fine white separator below hero');
        assert.equal(await section.evaluate(e=>getComputedStyle(e).borderTopColor),'rgb(255, 255, 255)');
        assert(Math.abs(geometry.rail-viewport.width)<=1,'Full-bleed rail');
        assert(Math.abs(geometry.slide-viewport.width*(viewport.width>=760?.25:.72))<=2,'Responsive photo width');
        await section.getByRole('button',{name:'Próxima foto',exact:true}).click();
        await page.waitForFunction(()=>document.querySelector('.portfolio-rail').scrollLeft>10);
      });
    }
    for(const viewport of [{width:390,height:844},{width:1280,height:720}]){
      await testPage(browser,baseUrl,'portfolio-continuous-and-experience-'+viewport.width,{viewport,hasTouch:viewport.width<760,reducedMotion:'no-preference'},async page=>{
        await page.route('https://example.supabase.co/rest/v1/portfolio_photos?*',r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}));
        await page.goto(baseUrl);
        const section=page.locator('#public-portfolio');await section.scrollIntoViewIfNeeded();
        const rail=section.locator('.portfolio-rail');
        await page.waitForFunction(()=>document.querySelectorAll('.portfolio-repeat').length>0);
        const scroll=()=>rail.evaluate(e=>e.scrollLeft);
        const start=await scroll();
        await page.waitForFunction(x=>document.querySelector('.portfolio-rail').scrollLeft>x+12,start,{timeout:5000});
        const moving=await scroll();
        await page.waitForFunction(x=>document.querySelector('.portfolio-rail').scrollLeft>x+12,moving,{timeout:5000});
        // A stationary mouse hovering over the gallery must not stop it.
        if(viewport.width>=760){await rail.hover();const before=await scroll();await page.waitForFunction(x=>document.querySelector('.portfolio-rail').scrollLeft>x+12,before,{timeout:5000});}
        // Move near the end of the original sequence and verify seamless reset.
        await rail.evaluate(e=>{e.scrollLeft=e.querySelector('.portfolio-repeat').offsetLeft-e.querySelector('.portfolio-slide').offsetLeft-14;});
        await page.waitForFunction(()=>document.querySelector('.portfolio-rail').scrollLeft<100,{}, {timeout:5000});
        await section.getByRole('button',{name:'Próxima foto',exact:true}).click();
        await page.waitForTimeout(850);
        const paused=await scroll();await page.waitForTimeout(600);assert.equal(await scroll(),paused,'Arrow pauses movement during interaction');
        await section.getByRole('button',{name:'Próxima foto',exact:true}).click();
        await page.waitForTimeout(850);
        const selected=await scroll();await page.waitForTimeout(700);assert.equal(await scroll(),selected,'Second arrow restarts idle delay');
        await page.waitForFunction(x=>document.querySelector('.portfolio-rail').scrollLeft>x+12,selected,{timeout:5000});
        const resumed=await scroll();assert(resumed>selected&&resumed<selected+100,'Resumes from the selected position');
        assert.equal(await section.locator('[data-playback],.portfolio-playback').count(),0,'No visible playback control');
        await rail.focus();
        await rail.press('Space');
        const explicit=await scroll();await page.waitForTimeout(2800);assert.equal(await scroll(),explicit,'Keyboard pause remains available');
        await rail.press('Space');
        await page.waitForFunction(x=>Math.abs(document.querySelector('.portfolio-rail').scrollLeft-x)>12,explicit,{timeout:5000});
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.waitForFunction(()=>document.querySelectorAll('.portfolio-repeat').length===0);
        const still=await scroll();await page.waitForTimeout(800);assert.equal(await scroll(),still);
        const experience=page.locator('#experiencia');
        await experience.scrollIntoViewIfNeeded();
        assert(await experience.getByRole('heading',{name:'Conheça o studio. Atendimento individual.'}).isVisible());
        const position=await page.evaluate(()=>({section:document.querySelector('#public-portfolio').getBoundingClientRect().bottom,experience:document.querySelector('#experiencia').getBoundingClientRect().top,columns:getComputedStyle(document.querySelector('.experience-inner')).gridTemplateColumns,overflow:document.documentElement.scrollWidth>innerWidth}));
        assert(Math.abs(position.section-position.experience)<=1,'Experience immediately below gallery');
        assert.equal(position.overflow,false);
        assert.equal(position.columns.trim().split(/\s+/).length,viewport.width>=760?2:1);
        const care=page.locator('#nossos-servicos');
        await care.scrollIntoViewIfNeeded();
        assert(await care.getByRole('heading',{name:'Um ritual. Infinitas formas.'}).isVisible());
        assert.equal(await care.locator('details').count(),3);
        const g=await page.evaluate(()=>({gap:document.querySelector('#nossos-servicos').getBoundingClientRect().top-document.querySelector('#experiencia').getBoundingClientRect().bottom,columns:getComputedStyle(document.querySelector('.care-menu-inner')).gridTemplateColumns,overflow:document.documentElement.scrollWidth>innerWidth}));
        assert(Math.abs(g.gap)<=1,'Care menu directly follows experience');
        assert.equal(g.overflow,false);
        assert.equal(g.columns.trim().split(/\s+/).length,viewport.width>=760?2:1);
        const gel=care.locator('details').nth(1);
        await gel.locator('.catalog-price').getByText(/R\$\s*120,00.*90 min/).waitFor({state:'visible'});
        assert.equal(await gel.evaluate(e=>e.open),false);
        await gel.locator('summary').click();
        assert.equal(await gel.evaluate(e=>e.open),true);
        await gel.locator('.care-menu-options').getByText(/R\$\s*120,00.*90 min/).waitFor({state:'visible'});
        await gel.getByRole('link',{name:'Ver valores e horários no app',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
        await page.goto(baseUrl);
        assert.equal(await page.locator('#experiencia a[href="/app?agendar=1"]').count(),0,'Redundant experience CTA removed');
        await page.goto(baseUrl);
        await page.locator('#nossos-servicos').getByRole('link',{name:'Consultar valores e horários',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
      });
    }
    for(const viewport of [{width:390,height:844},{width:1280,height:720}]){
      await testPage(browser,baseUrl,'studio-artist-'+viewport.width,{viewport,reducedMotion:'reduce'},async page=>{
        await page.goto(baseUrl);
        const artist=page.locator('#nossa-profissional');await artist.scrollIntoViewIfNeeded();
        await artist.getByRole('heading',{name:'Cuidado feito por quem ama.'}).waitFor({state:'visible'});
        assert(await artist.getByRole('heading',{name:/Thalita Rebeca/}).isVisible());
        await page.waitForFunction(()=>document.querySelector('.artist-portrait img')?.naturalWidth===918&&document.querySelector('.artist-portrait img')?.naturalHeight===1600);
        const g=await page.evaluate(()=>({gap:document.querySelector('#nossa-profissional').getBoundingClientRect().top-document.querySelector('#nossos-servicos').getBoundingClientRect().bottom,columns:getComputedStyle(document.querySelector('.studio-artist-inner')).gridTemplateColumns,overflow:document.documentElement.scrollWidth>innerWidth}));
        assert(Math.abs(g.gap)<=1,'Artist directly follows service menu');
        assert.equal(g.overflow,false);
        assert.equal(g.columns.trim().split(/\s+/).length,viewport.width>=760?2:1);
        assert.equal(await artist.getByRole('link',{name:'Conheça seu trabalho',exact:true}).getAttribute('href'),'https://www.instagram.com/__thalitanaildesign/');
        await artist.getByRole('link',{name:'Agende com a Thalita',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
      });
    }
    await testPage(browser,baseUrl,'public-consented-testimonials',{viewport:{width:390,height:844},reducedMotion:'reduce'},async page=>{
      await page.route('https://example.supabase.co/rest/v1/studio_testimonials?*',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{rating:5,quote:'Comentário autorizado de teste <script>'}])}));
      await page.goto(baseUrl);
      await page.locator('#nossa-profissional').scrollIntoViewIfNeeded();
      const reviews=page.locator('#avaliacoes');
      await reviews.getByText('Comentário autorizado de teste <script>',{exact:true}).waitFor({state:'visible'});
      assert.equal(await reviews.locator('script').count(),0,'Review is plain text, never HTML');
      assert.equal(await reviews.getByText('Cliente do Studio',{exact:true}).count(),1);
      assert.equal(await reviews.locator('.screenshot-review img').count(),4);
      assert.equal(await reviews.locator('.review-entry').count(),5,'Keep external and authorized app testimonials together');
      assert.equal(await page.locator('#avaliacoes').count(),1,'No duplicate review section');
      assert.equal(await reviews.locator('.app-testimonials .review-source').innerText(),'Avaliação pelo aplicativo');
    });
    for(const viewport of [{width:390,height:844},{width:1280,height:720}]){
      await testPage(browser,baseUrl,'studio-google-reviews-'+viewport.width,{viewport,reducedMotion:'reduce'},async page=>{
        await page.goto(baseUrl);
        assert.equal(await page.locator('.editorial-nav').getByRole('link',{name:'Avaliações',exact:true}).count(),0);
        const reviews=page.locator('#avaliacoes');
        await reviews.scrollIntoViewIfNeeded();
        assert.equal(await reviews.locator('.screenshot-review').count(),4);
        const dimensions=[[1179,1075],[1179,1263],[1179,595],[1179,560]];
        for(let i=0;i<4;i++){
          const img=reviews.locator('.screenshot-review img').nth(i);
          await img.scrollIntoViewIfNeeded();
          await page.waitForFunction(index=>{const im=document.querySelectorAll('.screenshot-review img')[index];return im&&im.complete&&im.naturalWidth>0;},i);
          assert.deepEqual(await img.evaluate(el=>[el.naturalWidth,el.naturalHeight]),dimensions[i]);
          assert.equal(await reviews.locator('.screenshot-review a').nth(i).getAttribute('href'),'/studio/reviews/google-review-'+(i+1)+'.webp');
        }
        assert.equal(await reviews.locator('.app-testimonials').count(),0,'No fabricated app testimonials');
        const faq=page.locator('#duvidas');await faq.scrollIntoViewIfNeeded();
        await faq.getByRole('heading',{name:'Dúvidas frequentes'}).waitFor({state:'visible'});
        await faq.getByText('Preciso criar uma conta para consultar horários?',{exact:true}).click();
        await faq.getByText(/Você pode escolher um serviço e consultar a disponibilidade/).waitFor({state:'visible'});
        await faq.getByText("Como funcionam o cancelamento e o reagendamento?",{exact:true}).click();
        for(const paragraph of ["Imprevistos acontecem, e tudo bem! Para reagendar ou cancelar, avise com pelo menos 24 horas de antecedência, direto na aba Reservas da sua conta ou pelo WhatsApp. Assim conseguimos oferecer o horário para outra cliente.","Em caso de cancelamento com menos de 24 horas ou ausência sem aviso, um novo agendamento ou reagendamento só será confirmado mediante o pagamento de um sinal de 50% do valor do serviço.","Atrasos de até 15 minutos são tolerados. Acima disso, o atendimento pode ser reduzido ou reagendado, conforme a agenda do dia.","Se acontecer algo urgente, fale com a gente pelo WhatsApp, que buscamos a melhor solução."])await faq.getByText(paragraph,{exact:true}).waitFor({state:'visible'});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await page.locator('#contato').getByRole('link',{name:'Aviso de Privacidade',exact:true}).click();
        await page.getByRole('heading',{name:'Aviso de Privacidade',exact:true}).waitFor({state:'visible'});
        assert.equal(new URL(page.url()).pathname,'/privacidade.html');
        await page.getByRole('link',{name:'Voltar ao Studio'}).click();
        await page.locator('#duvidas').getByRole('link',{name:'Consultar serviços e horários',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
      });
    }
    await testPage(browser,baseUrl,'legacy-home-links',
      {viewport:{width:390,height:844}},async page=>{
        await page.goto(new URL('/?agendar=1',baseUrl).href);
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
        assert.equal(new URL(page.url()).pathname,'/app');
        await page.goto(new URL('/?galeria=1',baseUrl).href);
        await page.getByRole('button',{name:'Explorar',exact:true}).waitFor({state:'visible'});
        assert.equal(new URL(page.url()).pathname,'/app');
        // Intercept /app for the synthetic OAuth callback; test exact preservation
        // without asking Supabase to parse synthetic credentials.
        await page.route(url=>url.pathname==='/app',r=>r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><body>Callback de teste. Parâmetros de autenticação permanecem no mesmo domínio e não foram enviados ao banco.</body></html>'}));
        const hash='#access_token=synthetic&refresh_token=synthetic&type=recovery';
        await page.goto(new URL('/'+hash,baseUrl).href);
        await page.waitForURL(url=>url.pathname==='/app'&&url.hash===hash);
      });
    for(const viewport of [{width:320,height:720},{width:390,height:844},{width:1280,height:720}]){
      await testPage(browser,baseUrl,'single-page-navigation-'+viewport.width,{viewport,reducedMotion:'reduce'},async page=>{
        const nav=page.locator('.editorial-nav');
        for(const [name,slug] of [['Alongamento molde F1','alongamento-f1'],['Banho de gel','banho-de-gel'],['Esmaltação em gel','esmaltacao-em-gel']]){
          await page.goto(baseUrl);
          await nav.getByLabel('Serviços',{exact:true}).click();
          await nav.getByRole('link',{name,exact:true}).click();
          assert.equal(new URL(page.url()).pathname,'/');
          assert.equal(new URL(page.url()).hash,'#'+slug);
          assert.equal(await page.locator('#'+slug).evaluate(e=>e.open),true);
          assert.equal(await page.locator('.care-menu-item[open]').count(),1);
          assert.equal(await nav.locator('details').evaluate(e=>e.open),false);
          await page.waitForFunction(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.top>=-3&&r.top<innerHeight;},slug);
        }
        for(const [name,id] of [['O Studio','experiencia'],['Especialista','nossa-profissional'],['Endereço','endereco'],['Contato','contato']]){
          await page.goto(baseUrl);
          await nav.getByRole('link',{name,exact:true}).click();
          assert.equal(new URL(page.url()).pathname,'/');
          assert.equal(new URL(page.url()).hash,'#'+id);
          await page.waitForFunction(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.top>=-3&&r.top<innerHeight;},id);
        }
        assert(await page.locator('#endereco').getByText('Rua Santa Cruz, 537 · Diadema, SP',{exact:false}).count());
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await page.goto(new URL('/servicos/banho-de-gel',baseUrl).href);
        await page.waitForFunction(()=>document.getElementById('banho-de-gel').open);
        assert.equal(new URL(page.url()).pathname,'/');
        assert.equal(new URL(page.url()).hash,'#banho-de-gel');
        await page.locator('#banho-de-gel').getByRole('link',{name:'Ver valores e horários no app'}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).waitFor({state:'visible'});
        await page.goto(new URL('/app?galeria=1',baseUrl).href);
        await page.getByRole('button',{name:'Explorar',exact:true}).waitFor({state:'visible'});
      });
    }
    for(const viewport of [{width:320,height:640},{width:390,height:844},{width:1280,height:720}]){
      await testPage(browser,baseUrl,'studio-final-footer-'+viewport.width,{viewport,reducedMotion:'reduce'},async page=>{
        await page.goto(baseUrl);
        const address=page.locator('#endereco'),footer=page.locator('#contato');
        await address.scrollIntoViewIfNeeded();
        await address.getByRole('heading',{name:'ENDEREÇO',exact:true}).waitFor({state:'visible'});
        assert.match(await address.innerText(),/Rua Santa Cruz, 537 · Diadema, SP/);
        assert.match(await address.getByRole('link',{name:'Ver localização no mapa'}).getAttribute('href'),/^https:\/\/www\.google\.com\/maps\/search/);
        assert.equal(await footer.getByRole('link',{name:'WhatsApp',exact:true}).getAttribute('href'),'https://wa.me/5511946901167');
        assert.equal(await footer.getByRole('link',{name:'Instagram',exact:true}).getAttribute('href'),'https://www.instagram.com/__thalitanaildesign/');
        assert.equal(await footer.locator('.studio-footer-social svg').count(),2);
        assert.doesNotMatch((await address.innerText())+' '+(await footer.innerText()),/horário|94690-1167|5511946901167/i);
        const g=await page.evaluate(()=>{const a=document.querySelector('#endereco'),f=document.querySelector('#contato'),ar=a.getBoundingClientRect(),fr=f.getBoundingClientRect();return {gap:fr.top-ar.bottom,aw:ar.width,fw:fr.width,overflow:document.documentElement.scrollWidth>innerWidth,bg:getComputedStyle(f).backgroundColor};});
        assert(Math.abs(g.gap)<=1&&Math.abs(g.aw-viewport.width)<=1&&Math.abs(g.fw-viewport.width)<=1);
        assert.equal(g.overflow,false);assert.equal(g.bg,'rgb(64, 40, 22)');
        const bottom=await page.evaluate(()=>({root:getComputedStyle(document.documentElement).backgroundColor,body:getComputedStyle(document.body).backgroundColor,main:getComputedStyle(document.querySelector('main')).backgroundColor,tail:document.documentElement.scrollHeight-(document.querySelector('#contato').getBoundingClientRect().bottom+scrollY)}));
        assert.equal(bottom.root,g.bg,'Root background matches footer during overscroll');
        assert.equal(bottom.body,g.bg,'No white body background below footer');
        assert.equal(bottom.main,'rgb(250, 249, 245)','Existing cream sections preserved');
        assert(Math.abs(bottom.tail)<=1,'Footer reaches document bottom');
        await footer.getByRole('link',{name:'Área da cliente e preferências de privacidade'}).click();
        assert.equal(new URL(page.url()).pathname,'/app');
      });
    }
    await testPage(browser,baseUrl,'guest-desktop', {viewport:{width:1280,height:900}}, async page => {
      await page.getByText('Unhas impecáveis. Um momento só seu.', {exact:true}).waitFor({state:'visible',timeout:25000});
      await page.getByText('Banho de Gel', {exact:true}).first().waitFor({state:'visible'});
      await page.getByRole('button',{name:'Escolher meu serviço',exact:true}).click();
      await page.getByRole('button',{name:'Selecionar Banho de Gel'}).waitFor({state:'visible'});
      await page.getByRole('button',{name:'Voltar',exact:true}).click();
      await page.getByRole('button',{name:'Entrar ou criar conta',exact:true}).last().click();
      await page.getByText('Entre para agendar e acompanhar seus horários').waitFor({state:'visible'});
      await page.getByText('Continuar navegando sem conta').click();
      await page.getByText('Unhas impecáveis. Um momento só seu.',{exact:true}).waitFor({state:'visible'});
    });
    await testPage(browser,baseUrl,'growth-consent-funnel',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true},async page=>{
        const events=[];
        await page.route('https://example.supabase.co/rest/v1/growth_funnel_events**',async route=>{
          const payload=route.request().postDataJSON();
          assert.deepEqual(Object.keys(payload).sort(),['stage','visit_id']);
          assert.match(payload.visit_id,/^[0-9a-f-]{36}$/);
          events.push(payload);
          await route.fulfill({status:201,body:'',contentType:'application/json'});
        });
        await page.getByRole('button',{name:'Não permitir análise',exact:true}).click();
        await page.getByRole('button',{name:'Escolher meu serviço',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel'}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Voltar',exact:true}).click();
        assert.equal(events.length,0,'No events before opt-in');
        await page.getByRole('button',{name:'Preferências de análise',exact:true}).click();
        await page.getByRole('button',{name:'Permitir análise',exact:true}).click();
        await page.waitForFunction(()=>{try{return JSON.parse(sessionStorage.getItem('tr-growth-visit-v1')).sent.includes('home_view')}catch{return false}});
        await page.getByRole('button',{name:'Escolher meu serviço',exact:true}).click();
        await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('tr-growth-visit-v1')).sent.includes('booking_started'));
        await page.getByRole('button',{name:'Voltar',exact:true}).click();
        await page.getByRole('button',{name:'Preferências de análise',exact:true}).click();
        await page.getByRole('button',{name:'Não permitir análise',exact:true}).click();
        await page.getByRole('button',{name:'Escolher meu serviço',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel'}).click();
        const nextDay=await page.evaluate(()=>{
          const f=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
          const parts=Object.fromEntries(f.formatToParts(new Date()).map(x=>[x.type,x.value]));
          const today=new Date(Math.max(Date.parse(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z'),Date.parse('2027-01-01T12:00:00Z')));
          for(let i=1;i<=7;i++){const d=new Date(today.getTime()+i*86400000);if(d.getUTCDay()>=2&&d.getUTCDay()<=6){const m=d.toLocaleDateString('pt-BR',{timeZone:'UTC',month:'long',year:'numeric'});return {day:d.getUTCDate(),month:m.charAt(0).toUpperCase()+m.slice(1),next:d.getUTCMonth()!==today.getUTCMonth()};}}
        });
        if(nextDay.next)await page.getByRole('button',{name:'Próximo mês',exact:true}).click();
        await page.getByRole('button',{name:'Dia '+nextDay.day+' de '+nextDay.month,exact:true}).click();
        await page.getByRole('button',{name:'20:00',exact:true}).click();
        await page.getByRole('button',{name:'Entrar e continuar',exact:true}).click();
        await page.getByText('Entre para agendar e acompanhar seus horários').waitFor({state:'visible'});
        assert.deepEqual(events.map(e=>e.stage),['home_view','booking_started']);
        assert.equal(events[0].visit_id,events[1].visit_id);
        assert.equal(await page.evaluate(()=>sessionStorage.getItem('tr-growth-visit-v1')),null);
      });
    await testPage(browser,baseUrl,'admin-growth-funnel',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'admin'},async page=>{
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Configurações da administração'}).click();
        await page.getByRole('button',{name:'Funil de agendamento',exact:true}).click();
        await page.getByText('Visitas que enviaram pedido',{exact:true}).waitFor({state:'visible'});
        await page.getByText('20%',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Últimos 30 dias'}).click();
        await page.getByText('20%',{exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'opening-calendar-january',
      {viewport:{width:390,height:844}},async page=>{
        await page.clock.setFixedTime(new Date('2026-12-09T15:00:00Z'));
        await page.goto(new URL('/app?agendar=1',baseUrl).href);
        const dates=[];
        page.on('request',r=>{if(r.url().includes('/rpc/public_available_slots'))dates.push(r.postDataJSON().p_date);});
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).click();
        await page.getByText(/Agenda de inauguração: atendimentos a partir de 01\/01\/2027/).waitFor({state:'visible'});
        const opening=page.getByRole('button',{name:'Dia 1 de Janeiro de 2027',exact:true});
        await opening.waitFor({state:'visible'});
        assert.equal(await opening.isEnabled(),true);
        for(const day of [3,4,10,11]){
          const closed=page.getByRole('button',{name:'Dia '+day+' de Janeiro de 2027',exact:true});
          assert.equal(await closed.isEnabled(),false,'Sunday/Monday is disabled for guests');
          assert.equal(await closed.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(246, 242, 238)');
        }
        assert.equal(await page.getByRole('button',{name:'Dia 5 de Janeiro de 2027',exact:true}).isEnabled(),true);
        assert.equal(await page.getByRole('button',{name:'Mês anterior',exact:true}).isEnabled(),false);
        await page.getByRole('button',{name:'20:00',exact:true}).waitFor({state:'visible'});
        assert(dates.length>0&&dates.every(date=>date>='2027-01-01'),'No pre-opening date requested');
        assert.equal(await page.getByRole('button',{name:'Dia 29 de Janeiro de 2027',exact:true}).isEnabled(),true);
        await page.getByRole('button',{name:'Próximo mês',exact:true}).click();
        const feb=page.getByRole('button',{name:'Dia 27 de Fevereiro de 2027',exact:true});
        assert.equal(await feb.isEnabled(),true);
        const febAvailability=page.waitForResponse(r=>r.url().includes('/rpc/public_available_slots')&&r.request().postDataJSON()?.p_date==='2027-02-27'&&r.ok());
        await feb.click();
        await febAvailability;
        await page.waitForFunction(()=>document.body.innerText.includes('Fevereiro de 2027'));
        await page.getByRole('button',{name:'20:00',exact:true}).waitFor({state:'visible'});
        assert(dates.includes('2027-02-27'),'February availability requested');
        assert.equal(await page.getByRole('button',{name:'Próximo mês',exact:true}).isEnabled(),false,'March is not yet open');
        await page.clock.setFixedTime(new Date('2027-02-01T15:00:00Z'));
        await page.goto(new URL('/app?agendar=1',baseUrl).href);
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).click();
        await page.getByRole('button',{name:'Próximo mês',exact:true}).click();
        assert.equal(await page.getByRole('button',{name:'Dia 31 de Março de 2027',exact:true}).isEnabled(),true);
        assert.equal(await page.getByRole('button',{name:'Próximo mês',exact:true}).isEnabled(),false,'April not yet open');
      });
    await testPage(browser,baseUrl,'admin-rent-allocation',
      {viewport:{width:390,height:844},testRole:'admin'},async page=>{
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Métricas'}).click();
        await page.getByText('Aluguel do studio · 20%',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Disponível após aluguel · 80%',{exact:true}).waitFor({state:'visible'});
        await page.getByText(/Aluguel \(20%\): R\$\s*6,00 · Restante: R\$\s*24,00/).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'public-booking-select-and-auth-return',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true},async page=>{
        let reservations=0,privateReads=0;
        page.on('request',r=>{
          if(r.url().includes('/rpc/book_appointment'))reservations++;
          if(r.url().includes('/rpc/available_slots'))privateReads++;
        });
        await page.getByRole('button',{name:'Escolher meu serviço',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Alongamento',exact:true}).click();
        const nextDay=await page.evaluate(()=>{
          const f=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
          const parts=Object.fromEntries(f.formatToParts(new Date()).map(x=>[x.type,x.value]));
          const today=new Date(Math.max(Date.parse(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z'),Date.parse('2027-01-01T12:00:00Z')));
          for(let i=1;i<=7;i++){const d=new Date(today.getTime()+i*86400000);if(d.getUTCDay()>=2&&d.getUTCDay()<=6){const m=d.toLocaleDateString('pt-BR',{timeZone:'UTC',month:'long',year:'numeric'});return {day:d.getUTCDate(),month:m.charAt(0).toUpperCase()+m.slice(1),next:d.getUTCMonth()!==today.getUTCMonth()};}}
        });
        if(nextDay.next)await page.getByRole('button',{name:'Próximo mês',exact:true}).click();
        await page.getByRole('button',{name:'Dia '+nextDay.day+' de '+nextDay.month,exact:true}).click();
        await page.getByRole('button',{name:'20:00',exact:true}).click();
        await page.getByRole('button',{name:'Entrar e continuar',exact:true}).click();
        await page.getByText('Entre para agendar e acompanhar seus horários').waitFor({state:'visible'});
        assert.equal(privateReads,0,'Guest must use public RPC only');
        assert.equal(reservations,0);
        const intent=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('tr-booking-intent-v1')));
        assert.equal(intent.serviceId,testServices[1].id);
        assert.deepEqual(Object.keys(intent).sort(),['createdAt','date','serviceId','startsAt']);
        // Simulate successful authentication after a full redirect/reload, using synthetic session only.
        await page.route('https://example.supabase.co/rest/v1/rpc/available_slots',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{starts_at:intent.startsAt}])}));
        await page.evaluate(session=>localStorage.setItem('sb-example-auth-token',JSON.stringify(session)),fakeSession('client'));
        await page.reload({waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'20:00',exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Avançar',exact:true}).click();
        await page.getByText('Confirmar agendamento',{exact:true}).waitFor({state:'visible'});
        assert.equal(await page.evaluate(()=>sessionStorage.getItem('tr-booking-intent-v1')),null);
        assert.equal(reservations,0,'Login and review must not create a reservation');
      });
    await testPage(browser,baseUrl,'public-booking-slot-lost-after-auth',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true},async page=>{
        await page.getByRole('button',{name:'Escolher meu serviço',exact:true}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel',exact:true}).click();
        const nextDay=await page.evaluate(()=>{
          const f=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
          const parts=Object.fromEntries(f.formatToParts(new Date()).map(x=>[x.type,x.value]));
          const today=new Date(Math.max(Date.parse(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z'),Date.parse('2027-01-01T12:00:00Z')));
          for(let i=1;i<=7;i++){const d=new Date(today.getTime()+i*86400000);if(d.getUTCDay()>=2&&d.getUTCDay()<=6){const m=d.toLocaleDateString('pt-BR',{timeZone:'UTC',month:'long',year:'numeric'});return {day:d.getUTCDate(),month:m.charAt(0).toUpperCase()+m.slice(1),next:d.getUTCMonth()!==today.getUTCMonth()};}}
        });
        if(nextDay.next)await page.getByRole('button',{name:'Próximo mês',exact:true}).click();
        await page.getByRole('button',{name:'Dia '+nextDay.day+' de '+nextDay.month,exact:true}).click();
        await page.getByRole('button',{name:'20:00',exact:true}).click();
        await page.getByRole('button',{name:'Entrar e continuar',exact:true}).click();
        await page.getByText('Entre para agendar e acompanhar seus horários').waitFor({state:'visible'});
        await page.evaluate(session=>localStorage.setItem('sb-example-auth-token',JSON.stringify(session)),fakeSession('client'));
        await page.reload({waitUntil:'domcontentloaded'});
        await page.getByText('O horário escolhido não está mais disponível. Escolha outro para continuar.',{exact:true}).waitFor({state:'visible'});
        assert.equal(await page.getByRole('button',{name:'Avançar',exact:true}).isEnabled(),false);
      });
    await testPage(browser,baseUrl,'guest-mobile',
      {viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true},
      async page => {
        await page.getByText('Unhas impecáveis. Um momento só seu.',{exact:true}).waitFor({state:'visible',timeout:25000});
        await page.getByText('Banho de Gel',{exact:true}).first().waitFor({state:'visible'});
        await page.getByText('Galeria',{exact:true}).last().click();
        await page.getByText('Início',{exact:true}).last().click();
        await page.getByText('Unhas impecáveis. Um momento só seu.',{exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'public-photo-to-linked-booking',
      {viewport:{width:390,height:844},reducedMotion:'reduce',testRole:'gallery'},async page=>{
        await page.goto(baseUrl);
        const rail=page.locator('#public-portfolio .portfolio-rail');
        await rail.scrollIntoViewIfNeeded();
        const link=rail.getByRole('link',{name:'Ver inspiração: Inspiração teste 1',exact:true});
        await link.waitFor({state:'visible'});
        assert.equal(await link.getAttribute('href'),'/app?inspiration=00000000-0000-4000-8000-000000000500');
        let bookings=0;page.on('request',r=>{if(r.url().includes('/rpc/book_appointment'))bookings++;});
        await link.click();
        await page.getByText('Inspiração TR Beauty',{exact:true}).waitFor({state:'visible'});
        const availability=page.waitForRequest(r=>/\/rpc\/(?:public_)?available_slots/.test(r.url())&&r.postDataJSON()?.p_service_id===testServices[0].id);
        await page.getByRole('button',{name:'Agendar Banho de Gel',exact:true}).last().click();
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
        await availability;
        assert.equal(bookings,0,'Selecting an inspiration does not create a reservation');
      });
    await testPage(browser,baseUrl,'gallery-progressive-images',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'gallery'},
      async page=>{
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        let galleryReads=0;
        page.on('request',request=>{if(request.url().includes('/rest/v1/portfolio_photos')&&decodeURIComponent(request.url()).includes('extra_image_paths'))galleryReads++;});
        await page.getByRole('button',{name:'Galeria',exact:true}).last().click();
        await page.getByRole('button',{name:'Ampliar Inspiração teste 1',exact:true}).waitFor({state:'visible'});
        await page.locator('img[alt="Inspiração teste 1"][decoding="async"]').waitFor({state:'attached'});
        assert.equal(await page.locator('img[alt="Inspiração teste 6"]').count(),0,'Offscreen image must not mount on entry');
        assert.equal(await page.getByRole('button',{name:'Ampliar Inspiração teste 7',exact:true}).count(),0,'Initial feed must render only six cards');
        await page.getByRole('button',{name:'Ampliar Inspiração teste 6',exact:true}).scrollIntoViewIfNeeded();
        await page.locator('img[alt="Inspiração teste 6"]').waitFor({state:'attached'});
        await page.getByRole('button',{name:'Início',exact:true}).last().click();
        await page.getByRole('button',{name:'Galeria',exact:true}).last().click();
        await page.getByRole('button',{name:'Ampliar Inspiração teste 1',exact:true}).waitFor({state:'visible'});
        assert.equal(galleryReads,1,'Reopening gallery must reuse short-lived public cache');
      });
    await testPage(browser,baseUrl,'gallery-image-variants',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'gallery'},
      async page=>{
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        // Simulate an unavailable optimized detail file. The original must appear instead.
        await page.route('**/works/variants/test-1/detail.webp',route=>route.fulfill({status:404,body:'missing'}));
        await page.getByRole('button',{name:'Galeria',exact:true}).last().click();
        const feed=page.locator('img[alt="Inspiração teste 1"][src*="/feed.webp"]');
        await feed.waitFor({state:'attached'});
        await page.getByRole('button',{name:'Explorar',exact:true}).click();
        await page.locator('img[alt="Inspiração teste 1"][src*="/thumb.webp"]').waitFor({state:'attached'});
        await page.getByRole('button',{name:'Ver Inspiração teste 1',exact:true}).click();
        await page.locator('img[alt="Inspiração teste 1"][src*="/works/test-1.png"]').waitFor({state:'attached'});
        await page.getByRole('button',{name:'Fechar inspiração',exact:true}).click();
      });
    await testPage(browser,baseUrl,'admin-legacy-image-backfill',
      {viewport:{width:1280,height:900},testRole:'admin'},
      async page=>{
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        const original='works/legacy-fixture.png';
        const row={id:'00000000-0000-4000-8000-000000000551',title:'Trabalho legado teste',caption:'Foto sintética de teste',image_path:original,extra_image_paths:[],image_variants:{},like_count:0,service_id:testServices[0].id,sort_order:0,created_at:'2026-01-01T12:00:00Z'};
        const png=Buffer.from(await page.evaluate(()=>{
          const c=document.createElement('canvas');c.width=1800;c.height=1200;
          const ctx=c.getContext('2d');
          const gradient=ctx.createLinearGradient(0,0,1800,1200);
          gradient.addColorStop(0,'#EBD8C2');gradient.addColorStop(1,'#916647');
          ctx.fillStyle=gradient;ctx.fillRect(0,0,1800,1200);
          for(let i=0;i<200;i++){ctx.fillStyle=i%2?'#D6B99D':'#B99178';ctx.fillRect(i*83%1800,i*71%1200,100,60);}
          return c.toDataURL('image/png').split(',')[1];
        }),'base64');
        let uploads=[],deletes=0,patches=0;
        await page.route('https://example.supabase.co/rest/v1/portfolio_photos**',async route=>{
          const req=route.request();
          if(req.method()==='PATCH'){
            const patch=req.postDataJSON();
            assert.deepEqual(Object.keys(patch),['image_variants'],'Legacy optimization may update only variant metadata');
            assert.equal(req.url().includes('image_path=eq.'),true,'Guard against replaced cover');
            assert(patch.image_variants[original]);
            row.image_variants=patch.image_variants;patches++;
            await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:row.id}])});return;
          }
          await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([row])});
        });
        await page.route('https://example.supabase.co/storage/v1/object/**',async route=>{
          const req=route.request();
          if(req.method()==='DELETE'){deletes++;await route.fulfill({status:200,body:'[]',contentType:'application/json'});return;}
          if(req.method()==='POST'){
            const key=decodeURIComponent(new URL(req.url()).pathname.split('/portfolio/')[1]||'');
            assert.match(key,/^works\/variants\/[a-z0-9-]+\/(thumb|feed|detail)\.webp$/);
            uploads.push(key);await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({Key:'portfolio/'+key})});return;
          }
          await route.fulfill({status:200,contentType:'image/png',body:png});
        });
        await page.getByRole('button',{name:'Configurações da administração'}).click();
        await page.getByRole('button',{name:'Portfólio',exact:true}).click();
        await page.getByText('Gerenciar portfólio',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Otimizar fotos antigas',exact:true}).click();
        await page.getByText('1 trabalho(s) processado(s). Originais mantidos.',{exact:true}).waitFor({state:'visible',timeout:30000});
        assert.equal(patches,1);
        assert.equal(deletes,0,'Original and variant files must not be deleted during successful backfill');
        assert(uploads.length>=1,'Synthetic image should produce at least one smaller WebP');
        assert.equal(row.image_path,original);
        assert.equal(await page.getByRole('button',{name:'Otimizar fotos antigas',exact:true}).count(),0);
      });
    await testPage(browser,baseUrl,'gallery-compact-service-filter',
      {viewport:{width:320,height:640},isMobile:true,hasTouch:true,testRole:'gallery'},
      async page=>{
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Galeria',exact:true}).last().click();
        await page.getByRole('button',{name:'Ampliar Inspiração teste 1',exact:true}).waitFor({state:'visible'});
        const filter=page.getByRole('button',{name:'Filtrar publicações',exact:true});
        assert.equal(await page.getByRole('button',{name:'Filtrar: Alongamento',exact:true}).count(),0);
        const rect=await filter.boundingBox();
        assert(rect&&rect.width>=44&&rect.height>=44,'Filter must have a mobile touch target');
        await filter.click();
        await page.getByRole('button',{name:'Filtrar: Alongamento',exact:true}).click();
        await page.getByRole('button',{name:'Ampliar Inspiração teste 2',exact:true}).waitFor({state:'visible'});
        assert.equal(await page.getByRole('button',{name:'Ampliar Inspiração teste 1',exact:true}).count(),0);
        assert.equal(await page.getByRole('button',{name:'Filtrar: Alongamento',exact:true}).count(),0);
        await page.getByRole('button',{name:'Remover filtro de serviço',exact:true}).click();
        await page.getByRole('button',{name:'Ampliar Inspiração teste 1',exact:true}).waitFor({state:'visible'});
        await filter.click();
        await page.getByRole('button',{name:'Fechar filtros',exact:true}).click();
        assert.equal(await page.getByRole('button',{name:'Filtrar: Alongamento',exact:true}).count(),0);
        await page.getByRole('button',{name:'Ampliar Inspiração teste 1',exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'growth-no-idle-availability',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'client'},async page=>{
        // Resource timing includes requests made before this callback.
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByText('Banho de Gel',{exact:true}).first().waitFor({state:'visible'});
        await page.waitForTimeout(350);
        const count=await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/rpc/available_slots')).length);
        assert.equal(count,0,'Home must not query booking availability');
        await page.getByRole('button',{name:'Reservas',exact:true}).last().click();
        await page.getByRole('button',{name:'Agendar novo horário'}).click();
        const request=page.waitForRequest(r=>r.url().includes('/rpc/available_slots'));
        // Availability may start when the booking screen opens with a default service;
        // choosing a different service must always query its real slots.
        await page.getByRole('button',{name:'Selecionar Alongamento'}).click();
        await request;
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
      });
    // Accessibility regression: small mobile viewports, touch targets and selected navigation.
    await testPage(browser,baseUrl,'mobile-a11y-320',
      {viewport:{width:320,height:640},deviceScaleFactor:2,isMobile:true,hasTouch:true,testRole:'client'},
      async page => {
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        for(const label of ['Início','Reservas','Galeria','Perfil']){
          const item=page.getByRole('button',{name:label,exact:true}).last();
          await item.waitFor({state:'visible'});
          const rect=await item.boundingBox();
          assert(rect&&rect.width>=44&&rect.height>=44,
            label+': mobile touch target must be at least 44x44 CSS pixels');
        }
        assert.equal(await page.getByRole('button',{name:'Início',exact:true}).last()
          .getAttribute('aria-current'),'page','Início must expose its current page state');
        const checkWidth=async label=>{
          const dims=await page.evaluate(()=>({
            scrollWidth:document.documentElement.scrollWidth,
            viewportWidth:document.documentElement.clientWidth,
          }));
          assert(dims.scrollWidth<=dims.viewportWidth+2,
            label+': horizontal document overflow '+JSON.stringify(dims));
        };
        await checkWidth('home 320px');
        await page.getByRole('button',{name:'Reservas',exact:true}).last().click();
        await page.getByText('Meus agendamentos',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Agendar novo horário'}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel'}).click();
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
        for(const label of ['Mês anterior','Próximo mês','Voltar']){
          const rect=await page.getByRole('button',{name:label,exact:true}).first().boundingBox();
          assert(rect&&rect.width>=44&&rect.height>=44,
            label+': booking control must be at least 44x44 CSS pixels');
        }
        await checkWidth('booking 320px');
        const perf=await page.evaluate(()=>{
          const nav=performance.getEntriesByType('navigation')[0];
          return {domContentLoadedMs:Math.round(nav?.domContentLoadedEventEnd||0),
            resourceCount:performance.getEntriesByType('resource').length};
        });
        console.log('MOBILE_DIAGNOSTIC 320px '+JSON.stringify(perf));
      });
    await testPage(browser,baseUrl,'client-maintenance-suggestion',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'maintenance'},
      async page => {
        const bookings=[];
        page.on('request',request=>{
          if(request.url().includes('/rpc/book_appointment'))
            bookings.push(request.postDataJSON());
        });
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByText('Que tal cuidar das unhas novamente?',{exact:true})
          .waitFor({state:'visible'});
        await page.getByText('Sugestão de manutenção do estúdio',{exact:true})
          .waitFor({state:'visible'});
        const availability=page.waitForRequest(r=>r.url().includes('/rpc/available_slots')&&r.postDataJSON()?.p_service_id===testServices[0].id);
        await page.getByRole('button',{name:'Escolher serviço e horário de manutenção'}).click();
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
        await availability;
        assert.equal(bookings.length,0,'Suggestion must never auto-book an appointment');
      });
    await testPage(browser,baseUrl,'retention-history-repeat',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'retention-history'},async page=>{
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        let bookings=0;
        page.on('request',r=>{if(r.url().includes('/rpc/book_appointment'))bookings++;});
        await page.getByRole('button',{name:'Reservas',exact:true}).last().click();
        await page.getByRole('button',{name:/Histórico \(/}).click();
        const repeat=page.getByRole('button',{name:'Repetir Alongamento',exact:true});
        await repeat.waitFor({state:'visible'});
        assert.equal(await page.getByRole('button',{name:'Repetir Serviço antigo',exact:true}).count(),0,'Inactive service must not be offered');
        await page.getByRole('button',{name:'Avaliar atendimento',exact:true}).first().waitFor({state:'visible'});
        const availability=page.waitForRequest(r=>r.url().includes('/rpc/available_slots')&&r.postDataJSON()?.p_service_id===testServices[1].id);
        await repeat.click();
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
        await availability;
        assert.equal(bookings,0,'Repeat is navigation only');
      });
    await testPage(browser,baseUrl,'retention-loyalty-reward',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'retention-reward'},async page=>{
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByText(/Faltam 150 pontos para subir de nível/).waitFor({state:'visible'});
        await page.getByText('NÍVEL BRONZE',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Próximo: Prata',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Meta para Prata: 500 pontos acumulados',{exact:true}).waitFor({state:'visible'});
        await page.getByText('350 pontos acumulados',{exact:true}).waitFor({state:'visible'});
        const progress=page.getByRole('progressbar',{name:'Progresso do nível'});
        await progress.waitFor({state:'visible'});
        assert.equal(await progress.getAttribute('aria-valuenow'),'70');
        assert.equal(await page.getByText('Recompensas com seu saldo',{exact:true}).count(),0,'Home only shows the level goal');
        await page.getByRole('button',{name:'Atualizar TR Points'}).waitFor({state:'visible'});
        const refreshRequest=page.waitForRequest(r=>r.url().includes('/rpc/get_my_vip_summary'));
        await page.getByRole('button',{name:'Atualizar TR Points'}).click();
        await refreshRequest;
        await page.getByText(/Faltam 150 pontos para subir de nível/).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Ver serviços do TR Points'}).click();
        await page.getByText('Meus TR Points',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Serviços concluídos',{exact:true}).waitFor({state:'visible'});
        let bookings=0;
        page.on('request',r=>{if(r.url().includes('/rpc/book_appointment'))bookings++;});
        const availability=page.waitForRequest(r=>r.url().includes('/rpc/available_slots')&&r.postDataJSON()?.p_service_id===testServices[0].id);
        await page.getByRole('button',{name:'Usar TR Points para agendar um serviço'}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel'}).click();
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
        await availability;
        assert.equal(bookings,0,'Reward preview must not redeem or reserve');
      });
    await testPage(browser,baseUrl,'admin-retention-setup',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'admin'},async page=>{
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Configurações da administração'}).click();
        await page.getByRole('button',{name:'Manutenção e retenção',exact:true}).click();
        await page.getByText('1 de 2',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Sem sugestão de retorno',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Configurar manutenção de Alongamento',exact:true}).click();
        await page.getByText('Editar serviço',{exact:true}).waitFor({state:'visible'});
        const cadence=page.getByLabel('Sugerir manutenção após (dias, opcional)',{exact:true});
        assert.equal(await cadence.inputValue(),'');
      });
    await testPage(browser,baseUrl,'client-maintenance-already-booked',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'maintenance-booked'},
      async page => {
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByText('Seu momento de autocuidado',{exact:true})
          .waitFor({state:'visible'});
        assert.equal(await page.getByText('Que tal cuidar das unhas novamente?',{exact:true}).count(),
          0,'No maintenance suggestion when same service already booked');
      });
    await testPage(browser,baseUrl,'client-consented-campaign',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'campaign-consented'},
      async page => {
        const attempted=[];
        page.on('request',request=>{
          if(request.url().includes('/rpc/book_appointment'))
            attempted.push(request.url());
        });
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByText('Novidades do estúdio',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Novidade especial TR Beauty',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Ver serviços disponíveis da campanha'}).click();
        await page.getByPlaceholder('Buscar serviço de unhas...').waitFor({state:'visible'});
        assert.equal(attempted.length,0,'Campaign must never create bookings');
        // Explicit opt-out removes campaign visibility when returning to Home.
        await page.getByRole('button',{name:'Perfil',exact:true}).last().click();
        const toggle=page.getByLabel('Novidades e promoções no aplicativo');
        await toggle.waitFor({state:'visible'});
        await toggle.click();
        await page.getByRole('button',{name:'Início',exact:true}).last().click();
        await page.getByText('Olá, Cliente!').waitFor({state:'visible'});
        assert.equal(await page.getByText('Novidade especial TR Beauty',{exact:true}).count(),
          0,'Opt-out must suppress marketing campaign in Home');
      });
    await testPage(browser,baseUrl,'client-not-consented-campaign',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'client'},
      async page => {
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        assert.equal(await page.getByText('Novidades do estúdio',{exact:true}).count(),0,
          'No marketing when client has not opted in');
      });
    await testPage(browser,baseUrl,'admin-campaigns',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'admin'},
      async page => {
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Configurações da administração'}).click();
        await page.getByRole('button',{name:'Campanhas',exact:true}).click();
        await page.getByText('Campanhas de relacionamento',{exact:true}).waitFor({state:'visible'});
        await page.getByLabel('Título da campanha').fill('Novidade especial TR Beauty');
        await page.getByLabel('Texto da campanha')
          .fill('Uma novidade delicada está esperando por você no nosso estúdio.');
        await page.getByRole('button',{name:'Salvar campanha como rascunho'}).click();
        await page.getByText('Rascunho salvo. Nenhuma cliente recebeu uma mensagem.')
          .waitFor({state:'visible'});
        await page.getByRole('button',{name:'Publicar campanha Novidade especial TR Beauty'})
          .click();
        await page.getByText('Confirmar publicação dentro do aplicativo?',{exact:true})
          .waitFor({state:'visible'});
        await page.getByRole('button',{name:'Confirmar publicação da campanha'}).click();
        await page.getByText('Novidade publicada apenas dentro do aplicativo para quem autorizou.')
          .waitFor({state:'visible'});
        await page.getByRole('button',{name:'Arquivar campanha Novidade especial TR Beauty'})
          .waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'client-session',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'client'},
      async page => {
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByText('Reservas',{exact:true}).last().waitFor({state:'visible'});
        await page.getByRole('button',{name:'Abrir notificações'}).first().click();
        await page.getByText('Início',{exact:true}).last().click();
        await page.getByText('Olá, Cliente!').waitFor({state:'visible'});
      });
    // Critical client paths: points history, service selection and reservation hub.
    // Requests remain intercepted by fake Supabase; no production booking is made.
    await testPage(browser,baseUrl,'client-reschedule-flow',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'reschedule'},
      async page => {
        const submissions=[];
        page.on('request',request=>{
          if(request.url().includes('/rpc/reschedule_appointment'))
            submissions.push(request.postDataJSON());
        });
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Reservas',exact:true}).last().click();
        await page.getByText('Meus agendamentos',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Reagendar Banho de Gel'}).click();
        await page.getByText('Escolha um novo horário',{exact:true}).waitFor({state:'visible'});
        await page.getByText(/nova data precisa da confirmação do estúdio/).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Novo horário 12:00'}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Novo horário 12:00'}).click();
        await page.getByRole('button',{name:'Confirmar reagendamento'}).click();
        await page.getByText(/Novo horário solicitado:/).waitFor({state:'visible'});
        assert.equal(submissions.length,1,'Reschedule RPC must be invoked exactly once');
        assert.equal(submissions[0].p_appointment_id,
          '00000000-0000-4000-8000-000000008881');
      });
    await testPage(browser,baseUrl,'client-booking-points',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'client'},
      async page => {
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Ver extrato completo do TR Points'}).click();
        await page.getByText('Meus TR Points',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Pontos disponíveis para resgate',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Serviços',exact:true}).click();
        await page.getByText('Seu histórico de serviços aparecerá aqui após a conclusão dos atendimentos.')
          .waitFor({state:'visible'});
        await page.getByRole('button',{name:'Extrato',exact:true}).click();
        await page.getByText('Movimentações de pontos',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Usar TR Points para agendar um serviço'}).click();
        await page.getByRole('button',{name:'Selecionar Banho de Gel'}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Selecionar Banho de Gel'}).click();
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Voltar',exact:true}).click();
        await page.getByRole('button',{name:'Voltar',exact:true}).click();
        await page.getByText('Meus agendamentos',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Agendar novo horário'}).click();
        await page.getByRole('button',{name:'Selecionar Alongamento'}).click();
        await page.getByText('Horário',{exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'admin-deletion-review',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'admin'},
      async page => {
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Configurações da administração'}).click();
        await page.getByRole('button',{name:'Exclusão de contas'}).click();
        await page.getByText('Solicitações de privacidade',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Verificar vínculos do pedido de exclusão'}).click();
        await page.getByText('Verificação de vínculos da conta',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Agendamentos ativos',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Movimentações TR Points',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Reverificar vínculos da conta'}).click();
        await page.getByText('Registros financeiros',{exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'admin-delivery-health',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'admin'},
      async page => {
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Configurações da administração'}).click();
        await page.getByRole('button',{name:'Monitoramento de entregas'}).click();
        await page.getByText('Monitoramento de entregas',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Falhas registradas',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Pendências atrasadas',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Falhas e pendências recentes',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Confirmação de agendamento · WhatsApp',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Atualizar monitoramento'}).click();
        await page.getByText('Lembrete · E-mail',{exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'admin-operational-kpis',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'admin'},
      async page => {
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Métricas'}).click();
        await page.getByText('Indicadores de operação',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Ocupação da agenda',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Cancelamentos',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Pendentes de verificação',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Registrar falta confirmada'}).click();
        await page.getByText('Confirmar que a cliente não compareceu?',{exact:true})
          .waitFor({state:'visible'});
        await page.getByRole('button',{name:'Confirmar registro de falta'}).click();
        await page.getByText('Falta registrada. O histórico foi preservado.',{exact:true})
          .waitFor({state:'visible'});
        await page.getByRole('button',{name:'Reverter falta registrada'}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'intelligent-management-admin',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'admin'},
      async page=>{
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Gestão inteligente',exact:true}).click();
        await page.getByText('Avaliações verificadas',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Nenhuma cliente na lista de espera.',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Atualizar gestão inteligente'}).click();
        await page.getByText('Nenhuma cliente na lista de espera.',{exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'intelligent-management-client',
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true,testRole:'client'},
      async page=>{
        await page.getByText('Olá, Cliente!').waitFor({state:'visible',timeout:25000});
        await page.getByRole('button',{name:'Reservas',exact:true}).last().click();
        await page.getByRole('button',{name:'Minha lista de espera',exact:true}).click();
        await page.getByText('Você não tem pedidos de espera ativos.',{exact:true}).waitFor({state:'visible'});
      });
    await testPage(browser,baseUrl,'admin-session',
      {viewport:{width:1280,height:900},testRole:'admin'},
      async page => {
        await page.getByText('Painel Admin 👩‍💻').waitFor({state:'visible',timeout:25000});
        await page.getByText('Indicadores Rápidos (Hoje)').waitFor({state:'visible'});
        await page.getByRole('button',{name:'Configurações da administração'}).click();
        await page.getByText('Configurações do estúdio').waitFor({state:'visible'});
        await page.getByRole('button',{name:'Métricas'}).click();
        await page.getByText('Controle de recebimentos',{exact:true}).waitFor({state:'visible'});
        await page.getByText('Sem registro de recebimento',{exact:true}).waitFor({state:'visible'});
        await page.getByRole('button',{name:/Registrar recebimento para Banho de Gel/}).click();
        await page.getByRole('textbox',{name:'Valor recebido em reais'}).waitFor({state:'visible'});
        await page.getByRole('button',{name:'Cancelar lançamento'}).click();
      });
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => {
  console.error(error?.stack || String(error));
  process.exitCode = 1;
});
