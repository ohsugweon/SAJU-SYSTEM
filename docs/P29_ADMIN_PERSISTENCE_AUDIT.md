# P29 — PostgreSQL 관리자 권한·세션 저장·감사·강제 로그아웃

## 실제 구현
- `db/migrations/007_admin_authority_sessions.sql`: 사용자 ID·역할·활성화·세션 최소 인증시각, 해시된 세션/CSRF 값, 만료/폐기 상태 및 관리자 권한 변경 감사 테이블.
- `src/security/postgres-admin-store.js`: 기존 P11 `store.put/get/del`와 P28 `readAuthority` 인터페이스에 맞춰 PostgreSQL 저장소를 구현. 활성 관리자·최신 역할·인증시각·세션 만료를 매 조회마다 검사한다.
- `src/security/admin-authority-change.js`: 인증된 OWNER·MFA·최근 인증을 요구하며, 대상 관리자 권한 변경·비활성화·강제 로그아웃을 단일 트랜잭션에서 세션 폐기 및 감사 기록과 함께 처리한다. 마지막 활성 OWNER는 비활성화·강등할 수 없도록 방어한다.
- `tests/p29-admin-postgres.test.js`: 일회용 PostgreSQL 16에서 세션 발급 후 별도 애플리케이션 인스턴스 조회, 권한 변경에 따른 세션 차단, 데이터베이스 감사, 마지막 OWNER 보호, 강제 로그아웃 시험.

## 검증 한계
- 관리자 계정은 `synthetic-owner`, `synthetic-reviewer` 등 가상의 ID만 사용했다.
- **실제 OIDC/IdP의 JWT 서명·nonce·audience·issuer/MFA 검증은 여전히 주입형 미구현**이다. 실제 로그인/로그아웃 HTTP 엔드포인트와 보안 쿠키 전달·비밀키 운영, 권한 부여 GUI도 미구현.
- 실제 운영에서는 권한 저장소와 세션 저장소의 트랜잭션 격리·복구/HA, 대량 세션 정리·삭제 정책, 동시 관리자 변경, audit log 모니터링/변조 방지, 최종 관리자 계정 개설 및 MFA 가 필요하다.
- OWNER 행위자의 활성 세션과 역할도 매 요청 시 OIDC+P28 권한 게이트를 재검사해야 한다. 변경 서비스에 전달하는 actor가 요청 헤더에서 직접 유래해서는 안 된다.
- 코드는 공개 GitHub에 있고 관리자 세션/자격증명/실고객 상담 자료는 절대로 저장하지 않는다.

## 운영
이번 작업은 OCI/실운영 DB에 스키마를 적용하거나 실제 관리자 계정을 생성하지 않았고, 실고객 이메일/SMS 또는 Make/Google 변경을 수행하지 않았다. P21의 `releaseApproved=false`는 유지한다.
