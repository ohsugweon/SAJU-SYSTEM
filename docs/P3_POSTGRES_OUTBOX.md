# P3: PostgreSQL 접수 알림 Outbox (외부 발송 미연결)

## 실제 개발 범위
- `src/notifications/postgres-outbox.js`: SERVICE 및 SMS_NOTICE 동의 검증, 이메일/SMS별 고유 INSERT, 원자적 `READY → CLAIMED`, 단일 `CLAIMED → SENT/FAILED/UNKNOWN` 전환, 발송 상태 조회.
- `tests/postgres-outbox.test.js`: GitHub Actions의 일회용 PostgreSQL 16에서 병렬 INSERT/CLAIM과 차단 조건 검증.
- 종전 `delivery_outbox` 스키마를 재사용하며 운영 DB 또는 Google 고객 데이터를 건드리지 않음.

## 중요한 안전 제한
- `SENT`는 발송 사업자가 요청을 수락했다는 의미일 뿐 수신자 단말 도달을 증명하지 않음.
- `UNKNOWN`은 자동 재시도 금지. 사업자 응답을 대조해야 함.
- 실제 호출과 외부 발송 없음. 실제 provider adapter, API 키와 발신번호, Oracle 고정 IP 확인은 추후.
- 개인정보 입력·암호화 저장/해독 및 문구 구성은 별도 검증 필요. 현재 Outbox에는 수신자 번호 및 내용이 포함되지 않음.
- 사주 결과서 이메일은 접수 안내와 다른 별도 승인 경로이며 여기서는 처리하지 않음.
- `CLAIMED` 이후 실제 발송 호출 전 프로세스 장애가 발생하면 수동 확인 없이 재전송하지 않음.
- 동의 철회가 `CLAIMED` 이후 발생할 경우 실제 발송 직전에 최신 동의를 재확인하는 공급자 호출 경계 검사가 추가로 필요.
- production에서는 개인정보 국외 이전 및 실제 SMS 발송 권한/발신번호/고정 IP 정책을 검증해야 함.

**이번 개발은 발송 엔진의 상태관리 단계이며 관리자 승인, 결제, 검수, 기존 Make 자동화는 변경하지 않음.**
