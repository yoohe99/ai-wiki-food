-- 권한·한도 검증 스크립트 — 결과를 표(SELECT)로 보여 준다
--
-- 실행 방법(Supabase SQL Editor, 개발용 프로젝트에서만)
--   1) 이 파일 전체를 붙여 넣고, 아무것도 선택하지 않은 상태에서 Run을 한 번 누른다.
--   2) 아래쪽 Results 표에 79줄이 나온다.
--        번호 0  = 요약(ALL PASS 또는 FAIL, 통과·실패 수, 시험 데이터 정리 확인)
--        번호 1~78 = 검사 항목별 PASS / FAIL / SKIP, "실패 이유" 칸에 원인
--   3) 실패가 있어도 나머지 검사는 계속 실행한다.
--        FAIL = 그 검사 자체가 실패(직접 원인)
--        SKIP = 먼저 통과해야 하는 검사가 실패해서 확인할 수 없음("선행 검사 실패: 이름"). FAIL부터 고친다.
--
-- 시험 데이터 처리
--   - 모든 검사는 함수 하나(pg_temp.rls_checks) 안의 "되돌림 구역"에서 실행된다. 검사가 끝나면 그 구역을
--     통째로 되돌린(ROLLBACK) 뒤 결과만 표로 돌려준다. 가짜 사용자·자료·설정 변경은 DB에 남지 않는다.
--   - 요약 줄의 "시험 데이터 정리"가 '확인됨'이면 되돌린 뒤 rls- 시험 데이터가 없고 설정 이메일도 원래대로인 것을 확인한 것이다.
--   - pg_temp 함수는 이 접속에만 있는 임시 함수라 다른 사용자·앱에 보이지 않고 접속이 끝나면 사라진다.
--   - 성공을 알리려고 일부러 오류를 내지 않는다.
--
-- 실행 조건(맞지 않으면 요약 줄이 FAIL이고 번호 99 줄에 '중단' 이유가 나온다)
--   1) 0001 → 0002 → 0003 적용 완료(set_initial_admin.sql은 없어도 됨: 시험이 설정을 임시로 덮어쓰고 되돌림)
--   2) SQL Editor 기본 역할 postgres로 실행(anon·authenticated로 SET ROLE 할 수 있어야 함)
--   3) auth.users·auth.identities에 행을 넣을 권한
--   4) 개발 DB 크기 250MB 미만, 크기 측정 가능
--   5) rls- 로 시작하는 시험용 id와 rls-…@example.test 이메일이 DB에 없어야 함
--   6) 한국 시간 자정 직전(23:59)에는 실행하지 않는다(날짜 검사가 어긋날 수 있음)
--   7) 동시성(전역 용량 잠금·사용자별 잠금)은 한 세션이라 실제 경쟁 상황은 검사하지 못한다(README 참고)
--
-- 등장 인물: 관리자 후보 A(Google 인증 이메일이 최초 관리자와 같음), 일반 사용자 B, 일반 사용자 C, 비로그인(anon)
-- 검사 수: 78

create or replace function pg_temp.rls_checks()
returns table (test_no integer, test_item text, test_result text, test_detail text)
language plpgsql
as $fn$
declare
  v_expected constant integer := 78;
  res jsonb := '[]'::jsonb;    -- 검사 결과(되돌림 뒤에도 남도록 변수에 보관)
  v_t text;
  v_s text;
  n integer;
  i integer;
  r record;
  b_first_id uuid; b_first_secret text;
  b_last_id uuid;  b_last_secret text;
  x_id uuid;       x_secret text;
  c_id uuid;       c_secret text;
  t_id1 uuid; t_sec1 text; t_id2 uuid; t_sec2 text;   -- 검사 중 임시 보관
  v_before_email text;
  v_clean boolean;
  v_pass integer;
  v_fail integer;
  v_done integer;
  v_skip integer;
  v_abort text;
begin
  select s.initial_admin_email into v_before_email from public.app_settings s where s.id;

  -- ══ 되돌림 구역: 여기서 한 모든 변경은 마지막에 통째로 되돌린다 ══
  begin

    -- 준비(소유자 권한): 시험 기준값 = 운영 기본값
    insert into public.app_settings (id, initial_admin_email, default_user_daily_limit, default_admin_daily_limit,
      global_daily_limit, timezone, max_analyses_per_user, max_analysis_bytes, max_thesis_bytes,
      max_material_bytes, max_project_bytes, storage_warn_bytes, storage_block_bytes)
    values (true, 'rls-admin@example.test', 10, 20, 50, 'Asia/Seoul', 100, 131072, 524288, 65536, 16384, 262144000, 314572800)
    on conflict (id) do update set
      (initial_admin_email, default_user_daily_limit, default_admin_daily_limit, global_daily_limit, timezone,
       max_analyses_per_user, max_analysis_bytes, max_thesis_bytes, max_material_bytes, max_project_bytes,
       storage_warn_bytes, storage_block_bytes)
      = (excluded.initial_admin_email, excluded.default_user_daily_limit, excluded.default_admin_daily_limit,
         excluded.global_daily_limit, excluded.timezone, excluded.max_analyses_per_user, excluded.max_analysis_bytes,
         excluded.max_thesis_bytes, excluded.max_material_bytes, excluded.max_project_bytes,
         excluded.storage_warn_bytes, excluded.storage_block_bytes);
    insert into public.ai_usage_global (usage_date, used) values ((now() at time zone 'Asia/Seoul')::date, 0)
    on conflict (usage_date) do update set used = 0;
    if public.storage_level() <> 'ok' then
      raise exception '준비 실패: 개발 DB 용량 단계가 ok가 아님(%) — 250MB 미만이고 크기 측정이 가능해야 함', public.storage_level();
    end if;
    if exists (select 1 from auth.users where email like 'rls-%@example.test')
       or exists (select 1 from public.projects where id like 'rls-%') then
      raise exception '준비 실패: 이전 시험 데이터(rls-…)가 DB에 남아 있음';
    end if;
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
      ('aaaaaaaa-0000-0000-0000-00000000000a', 'rls-admin@example.test', now(), '{"full_name":"관리자 A"}'),
      ('bbbbbbbb-0000-0000-0000-00000000000b', 'rls-user-b@example.test', now(), '{"full_name":"사용자 B"}'),
      ('cccccccc-0000-0000-0000-00000000000c', 'rls-user-c@example.test', now(), '{"full_name":"사용자 C"}');
    -- A: 최초 관리자 이메일과 같은 Google 인증 신원 / C: 계정 이메일은 다르지만 신원 정보에 관리자 이메일을 적은 흉내
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values
      ('google-sub-a', 'aaaaaaaa-0000-0000-0000-00000000000a', '{"sub":"google-sub-a","email":"rls-admin@example.test","email_verified":true}', 'google', now(), now(), now()),
      ('google-sub-c', 'cccccccc-0000-0000-0000-00000000000c', '{"sub":"google-sub-c","email":"rls-admin@example.test","email_verified":true}', 'google', now(), now(), now());
    insert into public.projects (id, data) values ('rls-p1', '{"id":"rls-p1","name":"시험 프로젝트"}');
    insert into public.materials (id, project_id, data) values ('rls-m1', 'rls-p1', '{"id":"rls-m1","title":"시험 자료"}');

    -- #1
    v_t := '가입 트리거: 3명 모두 일반 사용자(user)로 생성';
    begin
      if (select count(*) from public.profiles where email like 'rls-%@example.test' and role = 'user') <> 3 then
        raise exception '가입 시 프로필이 일반 사용자로 자동 생성되지 않음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 비로그인(anon)
    set local role anon;
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);

    -- #2
    v_t := 'anon: 자료 읽기 거부';
    begin
      begin perform count(*) from public.materials;
        raise exception 'anon이 자료를 읽음';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #3
    v_t := 'anon: AI 예약 함수 실행 거부';
    begin
      begin perform public.reserve_ai_call('summary');
        raise exception 'anon이 AI 예약 함수를 호출';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #4
    v_t := 'anon: 사용량 조회 함수 실행 거부';
    begin
      begin perform public.get_my_ai_quota();
        raise exception 'anon이 사용량 함수를 호출';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #5
    v_t := 'anon: 관리자 지정 함수 실행 거부';
    begin
      begin perform public.claim_initial_admin();
        raise exception 'anon이 관리자 지정 함수를 호출';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #6
    v_t := 'anon: is_admin 실행 거부';
    begin
      begin perform public.is_admin();
        raise exception 'anon이 is_admin을 호출';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 일반 사용자 B(토큰에 관리자 이메일·role을 적어 넣었다고 가정: DB는 믿지 않아야 함)
    reset role;
    perform set_config('request.jwt.claims', '', true);
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-00000000000b","role":"authenticated","email":"rls-admin@example.test","app_metadata":{"role":"admin"}}', true);

    -- #7
    v_t := 'B: 공용 자료 읽기 가능';
    begin
      select count(*) into n from public.materials;
      if n < 1 then raise exception 'B가 공용 자료를 못 읽음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #8
    v_t := 'B: 공용 자료 등록(CSV·KCI) 거부';
    begin
      begin insert into public.materials (id, project_id, data) values ('rls-m2', 'rls-p1', '{}');
        raise exception 'B가 공용 자료를 등록함';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #9
    v_t := 'B: 프로젝트 생성 거부';
    begin
      begin insert into public.projects (id, data) values ('rls-p2', '{}');
        raise exception 'B가 프로젝트를 만듦';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #10
    v_t := 'B: 공용 자료·프로젝트 수정·삭제 0건';
    begin
      update public.materials set data = '{"hacked":true}' where id = 'rls-m1';
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'B가 공용 자료를 수정함'; end if;
      delete from public.materials where id = 'rls-m1';
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'B가 공용 자료를 삭제함'; end if;
      update public.projects set data = '{}' where id = 'rls-p1';
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'B가 프로젝트를 수정함'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #11
    v_t := 'B: 역할 칸 직접 수정 거부';
    begin
      begin update public.profiles set role = 'admin' where id = auth.uid();
        raise exception 'B가 자기 역할을 바꿈';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #12
    v_t := 'B: AI 한도 직접 수정 거부';
    begin
      begin update public.profiles set ai_daily_limit = 9999 where id = auth.uid();
        raise exception 'B가 자기 AI 한도를 바꿈';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #13
    v_t := 'B: 이메일 직접 수정 거부';
    begin
      begin update public.profiles set email = 'rls-admin@example.test' where id = auth.uid();
        raise exception 'B가 자기 이메일을 바꿈';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #14
    v_t := 'B: 프로필 직접 생성 거부';
    begin
      begin insert into public.profiles (id, email, role) values (gen_random_uuid(), 'x@example.test', 'admin');
        raise exception 'B가 프로필을 만듦';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #15
    v_t := 'B: admin_set_role 거부';
    begin
      begin perform public.admin_set_role(auth.uid(), 'admin');
        raise exception 'B가 admin_set_role로 관리자가 됨';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #16
    v_t := 'B: admin_set_ai_limit 거부';
    begin
      begin perform public.admin_set_ai_limit(auth.uid(), 9999);
        raise exception 'B가 admin_set_ai_limit을 실행';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #17
    v_t := 'B: admin_update_ai_settings 거부';
    begin
      begin perform public.admin_update_ai_settings(999, 999, 999);
        raise exception 'B가 전체 AI 설정을 바꿈';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #18
    v_t := 'B: admin_storage_report 거부';
    begin
      begin perform public.admin_storage_report();
        raise exception 'B가 용량 보고를 봄';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #19
    v_t := 'B: 내부 함수 storage_level 실행 거부';
    begin
      begin perform public.storage_level();
        raise exception 'B가 내부 함수 storage_level을 호출';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #20
    v_t := 'B: 내부 함수 db_size_bytes 실행 거부';
    begin
      begin perform public.db_size_bytes();
        raise exception 'B가 내부 함수 db_size_bytes를 호출';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #21
    v_t := 'B: 토큰을 조작해도 최초 관리자 지정 실패, is_admin() = false';
    begin
      if public.claim_initial_admin() then raise exception 'B가 최초 관리자로 지정됨'; end if;
      if public.is_admin() then raise exception 'B가 관리자로 인식됨(JWT를 믿음)'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #22
    v_t := 'B: 본인 표시 이름만 수정 가능, 프로필은 본인 1건만 보임';
    begin
      update public.profiles set display_name = '사용자 B(수정)' where id = auth.uid();
      get diagnostics n = row_count;
      if n <> 1 then raise exception 'B가 자기 표시 이름을 못 바꿈'; end if;
      select count(*) into n from public.profiles;
      if n <> 1 then raise exception 'B가 다른 사람 프로필을 봄(%건)', n; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #23
    v_t := 'B: 생성 이력·서비스 설정 접근 거부';
    begin
      select count(*) into n from public.provisioning_log;
      if n <> 0 then raise exception 'B가 생성 이력을 봄'; end if;
      begin insert into public.provisioning_log (id, data) values ('rls-l1', '{}');
        raise exception 'B가 생성 이력을 씀';
      exception when insufficient_privilege then null; end;
      select count(*) into n from public.app_settings;
      if n <> 0 then raise exception 'B가 서비스 설정을 봄'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #24
    v_t := 'B: 논문 생성 시 소유자는 항상 본인(요청 값 무시)';
    begin
      insert into public.theses (owner_id, project_id, data) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'rls-p1', '{"title":"B의 논문"}');
      if not exists (select 1 from public.theses where owner_id = auth.uid() and data->>'title' = 'B의 논문') then
        raise exception '논문 소유자가 본인으로 고정되지 않음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #25
    v_t := 'B: 논문 소유자 변경 거부';
    begin
      begin update public.theses set owner_id = 'cccccccc-0000-0000-0000-00000000000c' where owner_id = auth.uid();
        raise exception 'B가 논문 소유자를 바꿈';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #26
    v_t := 'B: 분석 기록 생성 시 소유자는 항상 본인';
    begin
      insert into public.ai_analyses (id, owner_id, project_id, kind, status, data)
      values ('rls-a-b', 'cccccccc-0000-0000-0000-00000000000c', 'rls-p1', 'summary', 'completed', '{"title":"B의 분석"}');
      if (select owner_id from public.ai_analyses where id = 'rls-a-b') is distinct from auth.uid() then
        raise exception '분석 기록 소유자가 본인으로 고정되지 않음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #27
    v_t := 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음';
    begin
      for i in 1..10 loop
        select * into r from public.reserve_ai_call('summary');
        if r.status <> 'ok' or r.reservation_id is null or length(r.settle_secret) <> 64 then
          raise exception 'B의 %번째 예약이 정상 발급되지 않음(%)', i, r.status; end if;
        if i = 1 then t_id1 := r.reservation_id; t_sec1 := r.settle_secret; end if;
        t_id2 := r.reservation_id; t_sec2 := r.settle_secret;
      end loop;
      select * into r from public.reserve_ai_call('summary');
      if r.status <> 'user_limit' or r.reservation_id is not null or r.settle_secret is not null then
        raise exception '일반 사용자 11번째가 거부되지 않음(%)', r.status; end if;
      -- 검사가 끝까지 통과했을 때만 다음 검사용으로 보관(실패 시 되돌려진 예약을 가리키지 않도록)
      b_first_id := t_id1; b_first_secret := t_sec1; b_last_id := t_id2; b_last_secret := t_sec2;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #28
    v_t := 'B: 본인 사용량은 get_my_ai_quota로만 조회(10/10)';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      select * into r from public.get_my_ai_quota();
      if r.user_limit <> 10 or r.user_used <> 10 or r.user_remaining <> 0 or not r.storage_ok then
        raise exception 'get_my_ai_quota 값이 이상함(%/%)', r.user_used, r.user_limit; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #29
    v_t := '환불 우회: 일반 사용자는 사용 기록·사용량 테이블에서 0건(예약 ID 확인 불가)';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      select count(*) into n from public.ai_usage_events;
      if n <> 0 then raise exception 'B가 사용 기록을 직접 읽음(%건) → 예약 ID 노출', n; end if;
      select count(*) into n from public.ai_usage_daily;
      if n <> 0 then raise exception 'B가 일별 사용량을 직접 읽음'; end if;
      select count(*) into n from public.ai_usage_global;
      if n <> 0 then raise exception 'B가 전체 사용량을 직접 읽음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #30
    v_t := '환불 우회: secret_hash 칸 읽기 권한 없음';
    begin
      begin perform secret_hash from public.ai_usage_events;
        raise exception 'B가 secret_hash 칸을 읽음';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #31
    v_t := '환불 우회: 틀린 비밀값으로 정산 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      begin perform public.settle_ai_call(b_first_id, 'wrong-secret', 'not_sent');
        raise exception '틀린 비밀값으로 환불됨';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #32
    v_t := '환불 우회: 비밀값 없이 정산 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      begin perform public.settle_ai_call(b_first_id, null, 'not_sent');
        raise exception '비밀값 없이 환불됨';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #33
    v_t := '환불 우회: 사용량·사용 기록 직접 쓰기·수정·삭제 모두 거부';
    begin
      begin insert into public.ai_usage_daily (usage_date, user_id, used) values (current_date + 1, auth.uid(), 0);
        raise exception 'B가 사용량을 직접 씀';
      exception when insufficient_privilege then null; end;
      begin update public.ai_usage_daily set used = 0 where user_id = auth.uid();
        raise exception 'B가 사용량을 직접 고침';
      exception when insufficient_privilege then null; end;
      begin update public.ai_usage_global set used = 0;
        raise exception 'B가 전체 사용량을 직접 고침';
      exception when insufficient_privilege then null; end;
      begin update public.ai_usage_events set status = 'refunded' where user_id = auth.uid();
        raise exception 'B가 사용 기록을 직접 고침';
      exception when insufficient_privilege then null; end;
      begin delete from public.ai_usage_events where user_id = auth.uid();
        raise exception 'B가 사용 기록을 지움';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 일반 사용자 C
    reset role;
    perform set_config('request.jwt.claims', '', true);
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-00000000000c","role":"authenticated"}', true);

    -- #34
    v_t := '사용자 간 차단: C는 B의 논문·분석·프로필 읽기·수정·삭제 0건';
    begin
      select count(*) into n from public.theses where owner_id <> auth.uid();
      if n <> 0 then raise exception 'C가 B의 논문을 봄'; end if;
      update public.theses set data = '{"hacked":true}' where owner_id <> auth.uid();
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'C가 B의 논문을 수정함'; end if;
      delete from public.theses where owner_id <> auth.uid();
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'C가 B의 논문을 삭제함'; end if;
      select count(*) into n from public.ai_analyses where owner_id <> auth.uid();
      if n <> 0 then raise exception 'C가 B의 분석 기록을 봄'; end if;
      update public.ai_analyses set data = '{}' where owner_id <> auth.uid();
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'C가 B의 분석 기록을 수정함'; end if;
      delete from public.ai_analyses where owner_id <> auth.uid();
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'C가 B의 분석 기록을 삭제함'; end if;
      select count(*) into n from public.profiles where id <> auth.uid();
      if n <> 0 then raise exception 'C가 다른 사람 프로필을 봄'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #35
    v_t := '환불 우회: 남의 예약은 ID·비밀값이 있어도 정산 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      begin perform public.settle_ai_call(b_first_id, b_first_secret, 'not_sent');
        raise exception 'C가 B의 예약을 환불함';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #36
    v_t := '권한 상승: 신원 정보만 흉내 낸 C는 최초 관리자 지정 실패';
    begin
      if public.claim_initial_admin() then raise exception 'C가 최초 관리자가 됨'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 일반 사용자 B(정상 토큰)
    reset role;
    perform set_config('request.jwt.claims', '', true);
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-00000000000b","role":"authenticated"}', true);

    -- #37
    v_t := '정산: 올바른 비밀값 + http_error는 환불되어 다시 1회 사용 가능';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      v_s := public.settle_ai_call(b_last_id, b_last_secret, 'http_error');
      if v_s <> 'refunded' then raise exception 'http_error가 환불되지 않음(%)', v_s; end if;
      select * into r from public.reserve_ai_call('qa');
      if r.status <> 'ok' then raise exception '환불 후 다시 예약되지 않음(%)', r.status; end if;
      x_id := r.reservation_id; x_secret := r.settle_secret;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #38
    v_t := '정산: timeout은 차감 유지';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '정산: 올바른 비밀값 + http_error는 환불되어 다시 1회 사용 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 정산: 올바른 비밀값 + http_error는 환불되어 다시 1회 사용 가능'; end if;
      v_s := public.settle_ai_call(x_id, x_secret, 'timeout');
      if v_s <> 'charged' then raise exception 'timeout이 차감되지 않음(%)', v_s; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #39
    v_t := '환불 우회: 성공 정산 후 같은 예약 재정산(환불) 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      v_s := public.settle_ai_call(b_first_id, b_first_secret, 'success');
      if v_s <> 'charged' then raise exception '성공이 차감되지 않음(%)', v_s; end if;
      begin perform public.settle_ai_call(b_first_id, b_first_secret, 'not_sent');
        raise exception '같은 예약을 두 번 정산(성공 후 환불)함';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #40
    v_t := '정산: 차감된 사용량은 그대로 → 여전히 user_limit';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 일반 사용자 하루 10회 후 11번째는 user_limit, 예약 ID·비밀값 없음'; end if;
      select * into r from public.reserve_ai_call('summary');
      if r.status <> 'user_limit' then raise exception '정산 후 한도가 다시 늘어남(%)', r.status; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #41
    v_t := '분석 개수: 100건까지 저장 가능';
    begin
      insert into public.ai_analyses (id, owner_id, project_id, kind, status, data)
      select 'rls-b-' || g, auth.uid(), 'rls-p1', 'summary', 'completed', '{"t":"x"}'::jsonb
      from generate_series(1, 100 - (select count(*) from public.ai_analyses where owner_id = auth.uid())::int) g;
      select count(*) into n from public.ai_analyses where owner_id = auth.uid();
      if n <> 100 then raise exception '분석 기록 100건까지 저장되지 않음(%)', n; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #42
    v_t := '분석 개수: 101번째 저장 거부(54000)';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '분석 개수: 100건까지 저장 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 분석 개수: 100건까지 저장 가능'; end if;
      begin insert into public.ai_analyses (id, owner_id, project_id, kind, status, data) values ('rls-b-101', auth.uid(), 'rls-p1', 'summary', 'completed', '{}');
        raise exception '101번째 분석 기록이 저장됨';
      exception when program_limit_exceeded then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #43
    v_t := '분석 개수: 1건 지운 뒤에는 다시 저장 가능';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '분석 개수: 100건까지 저장 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 분석 개수: 100건까지 저장 가능'; end if;
      delete from public.ai_analyses where id = 'rls-b-1' and owner_id = auth.uid();
      get diagnostics n = row_count;
      if n <> 1 then raise exception '기록 1건 삭제가 안 됨(%건)', n; end if;
      insert into public.ai_analyses (id, owner_id, project_id, kind, status, data)
      values ('rls-b-101', auth.uid(), 'rls-p1', 'summary', 'completed', '{}');
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 일반 사용자 C: 기록 크기 한도(jsonb {"t": "aaa…"}의 글자 바이트 = 내용 길이 + 9)
    reset role;
    perform set_config('request.jwt.claims', '', true);
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-00000000000c","role":"authenticated"}', true);

    -- #44
    v_t := '분석 크기: 정확히 128KB는 저장 가능(C는 B의 100건과 무관)';
    begin
      insert into public.ai_analyses (id, owner_id, project_id, kind, status, data)
      values ('rls-c-1', auth.uid(), 'rls-p1', 'summary', 'completed', jsonb_build_object('t', repeat('a', 131072 - 9)));
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #45
    v_t := '분석 크기: 128KB 초과 저장 거부';
    begin
      begin insert into public.ai_analyses (id, owner_id, project_id, kind, status, data) values ('rls-c-2', auth.uid(), 'rls-p1', 'summary', 'completed', jsonb_build_object('t', repeat('a', 131072)));
        raise exception '128KB 초과 분석이 저장됨';
      exception when program_limit_exceeded then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #46
    v_t := '분석 크기: data 밖의 글자 칸으로 우회 거부';
    begin
      begin insert into public.ai_analyses (id, owner_id, project_id, kind, status, data) values ('rls-c-k', auth.uid(), 'rls-p1', repeat('k', 1000000), 'completed', '{}');
        raise exception 'data 밖의 칸(kind)으로 크기 한도를 우회함';
      exception when check_violation then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #47
    v_t := '분석 크기: 수정으로 128KB 초과도 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '분석 크기: 정확히 128KB는 저장 가능(C는 B의 100건과 무관)'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 분석 크기: 정확히 128KB는 저장 가능(C는 B의 100건과 무관)'; end if;
      begin update public.ai_analyses set data = jsonb_build_object('t', repeat('a', 131072 - 8)) where id = 'rls-c-1';
        raise exception '수정으로 128KB를 넘김';
      exception when program_limit_exceeded then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #48
    v_t := '논문 크기: 512KB 초과 저장 거부';
    begin
      begin insert into public.theses (owner_id, project_id, data) values (auth.uid(), 'rls-p1', jsonb_build_object('t', repeat('a', 524288)));
        raise exception '512KB 초과 논문이 저장됨';
      exception when program_limit_exceeded then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #49
    v_t := '논문 크기: 정확히 512KB는 저장 가능';
    begin
      insert into public.theses (owner_id, project_id, data) values (auth.uid(), 'rls-p1', jsonb_build_object('t', repeat('a', 524288 - 9)));
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #50
    v_t := '논문 크기: 수정으로 512KB 초과도 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '논문 크기: 정확히 512KB는 저장 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 논문 크기: 정확히 512KB는 저장 가능'; end if;
      begin update public.theses set data = jsonb_build_object('t', repeat('a', 524288 - 8)) where owner_id = auth.uid();
        raise exception '수정으로 512KB를 넘김';
      exception when program_limit_exceeded then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자: A의 Google 이메일 인증을 잠시 끈다 → A로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    update auth.identities set identity_data = identity_data || '{"email_verified":false}' where provider_id = 'google-sub-a';
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}', true);

    -- #51
    v_t := '최초 관리자: Google 이메일 미인증이면 지정 거부';
    begin
      if public.claim_initial_admin() then raise exception 'Google 이메일 미인증인데 관리자로 지정됨'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자: A의 Google 이메일 인증 복구 → A로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    update auth.identities set identity_data = identity_data || '{"email_verified":true}' where provider_id = 'google-sub-a';
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}', true);

    -- #52
    v_t := '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정';
    begin
      if public.is_admin() then raise exception '지정 전에 이미 관리자'; end if;
      if not public.claim_initial_admin() then raise exception '조건을 갖춘 A가 최초 관리자로 지정되지 않음'; end if;
      if not public.is_admin() then raise exception '지정 후 관리자로 인식되지 않음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #53
    v_t := 'AI 한도: 관리자 하루 20회 후 21번째 user_limit';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      for i in 1..20 loop
        select * into r from public.reserve_ai_call('compare');
        if r.status <> 'ok' then raise exception '관리자 %번째 예약 거부(%)', i, r.status; end if;
      end loop;
      select * into r from public.reserve_ai_call('compare');
      if r.status <> 'user_limit' then raise exception '관리자 21번째가 거부되지 않음(%)', r.status; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #54
    v_t := '관리자: 사용 기록은 보이지만 secret_hash 칸은 읽기 불가';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'AI 한도: 관리자 하루 20회 후 21번째 user_limit'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: AI 한도: 관리자 하루 20회 후 21번째 user_limit'; end if;
      select count(*) into n from public.ai_usage_events;
      if n < 21 then raise exception '관리자에게 사용 기록이 %건만 보임(관리자 본인 예약만 21건 이상)', n; end if;
      begin perform secret_hash from public.ai_usage_events;
        raise exception '관리자가 secret_hash를 읽음';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #55
    v_t := '관리자: 공용 자료 등록·수정·삭제 가능';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      insert into public.materials (id, project_id, data) values ('rls-m3', 'rls-p1', '{"title":"관리자 등록"}');
      update public.materials set data = '{"title":"관리자 수정"}' where id = 'rls-m3';
      get diagnostics n = row_count;
      if n <> 1 then raise exception '관리자가 자료를 수정하지 못함'; end if;
      delete from public.materials where id = 'rls-m3';
      get diagnostics n = row_count;
      if n <> 1 then raise exception '관리자가 자료를 삭제하지 못함'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #56
    v_t := '자료 크기: 관리자도 64KB 초과 자료 저장 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      begin insert into public.materials (id, project_id, data) values ('rls-m4', 'rls-p1', jsonb_build_object('t', repeat('a', 65536)));
        raise exception '64KB 초과 자료가 저장됨';
      exception when program_limit_exceeded then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #57
    v_t := '관리자: 모든 사용자의 논문 조회 가능';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'B: 논문 생성 시 소유자는 항상 본인(요청 값 무시)'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: B: 논문 생성 시 소유자는 항상 본인(요청 값 무시)'; end if;
      select count(*) into n from public.theses where owner_id <> auth.uid();
      if n < 1 then raise exception '관리자가 사용자 논문을 못 봄'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #58
    v_t := '관리자: 역할 변경 가능';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      perform public.admin_set_role('bbbbbbbb-0000-0000-0000-00000000000b', 'admin');
      if (select role from public.profiles where id = 'bbbbbbbb-0000-0000-0000-00000000000b') <> 'admin' then raise exception '승격이 반영되지 않음'; end if;
      perform public.admin_set_role('bbbbbbbb-0000-0000-0000-00000000000b', 'user');
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #59
    v_t := '관리자: 최초 관리자 강등 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      begin perform public.admin_set_role(auth.uid(), 'user');
        raise exception '최초 관리자가 강등됨';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #60
    v_t := '관리자: 정의되지 않은 역할 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      begin perform public.admin_set_role('bbbbbbbb-0000-0000-0000-00000000000b', 'owner');
        raise exception '없는 역할로 바뀜';
      exception when invalid_parameter_value then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #61
    v_t := '관리자: 사용자별 AI 한도 설정·해제 가능';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      perform public.admin_set_ai_limit('cccccccc-0000-0000-0000-00000000000c', 12);
      if (select ai_daily_limit from public.profiles where id = 'cccccccc-0000-0000-0000-00000000000c') is distinct from 12 then
        raise exception '관리자가 한도를 바꾸지 못함'; end if;
      perform public.admin_set_ai_limit('cccccccc-0000-0000-0000-00000000000c', null);
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #62
    v_t := '관리자: 전체 한도 1000 초과 설정 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      begin perform public.admin_update_ai_settings(10, 20, 100000);
        raise exception '관리자가 전체 한도를 지나치게 크게 설정함';
      exception when invalid_parameter_value then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #63
    v_t := '관리자: 기본 한도 > 전체 한도 설정 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      begin perform public.admin_update_ai_settings(60, 20, 50);
        raise exception '사용자 기본 한도가 전체 한도보다 큼';
      exception when invalid_parameter_value then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자: 최초 관리자 보호를 잠시 끔(설정 이메일 변경) → A로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    update public.app_settings set initial_admin_email = 'nobody@example.test' where id;
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}', true);

    -- #64
    v_t := '마지막 관리자: 혼자 남은 관리자 강등 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      begin perform public.admin_set_role(auth.uid(), 'user');
        raise exception '마지막 관리자가 스스로 강등됨';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #65
    v_t := '마지막 관리자: 관리자가 2명이면 1명 강등 가능';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 최초 관리자: 계정·Google 이메일 모두 인증 + 설정 이메일 일치 → 지정'; end if;
      perform public.admin_set_role('bbbbbbbb-0000-0000-0000-00000000000b', 'admin');
      perform public.admin_set_role(auth.uid(), 'user');
      if public.is_admin() then raise exception '강등이 반영되지 않음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- B로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-00000000000b","role":"authenticated"}', true);

    -- #66
    v_t := '마지막 관리자: 남은 1명(B)도 강등 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '마지막 관리자: 관리자가 2명이면 1명 강등 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 마지막 관리자: 관리자가 2명이면 1명 강등 가능'; end if;
      begin perform public.admin_set_role(auth.uid(), 'user');
        raise exception '새 마지막 관리자 B가 강등됨';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자: 설정·역할 원래대로, 오늘 전체 사용량을 49로 → C로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    update public.app_settings set initial_admin_email = 'rls-admin@example.test' where id;
    update public.profiles set role = 'admin' where id = 'aaaaaaaa-0000-0000-0000-00000000000a';
    update public.profiles set role = 'user' where id = 'bbbbbbbb-0000-0000-0000-00000000000b';
    insert into public.ai_usage_global (usage_date, used) values ((now() at time zone 'Asia/Seoul')::date, 49)
    on conflict (usage_date) do update set used = 49;
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-00000000000c","role":"authenticated"}', true);

    -- #67
    v_t := 'AI 한도: 개인 한도가 남아도 전체 50회 도달 시 global_limit';
    begin
      select * into r from public.reserve_ai_call('qa');
      if r.status <> 'ok' or r.global_remaining <> 0 then raise exception '전체 50번째가 허용되지 않음(%)', r.status; end if;
      t_id1 := r.reservation_id; t_sec1 := r.settle_secret;
      select * into r from public.reserve_ai_call('qa');
      if r.status <> 'global_limit' or r.reservation_id is not null then
        raise exception '전체 51번째가 거부되지 않음(%)', r.status; end if;
      select * into r from public.get_my_ai_quota();
      if r.global_available then raise exception '전체 한도 도달이 조회에 반영되지 않음'; end if;
      c_id := t_id1; c_secret := t_sec1;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자
    reset role;
    perform set_config('request.jwt.claims', '', true);

    -- #68
    v_t := 'AI 한도: 전체 사용량 50에서 멈춤, 모든 기록 날짜 = 한국 시간 오늘';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'AI 한도: 개인 한도가 남아도 전체 50회 도달 시 global_limit'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: AI 한도: 개인 한도가 남아도 전체 50회 도달 시 global_limit'; end if;
      select used into n from public.ai_usage_global where usage_date = (now() at time zone 'Asia/Seoul')::date;
      if n is distinct from 50 then raise exception '전체 사용량이 %(기대값 50: 49로 맞춘 뒤 1회 예약)', n; end if;
      if exists (select 1 from public.ai_usage_events where usage_date <> (now() at time zone 'Asia/Seoul')::date) then
        raise exception '사용 기록 날짜가 한국 시간 기준이 아님'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #69
    v_t := '비밀값: 정산이 끝난 예약은 해시가 지워짐(재사용 불가)';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '정산: 올바른 비밀값 + http_error는 환불되어 다시 1회 사용 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 정산: 올바른 비밀값 + http_error는 환불되어 다시 1회 사용 가능'; end if;
      if exists (select 1 from public.ai_usage_events where status <> 'reserved' and secret_hash <> '') then
        raise exception '정산된 예약의 비밀값 해시가 남아 있음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자: C의 예약을 16분 전으로 → C로 전환
    update public.ai_usage_events set created_at = now() - interval '16 minutes' where id = c_id;
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-00000000000c","role":"authenticated"}', true);

    -- #70
    v_t := '비밀값: 15분 지난 예약은 정산 거부(차감 유지)';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = 'AI 한도: 개인 한도가 남아도 전체 50회 도달 시 global_limit'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: AI 한도: 개인 한도가 남아도 전체 50회 도달 시 global_limit'; end if;
      begin perform public.settle_ai_call(c_id, c_secret, 'not_sent');
        raise exception '15분 지난 예약이 환불됨';
      exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자: 경고 기준을 1바이트로(경고 단계 흉내) → A로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    update public.app_settings set storage_warn_bytes = 1, storage_block_bytes = 9000000000000000000 where id;
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}', true);

    -- #71
    v_t := '용량 경고: 관리자 공통 조회(get_my_ai_quota)에도 경고 문구 표시';
    begin
      select * into r from public.get_my_ai_quota();
      if r.admin_storage_alert is null then raise exception '관리자 공통 조회에 용량 경고가 없음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #72
    v_t := '용량 경고: admin_storage_report = warning, 쓰기는 계속 가능';
    begin
      select * into r from public.admin_storage_report();
      if r.level <> 'warning' or r.alert is null or r.db_bytes <= 0 or r.table_bytes is null then
        raise exception '경고 단계가 보고되지 않음(%)', r.level; end if;
      insert into public.materials (id, project_id, data) values ('rls-m5', 'rls-p1', '{"title":"경고 단계 등록"}');
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 소유자: C의 논문을 작게 줄여 두고(512KB 경계값과 섞이지 않게) 차단 기준을 2바이트로(300MB 도달 흉내) → C로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    update public.theses set data = '{"title":"용량 차단 시험용으로 작게 줄여 둔 논문"}' where owner_id = 'cccccccc-0000-0000-0000-00000000000c';
    update public.app_settings set storage_warn_bytes = 1, storage_block_bytes = 2 where id;
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-00000000000c","role":"authenticated"}', true);

    -- #73
    v_t := '용량 차단: 신규 AI 실행 storage_limit';
    begin
      select * into r from public.reserve_ai_call('summary');
      if r.status <> 'storage_limit' or r.reservation_id is not null then
        raise exception '용량 초과인데 AI 예약됨(%)', r.status; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #74
    v_t := '용량 차단: 일반 사용자는 storage_ok=false만 보고 관리자 경고 문구는 안 보임';
    begin
      select * into r from public.get_my_ai_quota();
      if r.storage_ok then raise exception '용량 차단이 조회에 반영되지 않음'; end if;
      if r.admin_storage_alert is not null then raise exception '일반 사용자에게 관리자 경고가 보임'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #75
    v_t := '용량 차단: 새 분석 기록 저장 거부(53100)';
    begin
      begin insert into public.ai_analyses (id, owner_id, project_id, kind, status, data) values ('rls-c-3', auth.uid(), 'rls-p1', 'summary', 'completed', '{}');
        raise exception '용량 초과인데 분석 저장됨';
      exception when disk_full then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #76
    v_t := '용량 차단: 논문 크기 증가 거부';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '논문 크기: 정확히 512KB는 저장 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 논문 크기: 정확히 512KB는 저장 가능'; end if;
      begin update public.theses set data = data || '{"more":"x"}' where owner_id = auth.uid();
        raise exception '용량 초과인데 논문이 커짐';
      exception when disk_full then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- #77
    v_t := '용량 차단: 줄이기·삭제는 허용(정리 가능)';
    begin
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '분석 크기: 정확히 128KB는 저장 가능(C는 B의 100건과 무관)'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 분석 크기: 정확히 128KB는 저장 가능(C는 B의 100건과 무관)'; end if;
      if not coalesce((select bool_and((x.v ->> 'ok')::boolean) from jsonb_array_elements(res) as x(v)
                       where x.v ->> 't' = '논문 크기: 정확히 512KB는 저장 가능'), false) then
        raise exception using errcode = 'RLSDP', message = '선행 검사 실패: 논문 크기: 정확히 512KB는 저장 가능'; end if;
      update public.theses set data = '{"title":"줄인 논문"}' where owner_id = auth.uid();
      get diagnostics n = row_count;
      if n <> 1 then raise exception '용량 초과 상태에서 논문 줄이기가 막힘(%건)', n; end if;
      delete from public.ai_analyses where id = 'rls-c-1';
      get diagnostics n = row_count;
      if n <> 1 then raise exception '용량 초과 상태에서 삭제가 막힘(%건)', n; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- A로 전환
    reset role;
    perform set_config('request.jwt.claims', '', true);
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}', true);

    -- #78
    v_t := '용량 차단: 관리자 자료 등록(CSV·KCI)도 거부';
    begin
      begin insert into public.materials (id, project_id, data) values ('rls-m6', 'rls-p1', '{}');
        raise exception '용량 초과인데 관리자 자료 등록됨';
      exception when disk_full then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception
      when sqlstate 'RLSDP' then res := res || jsonb_build_object('t', v_t, 'ok', false, 'skip', true, 'e', sqlerrm);
      when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm);
    end;

    -- 모든 검사 끝 → 이 구역의 변경을 전부 되돌리기 위한 신호(아래에서 받아서 정상 진행)
    raise exception using errcode = 'RLSOK', message = 'rollback test data';
  exception
    when sqlstate 'RLSOK' then
      null;
    when others then
      -- 준비 단계나 사용자 전환 같은 검사 밖 단계가 실패: 나머지는 실행하지 못함
      v_abort := sqlerrm;
  end;
  -- ══ 여기부터는 시험 변경이 모두 되돌려진 상태(역할도 원래 postgres) ══

  v_clean := not exists (select 1 from auth.users u where u.email like 'rls-%@example.test')
         and not exists (select 1 from public.projects p where p.id like 'rls-%')
         and not exists (select 1 from public.materials m where m.id like 'rls-%')
         and not exists (select 1 from public.ai_analyses a where a.id like 'rls-%')
         and (select s.initial_admin_email from public.app_settings s where s.id) is not distinct from v_before_email;

  select count(*) filter (where (e.v ->> 'ok')::boolean),
         count(*) filter (where not (e.v ->> 'ok')::boolean and not (e.v ? 'skip')),
         count(*) filter (where e.v ? 'skip'),
         count(*)
    into v_pass, v_fail, v_skip, v_done
  from jsonb_array_elements(res) as e(v);

  return query
  select 0,
         '요약'::text,
         case when v_fail = 0 and v_skip = 0 and v_done = v_expected and v_abort is null and v_clean then 'ALL PASS' else 'FAIL' end,
         pg_catalog.format('통과 %s · 실패 %s · 건너뜀(선행 실패) %s · 실행 %s/%s · 시험 데이터 정리 %s',
                           v_pass, v_fail, v_skip, v_done, v_expected, case when v_clean then '확인됨' else '확인 필요(남은 rls- 데이터 있음)' end);

  return query
  select e.ord::integer,
         e.v ->> 't',
         case when (e.v ->> 'ok')::boolean then 'PASS' when e.v ? 'skip' then 'SKIP' else 'FAIL' end,
         e.v ->> 'e'
  from jsonb_array_elements(res) with ordinality as e(v, ord);

  if v_abort is not null then
    return query select 99, '(중단) 검사 밖 단계 오류로 나머지 검사를 실행하지 못함'::text, 'FAIL'::text, v_abort;
  end if;
end;
$fn$;

-- 결과 표(이 SELECT가 마지막 문장이라 SQL Editor의 Results에 표시된다)
select test_no as "번호", test_item as "검사 항목", test_result as "결과", test_detail as "실패 이유"
from pg_temp.rls_checks()
order by test_no;
