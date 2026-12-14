-- Preço por crédito: R$ 3,50 (350 centavos), imposto também no banco
alter table public.payments drop constraint if exists payments_price_check;
alter table public.payments add constraint payments_price_check check (amount_cents = credits * 350);
notify pgrst, 'reload schema';
