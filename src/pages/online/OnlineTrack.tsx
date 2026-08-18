import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { useTrackOnlineOrder, useCancelOnlineOrder } from '@/hooks/useOnlineDelivery';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ArrowLeft, RefreshCw, X, RotateCw, Copy, MessageCircle, Loader2 } from 'lucide-react';
import { saveCart } from './OnlineRestaurant';
import { toast } from 'sonner';
import RiderTrackingMap from '@/components/customer/RiderTrackingMap';
import OrderReviewDialog from '@/components/online/OrderReviewDialog';
import { addRecentOrderCode, getRecentOrderCodes } from '@/lib/customerOrderHistory';
import DeliveryOtpCard from '@/components/customer/DeliveryOtpCard';
import RiderInfoCard from '@/components/customer/RiderInfoCard';
import { EnableCustomerPush } from '@/components/customer/EnableCustomerPush';
import { supabase } from '@/integrations/supabase/client';
import { getStoredCustomerPhone } from '@/hooks/useCustomerProfile';
import { RestaurantTrackingLoader } from '@/components/RestaurantTrackingLoader';

const STATUS = ['pending', 'confirmed', 'preparing', 'ready', 'picked_up', 'on_the_way', 'delivered'];
const STATUS_LABEL: Record<string, string> = {
  pending: '⏳ Pending', confirmed: '✅ Confirm', preparing: '👨‍🍳 Preparing',
  ready: '📦 Prepared', picked_up: '🛵 Pickup', on_the_way: '🛵 On the way', delivered: '✅ Delivered', cancelled: '❌ Cancel',
};
const ACTIVE_STATUSES = ['pending', 'confirmed', 'preparing', 'ready', 'picked_up', 'on_the_way'] as const;

export default function OnlineTrack() {
  const { code } = useParams<{ code: string }>();
  const trackingCode = code?.trim().toUpperCase();
  const nav = useNavigate();
  const [input, setInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [activeOrders, setActiveOrders] = useState<any[]>([]);
  const { data: order, isLoading, refetch, isRefetching } = useTrackOnlineOrder(trackingCode);
  const cancel = useCancelOnlineOrder();

  // Save tracked order code to localStorage so it appears in "My Reviews" after delivery.
  useEffect(() => { if (trackingCode) addRecentOrderCode(trackingCode); }, [trackingCode]);
  useEffect(() => {
    if (!order?.customer_phone) return;
    import('@/hooks/useCustomerProfile').then(({ setStoredCustomerPhone }) => {
      setStoredCustomerPhone(order.customer_phone);
    }).catch(() => undefined);
  }, [order?.customer_phone]);

  // No-code branch: fetch ALL active orders for this user. If 1 → redirect.
  // If >1 → show clickable cards. If 0 → show input form.
  useEffect(() => {
    if (trackingCode) return;
    let cancelled = false;
    (async () => {
      setSearching(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        const phone = getStoredCustomerPhone();
        const recent = getRecentOrderCodes();
        const filters: string[] = [];
        if (user?.id) filters.push(`user_id.eq.${user.id}`);
        if (phone) filters.push(`customer_phone.eq.${phone}`);
        if (recent.length) filters.push(`order_code.in.(${recent.slice(0, 20).map((c) => `"${c}"`).join(',')})`);
        if (filters.length === 0) { if (!cancelled) setSearching(false); return; }
        const { data } = await supabase
          .from('online_orders')
          .select('id,order_code,status,total,items,created_at,restaurant_id,fulfillment_type,customer_address')
          .in('status', ACTIVE_STATUSES as any)
          .or(filters.join(','))
          .order('created_at', { ascending: false })
          .limit(10);
        if (cancelled) return;
        const list = data || [];
        if (list.length === 1) {
          nav(`/order/track/${list[0].order_code}`, { replace: true });
          return;
        }
        setActiveOrders(list);
      } catch { /* ignore */ }
      if (!cancelled) setSearching(false);
    })();
    return () => { cancelled = true; };
  }, [trackingCode, nav]);

  if (!code) {
    return (
      <div className="min-h-screen bg-background p-4">
        <button onClick={() => nav(-1)} className="inline-flex items-center gap-1 text-sm mb-4"><ArrowLeft className="h-4 w-4" /> Go Back</button>
        <div className="max-w-md mx-auto space-y-4 mt-4">
          {searching && (
            <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching for ongoing order...
            </div>
          )}

          {!searching && activeOrders.length > 0 && (
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                  <h2 className="font-bold text-base">Ongoing Orders ({activeOrders.length})</h2>
                </div>
                <p className="text-xs text-muted-foreground -mt-1">Tap order for details</p>
                <div className="space-y-2">
                  {activeOrders.map((o: any) => {
                    const itemCount = Array.isArray(o.items) ? o.items.reduce((s: number, it: any) => s + (Number(it.qty) || 0), 0) : 0;
                    const firstItem = Array.isArray(o.items) && o.items[0]?.name ? o.items[0].name : '';
                    return (
                      <Link
                        key={o.id}
                        to={`/order/track/${o.order_code}`}
                        className="block border rounded-xl p-3 hover:bg-muted/40 active:opacity-80 transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-sm">{o.order_code}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {firstItem}{itemCount > 1 ? ` +${itemCount - 1} More` : ''}
                            </p>
                            {o.customer_address && (
                              <p className="text-[10px] text-muted-foreground truncate mt-0.5">📍 {o.customer_address}</p>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <span className="inline-block text-[10px] px-2 py-0.5 rounded-full bg-primary text-primary-foreground">
                              {STATUS_LABEL[o.status] || o.status}
                            </span>
                            <p className="font-bold text-sm mt-1">৳{o.total}</p>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-6 space-y-3">
              <h1 className="text-base font-bold">Track with code</h1>
              <Input placeholder="Order Code (e.g. ON-XXXXXX)" value={input} onChange={(e) => setInput(e.target.value.toUpperCase())} />
              <Button className="w-full" asChild disabled={!input}>
                <Link to={input ? `/order/track/${input}` : '#'}>Track</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }


  if (isLoading) return <p className="p-8 text-center">Loading...</p>;
  if (!order) return (
    <div className="p-8 text-center space-y-3">
      <p>Order not found</p>
      <Button asChild><Link to="/order/track">Try again</Link></Button>
    </div>
  );

  const stepIdx = STATUS.indexOf(order.status);
  const canCancel = order.status === 'pending';
  const canReorder = order.status === 'delivered' || order.status === 'cancelled';

  const onCancel = async () => {
    if (!confirm('Confirm order cancellation??')) return;
    try {
      const res: any = await cancel.mutateAsync(order.id);
      if (res?.refund_status === 'pending') {
        toast.success('Order cancelled. Payment refund pending. — Restaurant will refund shortly.');
      } else {
        toast.success('Order cancelled');
      }
      refetch();
    } catch (e: any) {
      toast.error(e.message || 'Could not cancel');
    }
  };

  const onReorder = () => {
    const items = (order.items as any[]).map((it) => ({
      menu_item_id: it.menu_item_id,
      name: it.name,
      unit_price: it.unit_price,
      qty: it.qty,
    }));
    saveCart({ restaurantId: order.restaurant_id, items });
    toast.success('Added to cart');
    nav('/order/checkout');
  };

  return (
    <div className="min-h-screen bg-background p-4 pb-12">
      <RestaurantTrackingLoader restaurantId={order.restaurant_id} />
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => nav(-1)} className="inline-flex items-center gap-1 text-sm"><ArrowLeft className="h-4 w-4" /> Go Back</button>
        <Button size="sm" variant="ghost" onClick={() => refetch()} disabled={isRefetching}>
          <RefreshCw className={`h-4 w-4 ${isRefetching ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      <div className="max-w-md mx-auto space-y-4">
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs text-muted-foreground">Order</p>
                <p className="font-bold text-lg">{order.order_code}</p>
                <p className="text-[11px] text-green-600 flex items-center gap-1 mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> Live tracking
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-primary text-primary-foreground text-sm">{STATUS_LABEL[order.status]}</span>
            </div>


            <div className="flex gap-2 pt-2">
              {canCancel && (
                <Button onClick={onCancel} variant="destructive" size="sm" className="flex-1" disabled={cancel.isPending}>
                  <X className="h-4 w-4 mr-1" /> Cancel
                </Button>
              )}
              {canReorder && (
                <Button onClick={onReorder} size="sm" className="flex-1">
                  <RotateCw className="h-4 w-4 mr-1" /> Order Again
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {order.status !== 'delivered' && order.status !== 'cancelled' && <EnableCustomerPush />}



        {order.status === 'delivered' && (
          <OrderReviewDialog
            orderId={order.id}
            restaurantId={order.restaurant_id}
            orderCode={order.order_code}
            items={order.items as any[]}
            restaurantName={(order as any).restaurants?.name}
            riderId={(order as any).rider_id}
            riderName={(order as any).rider_name || (order as any).riders?.name}
          />
        )}

        {/* 1. Live rider map (top) */}
        {(order as any).fulfillment_type === 'delivery' && order.status !== 'cancelled' && order.status !== 'delivered' && (
          <Card>
            <CardContent className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm">🛵 Rider live tracking</h3>
                <span className="text-[10px] text-green-600 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> Update every 15s
                </span>
              </div>
              <RiderTrackingMap
                restaurantId={order.restaurant_id}
                customerLat={(order as any).customer_lat ? Number((order as any).customer_lat) : null}
                customerLng={(order as any).customer_lng ? Number((order as any).customer_lng) : null}
                riderLat={(order as any).rider_lat ? Number((order as any).rider_lat) : null}
                riderLng={(order as any).rider_lng ? Number((order as any).rider_lng) : null}
                riderUpdatedAt={(order as any).rider_location_updated_at}
                etaMinutes={(order as any).rider_eta_minutes}
                height={280}
              />
              {(() => {
                const o: any = order;
                // Prefer rider live ETA; otherwise compute from created_at + prep + distance
                if (o.rider_eta_minutes != null && o.status === 'picked_up') {
                  const now = new Date();
                  const arrival = new Date(now.getTime() + o.rider_eta_minutes * 60000);
                  const fmt = (d: Date) => d.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true });
                  return (
                    <p className="text-xs text-center font-medium">
                      ⏱️ Estimated delivery: <span className="text-primary font-bold">~{o.rider_eta_minutes} Min</span>
                      <span className="block text-muted-foreground mt-0.5">({fmt(arrival)} Within)</span>
                    </p>
                  );
                }
                const created = new Date(o.created_at).getTime();
                const dist = Number(o.distance_km || 2);
                // Prep time depends on status: less remaining if already preparing/ready/picked_up
                const prepBase = 20;
                const prepRemaining =
                  o.status === 'pending' ? prepBase + 5 :
                  o.status === 'confirmed' ? prepBase :
                  o.status === 'preparing' ? Math.max(10, prepBase - 8) :
                  o.status === 'ready' ? 2 :
                  o.status === 'picked_up' ? 0 : prepBase;
                const travelMin = Math.max(5, Math.round(dist * 3));
                const minMin = prepRemaining + travelMin;
                const maxMin = minMin + 15;
                const base = o.status === 'picked_up' ? Date.now() : created;
                const minT = new Date(base + minMin * 60000);
                const maxT = new Date(base + maxMin * 60000);
                const fmt = (d: Date) => d.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true });
                return (
                  <div className="text-center bg-primary/5 border border-primary/20 rounded-lg p-2.5 space-y-0.5">
                    <p className="text-[11px] text-muted-foreground font-medium">⏱️ Estimated delivery time</p>
                    <p className="text-lg font-black text-primary">{fmt(minT)} — {fmt(maxT)}</p>
                    <p className="text-[10px] text-muted-foreground">Distance ~{dist} km · About {minMin}–{maxMin} Min</p>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        )}

        {/* Rider info card */}
        {(order as any).fulfillment_type === 'delivery'
          && (order as any).rider_id
          && order.status !== 'cancelled'
          && order.status !== 'delivered' && (
          <RiderInfoCard orderCode={order.order_code} />
        )}

        {/* Chat buttons — restaurant + rider always on one row for delivery */}
        {order.status !== 'cancelled' && order.status !== 'delivered' && (
          (order as any).fulfillment_type === 'delivery' ? (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="w-full h-12 text-xs sm:text-sm px-2"
                onClick={() => nav(`/order/track/${order.order_code}/chat/owner`)}
              >
                <MessageCircle className="h-4 w-4 mr-1.5 shrink-0" />
                Restaurant Inbox
              </Button>
              <Button
                variant="outline"
                className="w-full h-12 text-xs sm:text-sm px-2"
                disabled={!(order as any).rider_id}
                onClick={() => nav(`/order/track/${order.order_code}/chat/rider`)}
                title={!(order as any).rider_id ? 'Rider not assigned yet' : undefined}
              >
                <MessageCircle className="h-4 w-4 mr-1.5 shrink-0" />
                Rider Inbox
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              className="w-full justify-start h-12"
              onClick={() => nav(`/order/track/${order.order_code}/chat/owner`)}
            >
              <MessageCircle className="h-4 w-4 mr-2" />
              Talk to the restaurant
            </Button>
          )
        )}

        {/* 2. Pickup code card */}
        {(order as any).pickup_code && order.status !== 'cancelled' && (() => {
          const pcode: string = (order as any).pickup_code;
          const formatted = pcode.length >= 8 ? `${pcode.slice(0, 4)}-${pcode.slice(4)}` : pcode;
          const verified = !!(order as any).pickup_verified_at;
          return (
            <Card className={`border-2 ${verified ? 'border-green-500 bg-green-50' : 'border-primary bg-primary/5'}`}>
              <CardContent className="p-4 text-center space-y-3">
                <p className="text-xs font-bold text-primary">🛍️ Pickup Code — Show on restaurant</p>
                <div className="inline-block bg-white p-3 rounded-lg border-2 border-primary/30">
                  <QRCodeSVG value={`PICKUP:${order.order_code}:${pcode}`} size={180} />
                </div>
                <div className="space-y-1">
                  <p className="text-2xl sm:text-3xl font-black tracking-[0.2em] text-primary font-mono break-all">{formatted}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => { navigator.clipboard.writeText(pcode); toast.success('Code Copied'); }}
                  >
                    <Copy className="h-3.5 w-3.5 mr-1" /> Copy Code
                  </Button>
                </div>
                <p className={`text-xs font-medium ${verified ? 'text-green-700' : 'text-muted-foreground'}`}>
                  {verified ? '✅ Pickup completed' : '👉 Show this QR/code at restaurant to get your food'}
                </p>
              </CardContent>
            </Card>
          );
        })()}

        {/* Delivery OTP — show to customer */}
        {(order as any).fulfillment_type === 'delivery'
          && (order as any).delivery_otp
          && order.status !== 'delivered'
          && order.status !== 'cancelled' && (
          <DeliveryOtpCard
            orderCode={order.order_code}
            otp={(order as any).delivery_otp}
            expiresAt={(order as any).delivery_otp_expires_at}
            onRefreshed={refetch}
          />
        )}



        {/* 3. Items + totals */}
        <Card>
          <CardContent className="p-4 space-y-1 text-sm">
            <h3 className="font-medium mb-2">Item</h3>
            {(order.items as any[]).map((it, i) => (
              <div key={i} className="flex justify-between"><span>{it.name} × {it.qty}</span><span>৳{it.line_total}</span></div>
            ))}
            <div className="border-t pt-2 mt-2 space-y-1">
              <div className="flex justify-between"><span>Subtotal</span><span>৳{order.subtotal}</span></div>
              <div className="flex justify-between"><span>Delivery</span><span>৳{order.delivery_fee}</span></div>
              {Number((order as any).discount || 0) > 0 && (
                <div className="flex justify-between text-green-600"><span>Discount</span><span>-৳{(order as any).discount}</span></div>
              )}
              <div className="flex justify-between font-bold"><span>Total</span><span>৳{order.total}</span></div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 text-sm space-y-1">
            <p><strong>{order.customer_name}</strong> — {order.customer_phone}</p>
            <p className="text-muted-foreground">{order.customer_address}</p>
            <p className="text-xs">Payment: {order.payment_method.toUpperCase()} {order.payment_trx_id ? `(${order.payment_trx_id})` : ''}</p>
          </CardContent>
        </Card>

      </div>
    </div>
  );
}
