import {calmStyles} from './theme/calmStyles';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,StyleSheet,Text,TextInput,TouchableOpacity,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {supabase} from './supabase';

const C={ink:'#0F5132',mocha:'#0F5132',muted:'#526358',white:'#FFFFFF',soft:'#E9F1E9',border:'#D6D3C8',green:'#26704B',red:'#A52936'};
const today=()=>{
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const get=k=>p.find(x=>x.type===k)?.value;
 return get('year')+'-'+get('month')+'-'+get('day');
};
const dateLabel=d=>String(d||'').slice(0,10).split('-').reverse().join('/');
const nameOf=(row,key,fallback)=>{const value=row?.[key];return (Array.isArray(value)?value[0]:value)?.name||fallback;};
function Button({label,onPress,disabled=false,primary=false,icon}){
 return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} style={[s.button,primary&&s.primary,disabled&&{opacity:.5}]}>
   {icon&&<Ionicons name={icon} size={18} color={primary?C.white:C.mocha}/>}
   <Text style={[s.buttonText,primary&&{color:C.white}]}>{label}</Text>
 </TouchableOpacity>;
}
function Notice({error,message}){return <>{!!error&&<Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}{!!message&&<Text accessibilityLiveRegion="polite" style={s.success}>{message}</Text>}</>;}
export function WaitlistJoin({serviceId,date}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const lock=useRef(false);
 async function join(){
   if(lock.current||message||!serviceId||!date)return;
   lock.current=true;setBusy(true);setError('');
   try{
     const {error:e}=await supabase.from('appointment_waitlist').insert({service_id:serviceId,desired_date:date});
     if(e?.code==='23505'){setMessage('Você já está na lista de espera para esta data.');return;}
     if(e)throw e;
     setMessage('Você entrou na lista de espera. Acompanhe em Reservas.');
   }catch{setError('Não foi possível entrar na lista. Atualize os horários e tente novamente.');}
   finally{lock.current=false;setBusy(false);}
 }
 return <View style={s.card}>
   <Text style={s.heading}>Quer ser avisada se abrir uma vaga?</Text>
   <Text style={s.muted}>Entre na lista de espera para este serviço e dia. O estúdio poderá avisar você pelo aplicativo. Isso não reserva nem garante um horário.</Text>
   <Button label={busy?'Entrando…':'Entrar na lista de espera'} onPress={join} disabled={busy||!!message} icon="time-outline"/>
   <Notice {...{message,error}}/>
 </View>;
}
export function ClientWaitlist({userId,onBook}){
 const [open,setOpen]=useState(false),[rows,setRows]=useState([]),[loading,setLoading]=useState(false),[busy,setBusy]=useState(null),[error,setError]=useState('');
 const load=useCallback(async()=>{
   if(!userId)return;
   setLoading(true);setError('');
   try{
     const {data,error:e}=await supabase.from('appointment_waitlist').select('id,service_id,desired_date,invited_at,services(name)').eq('client_id',userId).gte('desired_date',today()).order('desired_date').limit(100);
     if(e)throw e;setRows(data||[]);
   }catch{setError('Não foi possível carregar sua lista.');}finally{setLoading(false);}
 },[userId]);
 useEffect(()=>{if(open)load();},[open,load]);
 async function leave(row){
   if(busy)return;setBusy(row.id);setError('');
   try{const {data,error:e}=await supabase.from('appointment_waitlist').delete().eq('id',row.id).eq('client_id',userId).select('id').maybeSingle();if(e||!data)throw e||Error();setRows(prev=>prev.filter(x=>x.id!==row.id));}
   catch{setError('Não foi possível sair da lista. Atualize e tente novamente.');}finally{setBusy(null);}
 }
 return <View style={s.card}>
   <Button label={open?'Fechar lista de espera':'Minha lista de espera'} icon="time-outline" onPress={()=>setOpen(v=>!v)}/>
   {open&&<>
     <Text style={s.muted}>Acompanhe os pedidos para os próximos dias. Nenhuma vaga é reservada automaticamente.</Text>
     {loading?<ActivityIndicator color={C.mocha}/>:rows.length===0&&!error?<Text style={s.muted}>Você não tem pedidos de espera ativos.</Text>:rows.map(row=><View style={s.subcard} key={row.id}>
       <Text style={s.heading}>{nameOf(row,'services','Serviço')}</Text>
       <Text style={s.muted}>{dateLabel(row.desired_date)} · {row.invited_at?'O estúdio encontrou uma oportunidade':'Aguardando oportunidade'}</Text>
       {!!row.invited_at&&<Button label="Consultar horários" primary onPress={()=>onBook?.(row.service_id,row.desired_date)}/>}
       <Button label="Sair da lista de espera" disabled={!!busy} onPress={()=>leave(row)}/>
     </View>)}
     <Notice error={error}/><Button label="Atualizar lista de espera" onPress={load} disabled={loading}/>
   </>}
 </View>;
}
export function ClientReview({appointmentId}){
 const [open,setOpen]=useState(false),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
 const [existing,setExisting]=useState(null),[rating,setRating]=useState(0),[comment,setComment]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[confirm,setConfirm]=useState(false);
 const lock=useRef(false);
 const load=useCallback(async()=>{
   setLoading(true);setError('');
   try{const {data,error:e}=await supabase.from('appointment_reviews').select('rating,comment').eq('appointment_id',appointmentId).maybeSingle();if(e)throw e;setExisting(data);if(data){setRating(data.rating);setComment(data.comment||'');}}
   catch{setError('Não foi possível consultar sua avaliação.');}finally{setLoading(false);}
 },[appointmentId]);
 useEffect(()=>{if(open)load();},[open,load]);
 async function save(){
   if(lock.current||existing||loading||rating<1||rating>5)return;
   lock.current=true;setBusy(true);setError('');setMessage('');
   try{const {error:e}=await supabase.from('appointment_reviews').insert({appointment_id:appointmentId,rating,comment:comment.trim()});if(e)throw e;setExisting({rating,comment:comment.trim()});setMessage('Obrigada por compartilhar sua experiência!');}
   catch(e){setError(e?.code==='23505'?'Este atendimento já foi avaliado. Atualize para consultar.':'Não foi possível registrar a avaliação.');}
   finally{lock.current=false;setBusy(false);}
 }
 async function remove(){
   if(!confirm){setConfirm(true);return;}
   if(lock.current)return;lock.current=true;setBusy(true);setError('');
   try{const {data,error:e}=await supabase.from('appointment_reviews').delete().eq('appointment_id',appointmentId).select('appointment_id').maybeSingle();if(e||!data)throw e||Error();setExisting(null);setRating(0);setComment('');setConfirm(false);setMessage('Avaliação removida.');}
   catch{setError('Não foi possível remover a avaliação.');}finally{lock.current=false;setBusy(false);}
 }
 return <View style={{gap:8,marginTop:12}}>
   <Button label={open?'Fechar avaliação':'Avaliar atendimento'} icon="star-outline" onPress={()=>setOpen(v=>!v)}/>
   {open&&(loading?<ActivityIndicator color={C.mocha}/>:<View style={s.subcard}>
     <Text style={s.heading}>{existing?'Sua avaliação verificada':'Como foi seu atendimento?'}</Text>
     <Text style={s.muted}>Sua nota e comentário serão vistos apenas por você e pelo estúdio.</Text>
     <View style={s.stars}>{[1,2,3,4,5].map(n=><TouchableOpacity key={n} accessibilityRole="button" accessibilityLabel={n+' estrela(s)'} accessibilityState={{selected:rating===n}} disabled={!!existing||busy} onPress={()=>setRating(n)} style={{minWidth:42,minHeight:44,alignItems:'center',justifyContent:'center'}}><Ionicons name={n<=rating?'star':'star-outline'} color={C.mocha} size={25}/></TouchableOpacity>)}</View>
     {existing?<Text style={s.muted}>{existing.comment||'Sem comentário.'}</Text>:<TextInput accessibilityLabel="Comentário da avaliação" placeholder="Conte como foi (opcional)" multiline maxLength={500} editable={!busy} value={comment} onChangeText={setComment} style={s.input}/>}
     {existing?<Button label={confirm?'Confirmar exclusão da avaliação':'Excluir minha avaliação'} disabled={busy} onPress={remove}/>:<Button label="Enviar avaliação" primary disabled={busy||!!error||rating<1} onPress={save}/>}
     {!!error&&<Button label="Atualizar avaliação" onPress={load} disabled={busy}/>}
     <Notice {...{error,message}}/>
   </View>)}
 </View>;
}

export default function AdminIntelligentManagement({onBack}){
 const [reviews,setReviews]=useState([]),[waitlist,setWaitlist]=useState([]),[totals,setTotals]=useState({reviews:0,waitlist:0}),[slots,setSlots]=useState({});
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[confirm,setConfirm]=useState(null);
 const lock=useRef(false);
 const load=useCallback(async()=>{
   setLoading(true);setError('');setSlots({});setConfirm(null);
   try{
     const [a,b]=await Promise.all([
       supabase.from('appointment_reviews').select('appointment_id,rating,comment,created_at,appointments(services(name))',{count:'exact'}).order('created_at',{ascending:false}).limit(100),
       supabase.from('appointment_waitlist').select('id,desired_date,created_at,invited_at,service_id,services(name),profiles(full_name)',{count:'exact'}).gte('desired_date',today()).order('desired_date').order('created_at').limit(100)
     ]);
     if(a.error||b.error)throw a.error||b.error;
     setReviews(a.data||[]);setWaitlist(b.data||[]);setTotals({reviews:a.count??a.data?.length??0,waitlist:b.count??b.data?.length??0});
   }catch{setError('Não foi possível carregar os indicadores. Tente novamente.');}finally{setLoading(false);}
 },[]);
 useEffect(()=>{load();},[load]);
 async function check(row){
   if(lock.current)return;lock.current=true;setBusy(row.id);setError('');setConfirm(null);setMessage('');
   try{const {data,error:e}=await supabase.rpc('available_slots',{p_service_id:row.service_id,p_date:row.desired_date});if(e)throw e;setSlots(prev=>({...prev,[row.id]:(data||[]).filter(slot=>Date.parse(slot.starts_at)>=Date.now()+45*60000).length}));}
   catch{setError('Não foi possível verificar os horários.');}finally{lock.current=false;setBusy(null);}
 }
 async function invite(row){
   if(confirm!==row.id){setConfirm(row.id);return;}
   if(lock.current)return;lock.current=true;setBusy(row.id);setError('');setMessage('');
   try{
     const {data,error:e}=await supabase.from('appointment_waitlist').update({invited_at:new Date().toISOString()}).eq('id',row.id).is('invited_at',null).select('id,invited_at').maybeSingle();
     if(e||!data)throw e||Error();setWaitlist(prev=>prev.map(x=>x.id===row.id?{...x,invited_at:data.invited_at}:x));setMessage('Convite registrado. O aviso no aplicativo respeita as preferências da cliente.');setConfirm(null);
   }catch{setError('Não foi possível convidar. O horário pode ter sido ocupado; verifique novamente.');setSlots(prev=>({...prev,[row.id]:null}));setConfirm(null);}
   finally{lock.current=false;setBusy(null);}
 }
 const average=reviews.length?(reviews.reduce((n,r)=>n+Number(r.rating),0)/reviews.length).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1}):'—';
 return <View style={{gap:12}}>
   <View style={s.card}>
     <Text style={s.title}>Gestão inteligente</Text>
     <Text style={s.muted}>Acompanhe oportunidades de agenda e a satisfação das clientes.</Text>
     <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
       {[['Avaliações',totals.reviews],['Nota média (últimas '+reviews.length+')',average],['Pedidos de espera',totals.waitlist]].map(([label,value])=><View key={label} style={[s.subcard,{flex:1,minWidth:92}]}><Text style={s.muted}>{label}</Text><Text style={s.kpi}>{value}</Text></View>)}
     </View>
     <Button label="Atualizar gestão inteligente" onPress={load} disabled={loading||!!busy} icon="refresh-outline"/>
     {loading&&<ActivityIndicator color={C.mocha}/>}<Notice {...{error,message}}/>
   </View>
   <View style={s.card}>
     <Text style={s.title}>Lista de espera</Text>
     <Text style={s.muted}>Até 100 pedidos futuros, por data e ordem de entrada. Verifique vagas reais antes de enviar um convite; a disponibilidade é conferida novamente no envio.</Text>
     {!loading&&!waitlist.length&&<Text style={s.muted}>Nenhuma cliente na lista de espera.</Text>}
     {waitlist.map(row=><View style={s.subcard} key={row.id}>
       <Text style={s.heading}>{row.profiles?.full_name||'Cliente'} · {nameOf(row,'services','Serviço')}</Text>
       <Text style={s.muted}>{dateLabel(row.desired_date)} · {row.invited_at?'Convite registrado':'Aguardando'}</Text>
       {!row.invited_at&&<>
         <Button label="Verificar horários" onPress={()=>check(row)} disabled={!!busy||loading} icon="calendar-outline"/>
         {slots[row.id]!=null&&<Text style={slots[row.id]>0?s.success:s.muted}>{slots[row.id]} horário(s) disponível(is) na última consulta.</Text>}
         {slots[row.id]>0&&<Button primary label={confirm===row.id?'Confirmar convite no aplicativo':'Convidar cliente'} disabled={!!busy} onPress={()=>invite(row)}/>}
       </>}
     </View>)}
   </View>
   <View style={s.card}>
     <Text style={s.title}>Avaliações verificadas</Text>
     <Text style={s.muted}>Últimas 100 avaliações de atendimentos concluídos. Comentários privados, sem publicação externa.</Text>
     {!loading&&!reviews.length&&<Text style={s.muted}>As avaliações aparecerão após as clientes avaliarem seus atendimentos.</Text>}
     {reviews.map(row=><View style={s.subcard} key={row.appointment_id}>
       <Text style={s.heading}>{nameOf(row.appointments,'services','Atendimento')} · {row.rating}/5</Text>
       <Text style={s.muted}>{dateLabel(row.created_at)}</Text>
       {!!row.comment&&<Text style={s.body}>{row.comment}</Text>}
     </View>)}
   </View>
   <Button label="Voltar às configurações" onPress={onBack}/>
 </View>;
}
const s=calmStyles({
 card:{backgroundColor:C.white,borderWidth:1,borderColor:C.border,borderRadius:15,padding:15,gap:11,marginVertical:6},
 subcard:{backgroundColor:C.soft,borderRadius:11,padding:12,gap:8},
 heading:{fontSize:14,fontWeight:'700',color:C.ink},title:{fontSize:20,fontWeight:'800',color:C.ink},
 kpi:{fontSize:24,fontWeight:'800',color:C.ink},muted:{fontSize:12,lineHeight:19,color:C.muted},body:{fontSize:14,lineHeight:21,color:C.ink},
 button:{minHeight:44,paddingVertical:11,paddingHorizontal:12,borderWidth:1,borderColor:C.border,borderRadius:10,backgroundColor:C.white,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7},
 primary:{backgroundColor:C.ink,borderColor:C.ink},buttonText:{fontWeight:'700',fontSize:13,color:C.mocha,textAlign:'center',flexShrink:1},
 error:{fontSize:12,lineHeight:18,color:C.red},success:{fontSize:12,lineHeight:18,color:C.green},
 stars:{flexDirection:'row',flexWrap:'wrap'},input:{backgroundColor:C.white,color:C.ink,borderWidth:1,borderColor:C.border,borderRadius:10,padding:10,minHeight:80,textAlignVertical:'top'}
});
