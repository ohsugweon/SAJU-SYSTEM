-- Run after applying db/migrations/001_core_schema.sql to an isolated test database.
BEGIN;
INSERT INTO counsel_cases(case_id,case_kind,product_code,source_system,source_record_id,subject_ref)
VALUES ('SAJU-900001','SAJU','FREE_BASIC','TEST','row-1','synthetic-subject');
INSERT INTO consent_records(case_id,purpose,granted,policy_version)
VALUES ('SAJU-900001','SERVICE',true,'test-v1');
INSERT INTO delivery_outbox(delivery_key,case_id,event_type,channel)
VALUES ('SAJU-900001:INTAKE:email:v1','SAJU-900001','INTAKE','EMAIL');
DO $$
BEGIN
  IF (SELECT count(*) FROM delivery_outbox WHERE case_id='SAJU-900001') <> 1 THEN
    RAISE EXCEPTION 'delivery insert failed';
  END IF;
  BEGIN
    INSERT INTO delivery_outbox(delivery_key,case_id,event_type,channel)
    VALUES ('duplicate-key','SAJU-900001','INTAKE','EMAIL');
    RAISE EXCEPTION 'duplicate allowed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO counsel_cases(case_id,case_kind,product_code,source_system,subject_ref)
    VALUES ('SAJU-900002','MBTI','TEST','TEST','synthetic');
    RAISE EXCEPTION 'invalid type allowed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
ROLLBACK;
