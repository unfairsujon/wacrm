-- Store consent-based customer photos in a private, account-scoped bucket.
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'contact-avatars',
  'contact-avatars',
  FALSE,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Account members can view contact avatars" ON storage.objects;
CREATE POLICY "Account members can view contact avatars"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'contact-avatars'
    AND public.is_account_member((storage.foldername(name))[1]::uuid)
  );

DROP POLICY IF EXISTS "Agents can upload contact avatars" ON storage.objects;
CREATE POLICY "Agents can upload contact avatars"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'contact-avatars'
    AND public.is_account_member(
      (storage.foldername(name))[1]::uuid,
      'agent'::public.account_role_enum
    )
  );

DROP POLICY IF EXISTS "Agents can update contact avatars" ON storage.objects;
CREATE POLICY "Agents can update contact avatars"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'contact-avatars'
    AND public.is_account_member(
      (storage.foldername(name))[1]::uuid,
      'agent'::public.account_role_enum
    )
  )
  WITH CHECK (
    bucket_id = 'contact-avatars'
    AND public.is_account_member(
      (storage.foldername(name))[1]::uuid,
      'agent'::public.account_role_enum
    )
  );

DROP POLICY IF EXISTS "Agents can delete contact avatars" ON storage.objects;
CREATE POLICY "Agents can delete contact avatars"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'contact-avatars'
    AND public.is_account_member(
      (storage.foldername(name))[1]::uuid,
      'agent'::public.account_role_enum
    )
  );
