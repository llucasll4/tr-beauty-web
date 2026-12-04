import React,{memo,useEffect,useRef,useState} from 'react';
import {Image,Platform,View,Text} from 'react-native';

const base={width:'100%',height:'100%',position:'absolute',top:0,left:0};
const fallback={justifyContent:'center',alignItems:'center',backgroundColor:'#F2ECE6'};
function WebImage({uri,fallbackUri,style,resizeMode,label,eager}){
  const host=useRef(null);
  const [visible,setVisible]=useState(eager);
  const [failed,setFailed]=useState(false);
  const [useFallback,setUseFallback]=useState(false);
  const source=useFallback&&fallbackUri?fallbackUri:uri;
  useEffect(()=>{
    if(visible||!uri)return;
    if(eager||typeof IntersectionObserver==='undefined'){setVisible(true);return;}
    const node=host.current;
    if(!node){setVisible(true);return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}
    },{rootMargin:'160px'});
    observer.observe(node);
    return ()=>observer.disconnect();
  },[visible,eager,uri]);
  return <View style={[style,fallback,{overflow:'hidden',position:'relative'}]}>
    {React.createElement('div',{ref:host,style:base},
      visible&&uri&&!failed?React.createElement('img',{
        src:source,alt:label||'',decoding:'async',loading:eager?'eager':'lazy',
        fetchPriority:eager?'high':'auto',draggable:false,onError:()=>{if(!useFallback&&fallbackUri&&fallbackUri!==uri)setUseFallback(true);else setFailed(true);},
        style:{...base,objectFit:resizeMode==='contain'?'contain':'cover',display:'block'}
      }):null)}
    {(failed||!uri)&&<Text style={{color:'#756B65',fontSize:12}}>Foto indisponível</Text>}
  </View>;
}
export default memo(function PortfolioImage({uri,fallbackUri,style,resizeMode='cover',label,eager=false}){
  if(Platform.OS==='web')return <WebImage key={uri||'missing'} {...{uri,fallbackUri,style,resizeMode,label,eager}}/>;
  return <Image source={(fallbackUri||uri)?{uri:fallbackUri||uri}:undefined} style={style} resizeMode={resizeMode} accessibilityLabel={label}/>;
});

// Optimize new uploads without paid server transforms; never enlarge images.
// Preserve small files and fall back to the original if decoding/encoding fails.
export async function optimizePortfolioFile(file){
  if(Platform.OS!=='web'||typeof document==='undefined'||typeof URL.createObjectURL!=='function')return file;
  let url;
  try{
    url=URL.createObjectURL(file);
    const image=new window.Image();
    image.src=url;
    if(typeof image.decode==='function')await image.decode();
    else await new Promise((resolve,reject)=>{if(image.complete&&image.naturalWidth)resolve();else{image.onload=resolve;image.onerror=reject;}});
    const longest=Math.max(image.naturalWidth,image.naturalHeight);
    if(!longest||longest>20000||image.naturalWidth*image.naturalHeight>60000000)return file;
    if(longest<=1600&&file.size<=350000)return file;
    const scale=Math.min(1,1600/longest);
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)return file;
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.84));
    canvas.width=1;canvas.height=1;
    if(!blob||blob.size>=file.size||!['image/webp','image/png','image/jpeg'].includes(blob.type))return file;
    return blob;
  }catch{return file;}
  finally{if(url)URL.revokeObjectURL(url);}
}
