-- Additive publication consent. Existing reviews remain private.
-- Only the author may request public, anonymous display of their exact comment and rating.
-- Admin moderation is a separate step. Revoking consent or deleting the review removes the public projection.
create table public.review_publication_requests (
 appointment_id uuid primary key references public.appointment_reviews(appointment_id) on delete cascade,
 public_id uuid not null unique default gen_random_uuid(),
 approved boolean not null default false,
 consented_at timestamptz not null default now()
);
alter table public.review_publication_requests enable row level security;
revoke all on public.review_publication_requests from public,anon,authenticated;
grant select,delete on public.review_publication_requests to authenticated;
grant insert(appointment_id) on public.review_publication_requests to authenticated;
grant update(approved) on public.review_publication_requests to authenticated;
grant all on public.review_publication_requests to service_role;
create policy review_publication_read on public.review_publication_requests for select to authenticated
 using((select private.is_admin()) or exists(select 1 from public.appointment_reviews r
 where r.appointment_id=review_publication_requests.appointment_id and r.client_id=(select auth.uid())));
create policy review_publication_request_own on public.review_publication_requests for insert to authenticated
 with check(not approved and exists(select 1 from public.appointment_reviews r
 where r.appointment_id=review_publication_requests.appointment_id and r.client_id=(select auth.uid()) and btrim(r.comment)<>''));
create policy review_publication_withdraw_own on public.review_publication_requests for delete to authenticated
 using(exists(select 1 from public.appointment_reviews r
 where r.appointment_id=review_publication_requests.appointment_id and r.client_id=(select auth.uid())));
create policy review_publication_moderate_admin on public.review_publication_requests for update to authenticated
 using((select private.is_admin())) with check((select private.is_admin()));

-- Only consented and admin-approved content exists in this public projection.
-- No appointment ID, account ID, name, contact information or private review history columns.
create table public.studio_testimonials (
 id uuid primary key references public.review_publication_requests(public_id) on delete cascade,
 rating smallint not null check(rating between 1 and 5),
 quote text not null check(char_length(quote) between 1 and 500),
 published_at timestamptz not null default now()
);
alter table public.studio_testimonials enable row level security;
revoke all on public.studio_testimonials from public,anon,authenticated;
grant select on public.studio_testimonials to anon,authenticated;
grant all on public.studio_testimonials to service_role;
create policy studio_testimonials_read on public.studio_testimonials for select to anon,authenticated using(true);

create function private.sync_review_publication() returns trigger
 language plpgsql security definer set search_path='' as $$
 begin
   if new.approved is distinct from old.approved then
     if new.approved then
       if not private.is_admin() then raise exception 'Acesso restrito' using errcode='42501'; end if;
       insert into public.studio_testimonials(id,rating,quote)
       select new.public_id,r.rating,r.comment from public.appointment_reviews r
       where r.appointment_id=new.appointment_id and pg_catalog.btrim(r.comment)<>'';
       if not found then raise exception 'Comentário indisponível' using errcode='22023'; end if;
     else
       delete from public.studio_testimonials where id=new.public_id;
     end if;
   end if;
   return new;
 end $$;
revoke all on function private.sync_review_publication() from public,anon,authenticated;
create trigger sync_review_publication after update of approved on public.review_publication_requests
 for each row execute function private.sync_review_publication();
