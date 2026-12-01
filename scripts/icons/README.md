# 앱 아이콘 생성

`make_svg.py`가 아이콘 원본 SVG를 만들고, `render.cjs`(Playwright)가 각 크기의 PNG로 렌더링합니다.

- `detailed`: 192/512 PWA 아이콘, README 아이콘 (`screenshots/app-icon.png`)
- `small`: 파비콘(SVG, 16/32/48/64, `.ico`). 작은 크기에서 뭉개지지 않도록 세부 고랑을 생략하고 선을 굵게 그립니다.
- `maskable`: 배경이 가장자리까지 차는 정사각형. 안드로이드 maskable 아이콘과 Apple touch 아이콘에 쓰며, 뇌는 가운데 안전 영역 안에 둡니다.

```bash
python3 scripts/icons/make_svg.py detailed > /tmp/icon.svg
python3 scripts/icons/make_svg.py small > public/icon.svg
python3 scripts/icons/make_svg.py maskable > /tmp/icon-maskable.svg
node scripts/icons/render.cjs /tmp/icon.svg 512 public/icon-512.png   # 크기별로 반복
```
