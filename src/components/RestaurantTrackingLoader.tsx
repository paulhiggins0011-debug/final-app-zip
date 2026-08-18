import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { trackPageView } from '@/lib/trackingEvents';
import { injectTrackingCode } from '@/lib/trackingCode';

/**
 * Loads a restaurant's own Facebook Pixel + GA4 + GTM when a customer visits a
 * public page (menu / review / spin / preorder).
 *
 * Runs alongside the global TrackingPixelsLoader. Key rules to avoid conflicts:
 *
 *  FB Pixel  — `fbq('init', restaurantId)` is only called when the restaurant's
 *              pixel ID differs from the global one.  Events are fired to BOTH
 *              via trackingEvents.ts (which reads window._flavorGlobalFbPixelId).
 *
 *  GA4       — If window.gtag already exists (global loader ran first) we skip
 *              loading a second gtag.js and only call gtag('config', restaurantId).
 *              This keeps a single gtag runtime with two configs.
 *
 *  GTM       — If the restaurant's GTM container is the same as the global one,
 *              we skip injecting it again to prevent duplicate dataLayer pushes.
 */
export const RestaurantTrackingLoader = ({ restaurantId, fireOnMount = true }: { restaurantId?: string | null; fireOnMount?: boolean }) => {
  const { data } = useQuery({
    queryKey: ['restaurant-tracking-pixels', restaurantId],
    enabled: !!restaurantId,
    queryFn: async () => {
      const { data } = await (supabase as any).from('restaurants_public')
        .select('fb_pixel_id, ga_measurement_id, gtm_container_id, fb_tracking_code, google_tracking_code, tracking_active')
        .eq('id', restaurantId!).maybeSingle();
      return data as {
        fb_pixel_id: string | null;
        ga_measurement_id: string | null;
        gtm_container_id: string | null;
        fb_tracking_code: string | null;
        google_tracking_code: string | null;
        tracking_active: boolean | null;
      } | null;
    },
    staleTime: 10 * 60 * 1000,
  });

  useEffect(() => {
    if (!data || !restaurantId) return;
    if (data.tracking_active === false) return;

    const removeFbCode = injectTrackingCode(`restaurant-${restaurantId}-facebook`, data.fb_tracking_code);
    const removeGoogleCode = injectTrackingCode(`restaurant-${restaurantId}-google`, data.google_tracking_code);

    const fbId  = data.fb_pixel_id?.trim();
    const gaId  = data.ga_measurement_id?.trim();
    const gtmId = data.gtm_container_id?.trim();

    const FB_TAG  = `tracking-r-fb-${restaurantId}`;
    const GA_TAG  = `tracking-r-ga-${restaurantId}`;
    const GTM_TAG = `tracking-r-gtm-${restaurantId}`;

    // ===== Facebook Pixel (per-restaurant) =====
    // Only call fbq('init') for the restaurant's pixel if it's a DIFFERENT ID from
    // the global one.  If they're the same, the global loader already initialised it —
    // calling init twice on the same ID would count events twice.
    if (fbId && !document.getElementById(FB_TAG)) {
      const globalFbId = window._flavorGlobalFbPixelId;
      const s = document.createElement('script');
      s.id = FB_TAG;

       if (globalFbId && globalFbId === fbId) {
        // Same pixel as global — skip re-init, just mark as loaded so we don't retry.
        s.innerHTML = `/* FB pixel ${fbId} already initialised by global loader */`;
       } else if (window.fbq) {
         // The shared Facebook runtime is already present. Initialise the
         // restaurant pixel explicitly; the loader IIFE would return early
         // when fbq exists and would otherwise leave this ID uninitialised.
         s.innerHTML = `fbq('init', '${fbId}');`;
      } else {
         // No Facebook runtime yet — bootstrap it and initialise this pixel.
        s.innerHTML = `
          !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
          n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
          n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
          t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
          fbq('init', '${fbId}');
        `;
      }
      document.head.appendChild(s);
    }

    // ===== GA4 (per-restaurant) =====
    // If window.gtag already exists (global GA4 loaded gtag.js), skip loading a
    // second copy of the library — just register the new measurement ID via gtag('config').
    // If global GA4 is not active, load a fresh gtag.js for the restaurant.
    if (gaId && !document.getElementById(GA_TAG)) {
      const marker = document.createElement('script');
      marker.id = GA_TAG; // marker so we don't repeat this block

      if (window.gtag) {
        // Global gtag runtime is present — add restaurant config to the same instance.
        marker.innerHTML = `gtag('config', '${gaId}');`;
      } else {
        // No global GA4 — bootstrap gtag.js from scratch for this restaurant.
        const loader = document.createElement('script');
        loader.async = true;
        loader.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
        document.head.appendChild(loader);
        marker.innerHTML = `
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          window.gtag = window.gtag || gtag;
          gtag('js', new Date());
          gtag('config', '${gaId}');
        `;
      }
      document.head.appendChild(marker);
    }

    // ===== GTM (per-restaurant) =====
    // Skip if the restaurant's GTM container is the same as the global one — two
    // instances of the same container on one page means every event fires twice.
    if (gtmId && !document.getElementById(GTM_TAG)) {
      const globalGtmId = window._flavorGlobalGtmId;
      const s = document.createElement('script');
      s.id = GTM_TAG;

      if (globalGtmId && globalGtmId === gtmId) {
        s.innerHTML = `/* GTM ${gtmId} already loaded by global loader */`;
      } else {
        s.innerHTML = `
          (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer','${gtmId}');
        `;
      }
      document.head.appendChild(s);
    }

    if (fireOnMount) {
      // Wait a tick so scripts attach before firing.
      setTimeout(() => trackPageView(fbId || null, gaId || null, restaurantId), 800);
    }
    return () => {
      removeFbCode();
      removeGoogleCode();
    };
  }, [data, restaurantId, fireOnMount]);

  return null;
};
