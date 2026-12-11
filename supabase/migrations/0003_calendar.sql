-- Yedalio v2: tutor calendar. Weekly hours, days off, lesson types and booking
-- rules per tutor; students book open slots through security definer RPCs; an
-- exclusion constraint makes double booking impossible. All local times are
-- Asia/Jerusalem. Reviews after a completed lesson.

create extension if not exists btree_gist with schema extensions;

-- Tutor booking rules ----------------------------------------------------

alter table public.tutors
  add column buffer_min integer not null default 0 check (buffer_min between 0 and 60),
  add column horizon_days integer not null default 30 check (horizon_days between 1 and 60),
  add column min_notice_hours integer not null default 12 check (min_notice_hours between 0 and 72),
  add column cancel_window_hours integer not null default 24 check (cancel_window_hours between 0 and 72),
  add column auto_confirm boolean not null default false;

-- price_ils is now derived: the cheapest lesson type (null until there is one).
alter table public.tutors alter column price_ils drop not null;

-- New tables -------------------------------------------------------------

create table public.lesson_types (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.tutors (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  minutes integer not null check (minutes between 30 and 180 and minutes % 15 = 0),
  price_ils integer not null check (price_ils between 1 and 100000),
  created_at timestamptz not null default now()
);

create index lesson_types_tutor_idx on public.lesson_types (tutor_id);

-- weekday: 0 = Sunday ... 6 = Saturday. Minutes from local midnight, 06:00-24:00
-- on a 15-minute grid, so a range never touches the 02:00 clock change.
create table public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.tutors (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_min integer not null check (start_min >= 360 and start_min % 15 = 0),
  end_min integer not null check (end_min <= 1440 and end_min % 15 = 0),
  check (start_min < end_min),
  constraint availability_rules_no_overlap
    exclude using gist (tutor_id with =, weekday with =, int4range(start_min, end_min) with &&)
);

create table public.time_off (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.tutors (id) on delete cascade,
  first_day date not null,
  last_day date not null,
  check (first_day <= last_day)
);

create index time_off_tutor_idx on public.time_off (tutor_id);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.tutors (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 300),
  created_at timestamptz not null default now(),
  unique (tutor_id, student_id)
);

-- Bookings -----------------------------------------------------------------

alter table public.bookings disable trigger bookings_guard;

alter table public.bookings
  drop constraint bookings_status_check,
  drop constraint bookings_note_check,
  add column lesson_type_id uuid references public.lesson_types (id) on delete set null,
  add column ends_at timestamptz,
  add column blocked tstzrange;

update public.bookings
set status = case status when 'requested' then 'pending' when 'accepted' then 'confirmed' else status end,
    ends_at = starts_at + interval '60 minutes',
    blocked = tstzrange(starts_at, starts_at + interval '60 minutes');

-- Overlapping active v1 rows would block the exclusion constraint: cancel the older one.
update public.bookings a
set status = 'cancelled'
where a.status in ('pending', 'confirmed')
  and exists (
    select 1 from public.bookings b
    where b.tutor_id = a.tutor_id
      and b.id <> a.id
      and b.status in ('pending', 'confirmed')
      and b.blocked && a.blocked
      and (b.created_at, b.id) > (a.created_at, a.id)
  );

alter table public.bookings
  alter column ends_at set not null,
  alter column blocked set not null,
  alter column status set default 'pending',
  alter column note set default '',
  add constraint bookings_status_check
    check (status in ('pending', 'confirmed', 'declined', 'cancelled')),
  add constraint bookings_note_check check (char_length(note) <= 500),
  add constraint bookings_ends_after_start check (ends_at > starts_at),
  add constraint bookings_blocked_covers_lesson
    check (lower(blocked) = starts_at and upper(blocked) >= ends_at),
  add constraint bookings_no_overlap
    exclude using gist (tutor_id with =, blocked with &&) where (status in ('pending', 'confirmed'));

-- Inserts: future pending/confirmed rows only, except service_role (test
-- fixtures for past lessons). Updates: pending -> confirmed | declined |
-- cancelled, confirmed -> cancelled. Who may do what is checked in the RPCs.
create or replace function public.bookings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce((select auth.role()), '') <> 'service_role'
       and (new.starts_at <= now() or new.status not in ('pending', 'confirmed')) then
      raise exception 'a new booking must be in the future and pending or confirmed'
        using errcode = '22023';
    end if;
    return new;
  end if;

  if new.status is distinct from old.status
     and not ((old.status = 'pending' and new.status in ('confirmed', 'declined', 'cancelled'))
              or (old.status = 'confirmed' and new.status = 'cancelled')) then
    raise exception 'invalid booking status transition % -> %', old.status, new.status
      using errcode = '22023';
  end if;
  return new;
end;
$$;

alter table public.bookings enable trigger bookings_guard;

-- Price sync -------------------------------------------------------------

create function public.lesson_types_sync_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tutors t
  set price_ils = (select min(lt.price_ils) from public.lesson_types lt where lt.tutor_id = t.id)
  where t.id in (old.tutor_id, new.tutor_id);
  return null;
end;
$$;

create trigger lesson_types_sync_price
  after insert or update or delete on public.lesson_types
  for each row execute function public.lesson_types_sync_price();

-- Existing tutors keep their v1 hourly price as a 60-minute lesson type.
insert into public.lesson_types (tutor_id, name, minutes, price_ils)
select t.id, 'שיעור', 60, t.price_ils
from public.tutors t
where t.price_ils is not null
  and not exists (select 1 from public.lesson_types lt where lt.tutor_id = t.id);

-- Slots --------------------------------------------------------------------

-- The only server-side slot generator; computeSlots in src/lib/domain.ts
-- mirrors it. A slot starts every 15 minutes inside a weekly range, ends by
-- the end of that range, is at least min_notice_hours after p_now, lies within
-- horizon_days of p_now's local day, avoids days off, and its
-- [start, end + buffer) does not overlap any active booking's blocked range.
create function public.free_slots_at(p_tutor uuid, p_lesson_type uuid, p_day date, p_now timestamptz)
returns setof timestamptz
language sql
stable
set search_path = ''
as $$
  with t as (
    select tu.buffer_min, tu.min_notice_hours, lt.minutes
    from public.tutors tu
    join public.lesson_types lt on lt.tutor_id = tu.id and lt.id = p_lesson_type
    where tu.id = p_tutor
      and tu.status = 'approved'
      and p_day >= (p_now at time zone 'Asia/Jerusalem')::date
      and p_day < (p_now at time zone 'Asia/Jerusalem')::date + tu.horizon_days
      and not exists (
        select 1 from public.time_off o
        where o.tutor_id = p_tutor and p_day between o.first_day and o.last_day
      )
  ),
  candidates as (
    select (p_day + make_interval(mins => m)) at time zone 'Asia/Jerusalem' as starts_at,
           t.minutes, t.buffer_min, t.min_notice_hours
    from t
    join public.availability_rules r
      on r.tutor_id = p_tutor and r.weekday = extract(dow from p_day)
    cross join lateral generate_series(r.start_min, r.end_min - t.minutes, 15) as m
  )
  select c.starts_at
  from candidates c
  where c.starts_at >= p_now + make_interval(hours => c.min_notice_hours)
    and not exists (
      select 1 from public.bookings b
      where b.tutor_id = p_tutor
        and b.status in ('pending', 'confirmed')
        and b.blocked && tstzrange(c.starts_at, c.starts_at + make_interval(mins => c.minutes + c.buffer_min))
    )
  order by c.starts_at;
$$;

-- Internal: validates the slot and inserts the booking. Not callable by clients.
create function public.create_booking(
  p_student uuid,
  p_lesson_type uuid,
  p_starts_at timestamptz,
  p_note text,
  p_confirmed boolean
)
returns table (booking_id uuid, booking_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.lesson_types;
  v_tutor public.tutors;
  v_status text;
  v_id uuid;
begin
  select * into v_type from public.lesson_types where id = p_lesson_type;
  if not found then
    raise exception 'lesson type not found' using errcode = 'P0002';
  end if;
  if v_type.tutor_id = p_student then
    raise exception 'cannot book your own tutor profile' using errcode = '42501';
  end if;
  select * into v_tutor from public.tutors where id = v_type.tutor_id;
  if v_tutor.status <> 'approved' then
    raise exception 'slot not available: tutor is not approved' using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.free_slots_at(v_type.tutor_id, v_type.id, (p_starts_at at time zone 'Asia/Jerusalem')::date, now()) s
    where s = p_starts_at
  ) then
    raise exception 'slot not available' using errcode = '22023';
  end if;
  v_status := case when p_confirmed or v_tutor.auto_confirm then 'confirmed' else 'pending' end;
  insert into public.bookings (student_id, tutor_id, lesson_type_id, starts_at, ends_at, blocked, note, status)
  values (
    p_student,
    v_type.tutor_id,
    v_type.id,
    p_starts_at,
    p_starts_at + make_interval(mins => v_type.minutes),
    tstzrange(p_starts_at, p_starts_at + make_interval(mins => v_type.minutes + v_tutor.buffer_min)),
    btrim(coalesce(p_note, '')),
    v_status
  )
  returning id into v_id;
  return query select v_id, v_status;
end;
$$;

-- Booking RPCs -------------------------------------------------------------

create function public.book_slot(p_lesson_type uuid, p_starts_at timestamptz, p_note text default '')
returns table (booking_id uuid, booking_status text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles where id = (select auth.uid()) and role = 'student'
  ) then
    raise exception 'only students can book lessons' using errcode = '42501';
  end if;
  return query
    select * from public.create_booking((select auth.uid()), p_lesson_type, p_starts_at, p_note, false);
end;
$$;

-- Tutor or admin: pending -> confirmed | declined, and cancel any active
-- booking. Student: cancel only before starts_at - cancel_window_hours.
create function public.set_booking_status(p_booking uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_booking public.bookings;
  v_is_tutor_or_admin boolean;
  v_window integer;
begin
  select * into v_booking from public.bookings where id = p_booking for update;
  if not found
     or not (v_booking.student_id = v_uid or v_booking.tutor_id = v_uid or public.is_admin()) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  v_is_tutor_or_admin := v_booking.tutor_id = v_uid or public.is_admin();

  if p_status in ('confirmed', 'declined') then
    if not v_is_tutor_or_admin then
      raise exception 'only the tutor or an admin can confirm or decline' using errcode = '42501';
    end if;
    if v_booking.status <> 'pending' then
      raise exception 'invalid booking status transition % -> %', v_booking.status, p_status
        using errcode = '22023';
    end if;
  elsif p_status = 'cancelled' then
    if v_booking.status not in ('pending', 'confirmed') then
      raise exception 'invalid booking status transition % -> %', v_booking.status, p_status
        using errcode = '22023';
    end if;
    if not v_is_tutor_or_admin then
      select cancel_window_hours into v_window from public.tutors where id = v_booking.tutor_id;
      if now() >= v_booking.starts_at - make_interval(hours => v_window) then
        raise exception 'too late to cancel: inside the cancellation window' using errcode = '42501';
      end if;
    end if;
  else
    raise exception 'invalid booking status %', p_status using errcode = '22023';
  end if;

  update public.bookings set status = p_status where id = p_booking;
end;
$$;

-- Cancel and rebook in one transaction: any failure keeps the old booking.
-- A tutor's or admin's reschedule is confirmed; a student's follows auto_confirm.
create function public.reschedule_booking(p_booking uuid, p_starts_at timestamptz)
returns table (booking_id uuid, booking_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  perform public.set_booking_status(p_booking, 'cancelled');
  select * into v_booking from public.bookings where id = p_booking;
  if v_booking.lesson_type_id is null then
    raise exception 'the lesson type no longer exists' using errcode = '22023';
  end if;
  return query
    select * from public.create_booking(
      v_booking.student_id,
      v_booking.lesson_type_id,
      p_starts_at,
      v_booking.note,
      v_booking.tutor_id = (select auth.uid()) or public.is_admin()
    );
end;
$$;

-- Blocked time ranges of a tutor's active bookings, never who booked them.
create function public.tutor_busy(p_tutor uuid, p_from timestamptz, p_to timestamptz)
returns table (busy_from timestamptz, busy_to timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select lower(b.blocked), upper(b.blocked)
  from public.bookings b
  join public.tutors t on t.id = b.tutor_id
  where b.tutor_id = p_tutor
    and b.status in ('pending', 'confirmed')
    and (t.status = 'approved' or t.id = (select auth.uid()) or public.is_admin())
    and p_to - p_from <= interval '62 days'
    and b.blocked && tstzrange(p_from, p_to)
  order by 1;
$$;

create function public.tutors_available_on(p_day date)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
  from public.tutors t
  where t.status = 'approved'
    and exists (
      select 1
      from public.lesson_types lt
      cross join lateral public.free_slots_at(t.id, lt.id, p_day, now()) s
      where lt.tutor_id = t.id
    );
$$;

-- reviews.student_id is not readable by clients; this tells a student which
-- tutors they already reviewed.
create function public.my_reviewed_tutors()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.tutor_id from public.reviews r where r.student_id = (select auth.uid());
$$;

-- Function privileges ------------------------------------------------------

revoke all on function public.lesson_types_sync_price() from public, anon, authenticated;
revoke all on function public.free_slots_at(uuid, uuid, date, timestamptz) from public, anon, authenticated;
revoke all on function public.create_booking(uuid, uuid, timestamptz, text, boolean) from public, anon, authenticated;
revoke all on function public.book_slot(uuid, timestamptz, text) from public, anon;
revoke all on function public.set_booking_status(uuid, text) from public, anon;
revoke all on function public.reschedule_booking(uuid, timestamptz) from public, anon;
revoke all on function public.my_reviewed_tutors() from public, anon;
revoke all on function public.tutor_busy(uuid, timestamptz, timestamptz) from public;
revoke all on function public.tutors_available_on(date) from public;
grant execute on function public.free_slots_at(uuid, uuid, date, timestamptz) to service_role;
grant execute on function public.book_slot(uuid, timestamptz, text) to authenticated;
grant execute on function public.set_booking_status(uuid, text) to authenticated;
grant execute on function public.reschedule_booking(uuid, timestamptz) to authenticated;
grant execute on function public.my_reviewed_tutors() to authenticated;
grant execute on function public.tutor_busy(uuid, timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.tutors_available_on(date) to anon, authenticated;

-- Table privileges ---------------------------------------------------------

revoke all on public.tutors, public.bookings, public.lesson_types, public.availability_rules,
  public.time_off, public.reviews
  from anon, authenticated;

grant select (id, display_name, photo_url, bio, subjects, levels, regions, online,
              in_person, price_ils, status, is_demo, created_at, buffer_min, horizon_days,
              min_notice_hours, cancel_window_hours, auto_confirm)
  on public.tutors to anon, authenticated;
grant insert (id, display_name, photo_url, bio, subjects, levels, regions, online, in_person)
  on public.tutors to authenticated;
grant update (display_name, photo_url, bio, subjects, levels, regions, online, in_person,
              buffer_min, horizon_days, min_notice_hours, cancel_window_hours, auto_confirm)
  on public.tutors to authenticated;

-- Bookings are written only through the RPCs above.
grant select (id, student_id, tutor_id, lesson_type_id, starts_at, ends_at, note, status, created_at)
  on public.bookings to authenticated;

grant select (id, tutor_id, name, minutes, price_ils) on public.lesson_types to anon, authenticated;
grant insert (tutor_id, name, minutes, price_ils) on public.lesson_types to authenticated;
grant update (name, minutes, price_ils) on public.lesson_types to authenticated;
grant delete on public.lesson_types to authenticated;

grant select (id, tutor_id, weekday, start_min, end_min) on public.availability_rules to anon, authenticated;
grant insert (tutor_id, weekday, start_min, end_min) on public.availability_rules to authenticated;
grant update (weekday, start_min, end_min) on public.availability_rules to authenticated;
grant delete on public.availability_rules to authenticated;

grant select (id, tutor_id, first_day, last_day) on public.time_off to anon, authenticated;
grant insert (tutor_id, first_day, last_day) on public.time_off to authenticated;
grant update (first_day, last_day) on public.time_off to authenticated;
grant delete on public.time_off to authenticated;

grant select (id, tutor_id, rating, body, created_at) on public.reviews to anon, authenticated;
grant insert (tutor_id, student_id, rating, body) on public.reviews to authenticated;

-- RLS ------------------------------------------------------------------------

alter table public.lesson_types enable row level security;
alter table public.availability_rules enable row level security;
alter table public.time_off enable row level security;
alter table public.reviews enable row level security;

drop policy bookings_insert_student_to_approved on public.bookings;
drop policy bookings_update_tutor_or_admin on public.bookings;

drop policy tutor_private_select on public.tutor_private;
create policy tutor_private_select on public.tutor_private
  for select to authenticated
  using (
    tutor_id = (select auth.uid())
    or (select public.is_admin())
    or exists (
      select 1 from public.bookings b
      where b.tutor_id = tutor_private.tutor_id
        and b.student_id = (select auth.uid())
        and b.status = 'confirmed'
    )
  );

-- Calendar tables: public for approved tutors, otherwise only the tutor and
-- admins; only the tutor writes its own rows.
create policy lesson_types_select_anon on public.lesson_types
  for select to anon
  using (exists (select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved'));
create policy lesson_types_select_authenticated on public.lesson_types
  for select to authenticated
  using (
    tutor_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved')
  );
create policy lesson_types_insert_own on public.lesson_types
  for insert to authenticated with check (tutor_id = (select auth.uid()));
create policy lesson_types_update_own on public.lesson_types
  for update to authenticated
  using (tutor_id = (select auth.uid())) with check (tutor_id = (select auth.uid()));
create policy lesson_types_delete_own on public.lesson_types
  for delete to authenticated using (tutor_id = (select auth.uid()));

create policy availability_rules_select_anon on public.availability_rules
  for select to anon
  using (exists (select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved'));
create policy availability_rules_select_authenticated on public.availability_rules
  for select to authenticated
  using (
    tutor_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved')
  );
create policy availability_rules_insert_own on public.availability_rules
  for insert to authenticated with check (tutor_id = (select auth.uid()));
create policy availability_rules_update_own on public.availability_rules
  for update to authenticated
  using (tutor_id = (select auth.uid())) with check (tutor_id = (select auth.uid()));
create policy availability_rules_delete_own on public.availability_rules
  for delete to authenticated using (tutor_id = (select auth.uid()));

create policy time_off_select_anon on public.time_off
  for select to anon
  using (exists (select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved'));
create policy time_off_select_authenticated on public.time_off
  for select to authenticated
  using (
    tutor_id = (select auth.uid())
    or (select public.is_admin())
    or exists (select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved')
  );
create policy time_off_insert_own on public.time_off
  for insert to authenticated with check (tutor_id = (select auth.uid()));
create policy time_off_update_own on public.time_off
  for update to authenticated
  using (tutor_id = (select auth.uid())) with check (tutor_id = (select auth.uid()));
create policy time_off_delete_own on public.time_off
  for delete to authenticated using (tutor_id = (select auth.uid()));

-- Reviews: public for approved tutors; one per student and tutor, only after a
-- confirmed lesson has ended. No update or delete.
create policy reviews_select_approved on public.reviews
  for select to anon, authenticated
  using (exists (select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved'));
create policy reviews_insert_after_lesson on public.reviews
  for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.bookings b
      where b.tutor_id = reviews.tutor_id
        and b.student_id = (select auth.uid())
        and b.status = 'confirmed'
        and b.ends_at < now()
    )
  );
