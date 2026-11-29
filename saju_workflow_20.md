# 마음과 운명 사이 — 운영 구축 가이드 20

상태: 로컬 요청 JSON 생성 구현. 외부 서비스 미연결. 실제 고객 정보 대신 가상 데이터로 시험할 것.

## 신청서
Google Forms: 별칭, 이메일, 생년월일, 양력/음력, 윤달, 출생시간 또는 미상, 출생지역, 대운 계산 기준(선택), 상담 목적, 고민(선택), 개인정보 동의, 외부 AI 처리 동의. 운영자 정보, 수집 목적·항목·보유기간·거부권, 실제 처리 위탁/국외 이전 조건을 확정한 뒤 공개한다. 미성년자 접수는 별도 검토 전 제한한다.

## Sheets
별도 비공개 관리 시트: case_id, submitted_at, email, consent, ai_consent, status, request_file, draft_doc_id, approved_by, approved_at, approved_doc_id, sent_at, message_id, error, delete_after. 고객 응답 시트와 관리자 승인 시트 권한 분리. case_id는 UUID로 생성하여 고정한다.

## Make 시나리오 A — 접수
Google Sheets Watch New Rows → 필수 입력/동의 검증 → UUID 생성 및 기록 → Gmail 접수 확인 → 상태 RECEIVED. 동의 누락은 HOLD. 오류는 ERROR. 순차 처리 설정 및 고유 키 확인. 접수 메일 발송 여부 별도 기록.

## 시나리오 B — 계산 및 초안
관리자가 saju_20.html에서 출생정보를 입력하고 계산한다. AI 상담 탭에서 목적과 고민을 입력한 뒤 상담 자동화 탭에서 상담번호와 동의를 확인하여 요청 JSON을 저장한다. 이름·이메일·불필요한 고민 정보가 없는지 검토하고 비공개 Drive 폴더에 업로드한다. Make: Drive Watch Files → Download File → JSON Parse → case_id 및 동의/상태 확인 → AI 모듈(system과 input을 분리, input은 JSON 문자열) → Google Docs 초안 생성 → Sheets 상태 REVIEW_REQUIRED. API 연결은 Make의 보안 연결 사용. 자동 계산 서버는 별도 개발 필요.

## 시나리오 C — 승인 및 발송
관리자가 초안과 명식 및 수신자를 검토하고 승인본을 별도 문서로 고정한다. 승인자·시각·문서 ID 기록. Make 예약 실행 → APPROVED 행 조회 → 승인 필드와 동의 및 수신자 확인 → SENDING 기록 → 승인 문서 PDF 내보내기 → Gmail 첨부 발송 → SENT 및 메시지 ID 기록. 발송 결과가 불명확하면 HOLD로 전환하고 보낸편지함 확인 전 재시도 금지. 상태 업데이트만으로 완전한 exactly-once 발송은 보장되지 않음.

## 보관 및 삭제
보유기간은 운영자가 법적 의무 및 목적에 맞춰 확정한다. 예시 90일(확정 아님). Sheets, Forms 응답, Drive, Gmail, Make 실행 로그 및 AI 제공자 보존 정책을 각각 점검한다. 공개 GitHub에는 HTML/공개 지식 DB만 올리고 고객 데이터와 API 키는 올리지 않는다.

## 테스트
가상 신청 정상/동의 누락/출생시간 미상/윤달 오류/중복 신청 ID/AI 오류/승인 누락/수신자 불일치/발송 결과 불명/삭제 요청을 각각 시험한다. 실제 서비스 공개 전 역법 독립 대조와 상담 문헌 검증, 모바일·PDF 검수 필요.
