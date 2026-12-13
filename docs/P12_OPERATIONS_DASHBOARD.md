# P12 — 통합관리 UI·운영 작업대기 현황 (코드·합성 시험)

## 추가한 기능
- 기존 `src/admin/ui/admin.html`에 6가지 단계별 집계 표시: 접수, 입금 확인, 관리자 검수, 보고서 진행, 발송 상태 대조, 개인정보 파기 검토.
- `src/admin/ui/admin-dashboard.js`가 동일 출처의 `GET /api/admin/workflow`를 호출하고 각 건수를 안전하게 `textContent`로 표시.
- `src/admin/work-queues.js`의 PostgreSQL `COUNT` 집계만으로 결과를 생성하므로 개별 고객 이메일·이름·출생정보·상담내용·문서 링크가 응답에 포함되지 않음.
- `src/admin/gateway.js`가 P9/P10 관리자 MFA·세션 권한 경계를 통과한 요청에 대해서만 운영 현황 집계 응답을 제공.
- `tests/admin-work-queues.test.js`, `tests/admin-workflow-ui.test.js`에서 집계의 필드 안전성, 요청 메서드, 관리자 권한 및 UI 노출 방지 검사.

## 운영 단계 분리
- 표시되는 건수는 **대기 및 검토 참고 지표**이지 실제 행동 버튼이 아님.
- 실제 입금 확인, PDF 원문 품질검수, 문자·이메일 발송, 개인정보 삭제·철회 처리를 이 화면으로 실행하는 기능은 없음.
- P11의 세션 관리 코드는 실제 인증기관(IdP)/영구 세션 저장소와 연결되지 않았고, Oracle 서버에 배포된 HTTP 서비스도 없음.
- 기존 Google/Make 실시간 데이터가 아님. PostgreSQL 개발 스키마를 대상으로 하는 서버 API 설계임.
- 발송이력의 READY/CLAIMED/FAILED/UNKNOWN 모두 단순 대조대상 집계에 포함하며 재발송을 지시하지 않음.

## 다음 통합 검수 의존성
1. 실서버 로그인·MFA 및 사용자별 권한 할당 연동, 장기 저장소와 CSRF.
2. 운영에 사용할 메뉴와 세부 승인·결제·원문 PDF 대조 업무화면은 별도 설계·보안 승인.
3. Oracle 실제 인스턴스, HTTPS/TLS, 개인정보와 백업 관리, 기존 Make/Google와 안전한 병행 동기화.
4. 공개 GitHub에 실고객 데이터·API 키를 올리지 말 것.

## 현재 상태
운영 시스템은 전혀 수정하지 않으며, 실고객 신청서·Make·Gmail·SOLAPI·Oracle 배포를 건드리지 않음. P12은 **읽기 전용 통합 작업 현황 UI·API의 개발 단계**.
