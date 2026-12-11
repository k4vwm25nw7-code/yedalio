-- Yedalio initial schema: profiles, tutors, tutor_private, bookings.
-- Every table has RLS. anon/authenticated get explicit column grants only.

-- Tables ---------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'student' check (role in ('student', 'tutor', 'admin')),
  full_name text not null default '' check (char_length(full_name) <= 100),
  created_at timestamptz not null default now()
);

create table public.tutors (
  id uuid primary key references public.profiles (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  photo_url text check (photo_url ~ '^https://'),
  bio text not null default '' check (char_length(bio) <= 2000),
  subjects text[] not null default '{}',
  levels text[] not null default '{}',
  regions text[] not null default '{}',
  online boolean not null default false,
  in_person boolean not null default false,
  price_ils integer not null check (price_ils > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create index tutors_status_idx on public.tutors (status);

create table public.tutor_private (
  tutor_id uuid primary key references public.tutors (id) on delete cascade,
  payment_url text not null check (payment_url ~ '^https://[^/]+'),
  phone text check (char_length(phone) <= 30),
  email text check (char_length(email) <= 254),
  check (phone is not null or email is not null)
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  tutor_id uuid not null references public.tutors (id) on delete cascade,
  starts_at timestamptz not null,
  note text not null check (char_length(note) between 1 and 500),
  status text not null default 'requested' check (status in ('requested', 'accepted', 'declined')),
  created_at timestamptz not null default now()
);

create index bookings_student_idx on public.bookings (student_id);
create index bookings_tutor_idx on public.bookings (tutor_id);

-- Helpers --------------------------------------------------------------

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'
  );
$$;

-- Triggers -------------------------------------------------------------

-- New auth user -> student profile.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Tutor signup: always pending, never demo (only service_role may seed),
-- and the author's profile becomes a tutor.
create function public.tutors_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    new.status := 'pending';
    new.is_demo := false;
  end if;
  update public.profiles set role = 'tutor' where id = new.id and role = 'student';
  return new;
end;
$$;

create trigger tutors_before_insert
  before insert on public.tutors
  for each row execute function public.tutors_before_insert();

-- Bookings: future start on insert; on update only requested -> accepted/declined
-- by the booking's tutor or an admin.
create function public.bookings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.starts_at <= now() then
      raise exception 'starts_at must be in the future' using errcode = '22023';
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if not (old.status = 'requested' and new.status in ('accepted', 'declined')) then
      raise exception 'invalid booking status transition % -> %', old.status, new.status
        using errcode = '22023';
    end if;
    if coalesce((select auth.role()), '') <> 'service_role'
       and (select auth.uid()) is distinct from old.tutor_id
       and not public.is_admin() then
      raise exception 'only the tutor or an admin can change booking status'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger bookings_guard
  before insert or update on public.bookings
  for each row execute function public.bookings_guard();

-- Admin RPCs -----------------------------------------------------------

create function public.admin_set_tutor_status(p_tutor_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'invalid tutor status %', p_status using errcode = '22023';
  end if;
  update public.tutors set status = p_status where id = p_tutor_id;
  if not found then
    raise exception 'tutor not found' using errcode = 'P0002';
  end if;
end;
$$;

create function public.admin_set_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if p_role not in ('student', 'tutor', 'admin') then
    raise exception 'invalid role %', p_role using errcode = '22023';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Function privileges --------------------------------------------------

revoke all on function public.is_admin() from public, anon;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.tutors_before_insert() from public, anon, authenticated;
revoke all on function public.bookings_guard() from public, anon, authenticated;
revoke all on function public.admin_set_tutor_status(uuid, text) from public, anon;
revoke all on function public.admin_set_role(uuid, text) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_set_tutor_status(uuid, text) to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;

-- Table privileges -----------------------------------------------------

revoke all on public.profiles, public.tutors, public.tutor_private, public.bookings
  from anon, authenticated;

grant select (id, display_name, photo_url, bio, subjects, levels, regions, online,
              in_person, price_ils, status, is_demo, created_at)
  on public.tutors to anon, authenticated;
grant insert (id, display_name, photo_url, bio, subjects, levels, regions, online,
              in_person, price_ils)
  on public.tutors to authenticated;
grant update (display_name, photo_url, bio, subjects, levels, regions, online,
              in_person, price_ils)
  on public.tutors to authenticated;

grant select (id, role, full_name, created_at) on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

grant select (tutor_id, payment_url, phone, email) on public.tutor_private to authenticated;
grant insert (tutor_id, payment_url, phone, email) on public.tutor_private to authenticated;
grant update (payment_url, phone, email) on public.tutor_private to authenticated;

grant select (id, student_id, tutor_id, starts_at, note, status, created_at)
  on public.bookings to authenticated;
grant insert (student_id, tutor_id, starts_at, note) on public.bookings to authenticated;
grant update (status) on public.bookings to authenticated;

-- RLS ------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.tutors enable row level security;
alter table public.tutor_private enable row level security;
alter table public.bookings enable row level security;

create policy profiles_select_own_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy tutors_select_approved_anon on public.tutors
  for select to anon
  using (status = 'approved');

create policy tutors_select_authenticated on public.tutors
  for select to authenticated
  using (status = 'approved' or id = (select auth.uid()) or (select public.is_admin()));

create policy tutors_insert_self on public.tutors
  for insert to authenticated
  with check (id = (select auth.uid()));

create policy tutors_update_self on public.tutors
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Students see a tutor's private data only with an accepted booking.
create policy tutor_private_select on public.tutor_private
  for select to authenticated
  using (
    tutor_id = (select auth.uid())
    or (select public.is_admin())
    or exists (
      select 1 from public.bookings b
      where b.tutor_id = tutor_private.tutor_id
        and b.student_id = (select auth.uid())
        and b.status = 'accepted'
    )
  );

create policy tutor_private_insert_self on public.tutor_private
  for insert to authenticated
  with check (tutor_id = (select auth.uid()));

create policy tutor_private_update_self on public.tutor_private
  for update to authenticated
  using (tutor_id = (select auth.uid()))
  with check (tutor_id = (select auth.uid()));

create policy bookings_select_party_or_admin on public.bookings
  for select to authenticated
  using (
    student_id = (select auth.uid())
    or tutor_id = (select auth.uid())
    or (select public.is_admin())
  );

create policy bookings_insert_student_to_approved on public.bookings
  for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved'
    )
  );

create policy bookings_update_tutor_or_admin on public.bookings
  for update to authenticated
  using (tutor_id = (select auth.uid()) or (select public.is_admin()))
  with check (tutor_id = (select auth.uid()) or (select public.is_admin()));
