# P30 — OIDC 토큰 검증 및 PKCE 로그인 경계 (실제 IdP 미연결)

## 구현
- `src/security/pinned-oidc.js`: 운영자 설정에서 가져온 RSA 공개키(JWK, RS256, 2048비트 이상)를 고정하고 OIDC ID Token 서명과 issuer, audience, nonce, iat/exp/auth_time, MFA 인증수단을 검증한다. 토큰의 jku·x5u 또는 임의 키 주장으로 공개키를 받아들이지 않는다.
- `src/security/oidc-login-flow.js`: 일회용 state/nonce, PKCE S256, 신뢰된 authorization-code 교환 공급자, P28 권한 확인 후 P11 세션 발급, 세션 철회 및 보안 쿠키 무효화 조합 코드.
- `tests/p30-oidc-login.test.js`: 합성 RSA 서명 발급자를 사용한 올바른·위조 토큰, MFA 미충족, 잘못된 issuer/audience/nonce/exp, PKCE와 1회용 state, 다른 브라우저 바인딩, 재사용 방지, 권한 연동 및 로그아웃 시험.

## 실제 운영 전 차단조건
- **실제 IdP는 아직 연결되지 않았음**. 인증기관 메타데이터/발급자/클라이언트 등록, 신뢰 JWKS의 안전한 갱신·키 교체·폐기 및 완전한 OAuth2 Authorization Code+PKCE 구현·토큰 교환·nonce/state 저장과 HTTPS 콜백이 필요하다.
- stateStore.take는 서버 간 트랜잭션 또는 원자적 삭제를 보장해야 한다. browserBinding은 별도 Secure·HttpOnly·SameSite 쿠키 또는 신뢰된 서버 세션에서 조회해야 하며 콜백 사용자의 임의 문자열을 그대로 사용해서는 안 된다.
- RS256 ID Token 검증을 위한 오프라인 정책 코드이며, 운영용 IdP의 다양한 acr/amr 규칙, 사용자 강제로그아웃/백채널 로그아웃, 토큰 폐기, JWKS 로테이션, 로그인 시도 횟수 제한·감사, 실제 보안 인증서와 서비스 간 TLS 연결을 구현한 것은 아니다.
- 로그인 흐름은 네트워크 리스너를 열지 않고 기존 P28/P29에 의존한다. OAuth authorization URL 작성과 실제 token endpoint 호출은 검증된 서버 어댑터가 필요하다.
- `session.issue`에 넘기는 서명검증 클레임은 이 내부 callback만 접근 가능하도록 권한을 격리해야 한다. P28의 `verifyIdpProof`를 외부 클라이언트가 직접 호출 가능한 pass-through로 만들면 안 된다.
- P21 운영 게이트의 `releaseApproved=false`를 유지하고 실고객·Google/Make 운영환경·OCI 자원·문자/메일을 변경하지 않는다.
