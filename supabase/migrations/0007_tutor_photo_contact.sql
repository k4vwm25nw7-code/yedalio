-- Tutor photo and public contact. tutors gets optional phone, email and
-- WhatsApp, public on approved profiles like the rest of the row; they replace
-- tutor_private.phone/email, which keeps only the payment link. Photos are
-- uploaded to the public avatars bucket at <uid>/avatar.jpg.

-- Public contact columns -------------------------------------------------------

alter table public.tutors
  add column phone text constraint tutors_phone_check check (phone ~ '^\+9725[0-9]{8}$'),
  add column email text constraint tutors_email_check
    check (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  add column whatsapp text constraint tutors_whatsapp_check check (whatsapp ~ '^\+9725[0-9]{8}$');

-- Existing policies already show only approved tutors to the public and let
-- only the owner with the tutor role write.
grant select (phone, email, whatsapp) on public.tutors to anon, authenticated;
grant insert (phone, email, whatsapp) on public.tutors to authenticated;
grant update (phone, email, whatsapp) on public.tutors to authenticated;

-- Backfill ---------------------------------------------------------------------
-- Phones are normalised like normalizeIsraeliPhone (src/lib/domain.ts): drop
-- spaces and dashes, then 05XXXXXXXX, 9725XXXXXXXX or +9725XXXXXXXX become
-- +9725XXXXXXXX. A value that does not normalise becomes null here and stops
-- the migration below; an email that fails the new check stops it here.
-- WhatsApp is not backfilled: nobody confirmed those numbers.
with src as (
  select tutor_id,
         regexp_replace(phone, '[[:space:]-]', '', 'g') as digits,
         btrim(email) as email
  from public.tutor_private
)
update public.tutors t
set phone = case
      when src.digits ~ '^05[0-9]{8}$' then '+972' || substr(src.digits, 2)
      when src.digits ~ '^9725[0-9]{8}$' then '+' || src.digits
      when src.digits ~ '^\+9725[0-9]{8}$' then src.digits
    end,
    email = src.email
from src
where src.tutor_id = t.id;

do $$
declare
  lost integer;
begin
  select count(*) into lost
  from public.tutor_private p
  join public.tutors t on t.id = p.tutor_id
  where (p.phone is not null and t.phone is null)
     or (p.email is not null and t.email is null);
  if lost > 0 then
    raise exception '% tutor_private rows have a phone or email that cannot be kept; nothing was dropped', lost
      using errcode = '23514';
  end if;
end;
$$;

-- tutor_private keeps only the payment link ------------------------------------

alter table public.tutor_private
  drop constraint tutor_private_check,
  drop column phone,
  drop column email;

revoke all on public.tutor_private from anon, authenticated;
grant select (tutor_id, payment_url) on public.tutor_private to authenticated;
grant insert (tutor_id, payment_url) on public.tutor_private to authenticated;
grant update (payment_url) on public.tutor_private to authenticated;

-- photo_url: only the tutor's own uploaded avatar ------------------------------
-- The ?v= suffix busts caches after a replacement. Rows that do not match are
-- cleared first (none expected: the demo seed used null).

update public.tutors
set photo_url = null
where photo_url !~ ('^https://splafkvueovbfavyllfd\.supabase\.co/storage/v1/object/public/avatars/'
                    || id::text || '/avatar\.jpg\?v=[0-9a-z]+$');

alter table public.tutors
  drop constraint tutors_photo_url_check,
  add constraint tutors_photo_url_check
    check (photo_url ~ ('^https://splafkvueovbfavyllfd\.supabase\.co/storage/v1/object/public/avatars/'
                        || id::text || '/avatar\.jpg\?v=[0-9a-z]+$'));

-- Approval needs the payment link only ------------------------------------------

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
    raise exception 'tutor has no payment link' using errcode = '23514';
  end if;
  update public.tutors set status = p_status where id = p_tutor_id;
  if not found then
    raise exception 'tutor not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_set_tutor_status(uuid, text) from public, anon;
grant execute on function public.admin_set_tutor_status(uuid, text) to authenticated;

-- Avatars bucket ---------------------------------------------------------------
-- Public reads go through the public URL, so anon gets no policy. A tutor
-- manages only <own uid>/avatar.jpg (upsert needs select, insert and update);
-- admins may delete any avatar.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 307200, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'avatars'
    and name = (select auth.uid())::text || '/avatar.jpg'
    and (select public.is_tutor())
  );

create policy avatars_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and name = (select auth.uid())::text || '/avatar.jpg'
    and (select public.is_tutor())
  );

create policy avatars_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and name = (select auth.uid())::text || '/avatar.jpg'
    and (select public.is_tutor())
  )
  with check (
    bucket_id = 'avatars'
    and name = (select auth.uid())::text || '/avatar.jpg'
    and (select public.is_tutor())
  );

create policy avatars_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and name = (select auth.uid())::text || '/avatar.jpg'
    and (select public.is_tutor())
  );

create policy avatars_delete_admin on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (select public.is_admin()));
