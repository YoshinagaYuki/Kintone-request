-- Rental-owned tracking snapshots. Carrier adapters can be retired without losing copied numbers.
create table public.inventory_shipment_tracking (
 business text not null check (business in ('allmight','tezukuru')),
 management_no text not null check (management_no ~ '^[0-9]{1,20}$'),
 tracking jsonb not null check (jsonb_typeof(tracking)='object'),
 source text not null default 'kintone' check (source in ('kintone','rental')),
 checked_at timestamptz not null,
 primary key (business,management_no)
);
alter table public.inventory_shipment_tracking enable row level security;
revoke all on public.inventory_shipment_tracking from anon,authenticated;
grant select,insert,update on public.inventory_shipment_tracking to service_role;
create function public.save_inventory_shipment_tracking(p_business text,p_management_no text,p_tracking jsonb,p_checked_at timestamptz)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare saved public.inventory_shipment_tracking;
begin
 insert into public.inventory_shipment_tracking(business,management_no,tracking,source,checked_at)
 values(p_business,p_management_no,p_tracking,'kintone',p_checked_at)
 on conflict(business,management_no) do update set tracking=excluded.tracking,checked_at=excluded.checked_at
 where inventory_shipment_tracking.source='kintone' and inventory_shipment_tracking.checked_at<=excluded.checked_at;
 select * into strict saved from public.inventory_shipment_tracking where business=p_business and management_no=p_management_no;
 return jsonb_build_object('tracking',saved.tracking,'source',saved.source,'checked_at',saved.checked_at);
end;$$;
revoke all on function public.save_inventory_shipment_tracking(text,text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.save_inventory_shipment_tracking(text,text,jsonb,timestamptz) to service_role;
