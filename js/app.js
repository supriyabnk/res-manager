const sb=supabase.createClient(CFG.url,CFG.key);
const $=s=>document.querySelector(s);
const money=n=>'₹'+Number(n).toLocaleString('en-IN',{minimumFractionDigits:Number.isInteger(+n)?0:2,maximumFractionDigits:2});
const guard=async()=>{const{data}=await sb.auth.getSession();if(!data.session)location.href='index.html'};
const logout=async()=>{await sb.auth.signOut();location.href='index.html'};
const ago=t=>Math.max(0,Math.floor((Date.now()-new Date(t))/60000))+' min';
