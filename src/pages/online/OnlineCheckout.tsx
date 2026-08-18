import { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { loadCart, saveCart } from './OnlineRestaurant';
import { haversineKm, usePlaceOnlineOrder } from '@/hooks/useOnlineDelivery';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Leaf, MapPin, Ticket } from 'lucide-react';
import { toast } from 'sonner';
import { getActiveCoupon, consumeActiveCoupon, setActiveCoupon, computeCouponDiscount } from '@/lib/customerCoupons';
import { getAddresses, saveAddress, buildAddressString } from '@/lib/customerAddresses';
import { useCustomerAddresses } from '@/hooks/useCustomerAddresses';
import { Link as RLink } from 'react-router-dom';
import { addRecentOrderCode } from '@/lib/customerOrderHistory';
import { loadExtras, clearExtras, saveExtras } from '@/lib/customerCartExtras';
import { getCustomerAccount, setCustomerAccount } from '@/lib/customerAccount';
import { useCustomerAccount, useUpdateCustomerAccount } from '@/hooks/useCustomerAccount';
import { useAuth } from '@/hooks/useAuth';
import CustomerSignupModal from '@/components/customer/CustomerSignupModal';
import { markReferralConverted, useCreateGreenAction, useEngagementSettings, useMyGreenBalance, redeemGreenPoints, redeemCheckinBalance } from '@/hooks/useEngagement';
import { getDeviceId } from '@/lib/customerDevice';
import { useDeliveryPricingTiers, pickTier } from '@/hooks/useDeliveryPricing';
import SmartCartSuggestions from '@/components/online/SmartCartSuggestions';
import SurgeBadge, { useSurgeStatus } from '@/components/online/SurgeBadge';
import { usePricingSettings } from '@/hooks/useDeliveryPricing';
import OnlineCouponField, { type ValidatedCoupon } from '@/components/online/OnlineCouponField';
import { RestaurantTrackingLoader } from '@/components/RestaurantTrackingLoader';
import { trackInitiateCheckout, trackPurchase, trackAddPaymentInfo } from '@/lib/trackingEvents';

type FMode = 'delivery' | 'pickup' | 'preorder_delivery' | 'preorder_pickup';

export default function OnlineCheckout() {
  const nav = useNavigate();
  const [cart, setCart] = useState(() => loadCart());
  const handleAddSuggested = (item: any) => {
    const id = item.id;
    const price = Number(item.online_price ?? item.price);
    const name = item.name_bn || item.name;
    setCart((prev) => {
      const idx = prev.items.findIndex((c: any) => c.menu_item_id === id);
      const next = [...prev.items];
      if (idx >= 0) next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
      else next.push({ menu_item_id: id, name, unit_price: price, qty: 1 });
      const updated = { ...prev, items: next };
      saveCart(updated);
      return updated;
    });
    toast.success(`Added · ${name}`);
  };
  const { user } = useAuth();
  const { data: userProfile } = useCustomerAccount();
  const updateProfile = useUpdateCustomerAccount();
  // Bridge: if Supabase-authenticated user exists but local account is empty, mirror it
  const account = getCustomerAccount() || (user ? {
    id: user.id,
    email: user.email || '',
    phone: userProfile?.phone || '',
    name: userProfile?.name || (user.user_metadata as any)?.name || '',
  } : null);
  useEffect(() => {
    if (user && !getCustomerAccount()) {
      setCustomerAccount({
        id: user.id,
        email: user.email || '',
        phone: userProfile?.phone || '',
        name: userProfile?.name || (user.user_metadata as any)?.name || '',
      });
    }
  }, [user, userProfile?.phone, userProfile?.name]);
  const [restaurant, setRestaurant] = useState<any>(null);
  const [signupOpen, setSignupOpen] = useState(false);
  const [form, setForm] = useState({
    customer_name: account?.name || '',
    customer_phone: account?.phone || '',
    house: '',
    road: '',
    area: '',
    thana: '',
    district: '',
    postcode: '',
    landmark: '',
    notes: '',
    payment_method: '' as '' | 'cod' | 'bkash' | 'nagad',
    payment_trx_id: '',
  });
  const [greenSkips, setGreenSkips] = useState({ no_plastic: false, no_tissue: false, no_cutlery: false });
  const [locating, setLocating] = useState(false);
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [coupon, setCoupon] = useState(getActiveCoupon());
  const [promoCoupon, setPromoCoupon] = useState<ValidatedCoupon | null>(null);
  const [savedAddrs] = useState(getAddresses());
  const { data: profileAddresses = [] } = useCustomerAddresses();
  const [selectedAddrId, setSelectedAddrId] = useState<string>('');
  const [saveThis, setSaveThis] = useState(true);
  const extras = loadExtras();
  const initialMode: FMode = extras.scheduledFor
    ? (extras.mode === 'pickup' ? 'preorder_pickup' : 'preorder_delivery')
    : (extras.mode === 'pickup' ? 'pickup' : 'delivery');
  const [fulfillmentType, setFulfillmentType] = useState<FMode>(initialMode);
  const [scheduledFor, setScheduledFor] = useState<string>(extras.scheduledFor || '');
  const isPickup = fulfillmentType === 'pickup' || fulfillmentType === 'preorder_pickup';
  const isPreorder = fulfillmentType === 'preorder_delivery' || fulfillmentType === 'preorder_pickup';

  const [platformMinFee, setPlatformMinFee] = useState(0);
  const { data: engagementSettings } = useEngagementSettings();
  const greenAction = useCreateGreenAction();
  const deviceId = getDeviceId();
  const [checkinBalance, setCheckinBalance] = useState(0);
  useEffect(() => {
    supabase.from('customer_checkins' as any).select('balance').eq('device_id', deviceId).maybeSingle()
      .then(({ data }: any) => setCheckinBalance(Number(data?.balance || 0)));
  }, [deviceId]);
  const { data: greenBal } = useMyGreenBalance(form.customer_phone || account?.phone || null);
  const [useCheckin, setUseCheckin] = useState(false);
  const [useGreen, setUseGreen] = useState(false);

  useEffect(() => {
    if (!cart.restaurantId) { nav('/order'); return; }
     supabase.from('restaurants').select('id,name,slug,address,latitude,longitude,bkash_number,nagad_number,online_accept_cod,online_accept_bkash,online_accept_nagad,online_delivery_fee_per_km,online_platform_fee_percent,online_min_order_amount,online_min_order_enforced,online_delivery_time_text,logo_url,banner_url,primary_color,phone,online_enabled,online_service_radius_km,fb_pixel_id,ga_measurement_id').eq('id', cart.restaurantId).maybeSingle().then(({ data }) => setRestaurant(data));
    supabase.from('platform_settings').select('online_min_delivery_fee').eq('id', 1).maybeSingle()
      .then(({ data }) => setPlatformMinFee(Number((data as any)?.online_min_delivery_fee || 0)));
  }, []);

  // Fire InitiateCheckout once restaurant + cart loaded
  const checkoutFiredRef = useRef<string>('');
  useEffect(() => {
    if (!restaurant || cart.items.length === 0) return;
    const key = `${restaurant.id}:${cart.items.length}`;
    if (checkoutFiredRef.current === key) return;
    checkoutFiredRef.current = key;
    const value = cart.items.reduce((s, c) => s + c.unit_price * c.qty, 0);
    try {
      trackInitiateCheckout(
        (restaurant as any)?.fb_pixel_id ?? null,
        (restaurant as any)?.ga_measurement_id ?? null,
        { value, numItems: cart.items.length, restaurantId: restaurant.id },
      );
    } catch { /* swallow */ }
  }, [restaurant, cart.items.length]);

  // Fire AddPaymentInfo once payment method chosen
  const paymentFiredRef = useRef<string>('');
  useEffect(() => {
    if (!restaurant || !form.payment_method || cart.items.length === 0) return;
    const key = `${restaurant.id}:${form.payment_method}`;
    if (paymentFiredRef.current === key) return;
    paymentFiredRef.current = key;
    const value = cart.items.reduce((s, c) => s + c.unit_price * c.qty, 0);
    try {
      trackAddPaymentInfo(
        (restaurant as any)?.fb_pixel_id ?? null,
        (restaurant as any)?.ga_measurement_id ?? null,
        { value, paymentMethod: form.payment_method, restaurantId: restaurant.id, customerPhone: form.customer_phone || null },
      );
    } catch { /* swallow */ }
  }, [restaurant, form.payment_method, cart.items.length]);

  // Poll platform-settings min fee periodically (5 min) instead of realtime — value changes rarely
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      const { data } = await supabase.from('platform_settings').select('online_min_delivery_fee').eq('id', 1).maybeSingle();
      if (!cancelled) setPlatformMinFee(Number((data as any)?.online_min_delivery_fee || 0));
    };
    const id = setInterval(tick, 5 * 60_000 + Math.random() * 10_000);
    const onVis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, []);


  // Auto-select first enabled payment method (whatever owner turned ON)
  useEffect(() => {
    if (!restaurant || form.payment_method) return;
    const first = restaurant.online_accept_cod ? 'cod'
      : restaurant.online_accept_bkash ? 'bkash'
      : restaurant.online_accept_nagad ? 'nagad' : '';
    if (first) setForm((f) => ({ ...f, payment_method: first as any }));
  }, [restaurant]);

  // Persist mode changes back to extras (so other pages stay in sync)
  useEffect(() => {
    saveExtras({
      mode: isPickup ? 'pickup' : 'delivery',
      scheduledFor: isPreorder ? (scheduledFor || null) : null,
    });
  }, [fulfillmentType, scheduledFor]);


  useEffect(() => {
    navigator.geolocation?.getCurrentPosition((p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude }), () => {});
  }, []);

  // Auto-fill from logged-in profile first, then saved address as fallback
  useEffect(() => {
    if (userProfile) {
      setForm((f) => ({
        ...f,
        customer_name: f.customer_name || userProfile.name || '',
        customer_phone: f.customer_phone || userProfile.phone || '',
        house: f.house || userProfile.house || '',
        road: f.road || userProfile.road || '',
        area: f.area || userProfile.area || '',
        thana: f.thana || userProfile.thana || '',
        district: f.district || userProfile.district || '',
        postcode: f.postcode || userProfile.postcode || '',
        landmark: f.landmark || userProfile.landmark || '',
      }));
      if (userProfile.latitude && userProfile.longitude) {
        setLoc((prev) => prev || { lat: Number(userProfile.latitude), lng: Number(userProfile.longitude) });
      }
      return;
    }
    if (savedAddrs.length === 0) return;
    const a = savedAddrs[0];
    setForm((f) => ({
      ...f,
      customer_name: f.customer_name || a.name || '',
      customer_phone: f.customer_phone || a.phone || '',
      house: f.house || a.house || '',
      road: f.road || a.road || '',
      area: f.area || a.area || '',
      thana: f.thana || a.thana || '',
      district: f.district || a.district || '',
      postcode: f.postcode || a.postcode || '',
      landmark: f.landmark || a.landmark || '',
    }));
    if (a.lat && a.lng) setLoc((prev) => prev || { lat: a.lat!, lng: a.lng! });
  }, [userProfile]);

  const pickProfileAddress = (id: string) => {
    const a = profileAddresses.find((x) => x.id === id);
    if (!a) return;
    setSelectedAddrId(id);
    setForm((f) => ({
      ...f,
      customer_name: a.customer_name || f.customer_name || userProfile?.name || '',
      customer_phone: a.phone || f.customer_phone || userProfile?.phone || '',
      house: a.house || '', road: a.road || '', area: a.area || '',
      thana: a.thana || '', district: a.district || '', postcode: a.postcode || '',
      landmark: a.landmark || '',
    }));
    if (a.latitude && a.longitude) setLoc({ lat: Number(a.latitude), lng: Number(a.longitude) });
  };

  // Auto-pick default address from profile when it loads
  useEffect(() => {
    if (selectedAddrId || profileAddresses.length === 0) return;
    const def = profileAddresses.find((a) => a.is_default) || profileAddresses[0];
    if (def) pickProfileAddress(def.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileAddresses]);

  const place = usePlaceOnlineOrder();
  // Admin-managed delivery pricing tiers (km → restaurant charge + rider payout)
  const { data: pricingTiers = [] } = useDeliveryPricingTiers();
  const surge = useSurgeStatus();
  const { data: pricingSettings } = usePricingSettings();

  if (!restaurant || cart.items.length === 0) return <p className="p-8 text-center">Loading...</p>;

  const subtotal = cart.items.reduce((s, c) => s + c.unit_price * c.qty, 0);
  const distance = loc && restaurant.latitude && restaurant.longitude
    ? haversineKm(loc.lat, loc.lng, Number(restaurant.latitude), Number(restaurant.longitude))
    : 0;
  // Restaurant owner's per-km rate takes precedence — owner controls customer delivery price.
  // Falls back to admin platform tiers only when owner hasn't set a per-km rate.
  const ownerPerKm = Number(restaurant.online_delivery_fee_per_km || 0);
  const tier = !isPickup && distance > 0 && ownerPerKm <= 0 ? pickTier(pricingTiers, distance) : null;
  const ownerFee = Math.round(distance * ownerPerKm);
  const tierFee = tier ? Number(tier.restaurant_charge) : ownerFee;
  const delivery_fee = isPickup ? 0 : Math.max(tierFee, Math.round(platformMinFee));
  const peakBonus = surge && !isPickup ? Number((pricingSettings as any)?.peak_rider_bonus || 0) : 0;
  const rider_payout = isPickup ? 0 : ((tier ? Number(tier.rider_payout) : 0) + peakBonus);
  const platform_fee = Math.round((subtotal * Number(restaurant.online_platform_fee_percent || 0)) / 100);
  const couponMismatch = !!(coupon?.restaurantId && coupon.restaurantId !== restaurant.id);
  const couponDiscount = couponMismatch ? 0 : computeCouponDiscount(coupon, subtotal, restaurant.id);
  const promoDiscount = promoCoupon ? Number(promoCoupon.discount_amount || 0) : 0;
  const beforeCredits = Math.max(0, subtotal + delivery_fee - couponDiscount - promoDiscount);
  const checkinApplied = useCheckin ? Math.min(checkinBalance, beforeCredits) : 0;
  const greenApplied = useGreen ? Math.min(Number(greenBal?.bdt || 0), Math.max(0, beforeCredits - checkinApplied)) : 0;
  const total = Math.max(0, beforeCredits - checkinApplied - greenApplied);

  const customer_address = buildAddressString(form);

  const pickAddress = (id: string) => {
    const a = savedAddrs.find((x) => x.id === id);
    if (!a) return;
    setForm((f) => ({
      ...f,
      house: a.house || '', road: a.road || '', area: a.area || '',
      thana: a.thana || '', district: a.district || '', postcode: a.postcode || '',
      landmark: a.landmark || '', customer_phone: a.phone || f.customer_phone,
    }));
    if (a.lat && a.lng) setLoc({ lat: a.lat, lng: a.lng });
    toast.success(`${a.label} Used`);
  };


  const detectAndFill = () => {
    if (!navigator.geolocation) { toast.error('Browser location not supported'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        const lat = p.coords.latitude, lng = p.coords.longitude;
        setLoc({ lat, lng });
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=bn,en&addressdetails=1`);
          const data = await res.json();
          const a = data?.address || {};
          setForm((f) => ({
            ...f,
            house: f.house || a.house_number || '',
            road: f.road || a.road || a.pedestrian || '',
            area: f.area || a.neighbourhood || a.quarter || a.village || a.hamlet || a.suburb || '',
            thana: f.thana || a.city_district || a.town || a.municipality || '',
            district: f.district || a.state_district || a.county || a.city || a.state || '',
            postcode: f.postcode || a.postcode || '',
          }));
          toast.success('Address filled from location');
        } catch {
          toast.success('Location set');
        } finally { setLocating(false); }
      },
      () => { setLocating(false); toast.error('Location not found'); },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  };

  const submit = async () => {
    // Require account — Supabase auth OR local customer account
    if (!user && !getCustomerAccount()) {
      setSignupOpen(true);
      toast.message('Create account', { description: 'Sign up to order' });
      return;
    }
    if (!form.customer_name || !form.customer_phone) {
      toast.error('Enter name & phone'); return;
    }
    if (!isPickup && (!form.district || !form.thana || (!form.road && !form.area && !form.house))) {
      toast.error('Enter full address (district, area/house))'); return;
    }
    if (isPreorder && !scheduledFor) {
      toast.error('Set pre-order time'); return;
    }
    if (isPreorder && new Date(scheduledFor).getTime() < Date.now() + 5 * 60 * 1000) {
      toast.error('Choose a time at least 5 mins later'); return;
    }
    if (restaurant.online_min_order_enforced && subtotal < Number(restaurant.online_min_order_amount || 0)) {
      toast.error(`Minimum order ৳${restaurant.online_min_order_amount}`); return;
    }
    const pm = form.payment_method;
    const allowed =
      (pm === 'cod' && restaurant.online_accept_cod) ||
      (pm === 'bkash' && restaurant.online_accept_bkash) ||
      (pm === 'nagad' && restaurant.online_accept_nagad);
    if (!pm || !allowed) {
      toast.error('Select Payment Method (Enabled by Merchant))'); return;
    }
    if ((pm === 'bkash' || pm === 'nagad') && !form.payment_trx_id) {
      toast.error('Transaction ID Day'); return;
    }

    const payload = {
      restaurant_id: restaurant.id,
      customer_name: form.customer_name,
      customer_phone: form.customer_phone,
      customer_address: isPickup ? `[Pickup] ${restaurant.address || restaurant.name}` : customer_address,
      customer_lat: loc?.lat,
      customer_lng: loc?.lng,
      items: cart.items.map((c) => ({ ...c, line_total: c.unit_price * c.qty })),
      subtotal,
      distance_km: isPickup ? 0 : Number(distance.toFixed(2)),
      delivery_fee, platform_fee, total, rider_payout,
      payment_method: form.payment_method as 'cod' | 'bkash' | 'nagad',
      payment_trx_id: form.payment_trx_id || undefined,
      notes: form.notes || undefined,
      fulfillment_type: fulfillmentType,
      scheduled_for: isPreorder ? scheduledFor : null,
      group_code: extras.groupCode ?? null,
    };


    try {
      const data = await place.mutateAsync(payload);
      addRecentOrderCode(data.order_code);
      // Persist phone so "My Reviews" can find orders even if localStorage codes are cleared.
      try {
        const { setStoredCustomerPhone } = await import('@/hooks/useCustomerProfile');
        if (form.customer_phone) setStoredCustomerPhone(form.customer_phone);
      } catch { /* ignore */ }
      await markReferralConverted(form.customer_phone).catch(() => undefined);
      const selectedGreen = Object.entries(greenSkips).filter(([, checked]) => checked).map(([action]) => action);
      if (selectedGreen.length > 0 && engagementSettings?.green_enabled) {
        await Promise.all(selectedGreen.map((action_type) => greenAction.mutateAsync({
          phone: form.customer_phone,
          order_id: data.order_code,
          action_type,
          points_awarded: engagementSettings.green_points_per_skip || 5,
        }).catch(() => undefined)));
      }
      // Always remember this address locally (so next order auto-fills, even without login)
      if (!isPickup && (form.district || form.thana || form.house)) {
        saveAddress({
          label: saveThis ? 'Saved' : 'Latest',
          address: customer_address,
          name: form.customer_name,
          house: form.house, road: form.road, area: form.area,
          thana: form.thana, district: form.district,
          postcode: form.postcode, landmark: form.landmark,
          phone: form.customer_phone, lat: loc?.lat, lng: loc?.lng,
        });
      }
      // Sync to logged-in user profile for next-time auto-fill
      if (userProfile && !isPickup) {
        updateProfile.mutate({
          name: form.customer_name, phone: form.customer_phone,
          house: form.house, road: form.road, area: form.area,
          thana: form.thana, district: form.district,
          postcode: form.postcode, landmark: form.landmark,
          latitude: loc?.lat as any, longitude: loc?.lng as any,
        } as any);
      }
      if (couponDiscount > 0) consumeActiveCoupon();
      if (checkinApplied > 0) {
        try {
          const used = await redeemCheckinBalance(deviceId, checkinApplied);
          setCheckinBalance((b) => Math.max(0, b - used));
        } catch { /* non-blocking */ }
      }
      if (greenApplied > 0 && form.customer_phone) {
        try { await redeemGreenPoints(form.customer_phone, greenApplied, data.order_code); } catch { /* non-blocking */ }
      }
      if (promoCoupon && promoDiscount > 0) {
        try {
          await supabase.rpc('redeem_online_coupon', {
            _coupon_id: promoCoupon.coupon_id,
            _online_order_id: (data as any).order_id || null,
            _customer_phone: form.customer_phone,
            _discount_amount: promoDiscount,
          });
        } catch { /* non-blocking */ }
      }
      // Fire Purchase event (browser pixel + GA4 + server-side log + Meta CAPI via log_pixel_event)
      try {
        trackPurchase(
          (restaurant as any)?.fb_pixel_id ?? null,
          (restaurant as any)?.ga_measurement_id ?? null,
          { value: total, orderId: data.order_code, restaurantId: restaurant.id, customerPhone: form.customer_phone },
        );
      } catch { /* swallow */ }
      saveCart({ items: [] });
      clearExtras();
      toast.success('Order placed!');
      nav(`/order/track/${data.order_code}`);
    } catch (e: any) {
      // Offline / network failure → queue to IndexedDB outbox; background-sync will flush.
      const isNetwork = !navigator.onLine || /network|fetch|failed to fetch/i.test(e?.message || '');
      if (isNetwork) {
        try {
          const { enqueue } = await import('@/lib/offlineQueue');
          const client_uuid = crypto.randomUUID();
          const offlineCode = `OFF-${Date.now().toString(36).toUpperCase()}`;
          await enqueue({
            kind: 'online_order',
            payload: { ...payload, client_uuid, order_code: offlineCode },
            client_uuid,
            created_at: Date.now(),
          });
          addRecentOrderCode(offlineCode);
          saveCart({ items: [] });
          clearExtras();
          toast.success('📴 Offline — Order queued, will send when online');
          nav(`/order/track/${offlineCode}`);
          return;
        } catch { /* fall through to error */ }
      }
      toast.error(e.message || 'Order failed');
    }
  };

  return (
    <div className="min-h-screen bg-background pb-[calc(6rem+env(safe-area-inset-bottom))]">
      <RestaurantTrackingLoader restaurantId={restaurant?.id} fireOnMount={false} />
      <header className="bg-primary text-primary-foreground px-3 sm:px-4 py-3 sticky top-0 z-10 shadow-sm">
        <button onClick={() => nav(-1)} className="inline-flex items-center gap-1 text-xs sm:text-sm mb-1">
          <ArrowLeft className="h-4 w-4" /> Go Back
        </button>
        <h1 className="text-lg sm:text-xl font-bold">Checkout</h1>
      </header>

      <div className="container mx-auto px-3 sm:px-4 py-3 sm:py-4 space-y-3 sm:space-y-4 max-w-2xl">
        <Card>
          <CardHeader className="p-3 sm:p-4 pb-2"><CardTitle className="text-sm sm:text-base">How to Receive?</CardTitle></CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {([
                { v: 'delivery',  icon: '🛵', label: 'Delivery' },
                { v: 'pickup',    icon: '🛍️', label: 'Pickup' },
                { v: 'preorder_delivery', icon: '⏰', label: 'Pre-order' },
              ] as { v: FMode; icon: string; label: string; desc: string }[]).map((opt) => {
                const active = opt.v === 'preorder_delivery'
                  ? isPreorder
                  : fulfillmentType === opt.v;
                return (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => setFulfillmentType(opt.v)}
                    className={`min-h-[88px] p-2 rounded-lg border-2 text-center transition flex flex-col items-center justify-center gap-0.5 ${active ? 'border-primary bg-primary/10' : 'border-border bg-background'}`}
                  >
                    <div className="text-2xl sm:text-3xl leading-none">{opt.icon}</div>
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p className="text-[10px] text-muted-foreground leading-tight">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            {isPreorder && (
              <div className="space-y-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFulfillmentType('preorder_delivery')}
                    className={`h-10 rounded text-xs font-bold border-2 ${fulfillmentType === 'preorder_delivery' ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border'}`}
                  >🛵 Delivery</button>
                  <button
                    type="button"
                    onClick={() => setFulfillmentType('preorder_pickup')}
                    className={`h-10 rounded text-xs font-bold border-2 ${fulfillmentType === 'preorder_pickup' ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border'}`}
                  >🛍️ Pickup</button>
                </div>
                <div>
                  <Label className="text-xs">Desired Time? *</Label>
                  <Input
                    type="datetime-local"
                    className="h-11 text-base"
                    value={scheduledFor}
                    min={new Date(Date.now() + 5 * 60 * 1000).toISOString().slice(0, 16)}
                    onChange={(e) => setScheduledFor(e.target.value)}
                  />
                </div>
              </div>
            )}

            {isPickup && !isPreorder && (
              <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 space-y-1">
                <p>🛍️ After placing an order, a <b>10-digit pickup code + QR</b> Get</p>
                <p>Show code/QR at restaurant to pick up food.</p>
                <p className="pt-1 border-t border-purple-200">📍 Address: <b>{restaurant.address || '—'}</b></p>
              </div>
            )}

            {extras.groupCode && <p className="text-xs"><span className="bg-yellow-200 text-gray-900 px-2 py-0.5 rounded">Group · {extras.groupCode}</span></p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 sm:p-4 pb-2"><CardTitle className="text-sm sm:text-base">Your Info</CardTitle></CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Name *</Label>
                <Input className="h-11 text-base" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">Phone *</Label>
                <Input className="h-11 text-base" inputMode="tel" value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} placeholder="01XXXXXXXXX" />
              </div>
            </div>

            {!isPickup && (
              <>
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Delivery Address *</Label>
                  <RLink to="/order/account" className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> Manage Address
                  </RLink>
                </div>

                {profileAddresses.length === 0 ? (
                  <div className="rounded-lg border-2 border-dashed border-primary/40 bg-primary/5 p-4 text-center space-y-2">
                    <p className="text-sm font-semibold">No saved address</p>
                    <p className="text-[11px] text-muted-foreground">Save address once in profile — Auto-apply to future orders.</p>
                    <Button asChild size="sm" className="w-full">
                      <RLink to="/order/account">
                        <MapPin className="h-3.5 w-3.5 mr-1.5" /> Add address to profile
                      </RLink>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {profileAddresses.map((a) => {
                      const active = selectedAddrId === a.id;
                      const line = [a.house, a.road, a.area, a.thana, a.district, a.postcode].filter(Boolean).join(', ');
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => pickProfileAddress(a.id)}
                          className={`w-full text-left p-3 rounded-lg border-2 transition ${active ? 'border-primary bg-primary/10' : 'border-border bg-background hover:border-primary/40'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold flex items-center gap-1.5">
                              {a.is_default && <span className="text-amber-500">★</span>}
                              {a.label}
                            </p>
                            {active && <span className="text-[10px] bg-primary text-primary-foreground px-2 py-0.5 rounded-full font-semibold">Selected</span>}
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">{line || '—'}</p>
                          {a.phone && <p className="text-[11px] text-muted-foreground">📞 {a.phone}</p>}
                        </button>
                      );
                    })}
                    <RLink to="/order/account" className="block text-center text-xs text-primary hover:underline py-1">
                      + Add new address
                    </RLink>
                  </div>
                )}

                {customer_address && selectedAddrId && (
                  <div className="text-[11px] text-muted-foreground bg-muted/50 rounded p-2">
                    <span className="font-semibold">Full Address:</span> {customer_address}
                  </div>
                )}
              </>
            )}

            <div>
              <Label className="text-xs">Special Notes</Label>
              <Textarea className="text-base" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} placeholder="e.g., less spicy, extra sauce..." />
            </div>
          </CardContent>
        </Card>

        {engagementSettings?.green_enabled && (
          <Card>
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><Leaf className="h-4 w-4" /> Green Account</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {([
                ['no_plastic', 'No plastic cutlery'],
                ['no_tissue', 'No tissue needed'],
                ['no_cutlery', 'No extra cutlery'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 p-3 border rounded-lg cursor-pointer">
                  <span className="text-sm">{label}</span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    +{engagementSettings.green_points_per_skip || 5} Points
                    <input
                      type="checkbox"
                      checked={greenSkips[key]}
                      onChange={(e) => setGreenSkips({ ...greenSkips, [key]: e.target.checked })}
                      className="h-4 w-4"
                    />
                  </span>
                </label>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Coupon */}
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Ticket className="h-4 w-4" /> Coupon</CardTitle></CardHeader>
          <CardContent>
            {coupon ? (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2 rounded-lg border-2 border-dashed border-primary/40 bg-primary/5 p-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-base">🎟️</span>
                      <p className="font-bold text-sm truncate">{coupon.title || coupon.code}</p>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Code: <b>{coupon.code}</b></p>
                    <p className="text-xs mt-1">
                      {coupon.type === 'percent' && coupon.pct
                        ? <>{coupon.pct}% Discount{coupon.cap ? ` (Max ৳${coupon.cap})` : ''}</>
                        : <>৳{coupon.off} Discount</>}
                      {coupon.min > 0 && <> · Min ৳{coupon.min}</>}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => { setActiveCoupon(null); setCoupon(null); }}>Remove</Button>
                </div>
                {couponMismatch ? (
                  <p className="text-xs text-red-600 bg-red-50 rounded px-2 py-1.5">⚠️ Coupon for a different restaurant — Won't work on this order</p>
                ) : couponDiscount === 0 && subtotal < coupon.min ? (
                  <p className="text-xs text-orange-700 bg-orange-50 rounded px-2 py-1.5">More ৳{coupon.min - subtotal} Coupon will apply on adding</p>
                ) : couponDiscount > 0 ? (
                  <p className="text-xs text-green-700 bg-green-50 rounded px-2 py-1.5">✓ ৳{couponDiscount} Discount applied</p>
                ) : null}
              </div>
            ) : (
              <Button variant="outline" size="sm" asChild><Link to="/order">View Coupons</Link></Button>
            )}
          </CardContent>
        </Card>

        <OnlineCouponField
          restaurantId={restaurant.id}
          customerPhone={form.customer_phone}
          subtotal={subtotal}
          menuItemIds={cart.items.map((i: any) => i.menu_item_id).filter(Boolean)}
          value={promoCoupon}
          onChange={setPromoCoupon}
        />

        {(checkinBalance > 0 || Number(greenBal?.bdt || 0) > 0) && (
          <Card>
            <CardHeader className="p-3 sm:p-4 pb-2"><CardTitle className="text-sm sm:text-base">Use my credit</CardTitle></CardHeader>
            <CardContent className="p-3 sm:p-4 pt-0 space-y-2">
              {checkinBalance > 0 && (
                <label className="flex items-center justify-between gap-3 p-2 border rounded-lg cursor-pointer">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4" checked={useCheckin} onChange={(e) => setUseCheckin(e.target.checked)} />
                    <span className="text-sm">Check-in Balance</span>
                  </div>
                  <span className="text-sm font-bold text-amber-700">৳{checkinBalance}</span>
                </label>
              )}
              {Number(greenBal?.bdt || 0) > 0 && (
                <label className="flex items-center justify-between gap-3 p-2 border rounded-lg cursor-pointer">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4" checked={useGreen} onChange={(e) => setUseGreen(e.target.checked)} />
                    <span className="text-sm">Green Points ({greenBal?.points} pts)</span>
                  </div>
                  <span className="text-sm font-bold text-green-700">৳{greenBal?.bdt}</span>
                </label>
              )}
              {(useCheckin || useGreen) && (
                <p className="text-xs text-green-700">✓ Total ৳{checkinApplied + greenApplied} Credit will apply</p>
              )}
            </CardContent>
          </Card>
        )}


        <Card>
          <CardHeader className="p-3 sm:p-4 pb-2"><CardTitle className="text-sm sm:text-base">Payment</CardTitle></CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0 space-y-2">
            {restaurant.online_accept_cod && (
              <label className={`flex items-center gap-3 p-3 border-2 rounded-lg min-h-[52px] cursor-pointer ${form.payment_method === 'cod' ? 'border-primary bg-primary/5' : 'border-border'}`}>
                <input type="radio" name="pm" className="h-4 w-4" checked={form.payment_method === 'cod'} onChange={() => setForm({ ...form, payment_method: 'cod' })} />
                <span className="text-sm font-medium">💵 Cash on Delivery</span>
              </label>
            )}
            {restaurant.online_accept_bkash && (
              <label className={`flex items-center gap-3 p-3 border-2 rounded-lg min-h-[52px] cursor-pointer ${form.payment_method === 'bkash' ? 'border-primary bg-primary/5' : 'border-border'}`}>
                <input type="radio" name="pm" className="h-4 w-4" checked={form.payment_method === 'bkash'} onChange={() => setForm({ ...form, payment_method: 'bkash' })} />
                <span className="text-sm font-medium truncate">📱 bKash → {restaurant.bkash_number}</span>
              </label>
            )}
            {restaurant.online_accept_nagad && (
              <label className={`flex items-center gap-3 p-3 border-2 rounded-lg min-h-[52px] cursor-pointer ${form.payment_method === 'nagad' ? 'border-primary bg-primary/5' : 'border-border'}`}>
                <input type="radio" name="pm" className="h-4 w-4" checked={form.payment_method === 'nagad'} onChange={() => setForm({ ...form, payment_method: 'nagad' })} />
                <span className="text-sm font-medium truncate">📱 Nagad → {restaurant.nagad_number}</span>
              </label>
            )}
            {(form.payment_method === 'bkash' || form.payment_method === 'nagad') && (
              <div>
                <Label className="text-xs">Transaction ID *</Label>
                <Input className="h-11 text-base" inputMode="text" value={form.payment_trx_id} onChange={(e) => setForm({ ...form, payment_trx_id: e.target.value })} placeholder="TrxID" />
                <p className="text-xs text-muted-foreground mt-1">৳{total} Send money & enter TrxID</p>
              </div>
            )}
          </CardContent>
        </Card>

        {cart.restaurantId && (
          <SmartCartSuggestions restaurantId={cart.restaurantId} cart={cart.items as any} onAdd={handleAddSuggested} />
        )}

        <Card>
          <CardHeader className="p-3 sm:p-4 pb-2"><CardTitle className="text-sm sm:text-base">Order summary</CardTitle></CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0 space-y-1 text-sm">
            <SurgeBadge />
            {cart.items.map((c, i) => (
              <div key={i} className="flex justify-between gap-2"><span className="truncate">{c.name} × {c.qty}</span><span className="shrink-0">৳{c.unit_price * c.qty}</span></div>
            ))}
            <div className="border-t pt-2 mt-2 space-y-1">
              <div className="flex justify-between"><span>Subtotal</span><span>৳{subtotal}</span></div>
              {isPickup ? (
                <div className="flex justify-between text-muted-foreground"><span>Pickup</span><span>৳0</span></div>
              ) : (
                <div className="flex justify-between"><span>Delivery ({distance.toFixed(1)}km)</span><span>৳{delivery_fee}</span></div>
              )}
              {couponDiscount > 0 && <div className="flex justify-between text-green-600"><span>Coupon Off</span><span>-৳{couponDiscount}</span></div>}
              {promoDiscount > 0 && <div className="flex justify-between text-green-600"><span>Promo ({promoCoupon?.code})</span><span>-৳{promoDiscount}</span></div>}
              {checkinApplied > 0 && <div className="flex justify-between text-amber-700"><span>Check-in Balance</span><span>-৳{checkinApplied}</span></div>}
              {greenApplied > 0 && <div className="flex justify-between text-green-700"><span>Green Points</span><span>-৳{greenApplied}</span></div>}
              <div className="flex justify-between font-bold text-base pt-1 border-t"><span>Total</span><span>৳{total}</span></div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Sticky bottom submit — mobile-friendly */}
      <div className="fixed bottom-0 left-0 right-0 bg-background/95 backdrop-blur border-t z-20 px-3 sm:px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="container mx-auto max-w-2xl">
          <Button onClick={submit} disabled={place.isPending} className="w-full h-12 text-base font-bold">
            {place.isPending ? 'Ordering Now...' : `✅ Confirm Order (৳${total})`}
          </Button>
        </div>
      </div>

      <CustomerSignupModal
        open={signupOpen}
        onClose={() => setSignupOpen(false)}
        referralCode={localStorage.getItem('flavor_referral_code')}
        onSuccess={() => {
          const a = getCustomerAccount();
          if (a) setForm((f) => ({ ...f, customer_name: f.customer_name || a.name || '', customer_phone: f.customer_phone || a.phone }));
        }}
        title="Sign up to place order"
        description="Next order will be faster · Get offers & points"
      />
    </div>
  );
}
