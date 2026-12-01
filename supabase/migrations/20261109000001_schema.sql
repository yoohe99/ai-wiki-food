-- AI-WIKI-FOOD Supabase: 테이블 구조(Free 플랜 장기 운영용)
-- 아직 실행하지 않는다(검토용). 실행 순서: 0001_schema → 0002_functions → 0003_rls (한 번에 이어서 실행 권장)
--
-- 설계 원칙
-- - 기존 JSON 레코드를 손실 없이 옮기기 위해 레코드 전체를 data(jsonb)에 그대로 담고,
--   권한·검색에 필요한 칸(id, project_id, owner_id 등)만 별도 칸으로 둔다.
-- - id는 text: 실제 데이터는 모두 UUID지만, 시험용 데이터(ev-a 등)와 호환되도록 형식을 강제하지 않는다.
-- - 공용 자료(projects, materials)와 개인 자료(theses, ai_analyses)를 테이블 단위로 나눈다.
-- - 모든 제한값(AI 횟수·기록 크기·기록 수·DB 용량 기준)은 app_settings 한 곳에서 관리하고,
--   실제 강제는 0002의 DB 트리거·함수가 한다.
-- - 테이블을 만들자마자 RLS를 켜고 모든 기본 권한을 거둔다(0003 적용 전 빈틈 방지).
-- - 크기 단위: 1KB = 1024바이트, 1MB = 1024KB. 기록 크기는 JSON 글자 바이트(octet_length(data::text))로 잰다.

-- ── 설정(1행) ─────────────────────────────────────────────
create table public.app_settings (
  id boolean primary key default true check (id),               -- 항상 1행만 존재
  initial_admin_email text not null check (initial_admin_email = lower(initial_admin_email)),
  -- Gemini 하루 한도(한국 시간 0시 기준)
  default_user_daily_limit integer not null default 10 check (default_user_daily_limit >= 0),
  default_admin_daily_limit integer not null default 20 check (default_admin_daily_limit >= 0),
  global_daily_limit integer not null default 50 check (global_daily_limit >= 0),
  timezone text not null default 'Asia/Seoul',
  -- 기록 크기·개수 한도
  max_analyses_per_user integer not null default 100 check (max_analyses_per_user > 0),
  max_analysis_bytes integer not null default 131072 check (max_analysis_bytes > 0),     -- 128KB
  max_thesis_bytes integer not null default 524288 check (max_thesis_bytes > 0),         -- 512KB
  max_material_bytes integer not null default 65536 check (max_material_bytes > 0),      -- 64KB(기존 최대 12.8KB)
  max_project_bytes integer not null default 16384 check (max_project_bytes > 0),        -- 16KB
  -- DB 전체 용량 기준(Free 플랜 500MB 중 300MB를 목표 상한으로 사용)
  storage_warn_bytes bigint not null default 262144000 check (storage_warn_bytes > 0),   -- 250MB: 관리자 경고
  storage_block_bytes bigint not null default 314572800 check (storage_block_bytes > 0), -- 300MB: 신규 AI·대용량 쓰기 차단
  check (storage_warn_bytes < storage_block_bytes),
  updated_at timestamptz not null default now()
);
comment on table public.app_settings is
  '서비스 설정 1행. initial_admin_email은 서버 환경변수 INITIAL_ADMIN_EMAIL과 같은 값을 소유자가 SQL 편집기에서 직접 넣는다(setup/set_initial_admin.sql). 크기·용량 기준은 소유자만 SQL로 바꾼다.';

-- ── 사용자 ────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null default '' check (char_length(display_name) <= 100),
  role text not null default 'user' check (role in ('admin', 'user')),
  ai_daily_limit integer check (ai_daily_limit is null or ai_daily_limit >= 0), -- null이면 역할별 기본 한도
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_email_idx on public.profiles (lower(email));

-- ── 공용 자료(관리자만 수정) ──────────────────────────────
create table public.projects (
  id text primary key check (char_length(id) between 1 and 200),
  data jsonb not null,                -- 기존 ResearchProject 레코드 전체
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.materials (
  id text primary key check (char_length(id) between 1 and 200),
  -- 기존 projectId가 빈 값(프로젝트 미지정)이면 null. 원래 값은 data.projectId에 그대로 남는다.
  project_id text references public.projects (id) on delete restrict,
  data jsonb not null,                -- 기존 ResearchMaterial 레코드 전체(서지정보 포함)
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index materials_project_idx on public.materials (project_id);

-- ── 개인 자료(본인·관리자만) ──────────────────────────────
create table public.theses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  -- 공용 프로젝트를 지워도 사용자 논문이 한꺼번에 사라지지 않도록 restrict(논문이 있으면 프로젝트 삭제 불가).
  project_id text not null references public.projects (id) on delete restrict,
  data jsonb not null,                -- 기존 ThesisDocument 레코드 전체(크기 한도는 트리거가 강제)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, project_id)       -- 사용자 + 프로젝트마다 논문 1편
);
create index theses_owner_idx on public.theses (owner_id);

create table public.ai_analyses (
  id text primary key check (char_length(id) between 1 and 200),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  -- 삭제된 프로젝트를 가리키는 옛 기록도 보존하려고 외래키를 두지 않는다(원래 값은 data에도 있음).
  -- data 밖의 글자 칸도 길이를 묶는다(128KB 한도를 data 아닌 칸으로 우회하는 것 방지).
  project_id text check (char_length(project_id) <= 200),
  kind text not null check (char_length(kind) <= 50),
  status text not null check (char_length(status) <= 50),
  data jsonb not null,                -- 기존 AiAnalysis 레코드 전체(크기·개수 한도는 트리거가 강제)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_analyses_owner_idx on public.ai_analyses (owner_id, created_at desc);

-- ── 생성 이력(관리자만) ───────────────────────────────────
create table public.provisioning_log (
  id text primary key check (char_length(id) between 1 and 200),
  project_id text check (char_length(project_id) <= 200),
  data jsonb not null check (octet_length(data::text) <= 16384),
  attempted_at timestamptz not null default now()
);

-- ── Gemini 사용량(함수로만 변경, 일반 사용자는 직접 조회도 불가) ──
create table public.ai_usage_daily (
  usage_date date not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  used integer not null default 0 check (used >= 0),
  primary key (usage_date, user_id)
);

create table public.ai_usage_global (
  usage_date date primary key,
  used integer not null default 0 check (used >= 0)
);

create table public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  usage_date date not null,
  kind text not null check (char_length(kind) <= 50),  -- summary, qa, compare, trend, gap, research-question, draft, draft-grounded
  status text not null default 'reserved' check (status in ('reserved', 'charged', 'refunded')),
  -- 정산 비밀값의 SHA-256 해시. 비밀값 원문은 서버 메모리에만 있고 DB·브라우저에는 남지 않는다.
  -- 정산이 끝나면 빈 문자열로 지운다(재사용·유출 대비).
  secret_hash text not null check (char_length(secret_hash) in (0, 64)),
  -- success / response_error / timeout → charged, http_error / network_error / not_sent → refunded
  outcome text check (outcome in ('success', 'response_error', 'timeout', 'http_error', 'network_error', 'not_sent')),
  model text check (char_length(model) <= 100),     -- 정산 함수 인자로 들어오므로 길이 제한
  prompt_tokens integer,
  output_tokens integer,
  total_tokens integer,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index ai_usage_events_user_idx on public.ai_usage_events (user_id, usage_date);

-- ── 만들자마자 잠그기(0003에서 필요한 권한만 다시 연다) ────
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
