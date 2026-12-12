const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const root=__dirname; fs.mkdirSync(path.join(root,'data'),{recursive:true});fs.mkdirSync(path.join(root,'image'),{recursive:true});
const db=new DatabaseSync(path.join(root,'data','warmpaw.sqlite'));
db.exec(`PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS assets(name TEXT PRIMARY KEY,body BLOB NOT NULL); CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT UNIQUE COLLATE NOCASE,email TEXT UNIQUE COLLATE NOCASE,password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user'); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,expires INTEGER); CREATE TABLE IF NOT EXISTS images(hash TEXT PRIMARY KEY,file TEXT UNIQUE); CREATE TABLE IF NOT EXISTS sources(url TEXT PRIMARY KEY,file TEXT); CREATE TABLE IF NOT EXISTS prefs(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,key TEXT,value TEXT,PRIMARY KEY(user_id,key));`);
if(!db.prepare('PRAGMA table_info(users)').all().some(column=>column.name==='disabled'))db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
const get=k=>{const r=db.prepare('SELECT value FROM kv WHERE key=?').get(k);return r?JSON.parse(r.value):null;};
const put=(k,v)=>db.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').run(k,JSON.stringify(v));
const hashPassword=p=>{const salt=crypto.randomBytes(16).toString('hex');return salt+':'+crypto.scryptSync(p,salt,64).toString('hex');};
function check(p,h){const [s,v]=h.split(':');return crypto.timingSafeEqual(Buffer.from(v,'hex'),crypto.scryptSync(p,s,64));}
if(!db.prepare('SELECT id FROM users WHERE role=?').get('admin'))db.prepare('INSERT INTO users(username,email,password,role) VALUES(?,?,?,?)').run('admin','admin@localhost',hashPassword(process.env.ADMIN_PASSWORD||'123456'),'admin');
const keys={pets:'nuangzhao_pets_v2',articles:'nuangzhao_articles_v3',records:'nuangzhao_records',donations:'nz_donations_v2',notices:'nz_notices_global'};
const publicKeys=new Set(Object.values(keys));
const staticAssets=['index.html','Pet.js','Pet.css','storage.js'];
const staticPaths=new Set(staticAssets.map(name=>'/'+name));
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
function imageType(b){if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';if(b[0]===255&&b[1]===216&&b[2]===255)return 'jpg';if(/^GIF8[79]a/.test(b.subarray(0,6).toString()))return 'gif';if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return 'webp';if(b.subarray(4,12).toString().includes('ftypavif'))return 'avif';fail('仅支持 PNG、JPEG、GIF、WebP、AVIF 图片');}
async function storeImage(source){
 if(source.startsWith('/image/')){if(!/^\/image\/[a-f0-9]{64}\.(png|jpg|gif|webp|avif|svg)$/.test(source)||!fs.existsSync(path.join(root,source)))fail('图片不存在');return source;}
 let bytes;
 if(source.startsWith('data:')){const m=source.match(/^data:image\/[\w.+-]+;base64,([\s\S]+)$/);if(!m)fail('图片编码不正确');bytes=Buffer.from(m[1],'base64');}
 else {let url=new URL(source);const cached=db.prepare('SELECT file FROM sources WHERE url=?').get(source);if(cached&&fs.existsSync(path.join(root,cached.file)))return cached.file;
 for(let i=0;i<6;i++){if(!['http:','https:'].includes(url.protocol)||url.username||url.password)fail('图片链接无效');const {lookup}=require('node:dns').promises;const ips=await lookup(url.hostname,{all:true});if(ips.some(({address:a})=>/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|::|f[cd]|fe80:)/i.test(a)))fail('不允许访问内部网络图片地址');
 const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(20000)});if(response.status>=300&&response.status<400){url=new URL(response.headers.get('location'),url);continue;}if(!response.ok)fail('下载图片失败：'+response.status);let size=0,chunks=[];for await(const chunk of response.body){size+=chunk.length;if(size>10*1024*1024)fail('图片不能超过10MB');chunks.push(chunk);}bytes=Buffer.concat(chunks);break;}
 if(!bytes)fail('图片重定向次数过多');}
 if(bytes.length>10*1024*1024)fail('图片不能超过10MB');const ext=imageType(bytes),hash=crypto.createHash('sha256').update(bytes).digest('hex'),file='/image/'+hash+'.'+ext;
 if(!fs.existsSync(path.join(root,file)))fs.writeFileSync(path.join(root,file),bytes,{flag:'wx'});db.prepare('INSERT OR IGNORE INTO images VALUES(?,?)').run(hash,file);if(/^https?:/.test(source))db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?)').run(source,file);return file;
}
function user(req){const token=(req.headers.cookie||'').match(/(?:^|; )wp_session=([a-f0-9]+)/)?.[1];return token?db.prepare('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>? AND u.disabled=0').get(token,Date.now()):null;}
const publicUser=u=>u?{username:u.username,email:u.email,role:u.role}:null;
function view(k,u){const v=get(k);if(k===keys.records)return u?.role==='admin'?v:(v||[]).filter(x=>(!!u && x.owner===u.username.toLowerCase()));if(k===keys.donations)return (v||[]).map(x=>u?.role==='admin'||(!!u && x.owner===u.username.toLowerCase())?x:{...x,name:String(x.name||'').slice(0,1)+'**',phone:'',owner:undefined});if(k===keys.notices)return(v||[]).map(x=>(x.type||'平台通知')==='平台通知'||x.visibleTo==='all'||u?.role==='admin'||(!!u && x.owner===u.username.toLowerCase())?x:{...x,content:x.maskedContent||'',plainContent:'',owner:undefined});return v;}
function cleanup(){const text=JSON.stringify(db.prepare('SELECT value FROM kv').all())+db.prepare('SELECT body FROM assets').all().map(x=>Buffer.from(x.body).toString()).join('');for(const im of db.prepare('SELECT * FROM images').all())if(!text.includes(im.file)){fs.rmSync(path.join(root,im.file),{force:true});db.prepare('DELETE FROM images WHERE hash=?').run(im.hash);db.prepare('DELETE FROM sources WHERE file=?').run(im.file);}}
async function main(){
 for(const name of staticAssets)db.prepare('INSERT OR REPLACE INTO assets VALUES(?,?)').run('/'+name,fs.readFileSync(path.join(root,name)));
 for(const[k,v]of Object.entries(require('./seed.cjs')))if(get(k)===null)put(k,v);
 await Promise.all((get(keys.pets)||[]).map(async pet=>{if(!pet.img.startsWith('/image/'))try{pet.img=await storeImage(pet.img);const pets=get(keys.pets);pets.find(x=>x.id===pet.id).img=pet.img;put(keys.pets,pets);}catch(e){console.error('图片待下载',pet.name,e.message);}}));
 function sweep(){const expired=new Set((get(keys.donations)||[]).filter(x=>x.status==='已驳回'&&x.rejectedAt&&Date.now()-x.rejectedAt>=86400000).map(x=>String(x.id)));if(!expired.size)return;db.exec('BEGIN');try{put(keys.donations,get(keys.donations).filter(x=>!expired.has(String(x.id))));put(keys.notices,(get(keys.notices)||[]).filter(x=>!expired.has(String(x.sourceId))));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');console.error(e);}}sweep();setInterval(sweep,30000).unref();
 const server=http.createServer(async(req,res)=>{const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};try{

 // PUBLIC_AUTH_SECURITY_V1
 const publicRequest=(
 fs.existsSync(path.join(root,'data','.proxy-secret')) &&
 req.headers['x-warmpaw-public']===
 fs.readFileSync(path.join(root,'data','.proxy-secret'),'utf8').trim()
);
 const expectedOrigin=publicRequest
   ? 'https://www.zhihuiyuweilai.site'
   : 'http://'+req.headers.host;

 if(publicRequest){
   const originalSetHeader=res.setHeader.bind(res);
   res.setHeader=(name,value)=>{
     if(String(name).toLowerCase()==='set-cookie'){
       const secure=v=>String(v)+'; Secure';
       value=Array.isArray(value)?value.map(secure):secure(value);
     }
     return originalSetHeader(name,value);
   };
 }
 const url=new URL(req.url,'http://localhost');if(req.method==='POST'&&req.headers.origin&&req.headers.origin!==expectedOrigin)fail('请求来源无效',403);
 if(url.pathname.startsWith('/api/')){
 if(publicRequest && req.method==='POST'){
   if(req.headers.origin!==expectedOrigin)fail('请求来源无效',403);
   if(!(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))
     fail('仅接受JSON请求',415);
 }
if(!['/api/read','/api/stats'].includes(url.pathname)&&req.method!=='POST')fail('需要POST请求',405);
 const u=user(req);
 if(publicRequest &&
    (u?.role==='admin'||url.pathname.startsWith('/api/admin/')))
   fail('管理员功能仅允许内网访问',403);
 let b={};
if(req.method==='POST'){let text='',size=0;for await(const chunk of req){size+=chunk.length;if(size>15*1024*1024)fail('请求过大',413);text+=chunk;}b=JSON.parse(text||'{}');}
 if(publicRequest && req.method==='POST'){
   if(!b||typeof b!=='object'||Array.isArray(b))
     fail('请求格式错误');

   function plain(value,depth=0){
     if(depth>12)fail('数据过于复杂');
     if(typeof value==='string'){
       if(value.length>10000 ||
          /[<>"'`\\\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))
         fail('请使用纯文本，不要包含HTML、引号或反斜杠');
     }else if(Array.isArray(value)){
       if(value.length>500)fail('数据过多');
       value.forEach(v=>plain(v,depth+1));
     }else if(value&&typeof value==='object'){
       for(const [k,v] of Object.entries(value)){
         if(['__proto__','constructor','prototype'].includes(k))
           fail('字段无效');
         plain(v,depth+1);
       }
     }
   }

   if(url.pathname==='/api/register'){
     plain(b.username);plain(b.email);
     if(typeof b.username!=='string'||b.username.length>30||
        typeof b.email!=='string'||b.email.length>254||
        typeof b.password!=='string'||
        b.password.length<6||b.password.length>128)
       fail('请输入有效用户名、邮箱及6至128位密码');
   }
   if(url.pathname==='/api/login' ||
      url.pathname.startsWith('/api/password/')){
     if(typeof b.account!=='string'||b.account.length>254)
       fail('账号格式错误');
     for(const key of ['password','oldPassword'])
       if(b[key]!==undefined &&
          (typeof b[key]!=='string'||b[key].length>128))
         fail('密码格式错误');
   }

   if(url.pathname==='/api/write'){
     if(!u)fail('请先登录',401);
     if([keys.records,keys.donations].includes(b.k)){
       if(b.remove||!Array.isArray(b.value))fail('申请格式错误');
       const ids=new Set((get(b.k)||[]).map(x=>String(x.id)));
       const added=b.value.filter(x=>x&&
         !ids.has(String(x.id)));
       if(added.length!==1)fail('每次只能提交一条新申请');
       const record=added[0];
       if(typeof record!=='object'||Array.isArray(record)||
          !['string','number'].includes(typeof record.id)||
          !String(record.id)||String(record.id).length>100)
         fail('申请编号无效');
       plain(record);
       if(b.k===keys.records &&
          !['发现流浪宠物','领养申请','志愿者报名'].includes(record.type))
         fail('申请类型无效');
       // 后端只接受新增项，不信任客户端带回的旧数据。
       b.value=[record];
     }else if(b.k===keys.notices){
       if(b.remove||!Array.isArray(b.value))fail('通知格式错误');
       // 只传递编号和已读状态。
       b.value=b.value.map(n=>({id:String(n.id),read:!!n.read}));
     }else if(b.k==='warmpaw_current_page'){
       plain(b.value);
     }else{
       fail('该数据不允许通过公网修改',403);
     }
   }
 }

 if(publicRequest && url.pathname==='/api/read'){
   const k=url.searchParams.get('key');
   
   // DONATION_PUBLIC_FIX_V1
   if(k===keys.donations){
     const owner=u?.username.toLowerCase();
     const safe=value=>String(value??'')
       .replace(/[&<>"']/g,c=>({
         '&':'&amp;','<':'&lt;','>':'&gt;',
         '"':'&quot;',"'":'&#39;'
       }[c]));
     const result=[];
     for(const d of get(k)||[]){
       if(!d||typeof d!=='object')continue;
       if(owner && d.owner===owner){
         result.push(d);
       }else if(d.status==='已通过'){
         const date=String(d.month||d.date||'');
         const match=date.match(/^(\d{4})[-/](\d{1,2})/);
         const month=match
           ? match[1]+'-'+match[2].padStart(2,'0')
           : '';
         result.push({
           id:safe(d.id),
           status:'已通过',
           name:safe(Array.from(String(d.name||''))[0]||'爱')+'**',
           phone:'',
           item:safe(d.item),
           kind:safe(d.kind),
           amount:safe(d.amount),
           month,
           date:month
         });
       }
     }
     return send(result);
   }

   if(k===keys.notices)
     return send((get(k)||[]).filter(x=>
       (x.type||'平台通知')==='平台通知' ||
       (!!u&&x.owner===u.username.toLowerCase())));
 }

 if(url.pathname==='/api/stats'){const passed=(get(keys.records)||[]).filter(x=>x.status==='已通过');return send({adopted:passed.filter(x=>x.type==='领养申请').length,rescued:passed.filter(x=>x.type==='发现流浪宠物').length,volunteer:passed.filter(x=>x.type==='志愿者报名').length});}
 if(url.pathname==='/api/read') {const k=url.searchParams.get('key');if(k==='warmpaw_current_user')return send(publicUser(u));if(k==='warmpaw_users')fail('禁止读取账号库',403);if(publicKeys.has(k)||k==='nuangzhao_stats_v2')return send(view(k,u));return send(u?JSON.parse(db.prepare('SELECT value FROM prefs WHERE user_id=? AND key=?').get(u.id,k)?.value||'null'):null);}
 if(url.pathname==='/api/notices/delete'){
 if(!u)fail('请先登录',401);if(u.role==='admin')fail('仅普通用户可删除本人的审核结果通知',403);
 if(typeof b.id!=='string'||!b.id)fail('通知编号无效');
 const list=get(keys.notices)||[],notice=list.find(x=>String(x.id)===b.id);
 if(!notice)fail('通知不存在',404);
 if(notice.owner!==u.username.toLowerCase()||!['pass','reject'].includes(notice.result)||(notice.type||'平台通知')==='平台通知'||notice.visibleTo==='all')fail('只能删除本人的审核结果通知',403);
 put(keys.notices,list.filter(x=>String(x.id)!==b.id));return send({ok:true});
 }
 if(url.pathname==='/api/password/verify'||url.pathname==='/api/password/change'){
 if(typeof b.account!=='string'||typeof b.oldPassword!=='string'||!b.oldPassword||b.oldPassword.length>128)fail('请填写有效的账号和原密码');
 const row=db.prepare('SELECT * FROM users WHERE username=? OR email=?').get(b.account.trim(),b.account.trim());
 if(publicRequest&&row?.role==='admin')fail('该账号仅允许内网操作',403);if(!row||row.disabled||!check(b.oldPassword,row.password))fail('用户名、邮箱或原密码错误',401);
 if(url.pathname.endsWith('/verify'))return send({ok:true});
 if(typeof b.password!=='string'||b.password.length<6||b.password.length>128)fail('新密码长度须为6—128位');
 db.exec('BEGIN IMMEDIATE');try{
 db.prepare('UPDATE users SET password=? WHERE id=?').run(hashPassword(b.password),row.id);
 db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.id);db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 res.setHeader('Set-Cookie','wp_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send({ok:true});
 }

 if(url.pathname.startsWith('/api/admin/users')){
 if(!u)fail('请先登录',401);if(u.role!=='admin')fail('需要管理员权限',403);
 const safeUser=row=>({id:row.id,username:row.username,email:row.email,role:row.role,disabled:!!row.disabled});
 if(url.pathname==='/api/admin/users/list')return send(db.prepare("SELECT id,username,email,role,disabled FROM users ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END, id ASC").all().map(safeUser));
 const action=url.pathname.slice('/api/admin/users/'.length);
 if(!['update','status','delete'].includes(action))fail('接口不存在',404);
 let target;
 {
 if(!Number.isSafeInteger(b.id)||b.id<1)fail('用户编号无效');
 target=db.prepare('SELECT * FROM users WHERE id=?').get(b.id);if(!target)fail('用户不存在',404);
 if(target.role==='admin')fail('管理员账号受保护，不能在此修改、停用或删除',403);
 }
 if(action==='status'){
 if(typeof b.disabled!=='boolean')fail('账号状态无效');
 db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE users SET disabled=? WHERE id=?').run(b.disabled?1:0,target.id);db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 return send({ok:true});
 }
 if(action==='delete'){
 db.exec('BEGIN IMMEDIATE');try{
 const owner=target.username.toLowerCase(),ids=new Set();
 for(const k of [keys.records,keys.donations]){const list=get(k)||[];list.filter(x=>x.owner===owner).forEach(x=>ids.add(String(x.id)));put(k,list.filter(x=>x.owner!==owner));}
 put(keys.notices,(get(keys.notices)||[]).filter(x=>x.owner!==owner&&!ids.has(String(x.sourceId))));
 db.prepare('DELETE FROM users WHERE id=?').run(target.id);db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 return send({ok:true});
 }
 const username=typeof b.username==='string'?b.username.trim():'',email=typeof b.email==='string'?b.email.trim():'';
 if(!/^[\p{L}\p{N}_-]{2,30}$/u.test(username)||!/^\S+@\S+\.\S+$/.test(email))fail('请输入2—30位用户名和有效邮箱');
 if(typeof b.password!=='string'||(b.password!==''&&(b.password.length<6||b.password.length>128)))fail('密码长度须为6—128位');
 if(db.prepare('SELECT id FROM users WHERE id<>? AND (username IN (?,?) OR email IN (?,?))').get(target?.id||0,username,email,username,email))fail('用户名或邮箱已注册');
 db.exec('BEGIN IMMEDIATE');try{
 const owner=target.username.toLowerCase(),nextOwner=username.toLowerCase();
 if(owner!==nextOwner)for(const k of [keys.records,keys.donations,keys.notices])put(k,(get(k)||[]).map(x=>x.owner===owner?{...x,owner:nextOwner}:x));
 db.prepare('UPDATE users SET username=?,email=?,password=? WHERE id=?').run(username,email,b.password?hashPassword(b.password):target.password,target.id);
 db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 return send({ok:true});
 }

 if(url.pathname==='/api/register'){const {username,email,password}=b;if(!/^[\p{L}\p{N}_-]{2,30}$/u.test(username||'')||!/^\S+@\S+\.\S+$/.test(email||'')||typeof password!=='string'||password.length<6||password.length>128)fail('请输入2—30位用户名、有效邮箱和至少6位密码');if(db.prepare('SELECT id FROM users WHERE username IN (?,?) OR email IN (?,?)').get(username,email,username,email))fail('用户名或邮箱已注册');db.prepare('INSERT INTO users(username,email,password) VALUES(?,?,?)').run(username,email,hashPassword(password));return send({ok:true});}
 if(url.pathname==='/api/login'){const row=db.prepare('SELECT * FROM users WHERE username=? OR email=?').get(b.account,b.account);if(publicRequest&&row?.role==='admin')fail('该账号仅允许内网登录',403);if(!row||!check(String(b.password),row.password))fail('账号或密码错误',401);if(row.disabled)fail('该账号已停用，请联系管理员',403);const token=crypto.randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(token,row.id,Date.now()+7*86400000);res.setHeader('Set-Cookie','wp_session='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800');return send(publicUser(row));}
 if(url.pathname==='/api/logout'||url.pathname==='/api/deactivate'){if(url.pathname.endsWith('deactivate')){if(!u||u.role==='admin')fail('只能注销当前普通用户',403);db.exec('BEGIN IMMEDIATE');try{const owner=u.username.toLowerCase(),ids=new Set();for(const k of [keys.records,keys.donations]){const list=get(k)||[];list.filter(x=>x.owner===owner).forEach(x=>ids.add(String(x.id)));put(k,list.filter(x=>x.owner!==owner));}put(keys.notices,(get(keys.notices)||[]).filter(x=>x.owner!==owner&&!ids.has(String(x.sourceId))));db.prepare('DELETE FROM users WHERE id=?').run(u.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}cleanup();db.exec('VACUUM');res.setHeader('Clear-Site-Data','"cache", "cookies", "storage"');}else if(u)db.prepare('DELETE FROM sessions WHERE token=?').run((req.headers.cookie||'').match(/wp_session=([a-f0-9]+)/)?.[1]);res.setHeader('Set-Cookie','wp_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send({ok:true});}
 if(url.pathname==='/api/write'){if(!u)fail('请先登录',401);const{k,value,remove}=b;if(k==='warmpaw_users'||k==='warmpaw_current_user')fail('禁止修改认证信息',403);if(!publicKeys.has(k)&&k!=='nuangzhao_stats_v2'){if(remove)db.prepare('DELETE FROM prefs WHERE user_id=? AND key=?').run(u.id,k);else db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?,?)').run(u.id,k,JSON.stringify(value));return send({ok:true});}
 if(remove)fail('不能直接清空公共数据',403);if(!Array.isArray(value)&&k!=='nuangzhao_stats_v2')fail('数据格式错误');let next=value;
 if(u.role!=='admin'){if(k===keys.records||k===keys.donations){const old=get(k)||[],known=new Set(old.map(x=>String(x.id))),added=value.filter(x=>!known.has(String(x.id)));if(added.some(x=>!x.id))fail('记录编号无效');next=old.concat(added.map(x=>({...x,owner:u.username.toLowerCase(),status:'待审核'})));}else if(k===keys.notices){const incomingById=new Map();for(const n of value){const id=String(n.id);if(!incomingById.has(id))incomingById.set(id,n);}next=(get(k)||[]).map(x=>{const incoming=incomingById.get(String(x.id));return x.owner===u.username.toLowerCase()&&incoming?{...x,read:!!incoming.read}:x;});}else fail('需要管理员权限',403);}
 if(k===keys.pets)for(const pet of next)pet.img=await storeImage(pet.img);put(k,next);return send({ok:true});}
 fail('接口不存在',404);}
 if(req.method!=='GET'&&req.method!=='HEAD')fail('请求方法无效',405);let name=decodeURIComponent(url.pathname);if(name==='/')name='/index.html';if(!staticPaths.has(name)&&!/^\/image\/[a-f0-9]{64}\.(png|jpg|gif|webp|avif|svg)$/.test(name))fail('文件不存在',404);const file=path.join(root,name);if(!fs.existsSync(file))fail('文件不存在',404);const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.svg':'image/svg+xml'};res.writeHead(200,{'Content-Type':mime[path.extname(file)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});const asset=db.prepare('SELECT body FROM assets WHERE name=?').get(name);if(asset)res.end(Buffer.from(asset.body));else fs.createReadStream(file).pipe(res);
 }catch(e){
 const status=Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:400;
 send({error:e.status?e.message:'请求无效或处理失败'},status);
}});
 server.listen(Number(process.env.PORT||3000),'127.0.0.1',()=>console.log('暖爪网站：http://localhost:'+(process.env.PORT||3000)));}
main().catch(e=>{console.error(e);process.exitCode=1;});
