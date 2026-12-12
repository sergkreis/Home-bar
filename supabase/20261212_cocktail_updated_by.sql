-- Existing installations of schema.sql. Keep recipes when their editor leaves.
begin;
set local lock_timeout = '5s';
lock table public.cocktail_records in access exclusive mode;

-- Refuse schema drift rather than dropping an unrelated or renamed constraint.
do $$
begin
  if exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.cocktail_records'::regclass
      and (c.conname = 'cocktail_records_updated_by_fkey'
           or (c.contype = 'f' and 'updated_by' = any (
             select attname from pg_attribute where attrelid = c.conrelid and attnum = any(c.conkey)
           )))
      and not (
        c.conname = 'cocktail_records_updated_by_fkey' and c.contype = 'f'
        and c.confrelid = 'auth.users'::regclass
        and c.conkey = array[(select attnum from pg_attribute where attrelid = c.conrelid and attname = 'updated_by')]
        and c.confkey = array[(select attnum from pg_attribute where attrelid = c.confrelid and attname = 'id')]
      )
  ) then
    raise exception 'Unexpected cocktail_records editor constraint; review schema before migrating';
  end if;
end $$;

alter table public.cocktail_records
  drop constraint if exists cocktail_records_updated_by_fkey,
  add constraint cocktail_records_updated_by_fkey
    foreign key (updated_by) references auth.users(id) on delete set null;
commit;
