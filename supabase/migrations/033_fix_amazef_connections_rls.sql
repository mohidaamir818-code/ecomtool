-- Fix Amazef connect blocked by RLS (same class of bug as 026_fix_ebay_oauth_tokens_rls)
-- Safe to re-run in Supabase SQL Editor

alter table public.amazef_connections enable row level security;
alter table public.amazef_connections no force row level security;

drop policy if exists "service role manages amazef connections" on public.amazef_connections;
drop policy if exists "Service role full access on amazef_connections" on public.amazef_connections;

create policy "Service role full access on amazef_connections"
  on public.amazef_connections for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

grant all on table public.amazef_connections to service_role;

-- Security-definer upsert bypasses RLS edge cases during Amazef connect
create or replace function public.upsert_amazef_connection(
  p_user_id uuid,
  p_amazef_email text,
  p_amazef_user_id text default null,
  p_connected boolean default true
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.amazef_connections (
    user_id,
    amazef_email,
    amazef_user_id,
    connected,
    connected_at,
    updated_at
  )
  values (
    p_user_id,
    p_amazef_email,
    p_amazef_user_id,
    coalesce(p_connected, true),
    now(),
    now()
  )
  on conflict (user_id) do update set
    amazef_email = excluded.amazef_email,
    amazef_user_id = excluded.amazef_user_id,
    connected = excluded.connected,
    connected_at = excluded.connected_at,
    updated_at = now();
end;
$$;

revoke all on function public.upsert_amazef_connection(uuid, text, text, boolean) from public;
grant execute on function public.upsert_amazef_connection(uuid, text, text, boolean) to service_role;
