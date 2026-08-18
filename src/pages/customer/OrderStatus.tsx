import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { getDeviceId } from '@/lib/customerDevice';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Check, Clock, ChefHat, Bell, Utensils, XCircle, Loader2, RefreshCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { RestaurantTrackingLoader } from '@/components/RestaurantTrackingLoader';

type OrderRow = {
  id: string;
  restaurant_id: string;
  status: 'pending' | 'confirmed' | 'preparing' | 'ready' | 'served' | 'cancelled';
  order_type: string;
  table_number: number;
  total: number;
  customer_name: string;
  pickup_code: string | null;
  scheduled_at: string | null;
  created_at: string;
  payment_status: string;
};

type OrderItem = {
  id: string;
  name: string;
  price: number;
  quantity: number;
};

type StatusResponse = {
  success?: boolean;
  error?: string;
  order?: OrderRow;
  items?: OrderItem[];
};

const STAGE_KEYS: { key: OrderRow['status']; labelKey: string; icon: typeof Check }[] = [
  { key: 'pending', labelKey: 'order.stagePlaced', icon: Clock },
  { key: 'confirmed', labelKey: 'order.stageAccepted', icon: Check },
  { key: 'preparing', labelKey: 'order.stagePreparing', icon: ChefHat },
  { key: 'ready', labelKey: 'order.stageReady', icon: Bell },
  { key: 'served', labelKey: 'order.stageServed', icon: Utensils },
];

const stageIndex = (s: OrderRow['status']) => STAGE_KEYS.findIndex((x) => x.key === s);

const OrderStatus = () => {
  const { t } = useTranslation();
  const { slug, orderId } = useParams<{ slug: string; orderId: string }>();
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(Date.now());

  const formatRemaining = (ms: number) => {
    const min = Math.max(0, Math.ceil(ms / 60000));
    if (min <= 1) return t('order.almostNow');
    return t('order.aboutMin', { min });
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const { data: statusPayload, isLoading, refetch } = useQuery({
    queryKey: ['customer-order-status', orderId, tick],
    enabled: !!orderId,
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc('get_customer_order_status', {
        _order_id: orderId!,
        _device_id: getDeviceId(),
      });
      if (error) throw error;
      return (data ?? null) as StatusResponse | null;
    },
  });

  const order = statusPayload?.success ? statusPayload.order ?? null : null;
  const items = statusPayload?.success ? statusPayload.items ?? [] : [];

  const { data: restaurant } = useQuery({
    queryKey: ['order-status-restaurant', order?.restaurant_id],
    enabled: !!order?.restaurant_id,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('restaurants_public')
        .select('id, name, primary_color, logo_url, fb_pixel_id, ga_measurement_id')
        .eq('id', order!.restaurant_id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!orderId) return;
    const channel = supabase
      .channel(`order-status-${orderId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` }, () => {
        setTick((t) => t + 1);
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [orderId]);

  const cancelled = order?.status === 'cancelled';
  const currentIdx = useMemo(() => (order ? stageIndex(order.status) : -1), [order]);

  const estimate = useMemo(() => {
    if (!order || cancelled) return null;
    if (order.status === 'ready') return t('order.alreadyReady');
    if (order.status === 'served') return t('order.complete');

    if (order.scheduled_at) {
      const scheduled = new Date(order.scheduled_at).getTime();
      if (scheduled > now) return t('order.startsIn', { time: formatRemaining(scheduled - now) });
    }

    const created = new Date(order.created_at).getTime();
    const targetMinutes: Record<OrderRow['status'], number> = {
      pending: 22,
      confirmed: 14,
      preparing: 7,
      ready: 0,
      served: 0,
      cancelled: 0,
    };
    const readyAt = created + targetMinutes[order.status] * 60000;
    return formatRemaining(readyAt - now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, cancelled, now, t]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 gap-3 text-center">
        <XCircle className="w-12 h-12 text-muted-foreground" />
        <p className="font-bold">{t('order.notFoundLong')}</p>
        <p className="text-sm text-muted-foreground">{t('order.invalidLink')}</p>
        <Button onClick={() => navigate(slug ? `/r/${slug}` : '/')}>{t('order.backToMenu')}</Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-12">
      <RestaurantTrackingLoader restaurantId={restaurant?.id} />
      <header className="sticky top-0 z-20 bg-background/95 backdrop-blur border-b border-border px-4 py-3 flex items-center gap-3">
        <Link to={slug ? `/r/${slug}` : '/'} aria-label="Back">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-extrabold truncate">{restaurant?.name ?? t('order.trackTitle')}</h1>
          <p className="text-xs text-muted-foreground">{t('order.orderNumber')}{order.id.slice(0, 8).toUpperCase()}</p>
        </div>
        <Button size="icon" variant="ghost" onClick={() => refetch()} aria-label="Refresh">
          <RefreshCcw className="w-4 h-4" />
        </Button>
      </header>

      <div className="p-4 space-y-4 max-w-xl mx-auto">
        <Card className={cn('p-5', cancelled ? 'bg-destructive/10 border-destructive/30' : 'bg-primary/5 border-primary/20')}>
          <div className="flex items-start gap-3">
            {cancelled ? (
              <XCircle className="w-8 h-8 text-destructive shrink-0" />
            ) : currentIdx >= STAGE_KEYS.length - 1 ? (
              <Check className="w-8 h-8 text-primary shrink-0" />
            ) : (
              <Loader2 className="w-8 h-8 text-primary animate-spin shrink-0" />
            )}
            <div className="flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-extrabold text-lg">
                  {cancelled ? t('order.cancelledHeader') : (currentIdx >= 0 ? t(STAGE_KEYS[currentIdx].labelKey) : t('order.processing'))}
                </h2>
                {!cancelled && <Badge variant="secondary">Live</Badge>}
              </div>
              <p className="text-sm text-muted-foreground mt-0.5">
                {cancelled
                  ? t('order.cantAcceptDesc')
                  : currentIdx === 0
                    ? t('order.waitConfirm')
                    : currentIdx === STAGE_KEYS.length - 1
                      ? t('order.completedThanks')
                      : t('order.autoRefresh')}
              </p>

              {!cancelled && estimate && (
                <div className="mt-3 inline-flex items-center gap-2 bg-background border border-border rounded-lg px-3 py-1.5">
                  <Clock className="w-4 h-4 text-primary" />
                  <span className="text-sm font-semibold">{t('order.readyEstimate')}: {estimate}</span>
                </div>
              )}

              {order.pickup_code && (
                <div className="mt-3 inline-flex items-center gap-2 bg-background border border-border rounded-lg px-3 py-1.5">
                  <span className="text-xs text-muted-foreground">{t('order.pickupCode')}:</span>
                  <span className="font-mono font-bold text-base">{order.pickup_code}</span>
                </div>
              )}
            </div>
          </div>
        </Card>

        {!cancelled && (
          <Card className="p-5">
            <h3 className="font-bold mb-4">{t('order.timeline')}</h3>
            <ol className="space-y-4">
              {STAGE_KEYS.map((s, i) => {
                const Icon = s.icon;
                const done = i < currentIdx;
                const active = i === currentIdx;
                const pending = i > currentIdx;
                return (
                  <li key={s.key} className="flex gap-3 relative">
                    {i < STAGE_KEYS.length - 1 && (
                      <span
                        aria-hidden
                        className={cn('absolute left-4 top-9 bottom-[-1rem] w-0.5', done ? 'bg-primary' : 'bg-border')}
                      />
                    )}
                    <div
                      className={cn(
                        'w-8 h-8 rounded-full flex items-center justify-center shrink-0 border-2 transition-colors',
                        done && 'bg-primary border-primary text-primary-foreground',
                        active && 'bg-primary/15 border-primary text-primary animate-pulse',
                        pending && 'bg-muted border-border text-muted-foreground'
                      )}
                    >
                      {done ? <Check className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                    </div>
                    <div className="flex-1 pt-0.5">
                      <p className={cn('font-semibold text-sm', pending && 'text-muted-foreground')}>{t(s.labelKey)}</p>
                    </div>
                    {active && <Badge variant="secondary" className="self-start">{t('order.now')}</Badge>}
                  </li>
                );
              })}
            </ol>
          </Card>
        )}

        {order.payment_status === 'not_required' &&
         order.order_type === 'dine_in' &&
         !['cancelled', 'served'].includes(order.status) && (
          <Card className="p-4 bg-amber-50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900">
            <div className="flex items-start gap-3">
              <div className="text-2xl shrink-0">💰</div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-amber-900 dark:text-amber-200 text-sm">{t('order.keepBill')}</p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5 leading-snug">
                  {t('order.keepBillDesc')}
                </p>
              </div>
            </div>
          </Card>
        )}

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">{t('order.summary')}</h3>
            {order.order_type === 'dine_in' && <Badge variant="outline">{t('customer.table')} {order.table_number}</Badge>}
          </div>
          {items.map((it) => (
            <div key={it.id} className="flex justify-between text-sm gap-3">
              <span className="truncate">{it.name} × {it.quantity}</span>
              <span className="tabular-nums">৳{Number(it.price) * it.quantity}</span>
            </div>
          ))}
          <div className="flex justify-between font-bold pt-2 border-t border-border">
            <span>{t('order.total')}</span><span className="tabular-nums">৳{order.total}</span>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" className="h-11" onClick={() => refetch()}>{t('order.refreshNow')}</Button>
          <Button className="h-11" onClick={() => navigate(slug ? `/r/${slug}/t/${order.table_number}` : '/')}>{t('order.backToMenu')}</Button>
        </div>
      </div>
    </div>
  );
};

export default OrderStatus;
