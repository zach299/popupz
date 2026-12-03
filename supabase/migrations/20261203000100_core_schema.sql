-- Signal core schema.
-- Conventions:
--   * Every tenant-owned row carries workspace_id and is protected by RLS.
--   * Money is stored as bigint micros (1/1,000,000 USD) — never floats.
--   * Consent evidence and the usage ledger are append-only.
--   * Secrets live in app_secrets, which API roles can never read.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Identity & workspaces
-- ---------------------------------------------------------------------------

create table public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_key on public.users (lower(email));
create trigger users_touch before update on public.users
  for each row execute function app.touch_updated_at();

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  website_url text,
  logo_url text,
  timezone text not null default 'America/New_York',
  billing_status text not null default 'preview'
    check (billing_status in ('preview', 'trialing', 'active', 'past_due', 'canceled')),
  plan text not null default 'free' check (plan in ('free', 'starter')),
  sms_registration_status text not null default 'not_configured',
  sending_paused boolean not null default false,
  sending_paused_reason text,
  is_demo boolean not null default false,
  limits jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger workspaces_touch before update on public.workspaces
  for each row execute function app.touch_updated_at();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  can_send_campaigns boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'member')),
  token_hash text not null unique,
  invited_by uuid references public.users (id) on delete set null,
  accepted_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Membership helpers. SECURITY DEFINER so they can read workspace_members
-- without recursive RLS evaluation.
create or replace function app.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = app.uid()
  )
$$;

create or replace function app.has_role(ws uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = app.uid() and m.role = any (roles)
  )
$$;

create table public.platform_admins (
  user_id uuid primary key references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Encrypted secrets (integration tokens, provider credentials).
-- Never granted to anon/authenticated. Ciphertext is AES-256-GCM produced by
-- the application with a versioned key (see src/lib/crypto.ts).
create table public.app_secrets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  owner_type text not null check (owner_type in ('integration', 'sms_sender', 'webhook_endpoint')),
  owner_id uuid not null,
  ciphertext text not null,
  key_version int not null default 1,
  created_at timestamptz not null default now(),
  rotated_at timestamptz,
  unique (owner_type, owner_id)
);

-- ---------------------------------------------------------------------------
-- Newsletters: the SMS programs a workspace runs. Popups and signup pages
-- subscribe people to a newsletter; issues (campaigns) are sent to it.
-- ---------------------------------------------------------------------------

create table public.newsletters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  description text,
  -- Disclosed to subscribers at signup, e.g. "Up to 4 msgs/month".
  frequency_label text not null default 'Message frequency varies',
  welcome_message text,
  double_opt_in boolean not null default true,
  confirmation_message text,
  status text not null default 'active' check (status in ('active', 'archived')),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);
create unique index newsletters_default_key on public.newsletters (workspace_id) where is_default;
create trigger newsletters_touch before update on public.newsletters
  for each row execute function app.touch_updated_at();


-- ---------------------------------------------------------------------------
-- Brand, sites, widgets
-- ---------------------------------------------------------------------------

create table public.brand_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces (id) on delete cascade,
  logo_url text,
  colors jsonb not null default '{}'::jsonb,
  typography jsonb not null default '{}'::jsonb,
  style_configuration jsonb not null default '{}'::jsonb,
  company_description text,
  tone text,
  source text not null default 'default' check (source in ('default', 'extracted', 'manual')),
  extraction_report jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger brand_profiles_touch before update on public.brand_profiles
  for each row execute function app.touch_updated_at();

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  domain text not null check (domain ~ '^[a-z0-9.-]+$'),
  public_site_id text not null unique,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'failed')),
  verification_method text check (verification_method in ('snippet', 'dns', 'meta')),
  verification_token text not null,
  verified_at timestamptz,
  last_seen_at timestamptz,
  last_seen_url text,
  allow_subdomains boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, domain)
);

create table public.widgets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  site_id uuid references public.sites (id) on delete set null,
  kind text not null default 'popup' check (kind in ('popup', 'signup_page')),
  newsletter_id uuid,
  name text not null,
  type text not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'paused', 'archived')),
  draft_version_id uuid,
  active_version_id uuid,
  priority int not null default 100,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index widgets_workspace_idx on public.widgets (workspace_id, status);
create index widgets_site_idx on public.widgets (site_id, status);
create trigger widgets_touch before update on public.widgets
  for each row execute function app.touch_updated_at();

create table public.widget_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  widget_id uuid not null references public.widgets (id) on delete cascade,
  version_number int not null,
  schema_version int not null,
  specification_json jsonb not null,
  source text not null default 'manual' check (source in ('ai', 'manual', 'restore', 'template', 'seed')),
  summary text,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  published_by uuid references public.users (id) on delete set null,
  unique (widget_id, version_number)
);
create index widget_versions_widget_idx on public.widget_versions (widget_id, version_number desc);

alter table public.widgets
  add constraint widgets_newsletter_fk foreign key (newsletter_id)
    references public.newsletters (id) on delete set null,
  add constraint widgets_draft_version_fk foreign key (draft_version_id)
    references public.widget_versions (id) on delete set null,
  add constraint widgets_active_version_fk foreign key (active_version_id)
    references public.widget_versions (id) on delete set null;

-- Versions are immutable once written; only publication metadata may be set
-- (exactly once).
create or replace function app.guard_widget_version() returns trigger
language plpgsql
as $$
begin
  if new.specification_json is distinct from old.specification_json
     or new.version_number is distinct from old.version_number
     or new.widget_id is distinct from old.widget_id
     or new.workspace_id is distinct from old.workspace_id then
    raise exception 'widget versions are immutable' using errcode = 'P0001';
  end if;
  if old.published_at is not null and new.published_at is distinct from old.published_at then
    raise exception 'publication timestamp cannot change' using errcode = 'P0001';
  end if;
  return new;
end
$$;
create trigger widget_versions_guard before update on public.widget_versions
  for each row execute function app.guard_widget_version();

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  widget_id uuid not null references public.widgets (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index ai_conversations_widget_idx on public.ai_conversations (widget_id);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  generation_status text not null default 'complete'
    check (generation_status in ('pending', 'complete', 'failed', 'repaired')),
  widget_version_id uuid references public.widget_versions (id) on delete set null,
  token_usage jsonb,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index ai_messages_conversation_idx on public.ai_messages (conversation_id, created_at);

create table public.ai_generations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references public.users (id) on delete set null,
  kind text not null,
  provider text not null,
  model text not null,
  status text not null check (status in ('succeeded', 'repaired', 'failed', 'rejected')),
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_micros bigint not null default 0,
  error text,
  duration_ms int,
  created_at timestamptz not null default now()
);
create index ai_generations_workspace_idx on public.ai_generations (workspace_id, created_at desc);


-- ---------------------------------------------------------------------------
-- Hosted signup pages
-- ---------------------------------------------------------------------------

create table public.signup_pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  widget_id uuid not null unique references public.widgets (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused', 'archived')),
  external_event_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);
create trigger signup_pages_touch before update on public.signup_pages
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Audience, consent, suppression
-- ---------------------------------------------------------------------------

create table public.subscribers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text,
  normalized_email text,
  phone text,
  normalized_phone text,
  phone_country text,
  first_name text,
  last_name text,
  company text,
  job_title text,
  website text,
  country text,
  timezone text,
  email_subscription_status text not null default 'none'
    check (email_subscription_status in ('none', 'subscribed', 'unsubscribed')),

  sms_subscription_status text not null default 'none'
    check (sms_subscription_status in ('none', 'pending', 'subscribed', 'unsubscribed')),
  sms_consent_at timestamptz,
  sms_confirmed_at timestamptz,
  custom_fields jsonb not null default '{}'::jsonb,
  crm_properties jsonb not null default '{}'::jsonb,
  source text not null default 'widget' check (source in ('widget', 'signup_page', 'import', 'api', 'manual', 'seed')),
  first_widget_id uuid references public.widgets (id) on delete set null,
  first_utm_source text,
  first_utm_campaign text,
  last_campaign_sent_at timestamptz,
  last_clicked_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index subscribers_email_key on public.subscribers (workspace_id, normalized_email)
  where normalized_email is not null;
create unique index subscribers_phone_key on public.subscribers (workspace_id, normalized_phone)
  where normalized_phone is not null;
create index subscribers_workspace_created_idx on public.subscribers (workspace_id, created_at desc);
create index subscribers_sms_status_idx on public.subscribers (workspace_id, sms_subscription_status);
create trigger subscribers_touch before update on public.subscribers
  for each row execute function app.touch_updated_at();

-- Per-newsletter SMS subscription state. subscribers.sms_subscription_status
-- is the contact-level rollup (subscribed if any newsletter is subscribed).
create table public.newsletter_subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  newsletter_id uuid not null references public.newsletters (id) on delete cascade,
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  status text not null check (status in ('pending', 'subscribed', 'unsubscribed')),
  consented_at timestamptz,
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  source_widget_id uuid references public.widgets (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (newsletter_id, subscriber_id)
);
create index newsletter_subscriptions_status_idx on public.newsletter_subscriptions (newsletter_id, status);
create trigger newsletter_subscriptions_touch before update on public.newsletter_subscriptions
  for each row execute function app.touch_updated_at();

-- Immutable consent evidence. identifier_hash survives erasure of the
-- subscriber record so evidence and suppression remain provable.
create table public.consent_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  subscriber_id uuid references public.subscribers (id) on delete set null,
  channel text not null check (channel in ('sms', 'email')),
  messaging_program text not null default 'marketing',
  status text not null check (status in ('granted', 'pending_confirmation', 'confirmed', 'revoked', 'declined')),
  method text not null check (method in (
    'web_form', 'signup_page', 'double_opt_in_reply', 'keyword_start', 'keyword_stop',
    'carrier_opt_out', 'admin_unsubscribe', 'subscriber_request', 'import_verified',
    'crm_unsubscribe', 'free_form_opt_out', 'erasure'
  )),
  identifier_hash text not null,
  widget_id uuid,
  widget_version_id uuid,
  signup_page_id uuid,
  evidence_json jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index consent_events_subscriber_idx on public.consent_events (subscriber_id, occurred_at desc);
create index consent_events_identifier_idx on public.consent_events (workspace_id, channel, identifier_hash);
-- Direct updates/deletes are rejected. Referential actions (workspace
-- deletion cascade, subscriber set-null) run at trigger depth > 0 and are
-- allowed.
create trigger consent_events_no_update before update on public.consent_events
  for each row when (pg_trigger_depth() = 0) execute function app.prevent_mutation();
create trigger consent_events_no_delete before delete on public.consent_events
  for each row when (pg_trigger_depth() = 0) execute function app.prevent_mutation();

create table public.suppressions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null check (channel in ('sms', 'email')),
  identifier_hash text not null,
  messaging_program_scope text not null default 'all',
  reason text not null check (reason in (
    'stop_keyword', 'carrier_opt_out', 'admin_unsubscribe', 'subscriber_request',
    'complaint', 'hard_bounce', 'erasure', 'free_form_opt_out', 'crm_unsubscribe', 'invalid_number'
  )),
  source_consent_event_id uuid references public.consent_events (id) on delete set null,
  lifted_at timestamptz,
  lifted_by_consent_event_id uuid references public.consent_events (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index suppressions_active_key on public.suppressions
  (workspace_id, channel, identifier_hash, messaging_program_scope) where lifted_at is null;
create trigger suppressions_touch before update on public.suppressions
  for each row execute function app.touch_updated_at();

create table public.signup_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  subscriber_id uuid references public.subscribers (id) on delete set null,
  widget_id uuid references public.widgets (id) on delete set null,
  widget_version_id uuid references public.widget_versions (id) on delete set null,
  signup_page_id uuid references public.signup_pages (id) on delete set null,
  submission_key text not null,
  step_index int not null default 0,
  is_new_subscriber boolean not null default false,
  email_captured boolean not null default false,
  sms_consent_captured boolean not null default false,
  source_url text,
  referrer text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  occurred_at timestamptz not null default now(),
  unique (workspace_id, submission_key, step_index)
);
create index signup_events_widget_idx on public.signup_events (widget_id, occurred_at desc);
create index signup_events_subscriber_idx on public.signup_events (subscriber_id);
create index signup_events_workspace_idx on public.signup_events (workspace_id, occurred_at desc);

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 64),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table public.subscriber_tags (
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (subscriber_id, tag_id)
);
create index subscriber_tags_tag_idx on public.subscriber_tags (tag_id);

create table public.segments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  description text,
  filter_specification jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger segments_touch before update on public.segments
  for each row execute function app.touch_updated_at();

create table public.contact_imports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  file_name text not null,
  status text not null default 'completed',
  row_count int not null default 0,
  created_count int not null default 0,
  updated_count int not null default 0,
  skipped_count int not null default 0,
  consent_attestation jsonb,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Integrations
-- ---------------------------------------------------------------------------

create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('hubspot', 'salesforce', 'pipedrive', 'attio', 'webhook', 'mock_crm')),
  status text not null default 'disconnected'
    check (status in ('connected', 'error', 'disconnected', 'expired')),
  auth_type text,
  field_mapping jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  provider_account_metadata jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  connected_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider)
);
create trigger integrations_touch before update on public.integrations
  for each row execute function app.touch_updated_at();

create table public.crm_contact_mappings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  integration_id uuid not null references public.integrations (id) on delete cascade,
  external_record_id text,
  external_record_url text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'failed', 'needs_review', 'skipped')),
  last_error text,
  last_synced_at timestamptz,
  unique (integration_id, subscriber_id)
);

create table public.integration_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  integration_id uuid not null references public.integrations (id) on delete cascade,
  subscriber_id uuid references public.subscribers (id) on delete set null,
  operation text not null default 'upsert_contact',
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'retrying', 'needs_review', 'skipped')),
  attempt_count int not null default 0,
  last_error text,
  result jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index integration_sync_jobs_integration_idx on public.integration_sync_jobs (integration_id, created_at desc);
create index integration_sync_jobs_subscriber_idx on public.integration_sync_jobs (subscriber_id, created_at desc);

create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  url text not null,
  description text,
  events text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'paused', 'disabled')),
  secret_prefix text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger webhook_endpoints_touch before update on public.webhook_endpoints
  for each row execute function app.touch_updated_at();

create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  endpoint_id uuid not null references public.webhook_endpoints (id) on delete cascade,
  event_type text not null,
  event_id text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed', 'retrying')),
  attempt_count int not null default 0,
  response_status int,
  last_error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  unique (endpoint_id, event_id)
);
create index webhook_deliveries_endpoint_idx on public.webhook_deliveries (endpoint_id, created_at desc);

-- ---------------------------------------------------------------------------
-- SMS
-- ---------------------------------------------------------------------------

create table public.sms_senders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('twilio', 'mock')),
  mode text not null default 'byo' check (mode in ('byo', 'managed', 'mock')),
  provider_account_reference text,
  messaging_service_id text,
  phone_number text,
  business_name text,
  use_case text,
  registration_status text not null default 'not_configured' check (registration_status in (
    'not_configured', 'setup_incomplete', 'registration_required', 'pending_approval',
    'approved', 'rejected', 'suspended', 'disconnected'
  )),
  sending_status text not null default 'disabled' check (sending_status in ('disabled', 'test_only', 'enabled')),
  status_notes text,
  approved_at timestamptz,
  approved_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index sms_senders_service_key on public.sms_senders (messaging_service_id)
  where messaging_service_id is not null;
create trigger sms_senders_touch before update on public.sms_senders
  for each row execute function app.touch_updated_at();

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  sender_id uuid references public.sms_senders (id) on delete set null,
  name text not null,
  description text,
  newsletter_id uuid references public.newsletters (id) on delete set null,
  type text not null default 'newsletter_issue',
  slug text not null,
  message_body text not null default '',
  audience_specification jsonb not null default '{"type":"all"}'::jsonb,
  link_tracking boolean not null default true,
  utm_defaults jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in (
    'draft', 'scheduled', 'sending', 'completed', 'partially_completed', 'canceled', 'failed'
  )),
  scheduled_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  canceled_at timestamptz,
  estimate jsonb,
  review_flags jsonb not null default '[]'::jsonb,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index campaigns_workspace_idx on public.campaigns (workspace_id, created_at desc);
create index campaigns_due_idx on public.campaigns (status, scheduled_at);
create trigger campaigns_touch before update on public.campaigns
  for each row execute function app.touch_updated_at();

create table public.campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  eligibility_status text not null default 'eligible',
  send_status text not null default 'pending' check (send_status in (
    'pending', 'queued', 'sent', 'delivered', 'failed', 'skipped', 'canceled', 'held_quiet_hours'
  )),
  skip_reason text,
  message_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, subscriber_id)
);
create index campaign_recipients_status_idx on public.campaign_recipients (campaign_id, send_status);
create trigger campaign_recipients_touch before update on public.campaign_recipients
  for each row execute function app.touch_updated_at();

create table public.automations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  newsletter_id uuid references public.newsletters (id) on delete cascade,
  name text not null,
  template text,
  trigger_configuration jsonb not null,
  action_configuration jsonb not null,
  sender_id uuid references public.sms_senders (id) on delete set null,
  status text not null default 'paused' check (status in ('active', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger automations_touch before update on public.automations
  for each row execute function app.touch_updated_at();

create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  automation_id uuid not null references public.automations (id) on delete cascade,
  subscriber_id uuid references public.subscribers (id) on delete cascade,
  trigger_reference text not null,
  status text not null default 'scheduled' check (status in (
    'scheduled', 'running', 'completed', 'skipped', 'canceled', 'failed'
  )),
  step_index int not null default 0,
  skip_reason text,
  scheduled_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (automation_id, subscriber_id, trigger_reference)
);
create index automation_runs_due_idx on public.automation_runs (status, scheduled_at);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  automation_run_id uuid references public.automation_runs (id) on delete set null,
  subscriber_id uuid references public.subscribers (id) on delete set null,
  sender_id uuid references public.sms_senders (id) on delete set null,
  direction text not null check (direction in ('outbound', 'inbound')),
  kind text not null default 'marketing' check (kind in ('marketing', 'transactional', 'confirmation', 'test', 'inbound')),
  from_number text,
  to_number_hash text,
  rendered_body text,
  provider text,
  provider_message_id text,
  idempotency_key text,
  status text not null default 'created' check (status in (
    'created', 'submitting', 'unknown', 'accepted', 'queued', 'sent', 'delivered',
    'undelivered', 'failed', 'received', 'canceled'
  )),
  segment_count int not null default 1,
  encoding text,
  estimated_cost_micros bigint not null default 0,
  reconciled_cost_micros bigint,
  error_code text,
  error_message text,
  submit_attempts int not null default 0,
  sent_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index messages_idempotency_key on public.messages (workspace_id, idempotency_key)
  where idempotency_key is not null;
create unique index messages_provider_id_key on public.messages (provider, provider_message_id)
  where provider_message_id is not null;
create index messages_campaign_idx on public.messages (campaign_id, status);
create index messages_subscriber_idx on public.messages (subscriber_id, created_at desc);
create index messages_workspace_idx on public.messages (workspace_id, created_at desc);
create trigger messages_touch before update on public.messages
  for each row execute function app.touch_updated_at();

alter table public.campaign_recipients
  add constraint campaign_recipients_message_fk foreign key (message_id)
    references public.messages (id) on delete set null;

create table public.message_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  event_type text not null,
  provider_event_reference text not null,
  payload jsonb,
  occurred_at timestamptz not null default now(),
  unique (provider_event_reference)
);
create index message_events_message_idx on public.message_events (message_id, occurred_at);

create table public.tracked_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete cascade,
  automation_id uuid references public.automations (id) on delete cascade,
  recipient_id uuid references public.campaign_recipients (id) on delete cascade,
  subscriber_id uuid references public.subscribers (id) on delete set null,
  redirect_token text not null unique,
  destination_url text not null,
  created_at timestamptz not null default now()
);
create index tracked_links_campaign_idx on public.tracked_links (campaign_id);

create table public.link_clicks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  tracked_link_id uuid not null references public.tracked_links (id) on delete cascade,
  bot_classification text not null default 'human' check (bot_classification in ('human', 'bot', 'scanner', 'unknown')),
  occurred_at timestamptz not null default now()
);
create index link_clicks_link_idx on public.link_clicks (tracked_link_id, occurred_at);

-- ---------------------------------------------------------------------------
-- Analytics events
-- ---------------------------------------------------------------------------

create table public.widget_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  widget_id uuid not null references public.widgets (id) on delete cascade,
  widget_version_id uuid references public.widget_versions (id) on delete set null,
  event_type text not null check (event_type in ('impression', 'dismiss', 'form_start', 'submit', 'step_view')),
  deduplication_key text not null,
  permitted_session_identifier text,
  device text,
  occurred_at timestamptz not null default now(),
  unique (workspace_id, deduplication_key)
);
create index widget_events_widget_idx on public.widget_events (widget_id, event_type, occurred_at);

-- ---------------------------------------------------------------------------
-- Billing & usage
-- ---------------------------------------------------------------------------

create table public.billing_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces (id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  subscription_status text,
  plan text not null default 'free',
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  messaging_balance_micros bigint not null default 0 check (messaging_balance_micros >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger billing_accounts_touch before update on public.billing_accounts
  for each row execute function app.touch_updated_at();

create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

create table public.usage_ledger (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  usage_type text not null check (usage_type in (
    'sms_segment', 'sms_reconciliation', 'ai_generation', 'messaging_credit', 'messaging_debit', 'adjustment'
  )),
  quantity bigint not null default 0,
  amount_micros bigint not null default 0,
  currency text not null default 'usd',
  external_reference text,
  idempotency_key text not null,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key)
);
create index usage_ledger_workspace_idx on public.usage_ledger (workspace_id, usage_type, occurred_at desc);
create trigger usage_ledger_no_update before update on public.usage_ledger
  for each row when (pg_trigger_depth() = 0) execute function app.prevent_mutation();

-- ---------------------------------------------------------------------------
-- Operations: audit log, jobs, rate limits, abuse flags
-- ---------------------------------------------------------------------------

create table public.audit_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  actor_id uuid references public.users (id) on delete set null,
  actor_type text not null default 'user' check (actor_type in ('user', 'system', 'platform_admin', 'provider')),
  action text not null,
  resource_type text not null,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  request_id text,
  occurred_at timestamptz not null default now()
);
create index audit_logs_workspace_idx on public.audit_logs (workspace_id, occurred_at desc);
create trigger audit_logs_no_update before update on public.audit_logs
  for each row when (pg_trigger_depth() = 0) execute function app.prevent_mutation();

create table public.jobs (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'dead', 'canceled')),
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  max_attempts int not null default 8,
  idempotency_key text unique,
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index jobs_ready_idx on public.jobs (run_at) where status = 'queued';
create index jobs_workspace_idx on public.jobs (workspace_id, type, status);

create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);

create table public.abuse_flags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  details jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  reviewed_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
