-- Row-level security.
--
-- The application runs dashboard queries as the `authenticated` role with the
-- user's id in request.jwt.claims (see src/lib/db/index.ts -> asUser()).
-- System work (webhooks, jobs, public widget endpoints) runs as the service
-- connection with explicit workspace scoping in application code.
--
-- `anon` receives no table privileges: public website traffic never talks to
-- PostgREST directly.

-- Enable RLS everywhere in public.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('alter table public.%I force row level security', t.tablename);
  end loop;
end
$$;

-- Tables members can fully manage (subject to app-layer role checks for
-- finer-grained permissions such as campaign sending).
do $$
declare
  t text;
  member_tables text[] := array[
    'brand_profiles', 'newsletters', 'newsletter_subscriptions', 'sites', 'widgets', 'widget_versions', 'ai_conversations', 'ai_messages',
    'signup_pages', 'subscribers', 'suppressions', 'signup_events', 'tags', 'subscriber_tags',
    'segments', 'contact_imports', 'crm_contact_mappings', 'integration_sync_jobs',
    'campaigns', 'campaign_recipients', 'automations', 'automation_runs', 'messages',
    'message_events', 'tracked_links', 'link_clicks', 'widget_events', 'webhook_deliveries'
  ];
begin
  foreach t in array member_tables loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (app.is_member(workspace_id)) with check (app.is_member(workspace_id))',
      t || '_member_all', t
    );
  end loop;
end
$$;

-- Read-only for members; written only by the service connection.
do $$
declare
  t text;
  readonly_tables text[] := array['billing_accounts', 'usage_ledger', 'ai_generations', 'abuse_flags'];
begin
  foreach t in array readonly_tables loop
    execute format('grant select on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (app.is_member(workspace_id))',
      t || '_member_read', t
    );
  end loop;
end
$$;

-- Consent evidence: members may read and append; never update or delete.
grant select, insert on public.consent_events to authenticated;
create policy consent_events_member_read on public.consent_events
  for select to authenticated using (app.is_member(workspace_id));
create policy consent_events_member_insert on public.consent_events
  for insert to authenticated with check (app.is_member(workspace_id));

-- Admin-managed configuration.
do $$
declare
  t text;
  admin_tables text[] := array['integrations', 'sms_senders', 'webhook_endpoints'];
begin
  foreach t in array admin_tables loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (app.is_member(workspace_id))',
      t || '_member_read', t
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (app.has_role(workspace_id, array[''owner'',''admin'']))',
      t || '_admin_insert', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (app.has_role(workspace_id, array[''owner'',''admin''])) with check (app.has_role(workspace_id, array[''owner'',''admin'']))',
      t || '_admin_update', t
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (app.has_role(workspace_id, array[''owner'',''admin'']))',
      t || '_admin_delete', t
    );
  end loop;
end
$$;

-- Workspaces.
grant select, update on public.workspaces to authenticated;
create policy workspaces_member_read on public.workspaces
  for select to authenticated using (app.is_member(id));
create policy workspaces_admin_update on public.workspaces
  for update to authenticated
  using (app.has_role(id, array['owner', 'admin']))
  with check (app.has_role(id, array['owner', 'admin']));

-- Memberships: visible to fellow members; changed only through the service
-- connection after explicit owner/admin checks.
grant select on public.workspace_members to authenticated;
create policy workspace_members_read on public.workspace_members
  for select to authenticated using (app.is_member(workspace_id));

grant select on public.workspace_invitations to authenticated;
create policy workspace_invitations_admin_read on public.workspace_invitations
  for select to authenticated using (app.has_role(workspace_id, array['owner', 'admin']));

-- Users: a user sees themselves and people they share a workspace with.
grant select, update on public.users to authenticated;
create policy users_self_or_colleague_read on public.users
  for select to authenticated using (
    id = app.uid() or exists (
      select 1 from public.workspace_members mine
      join public.workspace_members theirs on theirs.workspace_id = mine.workspace_id
      where mine.user_id = app.uid() and theirs.user_id = users.id
    )
  );
create policy users_self_update on public.users
  for update to authenticated using (id = app.uid()) with check (id = app.uid());

-- Audit log: owners and admins may read; members append their own actions.
grant select, insert on public.audit_logs to authenticated;
create policy audit_logs_admin_read on public.audit_logs
  for select to authenticated using (app.has_role(workspace_id, array['owner', 'admin']));
create policy audit_logs_member_insert on public.audit_logs
  for insert to authenticated with check (app.is_member(workspace_id) and actor_id = app.uid());

-- Identity columns need sequence usage for inserts.
grant usage on all sequences in schema public to authenticated;

-- Deliberately NOT granted to authenticated/anon:
--   app_secrets, jobs, rate_limits, stripe_events, platform_admins

-- The service role (used by Supabase tooling) may access everything.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
