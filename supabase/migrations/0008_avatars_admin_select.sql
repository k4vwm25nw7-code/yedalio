-- Storage deletes return the removed rows, so the admin delete policy from
-- 0007 needs a matching select policy to delete anything.

create policy avatars_select_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (select public.is_admin()));
