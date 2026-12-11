#!/usr/bin/env python3
"""Sync shared navigation/footer into static pages. No dependencies."""
from pathlib import Path
import re
ROOT=Path(__file__).resolve().parents[1]
for page in sorted((ROOT/'dist').glob('*.html')):
    content=page.read_text(encoding='utf-8')
    for part in ('header','footer'):
        block=(ROOT/'templates'/f'{part}.html').read_text(encoding='utf-8').strip()
        if part=='header':
            block=re.sub(rf'(<a(?: class="nav-join")? href="{re.escape(page.name)}")',r'\1 aria-current="page"',block)
        content,count=re.subn(rf'<!-- shared:{part}:start -->.*?<!-- shared:{part}:end -->',lambda _:f'<!-- shared:{part}:start -->\n{block}\n<!-- shared:{part}:end -->',content,flags=re.S)
        if count!=1:raise SystemExit(f'{page.name}: expected one {part} marker')
    page.write_text(content,encoding='utf-8')
print('Shared layout updated.')
