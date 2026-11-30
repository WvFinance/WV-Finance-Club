-- Simple Street: show Charlie's class account as "Charlie Rice" everywhere (leaderboards, Feed, friends).
-- Paste all of this into Supabase > SQL Editor > Run. Safe to run more than once.
update public.paper_accounts set name = 'Charlie Rice' where lower(trim(name)) = 'charlesric6901';
update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"name":"Charlie Rice"}'::jsonb
  where lower(trim(coalesce(raw_user_meta_data->>'name', ''))) = 'charlesric6901';
-- Check: should show 1 row named Charlie Rice and 0 still named charlesric6901.
select (select count(*) from public.paper_accounts where name = 'Charlie Rice') as now_charlie_rice,
       (select count(*) from public.paper_accounts where lower(trim(name)) = 'charlesric6901') as still_old_name;
