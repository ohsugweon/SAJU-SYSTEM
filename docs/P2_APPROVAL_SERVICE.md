# P2 승인 서비스 구현 (서버 미배포)

- `src/admin/approval-service.js`: DB 트랜잭션 내 상담 행 잠금, 최신 서비스 동의 확인, 유료 상품의 독립적인 입금 증빙 조회, PDF 검수 여부, 상태 조건부 변경, 감사 기록.
- `db/migrations/002_verified_payments.sql`: 은행 입금 확인 증거 테이블.
- `tests/approval-service.test.js`: 가상 DB 테스트 11개.

## 접근제한
요청 JSON의 관리자/입금 승인 표시를 신뢰하지 않습니다. `authenticate(request)`는 **서버에서 인증된 세션과 MFA**를 검증한 객체를 반환해야 합니다. 미인증 또는 비정상 상품코드는 실패 처리합니다.

## 정책·유의사항
- 신규 DB의 상품 코드 `PAID_DETAIL` / `PAID_DEEP` / `FREE_BASIC` / `TRIAL_DETAIL` / `TRIAL_DEEP`는 **설계상 코드**입니다. 기존 Google Forms/Make 상품명과 연결 매핑을 실데이터 없이 확인 후 확정해야 합니다.
- `VERIFIED` 거래 기록을 추가하는 운영 API는 아직 없습니다. 은행 계좌 실제 입금 확인을 자동으로 수행하는 기능이 아닙니다.
- 보고서 확인은 승인된 PDF 메타데이터 확인이며 실제 원본 PDF 내용·해시 일치를 재검증하는 기능은 아닙니다.
- UI/HTTP 변경 API와 운영 관리자 세션 공급자도 아직 없습니다.
- PostgreSQL에서 실제 마이그레이션 실행, 경합 통합 테스트, 실제 서명·접근 감사는 필요합니다.
- 기존 Google Sheets·Make·고객정보·자동발송 OFF는 변경하지 않았습니다.
