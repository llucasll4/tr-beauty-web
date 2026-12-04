import React from 'react';
import {ActivityIndicator,View,Text,TouchableOpacity,StyleSheet} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {palette as C} from './theme/tokens';

export default function AdminRetention({services=[],loading,error,onRefresh,onEdit,onBack}){
  const active=services.filter(s=>s.active===true);
  const configured=active.filter(s=>Number.isInteger(Number(s.maintenance_interval_days))&&Number(s.maintenance_interval_days)>=14&&Number(s.maintenance_interval_days)<=90).length;
  return <View style={s.card}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Voltar às configurações" style={s.back} onPress={onBack}><Ionicons name="arrow-back-outline" color={C.mocha} size={18}/><Text style={s.label}>Configurações</Text></TouchableOpacity>
    <Text style={s.title}>Manutenção e retenção</Text>
    <Text style={s.body}>Defina a frequência de retorno adequada a cada procedimento. As sugestões aparecem na Home de quem concluiu um atendimento, perto da data configurada, sem reservar automaticamente.</Text>
    {loading?<ActivityIndicator color={C.mocha}/>:error?<><Text style={s.body}>Não foi possível consultar o catálogo.</Text><TouchableOpacity accessibilityRole="button" onPress={onRefresh} style={s.action}><Text style={s.label}>Atualizar serviços</Text></TouchableOpacity></>:<>
      <View style={s.highlight}>
        <Text style={s.body}>Serviços ativos com manutenção definida</Text>
        <Text style={s.title}>{configured} de {active.length}</Text>
        <View accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:active.length?Math.round(configured/active.length*100):0}} style={s.track}><View style={[s.bar,{width:(active.length?configured/active.length*100:0)+'%'}]}/></View>
      </View>
      {active.length===0&&<Text style={s.body}>Nenhum serviço ativo.</Text>}
      {active.map(service=><View key={service.id} style={s.row}>
        <View style={{flex:1,minWidth:0,gap:5}}>
          <Text style={s.label}>{service.name}</Text>
          <Text style={s.body}>{service.maintenance_interval_days?'Retorno sugerido após '+service.maintenance_interval_days+' dias':'Sem sugestão de retorno'}</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Configurar manutenção de '+service.name} onPress={()=>onEdit(service)} style={s.action}>
          <Text style={s.label}>Configurar</Text><Ionicons name="chevron-forward-outline" size={16} color={C.mocha}/>
        </TouchableOpacity>
      </View>)}
    </>}
    <Text style={s.body}>Use somente o intervalo orientado pela profissional (14 a 90 dias). Deixe vazio quando o serviço não exigir retorno programado. Nenhum e-mail ou WhatsApp é enviado por esta configuração.</Text>
  </View>;
}
const s=StyleSheet.create({card:{backgroundColor:C.paper,borderRadius:16,borderWidth:1,borderColor:C.warmBorder,padding:16,gap:13},title:{fontSize:20,fontWeight:'800',color:C.brown},body:{fontSize:12,lineHeight:19,color:C.mocha},label:{fontSize:13,fontWeight:'700',color:C.brown},back:{flexDirection:'row',alignItems:'center',gap:7,minHeight:44},highlight:{backgroundColor:C.soft,padding:14,borderRadius:12,gap:7},track:{backgroundColor:C.nude,height:7,borderRadius:5,overflow:'hidden'},bar:{height:7,backgroundColor:C.bronze},row:{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:9,borderBottomWidth:1,borderBottomColor:C.warmBorder},action:{minHeight:44,paddingHorizontal:10,borderWidth:1,borderColor:C.warmBorder,borderRadius:10,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:3}});
