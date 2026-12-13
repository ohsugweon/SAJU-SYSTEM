# 통합 관리자 읽기 전용 API — 준비 구현

**운영 배포 전 단계입니다.** GitHub 소스만 등록했으며 실제 HTTP 서버, DB, 관리자 인증/로그인, Oracle 인스턴스에 아직 연결되지 않았습니다.

## 코드
- `src/admin/read-api.js`: 외부에서 인증 어댑터와 PostgreSQL 연결을 주입받는 Node.js HTTP 요청 핸들러.
- `tests/admin-read-api.test.js`: 가상 DB 및 사용자에 대한 Node 테스트 10개.
- `src/admin/policy.js`의 권한 검사 재사용.

## 조회 경로
- `GET /api/admin/summary`: 서비스별/상태별 건수 요약
- `GET /api/admin/cases?kind=SAJU&status=RECEIVED&limit=25`: 고객 식별정보를 제외한 조회. 종류 및 상태 필터와 최대 100건 제한.
- 사용자가 전달하는 `before` 값은 현재 시각 커서이므로 동일 시각 항목에 대한 완전한 키셋 페이지네이션은 후속 개발 대상.

## 보안조건
1. 관리자 로그인과 MFA가 **서버에서 직접 검증된** `authenticate(req)`를 제공하지 않으면 시작조차 하지 못하도록 구성.
2. 클라이언트 헤더에 지정한 role, MFA 상태를 신뢰하지 않음.
3. DB SQL은 매개변수 사용, 기본 목록은 제한된 메타데이터만 반환.
4. 민감정보 암호문/출생정보/이메일/상담내용은 목록에 포함하지 않음.
5. 응답은 `cache-control: no-store`. DB 오류는 외부로 노출하지 않음.
6. 네트워크 노출 전 TLS, 세션 CSRF/쿠키 보안, rate-limit, 관리자 활동 감사로그, 계정 잠금, 보안 검증 필수.
7. 인증·조회 이력에 대한 최소 로깅과 개인정보 국외 이전 관련 적법성 확인 후 운영 연결.

## 다음
- 실제 IdP/세션 검증, Oracle VM PostgreSQL 연결을 배포 환경별 시크릿으로 구성
- 가상 PostgreSQL에 마이그레이션 후 통합 조회 검증
- 읽기 전용 관리자 화면 연결
- 결제 및 결과서 승인 API는 별도 개발; 본 API는 읽기 전용
- 기존 Make/Google/SOLAPI 운영 설정은 변경하지 않음
