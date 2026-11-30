-- Simple Street: show names, never email addresses. Paste all of this into Supabase > SQL Editor > Run.
-- Safe to run more than once.
--
-- What it does:
--   1. clean_name(): turns anything that looks like an email into just the part before the @
--      ("sam.lee@gmail.com" -> "sam.lee", "sam+personal@x.org" -> "sam"). Blank -> "Investor".
--   2. Fixes names already saved: leaderboard names (paper_accounts) and sign-up names.
--   3. From now on, any new or changed name is cleaned the same way before it is saved,
--      so the leaderboards, Feed, friends and invites can never show an email.
-- Admin-only tabs (Users, Students, Teachers) still show emails, only to the admin.

/* ---------- 1. The cleaner ---------- */
create or replace function public.clean_name(n text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(left(trim(both ' ,;:()' from
    regexp_replace(replace(
      regexp_replace(coalesce(n, ''), '([^\s@<>()+]*)(\+[^\s@<>()]*)?@[^\s@<>()]*', '\1', 'g'),
      '@', ''), '\s+', ' ', 'g')), 30), ''), 'Investor');
$$;
grant execute on function public.clean_name(text) to authenticated;

/* ---------- 2. Leaderboard names ---------- */
create or replace function public.paper_accounts_clean_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.name := public.clean_name(new.name);
  return new;
end $$;
drop trigger if exists paper_accounts_clean_name on public.paper_accounts;
create trigger paper_accounts_clean_name before insert or update of name on public.paper_accounts
  for each row execute function public.paper_accounts_clean_name();

update public.paper_accounts set name = public.clean_name(name) where name like '%@%' or trim(coalesce(name, '')) = '';

/* ---------- 3. Sign-up names (used when someone has no leaderboard name yet) ---------- */
create or replace function public.users_clean_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_user_meta_data->>'name', '') like '%@%' then
    new.raw_user_meta_data := new.raw_user_meta_data
      || jsonb_build_object('name', public.clean_name(new.raw_user_meta_data->>'name'));
  end if;
  return new;
end $$;
drop trigger if exists users_clean_name on auth.users;
create trigger users_clean_name before insert or update of raw_user_meta_data on auth.users
  for each row execute function public.users_clean_name();

update auth.users
   set raw_user_meta_data = raw_user_meta_data || jsonb_build_object('name', public.clean_name(raw_user_meta_data->>'name'))
 where coalesce(raw_user_meta_data->>'name', '') like '%@%';

/* ---------- Check: both numbers should be 0 ---------- */
select (select count(*) from public.paper_accounts where name like '%@%') as leaderboard_names_with_email,
       (select count(*) from auth.users where raw_user_meta_data->>'name' like '%@%') as signup_names_with_email;
