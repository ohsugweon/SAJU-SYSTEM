# P17 — 실제 Make 실행 조회 계약과 장애시 재시도 제한

## 확인된 Make 인터페이스
- Make 커넥터 `scenario_execution_get({scenarioId,executionId})`는 `executionId`를 **32자리 소문자 16진수 문자열**로 요구하며, `execution.status`로 success/running/warning/error를 반환한다.
- 실행 결과의 `outputs`는 실제 시나리오의 선언에 따라 없을 수 있다. 단순 success만으로 특정 SAJU 상담번호의 검증된 결과임을 판단할 수 없다.
- `scenario_execution_list`로 실행 목록을 읽을 수 있지만 개인정보와 무관한 실행 ID라도 해당 고객의 내부 이력일 수 있으므로, 이 단계에서는 실고객 실행내역을 열람하거나 복사하지 않았다.

## 이번 개발
- `src/integration/make-execution-reader.js`: 신뢰된 읽기 전용 Make 클라이언트 공급자를 사용하는 실행 조회 계약. 케이스·단계·시나리오 식별자, 실행 상태, 상담번호에 묶인 출력 지문 검증.
- `tests/make-execution-reader.test.js`: 오류·미실행·실패·누락 출력·실행 ID 불일치, 재시도 차단.
- Make 실행 재호출이나 scenario_run / replay 기능이 **없음**.
- 503/미확정 결과는 원 시나리오를 재실행하지 않고 조회·수동 대조 우선.

## 검수에서 확인한 실제 호환성 차단
P15의 `signed-make-receipt.js` 및 `make_relay_receipts`는 Make 실행 ID가 양의 **정수**라고 가정하고 있어, 실제 Make 커넥터가 제공하는 **32자리 16진수 문자열 ID**와 맞지 않는다. 따라서 P17에서 **이전 단계의 호환성 오류를 확인**했고, 이 문제를 해결하기 전까지 P15 서명/저장 연동을 허용하지 않는다.

## 운영 이전 필요
- Make API 실제 인증을 사용하는 읽기 전용 릴레이 공급자 구현.
- Make 시나리오별 `outputs`에 상담번호와 검증용 지문이 실제 존재하는지 (실제 고객 원문을 복사하지 않고) 확인.
- P15의 실행 ID 스키마/서명 규격/정수 검증을 모두 불투명 식별자로 이전하고 회귀 테스트.
- 실제 HTTP/TLS/mTLS, 키관리, 관리자 승인·은행 확인·문서 수동 검수.
- 기존 Make·Google 설정/개인정보와 실발송은 변경하지 않음.

현재 상태는 읽기 전용 클라이언트 인터페이스와 합성시험이다. 실제 Make API 호출이 성공했다는 뜻이 아니다.
