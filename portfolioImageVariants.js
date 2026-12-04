import {supabase} from './supabase';
import {variantPath} from './utils/portfolioVariants';

const bucket='portfolio';
const maxPixels=60000000;
const targets=[['thumb',320,50000],['feed',768,180000],['detail',1600,400000]];
export function portfolioUrl(path){
  return path?supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl:null;
}
export function portfolioImageUrls(photo,size='feed',original=photo?.image_path){
  const path=variantPath(photo,size,original);
  return {uri:portfolioUrl(path),fallbackUri:path!==original?portfolioUrl(original):null};
}
// Decode once and generate smaller non-upscaled WebP representations.
// If WebP is not supported or no reduction is possible, keep the source.
export async function createImageVariants(file,original,uploaded){
  if(typeof document==='undefined'||typeof URL.createObjectURL!=='function')throw Error('Abra o painel no navegador para otimizar as fotos.');
  const url=URL.createObjectURL(file);
  const canvas=document.createElement('canvas');
  const result={thumb:original,feed:original,detail:original};
  try{
    const img=new window.Image();
    img.src=url;
    if(typeof img.decode==='function')await img.decode();
    else await new Promise((resolve,reject)=>{if(img.complete&&img.naturalWidth)resolve();else{img.onload=resolve;img.onerror=reject;}});
    const width=img.naturalWidth,height=img.naturalHeight;
    if(!width||!height||width*height>maxPixels)throw Error('Imagem muito grande para processamento neste dispositivo.');
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Processamento de imagem indisponível.');
    const key=globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
    for(const [size,limit,target] of targets){
      const scale=Math.min(1,limit/Math.max(width,height));
      if(scale===1&&file.size<=target)continue;
      canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      let blob=null;
      for(const q of [.86,.78,.70]){
        blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',q));
        if(!blob||blob.type!=='image/webp')throw Error('Este navegador não gera WebP. Tente Chrome ou Safari atualizado.');
        if(blob.size<=target)break;
      }
      if(!blob||blob.size>=file.size)continue;
      const path='works/variants/'+key+'/'+size+'.webp';
      const {error}=await supabase.storage.from(bucket).upload(path,blob,{contentType:'image/webp',upsert:false,cacheControl:'86400'});
      if(error)throw error;
      uploaded.push(path);
      result[size]=path;
    }
    return result;
  }finally{
    canvas.width=1;canvas.height=1;URL.revokeObjectURL(url);
  }
}
