-- Lock order and the student's cancel cutoff.
--
-- 1. One lock order: tutor row, then lesson type row, then booking rows.
--    create_booking already locks the tutor before its insert takes the
--    lesson type foreign-key lock. Lesson type writes used to lock the lesson
--    type row first and the tutor only in lesson_types_sync_price, so a
--    booking and a delete of the same type could deadlock (40P01). A
--    statement-level trigger now locks the caller's tutor row before any
--    lesson type row is touched (RLS limits client writes to the caller's own
--    rows; cascades from a tutor delete already hold the tutor row).
--    reschedule_booking locks the tutor before set_booking_status locks the
--    booking. Once the writer it waited on commits, the guard and price
--    queries (volatile plpgsql, a fresh snapshot each) see its result, so a
--    delete is refused while an upcoming active booking uses the type, and a
--    booking after a delete fails with 'slot not available'.
-- 2. bookings.cancel_window_hours: the tutor's cancel window copied onto the
--    booking when it is created (booked or rescheduled). Students read it
--    from their own booking even when the tutor is unlisted and its profile
--    is hidden, and set_booking_status enforces the same value.

-- Lock order -------------------------------------------------------------------

create function public.lesson_types_lock_tutor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.tutors t where t.id = (select auth.uid()) for no key update;
  return null;
end;
$$;

revoke all on function public.lesson_types_lock_tutor() from public, anon, authenticated;

create trigger lesson_types_lock_tutor
  before insert or update or delete on public.lesson_types
  for each statement execute function public.lesson_types_lock_tutor();

create or replace function public.reschedule_booking(p_booking uuid, p_starts_at timestamptz)
returns table (booking_id uuid, booking_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  perform 1 from public.tutors t
  where t.id = (select b.tutor_id from public.bookings b where b.id = p_booking)
  for no key update;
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

-- Cancel window on the booking ----------------------------------------------------

alter table public.bookings add column cancel_window_hours integer;

update public.bookings b
set cancel_window_hours = t.cancel_window_hours
from public.tutors t
where t.id = b.tutor_id;

alter table public.bookings
  alter column cancel_window_hours set not null,
  add constraint bookings_cancel_window_hours_check check (cancel_window_hours between 0 and 72);

-- Same as 0003, plus: a new booking takes the tutor's current cancel window.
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
    select t.cancel_window_hours into new.cancel_window_hours
    from public.tutors t where t.id = new.tutor_id;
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

-- Same as 0003, but the student's cutoff uses the booking's own cancel window.
create or replace function public.set_booking_status(p_booking uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_booking public.bookings;
  v_is_tutor_or_admin boolean;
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
    if not v_is_tutor_or_admin
       and now() >= v_booking.starts_at - make_interval(hours => v_booking.cancel_window_hours) then
      raise exception 'too late to cancel: inside the cancellation window' using errcode = '42501';
    end if;
  else
    raise exception 'invalid booking status %', p_status using errcode = '22023';
  end if;

  update public.bookings set status = p_status where id = p_booking;
end;
$$;

revoke all on function public.set_booking_status(uuid, text) from public, anon;
grant execute on function public.set_booking_status(uuid, text) to authenticated;

grant select (cancel_window_hours) on public.bookings to authenticated;
