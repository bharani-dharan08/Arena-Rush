-- ARENA RUSH PostgreSQL Row-Level Security (RLS) & Public Leaderboard View
-- Apply on direct-client PostgreSQL / Supabase deployments.
-- Note: In Cloud SQL with Express server-side middleware, application-level
-- Firebase ID token verification enforces ownership and blocks all client-side
-- stat/XP/rating tampering; this migration enforces equivalent DB-level RLS.

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_progression ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cosmetics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

-- Public leaderboard view exposing only non-sensitive public fields
CREATE OR REPLACE VIEW public.public_leaderboard AS
SELECT
  p.username,
  p.display_name,
  p.selected_fighter,
  r.rating,
  r.season,
  s.wins,
  s.losses,
  s.draws,
  s.total_knockouts,
  s.best_streak,
  pr.level
FROM public.player_ratings r
JOIN public.profiles p ON p.id = r.user_id
JOIN public.player_stats s ON s.user_id = p.id
JOIN public.player_progression pr ON pr.user_id = p.id;

-- Profiles: public fields readable; only owner may update non-privileged fields
DROP POLICY IF EXISTS profiles_read_public ON public.profiles;
CREATE POLICY profiles_read_public ON public.profiles
  FOR SELECT USING (true);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (current_setting('app.current_uid', true) = uid)
  WITH CHECK (current_setting('app.current_uid', true) = uid);

-- Stats, Progression, Ratings, Achievements: read-only for clients; mutations restricted to server role
DROP POLICY IF EXISTS stats_read_own ON public.player_stats;
CREATE POLICY stats_read_own ON public.player_stats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = player_stats.user_id
        AND p.uid = current_setting('app.current_uid', true)
    )
  );

DROP POLICY IF EXISTS progression_read_own ON public.player_progression;
CREATE POLICY progression_read_own ON public.player_progression
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = player_progression.user_id
        AND p.uid = current_setting('app.current_uid', true)
    )
  );

DROP POLICY IF EXISTS ratings_read_public ON public.player_ratings;
CREATE POLICY ratings_read_public ON public.player_ratings
  FOR SELECT USING (true);

DROP POLICY IF EXISTS cosmetics_read_public ON public.cosmetics;
CREATE POLICY cosmetics_read_public ON public.cosmetics
  FOR SELECT USING (is_available = true);

DROP POLICY IF EXISTS inventory_read_own ON public.player_inventory;
CREATE POLICY inventory_read_own ON public.player_inventory
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = player_inventory.user_id
        AND p.uid = current_setting('app.current_uid', true)
    )
  );

-- Match participants can read only their own matches
DROP POLICY IF EXISTS match_players_read_participant ON public.match_players;
CREATE POLICY match_players_read_participant ON public.match_players
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = match_players.user_id
        AND p.uid = current_setting('app.current_uid', true)
    )
  );

DROP POLICY IF EXISTS match_records_read_participant ON public.match_records;
CREATE POLICY match_records_read_participant ON public.match_records
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.match_players mp
      JOIN public.profiles p ON p.id = mp.user_id
      WHERE mp.match_id = match_records.id
        AND p.uid = current_setting('app.current_uid', true)
    )
  );

-- Friendships: readable/manageable only by requester or addressee
DROP POLICY IF EXISTS friendships_participant_access ON public.friendships;
CREATE POLICY friendships_participant_access ON public.friendships
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE (p.id = friendships.requester_id OR p.id = friendships.addressee_id)
        AND p.uid = current_setting('app.current_uid', true)
    )
  );
