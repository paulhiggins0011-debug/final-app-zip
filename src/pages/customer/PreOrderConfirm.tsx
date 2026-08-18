import { useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, Clock, Package, MapPin, Hourglass, XCircle } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { getBestPublicOrigin } from '@/lib/publicUrl';
import { RestaurantTrackingLoader } from '@/components/RestaurantTrackingLoader';

const getPreOrderSnapshotKey = (orderId: string) => `flavor_preorder_confirm_${orderId}`;

const PreOrderConfirm = () => {
  const { slug, orderId } = useParams<{ slug: string; orderId: string }>();
  const { t, i18n } = useTranslation();

  const PAYMENT_LABEL: Record<string, string> = {
    not_required: t('preorder.payNotRequired'),
    paid_pending_verify: t('preorder.payPendingVerify'),
    verified: t('preorder.payVerified'),
    rejected: t('preorder.payRejected'),
  };

  const snapshot = useMemo(() => {
    if (!orderId) return null;
    try {
      const raw = sessionStorage.getItem(getPreOrderSnapshotKey(orderId));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [orderId]);

  const { data: order, isLoading } = useQuery({
    queryKey: ['preorder-confirm', orderId],
    enabled: !!orderId,
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('orders')
        .select('id, restaurant_id, table_number, customer_name, customer_phone, status, total, platform_fee, order_type, scheduled_at, pickup_code, payment_method, payment_status, picked_up_at, created_at, order_items(id, name, price, quantity)')
        .eq('id', orderId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const resolvedOrder = order ?? snapshot;

  if (isLoading && !resolvedOrder) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">{t('preorder.loading')}</div>;
  }

  if (!resolvedOrder) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">{t('preorder.orderNotFound')}</div>;
  }

  const isTakeaway = resolvedOrder.order_type === 'pre_order_takeaway';
  const pickupUrl = `${getBestPublicOrigin()}/r/${slug}/pickup/${resolvedOrder.pickup_code}`;

  let statusBadge = <Badge className="bg-yellow-500/20 text-yellow-700 dark:text-yellow-400"><Hourglass className="w-3 h-3 mr-1" /> {t('preorder.pending')}</Badge>;
  if (resolvedOrder.payment_status === 'verified' || (resolvedOrder.payment_status === 'pending' && resolvedOrder.status !== 'cancelled')) {
    statusBadge = <Badge className="bg-green-500/20 text-green-700 dark:text-green-400"><CheckCircle2 className="w-3 h-3 mr-1" /> {t('preorder.confirmedBadge')}</Badge>;
  }
  if (resolvedOrder.payment_status === 'rejected' || resolvedOrder.status === 'cancelled') {
    statusBadge = <Badge className="bg-destructive/20 text-destructive"><XCircle className="w-3 h-3 mr-1" /> {t('preorder.rejected')}</Badge>;
  }

  const locale = i18n.language === 'bn' ? 'bn-BD' : 'en-US';

  return (
    <div className="min-h-screen bg-background p-4 max-w-md mx-auto space-y-4">
      <RestaurantTrackingLoader restaurantId={resolvedOrder.restaurant_id} />
      <div className="text-center pt-6">
        <div className="inline-flex p-4 rounded-full bg-primary/10 mb-3">
          {isTakeaway ? <Package className="w-10 h-10 text-primary" /> : <MapPin className="w-10 h-10 text-primary" />}
        </div>
        <h1 className="text-2xl font-extrabold">{t('preorder.orderReceived')}</h1>
        <p className="text-xs text-muted-foreground mt-1">{t('preorder.smsHint')}</p>
        <p className="text-muted-foreground text-sm mt-2">{statusBadge}</p>
      </div>

      {isTakeaway && resolvedOrder.pickup_code && (
        <Card className="p-6 text-center bg-primary/5 border-primary/30">
          <p className="text-sm font-bold mb-3">{t('preorder.showQr')}</p>
          <div className="inline-block bg-white p-4 rounded-xl">
            <QRCodeCanvas value={pickupUrl} size={180} />
          </div>
          <p className="text-3xl font-extrabold tracking-widest mt-3 font-mono">{resolvedOrder.pickup_code}</p>
          <p className="text-xs text-muted-foreground mt-2">{t('preorder.screenshotHint')}</p>
        </Card>
      )}

      <Card className="p-4 space-y-2">
        <div className="flex items-center gap-2 text-sm">
          <Clock className="w-4 h-4 text-primary" />
          <span className="font-bold">{isTakeaway ? t('preorder.pickupTimeShort') : t('preorder.arrivalTimeShort')}</span>
          <span>{new Date(resolvedOrder.scheduled_at).toLocaleString(locale)}</span>
        </div>
        {!isTakeaway && (
          <div className="flex items-center gap-2 text-sm">
            <MapPin className="w-4 h-4 text-primary" />
            <span className="font-bold">{t('preorder.table')}:</span>
            <span>{resolvedOrder.table_number}</span>
          </div>
        )}
        <div className="text-sm">
          <span className="font-bold">{t('preorder.paymentShort')}</span> {PAYMENT_LABEL[resolvedOrder.payment_status]} ({resolvedOrder.payment_method})
        </div>
      </Card>

      <Card className="p-4">
        <h3 className="font-bold mb-2">{t('preorder.orderShort')}</h3>
        {resolvedOrder.order_items?.map((it: { id?: string; name: string; quantity: number; price: number }, idx: number) => (
          <div key={it.id ?? `${it.name}-${idx}`} className="flex justify-between text-sm py-1">
            <span>{it.name} × {it.quantity}</span>
            <span>৳{it.price * it.quantity}</span>
          </div>
        ))}
        <div className="flex justify-between font-bold pt-2 border-t mt-2">
          <span>{t('preorder.total')}</span><span>৳{resolvedOrder.total}</span>
        </div>
      </Card>

      {resolvedOrder.payment_status === 'paid_pending_verify' && (
        <Card className="p-4 bg-yellow-500/10 border-yellow-500/30 dark:bg-yellow-500/20">
          <p className="text-sm">{t('preorder.verifyingMsg')}</p>
        </Card>
      )}

      <Link to={`/r/${slug}/t/1`}>
        <Button variant="outline" className="w-full">{t('preorder.backToMenuBtn')}</Button>
      </Link>
    </div>
  );
};

export default PreOrderConfirm;
