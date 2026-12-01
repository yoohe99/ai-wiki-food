-- AI-WIKI-FOOD Supabase: 권한(GRANT)과 행 단위 보안(RLS) — Free 플랜 장기 운영용
-- 아직 실행하지 않는다(검토용). 0002_functions 다음에 실행.
--
-- 원칙
-- 1) 로그인하지 않은 사용자(anon)는 어떤 테이블·함수에도 권한이 없다.
-- 2) 로그인한 사용자(authenticated)에게는 필요한 동작만 GRANT하고, 어떤 행에 적용되는지는 RLS가 정한다.
-- 3) 관리자 여부는 public.is_admin()(profiles.role을 DB에서 읽음)으로만 판단한다. JWT 내용은 믿지 않는다.
-- 4) Gemini 사용량 테이블: 일반 사용자는 읽기·쓰기 모두 불가. 본인 사용량은 get_my_ai_quota()로만 본다.
--    관리자도 읽기만 가능하고, ai_usage_events의 secret_hash 칸은 관리자도 읽을 수 없다.
--    변경은 reserve_ai_call / settle_ai_call 함수로만 한다.
-- 5) service_role(모든 규칙 무시)은 앱에서 쓰지 않는다. 로컬 데이터 이전 스크립트에서만 사용한다.
-- 6) FORCE ROW LEVEL SECURITY는 쓰지 않는다: 정의자 권한 함수(is_admin, 가입 트리거, 사용량·한도 함수)는
--    테이블 소유자로 실행되어야 하며, 앱은 소유자 권한으로 접속하지 않으므로 RLS는 모든 앱 요청에 적용된다.
-- 7) Supabase는 새 함수·테이블에 anon/authenticated 권한을 기본으로 줄 수 있으므로 PUBLIC뿐 아니라
--    anon, authenticated에게서도 명시적으로 거둔 뒤 필요한 것만 다시 준다.

-- ── 0. 모두 닫고 시작(0001에서 이미 했지만 이 파일만 다시 실행해도 안전하도록) ──
do $$
declare t text;
begin
  foreach t in array array[
    'app_settings', 'profiles', 'projects', 'materials', 'theses', 'ai_analyses',
    'provisioning_log', 'ai_usage_daily', 'ai_usage_global', 'ai_usage_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end;
$$;

-- ── 1. 테이블 권한(GRANT) ─────────────────────────────────
grant select on public.app_settings to authenticated;                 -- 행은 관리자만(RLS). 변경 권한 없음
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;      -- 역할·한도·이메일은 수정 권한 자체가 없음
grant select, insert, update, delete on public.projects to authenticated;   -- 쓰기는 관리자만(RLS)
grant select, insert, update, delete on public.materials to authenticated;  -- 쓰기는 관리자만(RLS) → CSV·KCI 등록도 관리자만
grant select, insert, update, delete on public.theses to authenticated;
grant select, insert, update, delete on public.ai_analyses to authenticated;
grant select, insert, update, delete on public.provisioning_log to authenticated; -- 관리자만(RLS)
-- 사용량: 관리자 화면용 읽기만(RLS가 관리자로 제한). secret_hash는 칸 단위로 제외.
grant select on public.ai_usage_daily to authenticated;
grant select on public.ai_usage_global to authenticated;
grant select (id, user_id, usage_date, kind, status, outcome, model,
              prompt_tokens, output_tokens, total_tokens, created_at, settled_at)
  on public.ai_usage_events to authenticated;

-- ── 2. 정책(RLS) ──────────────────────────────────────────
-- (select ...)로 감싸 한 번만 계산되게 한다(성능).

-- 설정: 관리자만 읽기. 변경은 admin_update_ai_settings 함수(AI 한도만) 또는 소유자 SQL로만.
drop policy if exists app_settings_admin_read on public.app_settings;
create policy app_settings_admin_read on public.app_settings
  for select to authenticated using ((select public.is_admin()));

-- 프로필: 본인 또는 관리자만 읽기. 본인은 표시 이름만 수정(GRANT로 제한 + 트리거로 이중 차단).
drop policy if exists profiles_read_own_or_admin on public.profiles;
create policy profiles_read_own_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists profiles_update_own_name on public.profiles;
create policy profiles_update_own_name on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
-- 프로필 생성은 가입 트리거, 삭제는 auth.users 삭제 시 자동. 직접 insert/delete 정책 없음 → 거부.

-- 공용 자료: 로그인한 모두 읽기, 등록·수정·삭제는 관리자만.
drop policy if exists projects_read_all on public.projects;
create policy projects_read_all on public.projects
  for select to authenticated using (true);
drop policy if exists projects_admin_insert on public.projects;
create policy projects_admin_insert on public.projects
  for insert to authenticated with check ((select public.is_admin()));
drop policy if exists projects_admin_update on public.projects;
create policy projects_admin_update on public.projects
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists projects_admin_delete on public.projects;
create policy projects_admin_delete on public.projects
  for delete to authenticated using ((select public.is_admin()));

drop policy if exists materials_read_all on public.materials;
create policy materials_read_all on public.materials
  for select to authenticated using (true);
drop policy if exists materials_admin_insert on public.materials;
create policy materials_admin_insert on public.materials
  for insert to authenticated with check ((select public.is_admin()));
drop policy if exists materials_admin_update on public.materials;
create policy materials_admin_update on public.materials
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists materials_admin_delete on public.materials;
create policy materials_admin_delete on public.materials
  for delete to authenticated using ((select public.is_admin()));

-- 개인 논문: 본인 또는 관리자만. 새 논문은 본인 소유로만 만들 수 있다(트리거가 owner_id를 본인으로 강제).
drop policy if exists theses_read_own_or_admin on public.theses;
create policy theses_read_own_or_admin on public.theses
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists theses_insert_own on public.theses;
create policy theses_insert_own on public.theses
  for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists theses_update_own_or_admin on public.theses;
create policy theses_update_own_or_admin on public.theses
  for update to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()))
  with check (owner_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists theses_delete_own_or_admin on public.theses;
create policy theses_delete_own_or_admin on public.theses
  for delete to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()));

-- 개인 AI 분석 기록: 논문과 같은 규칙. 개수·크기 한도는 트리거(enforce_record_limits)가 강제.
drop policy if exists ai_analyses_read_own_or_admin on public.ai_analyses;
create policy ai_analyses_read_own_or_admin on public.ai_analyses
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists ai_analyses_insert_own on public.ai_analyses;
create policy ai_analyses_insert_own on public.ai_analyses
  for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists ai_analyses_update_own_or_admin on public.ai_analyses;
create policy ai_analyses_update_own_or_admin on public.ai_analyses
  for update to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()))
  with check (owner_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists ai_analyses_delete_own_or_admin on public.ai_analyses;
create policy ai_analyses_delete_own_or_admin on public.ai_analyses
  for delete to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()));

-- 생성 이력: 관리자만.
drop policy if exists provisioning_log_admin_all on public.provisioning_log;
create policy provisioning_log_admin_all on public.provisioning_log
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- 사용량: 관리자만 읽기(일반 사용자는 본인 것도 직접 못 읽음 → 예약 ID를 알아낼 수 없음).
drop policy if exists ai_usage_daily_admin_read on public.ai_usage_daily;
create policy ai_usage_daily_admin_read on public.ai_usage_daily
  for select to authenticated using ((select public.is_admin()));
drop policy if exists ai_usage_global_admin_read on public.ai_usage_global;
create policy ai_usage_global_admin_read on public.ai_usage_global
  for select to authenticated using ((select public.is_admin()));
drop policy if exists ai_usage_events_admin_read on public.ai_usage_events;
create policy ai_usage_events_admin_read on public.ai_usage_events
  for select to authenticated using ((select public.is_admin()));

-- ── 3. 함수 실행 권한 ─────────────────────────────────────
-- Postgres는 기본으로 모든 사용자(PUBLIC)에게 함수 실행을 허용하므로 먼저 모두 거둔다.
-- 트리거 함수는 실행 권한과 상관없이 트리거로만 동작하므로 누구에게도 주지 않는다.
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.guard_profile_update() from public, anon, authenticated;
revoke execute on function public.guard_owner() from public, anon, authenticated;
revoke execute on function public.enforce_record_limits() from public, anon, authenticated;
revoke execute on function public.storage_level() from public, anon, authenticated;   -- 내부용(정의자 함수 안에서만)
revoke execute on function public.db_size_bytes() from public, anon, authenticated;   -- 내부용
revoke execute on function public.storage_alert_message(text) from public, anon, authenticated;   -- 내부용
revoke execute on function public.is_admin() from public, anon, authenticated;
revoke execute on function public.claim_initial_admin() from public, anon, authenticated;
revoke execute on function public.admin_set_role(uuid, text) from public, anon, authenticated;
revoke execute on function public.admin_set_ai_limit(uuid, integer) from public, anon, authenticated;
revoke execute on function public.admin_update_ai_settings(integer, integer, integer) from public, anon, authenticated;
revoke execute on function public.admin_storage_report() from public, anon, authenticated;
revoke execute on function public.reserve_ai_call(text) from public, anon, authenticated;
revoke execute on function public.settle_ai_call(uuid, text, text, text, integer, integer, integer) from public, anon, authenticated;
revoke execute on function public.get_my_ai_quota() from public, anon, authenticated;

-- 로그인한 사용자만 호출 가능. 관리자 전용 함수(admin_*)는 함수 안에서 is_admin()을 다시 확인한다.
-- is_admin은 RLS 정책이 authenticated 권한으로 평가하므로 실행 권한이 필요하다(결과는 본인 여부뿐이라 노출 위험 없음).
grant execute on function public.is_admin() to authenticated;
grant execute on function public.claim_initial_admin() to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
grant execute on function public.admin_set_ai_limit(uuid, integer) to authenticated;
grant execute on function public.admin_update_ai_settings(integer, integer, integer) to authenticated;
grant execute on function public.admin_storage_report() to authenticated;
grant execute on function public.reserve_ai_call(text) to authenticated;
grant execute on function public.settle_ai_call(uuid, text, text, text, integer, integer, integer) to authenticated;
grant execute on function public.get_my_ai_quota() to authenticated;
