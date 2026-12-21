// Renders article.md into preview.html (an approximation of the LinkedIn article layout).
import { readFileSync, writeFileSync } from 'node:fs';
const md = readFileSync(new URL('./article.md', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->\s*/g, '');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
const out = []; const lines = md.split('\n'); let list = null;
const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (l.startsWith('```')) { close(); const buf = []; while (!lines[++i].startsWith('```')) buf.push(lines[i]); out.push(`<pre>${esc(buf.join('\n'))}</pre>`); continue; }
  let m;
  if ((m = /^\[Image: (\S+) — (.+)\]$/.exec(l))) { close(); out.push(`<figure><img src="${m[1]}" alt=""><figcaption>${inline(m[2])}</figcaption></figure>`); }
  else if ((m = /^(#{1,2}) (.+)/.exec(l))) { close(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
  else if ((m = /^- (.+)/.exec(l))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
  else if ((m = /^\d+\. (.+)/.exec(l))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
  else if (l === '---') { close(); out.push('<hr>'); }
  else if (l.trim()) { close(); out.push(`<p>${inline(l)}</p>`); }
  else close();
}
close();
writeFileSync(new URL('./preview.html', import.meta.url), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Parley · LinkedIn article preview</title><style>
body{margin:0;background:#f4f2ee;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;color:#191919}
main{max-width:744px;margin:24px auto;background:#fff;border-radius:8px;box-shadow:0 0 0 1px rgba(0,0,0,.08);padding:0 0 40px}
.cover{width:100%;display:block;border-radius:8px 8px 0 0}
.in{padding:0 48px}
h1{font-size:34px;line-height:1.2;margin:28px 0 12px}
h2{font-size:24px;margin:36px 0 8px}
p,li{font-size:18px;line-height:1.6}
figure{margin:28px 0}figure img{width:100%;border-radius:4px;display:block}
figcaption{font-size:14px;color:#666;text-align:center;margin-top:8px}
pre{background:#0b1322;color:#cfe8ff;padding:16px;border-radius:6px;white-space:pre-wrap;font-size:14px}
code{background:#eef1f5;padding:1px 5px;border-radius:4px;font-size:15px}
hr{border:0;border-top:1px solid #e5e5e5;margin:28px 0}
</style></head><body><main><img class="cover" src="cover.png" alt=""><div class="in">${out.join('\n')}</div></main></body></html>`);
console.log('preview.html written');
