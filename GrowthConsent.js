import React,{useState} from 'react';
import {View,Text,TouchableOpacity,StyleSheet,Platform} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {growthConsent,setGrowthConsent,recordGrowth} from './growthAnalytics';
import {palette as C} from './theme/tokens';
export default function GrowthConsent({guest=false}){
  const [choice,setChoice]=useState(growthConsent);
  const [open,setOpen]=useState(false);
  const [error,setError]=useState('');
  if(Platform.OS!=='web')return null;
  function choose(yes){
    if(!setGrowthConsent(yes)){setError('Não foi possível salvar a preferência neste navegador.');return;}
    setChoice(yes?'yes':'no');setOpen(false);setError('');
    if(yes&&guest)recordGrowth('home_view');
  }
  const visible=open||(choice===null&&guest);
  return <View style={s.root}>
    {visible?<View style={s.card}>
      <View style={s.heading}><Ionicons name="shield-checkmark-outline" color={C.mocha} size={19}/><Text style={s.title}>Preferências de análise</Text></View>
      <Text style={s.body}>Se você permitir, registramos etapas da navegação para melhorar o agendamento. Não enviamos nome, contato ou dados da reserva para essas métricas. A escolha é opcional e não muda seu acesso. Você pode alterar aqui a qualquer momento.</Text>
      <View style={s.actions}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Não permitir análise" onPress={()=>choose(false)} style={s.choice}><Text style={s.label}>Não permitir</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Permitir análise" onPress={()=>choose(true)} style={s.choice}><Text style={s.label}>Permitir</Text></TouchableOpacity>
      </View>
      {!!error&&<Text accessibilityLiveRegion="polite" style={s.body}>{error}</Text>}
    </View>:<TouchableOpacity accessibilityRole="button" accessibilityLabel="Preferências de análise" onPress={()=>setOpen(true)} style={s.link}>
      <Text style={s.body}>Preferências de análise · {choice==='yes'?'Permitida':choice==='no'?'Desativada':'Não definida'}</Text>
    </TouchableOpacity>}
  </View>;
}
const s=StyleSheet.create({
  root:{marginTop:8,marginBottom:12},card:{padding:14,borderRadius:14,backgroundColor:C.paper,borderWidth:1,borderColor:C.warmBorder,gap:10},
  heading:{flexDirection:'row',alignItems:'center',gap:8},title:{color:C.brown,fontSize:14,fontWeight:'700',flex:1},
  body:{color:C.mocha,fontSize:12,lineHeight:19},actions:{flexDirection:'row',gap:8},
  choice:{flex:1,minHeight:44,borderRadius:10,borderWidth:1,borderColor:C.mocha,alignItems:'center',justifyContent:'center',padding:7},
  label:{fontSize:12,fontWeight:'700',color:C.brown,textAlign:'center'},link:{minHeight:44,justifyContent:'center',alignItems:'center'}
});
