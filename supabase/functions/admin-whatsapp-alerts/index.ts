// Staff alerts only. No client WhatsApp opt-in is used to address these messages.
// Activate only after Thalita opts in, recipient/sender are verified and templates approved.
import { createClient } from 'npm:@supabase/supabase-js@2';
const env=(k:string)=>Deno.env.get(k)?.trim()||'';
function equal(a:string,b:string){if(!a||!b||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
function serviceKey(){try{const k=JSON.parse(env('SUPABASE_SECRET_KEYS'));if(typeof k.default==='string'&&k.default)return k.default;}catch{}return env('SUPABASE_SERVICE_ROLE_KEY');}
function date(s:string){return new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(new Date(s));}
function clean(s:unknown){return String(s||'Atendimento').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().slice(0,100)||'Atendimento';}
const templates:Record<string,string>={booking_requested:'ADMIN_WA_TEMPLATE_BOOKING',client_cancelled:'ADMIN_WA_TEMPLATE_CANCEL',client_rescheduled:'ADMIN_WA_TEMPLATE_RESCHEDULE'};
Deno.serve(async req=>{
 if(req.method!=='POST')return new Response('Method not allowed',{status:405});
 if(!equal(req.headers.get('x-tr-admin-wa-secret')||'',env('ADMIN_WA_CRON_SECRET')))return new Response('Unauthorized',{status:401});
 if(env('ADMIN_WA_ENABLED')!=='true')return Response.json({enabled:false,processed:0});
 const token=env('ADMIN_WA_ACCESS_TOKEN'),sender=env('ADMIN_WA_PHONE_NUMBER_ID'),version=env('ADMIN_WA_GRAPH_VERSION'),recipient=env('ADMIN_WA_RECIPIENT'),cutoff=env('ADMIN_WA_START_AT');
 if(!token||!/^\d+$/.test(sender)||!/^v\d+\.\d+$/.test(version)||!/^55\d{10,11}$/.test(recipient)||!Number.isFinite(Date.parse(cutoff))||!Object.values(templates).every(k=>/^[a-z0-9_]+$/.test(env(k)))||!env('SUPABASE_URL')||!serviceKey())
   return Response.json({error:'Configuração de WhatsApp administrativo incompleta'},{status:503});
 const db=createClient(env('SUPABASE_URL'),serviceKey(),{auth:{persistSession:false,autoRefreshToken:false}});
 // No historical backlog before explicit activation. No replay of ambiguous sends.
 const cutoffISO=new Date(cutoff).toISOString();
 const {error:skipError}=await db.from('admin_whatsapp_outbox').update({status:'skipped',processed_at:new Date().toISOString(),last_error:'Anterior à ativação'}).eq('status','pending').lt('created_at',cutoffISO);
 if(skipError)return Response.json({error:'Erro na fila'},{status:500});
 const {data:jobs,error}=await db.from('admin_whatsapp_outbox').select('id,appointment_id,event_type,starts_at,previous_starts_at').eq('status','pending').gte('created_at',cutoffISO).order('created_at').limit(10);
 if(error)return Response.json({error:'Erro na fila'},{status:500});
 const counts={sent:0,failed:0};
 for(const job of jobs||[]){
  const {data:claim,error:claimError}=await db.from('admin_whatsapp_outbox').update({status:'processing'}).eq('id',job.id).eq('status','pending').select('id').maybeSingle();
  if(claimError||!claim)continue;
  let status='failed',last_error:string|null=null,provider_message_id:string|null=null;
  try{
   const {data:a,error:e}=await db.from('appointments').select('services(name),profiles(full_name)').eq('id',job.appointment_id).single();
   if(e||!a)throw Error('Atendimento indisponível');
   const display=a as any;
   const params=[clean(display.profiles?.full_name||'Cliente').split(' ')[0],clean(display.services?.name),date(job.starts_at)];
   if(job.event_type==='client_rescheduled')params.splice(2,0,date(job.previous_starts_at));
   const res=await fetch('https://graph.facebook.com/'+version+'/'+sender+'/messages',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:recipient,type:'template',template:{name:env(templates[job.event_type]),language:{code:'pt_BR'},components:[{type:'body',parameters:params.map(text=>({type:'text',text}))}]}}),signal:AbortSignal.timeout(10000)});
   const body=await res.json().catch(()=>({}));
   if(!res.ok||!body.messages?.[0]?.id)throw Error('WhatsApp HTTP '+res.status+' · código '+String(body.error?.code||'indisponível').slice(0,40));
   provider_message_id=String(body.messages[0].id);status='sent';
  }catch(e){last_error=e instanceof Error?e.message.slice(0,150):'Falha de envio';}
  const {error:saveError}=await db.from('admin_whatsapp_outbox').update({status,processed_at:new Date().toISOString(),provider_message_id,last_error}).eq('id',job.id).eq('status','processing');
  if(saveError){console.error('Falha ao gravar resultado',job.id);continue;}
  if(status==='sent')counts.sent++;else counts.failed++;
 }
 return Response.json({enabled:true,...counts});
});
