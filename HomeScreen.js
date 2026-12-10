import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from './supabase';
import { brandColors as colors, homeColors } from './theme/tokens';
import styles from './appStyles';
import { iconForHomeService } from './utils/services';
import PortfolioImage from './PortfolioImage';
import {portfolioImageUrls} from './portfolioImageVariants';
import LoyaltyCard from './LoyaltyCard';
import {studioPortrait} from './studioPortrait';
import NextSelfCareCard from './NextSelfCareCard';
import ClientMaintenanceSuggestion from './ClientMaintenanceSuggestion';
import ClientCampaignCard from './ClientCampaignCard';
import GrowthConsent from './GrowthConsent';
import {recordGrowth} from './growthAnalytics';
import {localDateKey,STUDIO_OPENING_DATE} from './utils/calendar';

// Componente estável: não é recriado a cada render de MainApp.
// O estado e os callbacks continuam no controlador; a Home só apresenta dados.
export default function HomeScreen({
  user, isAdmin, homeAvatar, displayName, appAlertsEnabled,
  unreadAdminCount, unreadNotifications, myAppointmentsRefresh,
  activeServices, servicesLoading, serviceError, homeInspirations,
  homeInspirationsLoading, homeInspirationsError, onLogout, onRequestAuth,
  setCurrentScreen, setAdminSection, setNotificationReturnScreen,
  setBookingView, setBookingSuccess, setPointsInitialTab,
  setPointsReturnScreen, setShowAdminBookingModal, setSelectedServiceId,
  setSelectedTime, setPaymentMethod, setBookingStartStep, setPrivacyVisible, onStartKnownService,
  money
}) {
  const [installHelp,setInstallHelp] = useState(false);
  const [installPrompt,setInstallPrompt] = useState(null);
  const [installed,setInstalled] = useState(false);
  useEffect(()=>{
    if (Platform.OS !== 'web') return;
    setInstalled(window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
    const capture=e=>{e.preventDefault();setInstallPrompt(e);};
    const done=()=>{setInstalled(true);setInstallPrompt(null);};
    window.addEventListener('beforeinstallprompt',capture);
    window.addEventListener('appinstalled',done);
    return ()=>{window.removeEventListener('beforeinstallprompt',capture);window.removeEventListener('appinstalled',done);};
  },[]);
  async function install(){
    if(!installPrompt){setInstallHelp(v=>!v);return;}
    try { await installPrompt.prompt(); const choice=await installPrompt.userChoice; if(choice?.outcome==='accepted')setInstalled(true); }
    catch {setInstallHelp(true);}
    finally {setInstallPrompt(null);}
  }
  return (
    <ScrollView style={styles.homeScroll} showsVerticalScrollIndicator={false} contentContainerStyle={styles.container}>
      <View style={styles.homeGreetingHeader}>
        <TouchableOpacity style={styles.greetingAvatarButton} accessibilityRole="button"
          accessibilityLabel={isAdmin ? 'Abrir meu perfil no Admin' : user ? 'Abrir perfil' : 'Entrar ou criar conta'}
          onPress={() => isAdmin ? (setAdminSection('perfil'),setCurrentScreen('Admin')) :
            user ? setCurrentScreen('Profile') : onRequestAuth('Profile')}>
          {user && homeAvatar
            ? <Image source={{ uri: homeAvatar }} style={styles.greetingAvatarImage}
                resizeMode="cover" accessibilityLabel="Minha foto de perfil" />
            : <Ionicons name="person-outline" size={29} color={colors.mocha}/>}
        </TouchableOpacity>
        <View style={styles.greetingTextBlock}>
          <Text style={styles.greetingFullName} numberOfLines={1}
            adjustsFontSizeToFit>{user ? 'Olá, ' + displayName + '!' : 'Olá!'}</Text>
        </View>
        <TouchableOpacity style={styles.homeBellButton} accessibilityRole="button"
          accessibilityLabel={user ? 'Abrir notificações' :
            'Entre na sua conta para ver notificações'}
          onPress={() => {
            if(user) { setNotificationReturnScreen('Home'); setCurrentScreen('Notifications'); }
            else onRequestAuth('Home');
          }}>
          <Ionicons name="notifications-outline" size={29} color={homeColors.brown}/>
          {user && (isAdmin || appAlertsEnabled) && (isAdmin ? unreadAdminCount : unreadNotifications) > 0 && (
            <View style={styles.homeBellBadge}>
              <Text style={styles.homeBellBadgeText}>
                {(isAdmin ? unreadAdminCount : unreadNotifications) > 9 ? '9+' :
                  String(isAdmin ? unreadAdminCount : unreadNotifications)}
              </Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {!isAdmin&&localDateKey(new Date())<STUDIO_OPENING_DATE&&<View style={{flexDirection:'row',alignItems:'center',gap:10,marginBottom:14,padding:14,borderRadius:14,backgroundColor:'#F2E9E2',borderWidth:1,borderColor:'#DDCDC1'}}><Ionicons name="calendar-outline" size={22} color={colors.mocha}/><Text style={{flex:1,color:homeColors.brown,fontSize:13,lineHeight:19,fontWeight:'600'}}>Agendamentos pelo site somente para atendimentos a partir de 01/01/2027. Reserve seu horário com antecedência!</Text></View>}
      {isAdmin ? (
        <View style={styles.guestCard}>
          <View style={styles.guestCardHeader}>
            <Ionicons name="settings-outline" size={24} color={colors.mocha}/>
            <Text style={styles.guestCardTitle}>Área administrativa</Text>
          </View>
          <Text style={styles.guestCardText}>Acesse a agenda, as clientes e as ferramentas do estúdio em um só lugar.</Text>
          <TouchableOpacity style={styles.guestCardButton} onPress={() => setCurrentScreen('Admin')}
            accessibilityRole="button">
            <Text style={styles.guestCardButtonText}>Abrir painel Admin</Text>
            <Ionicons name="arrow-forward-outline" size={16} color={colors.mocha}/>
          </TouchableOpacity>
        </View>
      ) : user ? <View>
        <NextSelfCareCard
          userId={user.id}
          refreshSignal={myAppointmentsRefresh}
          onOpenAppointments={() => {
            setBookingView('hub');
            setBookingSuccess('');
            setCurrentScreen('Booking');
          }}
        />
        <ClientMaintenanceSuggestion userId={user.id}
          refreshSignal={myAppointmentsRefresh}
          onStartBooking={serviceId=>onStartKnownService(serviceId)}
        />
        <ClientCampaignCard userId={user.id}
          onStartBooking={()=>{
            setSelectedTime(null);
            setPaymentMethod('cash');
            setBookingStartStep(1);
            setBookingSuccess('');
            setBookingView('new');
            setCurrentScreen('Booking');
          }}
        />
        <LoyaltyCard userId={user.id} refreshSignal={myAppointmentsRefresh}
          onOpenDetails={(tab='ledger') => {
          setPointsInitialTab(tab);
          setPointsReturnScreen('Home');
          setCurrentScreen('Points');
        }} />
      </View> : (
        <View style={styles.guestCard}>
          <Text style={styles.guestLocalLabel}>NAIL DESIGN · DIADEMA, SP</Text>
          <Text style={styles.guestHeroTitle} accessibilityRole="header" aria-level={1}>Unhas impecáveis. Um momento só seu.</Text>
          <Text style={styles.guestHeroText}>Alongamento molde F1, banho de gel e esmaltação em gel. Conheça os serviços, valores e trabalhos do estúdio.</Text>
          <TouchableOpacity style={styles.guestHeroAction} accessibilityRole="button"
            accessibilityLabel="Escolher meu serviço"
            onPress={() => {
              setSelectedTime(null);setPaymentMethod('cash');setBookingStartStep(1);
              setBookingSuccess('');setBookingView('new');setCurrentScreen('Booking');
            }}>
            <Ionicons name="calendar-outline" size={20} color={colors.white}/>
            <Text style={styles.guestHeroActionText}>Escolher meu serviço</Text>
          </TouchableOpacity>
          <Text style={styles.guestHeroNote}>Consulte serviços e horários sem criar uma conta. Entre apenas para confirmar.</Text>
          <TouchableOpacity style={styles.guestHeroSecondary} accessibilityRole="button"
            accessibilityLabel="Entrar ou criar conta" onPress={() => onRequestAuth('Home')}>
            <Text style={styles.guestCardButtonText}>Entrar ou criar conta</Text>
            <Ionicons name="arrow-forward-outline" size={16} color={colors.mocha}/>
          </TouchableOpacity>
        </View>
      )}

      {!user&&!isAdmin&&<GrowthConsent guest/>}
      {isAdmin && <TouchableOpacity style={styles.primaryButton}
        onPress={() => { setCurrentScreen('Admin'); setShowAdminBookingModal(true); }}>
        <Text style={styles.primaryButtonText}>Agendar cliente</Text>
        <Ionicons name="calendar-outline" size={20} color={colors.background} />
      </TouchableOpacity>}

      <View style={styles.homeSectionHeading}>
        <View style={styles.homeSectionLabel}>
          <Text style={styles.homeSectionTitle}>Serviços</Text>
          <View style={styles.homeSectionAccent}/>
        </View>
        {!isAdmin && activeServices.length > 4 && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ver todos os serviços"
            style={styles.homeSectionLink}
            onPress={() => { setBookingStartStep(1); setBookingSuccess(''); setBookingView('new'); setCurrentScreen('Booking'); }}>
            <Text style={styles.homeSectionLinkText}>Ver todos</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mocha}/>
          </TouchableOpacity>
        )}
      </View>
      {servicesLoading && <ActivityIndicator color={colors.mocha} />}
      {!!serviceError && !isAdmin && <Text style={styles.loginError}>{serviceError}</Text>}
      {!servicesLoading && activeServices.length === 0 && (
        <Text style={styles.subtitle}>Nenhum serviço disponível por enquanto.</Text>
      )}
      <View style={styles.homeServicesGrid}>
        {activeServices.slice(0, 4).map(service => (
          <TouchableOpacity key={service.id} style={styles.homeServiceCard}
            disabled={isAdmin} accessibilityRole="button"
            accessibilityLabel={service.name + ', ' + money(service.price) + ', ' + service.duration_minutes + ' minutos'}
            onPress={() => {
              recordGrowth('booking_started');recordGrowth('service_selected');
              if (!user) { onStartKnownService(service.id); return; }
              setSelectedServiceId(service.id);
              setSelectedTime(null);
              setPaymentMethod('cash');
              setBookingStartStep(2);
              setBookingSuccess('');
              if (user) setBookingView('new');
              setCurrentScreen('Booking');
            }}>
            <Image source={{ uri: iconForHomeService(service.name) }}
              style={{ width: 42, height: 42, alignSelf: 'flex-start' }} resizeMode="contain"
              accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={styles.homeServiceName}>{service.name}</Text>
            <Text style={styles.homeServiceMeta}>
              {money(service.price)} · {service.duration_minutes} min
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {!isAdmin && (
        <View style={styles.homeInspirationsSection}>
          <View style={styles.homeSectionHeading}>
            <View style={styles.homeSectionLabel}>
              <Text style={styles.homeSectionTitle}>Inspirações</Text>
              <View style={styles.homeSectionAccent}/>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ver todas as inspirações"
              style={styles.homeSectionLink} onPress={() => setCurrentScreen('Portfolio')}>
              <Text style={styles.homeSectionLinkText}>Ver todas</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.mocha}/>
            </TouchableOpacity>
          </View>
          {homeInspirationsLoading && <ActivityIndicator color={colors.mocha}/>}
          {!!homeInspirationsError && (
            <Text style={styles.homeGalleryMessage}>{homeInspirationsError}</Text>
          )}
          {!homeInspirationsLoading && !homeInspirationsError && homeInspirations.length === 0 && (
            <Text style={styles.homeGalleryMessage}>Novas inspirações chegarão em breve.</Text>
          )}
          {homeInspirations.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.homeInspirationCarousel}
              accessibilityLabel="Carrossel de inspirações do estúdio">
              {homeInspirations.map(photo => (
                <TouchableOpacity key={photo.id} style={styles.homeInspirationCard}
                  accessibilityRole="button" accessibilityLabel={'Abrir galeria: ' + photo.title}
                  onPress={() => setCurrentScreen('Portfolio')}>
                  <PortfolioImage style={styles.homeInspirationImage} resizeMode="cover" label={photo.title}
                    {...portfolioImageUrls(photo,'thumb')}/>
                  <Text numberOfLines={1} style={styles.homeInspirationName}>{photo.title}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>
      )}

      {!isAdmin && <TouchableOpacity style={styles.primaryButton}
        accessibilityRole="button"
        onPress={() => { setBookingStartStep(1); setBookingSuccess(''); setBookingView('new'); setCurrentScreen('Booking'); }}>
        <Text style={styles.primaryButtonText}>Agendar meu horário</Text>
        <Ionicons name="calendar-outline" size={20} color={colors.background}/>
      </TouchableOpacity>}

      {user && !isAdmin && (
        <TouchableOpacity accessibilityRole="button" onPress={() => setCurrentScreen('NailBook')}
          style={[styles.guestCardButton, styles.homeNailBookButton]}>
          <Ionicons name="images-outline" size={20} color={colors.mocha}/>
          <Text style={styles.guestCardButtonText}>Meu Nail Book 💅</Text>
          <Ionicons name="arrow-forward-outline" size={16} color={colors.mocha}/>
        </TouchableOpacity>
      )}
      {user && <TouchableOpacity onPress={onLogout} style={styles.logoutButton}>
        <Ionicons name="log-out-outline" size={18} color={colors.mocha} />
        <Text style={styles.logoutText}>Sair da conta</Text>
      </TouchableOpacity>}

      <View style={styles.studioInfoCard}>
        <View style={styles.studioInfoHeader}>
          <View style={styles.studioInfoLogo}>
            <Image source={{uri:studioPortrait}} style={{width:46,height:46,borderRadius:23}} resizeMode="cover" accessibilityLabel="Foto do Studio TR Beauty"/>
          </View>
          <View style={{flex:1}}>
            <Text style={styles.studioInfoHeading}>TR Beauty Concept</Text>
            <Text style={styles.studioInfoTagline}>Onde nos encontrar</Text>
          </View>
        </View>

        <TouchableOpacity accessibilityRole="link"
          accessibilityLabel="Conversar com o estúdio pelo WhatsApp: (11) 94690-1167"
          onPress={() => Linking.openURL('https://wa.me/5511946901167')}
          style={styles.studioInfoRow}>
          <View style={styles.studioInfoRowIcon}>
            <Ionicons name="logo-whatsapp" size={20} color={colors.mocha}/>
          </View>
          <View style={styles.studioInfoRowText}>
            <Text style={styles.studioInfoLabel}>Fale pelo WhatsApp</Text>
            <Text style={styles.studioInfoValue}>(11) 94690-1167</Text>
          </View>
          <Ionicons name="arrow-up-forward-outline" size={17} color={colors.mocha}/>
        </TouchableOpacity>

        <View style={styles.studioInfoDivider}/>
        <TouchableOpacity accessibilityRole="link"
          accessibilityLabel="Visitar o Instagram da Talita Nail Design"
          onPress={() => Linking.openURL('https://www.instagram.com/__thalitanaildesign/')}
          style={styles.studioInfoRow}>
          <View style={styles.studioInfoRowIcon}>
            <Ionicons name="logo-instagram" size={20} color={colors.mocha}/>
          </View>
          <View style={styles.studioInfoRowText}>
            <Text style={styles.studioInfoLabel}>Instagram</Text>
            <Text style={styles.studioInfoValue}>@__thalitanaildesign</Text>
          </View>
          <Ionicons name="arrow-up-forward-outline" size={17} color={colors.mocha}/>
        </TouchableOpacity>

        <View style={styles.studioInfoDivider}/>
        <TouchableOpacity accessibilityRole="link"
          accessibilityLabel="Ver localização do estúdio no mapa"
          onPress={() => Linking.openURL(
            'https://www.google.com/maps/search/?api=1&query=' +
            encodeURIComponent('Rua Santa Cruz, 537, Diadema, SP')
          )}
          style={styles.studioInfoRow}>
          <View style={styles.studioInfoRowIcon}>
            <Ionicons name="location-outline" size={20} color={colors.mocha}/>
          </View>
          <View style={styles.studioInfoRowText}>
            <Text style={styles.studioInfoLabel}>Endereço</Text>
            <Text style={styles.studioInfoValue}>Rua Santa Cruz, 537</Text>
            <Text style={styles.studioInfoAddress}>Diadema – SP</Text>
          </View>
          <Ionicons name="arrow-up-forward-outline" size={17} color={colors.mocha}/>
        </TouchableOpacity>
      </View>
      {!isAdmin && Platform.OS === 'web' && !installed && <View style={styles.studioInfoCard}>
        <TouchableOpacity style={styles.studioInfoRow} accessibilityRole="button" onPress={install} accessibilityState={{expanded:installHelp}}>
          <View style={styles.studioInfoRowIcon}><Ionicons name="phone-portrait-outline" size={21} color={colors.mocha}/></View>
          <View style={styles.studioInfoRowText}><Text style={styles.studioInfoLabel}>TR Beauty na sua tela inicial</Text><Text style={styles.studioInfoValue}>Acesse o studio com um toque</Text></View>
          <Ionicons name={installHelp?'chevron-up':'chevron-down'} size={17} color={colors.mocha}/>
        </TouchableOpacity>
        {installHelp && <View style={{padding:12,gap:9}}>
          <Text style={{color:colors.mocha,fontSize:13,lineHeight:20}}>iPhone: abra no Safari, toque em Compartilhar e escolha Adicionar à Tela de Início.</Text>
          <Text style={{color:colors.mocha,fontSize:13,lineHeight:20}}>Android: abra no Chrome, toque no menu ⋮ e escolha Instalar app ou Adicionar à tela inicial.</Text>
          <Text style={{color:colors.mocha,fontSize:12,lineHeight:18}}>Se abriu pelo Instagram, use a opção de abrir no navegador. É necessário acesso à internet para agendar.</Text>
        </View>}
      </View>}
      <Text style={styles.studioInfoFooter}>Atendimento com horário marcado em Diadema, SP.</Text>
      {!user&&!isAdmin&&Platform.OS==='web'&&<View style={{marginTop:14,flexDirection:'row',flexWrap:'wrap',justifyContent:'center',gap:16}}>
        {[
          ['/servicos','Conheça os procedimentos'],
          ['/sobre','Sobre o estúdio'],
          ['/contato','Contato e localização']
        ].map(([href,label])=>React.createElement('a',{key:href,href,style:{color:colors.mocha,fontSize:13,fontWeight:600,textDecoration:'underline',display:'inline-flex',alignItems:'center',minHeight:44}},label))}
      </View>}
      {!isAdmin&&Platform.OS==='web'&&React.createElement('a',{href:'/',style:{color:colors.mocha,fontSize:13,textAlign:'center',textDecoration:'underline',padding:12}},'Voltar ao site do estúdio')}
      {!!user&&!isAdmin&&<GrowthConsent/>}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ler aviso de privacidade"
        onPress={()=>setPrivacyVisible(true)} style={{alignSelf:'center',paddingVertical:14}}>
        <Text style={{color:colors.mocha,fontSize:12,fontWeight:'700',textDecorationLine:'underline'}}>
          Aviso de Privacidade
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}
