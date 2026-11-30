-- Recepcionista IA: esquema inicial. Multi-negocio: todo lleva business_id.

create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create table businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null,
  info text not null default '',
  whatsapp_phone_number_id text unique,
  -- Horario, servicios, profesionales y reglas de reserva (ver lib/types.ts BusinessConfig)
  config jsonb not null,
  created_at timestamptz not null default now()
);

-- Personal del negocio que entra al panel (para cuando haya login con Supabase Auth).
create table staff (
  user_id uuid not null references auth.users (id) on delete cascade,
  business_id uuid not null references businesses (id) on delete cascade,
  role text not null default 'equipo' check (role in ('dueño', 'equipo')),
  primary key (user_id, business_id)
);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  service_id text not null,
  professional_id text not null,
  date date not null,
  start_time time not null,
  end_time time not null check (end_time > start_time),
  customer_name text not null,
  phone text not null check (phone ~ '^[0-9]{8,15}$'),
  notes text,
  status text not null default 'confirmada' check (status in ('confirmada', 'cancelada')),
  source text not null default 'panel' check (source in ('asistente', 'panel')),
  created_at timestamptz not null default now(),
  -- Un profesional no puede tener dos citas confirmadas que se solapen,
  -- aunque dos personas reserven a la vez.
  constraint appointments_no_overlap exclude using gist (
    business_id with =,
    professional_id with =,
    tsrange(date + start_time, date + end_time) with &&
  ) where (status = 'confirmada')
);
create index appointments_business_date_idx on appointments (business_id, date);
create index appointments_business_phone_idx on appointments (business_id, phone, date);

create table conversations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  phone text not null,
  contact_name text,
  messages jsonb not null default '[]'::jsonb,
  needs_human boolean not null default false,
  handoff_reason text,
  started_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create index conversations_business_phone_idx on conversations (business_id, phone, started_at desc);
create index conversations_needs_human_idx on conversations (business_id, needs_human, last_message_at desc);

create table outbox (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  phone text not null,
  kind text not null check (kind in ('recordatorio', 'respuesta')),
  text text not null,
  ref text,
  status text not null default 'pendiente' check (status in ('pendiente', 'enviado', 'simulado', 'error')),
  error text,
  created_at timestamptz not null default now()
);
create index outbox_business_idx on outbox (business_id, created_at desc);

-- Seguridad (RGPD): RLS en todas las tablas. El servidor usa la service role
-- key (se salta RLS); nunca la expongas en el navegador.
create or replace function is_staff_of(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where user_id = auth.uid() and business_id = target);
$$;

alter table businesses enable row level security;
alter table staff enable row level security;
alter table appointments enable row level security;
alter table conversations enable row level security;
alter table outbox enable row level security;

create policy staff_self on staff for select using (user_id = auth.uid());
create policy business_staff on businesses for select using (is_staff_of(id));
create policy business_staff on appointments for all using (is_staff_of(business_id)) with check (is_staff_of(business_id));
create policy business_staff on conversations for select using (is_staff_of(business_id));
create policy business_staff on outbox for select using (is_staff_of(business_id));
