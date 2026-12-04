// Catalog-derived reward, independent of lifetime VIP progress.
export function chooseReward(services=[],balance=0){
  if(!Array.isArray(services)||!Number.isFinite(Number(balance)))return null;
  const eligible=services.filter(s=>s?.active===true&&s.id&&typeof s.name==='string'&&s.name.trim()&&Number.isSafeInteger(Number(s.redeem_points))&&Number(s.redeem_points)>0)
    .map(s=>({id:s.id,name:s.name.trim(),cost:Number(s.redeem_points)}))
    .sort((a,b)=>a.cost-b.cost||a.name.localeCompare(b.name,'pt-BR')||String(a.id).localeCompare(String(b.id)));
  if(!eligible.length)return null;
  const amount=Math.max(0,Number(balance));
  const available=eligible.filter(s=>s.cost<=amount);
  // When a reward is affordable, show the least expensive one and the number of options.
  const reward=eligible[0];
  return {...reward,availableCount:available.length,remaining:Math.max(0,reward.cost-amount),progress:Math.min(100,amount/reward.cost*100)};
}
