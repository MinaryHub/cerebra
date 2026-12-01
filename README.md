<p align="center">
  <img src="./screenshots/app-icon.png" alt="Cerebra 3D App Icon" width="128" height="128" />
</p>

<h1 align="center">CEREBRA 3D</h1>

<p align="center">
  <strong>인간 뇌의 3D 해부학 · 감각·기억·판단 신경회로 · 인생의 희노애락 감정 시각화 웹앱</strong>
</p>

<p align="center">
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fknoxxr%2Fcerebra&project-name=cerebra-3d&repository-name=cerebra-3d">
    <img src="https://vercel.com/button" alt="Deploy with Vercel" />
  </a>
</p>

---

## 소개 (Overview)

**CEREBRA 3D**는 현대 뇌과학이 밝혀낸 인간 뇌의 구조와 작동 원리를 실시간 3D WebGL로 탐험하는 인터랙티브 신경과학 아틀라스입니다.  
빛과 촉감이 의식이 되는 0.1초의 감각 여정, 해마와 파페츠 회로가 추억을 새기는 기억 공고화, 전전두엽이 직관과 이성을 저울질하는 의사결정, 그리고 인생에서 마주하는 **희노애락(喜怒哀樂)**의 감정이 뇌 속 신경전달물질과 뇌파의 파동으로 피어나는 순간을 아름답고 과학적으로 시각화합니다.

---

## 스크린샷 (Screenshots)

> 모든 이미지는 실제 앱 화면입니다 (`screenshots/` 폴더, 데스크톱 1440×900 @2x · 모바일 iPhone 13).

### 1. 시각 인식 경로 — 안구·시신경 교차에서 V1·전전두엽까지 (투시 피질)
![시각 인식 경로](./screenshots/01-vision-pathway.jpg)

### 2. 기억 형성 · 파페츠 회로 (커넥톰 뷰)
![기억 형성 커넥톰](./screenshots/02-memory-circuit.jpg)

### 3. 희(喜 · 기쁨) — 도파민 보상회로 & 황금빛 상승 파동
![희 기쁨 감정 회로](./screenshots/03-emotion-joy.jpg)

### 4. 노(怒 · 분노) — 편도체 경보와 전전두엽 억제 갈등
![노 분노 감정 회로](./screenshots/04-emotion-anger.jpg)

### 5. 애(哀 · 슬픔) — 슬하 전대상피질(BA25) & 심해 청빛 공명
![애 슬픔 감정 회로](./screenshots/05-emotion-sorrow.jpg)

### 6. 반구 절개 해부 — 해마·편도체·시상·뇌량
![반구 절개 해부](./screenshots/06-split-limbic-anatomy.jpg)

### 7. 외피 해부 — 살아있는 조직처럼 렌더링한 대뇌 피질
![사실적 대뇌 피질](./screenshots/07-realistic-cortex.jpg)

### 8. 엽 구분 — 전두·두정·측두·후두엽
![대뇌 엽 구분](./screenshots/08-cortex-lobes.jpg)

### 9. 안구와 시각 전달로 — 시신경 · 시신경 교차 · 시삭
![안구와 시신경](./screenshots/09-eye-optic-nerve.jpg)

### 10. 소뇌 엽편과 뇌간 — 충부 · 수평열 · 기저동맥
![소뇌와 뇌간](./screenshots/10-cerebellum-brainstem.jpg)

### 11. 가이드 투어 — 감각에서 감정까지 자동 재생
![가이드 투어](./screenshots/11-guided-tour.jpg)

### 12. 감정 비교 — 신경전달물질 · 뇌파 · 관여 부위
![감정 비교](./screenshots/12-emotion-compare.jpg)

### 13. 모바일 — 하단 시트로 보는 상세 정보
<p>
  <img src="./screenshots/13-mobile.jpg" alt="모바일 화면" width="280" />
  <img src="./screenshots/14-mobile-sheet.jpg" alt="모바일 상세 시트" width="280" />
</p>

---

## 주요 기능 (Features)

### 01. 3D 뇌 해부학 아틀라스 (18개 핵심 영역)
- 도메인 워프 3D 노이즈 기반의 **대뇌 이랑(Gyri)·고랑(Sulci)**, **실비우스 고랑**, **중심고랑**, 수평 주름(Folia)이 살아있는 **소뇌**, 교뇌·연수 **뇌간**, **뇌량(Corpus Callosum)**, 그리고 심부 변연계(**시상 · 해마·뇌궁 · 편도체 · 측좌핵 · 시상하부 · 전대상피질 · 뇌섬엽**)를 정밀하게 3D로 구현했습니다.
- **안구와 시각 전달로**: 실제 비율의 안구(공막 혈관·홍채·동공·각막)가 전두엽 아래 안와 위치에 있고, 시신경 → 시신경 교차 → 시삭을 거쳐 시상(LGN)까지 이어집니다.
- 3D 뇌 위의 각 영역을 직접 클릭하거나 좌측 아틀라스에서 선택해 브로드만 영역, 주요 기능, 신경전달물질, 뇌과학 인사이트를 탐구할 수 있습니다.

### 02. 감각 · 기억 · 판단 신경전달 애니메이션
실제 신경 전도 지연 시간(`ms`)에 맞춘 단계별 전기 신호(활동전위 펄스)가 백질 섬유 경로를 따라 실시간으로 흐르며 우측 타임라인과 동기화됩니다.
- **시각 인식 경로** (안구·망막 광변환 → 시신경 교차 → 시삭 → 시상 LGN → 일차시각피질 V1 → 두정엽/측두엽 → 전전두엽)
- **촉각 · 체성감각 경로** (뇌간 → 시상 VPL → 일차체성감각피질 S1 → 뇌섬엽 & 운동피질 M1)
- **청각 · 언어 소통 경로** (뇌간 → 시상 MGN → 일차청각피질 A1 → 베르니케 → 궁상다발 → 브로카)
- **기억 형성 · 공고화** (연합피질 → 해마 ↔ 편도체 감정 태깅 → 뇌궁·파페츠 회로 → 신피질)
- **이성적 판단 · 의사결정** (편도체 직관 + 해마 기억 + 측좌핵 보상 → ACC 갈등 감지 → 전전두엽·OFC 숙고 → 운동 실행)

### 03. 인생의 희노애락(喜怒哀樂) 감정 시각화
- **희(喜 · 기쁨)**, **노(怒 · 분노)**, **애(哀 · 슬픔)**, **락(樂 · 즐거움과 평온)** 및 **인생의 깊은 순간(사랑과 설렘 · 경외와 깨달음)**을 감정별 고유 색채, 신경전달물질 입자 역학(도파민 상승, 노르에피네프린 폭발, 세로토닌 심해 드리프트, 엔도르핀·옥시토신 조화), 실시간 **EEG 뇌파 오실로스코프**, 그리고 선택형 **Web Audio API 신경 공명 사운드스케이프**로 체험합니다.

### 04. 4가지 3D 시각화 모드
- **투시 피질 (Translucent)**: 유리처럼 투명한 대뇌 피질 너머 심부 변연계와 신경 펄스 관찰
- **반구 절개 (Split)**: 우반구가 부드럽게 열리며 뇌량·시상·해마·편도체의 내측 구조를 온전히 노출
- **커넥톰 (Connectome)**: 뇌량·방사관·궁상속·하전두후두속·대상속·시방사 등 주요 백질 다발을 따라 그린 약 1,300개의 섬유를 실제 확산 MRI처럼 방향별 색(좌우=빨강, 앞뒤=초록, 위아래=파랑)으로 표현하고, 섬유를 따라 빛이 흐릅니다
- **외피 해부 (Cortex)**: 살아있는 뇌 조직처럼 렌더링 — 분홍빛 이랑, 깊은 고랑의 음영, 표면 혈관, 촉촉한 광택. 주요 고랑(중심·실비우스·상측두·전두·두정내 고랑)과 방향성 있는 이랑을 절차적으로 조형하고, 활성 피질 영역은 표면에서 빛납니다. **엽 구분** 토글로 전두·두정·측두·후두엽을 색으로 구분할 수 있습니다.

### 05. 탐색 · 학습 도구
- **실제 지연 시간 타임라인**: 각 단계의 길이가 실제 신경 전도 지연(ms)에 비례하며, `t = 65 ms · 슬로모션 ×40`처럼 경과 시간을 표시합니다. 단계 클릭(해당 단계로 이동 후 정지), ◀ ▶ 버튼, 막대 드래그로 시점을 자유롭게 이동합니다.
- **가이드 투어**: 감각 → 기억 → 판단 → 희노애락 9개 장면을 한 사이클씩 자동 재생합니다.
- **신경 신호 연출**: 신호가 다음 영역에 도달하는 순간 충격파 고리와 불꽃이 터지고, 활동전위 펄스는 혜성처럼 꼬리를 끕니다. 배경은 감정 색에 물드는 성운과 반짝이는 별입니다.
- **감정 비교**: 두 감정의 신경전달물질·뇌파·심박·관여 부위를 나란히 비교합니다.
- **장면 링크 공유**: 주소창이 항상 현재 장면(모드·항목·뷰·엽 구분·비교 대상)을 담고 있어, 링크 버튼 한 번으로 그대로 공유됩니다.
- **키보드**: `Space` 재생/정지, `←/→` 단계 이동, `1`–`4` 뷰 전환, `L` 라벨, `A` 자동 회전, `R` 시점 초기화, `O` 엽 구분, `M` 사운드, `T` 가이드 투어. 상단 탭은 화살표 키로 전환. 시스템의 '동작 줄이기' 설정을 따르면 자동 회전과 흔들림 효과가 꺼집니다.
- **사운드**: 회로·감정마다 다른 화음, 볼륨 조절, 단계가 바뀔 때마다 화음을 따라 올라가는 종소리.
- **모바일**: 상세 정보가 하단 시트로 제공되며, 뇌는 패널을 피해 빈 공간 중앙에 자동으로 맞춰집니다.
- **WebGL 미지원 환경**: 3D 없이도 목록·상세 정보·타임라인이 동작하는 2D 모드로 전환됩니다.

---

## 기술 스택 (Tech Stack)

- **3D Graphics**: Three.js (Procedural Anatomical Geometry, Custom Fresnel/Iridescent Glass & Tissue Shaders, DTI-style Tractography, UnrealBloomPass, Cinematic Grade Pass, OrbitControls)
- **Language & Build**: TypeScript, Vite 8
- **Styling**: Vanilla CSS (Glassmorphism, Responsive Layout)
- **Audio & Telemetry**: Native Web Audio API, HTML5 Canvas 2D Real-time EEG Oscilloscope

---

## 로컬 실행 및 Vercel 배포

```bash
# 의존성 설치
npm install

# 개발 서버 실행
npm run dev

# 프로덕션 빌드
npm run build
```

### Vercel 원클릭 배포
상단의 **Deploy with Vercel** 버튼을 클릭하거나, Vercel 대시보드에서 이 공개 저장소(`knoxxr/cerebra-3d`)를 Import하면 `vercel.json` 설정을 통해 즉시 배포됩니다.

---

## 라이선스 (License)

MIT License
