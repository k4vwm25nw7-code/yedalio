-- Serialize booking creation per tutor.
--
-- Concurrent inserts that conflict on the bookings_no_overlap exclusion
-- constraint can wait on each other and fail with a deadlock (40P01) instead
-- of 23P01. create_booking now locks the tutor row first (the same lock
-- lesson_types_sync_price takes; it does not block foreign-key checks). The
-- insert is a later statement, so under read committed its free_slots_at
-- check sees every booking committed by a writer it waited on, and a loser
-- gets 'slot not available'. The exclusion constraint stays as the backstop.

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
  v_tutor_status text;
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
  select t.status into v_tutor_status from public.tutors t where t.id = v_tutor_id for no key update;
  if v_tutor_status is distinct from 'approved' then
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
