# P10 관리자 조회·승인 API 통합 경계 (소스 준비, 운영 미배포)

- `src/admin/gateway.js`: 기존 P9 인증 경계를 기존 P1 조회 API 및 P2 승인 서비스에 연결.
- `tests/admin-gateway.test.js`: 인증 실패/CSRF/Origin/요청 본문 차단 및 조회 API 합성 시험.
- 운영용 웹서버, HTTPS 종단, 로그인·MFA 제공기관 및 안전한 세션 검증기는 아직 없음.

보안 요구 사항:
1. `verifySession`은 서버에서 서명·토큰 수명·MFA를 확인한 결과만 제공; HTTP 헤더나 사용자 제공 JSON을 신뢰하지 않음.
2. `checkCsrf`는 서버 세션에 묶인 토큰 및 SameSite, Origin 정책을 실제 검증해야 함.
3. 중요 변경은 POST 고정 경로만 허용하고 JSON 본문·쿼리에서 임의 승인 플래그를 받지 않음.
4. P2 실제 변경 경로는 내부 DB 행 잠금, 사용자 동의, 결제 증빙, 검수 상태를 확인한 뒤 처리.
5. 운영 단계에는 관리자 감사·rate limiting·키 순환·TLS/쿠키 정책·PDF 해시 대조·철회/발송 경합 방지가 추가 필수.
6. GitHub 저장소 공개 상태이므로 개인정보·키·비밀번호를 넣지 말 것.

이번 단계에는 네트워크 listener, 운영 API 배포, 고객 DB 연결, 실제 발송이나 Make/Google 설정 변경 없음. 단위 테스트 성공은 운영 인증 서비스 완성을 증명하지 않음.
