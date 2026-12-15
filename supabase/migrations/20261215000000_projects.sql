-- Festival-Geländeplaner, stage 4: projects, members, invitations, edit lock.
-- Run once in the Supabase SQL editor (or with `supabase db push`). See docs/SUPABASE.md.
--
-- Clients never write tables directly: every change goes through the security-definer functions
-- below, which check membership, role and the edit lock. Row level security restricts reading
-- to project members.

-- ---------------------------------------------------------------------------------------------
-- Tables

create table public.projects (
  id uuid primary key,
  name text not null,
  schema_version int not null,
  version int not null default 1,            -- optimistic concurrency
  data jsonb not null,                       -- the project document
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null
);

create table public.project_members (
  project_id uuid not null references public.projects on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  primary key (project_id, user_id)
);
create index project_members_user_idx on public.project_members (user_id);

create table public.project_invites (
  project_id uuid not null references public.projects on delete cascade,
  email text not null check (email = lower(email)),
  role text not null check (role in ('owner', 'editor', 'viewer')),
  invited_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (project_id, email)
);
create index project_invites_email_idx on public.project_invites (email);

create table public.edit_locks (
  project_id uuid primary key references public.projects on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  heartbeat_at timestamptz not null default now()
);

-- A lock without heartbeat for this long has expired.
create function public.lock_timeout() returns interval
language sql immutable as $$ select interval '2 minutes' $$;

-- ---------------------------------------------------------------------------------------------
-- Membership helpers (security definer: used inside policies without recursion)

create function public.member_role(p_project uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.project_members where project_id = p_project and user_id = auth.uid()
$$;

create function public.is_member(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_members where project_id = p_project and user_id = auth.uid())
$$;

-- ---------------------------------------------------------------------------------------------
-- Row level security: members read, nobody writes directly.

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_invites enable row level security;
alter table public.edit_locks enable row level security;

create policy "members read projects" on public.projects
  for select to authenticated using (public.is_member(id));
create policy "members read members" on public.project_members
  for select to authenticated using (public.is_member(project_id));
create policy "owners read invites" on public.project_invites
  for select to authenticated using (public.member_role(project_id) = 'owner');
create policy "members read locks" on public.edit_locks
  for select to authenticated using (public.is_member(project_id));

revoke all on public.projects, public.project_members, public.project_invites, public.edit_locks from anon, authenticated;
grant select on public.projects, public.project_members, public.project_invites, public.edit_locks to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Projects

-- Projects of the signed-in user with their role and the current lock holder.
create function public.my_projects()
returns table (id uuid, name text, role text, version int, updated_at timestamptz, locked_by text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, m.role, p.version, p.updated_at,
         (select u.email from public.edit_locks l join auth.users u on u.id = l.user_id
           where l.project_id = p.id and l.heartbeat_at > now() - public.lock_timeout())::text
    from public.projects p
    join public.project_members m on m.project_id = p.id and m.user_id = auth.uid()
   order by p.updated_at desc
$$;

create function public.load_project(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  my_role text := public.member_role(p_project);
begin
  if my_role is null then
    return jsonb_build_object('ok', false, 'reason', 'not-found');
  end if;
  select data, version into r from public.projects where id = p_project;
  return jsonb_build_object('ok', true, 'data', r.data, 'version', r.version, 'role', my_role);
end $$;

-- Creates a project; the caller becomes its owner.
create function public.create_project(p_project uuid, p_name text, p_schema int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  if exists (select 1 from public.projects where id = p_project) then
    return jsonb_build_object('ok', false, 'reason', 'exists');
  end if;
  insert into public.projects (id, name, schema_version, data, updated_by)
    values (p_project, p_name, p_schema, p_data, auth.uid());
  insert into public.project_members (project_id, user_id, role) values (p_project, auth.uid(), 'owner');
  return jsonb_build_object('ok', true, 'version', 1);
end $$;

-- Saves the document if the caller may edit, holds a valid lock and knows the current version.
create function public.save_project(p_project uuid, p_name text, p_schema int, p_data jsonb, p_expected int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  new_version int;
begin
  if coalesce(public.member_role(p_project), '') not in ('owner', 'editor') then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  if not exists (
    select 1 from public.edit_locks
     where project_id = p_project and user_id = auth.uid() and heartbeat_at > now() - public.lock_timeout()
  ) then
    return jsonb_build_object('ok', false, 'reason', 'no-lock');
  end if;
  update public.projects
     set name = p_name, schema_version = p_schema, data = p_data, version = version + 1,
         updated_at = now(), updated_by = auth.uid()
   where id = p_project and version = p_expected
  returning version into new_version;
  if new_version is null then
    return jsonb_build_object('ok', false, 'reason', 'conflict');
  end if;
  -- Saving also counts as a sign of life.
  update public.edit_locks set heartbeat_at = now() where project_id = p_project and user_id = auth.uid();
  return jsonb_build_object('ok', true, 'version', new_version);
end $$;

create function public.delete_project(p_project uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role(p_project) is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  delete from public.projects where id = p_project;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Edit lock

create function public.get_lock(p_project uuid)
returns table (user_id uuid, email text, heartbeat_at timestamptz, valid boolean)
language sql stable security definer set search_path = public as $$
  select l.user_id, u.email::text, l.heartbeat_at, l.heartbeat_at > now() - public.lock_timeout()
    from public.edit_locks l join auth.users u on u.id = l.user_id
   where l.project_id = p_project and public.is_member(p_project)
$$;

-- Takes the lock if it is free, expired or already the caller's. The owner may take it over
-- with p_force. Atomic: the conditional upsert decides, then we look at who holds the row.
create function public.acquire_lock(p_project uuid, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  my_role text := public.member_role(p_project);
  holder uuid;
  holder_email text;
  holder_beat timestamptz;
begin
  if coalesce(my_role, '') not in ('owner', 'editor') then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  insert into public.edit_locks as l (project_id, user_id, heartbeat_at)
    values (p_project, auth.uid(), now())
  on conflict (project_id) do update
    set user_id = excluded.user_id, heartbeat_at = excluded.heartbeat_at
    where l.user_id = auth.uid()
       or l.heartbeat_at <= now() - public.lock_timeout()
       or (p_force and my_role = 'owner');
  select l.user_id, l.heartbeat_at into holder, holder_beat from public.edit_locks l where l.project_id = p_project;
  if holder = auth.uid() then
    return jsonb_build_object('ok', true);
  end if;
  select u.email into holder_email from auth.users u where u.id = holder;
  return jsonb_build_object('ok', false, 'reason', 'locked', 'holder', holder_email, 'heartbeat_at', holder_beat);
end $$;

-- Keeps the caller's lock alive; false if someone else holds it now.
create function public.heartbeat_lock(p_project uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.edit_locks set heartbeat_at = now() where project_id = p_project and user_id = auth.uid();
  return found;
end $$;

create function public.release_lock(p_project uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.edit_locks where project_id = p_project and user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------------------------------
-- Members and invitations

create function public.list_members(p_project uuid)
returns table (user_id uuid, email text, role text)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, m.role
    from public.project_members m join auth.users u on u.id = m.user_id
   where m.project_id = p_project and public.is_member(p_project)
   order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, u.email
$$;

-- Adds an existing account right away, otherwise stores an invitation that is claimed when the
-- person signs in with this address. Owner only.
create function public.invite_member(p_project uuid, p_email text, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(trim(p_email));
  uid uuid;
begin
  if public.member_role(p_project) is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  if p_role not in ('owner', 'editor', 'viewer') or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select id into uid from auth.users where lower(email) = e;
  if uid is not null then
    insert into public.project_members (project_id, user_id, role) values (p_project, uid, p_role)
      on conflict (project_id, user_id) do update set role = excluded.role;
    return jsonb_build_object('ok', true, 'result', 'added');
  end if;
  insert into public.project_invites (project_id, email, role, invited_by) values (p_project, e, p_role, auth.uid())
    on conflict (project_id, email) do update set role = excluded.role;
  return jsonb_build_object('ok', true, 'result', 'invited');
end $$;

create function public.list_invites(p_project uuid)
returns table (email text, role text)
language sql stable security definer set search_path = public as $$
  select i.email, i.role from public.project_invites i
   where i.project_id = p_project and public.member_role(p_project) = 'owner'
   order by i.email
$$;

create function public.remove_invite(p_project uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role(p_project) is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  delete from public.project_invites where project_id = p_project and email = lower(trim(p_email));
  return jsonb_build_object('ok', true);
end $$;

-- Changes a role (owner only). A project always keeps at least one owner.
create function public.set_member_role(p_project uuid, p_user uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role(p_project) is distinct from 'owner' then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  if p_role not in ('owner', 'editor', 'viewer') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if p_role <> 'owner' and (select role from public.project_members where project_id = p_project and user_id = p_user) = 'owner'
     and (select count(*) from public.project_members where project_id = p_project and role = 'owner') = 1 then
    return jsonb_build_object('ok', false, 'reason', 'last-owner');
  end if;
  update public.project_members set role = p_role where project_id = p_project and user_id = p_user;
  -- Viewers cannot hold the edit lock.
  if p_role = 'viewer' then
    delete from public.edit_locks where project_id = p_project and user_id = p_user;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Removes a member (owner), or lets members leave a project themselves.
create function public.remove_member(p_project uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.member_role(p_project) is distinct from 'owner' and p_user is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'reason', 'not-allowed');
  end if;
  if (select role from public.project_members where project_id = p_project and user_id = p_user) = 'owner'
     and (select count(*) from public.project_members where project_id = p_project and role = 'owner') = 1 then
    return jsonb_build_object('ok', false, 'reason', 'last-owner');
  end if;
  delete from public.edit_locks where project_id = p_project and user_id = p_user;
  delete from public.project_members where project_id = p_project and user_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

-- Turns open invitations for the caller's address into memberships. Called after sign-in.
create function public.claim_invites() returns int
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(auth.email());
  n int;
begin
  if auth.uid() is null or e is null then
    return 0;
  end if;
  insert into public.project_members (project_id, user_id, role)
    select project_id, auth.uid(), role from public.project_invites where email = e
  on conflict (project_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.project_invites where email = e;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Function permissions: signed-in users only.

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.member_role(uuid), public.is_member(uuid), public.lock_timeout(),
  public.my_projects(), public.load_project(uuid), public.create_project(uuid, text, int, jsonb),
  public.save_project(uuid, text, int, jsonb, int), public.delete_project(uuid),
  public.get_lock(uuid), public.acquire_lock(uuid, boolean), public.heartbeat_lock(uuid), public.release_lock(uuid),
  public.list_members(uuid), public.invite_member(uuid, text, text), public.list_invites(uuid),
  public.remove_invite(uuid, text), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid),
  public.claim_invites()
to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Realtime: viewers follow saves and lock changes of their projects.

alter publication supabase_realtime add table public.projects, public.edit_locks;
