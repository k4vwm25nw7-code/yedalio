-- Only students may book, never themselves; tutors are approved only once
-- their private payment/contact row exists.

alter table public.bookings
  add constraint bookings_not_self check (student_id <> tutor_id);

drop policy bookings_insert_student_to_approved on public.bookings;

create policy bookings_insert_student_to_approved on public.bookings
  for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and tutor_id <> (select auth.uid())
    and exists (
      select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'student'
    )
    and exists (
      select 1 from public.tutors t where t.id = tutor_id and t.status = 'approved'
    )
  );

create or replace function public.admin_set_tutor_status(p_tutor_id uuid, p_status text)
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
  if p_status = 'approved'
     and not exists (select 1 from public.tutor_private where tutor_id = p_tutor_id) then
    raise exception 'tutor has no payment link or contact details' using errcode = '23514';
  end if;
  update public.tutors set status = p_status where id = p_tutor_id;
  if not found then
    raise exception 'tutor not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_set_tutor_status(uuid, text) from public, anon;
grant execute on function public.admin_set_tutor_status(uuid, text) to authenticated;
