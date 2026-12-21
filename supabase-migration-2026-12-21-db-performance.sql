-- Habitly：資料庫效能調整（2026-12-21）
-- 1. RLS 政策裡的 auth.uid() 改成 (select auth.uid())，讓每次查詢只算一次，而不是每一列算一次。
--    只改條件寫法，政策名稱、角色、適用動作都不變，權限結果完全相同。
-- 2. habitly_post_likes 的「管理自己的讚」原本是 ALL（含 SELECT），跟「登入者可看讚」重疊；
--    拆成 INSERT / UPDATE / DELETE 三條，讀取只由原本的讀取政策負責，結果相同。
-- 3. 替沒有索引的外鍵補索引，刪帳號、刪貼文、查通知時不用整張表掃描。

-- 1. RLS initplan
alter policy "Users can read their checkins" on public.habitly_checkins
  using ((select auth.uid()) = user_id);

alter policy "Users can view their own follows" on public.habitly_follows
  using ((select auth.uid()) = follower_id or (select auth.uid()) = followee_id);

alter policy "Users can update received friend requests" on public.habitly_friend_requests
  using ((select auth.uid()) = recipient_id)
  with check ((select auth.uid()) = recipient_id);

alter policy "Users can view their friend requests" on public.habitly_friend_requests
  using ((select auth.uid()) = sender_id or (select auth.uid()) = recipient_id);

alter policy "Users can read their memberships" on public.habitly_habit_members
  using ((select auth.uid()) = user_id);

alter policy "Users can delete their notifications" on public.habitly_notifications
  using ((select auth.uid()) = user_id);

alter policy "Users can read their notifications" on public.habitly_notifications
  using ((select auth.uid()) = user_id);

alter policy "Authors and post owners can delete comments" on public.habitly_post_comments
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.habitly_posts po
      where po.id = habitly_post_comments.post_id
        and po.user_id = (select auth.uid())
    )
  );

alter policy "Users can comment on visible posts" on public.habitly_post_comments
  with check ((select auth.uid()) = user_id and public.habitly_can_view_post(post_id));

alter policy "Users can read their own comments" on public.habitly_post_comments
  using ((select auth.uid()) = user_id);

alter policy "Users can create their own posts" on public.habitly_posts
  with check ((select auth.uid()) = user_id);

alter policy "Users can delete their own posts" on public.habitly_posts
  using ((select auth.uid()) = user_id);

alter policy "Users can insert their own Habitly profile" on public.habitly_profiles
  with check ((select auth.uid()) = user_id);

alter policy "Users can read their own Habitly profile" on public.habitly_profiles
  using ((select auth.uid()) = user_id);

alter policy "Users can update their own Habitly profile" on public.habitly_profiles
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. habitly_post_likes：把 ALL 政策拆開（先建新的，再移除舊的，同一個交易裡完成）
create policy "Users can add their own post likes" on public.habitly_post_likes
  for insert with check ((select auth.uid()) = user_id);

create policy "Users can update their own post likes" on public.habitly_post_likes
  for update using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can remove their own post likes" on public.habitly_post_likes
  for delete using ((select auth.uid()) = user_id);

drop policy "Users can manage their own post likes" on public.habitly_post_likes;

-- 3. 外鍵索引
create index if not exists habitly_checkins_user_idx
  on public.habitly_checkins (user_id, done_on desc);
create index if not exists habitly_friend_requests_recipient_idx
  on public.habitly_friend_requests (recipient_id);
create index if not exists habitly_habit_groups_owner_idx
  on public.habitly_habit_groups (owner_id);
create index if not exists habitly_notifications_actor_idx
  on public.habitly_notifications (actor_id);
create index if not exists habitly_notifications_post_idx
  on public.habitly_notifications (post_id);
create index if not exists habitly_notifications_comment_idx
  on public.habitly_notifications (comment_id);
create index if not exists habitly_post_comments_user_idx
  on public.habitly_post_comments (user_id);
create index if not exists habitly_post_likes_user_idx
  on public.habitly_post_likes (user_id);
