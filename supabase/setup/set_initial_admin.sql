-- 최초 관리자 이메일 지정(소유자가 Supabase SQL 편집기에서 1회 직접 실행)
-- 1) 마이그레이션 0001 → 0002 → 0003을 적용한 뒤 실행한다.
-- 2) 아래 ★ 표시 줄(이 파일에서 이메일을 적는 유일한 곳)의 'CHANGE_ME@example.com'을
--    서버 환경변수 INITIAL_ADMIN_EMAIL과 "같은" Google 이메일로 바꾼다. 대문자는 자동으로 소문자가 된다.
-- 3) SQL 편집기에서만 바꿔 실행하고, 이 파일에는 실제 이메일을 저장·커밋하지 않는다.
-- 앱(서버)과 DB가 각각 이 이메일을 확인하므로, 둘이 다르면 아무도 최초 관리자가 되지 않는다(안전한 실패).
-- 바꾸지 않고 실행하면 아무것도 저장하지 않고 오류로 멈춘다.

do $$
declare
  v_email text := lower(trim('CHANGE_ME@example.com'));   -- ★ 여기에 관리자 Google 이메일
begin
  if v_email = 'change_me@example.com' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception '최초 관리자 이메일을 먼저 ★ 줄에 입력하세요(현재: %)', v_email;
  end if;
  insert into public.app_settings (id, initial_admin_email)
  values (true, v_email)
  on conflict (id) do update
    set initial_admin_email = excluded.initial_admin_email,
        updated_at = now();
end;
$$;

-- 확인: 값이 들어갔는지와 기본 한도를 본다.
select initial_admin_email, default_user_daily_limit, default_admin_daily_limit, global_daily_limit, timezone,
       max_analyses_per_user, max_analysis_bytes, max_thesis_bytes, storage_warn_bytes, storage_block_bytes
from public.app_settings;
