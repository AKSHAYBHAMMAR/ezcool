-- ==============================================================================
-- EZCOOL — Extended Service Types Migration
-- Converts public.bookings.service_type from enum to text to support all 14 service
-- options, diagnosis, and custom descriptions smoothly without enum restriction.
-- ==============================================================================

alter table public.bookings alter column service_type type text using service_type::text;
