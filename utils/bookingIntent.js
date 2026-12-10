// Necessary local state for a booking requested by the visitor; not analytics.
import {bookingWindow} from './calendar';
const KEY='tr-booking-intent-v1';
const TTL=30*60*1000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateBookingIntent(value,now=Date.now()){
  if(!value||!uuid.test(value.serviceId||'')||!/^\d{4}-\d{2}-\d{2}$/.test(value.date||'')||!Number.isFinite(value.createdAt)||value.createdAt>now||now-value.createdAt>=TTL)return null;
  const {first,last}=bookingWindow(new Date(now));
  if(value.date<first||value.date>last)return null;
  const time=Date.parse(value.startsAt);
  if(!Number.isFinite(time)||time<now)return null;
  try{
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(time)).map(x=>[x.type,x.value]));
    if(value.date!==parts.year+'-'+parts.month+'-'+parts.day)return null;
  }catch{return null;}
  return {serviceId:value.serviceId,date:value.date,startsAt:new Date(time).toISOString(),createdAt:value.createdAt};
}
export function readBookingIntent(){
  try{return validateBookingIntent(JSON.parse(window.sessionStorage.getItem(KEY)||'null'));}catch{return null;}
}
export function saveBookingIntent(value){
  const valid=validateBookingIntent(value);
  if(!valid)return null;
  try{window.sessionStorage.setItem(KEY,JSON.stringify(valid));}catch{}
  return valid;
}
export function clearBookingIntent(){try{window.sessionStorage.removeItem(KEY);}catch{}}
export function matchBookingSlot(intent,slots,serviceId,date,now=Date.now()){
  const valid=validateBookingIntent(intent,now);
  if(!valid||valid.serviceId!==serviceId||valid.date!==date)return null;
  return (slots||[]).find(slot=>Date.parse(slot.starts_at)===Date.parse(valid.startsAt)&&Date.parse(slot.starts_at)>=now+45*60000)?.starts_at||null;
}
