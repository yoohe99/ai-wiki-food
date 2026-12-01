-- 0005: Google Drive 가져오기 (사용자별 Drive 연결 · 가져온 파일 · 비공개 Storage)
--
-- 이 파일은 운영 DB에 자동으로 적용되지 않는다. 소유자가 검토한 뒤 SQL 편집기에서 직접 실행한다.
-- 기존 데이터에 대한 영향:
--   * materials에 owner_id 칸을 추가한다(기본값 null). 기존 109건은 모두 null(=공용 자료)로 남고, 행 내용(data)은 바뀌지 않는다.
--   * materials 읽기 정책은 "공용 자료(owner_id null) + 본인 개인 자료 + 관리자 전체"로 바뀐다. 기존 공용 자료는 지금처럼 모든 로그인 사용자가 본다.
--   * 기존 관리자 쓰기 정책은 그대로 두고, "본인 개인 자료(owner_id = 본인)" 쓰기 정책만 추가한다.
-- 되돌리기: 맨 아래 주석의 rollback SQL 참고.

-- ── 1. 자료: 개인 자료 소유자 칸 ──────────────────────────
alter table public.materials
  add column if not exists owner_id uuid references public.profiles (id) on delete cascade;
comment on column public.materials.owner_id is
  'null = 공용 라이브러리 자료(관리자 관리). 값이 있으면 그 사용자의 개인 자료(Google Drive 가져오기 등) — 본인과 관리자만 본다.';
create index if not exists materials_owner_idx on public.materials (owner_id) where owner_id is not null;

drop policy if exists materials_read_all on public.materials;
create policy materials_read_all on public.materials
  for select to authenticated
  using (owner_id is null or owner_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists materials_owner_insert on public.materials;
create policy materials_owner_insert on public.materials
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and project_id is null);

drop policy if exists materials_owner_update on public.materials;
create policy materials_owner_update on public.materials
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and project_id is null);

drop policy if exists materials_owner_delete on public.materials;
create policy materials_owner_delete on public.materials
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- 개인 자료의 소유자는 관리자도 다른 사람으로 바꿀 수 없다(공용 ↔ 개인 전환도 금지).
create or replace function public.guard_material_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and new.owner_id is distinct from old.owner_id then
    raise exception '자료의 소유자는 바꿀 수 없습니다' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists materials_guard_owner on public.materials;
create trigger materials_guard_owner before update on public.materials
  for each row execute function public.guard_material_owner();

-- ── 2. Drive 연결(사용자당 1행, 토큰은 서버에서 암호화한 값만) ──
create table if not exists public.drive_connections (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  google_email text not null default '' check (char_length(google_email) <= 320),
  token_ciphertext text not null check (char_length(token_ciphertext) <= 8192), -- AES-256-GCM, 서버 키로만 복호화
  scopes text not null default '' check (char_length(scopes) <= 1000),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.drive_connections is
  'Google Drive(drive.file) 연결. 토큰은 앱 서버가 DRIVE_TOKEN_ENC_KEY로 암호화한 값만 저장한다. 본인만 읽고 쓴다(관리자도 읽지 않음).';

alter table public.drive_connections enable row level security;
revoke all on public.drive_connections from anon, authenticated;
grant select, insert, update, delete on public.drive_connections to authenticated;

drop policy if exists drive_connections_own on public.drive_connections;
create policy drive_connections_own on public.drive_connections
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists drive_connections_set_updated_at on public.drive_connections;
create trigger drive_connections_set_updated_at before update on public.drive_connections
  for each row execute function public.set_updated_at();

-- ── 3. 가져오기 기록(성공·중복·실패) ──────────────────────
create table if not exists public.drive_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  drive_file_id text not null check (char_length(drive_file_id) between 1 and 200),
  file_name text not null check (char_length(file_name) <= 500),
  file_type text not null check (file_type in ('pdf', 'docx', 'doc', 'hwpx', 'unknown')),
  mime_type text not null default '' check (char_length(mime_type) <= 200),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  md5_checksum text check (md5_checksum is null or char_length(md5_checksum) <= 64),
  sha256 text check (sha256 is null or char_length(sha256) = 64),
  storage_path text check (storage_path is null or char_length(storage_path) <= 300),
  material_id text references public.materials (id) on delete set null,
  status text not null check (status in ('done', 'duplicate', 'failed')),
  error text check (error is null or char_length(error) <= 500),
  created_at timestamptz not null default now()
);
comment on table public.drive_imports is
  'Google Drive 가져오기 기록. 성공(done) 행은 Storage 파일·자료와 연결된다. 본인 것만 보고 관리한다(관리자는 읽기만).';

create index if not exists drive_imports_user_idx on public.drive_imports (user_id, created_at desc);
create index if not exists drive_imports_material_idx on public.drive_imports (material_id);
-- 같은 사용자가 같은 Drive 파일·같은 내용의 파일을 두 번 가져오지 못하게 한다(성공 건 기준).
create unique index if not exists drive_imports_user_file_done
  on public.drive_imports (user_id, drive_file_id) where status = 'done';
create unique index if not exists drive_imports_user_sha_done
  on public.drive_imports (user_id, sha256) where status = 'done';

alter table public.drive_imports enable row level security;
revoke all on public.drive_imports from anon, authenticated;
grant select, insert, update, delete on public.drive_imports to authenticated;

drop policy if exists drive_imports_read on public.drive_imports;
create policy drive_imports_read on public.drive_imports
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists drive_imports_insert_own on public.drive_imports;
create policy drive_imports_insert_own on public.drive_imports
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists drive_imports_update_own on public.drive_imports;
create policy drive_imports_update_own on public.drive_imports
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists drive_imports_delete_own on public.drive_imports;
create policy drive_imports_delete_own on public.drive_imports
  for delete to authenticated using (user_id = (select auth.uid()));

-- 사용자당 가져오기 기록 개수 제한(무료 플랜 보호).
create or replace function public.enforce_drive_import_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select pg_catalog.count(*) from public.drive_imports d where d.user_id = new.user_id) >= 2000 then
    raise exception 'Drive 가져오기 기록이 한도(2000건)를 넘었습니다' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_drive_import_limit() from public, anon, authenticated;
drop trigger if exists drive_imports_limit on public.drive_imports;
create trigger drive_imports_limit before insert on public.drive_imports
  for each row execute function public.enforce_drive_import_limit();

-- ── 4. Storage: 비공개 버킷 library-files ─────────────────
-- 경로 규칙: drive/{user_id}/{import_id}.{ext}  — 두 번째 폴더가 소유자 id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'library-files', 'library-files', false, 20971520,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'application/vnd.hancom.hwpx'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists library_files_read on storage.objects;
create policy library_files_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'library-files'
    and ((storage.foldername(name))[2] = (select auth.uid())::text or (select public.is_admin()))
  );

drop policy if exists library_files_insert_own on storage.objects;
create policy library_files_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'library-files'
    and (storage.foldername(name))[1] = 'drive'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

drop policy if exists library_files_delete_own on storage.objects;
create policy library_files_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'library-files'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );
-- 수정(update) 정책은 두지 않는다: 업로드한 파일은 덮어쓰지 않고, 바꾸려면 지우고 다시 가져온다.

-- ── rollback (필요할 때만, 순서대로) ──────────────────────
-- delete from storage.objects where bucket_id = 'library-files';   -- Storage 파일은 대시보드/API로 지우는 것을 권장
-- drop policy if exists library_files_read on storage.objects;
-- drop policy if exists library_files_insert_own on storage.objects;
-- drop policy if exists library_files_delete_own on storage.objects;
-- delete from storage.buckets where id = 'library-files';
-- drop table if exists public.drive_imports;
-- drop function if exists public.enforce_drive_import_limit();
-- drop table if exists public.drive_connections;
-- delete from public.materials where owner_id is not null;          -- 개인 자료만(공용 109건은 owner_id null)
-- drop trigger if exists materials_guard_owner on public.materials;
-- drop function if exists public.guard_material_owner();
-- drop policy if exists materials_owner_insert on public.materials;
-- drop policy if exists materials_owner_update on public.materials;
-- drop policy if exists materials_owner_delete on public.materials;
-- drop policy if exists materials_read_all on public.materials;
-- create policy materials_read_all on public.materials for select to authenticated using (true);
-- alter table public.materials drop column if exists owner_id;
