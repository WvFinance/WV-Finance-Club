-- Teachers make their own classes. Paste all of this into Supabase's SQL Editor and press Run, once
-- (after district.sql, individual.sql, teachers.sql and two-accounts.sql). Safe to run again.
--
-- How it works:
--   1. On the sign-up screen a teacher picks "I'm a teacher" and types their name, email, password,
--      their class's name (like "Mr. Lee's Finance Class") and their school's name.
--   2. The database makes the class right then, with its own class code (like "lee4821"), and makes that
--      account the class's teacher. Nobody has to approve it.
--   3. The teacher gives the code to students. Students pick "Join a class" and type it, the same way
--      Waubonsie students type wvhs01. Each class has its own Class Portfolio, Class Leaderboard and students.
--   4. A teacher sees only their own class's students. The admin sees every class.
--   5. Nothing about the 3 schools that already exist changes.

-- Classes are rows in the schools table, so everything that works for a school works for a class.
alter table public.schools add column if not exists teacher_id uuid;   -- who made the class (no link to auth.users on purpose: the class is made a moment before the account)
alter table public.schools add column if not exists school_name text;  -- the real school a teacher's class is at
create index if not exists schools_teacher on public.schools (teacher_id);

-- A new, unused class code: up to 4 letters from the teacher's last name, then 4 numbers. Like "lee4821".
create or replace function public.new_class_code(hint text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare base text := left(regexp_replace(lower(coalesce(hint, '')), '[^a-z]', '', 'g'), 4); c text;
begin
  if length(base) < 2 then base := 'class'; end if;
  loop
    c := base || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from public.schools s where s.code = c);
  end loop;
  return c;
end $$;

-- The check that runs every time an account is about to be made. Same as individual.sql, plus "I'm a teacher".
create or replace function public.district_check_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s public.schools;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'teacher';
  v_code text := lower(trim(coalesce(meta->>'school_code', '')));
  cname text; sname text; tname text; nm text; i int := 2; nid text;
begin
  -- "I'm a teacher": make the class now. The page can't fake this: only this check writes teacher_id.
  if coalesce(meta->>'account', '') = 'teacher' then
    cname := left(regexp_replace(trim(coalesce(meta->>'class_name', '')), '\s+', ' ', 'g'), 50);
    sname := left(regexp_replace(trim(coalesce(meta->>'school_name', '')), '\s+', ' ', 'g'), 80);
    tname := trim(coalesce(meta->>'name', ''));
    if length(cname) < 2 then raise exception 'class name: Type a name for your class.'; end if;
    if length(sname) < 2 then raise exception 'school name: Type the name of your school.'; end if;
    -- Class names are kept different from each other, so each Class Leaderboard stays separate.
    nm := cname;
    while exists (select 1 from public.schools x where lower(x.name) = lower(nm)) loop
      nm := cname || ' (' || i || ')'; i := i + 1;
    end loop;
    if new.id is null then new.id := gen_random_uuid(); end if;
    nid := 'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 9);
    insert into public.schools (id, name, code, school_name, teacher_id)
    values (nid, nm, public.new_class_code(split_part(tname, ' ', greatest(array_length(string_to_array(tname, ' '), 1), 1))), sname, new.id);
    new.raw_user_meta_data := (meta - 'school_code' - 'school' - 'class_name' - 'school_name') || jsonb_build_object('school', nid);
    return new;
  end if;
  -- "Just me": no code at all, and the page said so on purpose.
  if v_code = '' and coalesce(meta->>'account', '') = 'individual' then
    new.raw_user_meta_data := (meta - 'school_code' - 'school');
    return new;
  end if;
  select * into s from public.schools where schools.code = v_code;
  if s.id is null then
    raise exception 'school code: That''s not a class code. Ask your teacher or club leader for it.';
  end if;
  if s.email_domain is not null and lower(coalesce(new.email, '')) not like '%@' || ltrim(lower(s.email_domain), '@') then
    raise exception 'school email: Use your school email (it ends in @%).', ltrim(s.email_domain, '@');
  end if;
  -- Keep which school they joined, and forget the code itself.
  new.raw_user_meta_data := (meta - 'school_code') || jsonb_build_object('school', s.id);
  return new;
end $$;

-- After the account is made: a profile row. The teacher of a class gets the teacher role.
create or replace function public.district_add_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare sid text := nullif(new.raw_user_meta_data->>'school', '');
begin
  insert into public.profiles (user_id, school_id, role)
  values (new.id, sid, case when exists (select 1 from public.schools s where s.id = sid and s.teacher_id = new.id) then 'teacher' else 'student' end)
  on conflict (user_id) do nothing;
  return new;
end $$;
revoke all on function public.district_check_signup(), public.district_add_profile(), public.new_class_code(text) from public, anon, authenticated;

-- The class the person asking is in. Everyone gets the name; the class's teacher (and the admin) also get the code.
create or replace function public.my_class()
returns table (id text, name text, school_name text, code text, teacher boolean, custom boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.school_name,
    case when p.role in ('teacher', 'admin') then s.code end,
    coalesce(s.teacher_id = p.user_id, false), s.teacher_id is not null
  from public.profiles p join public.schools s on s.id = p.school_id
  where p.user_id = auth.uid();
$$;

-- Admin only: every class and school, with its teacher, code and how many students joined.
create or replace function public.admin_classes()
returns table (id text, name text, school_name text, code text, teacher text, teacher_email text, students int, created_at timestamptz, custom boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles me where me.user_id = auth.uid() and me.role = 'admin') then
    raise exception 'Only the admin can see this.';
  end if;
  return query
  select s.id, s.name, s.school_name, s.code, nullif(trim(u.raw_user_meta_data->>'name'), ''), u.email::text,
    (select count(*)::int from public.profiles p where p.school_id = s.id and p.role in ('student', 'leader')),
    s.created_at, s.teacher_id is not null
  from public.schools s left join auth.users u on u.id = s.teacher_id
  order by s.teacher_id is not null, s.created_at;
end $$;

revoke all on function public.my_class(), public.admin_classes() from public, anon;
grant execute on function public.my_class(), public.admin_classes() to authenticated;
