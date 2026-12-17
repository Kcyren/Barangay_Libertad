-- 0900: Give the server (service_role) access to the app's tables.
--
-- Newer Supabase projects no longer grant table access to the API roles
-- automatically. Without this the Express server gets
-- "permission denied for table ..." (shown in the app as "Database error.").
--
-- Only service_role is granted. The browser never queries tables directly;
-- it goes through the Express API. anon/authenticated stay without table
-- access, and row-level security remains on as a second layer.

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Tables, sequences and functions created later get the same access.
alter default privileges in schema public grant all privileges on tables to service_role;
alter default privileges in schema public grant all privileges on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
