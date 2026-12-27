alter policy "select own workspace" on public.workspaces using ((select auth.uid()) = user_id);
alter policy "insert own workspace" on public.workspaces with check ((select auth.uid()) = user_id);
alter policy "update own workspace" on public.workspaces using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
