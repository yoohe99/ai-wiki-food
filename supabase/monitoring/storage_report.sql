-- AI-WIKI-FOOD Supabase: 용량·사용량 점검(읽기 전용, 아무것도 바꾸지 않음)
-- 소유자가 Supabase SQL 편집기에서 주 1회 정도 실행한다. 앱 관리자 화면에서는 public.admin_storage_report()를 쓴다.
-- 기준: 250MB 경고 / 300MB 신규 AI·대용량 쓰기 차단 / Free 플랜 DB 한도 500MB

-- 1) DB 전체 크기와 단계
select pg_size_pretty(pg_database_size(current_database())) as db_size,
       pg_database_size(current_database())                  as db_bytes,
       s.storage_warn_bytes, s.storage_block_bytes,
       case
         when pg_database_size(current_database()) >= s.storage_block_bytes then 'blocked (300MB 이상: 신규 AI·대용량 쓰기 차단 중)'
         when pg_database_size(current_database()) >= s.storage_warn_bytes  then 'warning (250MB 이상: 정리 필요)'
         else 'ok'
       end as level,
       round(100.0 * pg_database_size(current_database()) / (500 * 1024 * 1024), 1) as pct_of_free_500mb
from public.app_settings s;

-- 2) 테이블별 크기(인덱스·TOAST 포함)와 행 수 추정치
select c.relname as table_name,
       pg_size_pretty(pg_total_relation_size(c.oid)) as total_size,
       pg_total_relation_size(c.oid)                 as total_bytes,
       c.reltuples::bigint                           as approx_rows
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by pg_total_relation_size(c.oid) desc;

-- 3) 스키마별 크기(auth·storage 등 Supabase 내부 테이블도 DB 용량에 포함됨)
select n.nspname as schema_name,
       pg_size_pretty(sum(pg_total_relation_size(c.oid))) as total_size
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'm')
group by n.nspname
order by sum(pg_total_relation_size(c.oid)) desc;

-- 4) 정확한 행 수(기존 데이터 보존 확인: 자료 109·프로젝트 4·논문 1·AI 분석 1 이상이어야 함)
select (select count(*) from public.materials)        as materials,
       (select count(*) from public.projects)         as projects,
       (select count(*) from public.theses)           as theses,
       (select count(*) from public.ai_analyses)      as ai_analyses,
       (select count(*) from public.provisioning_log) as provisioning_log,
       (select count(*) from public.profiles)         as profiles,
       (select count(*) from public.ai_usage_events)  as ai_usage_events;

-- 5) 사용자별 AI 분석 기록 수·크기(한도: 100건, 1건 128KB)
select p.email, count(a.id) as analyses,
       pg_size_pretty(coalesce(sum(octet_length(a.data::text)), 0)) as data_size,
       max(octet_length(a.data::text)) as largest_bytes
from public.profiles p
left join public.ai_analyses a on a.owner_id = p.id
group by p.email
order by count(a.id) desc
limit 20;

-- 6) 오늘(한국 시간) Gemini 사용량: 전체 합계와 사용자별
select g.usage_date, g.used as global_used, s.global_daily_limit
from public.ai_usage_global g, public.app_settings s
where g.usage_date = (now() at time zone s.timezone)::date;

select p.email, p.role, d.used,
       coalesce(p.ai_daily_limit,
                case when p.role = 'admin' then s.default_admin_daily_limit else s.default_user_daily_limit end) as daily_limit
from public.ai_usage_daily d
join public.profiles p on p.id = d.user_id
cross join public.app_settings s
where d.usage_date = (now() at time zone s.timezone)::date
order by d.used desc;

-- 7) 정산되지 않은 예약(서버가 중간에 멈춘 흔적, 차감 상태로 남음)
select e.usage_date, e.kind, count(*) as stale_reserved
from public.ai_usage_events e
where e.status = 'reserved' and e.created_at < now() - interval '10 minutes'
group by e.usage_date, e.kind
order by e.usage_date desc;

-- 8) 파일 업로드가 꺼져 있는지 확인: 버킷과 파일이 모두 0이어야 한다.
select (select count(*) from storage.buckets) as buckets,
       (select count(*) from storage.objects) as objects;

-- 9) 오래된 사용 기록 크기(정리 판단용: 90일 이전 이벤트 수)
select count(*) as events_older_than_90d
from public.ai_usage_events
where created_at < now() - interval '90 days';

-- 10) 삭제 보관 기록(0004 적용 후): 종류별 건수·크기. 많으면 관리자 화면에서 admin_purge_deleted_records(일수)로 정리
select table_name, count(*) as records,
       pg_size_pretty(sum(octet_length(data::text))) as data_size,
       min(deleted_at) as oldest
from public.deleted_records
group by table_name
order by table_name;
