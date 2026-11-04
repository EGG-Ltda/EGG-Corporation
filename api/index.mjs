// A API usa o mesmo código do servidor local, com persistência Postgres na Vercel.
export default async function api(req,res){
 try{
  const {handler}=await import('../app.mjs');
  // O rewrite fornece a rota explicitamente, sem depender da URL interna da função.
  const url=new URL(req.url,'http://localhost');
  if(url.searchParams.has('__egg_path')){const route=url.searchParams.get('__egg_path');req.url='/api/'+route;}
  return await handler(req,res);
 }catch{
  res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(JSON.stringify({error:'O servidor precisa ser configurado. Verifique DATABASE_URL, a migração Supabase e as variáveis do deploy.'}));
 }
}
