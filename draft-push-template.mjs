import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright-core';
import jsQR from 'jsqr';
import {PNG} from 'pngjs';
import {compile} from './md2wx-charcoal.mjs';

const platform='https://mp.weixin.qq.com';
const dialogs='.weui-desktop-dialog:visible,[role="dialog"]:visible,.dialog:visible';
const usage='用法：--md article.md --html article.html [--dry-run] [--port 9225] [--open-preview]';
function verifiedResponse(json, operation) {
  const ret=json.base_resp?.ret ?? json.baseResp?.ret ?? json.ret;
  if(ret!==0 && ret!=='0') throw Error(operation+'未获成功回执 ret='+String(ret));
}
async function decodeFile(page,file) {
  const bytes=fs.readFileSync(file);
  const mime=/\.png$/i.test(file)?'image/png':'image/jpeg';
  const size=await page.evaluate(async data=>{
    const image=new Image();image.src=data;await image.decode();
    return [image.naturalWidth,image.naturalHeight];
  },'data:'+mime+';base64,'+bytes.toString('base64'));
  return {file,bytes,mime,size};
}
async function upload(page, token, image) {
  const json=await page.evaluate(async ({token,base64,name,type})=>{
    const body=new FormData();
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
    body.append('file',new Blob([bytes],{type}),name);
    const query=new URLSearchParams({action:'upload_material',f:'json',scene:'1',writetype:'doublewrite',groupid:'1',token,lang:'zh_CN'});
    const response=await fetch('https://mp.weixin.qq.com/cgi-bin/filetransfer?'+query,{
      method:'POST',body,credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(30000)
    });
    if(!response.ok) throw Error('素材上传失败 HTTP '+response.status);
    return response.json();
  },{token,base64:image.bytes.toString('base64'),name:path.basename(image.file),type:image.mime});
  verifiedResponse(json,'素材上传');
  const src=json.cdn_url || json.url;
  let url;
  try{url=new URL(src);}catch{throw Error('素材回执缺少图床地址');}
  if(!['http:','https:'].includes(url.protocol) || url.hostname!=='mmbiz.qpic.cn' || url.username || url.password || url.port) throw Error('素材回执图床地址无效');
  url.protocol='https:';
  const content=String(json.content || '');
  return {url:url.href,id:String(json.file_id || json.media_id || (/^\d+$/.test(content)?content:''))};
}
async function bindCover(page, cover) {
  const control=page.locator('#js_cover_area:visible,.js_cover_area:visible,#js_cover:visible,.js_select_cover:visible').or(page.getByText(/^(拖拽或选择封面|选择封面|添加封面)$/)).first();
  await control.hover();
  const library=page.getByText(/^(从图片库选择|从素材库选择)$/).filter({visible:true});
  if(!(await library.count())) await control.click();
  if(await library.count()) await library.first().click();
  const picker=page.locator(dialogs).filter({hasText:/选择图片|图片库/}).last();
  await picker.waitFor();
  // Match the actual CDN object or the material ID. Duplicate filenames are common.
  const items='.weui-desktop-img-picker__img-thumb,img,[data-id],[data-fileid],[data-url],[style*="background"]';
  const root=await picker.elementHandle();
  let item;
  try {
    await picker.locator(items).first().waitFor({state:'attached'});
    item=await page.waitForFunction(({root,items,cover})=>{
      const key=new URL(cover.url).pathname.replace(/\/\d+$/,'');
      return [...root.querySelectorAll(items)].find(el=>{
        if(!el.getClientRects().length || getComputedStyle(el).visibility==='hidden') return false;
        if(cover.id && [el.dataset.id,el.dataset.fileid].includes(cover.id)) return true;
        const background=getComputedStyle(el).backgroundImage.replace(/^url\(["']?|["']?\)$/g,'');
        return [el.currentSrc,el.src,el.dataset.url,background].some(src=>{
          if(!src || !URL.canParse(src,document.baseURI)) return false;
          const url=new URL(src,document.baseURI);
          return url.hostname==='mmbiz.qpic.cn' && url.pathname.replace(/\/\d+$/,'')===key;
        });
      });
    },{root,items,cover},{polling:150});
    await item.asElement().click();
  }catch(err){
    if(err.name==='TimeoutError') throw Error('素材库未找到可点击的本次封面');
    throw err;
  }finally{
    await item?.dispose();
    await root.dispose();
  }
  await picker.getByText('下一步',{exact:true}).click();
  const crop=page.locator(dialogs).filter({hasText:/编辑封面|裁剪/}).last();
  await crop.getByText(/^(完成|确定|确认)$/).filter({visible:true}).click();
  await crop.waitFor({state:'hidden'});
}
async function fillArticle(page,spec,html,urls) {
  const title=page.locator('.ProseMirror[contenteditable="true"]:visible').filter({visible:true});
  const titleField=page.locator('#title .ProseMirror:visible,.js_title .ProseMirror:visible,[class*="title"] .ProseMirror:visible,.ProseMirror[data-placeholder*="标题"]:visible,.ProseMirror[aria-label*="标题"]:visible');
  const titleInput=await titleField.count()?titleField.first():page.locator('textarea#title:visible,input#title:visible');
  await titleInput.fill(spec.meta.title);
  const read=el=>('value' in el?el.value:el.innerText).trim();
  if(await titleInput.evaluate(read)!==spec.meta.title) throw Error('标题回读不一致');
  if(spec.meta.author) await page.locator('#author:visible,#js_author:visible,input[placeholder*="作者"]:visible').first().fill(spec.meta.author);
  await page.locator('#js_description:visible,#digest:visible,textarea[placeholder*="摘要"]:visible,textarea[placeholder*="选填"]:visible').first().fill(spec.meta.digest);
  const titleHandle=await titleInput.elementHandle();
  const editors=await title.elementHandles();
  const candidates=[];
  for(const el of editors) if(await el.evaluate((node,t)=>node!==t,titleHandle)) candidates.push(el);
  if(candidates.length!==1) throw Error('无法唯一定位正文编辑器');
  const body=candidates[0];
  const expected=await body.evaluate((el,html)=>{
    const parsed=new DOMParser().parseFromString(html,'text/html');
    const plain=parsed.body.textContent;
    el.focus();
    const range=document.createRange();range.selectNodeContents(el);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    const data=new DataTransfer();data.setData('text/html',html);data.setData('text/plain',plain);
    el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    return plain.replace(/\s+/g,'');
  },html);
  await page.waitForFunction(({el,expected,urls})=>{
    const images=Array.from(el.querySelectorAll('img:not(.ProseMirror-separator)'));
    return el.textContent.replace(/\s+/g,'')===expected && images.length===urls.length &&
      images.every((img,i)=>img.src===urls[i] && img.complete && img.naturalWidth>0);
  },{el:body,expected,urls});
}
function isDraftSave(response) {
  const u=new URL(response.url());
  return response.request().method()==='POST' && u.origin===platform &&
    u.pathname==='/cgi-bin/operate_appmsg' && ['create','update'].includes(u.searchParams.get('sub'));
}
async function draftFields(request) {
  const type=await request.headerValue('content-type');
  const bytes=request.postDataBuffer();
  if(!bytes || !type || !/^(?:multipart\/form-data|application\/x-www-form-urlencoded)(?:\s*;|$)/i.test(type)){
    throw Error('保存请求缺少可识别的表单');
  }
  return new Response(bytes,{headers:{'Content-Type':type}}).formData();
}
function verifyCover(fields, cover) {
  const hasOriginal=fields.has('cdn_url_back0');
  let matched=false;
  for(const [key,value] of fields){
    if(/^(?:fileid|file_id|thumb_media_id)0?$/.test(key)){
      if(!cover.id || value!==cover.id) throw Error('封面绑定的素材 ID 与本次上传不符');
      matched=true;
    }else if(/^(?:cdn|cover|thumb).*url.*0$/.test(key)){
      if(value==='' && /^cdn_(?:16_9|finder|video|235_1|3_4|1_1)_url0$/.test(key)) continue;
      // Check the submitted authority first. URL parsing drops explicit default ports.
      if(typeof value!=='string' || !/^https?:\/\/mmbiz\.qpic\.cn(?:[/?#]|$)/i.test(value) || !URL.canParse(value)){
        throw Error('封面绑定地址无效');
      }
      const url=new URL(value);
      url.protocol='https:';
      if(hasOriginal && key.startsWith('cdn_') && key!=='cdn_url_back0') continue;
      if(url.href!==cover.url) throw Error('封面绑定地址与本次上传不符');
      if(/^(?:cdn_url_back|cdn_url|cover_url|thumb_url)0$/.test(key)) matched=true;
    }
  }
  if(!matched) throw Error('保存请求中未确认封面绑定');
}
async function checkPreviewStatus(dialog) {
  const visibleText=await dialog.innerText();
  if(/已(?:经)?\s*(?:失效|过期)|(?:二维码|预览码)\s*(?:失效|过期|无效|不可用)|(?:加载|获取)(?:二维码)?失败/.test(visibleText)){
    throw Error('预览窗提示二维码失效或不可用');
  }
}
function decodesPreview(bytes) {
  const {data,width,height}=PNG.sync.read(bytes);
  const pixels=new Uint8ClampedArray(data.buffer,data.byteOffset,data.length);
  if(jsQR(pixels,width,height)) return true;
  if(width>512 || height>512) return false;
  const border=16, stride=2*width+2*border;
  const padded=new Uint8ClampedArray(stride*(2*height+2*border)*4).fill(255);
  for(let y=0;y<height;y++){
    const start=((2*y+border)*stride+border)*4;
    for(let x=0;x<width;x++){
      const offset=(y*width+x)*4;
      const rgba=pixels.subarray(offset,offset+4);
      padded.set(rgba,start+8*x);
      padded.set(rgba,start+8*x+4);
    }
    padded.copyWithin(start+stride*4,start,start+width*8);
  }
  return Boolean(jsQR(padded,stride,2*height+2*border));
}
async function openPreview(page) {
  await page.getByText('预览',{exact:true}).filter({visible:true}).last().click();
  const dialog=page.locator(dialogs).filter({hasText:/扫码预览/}).last();
  await dialog.waitFor();
  const deadline=Date.now()+8000;
  while(Date.now()<deadline){
    await checkPreviewStatus(dialog);
    const nodes=await dialog.locator('img:visible,canvas:visible').all();
    for(const node of nodes.length?nodes:[dialog]){
      if(decodesPreview(await node.screenshot({timeout:2000}))){
        await checkPreviewStatus(dialog);
        return;
      }
    }
    await page.waitForTimeout(250);
  }
  throw Error('预览窗未显示可解码的二维码');
}
export async function runDraft(args,{defaults={},connect=url=>chromium.connectOverCDP(url)}={}) {
  let v;
  try{v=parseArgs({args,options:{md:{type:'string'},html:{type:'string'},port:{type:'string'},'dry-run':{type:'boolean'},'open-preview':{type:'boolean'},help:{type:'boolean'}}}).values;}catch{throw Error(usage);}
  if(v.help){console.log(usage);return 0;}
  const md=v.md || defaults.md, html=v.html || defaults.html;
  if(!md || !html) throw Error(usage);
  const endpoint=v.port?'http://127.0.0.1:'+v.port:(process.env.WECHAT_CDP_URL || 'http://127.0.0.1:9225');
  let address;
  try{address=new URL(endpoint);}catch{throw Error('CDP 地址错误');}
  if(address.protocol!=='http:' || !['localhost','127.0.0.1','[::1]'].includes(address.hostname) || !address.port || address.pathname!=='/' || address.username || address.password || address.search || address.hash) throw Error('CDP 需要本机隔离端口');
  const spec=compile(md,html);
  if(fs.readFileSync(html,'utf8')!==spec.html) throw Error('HTML 与源稿不一致，请重新排版');
  if(v['dry-run']){
    console.log(JSON.stringify({mode:'dry-run',title:spec.meta.title,images:spec.images.length,cover:path.basename(spec.cover)}));return 0;
  }
  const browser=await connect(address.origin);
  const pages=browser.contexts().flatMap(c=>c.pages());
  const logged=pages.find(p=>{const u=new URL(p.url());return u.origin===platform && /^\d+$/.test(u.searchParams.get('token')||'');});
  if(!logged){console.error('NEED_QR_LOGIN 请在隔离浏览器登录公众号');return 2;}
  const token=new URL(logged.url()).searchParams.get('token');
  const page=await logged.context().newPage(); // The logged-in tab stays where it is.
  page.setDefaultTimeout(12000);
  const local=new Map();
  for(const file of new Set([spec.cover,...spec.images])) local.set(file,await decodeFile(page,file));
  if(local.get(spec.cover).size.join('x')!=='900x383') throw Error('封面尺寸须为 900×383');
  const edit=new URL('/cgi-bin/appmsg',platform);
  edit.search=new URLSearchParams({t:'media/appmsg_edit_v2',action:'edit',isNew:'1',type:'77',token,lang:'zh_CN'});
  await page.goto(edit.href,{waitUntil:'domcontentloaded'});
  if(new URL(page.url()).origin!==platform) throw Error('编辑器未在微信公众平台打开');
  const assets=new Map();
  for(const [file,image] of local) assets.set(file,await upload(page,token,image));
  const urls=spec.images.map(file=>assets.get(file).url);
  let index=0;
  const body=spec.bodyHtml.replace(/(<img\b[^>]*?\bsrc=")[^"]*(")/g,(_m,a,b)=>a+urls[index++].replace(/&/g,'&amp;')+b);
  if(index!==urls.length) throw Error('图片替换数量不一致');
  await fillArticle(page,spec,body,urls);
  await bindCover(page,assets.get(spec.cover));
  let saved;
  try {
    const [response]=await Promise.all([page.waitForResponse(isDraftSave,{timeout:20000}),page.getByText('保存为草稿',{exact:true}).filter({visible:true}).last().click()]);
    if(!response.ok()) throw Error('HTTP '+response.status());
    saved=await response.json();verifiedResponse(saved,'草稿保存');
    const fields=await draftFields(response.request());
    verifyCover(fields,assets.get(spec.cover));
  }catch(err){throw Error('保存未获确认，请先核对草稿箱再重试。'+err.message);}
  const id=saved.appMsgId ?? saved.appmsgid ?? saved.app_msg_id;
  if(!(typeof id==='string' || Number.isSafeInteger(id)) || !/^[1-9]\d*$/.test(String(id))){
    throw Error('保存回执 ret=0，但缺少草稿 ID 或 ID 无效。请核对草稿箱，勿重复新建。');
  }
  const result={appMsgId:String(id),ret:0,bodyImages:urls.length,coverBound:true};
  console.log(JSON.stringify(result));
  if(v['open-preview'] || defaults.preview){
    try{await openPreview(page);}catch(err){console.error('草稿 '+id+' 已保存，电脑端预览码待核对。请打开已有草稿，勿重复推送。'+(err.message.startsWith('预览窗')?err.message:''));return 3;}
    console.log('电脑端预览码已加载，手机验稿待确认。');
  }
  return 0;
}
// A CDP attachment is released by exiting this CLI. Never close the user's browser.
export function cli(args,options) {
  runDraft(args,options).then(code=>process.exit(code)).catch(err=>{
    console.error(String(err.message).replace(/([?&](?:token|ticket|key)=)[^&\s]+/gi,'$1[redacted]'));process.exit(1);
  });
}
if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) cli(process.argv.slice(2));

