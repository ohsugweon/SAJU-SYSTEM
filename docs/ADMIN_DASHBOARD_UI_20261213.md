# 관리자 통합 조회 화면 개발 — 2026-12-13

구현: `src/admin/ui/admin.html`, `src/admin/ui/admin-dashboard.js`, `tests/admin-dashboard-ui.test.js`

- 명리(SAJU)·MBTI·심리상담(PSY) 집계 현황
- 상담 종류/상태 필터 조회
- 기존 서버 API `GET /api/admin/summary`, `GET /api/admin/cases` 사용
- 고객 이름·전화번호·출생정보·상담 원문 제외
- 텍스트 렌더링으로 HTML 삽입 방지, Same-Origin 요청, no-store 요청
- 읽기 전용. 실제 결제·승인·결과서 발송 기능 없음

**배포 금지 조건:** 현재 GitHub 저장소는 공개이므로 관리자 페이지를 GitHub Pages에 게시하지 않습니다. 실제 운영에서는 Oracle 서버의 관리자 인증·MFA를 먼저 실행한 뒤 HTML과 동일 출처의 API를 제공하고, 웹방화벽/접근제어/TLS/보안 헤더 및 세션 쿠키 구성을 완료해야 합니다.

**검증:** 별도 임시 작업 디렉터리에서 동일 설계에 대한 정적 테스트 6개 통과. 저장소에 등록한 테스트 스위트는 CI에서 추후 재실행 필요.

**미완료:** Oracle 컴퓨트·PostgreSQL 설치, 실제 세션 인증, DB 연동, 운영 데이터 연결. 기존 Make 설정/자동발송/고객 데이터 변경 없음.
