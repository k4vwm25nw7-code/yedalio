-- Calendar fixes after review: calendar writes need the tutor role, booking
-- validation and insert share one snapshot, lesson types stay referenced by
-- active bookings, v1 price range, no-op reschedules, serialized price sync.

-- Current role ----------------------------------------------------------------

create function public.is_tutor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and role = 'tutor'
  );
$$;

revoke all on function public.is_tutor() from public, anon;
grant execute on function public.is_tutor() to authenticated;

-- A tutor demoted to student keeps its rows but can no longer change its
-- calendar or booking settings: writes need ownership and the tutor role.
drop policy tutors_update_self on public.tutors;
create policy tutors_update_self on public.tutors
  for update to authenticated
  using (id = (select auth.uid()) and (select public.is_tutor()))
  with check (id = (select auth.uid()) and (select public.is_tutor()));

drop policy lesson_types_insert_own on public.lesson_types;
drop policy lesson_types_update_own on public.lesson_types;
drop policy lesson_types_delete_own on public.lesson_types;
create policy lesson_types_insert_own on public.lesson_types
  for insert to authenticated
  with check (tutor_id = (select auth.uid()) and (select public.is_tutor()));
create policy lesson_types_update_own on public.lesson_types
  for update to authenticated
  using (tutor_id = (select auth.uid()) and (select public.is_tutor()))
  with check (tutor_id = (select auth.uid()) and (select public.is_tutor()));
create policy lesson_types_delete_own on public.lesson_types
  for delete to authenticated
  using (tutor_id = (select auth.uid()) and (select public.is_tutor()));

drop policy availability_rules_insert_own on public.availability_rules;
drop policy availability_rules_update_own on public.availability_rules;
drop policy availability_rules_delete_own on public.availability_rules;
create policy availability_rules_insert_own on public.availability_rules
  for insert to authenticated
  with check (tutor_id = (select auth.uid()) and (select public.is_tutor()));
create policy availability_rules_update_own on public.availability_rules
  for update to authenticated
  using (tutor_id = (select auth.uid()) and (select public.is_tutor()))
  with check (tutor_id = (select auth.uid()) and (select public.is_tutor()));
create policy availability_rules_delete_own on public.availability_rules
  for delete to authenticated
  using (tutor_id = (select auth.uid()) and (select public.is_tutor()));

drop policy time_off_insert_own on public.time_off;
drop policy time_off_update_own on public.time_off;
drop policy time_off_delete_own on public.time_off;
create policy time_off_insert_own on public.time_off
  for insert to authenticated
  with check (tutor_id = (select auth.uid()) and (select public.is_tutor()));
create policy time_off_update_own on public.time_off
  for update to authenticated
  using (tutor_id = (select auth.uid()) and (select public.is_tutor()))
  with check (tutor_id = (select auth.uid()) and (select public.is_tutor()));
create policy time_off_delete_own on public.time_off
  for delete to authenticated
  using (tutor_id = (select auth.uid()) and (select public.is_tutor()));

-- v1 price range ----------------------------------------------------------------

-- v1 allowed any positive price; lesson types keep that range.
alter table public.lesson_types
  drop constraint lesson_types_price_ils_check,
  add constraint lesson_types_price_ils_check check (price_ils > 0);

-- Price sync ---------------------------------------------------------------------

-- Lock the tutor row first; the min() runs in a later statement, so under
-- read committed it sees every lesson type committed by a writer it waited on.
create or replace function public.lesson_types_sync_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.tutors t where t.id in (old.tutor_id, new.tutor_id) for no key update;
  update public.tutors t
  set price_ils = (select min(lt.price_ils) from public.lesson_types lt where lt.tutor_id = t.id)
  where t.id in (old.tutor_id, new.tutor_id);
  return null;
end;
$$;

revoke all on function public.lesson_types_sync_price() from public, anon, authenticated;

-- Lesson types of bookings -------------------------------------------------------

-- Migrated v1 bookings have no lesson type: give active ones a type of their
-- length (created from the tutor's price if missing), then link every booking
-- to the tutor's oldest type of the same length.
insert into public.lesson_types (tutor_id, name, minutes, price_ils)
select distinct b.tutor_id, 'שיעור', (extract(epoch from b.ends_at - b.starts_at) / 60)::integer, t.price_ils
from public.bookings b
join public.tutors t on t.id = b.tutor_id
where b.lesson_type_id is null
  and b.status in ('pending', 'confirmed')
  and b.ends_at > now()
  and t.price_ils is not null
  and b.ends_at - b.starts_at between interval '30 minutes' and interval '180 minutes'
  and extract(epoch from b.ends_at - b.starts_at)::integer % 900 = 0
  and not exists (
    select 1 from public.lesson_types lt
    where lt.tutor_id = b.tutor_id and lt.minutes * interval '1 minute' = b.ends_at - b.starts_at
  );

update public.bookings b
set lesson_type_id = (
  select lt.id from public.lesson_types lt
  where lt.tutor_id = b.tutor_id and lt.minutes * interval '1 minute' = b.ends_at - b.starts_at
  order by lt.created_at, lt.id
  limit 1
)
where b.lesson_type_id is null;

-- A lesson type cannot be deleted while an upcoming active booking uses it
-- (rescheduling needs it). Deleting the whole tutor still cascades.
create function public.lesson_types_guard_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.tutors t where t.id = old.tutor_id)
     and exists (
       select 1 from public.bookings b
       where b.lesson_type_id = old.id
         and b.status in ('pending', 'confirmed')
         and b.ends_at > now()
     ) then
    raise exception 'lesson type is used by an upcoming booking' using errcode = '23503';
  end if;
  return old;
end;
$$;

revoke all on function public.lesson_types_guard_delete() from public, anon, authenticated;

create trigger lesson_types_guard_delete
  before delete on public.lesson_types
  for each row execute function public.lesson_types_guard_delete();

-- Booking --------------------------------------------------------------------------

-- Validation and insert are one statement: free_slots_at is stable, so it
-- reads the same snapshot of the lesson type and settings as the values
-- inserted. The checks before it only choose a clearer error.
create or replace function public.create_booking(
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
  v_tutor_id uuid;
  v_status text;
  v_id uuid;
begin
  select lt.tutor_id into v_tutor_id from public.lesson_types lt where lt.id = p_lesson_type;
  if not found then
    raise exception 'lesson type not found' using errcode = 'P0002';
  end if;
  if v_tutor_id = p_student then
    raise exception 'cannot book your own tutor profile' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tutors where id = v_tutor_id and status = 'approved') then
    raise exception 'slot not available: tutor is not approved' using errcode = '22023';
  end if;

  insert into public.bookings (student_id, tutor_id, lesson_type_id, starts_at, ends_at, blocked, note, status)
  select
    p_student,
    lt.tutor_id,
    lt.id,
    p_starts_at,
    p_starts_at + make_interval(mins => lt.minutes),
    tstzrange(p_starts_at, p_starts_at + make_interval(mins => lt.minutes + tu.buffer_min)),
    btrim(coalesce(p_note, '')),
    case when p_confirmed or tu.auto_confirm then 'confirmed' else 'pending' end
  from public.lesson_types lt
  join public.tutors tu on tu.id = lt.tutor_id
  where lt.id = p_lesson_type
    and lt.tutor_id <> p_student
    and exists (
      select 1
      from public.free_slots_at(lt.tutor_id, lt.id, (p_starts_at at time zone 'Asia/Jerusalem')::date, now()) s
      where s = p_starts_at
    )
  returning id, status into v_id, v_status;

  if v_id is null then
    raise exception 'slot not available' using errcode = '22023';
  end if;
  return query select v_id, v_status;
end;
$$;

revoke all on function public.create_booking(uuid, uuid, timestamptz, text, boolean) from public, anon, authenticated;

-- Reschedule ------------------------------------------------------------------------

-- Moving to the same start is rejected (it would only turn a confirmed lesson
-- pending); the exception also rolls back the cancel.
create or replace function public.reschedule_booking(p_booking uuid, p_starts_at timestamptz)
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
  if v_booking.starts_at = p_starts_at then
    raise exception 'the lesson is already at this time' using errcode = '22023';
  end if;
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

revoke all on function public.reschedule_booking(uuid, timestamptz) from public, anon;
grant execute on function public.reschedule_booking(uuid, timestamptz) to authenticated;
