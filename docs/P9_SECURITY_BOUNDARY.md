# P9 통합 인증 경계 및 보안 정책 검증

**상태:** 안전한 보안 경계 라이브러리만 구현. Oracle 서버·로그인·실고객 API에는 배포하지 않음.

## 구성
- `src/security/request-boundary.js`: 서버측 인증 결과 검증, 만료·MFA·역할별 권한, 중요 상태 변경의 최근 인증, 정확한 HTTPS Origin, CSRF 검증 공급자 강제.
- `tests/request-boundary.test.js`: 위조된 사용자 헤더, 세션 만료, 관리자 역할 변경, 외부 Origin, CSRF, 무단 POST 등 합성 테스트.

## 운영상 중요한 한계
1. `verifySession(req)`는 서명·세션·토큰·MFA 상태를 **실제 인증 제공기관에서 검증**해야 하며 본 모듈 자체가 인증을 구현하지 않음.
2. `checkCsrf(req, verifiedSession)`는 세션에 결합된 암호학적으로 안전한 CSRF 토큰을 검증해야 함. 임의 TRUE 반환 금지.
3. 앞서 구현한 `src/admin/read-api.js`, `src/admin/approval-service.js` 및 `src/privacy/retention-review.js`는 이 경계의 검증을 받은 서버 객체를 공급받도록 통합해야 함. 아직 배포 수준 연결 코드는 없음.
4. 실제 서비스는 TLS 종단, secure/HttpOnly/SameSite 쿠키, 세션 해지·재인증, rate limiting, 로그인 감사로그, 네트워크 접근 차단이 필요.
5. 공개 심리상담은 별도 공개 동의와 콘텐츠 익명화, 최종 게시 전 원본과 승인본 대조가 필수.
6. API Key·Gmail/SOLAPI 토큰·개인정보·관리자 암호를 공개 GitHub에 넣지 않음.
7. 본 개발 단계는 외부 서비스 요청, 실고객 정보 변경, 메일/SMS 전송, 요금·Oracle 리소스 생성이 없음.

## 배포 전 점검
- 운영 인증 공급자/CSRF 검증기 구현
- 감사 로그에 민감정보 미기록 및 원자적 승인·철회 경합 재시험
- 기존 Make/Google 신청서 동의와 서버의 승인 상태 일치 대조
- Oracle 실제 리전·고정 IP·비용, 데이터 백업·복원 및 국외 이전 요건 검증
