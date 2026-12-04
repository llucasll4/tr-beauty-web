import React,{useEffect,useState} from 'react';
import {View,Text,TouchableOpacity,ActivityIndicator,StyleSheet} from 'react-native';
import {supabase} from './supabase';
import {palette as C} from './theme/tokens';
const rows=[['home_view','Visitas à Home'],['booking_started','Iniciaram agendamento'],['service_selected','Escolheram serviço'],['auth_started','Iniciaram identificação'],['auth_completed','Concluíram identificação'],['availability_view','Consultaram horários'],['slot_selected','Escolheram horário'],['booking_submitted','Enviaram pedido']];
export default function AdminGrowthFunnel({onBack}){
  const [days,setDays]=useState(7),[data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    setLoading(true);setData(null);setError('');
    supabase.rpc('growth_funnel_summary',{p_days:days}).then(({data,error})=>{
      if(!active)return;
      if(error||!data?.stages)throw error||Error('Invalid response');
      setData(data.stages);
    }).catch(()=>{if(active)setError('Não foi possível carregar os indicadores.');}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[days,refresh]);
  const n=key=>Math.max(0,Number(data?.[key])||0);
  const visits=n('home_view');
  const rate=visits?Math.min(100,n('booking_submitted')/visits*100):null;
  return <View style={s.card}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Voltar às configurações" onPress={onBack} style={s.action}><Text style={s.label}>‹ Configurações</Text></TouchableOpacity>
    <Text style={s.title}>Funil de agendamento</Text>
    <Text style={s.body}>Somente visitas à Home pública com análise autorizada. Cada etapa conta uma vez por sessão de até 30 minutos.</Text>
    <View style={s.row}>{[7,30].map(d=><TouchableOpacity key={d} accessibilityRole="button" accessibilityLabel={'Últimos '+d+' dias'} accessibilityState={{selected:days===d}} onPress={()=>setDays(d)} style={[s.action,days===d&&s.selected]}><Text style={s.label}>{d} dias</Text></TouchableOpacity>)}<TouchableOpacity accessibilityRole="button" onPress={()=>setRefresh(v=>v+1)} style={s.action}><Text style={s.label}>Atualizar</Text></TouchableOpacity></View>
    {loading?<ActivityIndicator color={C.mocha}/>:error?<Text accessibilityLiveRegion="polite" style={s.body}>{error}</Text>:<>
      {!visits?<Text style={s.body}>Ainda não há visitas com análise autorizada no período.</Text>:<View style={s.highlight}><Text style={s.body}>Visitas que enviaram pedido</Text><Text style={s.title}>{rate.toLocaleString('pt-BR',{maximumFractionDigits:1})}%</Text></View>}
      {rows.map(([key,label])=><View key={key} style={{gap:5}}>
        <View style={s.row}><Text style={[s.body,{flex:1}]}>{label}</Text><Text style={s.label}>{n(key)}</Text></View>
        <View style={s.track}><View style={[s.bar,{width:(visits?Math.min(100,n(key)/visits*100):0)+'%'}]}/></View>
      </View>)}
    </>}
    <Text style={s.body}>Etapas podem ser puladas ou ocorrer em ordem diferente. Pedido enviado não significa reserva confirmada ou atendimento concluído. Métricas amostrais de navegação, não faturamento; podem incluir tráfego automatizado. Não há identificação individual.</Text>
  </View>;
}
const s=StyleSheet.create({card:{padding:16,borderRadius:16,borderWidth:1,borderColor:C.warmBorder,backgroundColor:C.paper,gap:13},title:{fontWeight:'800',fontSize:20,color:C.brown},body:{fontSize:12,lineHeight:19,color:C.mocha},label:{fontWeight:'700',fontSize:13,color:C.brown},row:{flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'},action:{padding:10,minHeight:44,borderRadius:10,justifyContent:'center',borderWidth:1,borderColor:C.warmBorder},selected:{backgroundColor:C.nude},highlight:{padding:12,borderRadius:12,backgroundColor:C.soft},track:{height:7,backgroundColor:C.nude,borderRadius:5,overflow:'hidden'},bar:{height:7,backgroundColor:C.bronze,borderRadius:5}});
