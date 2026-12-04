import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from './supabase';
import { getVipProgress } from './vipProgress';

// Cores amostradas da referência da Home; não altera cálculos nem saldos.
const C = { ink: '#30231E', mocha: '#A1754D', nude: '#F0E8DE', muted: '#64574F', brown: '#402816', gold: '#C5A06C' };

export default function LoyaltyCard({ userId, refreshSignal = 0, onOpenDetails }) {
  const [summary, setSummary] = useState(null);
  const [vipSummary, setVipSummary] = useState(null);
  const [vipSettings, setVipSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestRef = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (!userId) return;
    const requestId = ++requestRef.current;
    if (!silent) setLoading(true);
    try {
      const [points, vip, thresholds] = await Promise.all([
        supabase.rpc('get_my_loyalty'),
        supabase.rpc('get_my_vip_summary'),
        supabase.from('vip_settings').select('silver_points,gold_points').eq('id', 1).maybeSingle(),
      ]);
      const failed = [points, vip, thresholds].find(result => result.error);
      if (failed) throw failed.error;
      if (requestId !== requestRef.current) return;
      setSummary(points.data || null);
      setVipSummary(vip.data || null);
      setVipSettings(thresholds.data || null);
      setError('');
    } catch (e) {
      if (requestId === requestRef.current) {
        setError('Não conseguimos atualizar seus pontos agora. Tente novamente.');
      }
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    load();
    // A tabela de pontos não está na publicação Realtime deste Supabase.
    // Atualização automática enquanto a Home está aberta, ao voltar ao app
    // e ao retornar à tela inicial depois de uma movimentação.
    // No background polling; preserve refresh on return and every minute in view.
    const visible = () => AppState.currentState !== 'background' &&
      AppState.currentState !== 'inactive' &&
      (typeof document === 'undefined' || document.visibilityState !== 'hidden');
    const interval = setInterval(() => { if (visible()) load(true); }, 60000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && visible()) load(true);
    });
    return () => {
      requestRef.current += 1;
      clearInterval(interval);
      subscription.remove();
    };
  }, [load, userId, refreshSignal]);

  const vip = getVipProgress(vipSummary, vipSettings);
  const digits = number => Number(number || 0).toLocaleString('pt-BR');
  return (
    <View style={s.card}>
      <View style={s.header}>
        <View style={s.brandRow}>
          <Ionicons name="star" size={17} color={C.gold}/>
          <Text style={s.brand}>TR Points</Text>
        </View>
        <TouchableOpacity style={s.refresh} onPress={() => load()} disabled={loading}
          accessibilityRole="button" accessibilityLabel="Atualizar TR Points">
          <Ionicons name="refresh" size={17} color={C.mocha}/>
          <Text style={s.refreshText}>Atualizar</Text>
        </TouchableOpacity>
      </View>
      {loading ? <ActivityIndicator color={C.mocha} style={{marginVertical:12}}/> :
        error ? <Text style={s.error}>{error}</Text> :
        summary && !summary.enabled ? <Text style={s.helper}>O programa de fidelidade está pausado.</Text> :
        summary?.enabled && vip ? (
          <View style={s.progressBlock}>
            <View style={s.levelRow}>
              <Text style={s.levelLabel}>NÍVEL {vip.tier.toLocaleUpperCase('pt-BR')}</Text>
              <Text style={s.levelNext}>{vip.nextTier ? 'Próximo: '+vip.nextTier : 'Nível máximo'}</Text>
            </View>
            <View style={s.track} accessibilityRole="progressbar"
              accessibilityLabel="Progresso do nível"
              accessibilityValue={{min:0,max:100,now:Math.round(vip.progress)}}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(vip.progress)}>
              <View style={[s.fill,{width:vip.progress+'%'}]}/>
            </View>
            {vip.nextTier ? <>
              <Text style={s.meta}>{'Meta para '+vip.nextTier+': '+digits(vip.goal)+' pontos acumulados'}</Text>
              <Text style={s.accumulated}>{digits(vip.lifetime)+' pontos acumulados'}</Text>
              <Text style={s.goal}>Faltam <Text style={s.number}>{digits(vip.remaining)} pontos</Text> para subir de nível</Text>
            </> : <>
              <Text style={s.meta}>Você alcançou o nível máximo!</Text>
              <Text style={s.accumulated}>{digits(vip.lifetime)+' pontos acumulados'}</Text>
            </>}
          </View>
        ) :
        <Text style={s.helper}>Não foi possível consultar sua meta. Atualize para tentar novamente.</Text>}
      <View style={s.actions}>
        <TouchableOpacity style={s.details} onPress={()=>onOpenDetails('ledger')} accessibilityRole="button"
          accessibilityLabel="Ver extrato completo do TR Points">
          <Text style={s.detailsText}>Ver extrato</Text>
          <Ionicons name="arrow-forward-outline" size={15} color="#FFFFFF"/>
        </TouchableOpacity>
        <TouchableOpacity style={s.services} onPress={()=>onOpenDetails('services')} accessibilityRole="button"
          accessibilityLabel="Ver serviços do TR Points">
          <Text style={s.servicesText}>Serviços</Text>
          <Ionicons name="arrow-forward-outline" size={15} color={C.brown}/>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card:{backgroundColor:C.nude,borderRadius:18,padding:18,marginBottom:24,borderWidth:1,borderColor:'#E9DCCC'},
  header:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:8,gap:8},
  brandRow:{flexDirection:'row',alignItems:'center',gap:6},
  brand:{fontSize:15,fontWeight:'700',color:C.ink},
  refresh:{flexDirection:'row',alignItems:'center',gap:5,minHeight:44},
  refreshText:{color:C.mocha,fontSize:12,fontWeight:'600'},
  progressBlock:{marginTop:5,marginBottom:16,gap:8},
  levelRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:6},
  levelLabel:{fontSize:14,fontWeight:'700',letterSpacing:.7,color:C.ink},
  levelNext:{fontSize:14,fontWeight:'600',color:C.mocha},
  track:{height:8,backgroundColor:'#E1D4C7',borderRadius:5,overflow:'hidden',marginTop:3,marginBottom:4},
  fill:{height:8,backgroundColor:'#BD925E',borderRadius:5},
  meta:{fontSize:14,lineHeight:21,fontWeight:'700',color:C.ink},
  accumulated:{fontSize:13,lineHeight:19,color:C.muted},
  goal:{fontSize:14,lineHeight:21,color:C.muted},
  number:{fontWeight:'700',color:C.brown},
  helper:{fontSize:13,lineHeight:20,color:C.muted,marginBottom:15},
  error:{fontSize:13,lineHeight:20,color:'#B42318',marginBottom:15},
  actions:{flexDirection:'row',gap:9},
  details:{flex:1,minHeight:44,backgroundColor:C.brown,borderRadius:10,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:8},
  detailsText:{fontSize:12,fontWeight:'700',color:'#FFFFFF'},
  services:{flex:1,minHeight:44,borderWidth:1,borderColor:'#CEBBA9',borderRadius:10,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:8},
  servicesText:{fontSize:12,fontWeight:'700',color:C.brown},
});
