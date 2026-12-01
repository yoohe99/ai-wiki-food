-- 0004(삭제 보관·관리자 프로젝트 삭제) 검증 — 결과를 표(SELECT)로 보여 준다
--
-- 실행 방법(Supabase SQL Editor, 개발용 프로젝트에서만)
--   1) 0001 → 0002 → 0003 → 0004 적용 후, 이 파일 전체를 붙여 넣고 아무것도 선택하지 않은 상태에서 Run 한 번.
--   2) Results 표: 번호 0 = 요약(ALL PASS/FAIL), 번호 1~14 = 검사별 PASS/FAIL/SKIP과 실패 이유, 번호 99 = 중단 이유.
-- 시험 데이터 처리: 모든 검사는 임시 함수 안의 되돌림 구역에서 실행되고, 끝나면 통째로 되돌린 뒤 결과만 보여 준다.
-- 실행 조건: rls_checks.sql과 같음(postgres 역할, auth.users에 시험 행을 넣을 권한, 개발 DB 250MB 미만, rls4- 시험 데이터 없음).

create or replace function pg_temp.store_support_checks()
returns table (test_no integer, test_item text, test_result text, test_detail text)
language plpgsql
as $fn$
declare
  v_expected constant integer := 14;
  res jsonb := '[]'::jsonb;
  v_t text;
  n integer;
  r jsonb;
  v_before_email text;
  v_clean boolean;
  v_pass integer; v_fail integer; v_skip integer; v_done integer;
  v_abort text;
  A constant uuid := 'aaaaaaaa-4444-0000-0000-00000000000a';
  B constant uuid := 'bbbbbbbb-4444-0000-0000-00000000000b';
begin
  select s.initial_admin_email into v_before_email from public.app_settings s where s.id;

  begin
    -- 준비(소유자): 관리자 A, 일반 사용자 B, 프로젝트 2개, p1에 자료 2·생성 이력 1, p2에 B의 논문
    insert into public.app_settings (id, initial_admin_email) values (true, 'rls4-admin@example.test')
    on conflict (id) do update set initial_admin_email = excluded.initial_admin_email;
    if public.storage_level() <> 'ok' then raise exception '준비 실패: 개발 DB 용량 단계가 ok가 아님'; end if;
    if exists (select 1 from auth.users where email like 'rls4-%@example.test') or exists (select 1 from public.projects where id like 'rls4-%') then
      raise exception '준비 실패: 이전 시험 데이터(rls4-…)가 남아 있음'; end if;
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
      (A, 'rls4-admin@example.test', now(), '{}'), (B, 'rls4-user@example.test', now(), '{}');
    update public.profiles set role = 'admin' where id = A;
    insert into public.projects (id, data) values ('rls4-p1', '{"id":"rls4-p1"}'), ('rls4-p2', '{"id":"rls4-p2"}');
    insert into public.materials (id, project_id, data) values
      ('rls4-m1', 'rls4-p1', '{"id":"rls4-m1"}'), ('rls4-m2', 'rls4-p1', '{"id":"rls4-m2"}');
    insert into public.provisioning_log (id, project_id, data) values ('rls4-l1', 'rls4-p1', '{"id":"rls4-l1"}');

    -- ── 일반 사용자 B ──
    set local role authenticated;
    perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', B), true);

    v_t := 'B: 논문·분석 저장 후 본인 분석 삭제 → 보관 기록이 생김(B 본인은 보관 기록을 볼 수 없음)';
    begin
      insert into public.theses (owner_id, project_id, data) values (B, 'rls4-p2', '{"title":"B 논문"}');
      insert into public.ai_analyses (id, owner_id, project_id, kind, status, data)
      values ('rls4-a1', B, 'rls4-p1', 'summary', 'completed', '{"id":"rls4-a1"}');
      delete from public.ai_analyses where id = 'rls4-a1';
      get diagnostics n = row_count;
      if n <> 1 then raise exception '본인 분석 삭제가 안 됨(%건)', n; end if;
      select count(*) into n from public.deleted_records;
      if n <> 0 then raise exception 'B가 보관 기록을 봄(%건)', n; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := 'B: 보관 기록 직접 쓰기·수정·삭제 거부';
    begin
      begin insert into public.deleted_records (table_name, record_id, data) values ('materials', 'x', '{}');
        raise exception '보관 기록을 직접 씀'; exception when insufficient_privilege then null; end;
      begin update public.deleted_records set data = '{}';
        raise exception '보관 기록을 직접 고침'; exception when insufficient_privilege then null; end;
      begin delete from public.deleted_records;
        raise exception '보관 기록을 직접 지움'; exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := 'B: admin_delete_project 거부(42501), 프로젝트 그대로';
    begin
      begin perform public.admin_delete_project('rls4-p1');
        raise exception '일반 사용자가 프로젝트를 지움'; exception when insufficient_privilege then null; end;
      reset role;
      if not exists (select 1 from public.projects where id = 'rls4-p1') then raise exception '프로젝트가 사라짐'; end if;
      set local role authenticated;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := 'B: admin_purge_deleted_records 거부(42501)';
    begin
      begin perform public.admin_purge_deleted_records(30);
        raise exception '일반 사용자가 보관 기록을 정리함'; exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := 'B: 내부 함수 archive_deleted_row 실행 거부';
    begin
      begin perform public.archive_deleted_row();
        raise exception '트리거 함수를 직접 호출함'; exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    -- ── 비로그인(anon) ──
    reset role;
    set local role anon;
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_t := 'anon: 보관 기록 읽기·admin_delete_project 실행 거부';
    begin
      begin perform count(*) from public.deleted_records;
        raise exception 'anon이 보관 기록을 읽음'; exception when insufficient_privilege then null; end;
      begin perform public.admin_delete_project('rls4-p1');
        raise exception 'anon이 프로젝트 삭제 함수를 호출'; exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    -- ── 관리자 A ──
    reset role;
    set local role authenticated;
    perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', A), true);

    v_t := '관리자: 논문이 있는 프로젝트(p2) 삭제 거부(23503), 프로젝트·논문 그대로';
    begin
      begin perform public.admin_delete_project('rls4-p2');
        raise exception '사용자 논문이 있는데 프로젝트가 지워짐'; exception when foreign_key_violation then null; end;
      if not exists (select 1 from public.projects where id = 'rls4-p2') then raise exception '프로젝트가 사라짐'; end if;
      if not exists (select 1 from public.theses where project_id = 'rls4-p2') then raise exception '논문이 사라짐'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := '관리자: 프로젝트(p1) 삭제 → 자료 2·생성 이력 1·프로젝트가 한 번에 지워짐';
    begin
      r := public.admin_delete_project('rls4-p1');
      if r is null or (r ->> 'materials')::int <> 2 or (r ->> 'provisioningLog')::int <> 1 then
        raise exception '반환값이 이상함(%)', r; end if;
      if exists (select 1 from public.projects where id = 'rls4-p1') or exists (select 1 from public.materials where project_id = 'rls4-p1')
         or exists (select 1 from public.provisioning_log where project_id = 'rls4-p1') then
        raise exception '지워지지 않은 행이 있음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := '관리자: 없는 프로젝트 삭제는 null(오류 없음)';
    begin
      if public.admin_delete_project('rls4-none') is not null then raise exception 'null이 아님'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := '보관 기록: 프로젝트 1·자료 2·생성 이력 1(지운 사람 = 관리자)·분석 1(소유자 = B) 보관';
    begin
      if (select count(*) from public.deleted_records where record_id like 'rls4-%') <> 5 then
        raise exception '보관 기록 수가 5가 아님(%)', (select count(*) from public.deleted_records where record_id like 'rls4-%'); end if;
      if (select count(*) from public.deleted_records where record_id in ('rls4-p1', 'rls4-m1', 'rls4-m2', 'rls4-l1') and deleted_by = A) <> 4 then
        raise exception '관리자 삭제 기록의 지운 사람이 A가 아님'; end if;
      if not exists (select 1 from public.deleted_records where table_name = 'ai_analyses' and record_id = 'rls4-a1'
                     and owner_id = B and deleted_by = B and data -> 'data' ->> 'id' = 'rls4-a1') then
        raise exception '분석 보관 기록의 소유자·내용이 이상함'; end if;
      if not exists (select 1 from public.deleted_records where record_id = 'rls4-m1' and project_id = 'rls4-p1' and data ? 'data') then
        raise exception '자료 보관 기록에 원래 행이 없음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := '관리자: 보관 기록 정리는 7일 이상만(6일 거부, 7일은 최근 기록 0건 삭제)';
    begin
      begin perform public.admin_purge_deleted_records(6);
        raise exception '7일 미만 정리가 허용됨'; exception when invalid_parameter_value then null; end;
      if public.admin_purge_deleted_records(7) <> 0 then raise exception '방금 만든 보관 기록이 지워짐'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := '관리자: 보관 기록 직접 삭제 거부(정리 함수로만)';
    begin
      begin delete from public.deleted_records;
        raise exception '관리자가 보관 기록을 직접 지움'; exception when insufficient_privilege then null; end;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    -- ── 용량 보호: 개인 보관 기록 상한 ──
    reset role;
    set local role authenticated;
    perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', B), true);
    v_t := '용량 보호: 사용자가 분석을 22번 만들고 지워도 본인 보관 기록은 최근 20건만 남음';
    begin
      for n in 1..22 loop
        insert into public.ai_analyses (id, owner_id, project_id, kind, status, data)
        values ('rls4-x' || n, B, 'rls4-p2', 'summary', 'completed', jsonb_build_object('id', 'rls4-x' || n));
        delete from public.ai_analyses where id = 'rls4-x' || n;
      end loop;
      reset role;
      select count(*) into n from public.deleted_records where owner_id = B;
      if n <> 20 then raise exception 'B의 보관 기록이 20건이 아님(%)', n; end if;
      if not exists (select 1 from public.deleted_records where record_id = 'rls4-x22') then raise exception '가장 최근 기록이 없음'; end if;
      if exists (select 1 from public.deleted_records where record_id in ('rls4-a1', 'rls4-x1', 'rls4-x2')) then
        raise exception '오래된 기록이 정리되지 않음'; end if;
      if (select count(*) from public.deleted_records where record_id in ('rls4-p1', 'rls4-m1', 'rls4-m2', 'rls4-l1')) <> 4 then
        raise exception '관리자가 지운 공용 기록이 상한 정리에 휩쓸림'; end if;
      set local role authenticated;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    v_t := '용량 보호: 300MB 차단 단계에서는 개인 기록 삭제를 보관하지 않고, 관리자의 공용 자료 삭제는 보관';
    begin
      perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', B), true);
      insert into public.ai_analyses (id, owner_id, project_id, kind, status, data)
      values ('rls4-y1', B, 'rls4-p2', 'summary', 'completed', '{"id":"rls4-y1"}');
      reset role;
      insert into public.materials (id, project_id, data) values ('rls4-m9', 'rls4-p2', '{"id":"rls4-m9"}');
      update public.app_settings set storage_warn_bytes = 1, storage_block_bytes = 2 where id;
      set local role authenticated;
      delete from public.ai_analyses where id = 'rls4-y1';
      get diagnostics n = row_count;
      if n <> 1 then raise exception '차단 단계에서 본인 분석 삭제가 막힘'; end if;
      perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', A), true);
      delete from public.materials where id = 'rls4-m9';
      get diagnostics n = row_count;
      if n <> 1 then raise exception '차단 단계에서 관리자 자료 삭제가 막힘'; end if;
      reset role;
      if exists (select 1 from public.deleted_records where record_id = 'rls4-y1') then raise exception '차단 단계인데 개인 기록이 보관됨'; end if;
      if not exists (select 1 from public.deleted_records where record_id = 'rls4-m9' and deleted_by = A) then raise exception '관리자 자료 삭제가 보관되지 않음'; end if;
      res := res || jsonb_build_object('t', v_t, 'ok', true);
    exception when others then res := res || jsonb_build_object('t', v_t, 'ok', false, 'e', sqlerrm); end;

    raise exception using errcode = 'RLSOK', message = 'rollback test data';
  exception
    when sqlstate 'RLSOK' then null;
    when others then v_abort := sqlerrm;
  end;

  v_clean := not exists (select 1 from auth.users u where u.email like 'rls4-%@example.test')
         and not exists (select 1 from public.projects p where p.id like 'rls4-%')
         and not exists (select 1 from public.deleted_records d where d.record_id like 'rls4-%')
         and (select s.initial_admin_email from public.app_settings s where s.id) is not distinct from v_before_email;

  select count(*) filter (where (e.v ->> 'ok')::boolean),
         count(*) filter (where not (e.v ->> 'ok')::boolean and not (e.v ? 'skip')),
         count(*) filter (where e.v ? 'skip'),
         count(*)
    into v_pass, v_fail, v_skip, v_done
  from jsonb_array_elements(res) as e(v);

  return query
  select 0, '요약'::text,
         case when v_fail = 0 and v_skip = 0 and v_done = v_expected and v_abort is null and v_clean then 'ALL PASS' else 'FAIL' end,
         pg_catalog.format('통과 %s · 실패 %s · 실행 %s/%s · 시험 데이터 정리 %s',
                           v_pass, v_fail, v_done, v_expected, case when v_clean then '확인됨' else '확인 필요' end);
  return query
  select e.ord::integer, e.v ->> 't', case when (e.v ->> 'ok')::boolean then 'PASS' else 'FAIL' end, e.v ->> 'e'
  from jsonb_array_elements(res) with ordinality as e(v, ord);
  if v_abort is not null then
    return query select 99, '(중단) 검사 밖 단계 오류로 나머지 검사를 실행하지 못함'::text, 'FAIL'::text, v_abort;
  end if;
end;
$fn$;

select test_no as "번호", test_item as "검사 항목", test_result as "결과", test_detail as "실패 이유"
from pg_temp.store_support_checks()
order by test_no;
