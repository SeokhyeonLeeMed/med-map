"""대학 학과 탭 로고를 public/logos/univ/<id>.svg 로 복사한다.

출처는 data/curation/univ-logos.json. 모두 SVG 원본이며, <image>(비트맵)나 <script> 가 든 파일은 거부한다.
python -I scripts/univ_logos.py
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'data' / 'curation' / 'univ-logos.json'
OUT = ROOT / 'public' / 'logos' / 'univ'
SRC_DIR = Path(os.environ.get('MEDMAP_UNIV_LOGO_DIR', Path.home() / 'Pictures' / 'svg 모음'))
CACHE = ROOT / '.cache' / 'univ' / 'logos'


def main() -> None:
    sys.stdout.reconfigure(encoding='utf-8')
    logos = json.loads(MANIFEST.read_text(encoding='utf-8'))['logos']
    OUT.mkdir(parents=True, exist_ok=True)
    for uid, e in logos.items():
        src = SRC_DIR / e['file'] if 'file' in e else CACHE / e['cache']
        if not src.exists():
            sys.exit(f'{uid}: 원본이 없습니다 — {src}')
        text = src.read_text(encoding='utf-8')
        if '<svg' not in text or '<image' in text or '<script' in text.lower():
            sys.exit(f'{uid}: 순수 SVG 가 아닙니다 — {src}')
        (OUT / f'{uid}.svg').write_text(text, encoding='utf-8', newline='\n')
        print(f'{uid:8s} ← {src.name} ({len(text) // 1024} KB)')


if __name__ == '__main__':
    main()
