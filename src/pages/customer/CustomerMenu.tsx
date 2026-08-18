import { lazyWithRetry } from '@/lib/lazyWithRetry';
import { menuThumb } from '@/lib/imageUrl';
import { useState, useMemo, useEffect, memo, Suspense } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRealtimeChannel } from '@/hooks/useRealtimeChannel';
import { purgeEdgeMenuCache } from '@/lib/edgeCache';
import { useTranslation } from 'react-i18next';
import { Search, ShoppingCart, Plus, Minus, Flame, BellRing, Sparkles, X, Clock, ShoppingBag, Utensils, Calendar, Zap, Package } from 'lucide-react';
import { ShareButton } from '@/components/ShareButton';
import { LanguageToggle } from '@/components/LanguageToggle';

// Lazy-load heavy non-critical components → smaller initial JS chunk, faster first paint.
const CustomerHistorySheet = lazyWithRetry(() => import('@/components/CustomerHistorySheet').then(m => ({ default: m.CustomerHistorySheet })));
const ReviewModal = lazyWithRetry(() => import('@/components/ReviewModal').then(m => ({ default: m.ReviewModal })));
const SurveyModal = lazyWithRetry(() => import('@/components/customer/SurveyModal').then(m => ({ default: m.SurveyModal })));
const OrderTypeModal = lazyWithRetry(() => import('@/components/customer/OrderTypeModal').then(m => ({ default: m.OrderTypeModal })));
const PromoStack = lazyWithRetry(() => import('@/components/customer/PromoStack').then(m => ({ default: m.PromoStack })));
const AdsCarousel = lazyWithRetry(() => import('@/components/customer/AdsCarousel').then(m => ({ default: m.AdsCarousel })));
const CustomizeItemModal = lazyWithRetry(() => import('@/components/customer/CustomizeItemModal').then(m => ({ default: m.CustomizeItemModal })));
const MusicVibeVote = lazyWithRetry(() => import('@/components/customer/MusicVibeVote').then(m => ({ default: m.MusicVibeVote })));
const RestaurantTrackingLoader = lazyWithRetry(() => import('@/components/RestaurantTrackingLoader').then(m => ({ default: m.RestaurantTrackingLoader })));
const OnlineRestaurantPromos = lazyWithRetry(() => import('@/components/online/OnlineRestaurantPromos'));
import { useBestSellers } from '@/hooks/useRecommendations';

import { useCustomerProfile } from '@/hooks/useCustomerProfile';
import { useLoyaltyWallet } from '@/hooks/useLoyaltyWallet';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { useCustomerCart, CustomerMenuItem } from '@/lib/customerCart';
import { getRestaurantCustomerMemory } from '@/lib/customerMemory';
import { useActivePlatformAds } from '@/hooks/usePlatformAds';
import { toast } from '@/hooks/use-toast';
import { useHappyHour, applyHappyHour } from '@/hooks/useHappyHour';
import { useActiveFlashSale } from '@/hooks/useFlashSales';
import { useActiveCombos } from '@/hooks/useCombos';
import { MealPeriodChips } from '@/components/customer/MealPeriodChips';
import { itemMatchesPeriod, getCurrentMealPeriod, type MealPeriod } from '@/hooks/useMealPeriod';
import { matchesWeather } from '@/hooks/useRestaurantWeather';
import { recordCustomerLocationPing } from '@/lib/locationPing';
import { imgCard, imgBanner, imgThumb, imgBlur } from '@/lib/imageTransform';
import { InstallAppBanner } from '@/components/customer/InstallAppBanner';
import { trackAddToCart, trackViewContent } from '@/lib/trackingEvents';
import { resetBodyInteractivity } from '@/lib/bodyStyleReset';
import { IfFeature } from '@/components/IfFeature';

// MemberBanner moved into <PromoStack /> for single-banner UX.


const hexToRgb = (hex: string) => {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return m ? `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}` : '214, 36, 110';
};

const CustomerMenu = () => {
  const { t } = useTranslation();
  const { slug, tableNum } = useParams<{ slug: string; tableNum: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [activeCategory, setActiveCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState<MealPeriod | 'auto' | 'all'>('auto');
  const [weatherHighlight, setWeatherHighlight] = useState<'rainy' | 'hot' | 'cold' | null>(null);
  const [favoritesHighlight, setFavoritesHighlight] = useState<string[] | null>(null);
  const [upsellItem, setUpsellItem] = useState<(CustomerMenuItem & { _originalPrice?: number; _discountPercent?: number }) | null>(null);
  const [customizeItem, setCustomizeItem] = useState<CustomerMenuItem | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [surveyOrderId, setSurveyOrderId] = useState<string | null>(null);
  const [welcomeShown, setWelcomeShown] = useState(false);
  const { items: cartItems, addItem, updateQuantity, getItemCount, setContext, orderType, setOrderType } = useCustomerCart();
  const { data: ads = [] } = useActivePlatformAds();

  // Order-type: table QR scans auto-assume dine-in (non-blocking).
  // Manual switch via chip → opens modal opt-in only.
  const orderTypeStorageKey = slug && tableNum ? `flavor_order_type_${slug}_${tableNum}` : null;
  const [orderTypeModalOpen, setOrderTypeModalOpen] = useState(false);
  useEffect(() => {
    if (!orderTypeStorageKey) return;
    const saved = localStorage.getItem(orderTypeStorageKey);
    if (saved === 'dine_in' || saved === 'takeaway') {
      setOrderType(saved);
    } else if (tableNum) {
      // Auto dine-in for table QR scans — write once, no modal, no fetch
      setOrderType('dine_in');
      try { localStorage.setItem(orderTypeStorageKey, 'dine_in'); } catch { /* ignore */ }
    }
  }, [orderTypeStorageKey, tableNum, setOrderType]);
  const handleChooseOrderType = (type: 'dine_in' | 'takeaway') => {
    setOrderType(type);
    if (orderTypeStorageKey) {
      try { localStorage.setItem(orderTypeStorageKey, type); } catch { /* ignore */ }
    }
    setOrderTypeModalOpen(false);
  };

  // ===== CRITICAL query (blocks first paint): only fields needed for header + brand + gating =====
  const { data: restaurantCore, isLoading: restaurantLoading, isError: restaurantError, refetch: refetchRestaurant } = useQuery({
    queryKey: ['public-restaurant-core', slug],
    enabled: !!slug,
    staleTime: 15 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    refetchOnMount: false,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from('restaurants_public')
        .select('id, name, slug, primary_color, logo_url, banner_url, tagline, is_approved, is_suspended')
        .eq('slug', slug!).maybeSingle();
      if (error) throw error;
      return data as any;
    },
  });

  // ===== DEFERRED query (after first paint): weather, google review, address, etc. =====
  const { data: restaurantExtra } = useQuery({
    queryKey: ['public-restaurant-extra', restaurantCore?.id],
    enabled: !!restaurantCore?.id,
    staleTime: 15 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    refetchOnMount: false,
    queryFn: async () => {
      const { data } = await (supabase as any).from('restaurants_public')
        .select('id, address, latitude, longitude, weather_suggestions_enabled, weather_cache, weather_cached_at, weather_tagline_cold_bn, weather_tagline_cold_en, weather_tagline_hot_bn, weather_tagline_hot_en, weather_tagline_rainy_bn, weather_tagline_rainy_en, google_place_id, google_review_threshold, google_review_required_for_gift, fb_pixel_id, ga_measurement_id, phone, vat_number')
        .eq('id', restaurantCore!.id).maybeSingle();
      return data as any;
    },
  });

  // Merge for downstream consumers (priority: extra > core for shared keys)
  const restaurant = useMemo(() => {
    if (!restaurantCore) return null;
    return { ...restaurantCore, ...(restaurantExtra || {}) };
  }, [restaurantCore, restaurantExtra]);

  const { data: menu = [] } = useQuery({
    queryKey: ['public-menu', restaurantCore?.id],
    enabled: !!restaurantCore,
    staleTime: 60_000,
    gcTime: 10 * 60 * 1000,
    refetchOnMount: false,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 + Math.random() * 5_000 : false),
    refetchOnWindowFocus: true,
    queryFn: async () => {
      // Edge-cached endpoint (Deno Deploy global edge + 60s in-memory cache + SWR headers).
      // Falls back to direct Supabase query on any failure so the menu always renders.
      try {
        const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/menu-cached?restaurant_id=${restaurantCore!.id}`;
        const res = await fetch(url, {
          headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string },
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.items) return json.items as CustomerMenuItem[];
        }
      } catch { /* fall through to direct query */ }

      const { data, error } = await supabase.from('menu_items')
        .select('id, restaurant_id, name, name_bn, description, price, category, image, is_available, is_hot_deal, meal_periods, weather_tags, created_at')
        .eq('restaurant_id', restaurantCore!.id).eq('is_available', true);
      if (error) throw error;
      return data as CustomerMenuItem[];
    },
  });

  // Realtime: refresh menu instantly when owner edits any item (image, price, availability, etc.)
  const qc = useQueryClient();
  useRealtimeChannel({
    name: `public-menu-${restaurantCore?.id ?? 'none'}`,
    enabled: !!restaurantCore?.id,
    subscriptions: [{
      event: '*',
      table: 'menu_items',
      filter: `restaurant_id=eq.${restaurantCore?.id}`,
      callback: () => {
        purgeEdgeMenuCache(restaurantCore!.id);
        qc.invalidateQueries({ queryKey: ['public-menu', restaurantCore!.id] });
      },
    }],
  });



  const { data: happyHour } = useHappyHour(restaurantCore?.id);
  const { data: flashSale } = useActiveFlashSale(restaurantCore?.id);
  const { data: activeCombos = [] } = useActiveCombos(restaurantCore?.id);

  // Items that have customize options (parallel with menu — fetched by restaurant_id, not item ids)
  const { data: itemsWithAddons = new Set<string>() } = useQuery({
    queryKey: ['menu-items-with-addons-by-restaurant', restaurantCore?.id],
    enabled: !!restaurantCore?.id,
    staleTime: 10 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    refetchOnMount: false,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from('menu_item_addon_groups')
        .select('menu_item_id, menu_items!inner(restaurant_id)')
        .eq('menu_items.restaurant_id', restaurantCore!.id);
      return new Set((data || []).map((r: any) => r.menu_item_id));
    },
  });

  useEffect(() => {
    if (restaurant && tableNum) setContext(restaurant.id, restaurant.slug, Number(tableNum));
  }, [restaurant?.id, restaurant?.slug, tableNum, setContext]);

  // Hot-zone: silently ping device location once per 24h per restaurant — DEFERRED to idle so it doesn't block first paint.
  useEffect(() => {
    if (!restaurantCore?.id) return;
    const id = restaurantCore.id;
    const fire = () => recordCustomerLocationPing({ restaurantId: id, source: 'menu' });
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      const handle = w.requestIdleCallback(fire, { timeout: 3000 });
      return () => w.cancelIdleCallback?.(handle);
    }
    const t = setTimeout(fire, 1500);
    return () => clearTimeout(t);
  }, [restaurantCore?.id]);

  // Recognise customer (device-based, with optional phone)
  const { profile } = useCustomerProfile(restaurant?.id);
  const { data: bestIds = [] } = useBestSellers(restaurant?.id, 8);
  const bestSellerIds = useMemo(() => new Set(bestIds.map((b: any) => b.id)), [bestIds]);
  const { session: loyaltySession } = useLoyaltyWallet();
  const rememberedMemory = useMemo(() => getRestaurantCustomerMemory(restaurant?.id), [restaurant?.id, profile?.visit_count]);
  const lastRememberedOrder = rememberedMemory?.orders?.[0] || null;

  // Welcome-back toast for returning customers (once per session)
  useEffect(() => {
    if (!welcomeShown && restaurant && (profile?.is_returning || rememberedMemory?.orders?.length)) {
      const name = rememberedMemory?.customerName || profile?.name;
      const greeting = name ? `${t('customer.welcome')} ${name}!` : t('customer.welcomeBack');
      toast({
        title: `👋 ${greeting}`,
        description: lastRememberedOrder
          ? `${t('customer.lastTimeYouHad')}: ${lastRememberedOrder.items[0]?.name || 'order'}`
          : restaurant.name,
      });
      setWelcomeShown(true);
    }
  }, [profile, restaurant, welcomeShown, rememberedMemory, lastRememberedOrder, t]);

  // Mount-time cleanup: any leftover dialog state from previous route (e.g. after
  // returning from CustomerReview where invoice/spin dialogs were open) gets
  // hard-reset, and stale body inline styles from Radix portals are cleared.
  // Symptom this fixes: "scroll works but no buttons clickable after order".
  useEffect(() => {
    setHistoryOpen(false);
    setReviewOrderId(null);
    setSurveyOrderId(null);
    setUpsellItem(null);
    setCustomizeItem(null);
    setOrderTypeModalOpen(false);
    // Clear stuck body styles + orphan Radix overlays
    resetBodyInteractivity();
    // Run again after a frame in case a portal is mid-unmount
    const t = window.setTimeout(resetBodyInteractivity, 200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-open history sheet if ?history=1 (e.g. after spin claim submission).
  // Consume the query param so refresh / back doesn't re-trigger.
  useEffect(() => {
    if (searchParams.get('history') === '1' && restaurant) {
      setHistoryOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('history');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, restaurant, setSearchParams]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(menu.map((m) => m.category)))], [menu]);
  const hotDeals = menu.filter((m) => m.is_hot_deal);
  const effectivePeriod: MealPeriod | 'all' = periodFilter === 'auto' ? getCurrentMealPeriod() : periodFilter;
  const filtered = menu.filter((m) => {
    const c = activeCategory === 'All' || m.category === activeCategory;
    const s = m.name.toLowerCase().includes(searchQuery.toLowerCase());
    const p = effectivePeriod === 'all' ? true : itemMatchesPeriod(m as any, effectivePeriod);
    const w = !weatherHighlight ? true : matchesWeather(m as any, weatherHighlight);
    const f = !favoritesHighlight ? true : favoritesHighlight.includes(m.name);
    return c && s && p && w && f;
  });

  const itemCount = getItemCount();
  // Total quantity for an item across all cart lines (plain + customized)
  const getQty = (id: string) => cartItems.filter((i) => i.id === id).reduce((s, i) => s + i.quantity, 0);
  // Find the plain (no addons, no note) cart line for +/- controls
  const plainLineId = (id: string) =>
    cartItems.find((i) => i.id === id && i.addons.length === 0 && !i.note)?.cart_line_id;

  // Apply happy hour discount to item before adding to cart
  const flashApplies = (item: CustomerMenuItem) => {
    if (!flashSale) return false;
    if (flashSale.scope === 'all') return true;
    return (flashSale.selected_item_ids || []).includes(item.id);
  };
  const priceFor = (item: CustomerMenuItem) => {
    let p = applyHappyHour(Number(item.price), happyHour);
    if (flashApplies(item)) p = p * (1 - Number(flashSale!.discount_percent) / 100);
    return Math.round(p * 100) / 100;
  };

  // Smart upsell — prefer owner-configured upsell_rules (RPC), then random fallback
  const handleAdd = async (item: CustomerMenuItem) => {
    const finalPrice = priceFor(item);
    addItem({ ...item, price: finalPrice });
    trackAddToCart((restaurant as any)?.fb_pixel_id ?? null, (restaurant as any)?.ga_measurement_id ?? null, {
      name: item.name, price: finalPrice, quantity: 1, itemId: item.id, restaurantId: (restaurant as any)?.id ?? null,
    });

    const cartIdSet = new Set(cartItems.map((i) => i.id));
    cartIdSet.add(item.id);
    const cartIds = Array.from(cartIdSet);

    // 1) Try owner-configured rules via RPC
    try {
      const { data: ruleSugg } = await (supabase as any).rpc('get_upsell_suggestions', {
        _restaurant_id: (restaurant as any)?.id,
        _cart_item_ids: cartIds,
      });
      const list = (ruleSugg || []) as Array<any>;
      // Only consider suggestions triggered by the item just added
      const match = list.find((s) => s.trigger_item_id === item.id) || list[0];
      if (match) {
        const sugItem = menu.find((m) => m.id === match.suggested_item_id);
        if (sugItem) {
          setUpsellItem({
            ...sugItem,
            price: Number(match.final_price),
            _originalPrice: Number(match.original_price),
            _discountPercent: Number(match.discount_percent) || 0,
          });
          return;
        }
      }
    } catch { /* ignore, fall back */ }

    // 2) Fallback — different-category hot deal / random
    const candidates = menu.filter((m) => !cartIdSet.has(m.id) && m.category !== item.category);
    if (candidates.length === 0) return;
    const pool = candidates.filter((c) => c.is_hot_deal);
    const pick = (pool.length ? pool : candidates)[Math.floor(Math.random() * (pool.length || candidates.length))];
    if (pick && Math.random() < 0.5) setUpsellItem(pick);
  };

  const handleCustomized = (item: CustomerMenuItem, addons: import('@/lib/customerCart').SelectedAddon[], note: string) => {
    const finalPrice = priceFor(item);
    addItem({ ...item, price: finalPrice }, addons, note);
    trackAddToCart((restaurant as any)?.fb_pixel_id ?? null, (restaurant as any)?.ga_measurement_id ?? null, {
      name: item.name, price: finalPrice, quantity: 1, itemId: item.id, restaurantId: (restaurant as any)?.id ?? null,
    });
    toast({ title: `✨ ${t('customer.added')}` });
  };

  const handleQtyChange = (item: CustomerMenuItem, q: number) => {
    const lineId = plainLineId(item.id);
    if (lineId) {
      updateQuantity(lineId, q);
    } else if (q > 0) {
      // No plain line yet → add one
      addItem({ ...item, price: priceFor(item) });
    }
  };

  const callWaiter = useMutation({
    mutationFn: async () => {
      if (!restaurant || !tableNum) throw new Error('Missing context');
      const { error } = await supabase.from('waiter_calls').insert({
        restaurant_id: restaurant.id,
        table_number: Number(tableNum),
      });
      if (error) throw error;
    },
    onSuccess: () => toast({ title: `🔔 ${t('customer.waiterCalled')}`, description: t('customer.waiterComing') }),
    onError: (e: Error) => toast({ title: t('common.error'), description: e.message, variant: 'destructive' }),
  });

  // QR validation: if a tableNum was provided in the URL, it must be a positive integer.
  // Catches malformed QRs like /r/slug/t/abc or /r/slug/t/-1 before any DB write.
  if (tableNum !== undefined) {
    const parsed = Number(tableNum);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
      return (
        <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6 text-center max-w-md mx-auto">
          <div className="text-5xl mb-3">⚠️</div>
          <h1 className="text-xl font-bold mb-2">Invalid QR / টেবিল নম্বর সঠিক নয়</h1>
          <p className="text-sm text-muted-foreground mb-6">QR কোডটি আবার scan করুন অথবা ওয়েটারকে ডাকুন।</p>
          <Button onClick={() => navigate(slug ? `/r/${slug}` : '/')} className="rounded-full">
            মেনুতে যান
          </Button>
        </div>
      );
    }
  }

  if (restaurantLoading) {
    // Skeleton-first paint — no blank white screen
    return (
      <div className="min-h-screen bg-background pb-24 max-w-md mx-auto animate-pulse">
        <div className="h-32 w-full bg-muted" />
        <div className="px-4 pt-3 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 -mt-8 rounded-2xl bg-muted" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-2/3 bg-muted rounded" />
              <div className="h-3 w-1/2 bg-muted rounded" />
            </div>
          </div>
          <div className="h-10 w-full bg-muted rounded-xl" />
          <div className="flex gap-2 overflow-hidden">
            {[0, 1, 2, 3].map((i) => (<div key={i} className="h-7 w-16 bg-muted rounded-full shrink-0" />))}
          </div>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-2">
                <div className="w-full h-28 bg-muted rounded-2xl" />
                <div className="h-4 w-3/4 bg-muted rounded" />
                <div className="h-3 w-1/2 bg-muted rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (restaurantError || !restaurant) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-center p-6 gap-3">
        <h1 className="text-xl font-bold">{t('customer_extra.restaurantNotFoundTitle')}</h1>
        <p className="text-sm text-muted-foreground">
          {t('customer_extra.restaurantNotFoundMsg')}
        </p>
        <button
          onClick={() => refetchRestaurant()}
          className="mt-2 px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-bold"
        >
          {t('customer_extra.retry')}
        </button>
      </div>
    );
  }

  if (restaurant.is_suspended === true) {
    return (
      <div className="min-h-screen grid place-items-center bg-background p-6">
        <div className="max-w-md w-full text-center space-y-3">
          <div className="text-6xl">⛔</div>
          <h1 className="text-2xl font-extrabold">{restaurant.name}</h1>
          <p className="text-sm text-muted-foreground">
            {t('customer_extra.tempUnavailable')}
          </p>
        </div>
      </div>
    );
  }

  if (restaurant.is_approved === false) {
    return (
      <div className="min-h-screen grid place-items-center bg-background p-6">
        <div className="max-w-md w-full text-center space-y-3">
          <div className="text-6xl">🚧</div>
          <h1 className="text-2xl font-extrabold">{restaurant.name}</h1>
          <p className="text-sm text-muted-foreground">
            {t('customer_extra.comingSoonRestaurant')}
          </p>
        </div>
      </div>
    );
  }

  const brandColor = restaurant.primary_color || '#D6246E';
  const brandStyle = { '--brand': brandColor, '--brand-rgb': hexToRgb(brandColor) } as React.CSSProperties;

  return (
    <div className="min-h-screen bg-background pb-24 max-w-md mx-auto" style={brandStyle}>
      <Suspense fallback={null}>
        <RestaurantTrackingLoader restaurantId={restaurant.id} />
      </Suspense>
      {/* Branded header */}
      {restaurant.banner_url && (
        <div className="h-32 w-full overflow-hidden relative">
          <img
            src={imgBanner(restaurant.banner_url)}
            alt=""
            loading="eager"
            // @ts-ignore — fetchpriority is valid HTML, not yet in TS DOM types everywhere
            fetchpriority="high"
            decoding="async"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background to-transparent" />
        </div>
      )}

      <div className={`sticky top-0 z-30 bg-background/80 backdrop-blur-lg px-4 ${restaurant.banner_url ? 'pt-3' : 'pt-6'} pb-3`}>
        <div className="flex items-center gap-3 mb-2">
          {restaurant.logo_url && (
            <div className={`w-12 h-12 rounded-2xl overflow-hidden border-2 border-card shadow-md shrink-0 bg-card ${restaurant.banner_url ? '-mt-8' : ''}`}>
              <img src={imgThumb(restaurant.logo_url)} alt={restaurant.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight break-words" style={{ color: brandColor }}>{restaurant.name}</h1>
            {restaurant.tagline && <p className="text-xs text-muted-foreground truncate">{restaurant.tagline}</p>}
          </div>
        </div>
        <div className="flex items-center justify-end gap-1 mb-2">
          <LanguageToggle />
          <ShareButton text={t('customer.shareInvite', { name: restaurant.name })} />
          <IfFeature feature="customer_history" restaurantId={restaurant.id}>
            <button
              onClick={() => setHistoryOpen(true)}
              className="relative p-2"
              aria-label={t('customer.history')}
              title={t('customer.orderHistory')}
            >
              <Clock className="w-6 h-6" />
              {profile?.is_returning && (
                <span
                  className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-background"
                  style={{ backgroundColor: brandColor }}
                />
              )}
            </button>
          </IfFeature>
          <button onClick={() => navigate(`/r/${slug}/t/${tableNum}/review`)} className="relative p-2" aria-label={t('customer.cart')}>
            <ShoppingCart className="w-6 h-6" />
            {itemCount > 0 && (
              <span className="absolute -top-1 -right-1 text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center text-white" style={{ backgroundColor: brandColor }}>{itemCount}</span>
            )}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="bg-secondary text-secondary-foreground px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap">
            {t('customer.tableLabel')} {String(tableNum).padStart(2, '0')}
          </span>
          <IfFeature
            feature="preorders"
            restaurantId={restaurant.id}
            fallback={
              <span
                className="px-2 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 border whitespace-nowrap"
                style={{ borderColor: `${brandColor}40`, backgroundColor: `${brandColor}15`, color: brandColor }}
              >
                <Utensils className="w-3 h-3" /> 🍽️ {t('customer.dineInLabel')}
              </span>
            }
          >
            <button
              onClick={() => setOrderTypeModalOpen(true)}
              className="px-2 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 border whitespace-nowrap"
              style={{ borderColor: `${brandColor}40`, backgroundColor: `${brandColor}15`, color: brandColor }}
              title={t('customer.changeOrderType')}
            >
              {orderType === 'takeaway'
                ? <><ShoppingBag className="w-3 h-3" /> 🥡 {t('customer.takeawayLabel')}</>
                : <><Utensils className="w-3 h-3" /> 🍽️ {t('customer.dineInLabel')}</>}
            </button>
          </IfFeature>
          {orderType === 'takeaway' && (
            <IfFeature feature="reservations" restaurantId={restaurant.id}>
              <button
                onClick={() => navigate(`/r/${slug}/reserve`)}
                className="flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold border text-white"
                style={{ backgroundColor: brandColor, borderColor: brandColor }}
              >
                <Calendar className="w-3.5 h-3.5" />
                {t('customer.bookTable')}
              </button>
            </IfFeature>
          )}
          <IfFeature feature="music_vibe" restaurantId={restaurant.id}>
            <Suspense fallback={null}>
              <MusicVibeVote restaurantId={restaurant.id} brandColor={brandColor} inline />
            </Suspense>
          </IfFeature>
          <IfFeature feature="waiter_calls" restaurantId={restaurant.id}>
            <button
              onClick={() => callWaiter.mutate()}
              disabled={callWaiter.isPending || orderType === 'takeaway'}
              className="order-last basis-full w-full min-h-11 mt-1 flex items-center justify-center gap-1.5 bg-destructive/10 text-destructive border-2 border-destructive/50 px-4 py-2.5 rounded-xl text-sm font-extrabold hover:bg-destructive/20 transition disabled:opacity-50 whitespace-nowrap min-[430px]:order-none min-[430px]:basis-auto min-[430px]:w-auto min-[430px]:ml-auto min-[430px]:mt-0 min-[430px]:py-1.5 min-[430px]:rounded-full"
            >
              <BellRing className="w-4 h-4 shrink-0" />
              {t('customer.callWaiter')}
            </button>
          </IfFeature>
        </div>
      </div>

      <div className="px-4">
        <Suspense fallback={null}>
          <PromoStack
            restaurantId={restaurant.id}
            restaurant={restaurant}
            phone={loyaltySession?.phone}
            brandColor={brandColor}
            onWeatherClick={(c) => { setWeatherHighlight((prev) => (prev === c ? null : c)); setFavoritesHighlight(null); setActiveCategory('All'); }}
          />
        </Suspense>
        {weatherHighlight && (
          <button
            onClick={() => setWeatherHighlight(null)}
            className="mb-2 text-[11px] font-bold underline"
            style={{ color: brandColor }}
          >
            ✕ {t('customer.weatherClear', { type: weatherHighlight })}
          </button>
        )}
        {lastRememberedOrder && (
        <IfFeature feature="customer_history" restaurantId={restaurant.id}>
          <div className="mb-3 rounded-xl border border-border bg-card px-3 py-2.5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{t('customer.welcomeBack')}</p>
              <button
                onClick={() => {
                  const names = lastRememberedOrder.items.map((i) => i.name);
                  setFavoritesHighlight((prev) => (prev && prev.length === names.length && prev.every((n) => names.includes(n)) ? null : names));
                  setWeatherHighlight(null);
                  setActiveCategory('All');
                }}
                className="text-[10px] font-bold px-2 py-0.5 rounded-full text-white shadow-sm"
                style={{ backgroundColor: brandColor }}
              >
                ⭐ Favorites
              </button>
            </div>
            <h2 className="mt-0.5 text-sm font-extrabold leading-tight" style={{ color: brandColor }}>
              {t('customer.welcomeBackName', { name: rememberedMemory?.customerName ? `, ${rememberedMemory.customerName}` : '' })}
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground leading-tight">
              {t('customer.lastTimeYouHad')}: <span className="font-semibold text-foreground">{lastRememberedOrder.items.map((item) => item.name).slice(0, 2).join(', ')}</span>
              {lastRememberedOrder.items.length > 2 ? ` ${t('customer.moreItems', { count: lastRememberedOrder.items.length - 2 })}` : ''}
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
              <span className="text-muted-foreground">{t('customer.table')} {String(lastRememberedOrder.tableNumber).padStart(2, '0')} · ৳{Number(lastRememberedOrder.total).toFixed(2)}</span>
              <button onClick={() => setHistoryOpen(true)} className="font-bold underline" style={{ color: brandColor }}>
                {t('customer.viewHistory')}
              </button>
            </div>
          </div>
        </IfFeature>
        )}
        {favoritesHighlight && (
          <button
            onClick={() => setFavoritesHighlight(null)}
            className="mb-2 text-[11px] font-bold underline"
            style={{ color: brandColor }}
          >
            ✕ Show all
          </button>
        )}

        {/* Find-your-meal: search + categories + meal periods (single sleek card) */}
        <div
          className="mb-4 rounded-2xl border border-border bg-card/60 backdrop-blur-sm p-3 shadow-sm"
          style={{ boxShadow: `0 1px 0 ${brandColor}15` }}
        >
          <div className="relative mb-2.5">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder={t('customer.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-background border border-border rounded-xl text-sm focus:outline-none focus:ring-2"
              style={{ outlineColor: brandColor }}
            />
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1.5 -mx-1 px-1 scrollbar-thin">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className="shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all"
                style={
                  activeCategory === cat
                    ? { backgroundColor: brandColor, color: '#fff', borderColor: brandColor }
                    : { backgroundColor: 'hsl(var(--background))', color: 'hsl(var(--muted-foreground))', borderColor: 'hsl(var(--border))' }
                }
              >
                {cat === 'All' ? t('common.all') : cat}
              </button>
            ))}
          </div>
          <div className="mt-1">
            <MealPeriodChips value={periodFilter} onChange={setPeriodFilter} brandColor={brandColor} />
          </div>
        </div>

        {flashSale && (
        <IfFeature feature="upsell" restaurantId={restaurant.id}>
          <div className="mb-4 rounded-2xl p-3 border-2 flex items-center gap-3 animate-pulse" style={{ borderColor: brandColor, background: `linear-gradient(135deg, ${brandColor}15, ${brandColor}05)` }}>
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: `${brandColor}25` }}>
              <Zap className="w-5 h-5" style={{ color: brandColor }} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-extrabold leading-tight" style={{ color: brandColor }}>⚡ {flashSale.title} — {flashSale.discount_percent}% OFF</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {flashSale.scope === 'all' ? t('customer_extra.flashAllItems') : t('customer_extra.flashSelectedItems', { count: (flashSale.selected_item_ids || []).length })} · {t('customer_extra.flashEnds')}: {new Date(flashSale.end_at).toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}
              </p>
            </div>
          </div>
        </IfFeature>
        )}

        {activeCombos.length > 0 && (
        <IfFeature feature="upsell" restaurantId={restaurant.id}>
          <div className="mb-5">
            <div className="flex items-center gap-2 mb-3">
              <Package className="w-4 h-4" style={{ color: brandColor }} />
              <h2 className="font-bold text-base">🎁 {t('customer_extra.comboDeals')}</h2>
            </div>
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1">
              {activeCombos.map((combo) => {
                const regularTotal = (combo.combo_items || []).reduce((s, ci) => s + Number(ci.menu_item?.price || 0) * ci.quantity, 0);
                const savings = Math.max(0, regularTotal - Number(combo.special_price));
                return (
                  <button
                    key={combo.id}
                    onClick={() => {
                      // Distribute combo special_price proportionally across each unit so cart total reflects the deal.
                      const units = (combo.combo_items || []).reduce((s, ci) => s + (ci.menu_item ? ci.quantity : 0), 0);
                      if (units === 0) return;
                      const regular = (combo.combo_items || []).reduce((s, ci) => s + Number(ci.menu_item?.price || 0) * ci.quantity, 0);
                      const ratio = regular > 0 ? Number(combo.special_price) / regular : 1;
                      (combo.combo_items || []).forEach((ci) => {
                        if (!ci.menu_item) return;
                        const item = menu.find((m) => m.id === ci.menu_item_id);
                        if (!item) return;
                        const discountedUnit = Math.round(Number(ci.menu_item.price) * ratio * 100) / 100;
                        for (let i = 0; i < ci.quantity; i++) {
                          addItem(
                            { ...item, name: `${item.name} (Combo: ${combo.name})`, price: discountedUnit },
                            [],
                            `🎁 ${combo.name}`
                          );
                        }
                      });
                      toast({ title: `🎁 ${t('customer_extra.comboAdded')}`, description: t('customer_extra.comboAddedDesc', { name: combo.name, price: Number(combo.special_price).toFixed(0) }) });
                    }}
                    className="min-w-[200px] bg-card rounded-2xl border border-border p-3 text-left active:scale-95 transition shadow-sm"
                  >
                    {combo.image && <img src={combo.image} alt={combo.name} loading="lazy" decoding="async" className="w-full h-24 rounded-xl object-cover mb-2" />}
                    <p className="font-bold text-sm truncate">{combo.name}</p>
                    {combo.description && <p className="text-[11px] text-muted-foreground line-clamp-2 mb-1">{combo.description}</p>}
                    <p className="text-[10px] text-muted-foreground truncate">
                      {(combo.combo_items || []).map((ci) => `${ci.menu_item?.name}×${ci.quantity}`).join(' + ')}
                    </p>
                    <div className="flex items-baseline gap-1.5 mt-1.5">
                      <span className="font-extrabold text-sm" style={{ color: brandColor }}>৳{Number(combo.special_price).toFixed(0)}</span>
                      {savings > 0 && (
                        <>
                          <span className="text-[10px] text-muted-foreground line-through">৳{regularTotal.toFixed(0)}</span>
                          <span className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white" style={{ backgroundColor: brandColor }}>{t('customer_extra.saveAmount')} ৳{savings.toFixed(0)}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </IfFeature>
        )}

        {hotDeals.length > 0 && (
          <div className="mb-5">
            <div className="flex items-center gap-2 mb-3">
              <Flame className="w-4 h-4" style={{ color: brandColor }} />
              <h2 className="font-bold text-base">{t('customer.hotDeals')}</h2>
            </div>
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 items-stretch">
              {hotDeals.map((item) => (
                <Card key={item.id} item={item} qty={getQty(item.id)} onAdd={() => handleAdd(item)} onUpdate={(q) => handleQtyChange(item, q)} onViewDetails={() => navigate(`/r/${slug}/t/${tableNum}/item/${item.id}`)} onCustomize={() => { trackViewContent((restaurant as any)?.fb_pixel_id ?? null, (restaurant as any)?.ga_measurement_id ?? null, { name: item.name, price: priceFor(item), itemId: item.id, restaurantId: (restaurant as any)?.id ?? null }); setCustomizeItem(item); }} hasAddons={itemsWithAddons.has(item.id)} brandColor={brandColor} compact discountedPrice={priceFor(item)} />
              ))}
            </div>
          </div>
        )}

        {/* Top banner removed — ads now auto-inject inline every 6 items */}

        <h2 className="font-bold text-base mb-3">{t('nav.menu')} · {filtered.length}</h2>
        <div className="grid grid-cols-2 gap-3">
          {filtered.map((item, idx) => {
            const isAdSlot = idx > 0 && idx % 6 === 0 && ads.length > 0;
            const adIdx = Math.floor(idx / 6) - 1;
            const ad = isAdSlot ? ads[adIdx % ads.length] : null;
            const isLcp = idx < 4; // first 4 above-the-fold images get high priority
            return (
              <div key={item.id} className="contents">
                {ad && (
                  <div className="col-span-2">
                    <Suspense fallback={null}>
                      <AdsCarousel ads={[ad]} aspectClass="aspect-[16/7]" />
                    </Suspense>
                  </div>
                )}
                <Card item={item} qty={getQty(item.id)} onAdd={() => handleAdd(item)} onUpdate={(q) => handleQtyChange(item, q)} onViewDetails={() => navigate(`/r/${slug}/t/${tableNum}/item/${item.id}`)} onCustomize={() => { trackViewContent((restaurant as any)?.fb_pixel_id ?? null, (restaurant as any)?.ga_measurement_id ?? null, { name: item.name, price: priceFor(item), itemId: item.id, restaurantId: (restaurant as any)?.id ?? null }); setCustomizeItem(item); }} hasAddons={itemsWithAddons.has(item.id)} brandColor={brandColor} discountedPrice={priceFor(item)} priority={isLcp} />
              </div>
            );
          })}
        </div>
      </div>

      {/* Upsell sheet */}
      {upsellItem && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-end justify-center" onClick={() => setUpsellItem(null)}>
          <div className="w-full max-w-md bg-card rounded-t-3xl p-5 pb-8 animate-in slide-in-from-bottom" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: brandColor }} />
                <h3 className="font-bold text-sm">{t('customer.pairItWith')}</h3>
                {upsellItem._discountPercent && upsellItem._discountPercent > 0 ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full text-white" style={{ backgroundColor: brandColor }}>
                    -{upsellItem._discountPercent}%
                  </span>
                ) : null}
              </div>
              <button onClick={() => setUpsellItem(null)} aria-label="close"><X className="w-5 h-5 text-muted-foreground" /></button>
            </div>
            <div className="flex gap-3">
              {upsellItem.image && <img src={upsellItem.image} alt={upsellItem.name} loading="lazy" decoding="async" className="w-20 h-20 rounded-xl object-cover" />}
              <div className="flex-1 min-w-0">
                <p className="font-bold truncate">{upsellItem.name}</p>
                {upsellItem.description && <p className="text-xs text-muted-foreground line-clamp-2">{upsellItem.description}</p>}
                <p className="font-bold mt-1 flex items-baseline gap-2" style={{ color: brandColor }}>
                  ৳{Number(upsellItem.price).toFixed(2)}
                  {upsellItem._originalPrice && upsellItem._originalPrice > upsellItem.price && (
                    <span className="text-xs text-muted-foreground line-through font-normal">৳{upsellItem._originalPrice.toFixed(2)}</span>
                  )}
                </p>
              </div>
            </div>
            <Button
              className="w-full mt-4 text-white"
              style={{ backgroundColor: brandColor }}
              onClick={() => {
                const useRulePrice = upsellItem._discountPercent && upsellItem._discountPercent > 0;
                const finalPrice = useRulePrice ? Number(upsellItem.price) : priceFor(upsellItem);
                addItem({ ...upsellItem, price: finalPrice });
                setUpsellItem(null);
                toast({ title: `✨ ${t('customer.added')}` });
              }}
            >
              <Plus className="w-4 h-4 mr-1" /> {t('customer.addToOrder')}
            </Button>
          </div>
        </div>
      )}

      {itemCount > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-50">
          <div className="max-w-md mx-auto px-4 pb-4">
            <Button onClick={() => navigate(`/r/${slug}/t/${tableNum}/review`)} className="w-full h-14 rounded-2xl text-base font-bold shadow-lg text-white" style={{ backgroundColor: brandColor, boxShadow: `0 10px 30px -10px ${brandColor}` }}>
              <ShoppingCart className="w-5 h-5 mr-2" /> {t('customer.itemsContinue', { count: itemCount })}
            </Button>
          </div>
        </div>
      )}

      {/* Install banner only when cart is empty — avoids covering the cart CTA */}
      {itemCount === 0 && <InstallAppBanner brandColor={brandColor} />}
      <Suspense fallback={null}>
        <CustomizeItemModal
          item={customizeItem}
          open={!!customizeItem}
          onClose={() => setCustomizeItem(null)}
          onConfirm={(addons, note) => customizeItem && handleCustomized(customizeItem, addons, note)}
          brandColor={brandColor}
        />
      </Suspense>

      {restaurant && historyOpen && (
        <Suspense fallback={null}>
          <CustomerHistorySheet
            restaurantId={restaurant.id}
            brandColor={brandColor}
            open={historyOpen}
            onClose={() => setHistoryOpen(false)}
            onWriteReview={(orderId) => setReviewOrderId(orderId)}
            onTakeSurvey={(orderId) => { setHistoryOpen(false); setTimeout(() => setSurveyOrderId(orderId || 'manual'), 250); }}
            restaurantName={restaurant.name}
            restaurantLogo={restaurant.logo_url}
            restaurantTagline={restaurant.tagline}
            restaurantAddress={(restaurant as { address?: string | null }).address}
            restaurantPhone={(restaurant as { phone?: string | null }).phone}
            restaurantVatNumber={(restaurant as { vat_number?: string | null }).vat_number}
          />
        </Suspense>
      )}
      {restaurant && reviewOrderId && (
        <Suspense fallback={null}>
          <ReviewModal
            open={!!reviewOrderId}
            orderId={reviewOrderId}
            restaurantId={restaurant.id}
            brandColor={brandColor}
            googlePlaceId={(restaurant as { google_place_id?: string | null }).google_place_id}
            googleThreshold={(restaurant as { google_review_threshold?: number | null }).google_review_threshold}
            restaurantName={restaurant.name}
            restaurantSlug={restaurant.slug}
            onClose={() => setReviewOrderId(null)}
            onSubmitted={() => { setReviewOrderId(null); }}
          />
        </Suspense>
      )}
      {restaurant && surveyOrderId && (
        <Suspense fallback={null}>
          <SurveyModal
            open={!!surveyOrderId}
            orderId={surveyOrderId === 'manual' ? null : surveyOrderId}
            restaurantName={restaurant.name}
            restaurantSlug={(restaurant as any).slug}
            restaurantId={restaurant.id}
            brandColor={brandColor}
            googlePlaceId={(restaurant as any).google_place_id}
            googleReviewRequired={!!(restaurant as any).google_review_required_for_gift}
            onClose={() => setSurveyOrderId(null)}
          />
        </Suspense>
      )}
      {restaurant && orderTypeModalOpen && (
        <Suspense fallback={null}>
          <OrderTypeModal
            open={orderTypeModalOpen}
            restaurantName={restaurant.name}
            brandColor={brandColor}
            onChoose={handleChooseOrderType}
            onClose={() => setOrderTypeModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

const Card = memo(({ item, qty, onAdd, onUpdate, onViewDetails, onCustomize, hasAddons, compact, brandColor, discountedPrice, priority }: { item: CustomerMenuItem; qty: number; onAdd: () => void; onUpdate: (q: number) => void; onViewDetails: () => void; onCustomize?: () => void; hasAddons?: boolean; compact?: boolean; brandColor: string; discountedPrice?: number; priority?: boolean }) => {
  const original = Number(item.price);
  const final = discountedPrice ?? original;
  const hasDiscount = discountedPrice !== undefined && discountedPrice < original;
  return (
  <div className={`bg-card rounded-2xl overflow-hidden border border-border shadow-sm relative flex flex-col ${compact ? 'w-[150px] shrink-0 h-full' : ''}`}>
    {hasDiscount && (
      <span className="absolute top-1.5 left-1.5 z-10 bg-primary text-primary-foreground text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow">🔥 HH</span>
    )}
    {hasAddons && onCustomize && (
      <span
        className="absolute top-1.5 right-1.5 z-10 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow flex items-center gap-0.5"
        style={{ backgroundColor: brandColor }}
      >
        <Sparkles className="w-2.5 h-2.5" /> Customize
      </span>
    )}
    <button type="button" onClick={onViewDetails} className="block w-full text-left">
      {item.image ? (
        <div className="w-full aspect-square bg-muted shrink-0">
          <img
            src={menuThumb(item.image)}
            alt={item.name}
            loading={priority ? 'eager' : 'lazy'}
            // @ts-ignore — fetchpriority is valid HTML, not yet in TS DOM types everywhere
            fetchpriority={priority ? 'high' : 'auto'}
            decoding="async"
            className="w-full h-full object-cover"
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = item.image; }}
          />
        </div>
      ) : (
        <div className="w-full aspect-square bg-muted shrink-0" />
      )}
      <div className="px-2.5 pt-2.5">
        <p className="font-semibold text-sm break-words">{item.name}</p>
        {item.description && <p className={`text-[11px] text-muted-foreground whitespace-normal break-words mt-0.5 ${compact ? 'line-clamp-2' : 'line-clamp-3'}`}>{item.description}</p>}
      </div>
    </button>
    <div className="px-2.5 pb-2.5 flex flex-col flex-1">
      <div className="flex items-center justify-between mt-auto pt-2">
        <div className="flex items-baseline gap-1">
          <span className="font-bold text-sm" style={{ color: brandColor }}>৳{final.toFixed(2)}</span>
          {hasDiscount && <span className="text-[10px] text-muted-foreground line-through">৳{original.toFixed(2)}</span>}
        </div>
        {qty === 0 ? (
          <button onClick={onAdd} className="rounded-full w-7 h-7 flex items-center justify-center text-white" style={{ backgroundColor: brandColor }}><Plus className="w-4 h-4" /></button>
        ) : (
          <div className="flex items-center gap-1.5">
            <button onClick={() => onUpdate(qty - 1)} className="bg-secondary text-secondary-foreground rounded-full w-6 h-6 flex items-center justify-center"><Minus className="w-3 h-3" /></button>
            <span className="text-xs font-bold w-4 text-center">{qty}</span>
            <button onClick={() => onUpdate(qty + 1)} className="rounded-full w-6 h-6 flex items-center justify-center text-white" style={{ backgroundColor: brandColor }}><Plus className="w-3.5 h-3.5" /></button>
          </div>
        )}
      </div>
      {onCustomize && (
        <button
          onClick={onCustomize}
          className={`mt-1.5 w-full text-[11px] font-extrabold py-1.5 rounded-md transition flex items-center justify-center gap-1 ${hasAddons ? 'text-white shadow-sm' : 'border border-dashed hover:bg-muted'}`}
          style={hasAddons
            ? { backgroundColor: brandColor }
            : { color: brandColor, borderColor: `${brandColor}55` }}
        >
          <Sparkles className="w-3 h-3" /> {hasAddons ? 'Customize this' : 'Customize / Note'}
        </button>
      )}
    </div>
  </div>
  );
});
Card.displayName = 'MenuCard';
export default CustomerMenu;
