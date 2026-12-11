-- Row level security is applied by the Alembic baseline migration (backend/alembic/versions/0001_baseline.py),
-- so there is nothing to run by hand. This file only verifies the result.
-- Run in the Supabase SQL editor after `alembic upgrade head`: every row should show rowsecurity = true.

select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
