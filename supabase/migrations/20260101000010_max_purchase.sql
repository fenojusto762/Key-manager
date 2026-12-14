-- Compra máxima: 285 créditos (R$ 997,50) — o gateway aceita no máximo R$ 1.000,00 por Pix
alter table public.payments drop constraint if exists payments_credits_range_check;
alter table public.payments add constraint payments_credits_range_check check (credits between 5 and 285) not valid; -- not valid: preserva 1 tentativa antiga recusada (10.000 créditos)
notify pgrst, 'reload schema';
