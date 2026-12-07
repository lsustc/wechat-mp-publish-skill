import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false });
const escape = md.utils.escapeHtml;
const style = {
  p: 'margin:0 0 16px;font-size:15px;line-height:1.75;text-align:left;',
  ul: 'padding-left:24px;margin:0 0 16px;', ol: 'padding-left:24px;margin:0 0 16px;',
  li: 'margin:0 0 10px;font-size:15px;line-height:1.75;',
  blockquote: 'margin:20px 0;padding:12px 14px 1px;border-left:4px solid #ddd;background:#f6f6f6;color:#666;',
  code: 'color:#ef7060;background:#f6f6f6;padding:2px 5px;border-radius:3px;font-family:Consolas,monospace;overflow-wrap:anywhere;',
  pre: 'margin:18px 0 24px;max-width:100%;box-sizing:border-box;padding:16px;overflow-x:auto;white-space:pre;background:#242426;color:#f4f4f4;font:13px/1.65 Consolas,monospace;border-radius:5px;text-align:left;',
  img: 'display:block;box-sizing:border-box;width:100%;height:auto;border:1px solid #eceef0;border-radius:4px;',
};
for (const name of ['paragraph_open','bullet_list_open','ordered_list_open','blockquote_open']) {
  md.renderer.rules[name] = (tokens, i, opts, env, renderer) => {
    tokens[i].attrSet('style', style[tokens[i].tag]);
    return renderer.renderToken(tokens, i, opts);
  };
}
md.renderer.rules.list_item_open = (tokens, i, opts, env, renderer) => {
  tokens[i].attrSet('style',style.li);
  return renderer.renderToken(tokens,i,opts)+'<section style="margin:0;padding:0;">';
};
md.renderer.rules.list_item_close = () => '</section></li>\n';
md.renderer.rules.code_inline = (tokens, i) => '<code style="'+style.code+'">'+escape(tokens[i].content)+'</code>';
md.renderer.rules.fence = md.renderer.rules.code_block = (tokens, i) =>
  '<pre style="'+style.pre+'"><code>'+escape(tokens[i].content.replace(/\n$/,''))+'</code></pre>\n';
md.renderer.rules.heading_open = (tokens, i) => {
  const tag = tokens[i].tag;
  if (tag === 'h2') return '<h2 style="margin:32px 0 16px;background:#fbfbfb;font-size:16px;"><span style="display:inline-block;max-width:100%;box-sizing:border-box;padding:9px 27px 9px 15px;line-height:1.5;background:#212122;color:white;border-bottom-right-radius:36px;">';
  if (tag === 'h3') return '<h3 style="margin:26px 0 14px;border-top:1px solid #ddd;font-size:17px;"><span style="display:inline-block;border-top:2px solid #212122;padding-top:6px;">';
  return '<'+tag+'><span>';
};
md.renderer.rules.heading_close = (tokens, i) => '</span></'+tokens[i].tag+'>\n';

export function localFile(base, src) {
  const decoded = decodeURIComponent(src);
  if (/^[a-z][a-z\d+.\-]*:|^[\\/]|[?#\0]/i.test(decoded)) throw Error('仅支持本地相对图片路径：'+src);
  const file = path.resolve(base, decoded);
  if (!/\.(?:png|jpe?g)$/i.test(file) || !fs.statSync(file,{throwIfNoEntry:false})?.size) throw Error('PNG/JPEG 图片缺失或无效：'+src);
  return file;
}
md.renderer.rules.image = (tokens,i,opts,env) => {
  const t = tokens[i];
  const file = localFile(env.base, t.attrGet('src'));
  env.images.push(file);
  const relative = path.relative(env.outputDir,file).split(path.sep).map(encodeURIComponent).join('/');
  return '<img style="'+style.img+'" src="'+escape(relative)+'" alt="'+escape(t.content)+'">';
};

export function compile(input, output) {
  const raw = fs.readFileSync(input,'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
  const header = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(raw);
  if (!header || !header[2].trim()) throw Error('缺少 frontmatter 或正文');
  const meta = {};
  for (const line of header[1].split('\n')) {
    const field = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!field) throw Error('frontmatter 格式错误：'+line);
    meta[field[1]] = field[2].trim();
  }
  for (const key of ['title','digest','cover']) if (!meta[key]) throw Error('缺少 '+key);
  if ([...meta.title].length>64 || [...meta.digest].length>120) throw Error('标题超过64字符或摘要超过120字符');
  const env = {base:path.dirname(path.resolve(input)), outputDir:path.dirname(path.resolve(output)),images:[]};
  const cover = localFile(env.base,meta.cover);
  const tokens = md.parse(header[2],env);
  for (let i=1;i<tokens.length-1;i++) {
    const t=tokens[i];
    if (t.type!=='inline' || t.children?.length!==1 || t.children[0].type!=='image' || tokens[i-1].type!=='paragraph_open') continue;
    tokens[i-1].type='html_block';
    tokens[i-1].content='<figure style="margin:24px 0;">';
    tokens[i+1].type='html_block';
    tokens[i+1].content='<figcaption style="margin-top:5px;color:#888;font-size:13.5px;text-align:center;">'+escape(t.children[0].content)+'</figcaption></figure>';
  }
  const content = md.renderer.render(tokens,md.options,env);
  const bodyHtml = '<section id="nice" style="font:15px/1.75 -apple-system,BlinkMacSystemFont,Segoe UI,Microsoft YaHei,sans-serif;color:#1a1a1a;text-align:left;overflow-wrap:break-word;">'+content+'</section>';
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(meta.title)+'</title></head><body style="max-width:680px;margin:auto;padding:24px 16px;background:white;font-family:Microsoft YaHei,sans-serif;"><header><h1 style="font-size:25px;line-height:1.4;margin:0 0 8px;">'+escape(meta.title)+'</h1><p style="color:#777;margin:0 0 28px;">'+escape(meta.author||'')+'</p></header>'+bodyHtml+'</body></html>';
  return {meta,cover,images:env.images,bodyHtml,html};
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  try {
    const { values } = parseArgs({options:{input:{type:'string'},out:{type:'string'}}});
    if (!values.input || !values.out || path.resolve(values.input)===path.resolve(values.out)) throw Error('用法：--input article.md --out article.html');
    const {html}=compile(values.input,values.out);
    fs.mkdirSync(path.dirname(values.out),{recursive:true});
    fs.writeFileSync(values.out,html);
  } catch(err) { console.error(err.message); process.exitCode=1; }
}
