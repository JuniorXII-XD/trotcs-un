#!/usr/bin/env python3
"""Validate static links/assets, landmarks, image labels and auth form defaults. vendor/supabase.js is a build output."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit,unquote
import re,json,subprocess
ROOT=Path(__file__).resolve().parents[1];DIST=ROOT/'dist'
class Page(HTMLParser):
    def __init__(self,text):
        super().__init__();self.nodes=[];self.feed(text)
    def handle_starttag(self,tag,attrs):self.nodes.append((tag,dict(attrs)))
pages={p:Page(p.read_text(encoding='utf-8')) for p in DIST.rglob('*.html')};errors=[];links=0
for p,doc in pages.items():
    ids=[a['id'] for _,a in doc.nodes if 'id' in a]
    if len(ids)!=len(set(ids)):errors.append(f'{p.name}: duplicate IDs')
    if p.parent==DIST:
        if sum(t=='h1' for t,a in doc.nodes)!=(2 if p.name in ('admin.html','members.html') else 1):  # studio pages: one h1 in the gate state, one in the app state (mutually exclusive)
            errors.append(f'{p.name}: expected one h1')
        if sum(t=='main' for t,a in doc.nodes)!=1:errors.append(f'{p.name}: missing main landmark')
        if not any(t=='html' and a.get('lang')=='th' for t,a in doc.nodes):errors.append(f'{p.name}: missing Thai language')
    for tag,a in doc.nodes:
        if tag=='img' and 'alt' not in a:errors.append(f'{p.name}: missing alt')
        values=[a[k] for k in ('href','src') if a.get(k)]
        if a.get('srcset'):values += [x.strip().split()[0] for x in a['srcset'].split(',')]
        for v in values:
            u=urlsplit(v)
            if u.scheme or u.netloc:continue
            links+=1
            if v=='#':errors.append(f'{p.name}: empty anchor')
            target=(DIST/unquote(u.path.lstrip('/')) if u.path.startswith('/') else p.parent/unquote(u.path)).resolve() if u.path else p
            if v=='vendor/supabase.js' or (v=='config.js' and target==(DIST/'config.js').resolve()):
                if v=='vendor/supabase.js':continue
            if not target.exists():errors.append(f'{p.name}: missing {v}')
            elif u.fragment and target in pages and not any(a.get('id')==unquote(u.fragment) for _,a in pages[target].nodes):errors.append(f'{p.name}: missing fragment {v}')
    if p.name in ('login.html','register.html','forgot-password.html','reset-password.html'):
        # Forms stay inert until JS confirms the backend is configured: every auth form must sit in a disabled fieldset.
        if not any(t=='fieldset' and 'disabled' in a for t,a in doc.nodes):errors.append(f'{p.name}: auth fieldset must start disabled')
    if p.parent==DIST and p.name not in ('auth-callback.html',):
        srcs=[a.get('src','') for t,a in doc.nodes if t=='script']
        for need in ('config.js','vendor/supabase.js','js/backend.js','js/auth-ui.js'):
            if need not in srcs:errors.append(f'{p.name}: missing shared script {need}')
for p in DIST.rglob('*.css'):
    for v in re.findall(r'url\([\'\"]?([^\)\'\"]+)',p.read_text(encoding='utf-8')):
        if not urlsplit(v).scheme and not (p.parent/v).exists():errors.append(f'{p.name}: missing CSS resource {v}')
for p in DIST.rglob('*.js'):
    result=subprocess.run(['node','--check',str(p)],capture_output=True,text=True,encoding='utf-8')
    if result.returncode:errors.append(result.stderr)
result={'pages':len(pages),'main_pages':sum(p.parent==DIST for p in pages),'local_references':links,'errors':errors}
print(json.dumps(result,ensure_ascii=False,indent=2))
raise SystemExit(bool(errors))
