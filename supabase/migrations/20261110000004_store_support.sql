-- AI-WIKI-FOOD Supabase 0004: SupabaseStore 지원 — 삭제 보관(deleted_records)과 관리자 프로젝트 삭제
-- 아직 실행하지 않는다(검토용). 0001 → 0002 → 0003 다음에 실행. 다시 실행해도 안전하다(기존 데이터 삭제 없음).
--
-- 1) 삭제 보관: 로컬 JSON 모드의 data/trash/ 보관 파일을 대신한다.
--    projects·materials·theses·ai_analyses·provisioning_log에서 행이 지워지면 트리거가 지워진 행 전체를
--    deleted_records에 자동으로 복사한다. 앱 코드가 보관을 잊어도 빠지지 않는다. 관리자만 읽을 수 있다.
--    개인 기록(논문·AI 분석)은 소유자별 최근 20건만 보관하고, 300MB 차단 단계에서는 보관하지 않는다(용량 보호).
--    TRUNCATE(소유자만 가능)는 보관되지 않는다.
-- 2) admin_delete_project: 프로젝트의 자료·생성 이력·프로젝트를 한 트랜잭션에서 지운다.
--    (0001에서 자료·논문의 프로젝트 외래키가 on delete restrict라 프로젝트만 따로 지울 수 없음)
--    사용자 논문이 남아 있으면 지우지 않는다(다른 사용자의 논문을 관리자가 한꺼번에 날리는 일 방지).
--    AI 분석 기록은 프로젝트 외래키가 없어 남는다(로컬 JSON 모드와 같음).
-- 3) admin_purge_deleted_records: 오래된 보관 기록 정리(관리자, 7일 이상 지난 것만).

-- ── 1. 삭제 보관 테이블 ───────────────────────────────────
create table if not exists public.deleted_records (
  id uuid primary key default gen_random_uuid(),
  table_name text not null
    check (table_name in ('projects', 'materials', 'theses', 'ai_analyses', 'provisioning_log')),
  record_id text not null,
  owner_id uuid,           -- 논문·AI 분석의 원래 소유자(외래키 없음: 계정이 지워져도 보관 기록은 남김)
  project_id text,
  data jsonb not null,     -- 지워진 행 전체(칸 + data)
  deleted_by uuid,         -- 지운 사람(auth.uid()). 소유자 SQL·계정 삭제로 지워졌으면 null
  deleted_at timestamptz not null default now()
);
create index if not exists deleted_records_deleted_at_idx on public.deleted_records (deleted_at);
create index if not exists deleted_records_record_idx on public.deleted_records (table_name, record_id);

alter table public.deleted_records enable row level security;
revoke all on table public.deleted_records from public, anon, authenticated;
grant select on public.deleted_records to authenticated;   -- 행은 관리자만(RLS). 직접 쓰기·수정·삭제 권한 없음

drop policy if exists deleted_records_admin_read on public.deleted_records;
create policy deleted_records_admin_read on public.deleted_records
  for select to authenticated using ((select public.is_admin()));

-- ── 2. 삭제 보관 트리거 ───────────────────────────────────
-- 정의자 권한: 일반 사용자는 deleted_records에 쓰기 권한이 없으므로 소유자 권한으로 기록한다.
-- 행의 칸은 to_jsonb(old)로 읽는다(테이블마다 칸이 달라도 같은 함수를 쓸 수 있게).
-- 용량 보호(Free 플랜): 개인 기록(논문·AI 분석)은 사용자가 "만들기 → 지우기"를 반복하면 보관 기록이
--   끝없이 쌓일 수 있으므로,
--   - 소유자별로 최근 20건만 보관하고 오래된 것은 바로 지운다(최악 20 × 512KB ≈ 10MB/사용자),
--   - DB가 300MB 차단 단계이면 개인 기록은 보관하지 않는다(삭제로 공간을 비울 수 있게).
--   공용 자료·프로젝트·생성 이력은 관리자만 지울 수 있으므로 개수 제한 없이 항상 보관한다.
create or replace function public.archive_deleted_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := pg_catalog.to_jsonb(old);
  v_owner uuid := (v_row ->> 'owner_id')::uuid;
begin
  if v_owner is not null and public.storage_level() = 'blocked' then
    return old;
  end if;

  insert into public.deleted_records (table_name, record_id, owner_id, project_id, data, deleted_by, deleted_at)
  values (
    tg_table_name,
    v_row ->> 'id',
    v_owner,
    v_row ->> 'project_id',
    v_row,
    auth.uid(),
    pg_catalog.clock_timestamp()   -- 같은 트랜잭션 안의 여러 삭제도 순서가 구분되게
  );

  if v_owner is not null then
    delete from public.deleted_records d
     where d.id in (
       select x.id from public.deleted_records x
        where x.owner_id = v_owner
        order by x.deleted_at desc, x.id desc
        offset 20
     );
  end if;
  return old;
end;
$$;

drop trigger if exists projects_archive_delete on public.projects;
create trigger projects_archive_delete after delete on public.projects
  for each row execute function public.archive_deleted_row();
drop trigger if exists materials_archive_delete on public.materials;
create trigger materials_archive_delete after delete on public.materials
  for each row execute function public.archive_deleted_row();
drop trigger if exists theses_archive_delete on public.theses;
create trigger theses_archive_delete after delete on public.theses
  for each row execute function public.archive_deleted_row();
drop trigger if exists ai_analyses_archive_delete on public.ai_analyses;
create trigger ai_analyses_archive_delete after delete on public.ai_analyses
  for each row execute function public.archive_deleted_row();
drop trigger if exists provisioning_log_archive_delete on public.provisioning_log;
create trigger provisioning_log_archive_delete after delete on public.provisioning_log
  for each row execute function public.archive_deleted_row();

-- ── 3. 관리자 프로젝트 삭제 ───────────────────────────────
-- 호출자 권한(SECURITY INVOKER): 모든 삭제가 RLS(관리자만 공용 자료 삭제)를 그대로 거친다.
-- 반환: 없는 프로젝트면 null, 지웠으면 {"materials": 지운 자료 수, "provisioningLog": 지운 이력 수}
create or replace function public.admin_delete_project(p_project_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_theses integer;
  v_materials integer;
  v_logs integer;
begin
  if not public.is_admin() then
    raise exception '관리자만 프로젝트를 삭제할 수 있습니다' using errcode = '42501';
  end if;

  -- 프로젝트 행을 잠가, 삭제하는 동안 새 자료·논문이 이 프로젝트에 붙지 못하게 한다(외래키 확인이 이 잠금을 기다림).
  perform 1 from public.projects p where p.id = p_project_id for update;
  if not found then
    return null;
  end if;

  select pg_catalog.count(*) into v_theses from public.theses t where t.project_id = p_project_id;
  if v_theses > 0 then
    raise exception '이 프로젝트에 사용자 논문 %편이 있어 삭제할 수 없습니다. 논문을 먼저 정리하세요.', v_theses
      using errcode = '23503';
  end if;

  delete from public.materials m where m.project_id = p_project_id;
  get diagnostics v_materials = row_count;
  delete from public.provisioning_log l where l.project_id = p_project_id;
  get diagnostics v_logs = row_count;
  delete from public.projects p where p.id = p_project_id;

  return pg_catalog.jsonb_build_object('materials', v_materials, 'provisioningLog', v_logs);
end;
$$;

-- ── 4. 오래된 보관 기록 정리(관리자) ──────────────────────
create or replace function public.admin_purge_deleted_records(p_older_than_days integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception '관리자만 보관 기록을 정리할 수 있습니다' using errcode = '42501';
  end if;
  if p_older_than_days is null or p_older_than_days < 7 then
    raise exception '보관 기록은 7일 이상 지난 것만 정리할 수 있습니다' using errcode = '22023';
  end if;
  delete from public.deleted_records d
   where d.deleted_at < pg_catalog.now() - pg_catalog.make_interval(days => p_older_than_days);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ── 5. 함수 실행 권한 ─────────────────────────────────────
revoke execute on function public.archive_deleted_row() from public, anon, authenticated;   -- 트리거 전용
revoke execute on function public.admin_delete_project(text) from public, anon, authenticated;
revoke execute on function public.admin_purge_deleted_records(integer) from public, anon, authenticated;
grant execute on function public.admin_delete_project(text) to authenticated;               -- 함수 안에서 관리자 재확인
grant execute on function public.admin_purge_deleted_records(integer) to authenticated;     -- 함수 안에서 관리자 재확인
