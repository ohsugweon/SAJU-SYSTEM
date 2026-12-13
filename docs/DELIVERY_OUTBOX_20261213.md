# 접수 알림 발송 상태 관리 설계 — 2026-12-13

이번 작업은 SOLAPI IP 등록 대기 중 진행한 **비발송 구현**입니다.

## 파일
- `src/notifications/delivery-outbox.js`: 이메일/SMS 채널별 상태 판단 순수 함수
- `tests/delivery-outbox.test.js`: 7개 단위 검증

## 상태
READY → CLAIMED → SENT / FAILED / UNKNOWN.
- SENT: 재발송 금지.
- CLAIMED/UNKNOWN: 자동 재시도 금지, 운영자 대조 필요.
- FAILED: 확인 후 재시도 정책 결정.
- 두 채널은 `SAJU-{번호}:INTAKE:{채널}:v1`로 분리.
- 결과서 발송은 INTAKE가 아닌 별개의 승인 사건이며 이 모듈에 포함되지 않음.

## 본격 연동 전 필수
1. Make Data Store 또는 Oracle DB에 발송키별 유일성 제약과 원자적 compare-and-set 구현.
2. Make `SAJU-01`(비활성)과 `SAJU-EVENT`(요청형) 중 고객 신규 접수의 단일 진입점 확정.
3. 실제 신청서의 SMS 알림 수신 동의 및 전화번호 필드 확인.
4. SMS 공급자 발신번호 인증, 고정 공인 IP 제한, 해외 IP 접근 정책 확인.
5. 발송 사업자의 수락 응답과 실제 통신사 도달 확인을 구분.
6. 합성 입력 데이터로 통합테스트 후 관리자 승인.
7. API Key는 코드/GitHub에 넣지 않고 비밀 관리 서비스에만 저장.

**비고:** 순수 함수는 네트워크 발송, 영구 저장, 원자적 잠금이나 중복 방지를 스스로 실행하지 않습니다. 원본 Make/Google/고객 자료/자동발송 OFF는 변경하지 않았습니다.
