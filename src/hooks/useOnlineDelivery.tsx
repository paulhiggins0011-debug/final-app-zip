import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

/** Haversine distance in km */
export const haversineKm = (
  lat1: number, lng1: number, lat2: number, lng2: number,
): number => {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};

/* ============ OWNER: online-enabled menu items ============ */
export const useOnlineMenu = (restaurantId?: string) => {
  return useQuery({
    queryKey: ['online-menu', restaurantId],
    enabled: !!restaurantId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('menu_items')
        .select('id,name,name_bn,price,category,image,is_available,is_online_enabled,online_price,online_image,online_description')
        .eq('restaurant_id', restaurantId!)
        .order('category')
        .order('name');
      if (error) throw error;
      return data || [];
    },
  });
};

export const useUpdateMenuOnline = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<{ is_online_enabled: boolean; online_price: number | null; online_image: string | null; online_description: string | null }> }) => {
      const { error } = await supabase.from('menu_items').update(patch as never).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['online-menu'] }),
  });
};

/* ============ OWNER: online orders ============ */
export const useOnlineOrders = (restaurantId?: string) => {
  const qc = useQueryClient();

  useEffect(() => {
    if (!restaurantId) return;
    const channelName = `online_orders_${restaurantId}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const ch = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'online_orders', filter: `restaurant_id=eq.${restaurantId}` },
        (payload) => {
          const row: any = payload.new ?? payload.old;
          if (row?.id && payload.eventType !== 'DELETE') {
            qc.setQueryData<any[]>(['online-orders', restaurantId], (prev) => {
              if (!prev) return prev;
              const exists = prev.some((o) => o.id === row.id);
              return exists
                ? prev.map((o) => (o.id === row.id ? { ...o, ...row } : o))
                : [row, ...prev].slice(0, 200);
            });
          }
          qc.invalidateQueries({ queryKey: ['online-orders', restaurantId] });
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [restaurantId, qc]);

  return useQuery({
    queryKey: ['online-orders', restaurantId],
    enabled: !!restaurantId,
    staleTime: 0,
    refetchInterval: 30_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: 'always',
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('online_orders_full')
        .select('id, restaurant_id, order_code, customer_name, customer_phone, customer_address, customer_lat, customer_lng, items, subtotal, distance_km, delivery_fee, platform_fee, total, payment_method, payment_trx_id, payment_received, status, notes, rider_id, rider_assigned_at, picked_up_at, delivered_at, created_at, updated_at, source, entry_user_id, delivery_charge, fulfillment_type, scheduled_for, group_code, pickup_code, pickup_verified_at, rider_lat, rider_lng, rider_location_updated_at, rider_eta_minutes, rider_payout, assignment_attempts, rider_phone, cancelled_by, cancelled_at, refund_status, delivery_otp, delivery_otp_expires_at, on_the_way_at, delivery_proof_url, service_type, service_details, was_late, user_id, customer_eta_notified_stage, batch_id, batch_sequence, surge_multiplier_applied, fraud_flags, expected_eta_minutes, actual_delivery_minutes, delivered_lat, delivered_lng, client_uuid')
        .eq('restaurant_id', restaurantId!)
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return data || [];
    },
  });
};

export const useUpdateOnlineOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: any }) => {
      const { error } = await supabase.from('online_orders').update(patch as never).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['online-orders'] }),
  });
};

/* ============ OWNER: restaurant online settings ============ */
export const useUpdateRestaurantOnline = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: any }) => {
      const { error } = await supabase.from('restaurants').update(patch as never).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['owner-restaurants'] }),
  });
};

/* ============ PUBLIC: online-enabled restaurants ============ */
export const usePublicOnlineRestaurants = () => {
  const qc = useQueryClient();

  // Real-time: when any restaurant toggles online_enabled, refetch immediately
  useEffect(() => {
    const ch = supabase
      .channel('public-online-restaurants-rt')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'restaurants' },
        () => {
          qc.invalidateQueries({ queryKey: ['public-online-restaurants'] });
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);

  return useQuery({
    queryKey: ['public-online-restaurants'],
    staleTime: 20_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('restaurants')
        .select('id,name,slug,logo_url,banner_url,tagline,address,phone,latitude,longitude,online_enabled,online_service_radius_km,online_delivery_fee_per_km,online_min_order_amount,online_cover_image,online_categories,online_accept_bkash,online_accept_nagad,online_accept_cod,bkash_number,nagad_number')
        .eq('online_enabled', true);
      if (error) throw error;
      return data || [];
    },
  });
};

export const usePublicRestaurantBySlug = (slug?: string) => {
  return useQuery({
    queryKey: ['public-online-restaurant', slug],
    enabled: !!slug,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('restaurants')
        .select('id,name,slug,logo_url,banner_url,tagline,address,phone,latitude,longitude,online_enabled,online_service_radius_km,online_delivery_fee_per_km,online_min_order_amount,online_cover_image,online_accept_bkash,online_accept_nagad,online_accept_cod,bkash_number,nagad_number,primary_color,online_promo_sections,fb_pixel_id,ga_measurement_id')
        .eq('slug', slug!)
        .eq('online_enabled', true)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
};

export const usePublicOnlineMenu = (restaurantId?: string) => {
  return useQuery({
    queryKey: ['public-online-menu', restaurantId],
    enabled: !!restaurantId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('menu_items')
        .select('id,name,name_bn,category,price,online_price,image,online_image,online_description,description')
        .eq('restaurant_id', restaurantId!)
        .eq('is_online_enabled', true)
        .eq('is_available', true)
        .order('category')
        .order('name');
      if (error) throw error;
      return data || [];
    },
  });
};

/* ============ PUBLIC: all online menu items across restaurants ============ */
export const usePublicOnlineMenuItems = () => {
  return useQuery({
    queryKey: ['public-online-menu-items'],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('menu_items')
        .select('id,name,name_bn,category,price,online_price,image,online_image,online_description,restaurant_id,restaurants!inner(id,slug,name,online_enabled,online_categories,online_min_order_amount,latitude,longitude)')
        .eq('is_online_enabled', true)
        .eq('is_available', true)
        .eq('restaurants.online_enabled', true)
        .limit(500);
      if (error) throw error;
      return data || [];
    },
  });
};

/* ============ PUBLIC: aggregate restaurant stats ============ */
export interface RestaurantStats {
  rating: number;
  review_count: number;
  monthly_sales: number;
  avg_delivery_min: number;
}
export const useRestaurantStats = (restaurantId?: string) => {
  return useQuery({
    queryKey: ['restaurant-public-stats', restaurantId],
    enabled: !!restaurantId,
    staleTime: 60_000,
    queryFn: async (): Promise<RestaurantStats> => {
      const { data, error } = await supabase.rpc('get_restaurant_public_stats', {
        p_restaurant_id: restaurantId!,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return {
        rating: Number(row?.rating ?? 0),
        review_count: Number(row?.review_count ?? 0),
        monthly_sales: Number(row?.monthly_sales ?? 0),
        avg_delivery_min: Number(row?.avg_delivery_min ?? 0),
      };
    },
  });
};

/* ============ PUBLIC: place order + track ============ */
export interface OnlineOrderItem {
  menu_item_id: string;
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface PlaceOnlineOrderInput {
  restaurant_id: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  customer_lat?: number;
  customer_lng?: number;
  items: OnlineOrderItem[];
  subtotal: number;
  distance_km?: number;
  delivery_fee: number;
  platform_fee: number;
  total: number;
  rider_payout?: number;
  payment_method: 'bkash' | 'nagad' | 'cod';
  payment_trx_id?: string;
  notes?: string;
  fulfillment_type?: 'delivery' | 'pickup' | 'preorder_delivery' | 'preorder_pickup';
  scheduled_for?: string | null;
  group_code?: string | null;
}

export const usePlaceOnlineOrder = () =>
  useMutation({
    mutationFn: async (input: PlaceOnlineOrderInput) => {
      // Basic ad-hoc rate limit per phone: max 5 orders / 5 minutes
      try {
        const { checkRateLimit } = await import('./useRateLimit');
        const allowed = await checkRateLimit(`order:${input.customer_phone}`, 5, 300);
        if (!allowed) {
          throw new Error('অনেক বেশি order চেষ্টা করা হয়েছে — কিছুক্ষণ পরে আবার চেষ্টা করুন');
        }
      } catch (e: any) {
        if (e?.message?.includes('অনেক বেশি')) throw e;
        // rate-limit infra error → fail open
      }

      // Attach user_id so the order is linked to a customer account when signed in.
      // This survives browser/localStorage clears and works across devices.
      const { data: sess } = await supabase.auth.getUser();
      const payload: any = { ...input };
      if (sess?.user?.id) payload.user_id = sess.user.id;

      const { data, error } = await supabase
        .from('online_orders')
        .insert(payload as never)
        .select('id,order_code')
        .single();
      if (error) throw error;
      return data;
    },
  });

export const useTrackOnlineOrder = (code?: string) => {
  const qc = useQueryClient();
  const latestStatusRef = useRef<string | undefined>();
  const query = useQuery({
    queryKey: ['track-online-order', code],
    enabled: !!code,
    refetchInterval: 30_000, // safety net; realtime is primary
    queryFn: async () => {
      // Use online_orders base table (has public USING(true) RLS policy for customers).
      // online_orders_full view is restricted to owner/rider/admin — customers can't access it.
      // rider_payout column is revoked from anon/authenticated so we omit it here.
      const { data, error } = await (supabase as any)
        .from('online_orders')
        .select('id, restaurant_id, order_code, customer_name, customer_phone, customer_address, customer_lat, customer_lng, items, subtotal, distance_km, delivery_fee, platform_fee, total, payment_method, payment_trx_id, payment_received, status, notes, rider_id, rider_assigned_at, picked_up_at, delivered_at, created_at, updated_at, source, entry_user_id, delivery_charge, fulfillment_type, scheduled_for, group_code, pickup_code, pickup_verified_at, rider_lat, rider_lng, rider_location_updated_at, rider_eta_minutes, assignment_attempts, rider_phone, cancelled_by, cancelled_at, refund_status, delivery_otp, delivery_otp_expires_at, on_the_way_at, delivery_proof_url, service_type, service_details, was_late, user_id, customer_eta_notified_stage, batch_id, batch_sequence, surge_multiplier_applied, fraud_flags, expected_eta_minutes, actual_delivery_minutes, delivered_lat, delivered_lng, client_uuid')
        .eq('order_code', code!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    latestStatusRef.current = (query.data as any)?.status;
  }, [query.data]);

  // Realtime: subscribe to UPDATE on this order_code so status changes appear instantly.
  useEffect(() => {
    if (!code) return;
    const channelName = `track_${code}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const ch = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'online_orders', filter: `order_code=eq.${code}` },
        (payload) => {
          const prev = latestStatusRef.current;
          const next = (payload.new as any)?.status;
          latestStatusRef.current = next;
          qc.setQueryData(['track-online-order', code], payload.new);
          if (prev && next && prev !== next) {
            const label: Record<string, string> = {
              confirmed: 'অর্ডার কনফার্ম হয়েছে ✅',
              preparing: 'খাবার তৈরি হচ্ছে 👨‍🍳',
              ready: 'খাবার প্রস্তুত 📦',
              picked_up: 'রাইডার রওনা দিয়েছে 🛵',
              delivered: 'ডেলিভার্ড ✅',
              cancelled: 'অর্ডার বাতিল ❌',
            };
            toast.success(label[next] || `স্ট্যাটাস: ${next}`);
            try { new Audio('/notification.mp3').play().catch(() => {}); } catch { /* ignore */ }
          }
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [code, qc]);

  return query;
};

export const useCancelOnlineOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await (supabase as any).rpc('customer_cancel_online_order', { p_order_id: id });
      if (error) throw error;
      return data as { ok: boolean; refund_status: string };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['track-online-order'] });
      qc.invalidateQueries({ queryKey: ['online-orders'] });
    },
  });
};

/** Lightweight status-only fetch for multiple order codes (Orders tab). */
export const useOrderStatuses = (codes: string[]) => {
  return useQuery({
    queryKey: ['order-statuses', codes.join(',')],
    enabled: codes.length > 0,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('online_orders')
        .select('order_code,status,total,created_at,restaurant_id,items')
        .in('order_code', codes);
      if (error) throw error;
      const map: Record<string, any> = {};
      (data || []).forEach((d: any) => { map[d.order_code] = d; });
      return map;
    },
  });
};
