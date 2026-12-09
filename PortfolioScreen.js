import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, Modal, Platform, ScrollView, Share, StyleSheet, Text,
  TextInput, TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from './supabase';
import {studioPortrait} from './studioPortrait';
import PortfolioImage, { optimizePortfolioFile } from './PortfolioImage';
import {portfolioImageUrls,createImageVariants} from './portfolioImageVariants';
import {portfolioFiles,hasVariants} from './utils/portfolioVariants';

const C = {
  bg: '#FDFBF7', white: '#FFFFFF', ink: '#2C2C2C', muted: '#756B65',
  mocha: '#7A655B', border: '#E6DDD5', soft: '#F2ECE6',
  error: '#A52936', success: '#276749',
};
const BUCKET = 'portfolio';
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const CACHE_MS=30000;
let publicCache=null;
let publicRequest=null;
const PAGE_SIZE=6;
const PHOTO_COLUMNS='id,title,caption,image_path,extra_image_paths,like_count,service_id,sort_order,created_at,image_variants';
async function getPublicPosts(force=false){
  if(!force&&publicCache&&Date.now()-publicCache.at<CACHE_MS)return publicCache.photos;
  if(publicRequest)return publicRequest;
  publicRequest=(async()=>{
    const {data,error}=await supabase.from('portfolio_photos').select(PHOTO_COLUMNS).order('created_at',{ascending:false}).order('id',{ascending:true}).limit(250);
    if(error)throw error;
    const photos=data||[];publicCache={at:Date.now(),photos};return photos;
  })();
  try{return await publicRequest;}finally{publicRequest=null;}
}
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const inputType = 'image/jpeg,image/png,image/webp';
const getUrl = (path) => supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
const fileExt = (type) => type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
const pathsOf = photo => [photo.image_path, ...(Array.isArray(photo.extra_image_paths) ? photo.extra_image_paths : [])].filter(Boolean);
const blank = () => ({ title: '', caption: '', service_id: '' });

export default function PortfolioScreen({ adminMode = false, services = [], onBook, userId, onRequireAuth }) {
  const { width } = useWindowDimensions();
  const [photos, setPhotos] = useState(()=>!adminMode&&publicCache?publicCache.photos:[]);
  const [loading, setLoading] = useState(()=>adminMode||!publicCache);
  const mounted=useRef(true);
  const [busy, setBusy] = useState(false);
  const optimizing=useRef(false);
  const [optimizationStatus,setOptimizationStatus]=useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(null);
  const [formVisible, setFormVisible] = useState(false);
  const [form, setForm] = useState(blank());
  const [chosenFiles, setChosenFiles] = useState([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const load = useCallback(async (force=false) => {
    if(adminMode||!publicCache)setLoading(true);
    setError('');
    try {
      let rows;
      if(adminMode){
        const {data,error:e}=await supabase.from('portfolio_photos').select(PHOTO_COLUMNS).order('sort_order',{ascending:true}).order('created_at',{ascending:false}).limit(250);
        if(e)throw e;rows=data||[];
      }else rows=await getPublicPosts(force===true);
      if(mounted.current)setPhotos(rows);
    }catch{
      if(mounted.current)setError('Não conseguimos carregar a galeria. Tente novamente.');
    }finally{if(mounted.current)setLoading(false);}
  },[adminMode]);
  useEffect(()=>{mounted.current=true;load();return()=>{mounted.current=false;};},[load]);
  const refresh=useCallback(()=>load(true),[load]);

  const serviceOptions = useMemo(() => (services || [])
    .filter(s => s && s.id && s.name)
    .map(s => ({ id: s.id, name: s.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), [services]);

  const availableFilters = useMemo(() => {
    const used = new Set(photos.map(p => p.service_id).filter(Boolean));
    const items = [{ id: 'all', label: 'Todos' }];
    for (const s of serviceOptions) {
      if (used.has(s.id)) items.push({ id: s.id, label: s.name });
    }
    if (photos.some(p => !p.service_id || !serviceOptions.some(s => s.id === p.service_id))) {
      items.push({ id: 'other', label: 'Outros' });
    }
    return items;
  }, [photos, serviceOptions]);

  const visiblePhotos = useMemo(() => photos.filter(p =>
    filter === 'all' || (filter === 'other'
      ? !p.service_id || !serviceOptions.some(s => s.id === p.service_id)
      : p.service_id === filter)
  ), [photos, filter, serviceOptions]);

  const serviceName = (id) => serviceOptions.find(s => s.id === id)?.name || 'Outros';
  const wide = width >= 740;

  const resetForm = () => {
    setEditing(null);
    setForm(blank());
    setChosenFiles([]);
    setFileInputKey(k => k + 1);
    setFormVisible(false);
  };

  const newPhoto = () => {
    resetForm();
    setFormVisible(true);
    setConfirmDeleteId(null);
    setError('');
    setNotice('');
  };

  const startEdit = (photo) => {
    setEditing(photo);
    setForm({
      title: photo.title || '',
      caption: photo.caption || '',
      service_id: photo.service_id || '',
    });
    setChosenFiles([]);
    setFileInputKey(k => k + 1);
    setFormVisible(true);
    setConfirmDeleteId(null);
    setError('');
    setNotice('');
  };

  const selectFile = (event) => {
    const files = Array.from(event?.target?.files || []);
    if (!files.length) return;
    if (files.length > 6 || files.some(file=>!TYPES.includes(file.type)||file.size>MAX_FILE_BYTES||file.size<=0)) {
      setError('Selecione até 6 fotos JPG, PNG ou WEBP, de até 5 MB cada.');
      setChosenFiles([]);
      return;
    }
    setError('');
    setChosenFiles(files);
  };

  async function save() {
    if (!adminMode || busy) return;
    const title = form.title.trim();
    const caption = form.caption.trim();
    if (!title || title.length > 100 || caption.length > 500) {
      setError('Informe um título de até 100 caracteres e uma descrição de até 500.');
      return;
    }
    if (!editing && !chosenFiles.length) {
      setError('Selecione uma imagem antes de publicar.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    const uploadedPaths = [];
    let saved = false;
    try {
      const payload = {
        title,
        caption: caption || null,
        service_id: form.service_id || null,
      };
      if (chosenFiles.length) {
        const masters=[];
        const variants={};
        for (const file of chosenFiles) {
          if (!TYPES.includes(file.type) || file.size > MAX_FILE_BYTES || file.size <= 0) throw new Error('A imagem selecionada não é válida.');
          const path = 'works/' + Date.now() + '-' + Math.random().toString(36).slice(2, 14) + '.' + fileExt(file.type);
          const optimized=await optimizePortfolioFile(file);
          const uploadPath=path.replace(/\.[^.]+$/,'.'+fileExt(optimized.type));
          const { error: uploadError } = await supabase.storage.from(BUCKET)
            .upload(uploadPath, optimized, {contentType:optimized.type,upsert:false,cacheControl:'86400'});
          if (uploadError) throw uploadError;
          uploadedPaths.push(uploadPath);
          masters.push(uploadPath);
          // Existing optimized master is preserved. Optional variants never block publishing.
          const partial=[];
          try{
            variants[uploadPath]=await createImageVariants(optimized,uploadPath,partial);
            uploadedPaths.push(...partial);
          }catch{
            if(partial.length)await supabase.storage.from(BUCKET).remove(partial).catch(()=>{});
          }
        }
        payload.image_path = masters[0];
        payload.extra_image_paths = masters.slice(1);
        payload.image_variants = variants;
      }

      if (editing) {
        const { data, error: dbError } = await supabase.from('portfolio_photos')
          .update(payload).eq('id', editing.id).select('id').maybeSingle();
        if (dbError) throw dbError;
        if (!data) throw new Error('Esta foto foi modificada. Atualize a galeria e tente novamente.');
      } else {
        const nextOrder = photos.reduce((max, p) => Math.max(max, Number(p.sort_order) || 0), -1) + 1;
        const { error: dbError } = await supabase.from('portfolio_photos')
          .insert({ ...payload, sort_order: nextOrder });
        if (dbError) throw dbError;
      }
      saved = true;

      let oldFileCleanupError = false;
      if (uploadedPaths.length && editing) {
        const { error: oldFileError } = await supabase.storage.from(BUCKET)
          .remove(portfolioFiles(editing));
        oldFileCleanupError = !!oldFileError;
      }
      setNotice(oldFileCleanupError
        ? 'Foto salva, mas não foi possível limpar o arquivo antigo do armazenamento.'
        : (editing ? 'Trabalho atualizado com sucesso.' : 'Trabalho publicado com sucesso.'));
      resetForm();
      publicCache=null;
      await load();
    } catch (e) {
      if (uploadedPaths.length && !saved) {
        await supabase.storage.from(BUCKET).remove(uploadedPaths);
      }
      setError('Não foi possível salvar: ' + (e?.message || 'erro desconhecido'));
    } finally {
      setBusy(false);
    }
  }

  // Non-destructive migration of legacy photos, restricted by the existing admin RLS.
  // Process at most six posts per click, sequentially to limit memory and bandwidth.
  async function optimizeExisting(){
    if(!adminMode||busy||optimizing.current||Platform.OS!=='web')return;
    const queue=photos.filter(photo=>!hasVariants(photo)).slice(0,6);
    if(!queue.length)return;
    optimizing.current=true;setBusy(true);setError('');setNotice('');
    let completed=0,failures=0;
    try{
      for(const photo of queue){
        if(!mounted.current)break;
        setOptimizationStatus('Otimizando '+(completed+failures+1)+' de '+queue.length+' trabalhos...');
        const uploaded=[];
        const variants={...(photo.image_variants||{})};
        let attemptedCommit=false;
        try{
          for(const original of pathsOf(photo)){
            const single={image_path:original,image_variants:variants};
            if(hasVariants(single))continue;
            const {data:file,error:downloadError}=await supabase.storage.from(BUCKET).download(original);
            if(downloadError||!file)throw downloadError||Error('Arquivo indisponível.');
            variants[original]=await createImageVariants(file,original,uploaded);
          }
          attemptedCommit=true;
          // A replacement or concurrent optimization must not overwrite newer metadata.
          const {data,error:dbError}=await supabase.from('portfolio_photos')
            .update({image_variants:variants}).eq('id',photo.id).eq('image_path',photo.image_path)
            .eq('image_variants',JSON.stringify(photo.image_variants||{})).select('id').maybeSingle();
          if(dbError)throw dbError;
          if(!data){
            attemptedCommit=false;
            throw Error('Trabalho alterado. Atualize e tente novamente.');
          }
          completed++;
        }catch{
          failures++;
          // After an ambiguous database/network response, do not delete a potentially referenced file.
          if(!attemptedCommit&&uploaded.length)await supabase.storage.from(BUCKET).remove(uploaded).catch(()=>{});
        }
      }
      publicCache=null;
      if(mounted.current){
        await load(true);
        setNotice(completed+' trabalho(s) processado(s). Originais mantidos.');
        if(failures)setError(failures+' trabalho(s) não foram otimizados. Atualize e tente novamente.');
      }
    }finally{
      optimizing.current=false;
      if(mounted.current){setOptimizationStatus('');setBusy(false);}
    }
  }

  async function remove(photo) {
    if (!adminMode || busy) return;
    if (confirmDeleteId !== photo.id) {
      setConfirmDeleteId(photo.id);
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data, error: dbError } = await supabase.from('portfolio_photos')
        .delete().eq('id', photo.id).select('id').maybeSingle();
      if (dbError) throw dbError;
      if (!data) throw new Error('A foto já não está no portfólio. Atualize a galeria.');
      const { error: fileError } = await supabase.storage.from(BUCKET)
        .remove(portfolioFiles(photo));
      setNotice(fileError
        ? 'Foto excluída da galeria, mas o arquivo não pôde ser removido do armazenamento.'
        : 'Trabalho excluído do portfólio.');
      if (editing?.id === photo.id) resetForm();
      setConfirmDeleteId(null);
      publicCache=null;
      await load();
    } catch (e) {
      setError('Falha ao excluir: ' + (e?.message || 'erro desconhecido'));
    } finally {
      setBusy(false);
    }
  }

  async function move(photo, direction) {
    if (!adminMode || busy) return;
    const index = photos.findIndex(p => p.id === photo.id);
    const other = photos[index + direction];
    if (index < 0 || !other) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const a = Number(photo.sort_order) || 0;
      const b = Number(other.sort_order) || 0;
      if (a !== b) {
        const { error: firstError } = await supabase.from('portfolio_photos')
          .update({ sort_order: b }).eq('id', photo.id);
        if (firstError) throw firstError;
        const { error: secondError } = await supabase.from('portfolio_photos')
          .update({ sort_order: a }).eq('id', other.id);
        if (secondError) throw secondError;
      } else {
        // Normaliza índices legados com a mesma posição.
        const ordered = [...photos];
        ordered.splice(index, 1);
        ordered.splice(index + direction, 0, photo);
        for (let i = 0; i < ordered.length; i++) {
          const { error: updateError } = await supabase.from('portfolio_photos')
            .update({ sort_order: i }).eq('id', ordered[i].id);
          if (updateError) throw updateError;
        }
      }
      setNotice('Ordem do portfólio atualizada.');
      publicCache=null;
      await load();
    } catch (e) {
      setError('Não foi possível alterar a ordem: ' + (e?.message || 'erro desconhecido'));
      publicCache=null;
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!adminMode) return <SocialPortfolio key={userId || 'guest'} photos={photos} loading={loading} error={error}
    refresh={refresh} services={serviceOptions} onBook={onBook} userId={userId} onRequireAuth={onRequireAuth}/>;

  const content = (
    <View style={[s.content, adminMode && s.adminContent]}>
      <View style={s.heading}>
        <View style={{ flex: 1 }}>
          <Text style={s.headingTitle}>{adminMode ? 'Gerenciar portfólio' : 'Nosso portfólio'}</Text>
          <Text style={s.headingSubtitle}>
            {adminMode
              ? 'Publique, edite e organize as fotos dos trabalhos realizados.'
              : 'Inspire-se nos trabalhos realizados pela TR Beauty Concept.'}
          </Text>
        </View>
        <TouchableOpacity onPress={load} accessibilityRole="button"
          accessibilityLabel="Atualizar portfólio" disabled={loading || busy} style={s.refresh}>
          <Ionicons name="refresh" size={20} color={C.mocha}/>
        </TouchableOpacity>
      </View>

      {adminMode && (
        <TouchableOpacity style={s.primaryButton} onPress={newPhoto} disabled={busy}>
          <Ionicons name="add-circle-outline" size={21} color={C.white}/>
          <Text style={s.primaryButtonText}>Adicionar trabalho</Text>
        </TouchableOpacity>
      )}

      {adminMode && Platform.OS==='web' && !formVisible && <View style={s.editor}>
        <Text style={s.editorTitle}>Otimização de imagens</Text>
        <Text style={s.help}>{photos.filter(hasVariants).length} de {photos.length} trabalhos preparados nesta lista. Versões leves para miniaturas, feed e ampliação. Os originais existentes são mantidos.</Text>
        {!!optimizationStatus&&<Text accessibilityLiveRegion="polite" style={s.help}>{optimizationStatus}</Text>}
        {photos.some(photo=>!hasVariants(photo))&&<TouchableOpacity accessibilityRole="button" accessibilityLabel="Otimizar fotos antigas" style={[s.outlineButton,{marginTop:10}]} disabled={busy||loading} onPress={optimizeExisting}>
          <Text style={s.outlineText}>Otimizar fotos antigas (até 6 trabalhos)</Text>
        </TouchableOpacity>}
      </View>}

      {adminMode && formVisible && (
        <View style={s.editor}>
          <Text style={s.editorTitle}>{editing ? 'Editar trabalho' : 'Novo trabalho'}</Text>
          <Text style={s.fieldLabel}>Título *</Text>
          <TextInput style={s.input} placeholder="Ex.: Unhas em gel rosé"
            maxLength={100} value={form.title}
            onChangeText={value => setForm(p => ({ ...p, title: value }))}
            editable={!busy}/>
          <Text style={s.fieldLabel}>Descrição (opcional)</Text>
          <TextInput style={[s.input, { minHeight: 88, textAlignVertical: 'top' }]}
            multiline maxLength={500} placeholder="Conte os detalhes do trabalho"
            value={form.caption}
            onChangeText={value => setForm(p => ({ ...p, caption: value }))}
            editable={!busy}/>
          <Text style={s.fieldLabel}>Serviço vinculado</Text>
          <View style={s.filterWrap}>
            {[{ id: '', name: 'Sem serviço' }, ...serviceOptions].map(opt => (
              <TouchableOpacity key={opt.id || 'none'} disabled={busy}
                onPress={() => setForm(p => ({ ...p, service_id: opt.id }))}
                style={[s.chip, form.service_id === opt.id && s.chipActive]}>
                <Text style={[s.chipText, form.service_id === opt.id && s.chipTextActive]}>
                  {opt.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={s.fieldLabel}>{editing ? 'Substituir todas as fotos (opcional)' : 'Fotos * (até 6)'}</Text>
          {Platform.OS === 'web'
            ? React.createElement('input', {
                key: fileInputKey,
                type: 'file',
                multiple: true,
                accept: inputType,
                disabled: busy,
                onChange: selectFile,
                'aria-label': 'Escolher foto do trabalho',
                style: { maxWidth: '100%', fontSize: 14, marginBottom: 12 },
              })
            : <Text style={s.help}>O envio de fotos está disponível na versão web.</Text>}
          {chosenFiles.length > 0 && <Text style={s.help}>{chosenFiles.length} foto(s) selecionada(s). A primeira será a capa.</Text>}
          <Text style={s.help}>Até 6 fotos, 5 MB cada (JPG, PNG ou WEBP). Ao editar, não selecione arquivos para manter as fotos atuais. Publique apenas fotos autorizadas.</Text>
          <View style={s.editorActions}>
            <TouchableOpacity style={[s.primaryButton, { flex: 1 }, busy && s.disabled]}
              onPress={save} disabled={busy}>
              {busy ? <ActivityIndicator color={C.white}/> :
                <Text style={s.primaryButtonText}>{editing ? 'Salvar alterações' : 'Publicar trabalho'}</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={resetForm} disabled={busy} style={s.outlineButton}>
              <Text style={s.outlineText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {!!error && <Text style={s.error}>{error}</Text>}
      {!!notice && <Text style={s.notice}>{notice}</Text>}
      {loading && <ActivityIndicator color={C.mocha} style={{ marginVertical: 30 }}/>}
      {!loading && photos.length === 0 && !error && (
        <View style={s.empty}>
          <Ionicons name="images-outline" size={42} color={C.mocha}/>
          <Text style={s.emptyTitle}>Ainda não há fotos no portfólio</Text>
          <Text style={s.emptyDetail}>
            {adminMode ? 'Clique em Adicionar trabalho para publicar a primeira foto.' :
              'Em breve, você poderá ver nossos trabalhos por aqui.'}
          </Text>
        </View>
      )}
      {!loading && photos.length > 0 && (
        <>
          <View style={s.filterWrap}>
            {availableFilters.map(opt => (
              <TouchableOpacity key={opt.id}
                style={[s.chip, filter === opt.id && s.chipActive]}
                onPress={() => setFilter(opt.id)}>
                <Text style={[s.chipText, filter === opt.id && s.chipTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {visiblePhotos.length === 0 && (
            <Text style={s.help}>Não há fotos nessa categoria.</Text>
          )}
          <View style={s.grid}>
            {visiblePhotos.map(photo => {
              const photoIndex = photos.findIndex(p => p.id === photo.id);
              const confirming = confirmDeleteId === photo.id;
              return (
                <View key={photo.id} style={[s.photoCard, { width: wide ? '31.5%' : '48%' }]}>
                  <PortfolioImage {...portfolioImageUrls(photo,'thumb')} style={s.photo} resizeMode="cover" label={photo.title}/>
                  <View style={s.photoInfo}>
                    <Text style={s.photoTitle} numberOfLines={2}>{photo.title}</Text>
                    <Text style={s.photoService}>{serviceName(photo.service_id)} · {pathsOf(photo).length} foto(s) · {Number(photo.like_count)||0} curtidas</Text>
                    {!!photo.caption && (
                      <Text style={s.photoCaption} numberOfLines={3}>{photo.caption}</Text>
                    )}
                    {adminMode && (
                      <>
                        <View style={s.actionRow}>
                          <TouchableOpacity onPress={() => startEdit(photo)} disabled={busy}
                            accessibilityLabel={'Editar ' + photo.title}>
                            <Text style={s.actionText}>Editar</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => move(photo, -1)}
                            disabled={busy || photoIndex <= 0}
                            accessibilityLabel={'Mover para cima: ' + photo.title}>
                            <Ionicons name="arrow-up-circle-outline" size={22}
                              color={photoIndex <= 0 ? '#CEC4BB' : C.mocha}/>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => move(photo, 1)}
                            disabled={busy || photoIndex >= photos.length - 1}
                            accessibilityLabel={'Mover para baixo: ' + photo.title}>
                            <Ionicons name="arrow-down-circle-outline" size={22}
                              color={photoIndex >= photos.length - 1 ? '#CEC4BB' : C.mocha}/>
                          </TouchableOpacity>
                        </View>
                        <TouchableOpacity style={s.removeButton} disabled={busy}
                          onPress={() => remove(photo)}
                          accessibilityLabel={(confirming ? 'Confirmar exclusão de ' : 'Excluir ') + photo.title}>
                          <Text style={s.removeText}>
                            {confirming ? 'Confirmar exclusão' : 'Excluir trabalho'}
                          </Text>
                        </TouchableOpacity>
                        {confirming && (
                          <TouchableOpacity onPress={() => setConfirmDeleteId(null)}>
                            <Text style={s.cancelDeletion}>Manter trabalho</Text>
                          </TouchableOpacity>
                        )}
                      </>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
          {photos.length >= 250 && (
            <Text style={s.help}>Exibindo as 250 fotos mais recentes da galeria.</Text>
          )}
        </>
      )}
    </View>
  );
  if (adminMode) return content;
  return <ScrollView style={{ flex: 1, backgroundColor: C.bg }}
    contentContainerStyle={{ flexGrow: 1 }}>{content}</ScrollView>;
}

const savedKey = userId => 'trbeauty:portfolio:saved:' + (userId || 'guest');
function readSaved(userId) {
  try {
    if (Platform.OS !== 'web') return [];
    const value = JSON.parse(window.localStorage.getItem(savedKey(userId)) || '[]');
    return Array.isArray(value) ? value.filter(id => typeof id === 'string') : [];
  } catch { return []; }
}
const normalize = value => (value || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function initialPost() {
  try { return Platform.OS === 'web' ? new URLSearchParams(window.location.search).get('inspiration') : null; }
  catch { return null; }
}
const PostImage=React.memo(function PostImage({photo,style,resizeMode='cover',eager=false,size='feed'}){
  return <PortfolioImage {...portfolioImageUrls(photo,size)} style={style} resizeMode={resizeMode} label={photo.title||'Trabalho de unhas'} eager={eager}/>;
});
function PhotoCarousel({photo,style,resizeMode='cover',onOpen,eager=false}) {
  const paths=pathsOf(photo);
  const [index,setIndex]=useState(0);
  const i=Math.min(index,Math.max(paths.length-1,0));
  useEffect(()=>setIndex(0),[photo.id]);
  const image=<PostImage photo={{...photo,image_path:paths[i]}} style={style} resizeMode={resizeMode} eager={eager} size={resizeMode==='contain'?'detail':'feed'}/>;
  return <View>
    {onOpen?<TouchableOpacity onPress={onOpen} accessibilityRole="button" accessibilityLabel={'Ampliar '+photo.title}>{image}</TouchableOpacity>:image}
    {paths.length>1&&<View style={{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:12,paddingVertical:6}}>
      <TouchableOpacity style={social.action} accessibilityRole="button" accessibilityLabel="Foto anterior" disabled={i===0} onPress={()=>setIndex(i-1)}><Ionicons name="chevron-back" color={i===0?C.border:C.mocha} size={22}/></TouchableOpacity>
      <Text style={social.muted}>{i+1} / {paths.length}</Text>
      <TouchableOpacity style={social.action} accessibilityRole="button" accessibilityLabel="Próxima foto" disabled={i===paths.length-1} onPress={()=>setIndex(i+1)}><Ionicons name="chevron-forward" color={i===paths.length-1?C.border:C.mocha} size={22}/></TouchableOpacity>
    </View>}
  </View>;
}
function SocialPortfolio({photos,loading,error,refresh,services,onBook,userId,onRequireAuth}) {
  const {width} = useWindowDimensions();
  const [mode,setMode] = useState('feed');
  const [filter,setFilter] = useState('all');
  const [filterOpen,setFilterOpen] = useState(false);
  const [search,setSearch] = useState('');
  const [saved,setSaved] = useState(() => userId?[]:readSaved(null));
  const [liked,setLiked] = useState([]);
  const [counts,setCounts] = useState({});
  const [reactionReady,setReactionReady] = useState(!userId);
  const [reactionBusy,setReactionBusy] = useState(false);
  const pending=useRef(false);
  const [sort,setSort]=useState('recent');
  const countOf=photo=>Number(counts[photo.id]??photo.like_count)||0;
  const [selected,setSelected] = useState(null);
  const [requested,setRequested] = useState(initialPost);
  const [feedback,setFeedback] = useState('');
  const [limit,setLimit] = useState(PAGE_SIZE);
  const nameOf = id => services.find(s => s.id === id)?.name || 'Nail design';
  const ordered = useMemo(() => [...photos].sort((a,b) =>
    (sort==='popular'?(Number(counts[b.id]??b.like_count)||0)-(Number(counts[a.id]??a.like_count)||0):0) ||
    (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)), [photos,sort,counts]);
  const categories = useMemo(() => services.filter(s => photos.some(p => p.service_id === s.id)), [services,photos]);
  const visible=useMemo(()=>{const term=normalize(search.trim());const names=new Map(services.map(s=>[s.id,s.name]));const favorites=new Set(saved);return ordered.filter(p=>(filter==='all'||p.service_id===filter)&&(mode!=='saved'||favorites.has(p.id))&&(!term||normalize([p.title,p.caption,names.get(p.service_id)||'Nail design'].join(' ')).includes(term)));},[ordered,filter,mode,saved,search,services]);
  useEffect(() => { setLimit(PAGE_SIZE); }, [mode,filter,search,sort]);
  useEffect(()=>{if(!loading&&!error&&filter!=='all'&&!categories.some(c=>c.id===filter))setFilter('all');},[categories,filter,loading,error]);
  useEffect(()=>{setCounts({});},[photos]);
  useEffect(() => {
    if (!requested || loading || error) return;
    const post = photos.find(p => String(p.id) === requested);
    if (post) setSelected(post);
    else setFeedback('Essa inspiração não está disponível. Explore outros trabalhos do studio.');
    setRequested(null);
  }, [requested,loading,error,photos]);
  useEffect(()=>{
    if (!userId || loading || error) return;
    let active=true;
    setReactionReady(false);
    async function loadReactions(){
      try{
        const existing=readSaved(userId).filter(id=>photos.some(p=>p.id===id));
        if(existing.length){
          const {error:e}=await supabase.from('portfolio_reactions').upsert(existing.map(id=>({user_id:userId,photo_id:id,kind:'save'})),{onConflict:'user_id,photo_id,kind',ignoreDuplicates:true});
          if(e)throw e;
        }
        if(Platform.OS==='web')try{window.localStorage.removeItem(savedKey(userId));}catch{}
        const data=[];
        for(let offset=0;offset<photos.length;offset+=50){
          const {data:batch,error:e}=await supabase.from('portfolio_reactions').select('photo_id,kind').eq('user_id',userId).in('photo_id',photos.slice(offset,offset+50).map(p=>p.id));
          if(e)throw e;
          data.push(...(batch||[]));
        }
        if(active){setSaved((data||[]).filter(r=>r.kind==='save').map(r=>r.photo_id));setLiked((data||[]).filter(r=>r.kind==='like').map(r=>r.photo_id));setReactionReady(true);}
      }catch{if(active)setFeedback('Não foi possível sincronizar seus favoritos e curtidas. Atualize o portfólio para tentar novamente.');}
    }
    if(photos.length)loadReactions();else setReactionReady(true);
    return ()=>{active=false;};
  },[userId,loading,error,photos]);
  async function toggleReaction(photo,kind){
    const id=photo.id;
    if(!userId){
      if(kind==='like'){setSelected(null);onRequireAuth?.();return;}
      const next=saved.includes(id)?saved.filter(x=>x!==id):[...saved,id];
      setSaved(next);
      try{if(Platform.OS==='web')window.localStorage.setItem(savedKey(null),JSON.stringify(next));}catch{}
      return;
    }
    if(!reactionReady||pending.current)return;
    pending.current=true;setReactionBusy(true);setFeedback('');
    const list=kind==='like'?liked:saved;
    const exists=list.includes(id);
    try{
      const query=supabase.from('portfolio_reactions');
      const {error:e}=exists?await query.delete().eq('user_id',userId).eq('photo_id',id).eq('kind',kind):await query.upsert({user_id:userId,photo_id:id,kind},{onConflict:'user_id,photo_id,kind',ignoreDuplicates:true});
      if(e)throw e;
      const setter=kind==='like'?setLiked:setSaved;
      setter(prev=>exists?prev.filter(x=>x!==id):[...new Set([...prev,id])]);
      if(kind==='like'){
        const {data}=await supabase.from('portfolio_photos').select('like_count').eq('id',id).maybeSingle();
        if(data){const n=Number(data.like_count)||0;setCounts(prev=>({...prev,[id]:n}));if(publicCache)publicCache={...publicCache,photos:publicCache.photos.map(p=>p.id===id?{...p,like_count:n}:p)};}
      }
    }catch{setFeedback('Não foi possível atualizar. Tente novamente.');}
    finally{pending.current=false;setReactionBusy(false);}
  }
  async function sharePost(photo) {
    setFeedback('');
    const url = 'https://trbeautyconcept.com.br/?inspiration=' + encodeURIComponent(photo.id);
    try {
      if (Platform.OS === 'web' && typeof navigator.share === 'function') {
        await navigator.share({title:photo.title || 'TR Beauty Concept',url});
      } else if (Platform.OS === 'web' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setFeedback('Link da inspiração copiado!');
      } else if (Platform.OS !== 'web') {
        await Share.share({message:url});
      } else {
        setFeedback('Compartilhe este link: ' + url);
      }
    } catch (e) {
      if (e?.name !== 'AbortError') setFeedback('Compartilhe este link: ' + url);
    }
  }
  function book(photo) {
    setSelected(null);
    onBook?.(services.some(s => s.id === photo.service_id) ? photo.service_id : null);
  }
  const action = (photo, icon, label, handler, active = false) =>
    <TouchableOpacity onPress={handler} accessibilityRole="button" accessibilityLabel={label}
      disabled={reactionBusy && (icon.includes('heart')||icon.includes('bookmark')) || (!!userId&&!reactionReady&&(icon.includes('heart')||icon.includes('bookmark')))} accessibilityState={icon.includes('heart')||icon.includes('bookmark') ? {selected:active} : undefined} style={social.action}>
      <Ionicons name={icon} size={23} color={active ? '#A64C59' : C.ink}/>
    </TouchableOpacity>;
  const postBody = photo => <>
    <View style={social.actions}>
      {action(photo,liked.includes(photo.id)?'heart':'heart-outline',liked.includes(photo.id)?'Retirar curtida':'Curtir publicação',()=>toggleReaction(photo,'like'),liked.includes(photo.id))}
      {action(photo,saved.includes(photo.id)?'bookmark':'bookmark-outline',saved.includes(photo.id)?'Remover dos favoritos':'Salvar nos favoritos',()=>toggleReaction(photo,'save'),saved.includes(photo.id))}
      {action(photo,'share-social-outline','Compartilhar inspiração',()=>sharePost(photo))}
      <View style={{flex:1}}/>
      {!!onBook && <TouchableOpacity accessibilityRole="button" accessibilityLabel={services.some(s=>s.id===photo.service_id)?`Agendar ${nameOf(photo.service_id)}`:"Consultar serviços disponíveis"} style={social.book} onPress={()=>book(photo)}>
        <Ionicons name="calendar-outline" size={16} color={C.white}/><Text style={social.bookText}>{services.some(s=>s.id===photo.service_id)?"Agendar":"Ver serviços"}</Text>
      </TouchableOpacity>}
    </View>
    <Text style={social.studio}>{countOf(photo)} {countOf(photo)===1?'curtida':'curtidas'}</Text>
    <Text style={social.postTitle}>{photo.title}</Text>
    {!!photo.caption && <Text style={social.caption}>{photo.caption}</Text>}
    <Text style={social.tag}>{nameOf(photo.service_id)}</Text>
  </>;
  return <ScrollView style={{flex:1,backgroundColor:C.bg}} contentContainerStyle={social.content}>
    <View style={social.hero}>
      <Text style={social.kicker}>TR BEAUTY CONCEPT  /  NAIL DESIGN</Text>
      <Text style={social.heading}>Seu próximo look começa aqui.</Text>
      <Text style={social.caption}>Explore trabalhos do studio, salve suas inspirações e escolha o estilo do seu próximo atendimento.</Text>
    </View>
    <View style={social.search}>
      <Ionicons name="search-outline" size={21} color={C.mocha}/>
      <TextInput value={search} onChangeText={setSearch} placeholder="Buscar cor, estilo ou serviço"
        placeholderTextColor={C.muted} accessibilityLabel="Buscar inspirações" style={social.searchInput}/>
      {!!search && <TouchableOpacity onPress={()=>setSearch('')} accessibilityRole="button" accessibilityLabel="Limpar busca" style={social.searchClear}><Ionicons name="close-circle" size={21} color={C.mocha}/></TouchableOpacity>}
      <View style={social.searchDivider}/>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Filtrar publicações"
        accessibilityHint={filter==='all'?'Escolher tipo de serviço':'Filtro ativo: '+nameOf(filter)}
        accessibilityState={{expanded:filterOpen,selected:filter!=='all'}}
        style={[social.filterButton,filter!=='all'&&social.filterButtonActive]} onPress={()=>setFilterOpen(true)}>
        <Ionicons name="options-outline" size={23} color={filter!=='all'?C.white:C.mocha}/>
      </TouchableOpacity>
    </View>
    {filter!=='all'&&<View style={social.activeFilterRow}>
      <Text style={social.activeFilterText} numberOfLines={1}>{nameOf(filter)}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remover filtro de serviço" onPress={()=>setFilter('all')} style={social.activeFilterClear}><Ionicons name="close" size={17} color={C.mocha}/></TouchableOpacity>
    </View>}
    <View style={social.tabs}>
      {[['feed','albums-outline','Feed'],['grid','grid-outline','Explorar'],['saved','bookmark-outline','Favoritos']].map(([key,icon,label])=>
        <TouchableOpacity key={key} onPress={()=>setMode(key)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected:mode===key}} style={[social.tab,mode===key&&social.tabActive]}>
          <Ionicons name={icon} size={19} color={mode===key?C.ink:C.mocha}/><Text style={[social.tabText,mode===key&&{color:C.ink}]}>{label}</Text>
        </TouchableOpacity>)}
    </View>
    <View style={{flexDirection:'row',gap:8,marginBottom:12}}>
      {[['recent','Mais recentes'],['popular','Mais curtidas']].map(([key,label])=><TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{selected:sort===key}} style={[s.chip,sort===key&&s.chipActive]} onPress={()=>setSort(key)}><Text style={[s.chipText,sort===key&&s.chipTextActive]}>{label}</Text></TouchableOpacity>)}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Atualizar publicações" onPress={refresh} style={s.chip}><Ionicons name="refresh" size={17} color={C.mocha}/></TouchableOpacity>
    </View>
    {mode==='saved' && <Text style={social.muted}>{userId?'Seus favoritos acompanham sua conta.':'Seus favoritos de visitante ficam neste navegador.'}</Text>}
    {!!feedback && <Text accessibilityLiveRegion="polite" selectable style={social.feedback}>{feedback}</Text>}
    {loading ? <ActivityIndicator color={C.mocha} style={{marginVertical:36}}/> :
      error ? <View style={s.empty}><Text style={s.emptyDetail}>{error}</Text><TouchableOpacity style={social.retry} onPress={refresh}><Text style={s.outlineText}>Tentar novamente</Text></TouchableOpacity></View> :
      visible.length===0 ? <View style={s.empty}><Ionicons name={mode==='saved'?'heart-outline':'images-outline'} size={42} color={C.mocha}/>
        <Text style={s.emptyTitle}>{mode==='saved'?'Suas inspirações favoritas':photos.length?'Nenhum resultado':'Novas inspirações em breve'}</Text>
        <Text style={s.emptyDetail}>{mode==='saved'?'Toque no marcador dos trabalhos que você mais gostar.':photos.length?'Experimente outra busca ou categoria.':'Conheça os serviços e agende seu próximo momento de autocuidado.'}</Text>
        {!photos.length&&!!onBook&&<TouchableOpacity onPress={()=>onBook(null)} style={social.retry}><Text style={s.outlineText}>Ver serviços e horários</Text></TouchableOpacity>}
      </View> : <View style={mode==='feed'?social.feed:social.gallery}>
        {visible.slice(0,limit).map((photo,index)=>mode==='feed'?
          <View key={photo.id} style={social.post}>
            <View style={social.postHeader}><View style={social.avatar}><Image source={{uri:studioPortrait}} style={{width:40,height:40,borderRadius:20}} resizeMode="cover" accessibilityLabel="Foto do Studio TR Beauty"/></View><View style={{flex:1}}><Text style={social.studio}>TR Beauty Concept</Text><Text style={social.muted}>Nail design · {nameOf(photo.service_id)}</Text></View></View>
            <PhotoCarousel key={photo.id} photo={photo} style={social.feedImage} eager={index===0} onOpen={()=>setSelected(photo)}/>
            <View style={social.postBody}>{postBody(photo)}</View>
          </View>:
          <View key={photo.id} style={[social.tile,{width:width>=740?'31.8%':'48%'}]}>
            <TouchableOpacity onPress={()=>setSelected(photo)} accessibilityRole="button" accessibilityLabel={'Ver '+photo.title}><PostImage photo={photo} style={social.tileImage} eager={index<2} size="thumb"/>{pathsOf(photo).length>1&&<View style={{position:'absolute',top:8,right:8,backgroundColor:C.white,borderRadius:8,padding:5}}><Ionicons name="images-outline" size={16} color={C.mocha}/></View>}</TouchableOpacity>
            <View style={social.tileFooter}><Text numberOfLines={2} style={[social.studio,{flex:1}]}>{photo.title}</Text>{action(photo,saved.includes(photo.id)?'bookmark':'bookmark-outline',saved.includes(photo.id)?'Remover dos favoritos':'Salvar nos favoritos',()=>toggleReaction(photo,'save'),saved.includes(photo.id))}</View>
          </View>)}
      </View>}
    {!loading&&!error&&visible.length>limit&&<TouchableOpacity style={social.more} onPress={()=>setLimit(n=>n+PAGE_SIZE)}><Text style={s.outlineText}>Ver mais inspirações</Text></TouchableOpacity>}
    {filterOpen&&<Modal visible transparent animationType="fade" onRequestClose={()=>setFilterOpen(false)}>
      <View style={social.filterBackdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFillObject} accessibilityRole="button" accessibilityLabel="Fechar filtro" onPress={()=>setFilterOpen(false)}/>
        <View style={social.filterSheet} accessibilityViewIsModal>
          <View style={social.filterHeader}>
            <View style={{flex:1,minWidth:0}}>
              <Text style={social.filterHeading}>Filtrar publicações</Text>
              <Text style={social.muted}>Escolha o serviço que deseja explorar.</Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Fechar filtros" onPress={()=>setFilterOpen(false)} style={social.action}>
              <Ionicons name="close" size={24} color={C.mocha}/>
            </TouchableOpacity>
          </View>
          <ScrollView style={social.filterList} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
            {[{id:'all',name:'Todos os serviços'},...categories].map(item=>{
              const active=filter===item.id;
              return <TouchableOpacity key={item.id} accessibilityRole="button" accessibilityLabel={'Filtrar: '+item.name}
                accessibilityState={{selected:active}} onPress={()=>{setFilter(item.id);setFilterOpen(false);}}
                style={[social.filterOption,active&&social.filterOptionActive]}>
                <Text style={[social.filterOptionText,active&&{fontWeight:'700'}]}>{item.name}</Text>
                <Ionicons name={active?'checkmark-circle':'ellipse-outline'} size={21} color={C.mocha}/>
              </TouchableOpacity>;
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>}
    {selected&&<Modal visible animationType="fade" onRequestClose={()=>setSelected(null)} transparent>
      <View style={social.backdrop}><View style={social.modal}>
        <View style={social.modalHeader}><Text style={social.studio}>Inspiração TR Beauty</Text><TouchableOpacity onPress={()=>setSelected(null)} accessibilityRole="button" accessibilityLabel="Fechar inspiração" style={social.action}><Ionicons name="close" size={25} color={C.ink}/></TouchableOpacity></View>
        {!!selected&&<ScrollView><PhotoCarousel key={selected.id} photo={selected} style={social.detailImage} resizeMode="contain" eager/><View style={social.postBody}>{postBody(selected)}{!!feedback&&<Text selectable style={social.feedback}>{feedback}</Text>}</View></ScrollView>}
      </View></View>
    </Modal>}
  </ScrollView>;
}
const social = StyleSheet.create({
  content:{width:'100%',maxWidth:920,alignSelf:'center',paddingHorizontal:16,paddingTop:22,paddingBottom:36},
  hero:{padding:22,backgroundColor:'#EEE4DA',borderRadius:20,marginBottom:16,gap:10},
  kicker:{fontSize:10,fontWeight:'700',letterSpacing:1.5,color:C.mocha},
  heading:{fontSize:28,fontWeight:'700',color:'#402816',lineHeight:34},
  caption:{fontSize:14,lineHeight:21,color:C.muted},
  search:{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:C.white,borderColor:C.border,borderWidth:1,borderRadius:13,paddingHorizontal:13,marginBottom:14},
  searchInput:{flex:1,minWidth:0,paddingVertical:13,color:C.ink,fontSize:14},
  tabs:{flexDirection:'row',borderBottomColor:C.border,borderBottomWidth:1,marginBottom:12},
  tab:{flex:1,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:6,paddingVertical:13,borderBottomWidth:2,borderBottomColor:'transparent'},
  tabActive:{borderBottomColor:C.mocha},tabText:{fontSize:12,fontWeight:'700',color:C.mocha},
  searchClear:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  searchDivider:{width:1,height:24,backgroundColor:C.border},
  filterButton:{width:44,minHeight:44,borderRadius:22,alignItems:'center',justifyContent:'center',marginVertical:3},
  filterButtonActive:{backgroundColor:C.mocha},
  activeFilterRow:{alignSelf:'flex-start',maxWidth:'100%',flexDirection:'row',alignItems:'center',backgroundColor:C.soft,borderRadius:22,marginTop:-6,marginBottom:10,paddingLeft:13},
  activeFilterText:{color:C.mocha,fontSize:12,fontWeight:'600',flexShrink:1},
  activeFilterClear:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  filterBackdrop:{flex:1,backgroundColor:'rgba(34,24,19,0.40)',justifyContent:'center',alignItems:'center',padding:16},
  filterSheet:{width:'100%',maxWidth:420,maxHeight:'80%',borderRadius:24,backgroundColor:C.bg,borderWidth:1,borderColor:C.border,padding:16},
  filterHeader:{flexDirection:'row',alignItems:'center',gap:8,paddingBottom:12},
  filterHeading:{fontSize:22,fontWeight:'500',color:C.mocha,marginBottom:5},
  filterList:{flexGrow:0,minHeight:0},
  filterOption:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,borderRadius:14,paddingHorizontal:13,paddingVertical:12,marginBottom:6,backgroundColor:C.white,borderWidth:1,borderColor:C.border},
  filterOptionActive:{backgroundColor:'#EBE3D9',borderColor:C.mocha},
  filterOptionText:{fontSize:14,color:C.ink,flex:1},
  muted:{fontSize:12,lineHeight:18,color:C.muted},
  feed:{alignItems:'center',gap:18},post:{width:'100%',maxWidth:560,backgroundColor:C.white,borderRadius:18,overflow:'hidden',borderWidth:1,borderColor:C.border},
  postHeader:{flexDirection:'row',alignItems:'center',gap:10,padding:12},
  avatar:{width:40,height:40,borderRadius:20,backgroundColor:'#E7D8CA',alignItems:'center',justifyContent:'center'},
  studio:{fontSize:13,fontWeight:'700',color:C.ink},feedImage:{width:'100%',aspectRatio:0.92,backgroundColor:C.soft},
  postBody:{padding:14,gap:8},actions:{flexDirection:'row',alignItems:'center',gap:5},
  action:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  book:{flexDirection:'row',alignItems:'center',gap:6,backgroundColor:'#402816',paddingHorizontal:13,paddingVertical:11,borderRadius:12},
  bookText:{fontWeight:'700',fontSize:12,color:C.white},postTitle:{fontSize:16,fontWeight:'700',color:C.ink},
  tag:{color:C.mocha,fontSize:12,fontWeight:'600'},gallery:{flexDirection:'row',flexWrap:'wrap',gap:10,justifyContent:'flex-start'},
  tile:{borderWidth:1,borderColor:C.border,borderRadius:14,overflow:'hidden',backgroundColor:C.white},
  tileImage:{width:'100%',aspectRatio:1,backgroundColor:C.soft},tileFooter:{flexDirection:'row',alignItems:'center',paddingLeft:10},
  placeholder:{alignItems:'center',justifyContent:'center',gap:8},feedback:{fontSize:13,lineHeight:19,color:C.mocha,marginVertical:8},
  retry:{padding:13,borderWidth:1,borderColor:C.border,borderRadius:12,marginTop:15},
  more:{alignSelf:'center',padding:14,marginTop:18,borderWidth:1,borderColor:C.border,borderRadius:12},
  backdrop:{flex:1,backgroundColor:'rgba(34,24,19,0.7)',justifyContent:'center',alignItems:'center',padding:14},
  modal:{width:'100%',maxWidth:550,maxHeight:'92%',borderRadius:18,overflow:'hidden',backgroundColor:C.white},
  modalHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingLeft:16,paddingRight:8},
  detailImage:{width:'100%',aspectRatio:1,backgroundColor:C.soft},
});

const s = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 65, width: '100%', maxWidth: 1040, alignSelf: 'center' },
  adminContent: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 20 },
  heading: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 20 },
  headingTitle: { fontSize: 23, fontWeight: '700', color: C.ink },
  headingSubtitle: { fontSize: 13, color: C.muted, marginTop: 5, lineHeight: 20 },
  refresh: { padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border },
  primaryButton: { flexDirection: 'row', backgroundColor: C.ink, borderRadius: 12, paddingHorizontal: 17, paddingVertical: 14, justifyContent: 'center', alignItems: 'center', gap: 8, marginBottom: 18 },
  primaryButtonText: { fontWeight: '700', color: C.white, fontSize: 14 },
  disabled: { opacity: 0.6 },
  editor: { padding: 18, backgroundColor: C.white, borderRadius: 16, borderWidth: 1, borderColor: C.border, marginBottom: 23 },
  editorTitle: { fontSize: 18, color: C.ink, fontWeight: '700', marginBottom: 16 },
  fieldLabel: { fontWeight: '600', fontSize: 13, color: C.ink, marginBottom: 7 },
  input: { borderWidth: 1, borderColor: C.border, paddingHorizontal: 13, paddingVertical: 12, fontSize: 15, borderRadius: 10, backgroundColor: C.white, marginBottom: 15, color: C.ink },
  filterWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 17 },
  chip: { borderWidth: 1, borderColor: C.border, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, backgroundColor: C.white },
  chipActive: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { fontSize: 12, fontWeight: '600', color: C.mocha },
  chipTextActive: { color: C.white },
  help: { fontSize: 12, color: C.muted, marginBottom: 14 },
  editorActions: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 12 },
  outlineButton: { paddingVertical: 14, paddingHorizontal: 17, borderColor: C.border, borderWidth: 1, borderRadius: 11 },
  outlineText: { color: C.mocha, fontWeight: '700', fontSize: 13 },
  error: { color: C.error, marginBottom: 15, lineHeight: 20 },
  notice: { color: C.success, marginBottom: 15, lineHeight: 20 },
  empty: { backgroundColor: C.white, borderWidth: 1, borderColor: C.border, borderRadius: 16, alignItems: 'center', paddingVertical: 42, paddingHorizontal: 20 },
  emptyTitle: { marginTop: 15, fontSize: 17, fontWeight: '700', color: C.ink, textAlign: 'center' },
  emptyDetail: { marginTop: 7, fontSize: 13, color: C.muted, textAlign: 'center', lineHeight: 19 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16 },
  photoCard: { borderRadius: 13, backgroundColor: C.white, overflow: 'hidden', borderColor: C.border, borderWidth: 1 },
  photo: { width: '100%', aspectRatio: 0.93, backgroundColor: C.soft },
  photoInfo: { padding: 12 },
  photoTitle: { fontSize: 14, fontWeight: '700', color: C.ink, marginBottom: 4 },
  photoService: { fontSize: 11, color: C.mocha, fontWeight: '600', marginBottom: 6 },
  photoCaption: { fontSize: 12, lineHeight: 17, color: C.muted, marginBottom: 9 },
  actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  actionText: { fontSize: 12, color: C.mocha, fontWeight: '700' },
  removeButton: { marginTop: 12, paddingVertical: 10, backgroundColor: '#FCECED', borderRadius: 8, alignItems: 'center' },
  removeText: { fontSize: 11, color: C.error, fontWeight: '700' },
  cancelDeletion: { color: C.muted, fontSize: 11, textAlign: 'center', paddingTop: 10 },
});
