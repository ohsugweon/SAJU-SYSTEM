# P25 — PostgreSQL 16 공식 WAL 기반 시점 복구(PITR) 합성 시험

## 테스트 설계
- GitHub Actions의 임시 Docker PostgreSQL 16에서 `archive_mode=on`, `wal_level=replica`, `archive_timeout`을 구성하고 공식 `pg_basebackup -Fp -Xs`로 물리적 기반 백업을 생성한다.
- 백업 후 `pg_create_restore_point`를 기록한 다음 별도의 합성 상담 레코드를 생성한다.
- WAL 구간을 강제 전환하고 아카이브 존재 여부를 확인한다.
- 원본 컨테이너를 중지하고 기반 백업 복사본 + 아카이브 WAL로 새 임시 컨테이너를 시작한다.
- `recovery_target_name`으로 지정된 복구 지점까지 재생·승격 후, 첫 상담 레코드는 존재하고 복구 지점 이후의 상담 레코드는 존재하지 않으며 `pg_is_in_recovery()`가 false인지 검사한다.

## 의도적 제한
- `P25_SYNTHETIC_ONLY=1`와 GitHub Actions 실행 환경을 요구하고, 운영 환경/고객 정보로는 시험하지 않는다.
- 합성 임시 데이터베이스에서 실제 WAL 복구를 시행하는 시험이지만, 운영 Oracle 서버의 RPO/RTO, 지속적 백업 보존과 분리된 저장소, 고객 PDF 원본 보존은 입증하지 않는다.
- GitHub Actions의 기반 백업·WAL은 임시 디렉터리이며 외부 보관 시스템이나 고객에게 노출하지 않는다. 운영 아카이브 암호화·키관리·교체·삭제 정책은 아직 미구현.
- 운영환경에서는 pg_basebackup 및 WAL 아카이브의 암호화 전송/저장, 복원 권한과 감사, 서비스 전환, 정확한 지점 결정, 별도 PDF 객체 저장소 복구를 검증해야 한다.
- 외부 Gmail/SMS, Make 자동화, 실제 OCI 리소스에 접근하지 않는다.

## 다음 검증
- 실제 OCI 계정 확인과 시험용 독립 서버 가용성, TLS·mTLS·Vault·관리자 MFA.
- 백업 보관·오프사이트 무결성, 키 로테이션·철회·복구, RPO/RTO 운영 목표에 따른 장애 주입 및 측정.
- 백업 내 개인정보 보유 제한 및 파기·철회 시점 관리, 고객 정보와 상담 문서의 복구 일치성.
