/* Fin d'offre : commun au navigateur et au robot (aucune dépendance). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GefecRappels=api;})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const date = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
  const key = r => [r.store_id,r.plan,r.ean,r.date_from,r.date_to].join('|');
  function rows(store,plan,items,source){
    if (!['pem','tv'].includes(plan)) return [];
    const map=new Map();
    for(const i of items||[]){
      const ean=String(i.ean||'').trim();
      if(!/^\d{8,14}$/.test(ean)||!date(i.from)||!date(i.to)||i.from>i.to)continue;
      const r={store_id:store,plan,ean,date_from:i.from,date_to:i.to,libelle:String(i.name||'').slice(0,250),prix:i.price!=null&&Number.isFinite(Number(i.price))?Number(i.price):null,source};
      map.set(key(r),r);
    }
    return [...map.values()];
  }
  function ending(today,history,current){
    const map=new Map();
    for(const r of [...(current||[]),...(history||[])])if(r.date_to===today)map.set(key(r),r);
    return [...map.values()].sort((a,b)=>a.plan.localeCompare(b.plan)||a.ean.localeCompare(b.ean));
  }
  return {rows,ending};
});
