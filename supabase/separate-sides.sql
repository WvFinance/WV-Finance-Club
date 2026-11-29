-- Simple Street: keep class accounts and personal ("Just me") accounts apart.
-- Paste all of this into Supabase's SQL Editor and press Run, once (after feed.sql and home-extras.sql).
-- Safe to run again. It deletes nothing: old friendships between a class and a personal account are just hidden.
--
-- What it does:
--   1. account_side(): says if an account is on the class side or the personal side.
--      Class side = has a school, or is a teacher or admin, or is an old account with no profile (those are Waubonsie).
--      Personal side = a "Just me" account (a profile with no school).
--   2. Leaderboard (paper_board): class accounts only see class accounts, personal accounts only see personal accounts.
--   3. Friends (friends_board, friend_count, Feed, reactions): only friends on your own side count.
--   4. Invite links only work between two accounts on the same side.
-- Admin tools (Students tab, Users tab, admin panels) still see everyone, on purpose.

/* ---------- 1. Which side an account is on ---------- */
create or replace function public.account_side(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when exists (
    select 1 from public.profiles p
    where p.user_id = uid and p.school_id is null and coalesce(p.role, 'student') not in ('admin', 'teacher')
  ) then 'personal' else 'class' end;
$$;
revoke all on function public.account_side(uuid) from public, anon, authenticated;

/* ---------- 2. Leaderboard: your side only ---------- */
create or replace function public.paper_board()
returns table (rank bigint, name text, value numeric, gain_pct numeric, me boolean, school text)
language sql stable security definer set search_path = public as $$
  with side as (select public.account_side(auth.uid()) as s),
  v as (
    select a.user_id, a.name,
      a.cash + coalesce((select sum(p.shares * coalesce(pr.price, p.cost / p.shares))
                         from public.paper_positions p left join public.paper_prices pr on pr.symbol = p.symbol
                         where p.user_id = a.user_id), 0) as value
    from public.paper_accounts a
    where public.account_side(a.user_id) = (select s from side)
  )
  select rank() over (order by v.value desc), v.name, round(v.value, 2), round(v.value / 50000 - 1, 4), v.user_id = auth.uid(), s.name
  from v left join public.profiles pf on pf.user_id = v.user_id left join public.schools s on s.id = pf.school_id
  order by v.value desc limit 100;
$$;
revoke all on function public.paper_board() from public, anon;
grant execute on function public.paper_board() to authenticated;

/* ---------- 3. Friends: your side only ---------- */
-- You and your friends on the same side (used by the Feed and reactions).
create or replace function public.feed_people() returns setof uuid
language sql stable security definer set search_path = public as $$
  select auth.uid() where auth.uid() is not null
  union
  select f.friend_id from public.friends f
  where f.user_id = auth.uid() and public.account_side(f.friend_id) = public.account_side(auth.uid());
$$;
revoke all on function public.feed_people() from public, anon, authenticated;

create or replace function public.friends_board()
returns table (rank bigint, name text, value numeric, gain_pct numeric, me boolean)
language sql stable security definer set search_path = public as $$
  with people as (select public.feed_people() as user_id),
  v as (
    select a.user_id, a.name, public.paper_value(a.user_id) as value
    from public.paper_accounts a join people p on p.user_id = a.user_id
  )
  select rank() over (order by v.value desc), v.name, round(v.value, 2), round(v.value / 50000 - 1, 4), v.user_id = auth.uid()
  from v order by v.value desc;
$$;
revoke all on function public.friends_board() from public, anon;
grant execute on function public.friends_board() to authenticated;

create or replace function public.friend_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.friends f
  where f.user_id = auth.uid() and public.account_side(f.friend_id) = public.account_side(auth.uid());
$$;
revoke all on function public.friend_count() from public, anon;
grant execute on function public.friend_count() to authenticated;

-- The Feed: same as before, but reactions are only counted from people on the same side as the trade.
create or replace function public.feed_friends()
returns table (id bigint, name text, me boolean, symbol text, side text, shares numeric, why text, at timestamptz,
               up int, fire int, think int, mine text[])
language sql stable security definer set search_path = public as $$
  with r as (
    select r.trade_id, r.user_id, r.emoji from public.feed_reactions r
    where public.account_side(r.user_id) = public.account_side(auth.uid())
  )
  select t.id, coalesce(a.name, 'A friend'), t.user_id = auth.uid(), t.symbol, t.side, t.shares, t.why, t.at,
    (select count(*)::int from r where r.trade_id = t.id and r.emoji = 'up'),
    (select count(*)::int from r where r.trade_id = t.id and r.emoji = 'fire'),
    (select count(*)::int from r where r.trade_id = t.id and r.emoji = 'think'),
    coalesce((select array_agg(r.emoji) from r where r.trade_id = t.id and r.user_id = auth.uid()), '{}')
  from public.paper_trades t
  left join public.paper_accounts a on a.user_id = t.user_id
  where t.user_id in (select public.feed_people()) and t.at > now() - interval '30 days'
  order by t.at desc
  limit 100;
$$;
revoke all on function public.feed_friends() from public, anon;
grant execute on function public.feed_friends() to authenticated;
-- feed_react already checks feed_people(), so it now only allows reacting to same-side friends.

/* ---------- 4. Invite links: same side only ---------- */
create or replace function public.accept_invite(c text) returns text
language plpgsql security definer set search_path = public as $$
declare owner uuid; nm text; owner_side text; my_side text;
begin
  if auth.uid() is null then raise exception 'Log in first.'; end if;
  select user_id into owner from public.invite_codes where code = lower(trim(coalesce(c, '')));
  if owner is null then raise exception 'That invite link doesn''t work anymore.'; end if;
  if owner = auth.uid() then return null; end if;
  owner_side := public.account_side(owner);
  my_side := public.account_side(auth.uid());
  if owner_side <> my_side then
    raise exception 'That invite is for a % account. Switch to your % account at the top of the page, then open the link again.',
      owner_side, owner_side;
  end if;
  insert into public.friends (user_id, friend_id) values (auth.uid(), owner), (owner, auth.uid()) on conflict do nothing;
  select coalesce(a.name, nullif(u.raw_user_meta_data->>'name', ''), 'your friend') into nm
  from auth.users u left join public.paper_accounts a on a.user_id = u.id where u.id = owner;
  return nm;
end $$;
revoke all on function public.accept_invite(text) from public, anon;
grant execute on function public.accept_invite(text) to authenticated;
