const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{pipeline}=require('stream/promises');
const PORTA=process.env.PORT||3000, DADOS=process.env.DADOS||path.join(__dirname,'dados');
const PASTA=path.join(DADOS,'musicas'), BANCO=path.join(DADOS,'musicas.json');
fs.mkdirSync(PASTA,{recursive:true});
// Só estes dois usuários entram. Guardamos o hash da senha, nunca a senha.
const USUARIOS={"znisback":["9d5529e4e1976b04970f897e250b98b0","6c8b6811e2254be379501d89092fb9272cfc0825e416ace49dfba1fdd671ef7d"],"lnisback":["263332abd8e8e26aadbd9563b85da576","bd8bd66d499ee3ad35d607d3b99b3c270cc34582ac9ef9b145579beefca3a8d2"]};
const TIPOS={mp3:'audio/mpeg',m4a:'audio/mp4',mp4:'video/mp4',webm:'video/webm',ogg:'audio/ogg',wav:'audio/wav'};
const MAX=50*1024*1024, sessoes=new Map(), falhas=new Map();
let musicas=[];
try{musicas=JSON.parse(fs.readFileSync(BANCO))}catch(e){if(e.code!=='ENOENT')throw e}
const salvar=()=>{fs.writeFileSync(BANCO+'.tmp',JSON.stringify(musicas));fs.renameSync(BANCO+'.tmp',BANCO)};
const json=(res,cod,obj,h={})=>{res.writeHead(cod,{'Content-Type':'application/json',...h});res.end(JSON.stringify(obj))};

http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://x'), p=url.pathname, m=req.method;
  const sid=(req.headers.cookie||'').match(/(?:^|; )sid=(\w+)/)?.[1], eu=sessoes.get(sid);
  if(m==='GET'&&p==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(path.join(__dirname,'index.html')))}
  if(m==='POST'&&p==='/api/login'){
   let corpo='';for await(const c of req){corpo+=c;if(corpo.length>1000)return json(res,413,{erro:'Pedido grande demais'})}
   const d=JSON.parse(corpo), nome=String(d.nome).trim().toLowerCase(), u=Object.hasOwn(USUARIOS,nome)&&USUARIOS[nome];
   const f=falhas.get(nome)||{n:0,ate:0};
   if(f.ate>Date.now())return json(res,429,{erro:'Muitas tentativas. Espere 15 minutos.'});
   if(!u||!crypto.timingSafeEqual(crypto.scryptSync(String(d.senha),u[0],32),Buffer.from(u[1],'hex'))){
    if(u){if(++f.n>=5){f.n=0;f.ate=Date.now()+9e5}falhas.set(nome,f)}
    return json(res,401,{erro:'Nome ou senha incorretos'})}
   falhas.delete(nome);const novo=crypto.randomBytes(24).toString('hex');sessoes.set(novo,nome);
   const seguro=req.headers['x-forwarded-proto']==='https'?'; Secure':'';
   return json(res,200,{},{'Set-Cookie':`sid=${novo}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${seguro}`});
  }
  if(!eu)return json(res,401,{erro:'Faça login'});
  if(m==='POST'&&p==='/api/sair'){sessoes.delete(sid);return json(res,200,{})}
  if(p==='/api/musicas'&&m==='GET')return json(res,200,{eu,musicas});
  if(p==='/api/musicas'&&m==='POST'){
   const q=k=>(url.searchParams.get(k)||'').trim().slice(0,80), titulo=q('titulo'), artista=q('artista'), ext=q('ext');
   if(!titulo||!artista||!Object.hasOwn(TIPOS,ext))return json(res,400,{erro:'Preencha nome, artista e escolha um áudio válido'});
   if(+req.headers['content-length']>MAX)return json(res,413,{erro:'O arquivo passa de 50 MB'});
   const id=crypto.randomUUID(), arq=path.join(PASTA,id+'.'+ext);let total=0;
   try{
    await pipeline(req,async function*(src){for await(const c of src){total+=c.length;if(total>MAX)throw Error('grande');yield c}},fs.createWriteStream(arq));
    if(!total)throw Error('vazio');
    musicas.unshift({id,titulo,artista,ext,por:eu,curtidas:[]});salvar();
   }catch(e){fs.rmSync(arq,{force:true});throw e}
   return json(res,201,{id});
  }
  const r=p.match(/^\/api\/musicas\/([\w-]+)(\/arquivo|\/curtir)?$/), s=r&&musicas.find(x=>x.id===r[1]);
  if(!s)return json(res,404,{erro:'Música não encontrada'});
  const arq=path.join(PASTA,s.id+'.'+s.ext);
  if(r[2]==='/arquivo'&&m==='GET'){
   const tam=fs.statSync(arq).size;let ini=0,fim=tam-1,cod=200;
   const h={'Content-Type':TIPOS[s.ext],'Accept-Ranges':'bytes'}, g=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');
   if(g&&(g[1]||g[2])){
    if(g[1]){ini=+g[1];if(g[2])fim=Math.min(+g[2],fim)}else ini=Math.max(tam-g[2],0);
    if(ini>fim){res.writeHead(416,{'Content-Range':`bytes */${tam}`});return res.end()}
    cod=206;h['Content-Range']=`bytes ${ini}-${fim}/${tam}`}
   h['Content-Length']=fim-ini+1;res.writeHead(cod,h);
   return pipeline(fs.createReadStream(arq,{start:ini,end:fim}),res).catch(()=>{});
  }
  if(r[2]==='/curtir'&&m==='POST'){s.curtidas=s.curtidas.includes(eu)?s.curtidas.filter(x=>x!==eu):[...s.curtidas,eu];salvar();return json(res,200,{})}
  if(!r[2]&&m==='DELETE'){musicas=musicas.filter(x=>x!==s);salvar();fs.rmSync(arq,{force:true});return json(res,200,{})}
  json(res,404,{erro:'Não encontrado'});
 }catch(e){console.error(e.message);if(!res.headersSent)json(res,500,{erro:'Erro no servidor'});else res.destroy()}
}).listen(PORTA,()=>console.log('SportLife em http://localhost:'+PORTA));
