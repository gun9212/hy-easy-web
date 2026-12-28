# HY-Easy

한양대학교 HY-WEP 현장실습 공고를 한곳에서 검색하고 비교하며 지원 일정을 관리하는 학생용 웹 서비스입니다.

> 한양대학교 공식 서비스가 아닙니다. 지원은 반드시 HY-WEP 원문에서 합니다.

- 사이트: https://hy-easy.vercel.app (`@hanyang.ac.kr` Google 계정으로 로그인)
- 이 저장소에는 웹의 코드(화면과 서버 API)만 있습니다. 공고를 모으는 프로그램, DB 구조, 서버 설정, 실제 공고 자료는 들어 있지 않습니다.

## 화면

회사와 공고는 모두 가상입니다.

**공고 목록**: 마감이 가까운 순서로 묶어 보여 주고, 내 전공과 관련된 공고를 표시합니다.

![공고 목록. 마감이 3일 안, 일주일 안인 공고가 묶여 있고 전공과 관련된 공고에 표시가 붙어 있다](docs/images/list.png)

| 공고 상세 | 비교 |
| --- | --- |
| ![공고 상세 창. 마감, 지원 가능 여부, 지원비, 경쟁률, 실습내용이 보인다](docs/images/detail.png) | ![공고 세 개를 직군, 마감, 경쟁률, 지원비로 나란히 비교한 표](docs/images/compare.png) |

**지원 플래너**: 한 번에 한 기업만 지원할 수 있는 규칙에 맞춰, 다음 공고에 지원할 수 있는지 계산합니다.

![지원 플래너. 예상 탈락 처리 시각을 넣으면 다음 공고에 조건부로 지원할 수 있다고 알려 준다](docs/images/planner.png)

**휴대폰**

<p>
  <img src="docs/images/phone-list.png" width="300" alt="휴대폰에서 본 공고 목록">
  <img src="docs/images/phone-detail.png" width="300" alt="휴대폰에서 본 공고 상세">
</p>

## 기능

- **공고 목록**: 직군, 지역, 기간, 지원금, 모집 범위로 거르고 최신순, 마감순, 지원금순, 경쟁률순으로 정렬합니다. 내 전공을 고르면 지원 대상인지 우대하는지 공고마다 표시합니다.
- **공고 상세와 비교**: 마감과 지원 가능 여부, 핵심 조건, 원문을 보여 주고 공고를 최대 4개까지 나란히 비교합니다.
- **지원 플래너**: 관심 공고와 지원 상태를 기록하고 다음에 지원할 수 있는 때를 계산합니다.
- **관리자 화면**: 수집 상태, 직군 분류 검토, 사용 현황을 봅니다.

## 기술

| 영역 | 사용한 것 |
| --- | --- |
| 화면 | Next.js 16 App Router, React 19, Astryx UI |
| 로그인과 DB | Supabase Auth(Google), Postgres와 행 단위 접근 제한 |
| 직군 분류 | Anthropic Claude. 연락처로 보이는 표기가 남은 공고는 보내지 않습니다 |
| 배포 | GitHub Actions 검사 뒤 Vercel |

색, 글꼴, 간격 규칙은 [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md)에 있습니다.

## 실행

Node.js 22가 필요합니다.

```bash
npm ci
npm run dev     # http://127.0.0.1:3000
```

설정 없이 실행하면 로그인 화면에서 가상 공고로 만든 예시를 볼 수 있습니다. 로그인한 뒤의 화면을 쓰려면 Supabase 프로젝트가 필요하고, `.env.example`을 `.env.local`로 복사해 값을 채웁니다. DB 구조는 이 저장소에 없습니다.

| 명령 | 내용 |
| --- | --- |
| `npm run check` | lint, Prettier, 타입 검사, 테스트 |
| `npm run build` | 프로덕션 빌드 |

## 이 저장소가 갱신되는 방식

운영 저장소의 `main`이 바뀌면 공개할 파일만 자동으로 복사됩니다. 여기에 직접 올린 변경은 사이트에 반영되지 않으므로, 의견이나 오류는 Issues에 남겨 주세요.

## 라이선스

[MIT](LICENSE). 단, `public/fonts/pretendard/`의 Pretendard 글꼴은 [SIL Open Font License 1.1](public/fonts/pretendard/LICENSE.txt)을 따릅니다.
