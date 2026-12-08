-- 홈 화면: 인사 스케줄 + 바로가기(Flex·아마란스 등) 테이블
create table if not exists hr_schedule (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text default '기타',   -- 평가/승진/교육/급여/채용/행사/기타
  start_date date not null,
  end_date date,                  -- 없으면 하루 일정
  memo text,
  created_at timestamptz default now()
);

create table if not exists portal_links (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  url text,
  description text,
  sort_order int default 0,
  created_at timestamptz default now()
);

alter table hr_schedule enable row level security;
alter table portal_links enable row level security;

do $$
declare t text;
begin
  for t in select unnest(array['hr_schedule','portal_links']) loop
    execute format('drop policy if exists "authenticated_select_%1$s" on %1$s', t);
    execute format('drop policy if exists "authenticated_insert_%1$s" on %1$s', t);
    execute format('drop policy if exists "authenticated_update_%1$s" on %1$s', t);
    execute format('drop policy if exists "authenticated_delete_%1$s" on %1$s', t);
    execute format('create policy "authenticated_select_%1$s" on %1$s for select to authenticated using (true)', t);
    execute format('create policy "authenticated_insert_%1$s" on %1$s for insert to authenticated with check (true)', t);
    execute format('create policy "authenticated_update_%1$s" on %1$s for update to authenticated using (true) with check (true)', t);
    execute format('create policy "authenticated_delete_%1$s" on %1$s for delete to authenticated using (true)', t);
  end loop;
end $$;

insert into portal_links (label, url, description, sort_order)
select * from (values
  ('flex', 'https://flex.team', '근태·휴가·급여', 1),
  ('아마란스', null, '그룹웨어 (전자결재·메일)', 2)
) v(label, url, description, sort_order)
where not exists (select 1 from portal_links);
