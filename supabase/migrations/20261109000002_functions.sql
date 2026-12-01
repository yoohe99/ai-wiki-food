-- AI-WIKI-FOOD Supabase: 함수·트리거(Free 플랜 장기 운영용)
-- 아직 실행하지 않는다(검토용). 0001_schema 다음에 실행.
--
-- 보안 규칙
-- - SECURITY DEFINER 함수는 모두 search_path = '' 로 고정하고 스키마를 전부 적는다(검색 경로 바꿔치기 방지).
--   동적 SQL(EXECUTE)은 쓰지 않는다.
-- - greatest()·least()·coalesce()·nullif()는 함수가 아니라 SQL 문법이라 pg_catalog.를 붙이면 오류가 난다(붙이지 않아도 검색 경로의 영향을 받지 않음).
-- - 역할은 로그인 토큰(JWT)에 적힌 값을 믿지 않고 항상 public.profiles에서 읽는다.
-- - 일반 사용자 요청은 DB 역할 'authenticated'로 실행된다. 정의자 권한 함수 안에서는 소유자 권한으로 바뀌므로,
--   "직접 수정 금지" 트리거는 current_user가 authenticated/anon일 때만 막는다(함수 경유 변경만 허용).
-- - 오류 코드: 42501 권한 없음 / 54000 크기·개수 한도 초과 / 53100 DB 용량 기준 초과 / 22023 잘못된 값 / P0002 없음

-- ── 공통: updated_at 자동 갱신 ────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at before update on public.projects
  for each row execute function public.set_updated_at();
drop trigger if exists materials_set_updated_at on public.materials;
create trigger materials_set_updated_at before update on public.materials
  for each row execute function public.set_updated_at();
drop trigger if exists theses_set_updated_at on public.theses;
create trigger theses_set_updated_at before update on public.theses
  for each row execute function public.set_updated_at();
drop trigger if exists ai_analyses_set_updated_at on public.ai_analyses;
create trigger ai_analyses_set_updated_at before update on public.ai_analyses
  for each row execute function public.set_updated_at();

-- ── 관리자 여부(정책에서 사용) ────────────────────────────
-- profiles의 RLS를 다시 타지 않도록 정의자 권한으로 읽는다(정책 재귀 방지).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- ── DB 용량 단계(내부용) ──────────────────────────────────
-- DB 전체 크기(바이트). 읽을 수 없으면 null(오류로 모든 쓰기가 멈추지 않도록).
-- pg_database_size는 DB 접속(CONNECT) 권한이 필요하다. 이 함수는 정의자 권한(소유자 postgres)으로 실행되므로
-- 일반 사용자 권한과 무관하게 동작한다. 실패 시 WARNING을 Postgres 로그에 남긴다.
create or replace function public.db_size_bytes()
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return pg_catalog.pg_database_size(pg_catalog.current_database());
exception when others then
  raise warning 'ai-wiki: pg_database_size 실패(%): %', sqlstate, sqlerrm;
  return null;
end;
$$;

-- ok: 250MB 미만 / warning: 250MB 이상(관리자 경고) / blocked: 300MB 이상(신규 AI·대용량 쓰기 차단)
-- unknown: 크기를 읽지 못함 → 쓰기는 허용(실패 시 열림)하고 관리자 보고에 표시. Free 플랜 500MB 자체 한도가 최후 방어선.
create or replace function public.storage_level()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_size bigint := public.db_size_bytes();
  v_warn bigint;
  v_block bigint;
begin
  select s.storage_warn_bytes, s.storage_block_bytes into v_warn, v_block from public.app_settings s where s.id;
  if v_size is null then
    return 'unknown';
  elsif v_block is null then
    return 'ok';                                  -- 설정 전(초기 적용 직후)
  elsif v_size >= v_block then
    return 'blocked';
  elsif v_size >= v_warn then
    return 'warning';
  end if;
  return 'ok';
end;
$$;

-- ── 새 사용자 → 프로필 자동 생성(항상 일반 사용자) ───────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    pg_catalog.lower(coalesce(new.email, '')),
    pg_catalog.left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 100),
    'user'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;   -- 같은 이름의 템플릿 트리거가 있으면 교체
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 이 SQL을 적용하기 전에 이미 로그인한 계정이 있으면 프로필을 채운다(항상 일반 사용자).
insert into public.profiles (id, email, display_name, role)
select u.id,
       pg_catalog.lower(coalesce(u.email, '')),
       pg_catalog.left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''), 100),
       'user'
from auth.users u
on conflict (id) do nothing;

-- ── 역할·한도·이메일·id는 직접 수정 금지(함수 경유만) ──────
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.role is distinct from old.role
    or new.ai_daily_limit is distinct from old.ai_daily_limit
    or new.email is distinct from old.email
    or new.id is distinct from old.id
  ) then
    raise exception '역할·한도·이메일은 직접 바꿀 수 없습니다' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_update on public.profiles;
create trigger profiles_guard_update before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ── 개인 자료의 소유자 고정 ───────────────────────────────
-- 새 기록의 소유자는 항상 요청한 본인. 기존 기록의 소유자는 바꿀 수 없다(일반 요청 기준).
-- 트리거 이름(…_guard_owner)이 한도 트리거(…_limits)보다 알파벳 순으로 앞이라 먼저 실행된다.
create or replace function public.guard_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.owner_id := auth.uid();
    elsif new.owner_id is distinct from old.owner_id then
      raise exception '소유자는 바꿀 수 없습니다' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists theses_guard_owner on public.theses;
create trigger theses_guard_owner before insert or update on public.theses
  for each row execute function public.guard_owner();
drop trigger if exists ai_analyses_guard_owner on public.ai_analyses;
create trigger ai_analyses_guard_owner before insert or update on public.ai_analyses
  for each row execute function public.guard_owner();

-- ── 기록 크기·개수·DB 용량 한도(모든 역할에 적용) ──────────
-- 정의자 권한: 일반 사용자는 app_settings를 읽을 수 없으므로 소유자 권한으로 설정을 읽는다.
-- 용량 'blocked'(300MB 이상)이면: 새 기록 추가와 크기가 커지는 수정은 막고, 삭제·줄이는 수정은 허용한다.
create or replace function public.enforce_record_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.app_settings%rowtype;
  v_new_size integer := pg_catalog.octet_length(new.data::text);
  v_old_size integer := case when tg_op = 'UPDATE' then pg_catalog.octet_length(old.data::text) else 0 end;
  v_max integer;
  v_label text;
  v_count integer;
  v_level text;
begin
  select * into s from public.app_settings where id;
  if not found then
    raise exception '서비스 설정(app_settings)이 없습니다' using errcode = 'P0002';
  end if;

  if tg_table_name = 'ai_analyses' then
    v_max := s.max_analysis_bytes; v_label := 'AI 분석 기록';
  elsif tg_table_name = 'theses' then
    v_max := s.max_thesis_bytes; v_label := '논문';
  elsif tg_table_name = 'materials' then
    v_max := s.max_material_bytes; v_label := '연구 자료';
  elsif tg_table_name = 'projects' then
    v_max := s.max_project_bytes; v_label := '프로젝트';
  else
    raise exception '한도가 정의되지 않은 테이블: %', tg_table_name using errcode = '22023';
  end if;

  if v_new_size > v_max then
    raise exception '% 1건의 크기(% 바이트)가 한도(% 바이트)를 넘습니다', v_label, v_new_size, v_max
      using errcode = '54000';
  end if;

  if tg_op = 'INSERT' or v_new_size > v_old_size then
    v_level := public.storage_level();
    if v_level in ('warning', 'blocked') then
      -- 250MB 이상 구간에서는 "크기 측정 → 저장"을 전역 잠금으로 한 줄로 세운다.
      -- 잠금은 트랜잭션이 끝날 때까지 유지되고, 새 행이 쓰이면 파일이 그 즉시 늘어나므로
      -- 다음 트랜잭션은 앞 트랜잭션이 늘린 크기를 보고 다시 판단한다(동시 통과로 300MB를 넘는 문제 방지).
      -- 250MB 미만에서는 잠그지 않는다: 한 건 최대 512KB라 동시 요청으로 50MB를 한꺼번에 넘을 수 없다.
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai-wiki:storage', 0));
      v_level := public.storage_level();
    end if;
    if v_level = 'blocked' then
      raise exception 'DB 저장 공간이 운영 기준(%MB)에 도달해 새 기록 저장이 제한되었습니다. 관리자에게 문의하세요.',
        s.storage_block_bytes / 1048576 using errcode = '53100';
    end if;
  end if;

  if tg_table_name = 'ai_analyses' and tg_op = 'INSERT' then
    -- 같은 사용자의 동시 저장이 개수 확인을 함께 통과하지 못하도록 사용자별로 순서를 맞춘다.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai-wiki:analyses:' || new.owner_id::text, 0));
    select pg_catalog.count(*) into v_count from public.ai_analyses a where a.owner_id = new.owner_id;
    if v_count >= s.max_analyses_per_user then
      raise exception 'AI 분석 기록은 사용자당 최대 %건까지 저장할 수 있습니다. 오래된 기록을 지운 뒤 다시 시도하세요.',
        s.max_analyses_per_user using errcode = '54000';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists ai_analyses_limits on public.ai_analyses;
create trigger ai_analyses_limits before insert or update on public.ai_analyses
  for each row execute function public.enforce_record_limits();
drop trigger if exists theses_limits on public.theses;
create trigger theses_limits before insert or update on public.theses
  for each row execute function public.enforce_record_limits();
drop trigger if exists materials_limits on public.materials;
create trigger materials_limits before insert or update on public.materials
  for each row execute function public.enforce_record_limits();
drop trigger if exists projects_limits on public.projects;
create trigger projects_limits before insert or update on public.projects
  for each row execute function public.enforce_record_limits();

-- ── 최초 관리자 지정(본인만, 조건 충족 시) ────────────────
-- 서버가 Google 로그인 직후 INITIAL_ADMIN_EMAIL과 비교한 뒤 호출하고, 여기서 한 번 더 확인한다.
-- 조건: 로그인한 본인 + 계정 이메일 인증 완료 + Google 신원 정보에서 같은 이메일이 인증됨
--       + 그 이메일이 app_settings.initial_admin_email과 같음. 대상은 항상 auth.uid()(다른 사람 지정 불가).
create or replace function public.claim_initial_admin()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_target text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;

  select pg_catalog.lower(u.email) into v_email
  from auth.users u
  where u.id = v_uid and u.email_confirmed_at is not null;

  select s.initial_admin_email into v_target from public.app_settings s where s.id;

  if v_email is null or v_target is null or v_email <> v_target then
    return false;
  end if;

  if not exists (
    select 1 from auth.identities i
    where i.user_id = v_uid
      and i.provider = 'google'
      and pg_catalog.lower(i.identity_data ->> 'email') = v_email
      and coalesce((i.identity_data ->> 'email_verified')::boolean, false)
  ) then
    return false;
  end if;

  update public.profiles set role = 'admin' where id = v_uid and role <> 'admin';
  return true;
end;
$$;

-- ── 관리자 전용: 역할 변경 ────────────────────────────────
-- 최초 관리자와 마지막 관리자는 강등할 수 없다. 관리자 수 확인은 전역 잠금 안에서 해 동시 강등 경쟁을 막는다.
create or replace function public.admin_set_role(p_target uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
  v_email text;
begin
  if not public.is_admin() then
    raise exception '관리자만 역할을 바꿀 수 있습니다' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'user') then
    raise exception '알 수 없는 역할입니다' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai-wiki:admin-roles', 0));

  select p.role, p.email into v_current, v_email from public.profiles p where p.id = p_target for update;
  if v_current is null then
    raise exception '사용자를 찾을 수 없습니다' using errcode = 'P0002';
  end if;

  if v_current = 'admin' and p_role = 'user' then
    if v_email = (select s.initial_admin_email from public.app_settings s where s.id) then
      raise exception '최초 관리자는 강등할 수 없습니다' using errcode = '42501';
    end if;
    if (select pg_catalog.count(*) from public.profiles where role = 'admin') <= 1 then
      raise exception '마지막 관리자는 강등할 수 없습니다' using errcode = '42501';
    end if;
  end if;

  update public.profiles set role = p_role where id = p_target;
end;
$$;

-- ── 관리자 전용: 사용자별 AI 한도(null = 역할별 기본값) ───
create or replace function public.admin_set_ai_limit(p_target uuid, p_limit integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 한도를 바꿀 수 있습니다' using errcode = '42501';
  end if;
  if p_limit is not null and (p_limit < 0 or p_limit > 1000) then
    raise exception '한도는 0~1000 사이여야 합니다' using errcode = '22023';
  end if;
  update public.profiles set ai_daily_limit = p_limit where id = p_target;
  if not found then
    raise exception '사용자를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
end;
$$;

-- ── 관리자 전용: AI 기본·전체 한도(크기·용량 기준과 최초 관리자 이메일은 바꿀 수 없음) ──
create or replace function public.admin_update_ai_settings(
  p_default_user_limit integer,
  p_default_admin_limit integer,
  p_global_limit integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 설정을 바꿀 수 있습니다' using errcode = '42501';
  end if;
  if p_default_user_limit is null or p_default_admin_limit is null or p_global_limit is null
     or least(p_default_user_limit, p_default_admin_limit, p_global_limit) < 0
     or p_global_limit > 1000
     or greatest(p_default_user_limit, p_default_admin_limit) > p_global_limit then
    -- 실수로 큰 값을 넣어 Gemini 비용이 급증하는 것을 막는 안전장치(1000 초과는 소유자 SQL로만)
    raise exception '한도는 0 이상, 전체 한도 1000 이하, 사용자·관리자 기본 한도는 전체 한도 이하여야 합니다' using errcode = '22023';
  end if;
  update public.app_settings
     set default_user_daily_limit = p_default_user_limit,
         default_admin_daily_limit = p_default_admin_limit,
         global_daily_limit = p_global_limit,
         updated_at = pg_catalog.now()
   where id;
end;
$$;

-- ── 관리자 경고 문구(내부용) ──────────────────────────────
-- 'ok'면 null. 측정 실패(unknown)도 반드시 경고로 바꿔 관리자에게 보인다.
create or replace function public.storage_alert_message(p_level text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_level
    when 'unknown' then 'DB 크기를 측정하지 못했습니다. 쓰기는 허용 중이므로 Supabase 대시보드에서 DB 크기를 직접 확인하세요.'
    when 'blocked' then 'DB가 300MB 운영 기준에 도달해 새 AI 실행과 새 기록 저장이 차단되었습니다. 오래된 분석 기록을 정리하세요.'
    when 'warning' then 'DB가 250MB 경고 기준을 넘었습니다. 300MB에서 새 기록 저장이 차단됩니다.'
    else null
  end;
$$;

-- ── 관리자 전용: DB 용량 보고(250MB 경고·300MB 차단 판단) ──
create or replace function public.admin_storage_report()
returns table (
  level text, alert text, db_bytes bigint, warn_bytes bigint, block_bytes bigint,
  table_bytes jsonb, analyses_count bigint, materials_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_level text := public.storage_level();
begin
  if not public.is_admin() then
    raise exception '관리자만 볼 수 있습니다' using errcode = '42501';
  end if;
  return query
  select v_level,
         public.storage_alert_message(v_level),
         public.db_size_bytes(),
         s.storage_warn_bytes,
         s.storage_block_bytes,
         (select pg_catalog.jsonb_object_agg(c.relname, pg_catalog.pg_total_relation_size(c.oid))
            from pg_catalog.pg_class c
            join pg_catalog.pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'),
         (select pg_catalog.count(*) from public.ai_analyses),
         (select pg_catalog.count(*) from public.materials)
  from public.app_settings s where s.id;
end;
$$;

-- ── Gemini 사용량: 예약(호출 전) ──────────────────────────
-- 사용자 한도와 서비스 전체 한도를 한 트랜잭션에서 함께 확인하고, 둘 다 여유가 있을 때만 둘 다 1 늘린다.
-- 잠금 순서(전체 → 사용자)를 고정해 교착을 막는다. 하루 기준은 app_settings.timezone(기본 Asia/Seoul).
-- DB 용량이 300MB 이상이면 새 AI 실행 자체를 막는다(storage_limit).
-- 반환: status = ok / user_limit / global_limit / storage_limit.
--   ok일 때만 reservation_id와 settle_secret(정산 비밀값, 64자)이 있다.
--   settle_secret은 DB에 해시로만 저장되며, 서버 메모리에서만 다루고 브라우저로 보내지 않는다.
create or replace function public.reserve_ai_call(p_kind text)
returns table (
  status text, reservation_id uuid, settle_secret text,
  user_limit integer, user_used integer, global_remaining integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_own_limit integer;
  v_limit integer;
  v_global_limit integer;
  v_tz text;
  v_day date;
  v_global_used integer;
  v_user_used integer;
  v_id uuid;
  v_secret text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('summary', 'qa', 'compare', 'trend', 'gap', 'research-question', 'draft', 'draft-grounded') then
    raise exception '알 수 없는 AI 기능입니다' using errcode = '22023';
  end if;

  select p.role, p.ai_daily_limit into v_role, v_own_limit from public.profiles p where p.id = v_uid;
  if v_role is null then
    raise exception '사용자 정보를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select s.global_daily_limit, s.timezone,
         coalesce(v_own_limit, case when v_role = 'admin' then s.default_admin_daily_limit else s.default_user_daily_limit end)
    into v_global_limit, v_tz, v_limit
  from public.app_settings s where s.id;
  if v_tz is null then
    raise exception '서비스 설정이 없습니다' using errcode = 'P0002';
  end if;
  v_day := (pg_catalog.now() at time zone v_tz)::date;

  if public.storage_level() = 'blocked' then
    return query select 'storage_limit'::text, null::uuid, null::text, v_limit, null::integer, null::integer;
    return;
  end if;

  insert into public.ai_usage_global (usage_date, used) values (v_day, 0) on conflict do nothing;
  insert into public.ai_usage_daily (usage_date, user_id, used) values (v_day, v_uid, 0) on conflict do nothing;
  select g.used into v_global_used from public.ai_usage_global g where g.usage_date = v_day for update;
  select d.used into v_user_used from public.ai_usage_daily d where d.usage_date = v_day and d.user_id = v_uid for update;

  if v_user_used >= v_limit then
    return query select 'user_limit'::text, null::uuid, null::text, v_limit, v_user_used,
                        greatest(v_global_limit - v_global_used, 0);
    return;
  end if;
  if v_global_used >= v_global_limit then
    return query select 'global_limit'::text, null::uuid, null::text, v_limit, v_user_used, 0;
    return;
  end if;

  -- 정산 비밀값: 무작위 UUID 두 개(약 244비트). DB에는 SHA-256 해시만 저장한다.
  v_secret := pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');

  update public.ai_usage_global set used = used + 1 where usage_date = v_day;
  update public.ai_usage_daily set used = used + 1 where usage_date = v_day and user_id = v_uid;
  insert into public.ai_usage_events (user_id, usage_date, kind, secret_hash)
  values (v_uid, v_day, p_kind,
          pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_secret, 'UTF8')), 'hex'))
  returning id into v_id;

  return query select 'ok'::text, v_id, v_secret, v_limit, v_user_used + 1,
                      greatest(v_global_limit - v_global_used - 1, 0);
end;
$$;

-- ── Gemini 사용량: 정산(호출 후) ──────────────────────────
-- 차감 유지: success(응답 성공), response_error(응답은 받았으나 형식 오류·안전 차단·빈 응답), timeout(처리됐을 수 있음)
-- 환불:     http_error(4xx·5xx·429로 거절), network_error(연결 실패), not_sent(예약 후 호출하지 않음)
-- 조건: 본인 예약 + 예약 시 받은 정산 비밀값 일치 + 아직 예약 상태(한 번만 정산).
-- 일반 사용자는 사용 기록을 읽을 수 없고 비밀값도 받지 못하므로, 서버가 진행 중인 예약을 직접 환불할 수 없다.
create or replace function public.settle_ai_call(
  p_reservation uuid,
  p_secret text,
  p_outcome text,
  p_model text default null,
  p_prompt_tokens integer default null,
  p_output_tokens integer default null,
  p_total_tokens integer default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_day date;
  v_hash text;
  v_status text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;
  if p_outcome is null or p_outcome not in ('success', 'response_error', 'timeout', 'http_error', 'network_error', 'not_sent')
     or least(p_prompt_tokens, p_output_tokens, p_total_tokens) < 0 then
    raise exception '알 수 없는 결과입니다' using errcode = '22023';
  end if;

  select e.usage_date, e.secret_hash into v_day, v_hash
  from public.ai_usage_events e
  where e.id = p_reservation and e.user_id = v_uid and e.status = 'reserved'
    and e.created_at > pg_catalog.now() - interval '15 minutes'   -- 오래된 예약은 정산 불가(차감 유지)
  for update;
  if v_day is null
     or p_secret is null
     or v_hash <> pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret, 'UTF8')), 'hex') then
    -- 비밀값·예약 ID를 오류 메시지에 넣지 않는다(로그 노출 방지).
    raise exception '정산할 수 없는 예약입니다(본인 예약 아님·비밀값 불일치·이미 정산·15분 경과)' using errcode = '42501';
  end if;

  if p_outcome in ('http_error', 'network_error', 'not_sent') then
    v_status := 'refunded';
    -- 잠금 순서(전체 → 사용자) 유지
    update public.ai_usage_global set used = greatest(used - 1, 0) where usage_date = v_day;
    update public.ai_usage_daily set used = greatest(used - 1, 0) where usage_date = v_day and user_id = v_uid;
  else
    v_status := 'charged';
  end if;

  update public.ai_usage_events
     set status = v_status, outcome = p_outcome, model = pg_catalog.left(p_model, 100),
         secret_hash = '',                       -- 비밀값 해시 삭제: 같은 비밀값을 다시 쓸 수 없게
         prompt_tokens = p_prompt_tokens, output_tokens = p_output_tokens, total_tokens = p_total_tokens,
         settled_at = pg_catalog.now()
   where id = p_reservation;
  return v_status;
end;
$$;

-- ── 본인의 오늘 사용량(일반 사용자가 볼 수 있는 유일한 사용량 경로) ──
create or replace function public.get_my_ai_quota()
-- admin_storage_alert: 관리자에게만 값이 있다(일반 사용자는 항상 null). 앱은 관리자 화면 공통 레이아웃에서 이 값을 읽어
-- 경고 배너를 띄운다 → 측정 실패(unknown)·경고·차단이 관리자 화면 어디서든 보이게 된다.
returns table (user_limit integer, user_used integer, user_remaining integer, global_available boolean,
               storage_ok boolean, admin_storage_alert text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_own integer;
  v_limit integer;
  v_glimit integer;
  v_tz text;
  v_day date;
  v_used integer;
  v_gused integer;
  v_level text := public.storage_level();
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;
  select p.role, p.ai_daily_limit into v_role, v_own from public.profiles p where p.id = v_uid;
  select s.global_daily_limit, s.timezone,
         coalesce(v_own, case when v_role = 'admin' then s.default_admin_daily_limit else s.default_user_daily_limit end)
    into v_glimit, v_tz, v_limit
  from public.app_settings s where s.id;
  v_day := (pg_catalog.now() at time zone coalesce(v_tz, 'Asia/Seoul'))::date;
  select coalesce((select d.used from public.ai_usage_daily d where d.usage_date = v_day and d.user_id = v_uid), 0) into v_used;
  select coalesce((select g.used from public.ai_usage_global g where g.usage_date = v_day), 0) into v_gused;
  return query select v_limit, v_used, greatest(v_limit - v_used, 0), v_gused < v_glimit,
                      v_level <> 'blocked',
                      case when v_role = 'admin' then public.storage_alert_message(v_level) end;
end;
$$;
