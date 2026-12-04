// Web-only optional measurement. Consent is local to this browser.
import {Platform} from 'react-native';
import {supabase} from './supabase';
const CONSENT='tr-growth-consent-v1';
const VISIT='tr-growth-visit-v1';
const MAX_AGE=30*60*1000;
const stages=['home_view','booking_started','service_selected','auth_started','auth_completed','availability_view','slot_selected','booking_submitted'];
let queue=Promise.resolve();
function storage(){
  try{return Platform.OS==='web'&&typeof window!=='undefined'?window:null;}catch{return null;}
}
export function growthConsent(){
  try{const value=storage()?.localStorage.getItem(CONSENT);return value==='yes'||value==='no'?value:null;}catch{return null;}
}
export function endGrowthVisit(){
  try{storage()?.sessionStorage.removeItem(VISIT);}catch{}
}
export function setGrowthConsent(yes){
  try{
    const w=storage();if(!w)return false;
    w.localStorage.setItem(CONSENT,yes?'yes':'no');
    if(!yes)endGrowthVisit();
    return true;
  }catch{return false;}
}
function getVisit(){
  try{
    const v=JSON.parse(storage()?.sessionStorage.getItem(VISIT)||'null');
    if(v&&typeof v.id==='string'&&Number.isFinite(v.started)&&Date.now()-v.started>=0&&Date.now()-v.started<MAX_AGE&&Array.isArray(v.sent))return v;
  }catch{}
  return null;
}
function saveVisit(v){try{storage()?.sessionStorage.setItem(VISIT,JSON.stringify(v));return true;}catch{return false;}}
export function recordGrowth(stage){
  if(!stages.includes(stage)||growthConsent()!=='yes')return;
  // Only a guest Home creates a measured visit. Never measure admin browsing,
  // account IDs, prior visits, service IDs, URLs, IPs or contact details in payload.
  let visit=getVisit();
  if(!visit){
    if(stage!=='home_view')return;
    try{
      const id=storage()?.crypto?.randomUUID?.();
      if(!id)return;
      visit={id,started:Date.now(),sent:[]};
      if(!saveVisit(visit))return;
    }catch{return;}
  }
  if(visit.sent.includes(stage))return;
  const id=visit.id;
  // Serialize, deduplicate, check consent again immediately before transmission.
  queue=queue.catch(()=>{}).then(async()=>{
    const active=getVisit();
    if(growthConsent()!=='yes'||active?.id!==id||active.sent.includes(stage))return;
    if(stage!=='home_view'&&!active.sent.includes('home_view'))return;
    if(stage==='auth_completed'&&!active.sent.includes('auth_started'))return;
    try{
      const {error}=await supabase.from('growth_funnel_events').insert({visit_id:id,stage});
      if(error&&error.code!=='23505')return;
      const latest=getVisit();
      if(growthConsent()==='yes'&&latest?.id===id&&!latest.sent.includes(stage))
        saveVisit({...latest,sent:[...latest.sent,stage]});
    }catch{/* Measurement never blocks a customer action. */}
  });
}
