import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useServiceEnabled } from '@/hooks/useServiceKillSwitches';
import { injectTrackingCode } from '@/lib/trackingCode';

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    /** Global platform pixel IDs — read by RestaurantTrackingLoader + trackingEvents */
    _flavorGlobalFbPixelId?: string;
    _flavorGlobalGaId?: string;
    _flavorGlobalGtmId?: string;
  }
}

const SCRIPT_FB = 'tracking-fb-pixel';
const SCRIPT_GA = 'tracking-ga4';
const SCRIPT_GTM = 'tracking-gtm';

/**
 * Mounts globally (once, in App.tsx). Reads admin-configured tracking IDs from
 * platform_settings and injects Meta Pixel / GA4 / GTM scripts. Idempotent.
 *
 * Stores loaded IDs on window._flavorGlobal* so RestaurantTrackingLoader and
 * trackingEvents.ts can fire to BOTH the global AND per-restaurant pixel simultaneously.
 */
export const TrackingPixelsLoader = () => {
  const pixelsEnabled = useServiceEnabled('tracking_pixels');
  const { data } = useQuery({
    queryKey: ['platform-tracking-pixels', pixelsEnabled],
    enabled: pixelsEnabled,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc('get_platform_settings_public');
      if (error) throw error;
      return data as {
        fb_pixel_id: string | null;
        ga_measurement_id: string | null;
        gtm_container_id: string | null;
        fb_tracking_code: string | null;
        google_tracking_code: string | null;
        tracking_enabled: boolean | null;
      } | null;
    },
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (!data) return;
    if (data.tracking_enabled === false) return;

    const removeFbCode = injectTrackingCode('global-facebook', data.fb_tracking_code);
    const removeGoogleCode = injectTrackingCode('global-google', data.google_tracking_code);

    // ===== Facebook Pixel (global) =====
    const fb = data.fb_pixel_id?.trim();
    if (fb && !document.getElementById(SCRIPT_FB)) {
      window._flavorGlobalFbPixelId = fb;
      const s = document.createElement('script');
      s.id = SCRIPT_FB;
      s.innerHTML = `
        !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
        n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
        fbq('init', '${fb}');`;
      document.head.appendChild(s);
    } else if (fb) {
      // Script already injected (HMR / strict-mode double-effect) — just update the ref.
      window._flavorGlobalFbPixelId = fb;
    }

    // ===== Google Analytics 4 (global) =====
    const ga = data.ga_measurement_id?.trim();
    if (ga && !document.getElementById(SCRIPT_GA)) {
      window._flavorGlobalGaId = ga;
      const loader = document.createElement('script');
      loader.id = SCRIPT_GA;
      loader.async = true;
      loader.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga)}`;
      document.head.appendChild(loader);
      const inline = document.createElement('script');
      inline.innerHTML = `
        window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        window.gtag = window.gtag || gtag;
        gtag('js', new Date());
        gtag('config', '${ga}');`;
      document.head.appendChild(inline);
    } else if (ga) {
      window._flavorGlobalGaId = ga;
    }

    // ===== Google Tag Manager (global) =====
    const gtm = data.gtm_container_id?.trim();
    if (gtm && !document.getElementById(SCRIPT_GTM)) {
      window._flavorGlobalGtmId = gtm;
      const s = document.createElement('script');
      s.id = SCRIPT_GTM;
      s.innerHTML = `
        (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
        new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
        j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
        'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
        })(window,document,'script','dataLayer','${gtm}');`;
      document.head.appendChild(s);
    } else if (gtm) {
      window._flavorGlobalGtmId = gtm;
    }
    return () => {
      removeFbCode();
      removeGoogleCode();
    };
  }, [data]);

  return null;
};
