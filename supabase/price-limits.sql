-- Fewer price calls, and a per-person limit (2026-11-29).
-- Paste all of this into Supabase > SQL Editor and press Run, once. Safe to run again.
--
-- What it does:
--   * paper_quotes(list): prices for a whole list of stocks in ONE call (the price bar and
--     Paper Trading used to make one call per stock).
--   * A limit of 30 price calls a minute per account, so one person or a script can't use up
--     our free Finnhub allowance for everyone. Normal use never gets close.
--   * When the market is closed, a saved price is reused for 30 minutes instead of 1, since
--     prices don't move then. That means far fewer Finnhub calls at night and on weekends.

-- How many price calls each account made in each minute. Only the functions below read or write
-- it (no one can see it from the website).
create table if not exists public.paper_quote_hits (
  user_id uuid not null,
  minute timestamptz not null,
  n int not null default 0,
  primary key (user_id, minute)
);
alter table public.paper_quote_hits enable row level security;

-- Counts one price call for the logged-in account and stops it past 30 in a minute.
create or replace function public.paper_rate_check() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m timestamptz := date_trunc('minute', now()); cnt int;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  insert into public.paper_quote_hits (user_id, minute, n) values (uid, m, 1)
  on conflict (user_id, minute) do update set n = public.paper_quote_hits.n + 1
  returning n into cnt;
  if cnt = 1 then delete from public.paper_quote_hits where user_id = uid and minute < m - interval '1 hour'; end if;
  if cnt > 30 then raise exception 'Too many price checks. Wait a minute and try again.'; end if;
end $$;

-- A saved price, if it's fresh enough: 1 minute while the market is open, 30 minutes when closed.
create or replace function public.paper_cached(s text) returns public.paper_prices
language sql stable security definer set search_path = public as $$
  select * from public.paper_prices
  where symbol = s
    and at > now() - case when public.paper_market_open() then interval '1 minute' else interval '30 minutes' end;
$$;

-- The price of one stock.
create or replace function public.paper_quote(sym text) returns public.paper_prices
language plpgsql security definer set search_path = public as $$
declare s text := public.paper_clean_symbol(sym); row public.paper_prices;
begin
  perform public.paper_rate_check();
  row := public.paper_cached(s);
  if row.symbol is not null then return row; end if;
  return public.paper_fetch(s);
end $$;

-- Prices for a list of stocks (up to 40) in one call. Tickers that can't be priced are left out.
create or replace function public.paper_quotes(syms text[]) returns setof public.paper_prices
language plpgsql security definer set search_path = public as $$
declare raw text; s text; row public.paper_prices; done text[] := '{}';
begin
  perform public.paper_rate_check();
  foreach raw in array coalesce(syms[1:40], '{}') loop
    begin
      s := public.paper_clean_symbol(raw);
      if s = any(done) then continue; end if;
      done := done || s;
      row := public.paper_cached(s);
      if row.symbol is null then row := public.paper_fetch(s); end if;
      return next row;
    exception when others then null;  -- one bad ticker doesn't spoil the list
    end;
  end loop;
end $$;

revoke all on function public.paper_rate_check(), public.paper_cached(text) from public, anon, authenticated;
revoke all on function public.paper_quote(text), public.paper_quotes(text[]) from public, anon;
grant execute on function public.paper_quote(text), public.paper_quotes(text[]) to authenticated;
