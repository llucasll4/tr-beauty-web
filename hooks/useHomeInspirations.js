import {useEffect,useState} from 'react';
import {supabase} from '../supabase';

// Small public cache, not tied to a private account. Expiry bounds stale results.
const TTL_MS=30000;
let cached=null;
let inFlight=null;
async function loadInspirations(){
  if(cached&&Date.now()-cached.at<TTL_MS)return cached.rows;
  if(inFlight)return inFlight;
  inFlight=(async()=>{
    const {data,error}=await supabase.from('portfolio_photos')
      .select('id,title,image_path,image_variants')
      .order('sort_order',{ascending:true})
      .order('created_at',{ascending:false}).limit(6);
    if(error)throw error;
    const rows=(data||[]).filter(photo=>!!photo.image_path);
    cached={at:Date.now(),rows};
    return rows;
  })();
  try{return await inFlight;}finally{inFlight=null;}
}
export function useHomeInspirations({currentScreen,isAdmin}) {
  const [homeInspirations,setHomeInspirations]=useState([]);
  const [homeInspirationsLoading,setHomeInspirationsLoading]=useState(false);
  const [homeInspirationsError,setHomeInspirationsError]=useState('');
  useEffect(()=>{
    if(currentScreen!=='Home'||isAdmin)return;
    let active=true;
    setHomeInspirationsLoading(!cached||Date.now()-cached.at>=TTL_MS);
    setHomeInspirationsError('');
    loadInspirations().then(rows=>{if(active)setHomeInspirations(rows);})
      .catch(()=>{if(active)setHomeInspirationsError('Não foi possível carregar as inspirações.');})
      .finally(()=>{if(active)setHomeInspirationsLoading(false);});
    return ()=>{active=false;};
  },[currentScreen,isAdmin]);
  return {homeInspirations,homeInspirationsLoading,homeInspirationsError};
}
