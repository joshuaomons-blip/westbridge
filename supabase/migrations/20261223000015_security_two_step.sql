-- =====================================================================
-- Security hardening
--  1. Two-step verification enforced by the database for administrators
--  2. Receipt lookups: guesses are limited per shipment inside the database
--  3. Contact / pickup forms: limits enforced inside the database
--  4. hit_rate_limit() only accepts the website's own bucket names
-- The public API key is visible to everyone, so limits that exist only in
-- the website code can be skipped by calling the database API directly.
-- =====================================================================

-- True when the session passed two-step verification, or when the account
-- has no authenticator yet (the website then forces the set-up page).
create or replace function public.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status::text = 'verified'
      );
$$;
revoke execute on function public.mfa_satisfied() from public, anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.administrator_profiles p
    where p.id = auth.uid() and p.is_active
  ) and public.mfa_satisfied();
$$;

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.administrator_profiles p
    join public.administrator_roles r on r.code = p.role_code
    where p.id = auth.uid() and p.is_active and p_permission = any (r.permissions)
  ) and public.mfa_satisfied();
$$;

create or replace function public.my_admin_context()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id, 'email', p.email, 'full_name', p.full_name,
    'role_code', p.role_code, 'role_name', r.name, 'permissions', to_jsonb(r.permissions),
    'two_step', coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
  )
  from public.administrator_profiles p
  join public.administrator_roles r on r.code = p.role_code
  where p.id = auth.uid() and p.is_active and public.mfa_satisfied();
$$;

-- ---------------------------------------------------------------------
-- Rate limiter: known bucket names only ("db:" buckets are internal)
-- ---------------------------------------------------------------------
create or replace function public.hit_rate_limit(p_key text, p_max int, p_window_seconds int)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_hits int;
begin
  if p_key is null
     or p_key !~ '^(tracking|contact|pickup|carQuote|receipt|login|passwordReset|twoStep):[0-9a-f]{40}$'
     or p_max is null or p_max < 1
     or p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    return false;
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits as r (bucket_key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (bucket_key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;

  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;

  return v_hits <= p_max;
end;
$$;

-- ---------------------------------------------------------------------
-- Customer receipt: at most 10 wrong phone codes per shipment per day (UTC)
-- ---------------------------------------------------------------------
create or replace function public.get_customer_receipt(p_tracking_number text, p_phone_last4 text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_num  text := public.normalize_tracking_number(p_tracking_number);
  v_l4   text := regexp_replace(coalesce(p_phone_last4, ''), '\D', '', 'g');
  v_demo boolean;
  v_key  text;
  v_day  timestamptz := date_trunc('day', now(), 'UTC');
  v_hits int;
  s      public.shipments;
begin
  if v_num !~ '^[A-Z0-9]{8,24}$' or v_l4 !~ '^[0-9]{4}$' then
    return null;
  end if;
  select coalesce((value #>> '{}')::boolean, false) into v_demo
    from public.site_settings where key = 'demo_mode';
  select * into s from public.shipments
   where tracking_number = v_num and archived_at is null and is_published
     and (not is_demo or coalesce(v_demo, false));
  if not found then
    return null;
  end if;

  -- Count the attempt first. The row lock makes simultaneous guesses queue up,
  -- so they cannot slip past the limit together.
  v_key := 'db:receipt:' || s.id::text;
  insert into public.rate_limits as r (bucket_key, window_start, hits)
  values (v_key, v_day, 1)
  on conflict (bucket_key, window_start) do update set hits = least(r.hits + 1, 1000)
  returning hits into v_hits;
  if v_hits > 10 then
    return null;
  end if;

  if not (
       right(regexp_replace(coalesce(s.sender_phone, ''), '\D', '', 'g'), 4) = v_l4
    or right(regexp_replace(coalesce(s.recipient_phone, ''), '\D', '', 'g'), 4) = v_l4
  ) then
    return null;
  end if;

  -- Correct code: this attempt does not count towards the limit.
  update public.rate_limits set hits = hits - 1
   where bucket_key = v_key and window_start = v_day;

  return jsonb_build_object(
    'tracking_number', s.tracking_number,
    'internal_ref', s.internal_ref,
    'shipment_type', s.shipment_type,
    'shipment_date', s.shipment_date,
    'estimated_delivery', s.estimated_delivery,
    'service', (select sv.title from public.services sv where sv.id = s.service_id),
    'sender', jsonb_build_object('name', s.sender_name, 'city', s.origin_city, 'country', s.origin_country, 'address', s.origin_address),
    'recipient', jsonb_build_object('name', s.recipient_name, 'city', s.destination_city, 'country', s.destination_country, 'address', s.destination_address),
    'package_description', s.package_description,
    'package_quantity', s.package_quantity,
    'weight_kg', s.weight_kg,
    'route_stops', to_jsonb(coalesce(s.route_stops, '{}'::text[])),
    'vehicle', case when coalesce(s.vehicle_make, s.vehicle_model, s.vehicle_vin) is not null then
                 jsonb_build_object('make', s.vehicle_make, 'model', s.vehicle_model, 'year', s.vehicle_year,
                                    'color', s.vehicle_color, 'vin', s.vehicle_vin) end,
    'amount_paid_usdt', s.amount_paid_usdt
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Contact & pickup forms: 5 per email address and 60 in total per hour
-- ---------------------------------------------------------------------
create or replace function public.tg_inquiries_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_demo then
    return new;
  end if;
  -- One submission at a time, so parallel requests cannot pass the check together.
  perform pg_advisory_xact_lock(hashtext('contact_inquiries_limit'));
  if (select count(*) from public.contact_inquiries
       where created_at > now() - interval '1 hour' and lower(email) = lower(new.email)) >= 5
     or (select count(*) from public.contact_inquiries
          where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many requests, please try again later' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.tg_inquiries_limit() from public, anon, authenticated;
drop trigger if exists limit_submissions on public.contact_inquiries;
create trigger limit_submissions before insert on public.contact_inquiries
  for each row execute function public.tg_inquiries_limit();
