-- Additive only: keep all existing posts, IDs, cover images and old clients working.
alter table public.portfolio_photos
  add column extra_image_paths text[] not null default '{}',
  add column like_count bigint not null default 0;
alter table public.portfolio_photos
  add constraint portfolio_max_extra_images check (cardinality(extra_image_paths) <= 5 and array_position(extra_image_paths,null) is null),
  add constraint portfolio_like_count_nonnegative check (like_count >= 0);

create table public.portfolio_reactions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  photo_id uuid not null references public.portfolio_photos(id) on delete cascade,
  kind text not null check (kind in ('like','save')),
  created_at timestamptz not null default now(),
  primary key(user_id,photo_id,kind)
);
create index portfolio_reactions_photo_idx on public.portfolio_reactions(photo_id);
alter table public.portfolio_reactions enable row level security;
revoke all on public.portfolio_reactions from public,anon,authenticated;
grant select,insert,delete on public.portfolio_reactions to authenticated;
grant select,insert,delete on public.portfolio_reactions to service_role;
create policy portfolio_reactions_own_select on public.portfolio_reactions for select to authenticated using ((select auth.uid())=user_id);
create policy portfolio_reactions_own_insert on public.portfolio_reactions for insert to authenticated with check ((select auth.uid())=user_id);
create policy portfolio_reactions_own_delete on public.portfolio_reactions for delete to authenticated using ((select auth.uid())=user_id);

-- Public counts only; never expose who liked or saved a post.
create function private.portfolio_update_like_count() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    if new.kind='like' then
      update public.portfolio_photos set like_count=like_count+1 where id=new.photo_id;
    end if;
    return new;
  end if;
  if old.kind='like' then
    update public.portfolio_photos set like_count=greatest(like_count-1,0) where id=old.photo_id;
  end if;
  return old;
end
$$;
revoke all on function private.portfolio_update_like_count() from public,anon,authenticated;
create trigger portfolio_like_count_change after insert or delete on public.portfolio_reactions
for each row execute function private.portfolio_update_like_count();
