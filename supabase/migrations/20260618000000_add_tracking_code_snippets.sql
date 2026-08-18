-- Allow the super admin to provide complete Meta/Google snippets in addition
-- to IDs. These snippets are intentionally public because they must run in
-- customer-facing page heads.
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS fb_tracking_code text,
  ADD COLUMN IF NOT EXISTS google_tracking_code text;

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS fb_tracking_code text,
  ADD COLUMN IF NOT EXISTS google_tracking_code text;

-- Keep the existing safe public view and append the two non-sensitive snippets.
-- CREATE OR REPLACE can append view columns without changing existing columns.
CREATE OR REPLACE VIEW public.restaurants_public AS
SELECT
  id, name, slug, primary_color, logo_url, banner_url, tagline, custom_domain,
  fb_pixel_id, ga_measurement_id, gtm_container_id,
  is_approved, is_suspended, address, latitude, longitude, phone,
  weather_suggestions_enabled, weather_cache, weather_cached_at,
  weather_tagline_cold_bn, weather_tagline_cold_en,
  weather_tagline_hot_bn, weather_tagline_hot_en,
  weather_tagline_rainy_bn, weather_tagline_rainy_en,
  google_place_id, google_review_threshold, google_review_required_for_gift,
  preorder_enabled, preorder_lead_minutes,
  reservation_enabled, reservation_advance_amount, reservation_min_lead_hours,
  spin_enabled, spin_win_rate, spin_auto_verify,
  tier, tier_expires_at, tier_features_enabled, billing_mode,
  tracking_active,
  fb_tracking_code, google_tracking_code
FROM public.restaurants;

GRANT SELECT ON public.restaurants_public TO anon, authenticated;

-- The global loader reads through the public settings RPC, which strips only
-- secret credentials and therefore safely returns these public snippets.