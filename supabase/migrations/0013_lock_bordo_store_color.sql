-- 0013_lock_bordo_store_color.sql
-- Padroniza a cor oficial Bordô em todos os restaurantes (cor não é mais editável pelo lojista)

UPDATE public.restaurants
   SET brand_color = '#702C3B',
       updated_at = now()
 WHERE brand_color <> '#702C3B';
