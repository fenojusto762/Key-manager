-- Titular (nome + CPF) usado nas cobranças Pix; criptografado, somente backend
alter table public.payment_settings add column if not exists payer_name_enc text, add column if not exists payer_document_enc text;
notify pgrst, 'reload schema';
