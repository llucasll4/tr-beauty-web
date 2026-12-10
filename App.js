import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from './supabase';
import {recordGrowth,endGrowthVisit} from './growthAnalytics';
import AuthScreen from './AuthScreen';
import CompletePhoneScreen from './CompletePhoneScreen';
import { normalizeBrazilMobile } from './phoneUtils';
import ClientSettings from './ClientSettings';
import PrivacyNotice from './PrivacyNotice';
import TRPointsDashboard from './TRPointsDashboard';
import PortfolioScreen from './PortfolioScreen';
import ClientAppointments from './ClientAppointments';
import ClientNotifications from './ClientNotifications';
import NailBook from './NailBook';
import BookingWizard from './BookingWizard';
import {brandColors as colors, homeColors} from './theme/tokens';
import styles from './appStyles';
import HomeScreen from './HomeScreen';
import {futureDates, initialBookableDate, buildCalendar, localDateKey, bookingWindow, STUDIO_OPENING_DATE} from './utils/calendar';
import {readBookingIntent,saveBookingIntent,clearBookingIntent,matchBookingSlot,validateBookingIntent} from './utils/bookingIntent';

import { useClientNotifications } from './hooks/useClientNotifications';
import { useAdminNotifications } from './hooks/useAdminNotifications';
import { useStudioServices } from './hooks/useStudioServices';
import { useAdminTodayStats } from './hooks/useAdminTodayStats';
import { useHomeInspirations } from './hooks/useHomeInspirations';

// Administrative screens are loaded on demand; client booking remains eager.
const AdminScreen = lazy(() => import('./AdminScreen'));
const AdminNotifications = lazy(() => import('./AdminNotifications'));
const AdminManualBooking = lazy(() => import('./AdminManualBooking'));

function ScreenLoading() {
  return <View style={styles.loadingPage} accessibilityRole="progressbar">
    <ActivityIndicator size="large" color={colors.mocha}/>
    <Text style={[styles.subtitle,{marginTop:14}]}>Carregando tela...</Text>
  </View>;
}

class ScreenLoadBoundary extends React.Component {
  state = { failed:false };
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <View style={styles.loadingPage}>
      <Text style={styles.subtitle}>Não foi possível carregar esta tela.</Text>
      <TouchableOpacity accessibilityRole="button" onPress={() => {
        if (Platform.OS==='web' && typeof window!=='undefined') window.location.reload();
        else this.props.onBack?.();
      }} style={{padding:16}}>
        <Text style={{color:colors.mocha,fontWeight:'700'}}>Tentar novamente</Text>
      </TouchableOpacity>
    </View>;
  }
}

// Cores originais importadas de uma fonte de verdade compartilhada.

function MainApp({ user, isAdmin, onLogout, onRequestAuth, initialScreen = 'Home', initialServiceId = null, initialIntent=null }) {
  const [currentScreen, setCurrentScreen] = useState(isAdmin ? 'Admin' : initialScreen);
  const [privacyVisible,setPrivacyVisible]=useState(false);
  useEffect(()=>{
    if(isAdmin){endGrowthVisit();return;}
    if(user)recordGrowth('auth_completed');
    if(!user&&currentScreen==='Home')recordGrowth('home_view');
    if(currentScreen==='Booking')recordGrowth('booking_started');
  },[user?.id,isAdmin,currentScreen]);
  useEffect(() => {
    if(isAdmin && ['Booking','Profile','Points'].includes(currentScreen)) setCurrentScreen('Admin');
  },[isAdmin,currentScreen]);
  const [homeAvatar, setHomeAvatar] = useState(null);
  const [homeName, setHomeName] = useState('');
  const [pointsInitialTab, setPointsInitialTab] = useState('ledger');
  const [pointsReturnScreen, setPointsReturnScreen] = useState('Home');
  const {
    notifications, unreadNotifications, appAlertsEnabled, setAppAlertsEnabled,
    notificationReturnScreen, setNotificationReturnScreen, notificationsLoading,
    notificationsError, notificationActionSaving, loadNotifications,
    markNotificationRead,
  } = useClientNotifications({user,isAdmin,currentScreen});
  const {
    adminNotifications, unreadAdminCount, adminNotificationLoading,
    adminNotificationError, adminNotificationBusy, loadAdminNotifications,
    markAdminNotificationRead, decideAdminNotification,
  } = useAdminNotifications({
    user, isAdmin, currentScreen, onAppointmentChanged: loadAppointments,
  });
  const displayName = (
    homeName.trim() ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    (user ? 'Cliente' : 'Visitante')
  ).trim().split(/\s+/)[0];
  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setHomeAvatar(null);
      setHomeName('');
      return () => { active = false; };
    }
    // Inicializa o avatar na Home ao entrar na conta.
    // Alterações posteriores são sincronizadas pelo ProfileScreen.
    supabase.from('profiles')
      .select('avatar_path,full_name')
      .eq('id', user.id)
      .single()
      .then(({ data, error }) => {
        if (!active || error) return;
        const path = data?.avatar_path;
        const url = path
          ? supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl + '?v=' + Date.now()
          : null;
        setHomeAvatar(url);
        setHomeName(data?.full_name || '');
      });
    return () => { active = false; };
  }, [user?.id]);
  const [bookingView, setBookingView] = useState(!user||initialScreen === 'Booking' ? 'new' : 'hub');
  const [myAppointmentsRefresh, setMyAppointmentsRefresh] = useState(0);
  const [bookingStartStep,setBookingStartStep] = useState(initialServiceId && initialScreen === 'Booking' ? 2 : 1);
  const [adminSection, setAdminSection] = useState('agenda');
  const [showAdminBookingModal, setShowAdminBookingModal] = useState(false);
  const [adminCalendarRefresh, setAdminCalendarRefresh] = useState(0);
  const [adminQuickOpen, setAdminQuickOpen] = useState(false);
  const {adminTodayStats,adminStatsError,adminStatsLoading,loadAdminTodayStats} =
    useAdminTodayStats({user,isAdmin,currentScreen,adminSection});

  function goToAdminSection(section) {
    setAdminQuickOpen(false);
    setAdminSection(section);
    setCurrentScreen('Admin');
  }

  const [selectedServiceId, setSelectedServiceId] = useState(initialServiceId);
  const restoreIntent=useRef(initialIntent);
  const [selectedDate, setSelectedDate] = useState(()=>initialIntent?.date||initialBookableDate());
  const [calendarMonth, setCalendarMonth] = useState(() => (initialIntent?.date||initialBookableDate()).slice(0, 7));
  const [selectedTime, setSelectedTime] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotRefresh,setSlotRefresh]=useState(0);
  const [bookingError, setBookingError] = useState('');
  const [bookingSuccess, setBookingSuccess] = useState('');
  const [bookingSaving, setBookingSaving] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [pointsBalance, setPointsBalance] = useState(0);
  const [pointsEnabled, setPointsEnabled] = useState(false);
  const [pointsLoading, setPointsLoading] = useState(false);
  const [pointsError, setPointsError] = useState('');
  const [appointments, setAppointments] = useState([]);
  const [appointmentsLoading, setAppointmentsLoading] = useState(false);
  const [appointmentsError, setAppointmentsError] = useState('');
  const [statusSavingId, setStatusSavingId] = useState(null);
  const [openWeekdays, setOpenWeekdays] = useState(null);
  useEffect(() => {
    let active = true;
    if (!user?.id) { setOpenWeekdays(null); return () => { active = false; }; }
    // O calendário reflete os dias habilitados no Supabase (não um conjunto fixo).
    supabase.from('business_hours').select('weekday').eq('enabled', true)
      .then(({data,error}) => {
        if(!active) return;
        // Em caso de falha, a RPC ainda valida o expediente ao escolher o dia.
        if(!error) setOpenWeekdays(new Set((data || []).map(row => Number(row.weekday))));
      });
    return () => { active = false; };
  }, [user?.id]);
  const {
    services, servicesLoading, serviceError, activeServices,
    savingService, editingId, showServiceForm, serviceForm, setServiceForm,
    loadServices, beginNewService, beginEditService, closeServiceForm,
    saveService, toggleService,
  } = useStudioServices({isAdmin});
  const {homeInspirations,homeInspirationsLoading,homeInspirationsError} =
    useHomeInspirations({currentScreen,isAdmin});

  async function reloadPoints() {
    if (!user) return;
    setPointsLoading(true);
    setPointsError('');
    try {
      const {data,error} = await supabase.rpc('get_my_loyalty');
      if (error) throw error;
      setPointsBalance(Math.max(0,Number(data?.balance||0)));
      setPointsEnabled(!!data?.enabled);
    } catch(err) {
      setPointsEnabled(false);
      setPointsError('Não foi possível verificar seu saldo: '+err.message);
    } finally { setPointsLoading(false); }
  }
  useEffect(() => {
    if (user && currentScreen==='Booking' && bookingView==='new') reloadPoints();
  },[user?.id,currentScreen,bookingView]);

  const money = (value) => Number(value).toLocaleString('pt-BR', {
    style: 'currency', currency: 'BRL',
  });

  const dates = futureDates();
  const allowedDateKeys = new Set(dates.map(date => date.key));
  const calendarCells = buildCalendar(calendarMonth, allowedDateKeys, openWeekdays);
  useEffect(() => {
    const {first,last}=bookingWindow();
    if(selectedDate<first||selectedDate>last){const next=initialBookableDate();setSelectedDate(next);setCalendarMonth(next.slice(0,7));setSelectedTime(null);return;}
    if (!openWeekdays || !openWeekdays.size) return;
    const chosenWeekday = new Date(selectedDate + 'T12:00:00Z').getUTCDay();
    if (!openWeekdays.has(chosenWeekday)) {
      const nextDay = futureDates().find(({key}) =>
        openWeekdays.has(new Date(key + 'T12:00:00Z').getUTCDay()));
      if (nextDay) {
        setSelectedDate(nextDay.key);
        setCalendarMonth(nextDay.key.slice(0, 7));
      }
    }
  }, [openWeekdays, selectedDate, dates[0]?.key, dates[dates.length-1]?.key]);
  const firstCalendarMonth = (dates[0]?.key||STUDIO_OPENING_DATE).slice(0, 7);
  const lastCalendarMonth = (dates[dates.length - 1]?.key||STUDIO_OPENING_DATE).slice(0, 7);
  const chosenService = activeServices.find(s => s.id === selectedServiceId);

  useEffect(() => {
    if (servicesLoading||serviceError)return;
    if (!selectedServiceId || !activeServices.some(s => s.id === selectedServiceId)) {
      if(restoreIntent.current){restoreIntent.current=null;clearBookingIntent();setBookingStartStep(1);setBookingView('hub');}
      setSelectedServiceId(activeServices[0]?.id || null);
    }
  }, [services, selectedServiceId,servicesLoading,serviceError]);

  useEffect(() => {
    let cancelled = false;
    setSelectedTime(null);
    setSlots([]);
    setBookingError('');
    // Do not query booking availability on Home, Profile or Admin.
    setSlotsLoading(false);
    if (isAdmin || currentScreen !== 'Booking' || bookingView !== 'new' || !selectedServiceId || !selectedDate || selectedDate < STUDIO_OPENING_DATE || !futureDates().some(d=>d.key===selectedDate) || servicesLoading || !chosenService) return;
    setSlotsLoading(true);
    const controller=new AbortController();
    // Guests use only the bounded public RPC. Debounce rapid date changes.
    const timer=setTimeout(()=>{
    supabase.rpc(user?'available_slots':'public_available_slots', { p_service_id: selectedServiceId, p_date: selectedDate }).abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) throw error;
        setSlots(data || []);
        recordGrowth('availability_view');
        if(restoreIntent.current){
          const restored=matchBookingSlot(restoreIntent.current,data,selectedServiceId,selectedDate);
          if(user||!restored){restoreIntent.current=null;clearBookingIntent();}
          if(restored)setSelectedTime(restored);
          else setBookingError('O horário escolhido não está mais disponível. Escolha outro para continuar.');
        }
      })
      .catch(err => { if (!cancelled) setBookingError(err.code==='54000'?'Muitas consultas agora. Tente novamente em instantes.':'Não conseguimos consultar os horários agora. Escolha outra data ou tente novamente.'); })
      .finally(() => { if (!cancelled) setSlotsLoading(false); });
    },user?0:250);
    return () => { cancelled = true; clearTimeout(timer);controller.abort(); };
  }, [user?.id, isAdmin, currentScreen, bookingView, selectedServiceId, selectedDate, bookingSuccess, myAppointmentsRefresh,servicesLoading,chosenService?.id,slotRefresh]);

  // Rebooking and rewards enter the existing wizard, never submit a reservation.
  function startKnownService(serviceId,method='cash') {
    if(isAdmin)return;
    restoreIntent.current=null;clearBookingIntent();
    const active=activeServices.find(service=>service.id===serviceId);
    if(active)recordGrowth('service_selected');
    const date=initialBookableDate();
    setSelectedDate(date);setCalendarMonth(date.slice(0,7));
    setSelectedServiceId(active?.id||null);setSelectedTime(null);setSlots([]);
    setBookingSuccess('');setBookingError('');
    setPaymentMethod(method==='points'&&active?'points':'cash');
    setBookingStartStep(active?2:1);setBookingView('new');setCurrentScreen('Booking');
  }

  async function confirmBooking() {
    if (!user) return false;
    if (!selectedServiceId || !selectedTime || bookingSaving) return false;
    if(localDateKey(new Date(selectedTime))<STUDIO_OPENING_DATE){setBookingError('Atendimentos disponíveis a partir de 01/01/2027.');return false;}
    if (paymentMethod==='points' &&
        (!pointsEnabled || pointsLoading || !Number.isInteger(chosenService?.redeem_points) ||
         pointsBalance < chosenService.redeem_points)) {
      setBookingError('O resgate não está disponível ou seu saldo de pontos é insuficiente.');
      return false;
    }
    setBookingSaving(true);
    setBookingError('');
    setBookingSuccess('');
    try {
      const withPoints=paymentMethod==='points';
      const { data, error } = await supabase.rpc(
        withPoints ? 'book_appointment_with_points' : 'book_appointment', {
          p_service_id: selectedServiceId, p_starts_at: selectedTime,
        });
      if (error) throw error;
      if (!data) throw new Error('O servidor não retornou a identificação da reserva. Consulte seus agendamentos antes de tentar novamente.');
      recordGrowth('booking_submitted');
      // Pedido recebido: não confundir envio com confirmação do estúdio.
      setBookingSuccess('');
      setSelectedTime(null);
      setPaymentMethod('cash');
      setMyAppointmentsRefresh(value => value + 1);
      if (isAdmin) await loadAppointments();
      return true;
    } catch (err) {
      const leadExpired=/45 minutos de antecedência/i.test(err.message||'');
      setBookingError(leadExpired ? 'Horário indisponível: agende com pelo menos 45 minutos de antecedência. Escolha outro horário.' : err.code === '23P01' || /horário (indisponível|acabou de ser reservado)/i.test(err.message || '')
        ? 'Esse horário acabou de ficar indisponível. Escolha outro para continuar.'
        : 'Não conseguimos confirmar o envio. Confira suas reservas antes de tentar novamente.');
      // Outro atendimento pode ter preenchido a lacuna desde a seleção.
      // Reconsulta a disponibilidade sem apagar a mensagem mostrada à cliente.
      if (leadExpired || err.code === '23P01' ||
          /horário (indisponível|acabou de ser reservado)/i.test(err.message || '')) {
        setSelectedTime(null);
        supabase.rpc('available_slots', { p_service_id: selectedServiceId, p_date: selectedDate })
          .then(({data,error}) => { if (!error) setSlots(data || []); });
      }
      if (paymentMethod==='points') reloadPoints();
      setBookingSuccess('');
      return false;
    } finally { setBookingSaving(false); }
  }

  async function loadAppointments() {
    if (!isAdmin) return;
    setAppointmentsLoading(true);
    setAppointmentsError('');
    try {
      const { data, error } = await supabase.from('appointments')
        .select('id,client_id,starts_at,ends_at,status,price_at_booking,services(name),profiles(full_name)')
        .gte('starts_at', new Date(Date.now() - 86400000).toISOString())
        .order('starts_at', { ascending: true }).limit(150);
      if (error) throw error;
      setAppointments(data || []);
    } catch (err) {
      setAppointmentsError('Não foi possível carregar a agenda: ' + err.message);
    } finally { setAppointmentsLoading(false); }
  }
  useEffect(() => { if (isAdmin) loadAppointments(); }, [isAdmin]);

  async function changeAppointmentStatus(item, nextStatus) {
    if (!isAdmin || statusSavingId) return;
    setStatusSavingId(item.id);
    setAppointmentsError('');
    const { error } = await supabase.from('appointments').update({ status: nextStatus }).eq('id', item.id);
    if (error) setAppointmentsError('Falha ao atualizar: ' + error.message);
    else await loadAppointments();
    setStatusSavingId(null);
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.mainContent}>
        <ScreenLoadBoundary key={currentScreen} onBack={()=>setCurrentScreen('Home')}>
        <Suspense fallback={<ScreenLoading/>}>
        {currentScreen === 'Home' && <HomeScreen
          user={user} isAdmin={isAdmin} homeAvatar={homeAvatar}
          displayName={displayName} appAlertsEnabled={appAlertsEnabled}
          unreadAdminCount={unreadAdminCount} unreadNotifications={unreadNotifications}
          myAppointmentsRefresh={myAppointmentsRefresh}
          activeServices={activeServices} servicesLoading={servicesLoading}
          serviceError={serviceError} homeInspirations={homeInspirations}
          homeInspirationsLoading={homeInspirationsLoading}
          homeInspirationsError={homeInspirationsError}
          onLogout={onLogout} onRequestAuth={onRequestAuth}
          setCurrentScreen={setCurrentScreen} setAdminSection={setAdminSection}
          setNotificationReturnScreen={setNotificationReturnScreen}
          setBookingView={setBookingView} setBookingSuccess={setBookingSuccess}
          setPointsInitialTab={setPointsInitialTab}
          setPointsReturnScreen={setPointsReturnScreen}
          setShowAdminBookingModal={setShowAdminBookingModal}
          setSelectedServiceId={setSelectedServiceId} setSelectedTime={setSelectedTime}
          setPaymentMethod={setPaymentMethod} setBookingStartStep={setBookingStartStep}
          onStartKnownService={startKnownService} setPrivacyVisible={setPrivacyVisible} money={money}
        />}
        {currentScreen === 'Booking' && !isAdmin && (user && bookingView !== 'new' ? (
          <ClientAppointments userId={user.id} activeServices={activeServices} onRepeat={startKnownService}
            onWaitlistBook={(serviceId,date)=>{setBookingSuccess('');setBookingError('');setSelectedServiceId(serviceId);setSelectedDate(date);setCalendarMonth(date.slice(0,7));setSelectedTime(null);setPaymentMethod('cash');setBookingStartStep(2);setBookingView('new');}}
            onRescheduled={() => setMyAppointmentsRefresh(v => v + 1)}
            refreshSignal={myAppointmentsRefresh}
            notice={bookingSuccess}
            onNewBooking={() => { setBookingSuccess('');setBookingStartStep(1);setPaymentMethod('cash');setBookingView('new'); }}/>
        ) : (
          <BookingWizard
            user={user}
            services={services}
            servicesLoading={servicesLoading}
            serviceError={serviceError}
            selectedServiceId={selectedServiceId}
            setSelectedServiceId={setSelectedServiceId}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            selectedTime={selectedTime}
            setSelectedTime={setSelectedTime}
            slots={slots}
            slotsLoading={slotsLoading}
            error={bookingError}
            onClearError={() => setBookingError('')}
            onRetrySlots={()=>setSlotRefresh(v=>v+1)}
            paymentMethod={paymentMethod}
            setPaymentMethod={setPaymentMethod}
            pointsBalance={pointsBalance}
            pointsEnabled={pointsEnabled}
            pointsLoading={pointsLoading}
            pointsError={pointsError}
            calendarMonth={calendarMonth}
            setCalendarMonth={setCalendarMonth}
            calendarCells={calendarCells}
            firstCalendarMonth={firstCalendarMonth}
            lastCalendarMonth={lastCalendarMonth}
            saving={bookingSaving}
            initialStep={bookingStartStep}
            onConfirm={confirmBooking}
            onExit={() => {restoreIntent.current=null;clearBookingIntent();if(user)setBookingView('hub');else setCurrentScreen('Home');}}
            onHome={() => {setBookingView('hub');setCurrentScreen('Home');}}
            onReservations={() => {setBookingView('hub');setCurrentScreen('Booking');}}
            onRequireAuth={(serviceId,date,startsAt)=>onRequestAuth('Booking',serviceId,{serviceId,date,startsAt,createdAt:Date.now()})}
          />
        ))}
        {currentScreen === 'Portfolio' && <PortfolioScreen services={activeServices} userId={user?.id} onRequireAuth={()=>onRequestAuth('Portfolio')}
          onBook={serviceId => {
            if (serviceId) {startKnownService(serviceId);return;}
            setSelectedServiceId(serviceId || activeServices[0]?.id || null);
            setSelectedTime(null); setPaymentMethod('cash'); setBookingSuccess('');
            setBookingStartStep(serviceId ? 2 : 1); setBookingView('new'); setCurrentScreen('Booking');
          }} />}
        {currentScreen === 'Notifications' && user && isAdmin && <AdminNotifications
          items={adminNotifications}
          unreadCount={unreadAdminCount}
          loading={adminNotificationLoading}
          error={adminNotificationError}
          busyId={adminNotificationBusy}
          onBack={() => setCurrentScreen('Admin')}
          onRefresh={loadAdminNotifications}
          onMarkRead={markAdminNotificationRead}
          onMarkAll={() => markAdminNotificationRead()}
          onDecide={decideAdminNotification}
        />}
        {currentScreen === 'Notifications' && user && !isAdmin && <ClientNotifications
          items={notifications}
          unreadCount={unreadNotifications}
          loading={notificationsLoading}
          error={notificationsError}
          updating={notificationActionSaving}
          onBack={() => setCurrentScreen(isAdmin ? 'Home' : notificationReturnScreen)}
          onRefresh={loadNotifications}
          onMarkRead={(id) => markNotificationRead(id)}
          onMarkAll={() => markNotificationRead()}
          onOpenBookings={() => {
            if (isAdmin) { setAdminSection('agenda'); setCurrentScreen('Admin'); }
            else { setBookingView('hub'); setCurrentScreen('Booking'); }
          }}
        />}
        {currentScreen === 'Points' && user && !isAdmin && <TRPointsDashboard
          userId={user.id} initialTab={pointsInitialTab}
          onBack={() => setCurrentScreen(pointsReturnScreen)}
          onRedeem={() => { setBookingStartStep(1);setPaymentMethod('points');setBookingView('new');setBookingSuccess('');setCurrentScreen('Booking'); }}/>}
        {currentScreen === 'NailBook' && user && !isAdmin && <NailBook
          clientId={user.id}
          onBack={() => setCurrentScreen('Home')}
          onRepeat={serviceId=>startKnownService(serviceId)}
        />}
        {currentScreen === 'Profile' && user && !isAdmin && <ClientSettings
          user={user}
          onLogout={onLogout}
          onAvatarChange={setHomeAvatar}
          onNameChange={setHomeName}
          onBack={() => setCurrentScreen('Home')}
          onAppAlertsChange={setAppAlertsEnabled}
          onOpenNotifications={() => {
            setNotificationReturnScreen('Profile');
            setCurrentScreen('Notifications');
          }}
          onOpenHistory={() => {
            setPointsInitialTab('services');
            setPointsReturnScreen('Profile');
            setCurrentScreen('Points');
          }}
          onOpenRules={() => {
            setPointsInitialTab('vip');
            setPointsReturnScreen('Profile');
            setCurrentScreen('Points');
          }}
        />}
        {currentScreen === 'Admin' && isAdmin && <AdminScreen
          adminSection={adminSection} setAdminSection={setAdminSection}
          goToAdminSection={goToAdminSection} user={user} onLogout={onLogout}
          setHomeAvatar={setHomeAvatar} setHomeName={setHomeName}
          unreadAdminCount={unreadAdminCount} setAdminQuickOpen={setAdminQuickOpen}
          setCurrentScreen={setCurrentScreen}
          loadAdminTodayStats={loadAdminTodayStats}
          adminStatsLoading={adminStatsLoading} adminTodayStats={adminTodayStats}
          adminStatsError={adminStatsError} adminCalendarRefresh={adminCalendarRefresh}
          services={services} loadServices={loadServices}
          servicesLoading={servicesLoading} serviceError={serviceError}
          showServiceForm={showServiceForm} beginNewService={beginNewService}
          beginEditService={beginEditService} toggleService={toggleService}
          money={money} saveService={saveService}
          closeServiceForm={closeServiceForm} savingService={savingService}
          editingId={editingId} serviceForm={serviceForm}
          setServiceForm={setServiceForm}
        />}
        {currentScreen === 'Admin' && isAdmin &&
          !['perfil','nailbook'].includes(adminSection) &&
          <View style={styles.adminQuickOverlay} pointerEvents="box-none">
            {adminQuickOpen && <View style={styles.adminQuickMenu}>
              {[
                ['manual','calendar-outline','Agendar cliente'],
                ['bloqueios','lock-closed-outline','Bloquear dias e horários'],
                ['servicos','add-circle-outline','Adicionar novo serviço'],
              ].map(([section,icon,label]) =>
                <TouchableOpacity key={label} accessibilityRole="button"
                  accessibilityLabel={label} style={styles.adminQuickItem}
                  onPress={() => {
                    setAdminQuickOpen(false);
                    if(section==='manual') {
                      setShowAdminBookingModal(true);
                    } else {
                      goToAdminSection(section);
                      if(section==='servicos')beginNewService();
                    }
                  }}>
                  <Ionicons name={icon} color={colors.mocha} size={21}/>
                  <Text style={styles.adminQuickLabel}>{label}</Text>
                </TouchableOpacity>)}
            </View>}
            <TouchableOpacity accessibilityRole="button"
              accessibilityLabel={adminQuickOpen ? 'Fechar ações rápidas' : 'Abrir ações rápidas'}
              accessibilityState={{expanded:adminQuickOpen}}
              style={styles.adminFab}
              onPress={() => setAdminQuickOpen(value=>!value)}>
              <Ionicons name={adminQuickOpen?'close':'add'} color={colors.white} size={32}/>
            </TouchableOpacity>
          </View>}
        </Suspense>
        </ScreenLoadBoundary>
      </View>

      {isAdmin && showAdminBookingModal && <ScreenLoadBoundary onBack={()=>setShowAdminBookingModal(false)}><Suspense fallback={<ScreenLoading/>}><AdminManualBooking
        visible
        services={services}
        onClose={() => setShowAdminBookingModal(false)}
        onBooked={() => {
          setAdminCalendarRefresh(value => value + 1);
          loadAdminTodayStats();
        }}
        onShowAgenda={() => {
          goToAdminSection('agenda');
          setAdminCalendarRefresh(value => value + 1);
        }}
      /></Suspense></ScreenLoadBoundary>}

      <PrivacyNotice visible={privacyVisible} onClose={()=>setPrivacyVisible(false)}/>

      <View style={styles.bottomNav}>
        <TouchableOpacity style={styles.navItem} accessibilityRole="button"
          accessibilityLabel="Início" accessibilityState={{selected:currentScreen==='Home'}}
          aria-current={currentScreen==='Home' ? 'page' : undefined}
          onPress={() => setCurrentScreen('Home')}>
          <Ionicons name={currentScreen === 'Home' ? 'home' : 'home-outline'} size={24} color={currentScreen === 'Home' ? homeColors.brown : colors.muted} />
          <Text style={[styles.navText, currentScreen === 'Home' && styles.navTextActive]}>Início</Text>
        </TouchableOpacity>
        {!isAdmin && <TouchableOpacity style={styles.navItem}
          accessibilityRole="button" accessibilityLabel={user ? 'Reservas' : 'Agendar'}
          accessibilityState={{selected:currentScreen==='Booking'}}
          aria-current={currentScreen==='Booking' ? 'page' : undefined}
          onPress={() => { setBookingView(user?'hub':'new'); if(!user)setBookingStartStep(1);setBookingSuccess('');setCurrentScreen('Booking'); }}>
          <Ionicons name={currentScreen === 'Booking' ? 'calendar' : 'calendar-outline'} size={24} color={currentScreen === 'Booking' ? homeColors.brown : colors.muted} />
          <Text style={[styles.navText, currentScreen === 'Booking' && styles.navTextActive]}>{user ? 'Reservas' : 'Agendar'}</Text>
        </TouchableOpacity>}
        <TouchableOpacity style={styles.navItem} accessibilityRole="button"
          accessibilityLabel="Galeria" accessibilityState={{selected:currentScreen==='Portfolio'}}
          aria-current={currentScreen==='Portfolio' ? 'page' : undefined}
          onPress={() => setCurrentScreen('Portfolio')}>
          <Ionicons name={currentScreen === 'Portfolio' ? 'image' : 'image-outline'} size={24} color={currentScreen === 'Portfolio' ? homeColors.brown : colors.muted} />
          <Text style={[styles.navText, currentScreen === 'Portfolio' && styles.navTextActive]}>Galeria</Text>
        </TouchableOpacity>
        {!isAdmin && <TouchableOpacity style={styles.navItem} accessibilityRole="button"
          accessibilityLabel={user ? 'Perfil' : 'Entrar'}
          accessibilityState={{selected:currentScreen==='Profile'}}
          aria-current={currentScreen==='Profile' ? 'page' : undefined}
          onPress={() => user ? setCurrentScreen('Profile') : onRequestAuth('Profile')}>
          <Ionicons name={currentScreen === 'Profile' ? 'person' : 'person-outline'} size={24} color={currentScreen === 'Profile' ? homeColors.brown : colors.muted}/>
          <Text style={[styles.navText,currentScreen === 'Profile' && styles.navTextActive]}>{user ? 'Perfil' : 'Entrar'}</Text>
        </TouchableOpacity>}
        {isAdmin && (
          <TouchableOpacity style={styles.navItem} accessibilityRole="button"
            accessibilityLabel="Admin" accessibilityState={{selected:currentScreen==='Admin'}}
            aria-current={currentScreen==='Admin' ? 'page' : undefined}
            onPress={() => setCurrentScreen('Admin')}>
            <Ionicons name={currentScreen === 'Admin' ? 'settings' : 'settings-outline'} size={24} color={currentScreen === 'Admin' ? homeColors.brown : colors.muted} />
            <Text style={[styles.navText, currentScreen === 'Admin' && styles.navTextActive]}>Admin</Text>
          </TouchableOpacity>
        )}
      </View>

    </SafeAreaView>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [needsPhone, setNeedsPhone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [authVisible, setAuthVisible] = useState(false);
  const [intent,setIntent]=useState(readBookingIntent);
  const [returnScreen, setReturnScreen] = useState(() => {
    if(readBookingIntent())return 'Booking';
    try {
      if(Platform.OS==='web'){
        const params=new URLSearchParams(window.location.search);
        if(params.get('agendar')==='1')return 'Booking';
        if(params.get('galeria')==='1'||params.has('inspiration'))return 'Portfolio';
      }
    }
    catch {}
    return 'Home';
  });
  const [returnServiceId, setReturnServiceId] = useState(()=>readBookingIntent()?.serviceId||null);

  useEffect(() => {
    let active = true;

    async function applySession(session) {
      if (!active) return;
      if (!session?.user) {
        setUser(null);
        setIsAdmin(false);
        setNeedsPhone(false);
        setLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('role,phone')
          .eq('id', session.user.id)
          .single();
        if (error) throw error;
        if (active) {
          setIsAdmin(data.role === 'admin');
          setNeedsPhone(data.role !== 'admin' && !normalizeBrazilMobile(data.phone));
          setUser(session.user);
          setErrorMessage('');
        }
      } catch (error) {
        if (active) {
          setUser(null);
          setIsAdmin(false);
          setNeedsPhone(false);
          setErrorMessage('Não conseguimos carregar seu perfil. Tente novamente em instantes.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (error) throw error;
        return applySession(data.session);
      })
      .catch(() => {
        if (active) {
          setLoading(false);
          setErrorMessage('Não foi possível verificar sua sessão.');
        }
      });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      // Consultas ao banco ocorrem fora do callback de autenticação.
      setTimeout(() => {
        if (active) applySession(session);
      }, 0);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  function requestAuth(screen = 'Home', serviceId = null,bookingIntent=null) {
    if(bookingIntent){setIntent(saveBookingIntent(bookingIntent));}else{clearBookingIntent();setIntent(null);}
    if(screen==='Booking'&&serviceId){
      recordGrowth('booking_started');
      recordGrowth('service_selected');
      recordGrowth('auth_started');
    }
    setReturnScreen(screen);
    setReturnServiceId(serviceId);
    setAuthVisible(true);
  }

  async function handleLogout() {
    const { error } = await supabase.auth.signOut();
    if (error) Alert.alert('Erro', 'Não foi possível sair da conta. Tente novamente.');
    else { endGrowthVisit();clearBookingIntent();setIntent(null); setAuthVisible(false); setReturnScreen('Home'); setReturnServiceId(null); }
  }

  if (loading) {
    return (
      <View style={styles.loadingPage}>
        <ActivityIndicator size="large" color={colors.mocha} />
        <Text style={[styles.subtitle, { marginTop: 14 }]}>Carregando TR Beauty Concept...</Text>
      </View>
    );
  }

  if (passwordRecovery) return <AuthScreen recovery onRecoveryDone={() => setPasswordRecovery(false)} />;

  if (!user && authVisible) {
    return <AuthScreen onBack={() => setAuthVisible(false)} />;
  }

  if (user && needsPhone && !isAdmin) {
    return <CompletePhoneScreen user={user}
      onSaved={() => setNeedsPhone(false)} onLogout={handleLogout}/>;
  }

  return <MainApp key={user?.id || 'guest'}
    user={user} isAdmin={isAdmin} onLogout={handleLogout} onRequestAuth={requestAuth}
    initialScreen={returnScreen}
    initialServiceId={returnServiceId} initialIntent={isAdmin?null:validateBookingIntent(intent)}/>;
}
