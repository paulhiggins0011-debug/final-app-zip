import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Target, Save, Zap } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { trackPageView, trackAddToCart, trackPurchase } from '@/lib/trackingEvents';

/**
 * Per-restaurant tracking pixels — admin sets these so a specific restaurant's
 * QR scans / menu views / orders fire to its own Meta + Google accounts in
 * addition to the global platform pixel.
 */
export const RestaurantTrackingPixelsCard = ({ restaurantId, restaurantName }: { restaurantId: string; restaurantName?: string }) => {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['admin-restaurant-tracking', restaurantId],
    enabled: !!restaurantId,
    queryFn: async () => {
      const { data } = await supabase.from('restaurants')
        .select('fb_pixel_id, ga_measurement_id, gtm_container_id, fb_tracking_code, google_tracking_code')
        .eq('id', restaurantId).maybeSingle();
      return data as {
        fb_pixel_id: string | null; ga_measurement_id: string | null; gtm_container_id: string | null;
        fb_tracking_code: string | null; google_tracking_code: string | null;
      } | null;
    },
  });

  const [fb, setFb] = useState('');
  const [ga, setGa] = useState('');
  const [gtm, setGtm] = useState('');
  const [fbCode, setFbCode] = useState('');
  const [googleCode, setGoogleCode] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    setFb(data.fb_pixel_id || '');
    setGa(data.ga_measurement_id || '');
    setGtm(data.gtm_container_id || '');
    setFbCode(data.fb_tracking_code || '');
    setGoogleCode(data.google_tracking_code || '');
  }, [data]);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from('restaurants').update({
      fb_pixel_id: fb.trim() || null,
      ga_measurement_id: ga.trim() || null,
      gtm_container_id: gtm.trim() || null,
      fb_tracking_code: fbCode.trim() || null,
      google_tracking_code: googleCode.trim() || null,
    }).eq('id', restaurantId);
    setSaving(false);
    if (error) return toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
    toast({ title: '✅ Tracking saved', description: `${restaurantName || 'Restaurant'}-এর QR scan এখন এই pixel-এ track হবে।` });
    qc.invalidateQueries({ queryKey: ['admin-restaurant-tracking', restaurantId] });
    qc.invalidateQueries({ queryKey: ['restaurant-tracking-pixels', restaurantId] });
  };

  return (
    <Card className="p-4 border-primary/20">
      <div className="flex items-start gap-3 mb-3">
        <div className="w-10 h-10 rounded-lg bg-primary/10 grid place-items-center shrink-0">
          <Target className="w-5 h-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-bold">Restaurant Tracking Pixels</h3>
          <p className="text-xs text-muted-foreground">
             শুধু এই restaurant-এর জন্য Facebook/Google ID এবং সম্পূর্ণ header code দিতে পারবেন। QR scan, menu, review, spin, checkout ও order page-এ এই tracking চলবে। Global tracking-ও পাশাপাশি চলবে।
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
        <div>
          <Label className="text-xs">Facebook / Meta custom header code</Label>
          <Textarea
            value={fbCode} onChange={(e) => setFbCode(e.target.value)}
            placeholder={'<script>/* restaurant Meta code */</script>'}
            rows={5} disabled={isLoading} className="font-mono text-xs mt-1"
          />
        </div>
        <div>
          <Label className="text-xs">Google custom header code</Label>
          <Textarea
            value={googleCode} onChange={(e) => setGoogleCode(e.target.value)}
            placeholder={'<script>/* restaurant GA / GTM code */</script>'}
            rows={5} disabled={isLoading} className="font-mono text-xs mt-1"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <Label className="text-xs flex items-center gap-1">
            <span className="text-blue-600 font-bold">f</span> Facebook Pixel ID
          </Label>
          <Input value={fb} onChange={(e) => setFb(e.target.value)} placeholder="123456789012345" disabled={isLoading} inputMode="numeric" />
        </div>
        <div>
          <Label className="text-xs flex items-center gap-1">
            <span className="text-orange-500 font-bold">G</span> GA4 Measurement ID
          </Label>
          <Input value={ga} onChange={(e) => setGa(e.target.value)} placeholder="G-XXXXXXXXXX" disabled={isLoading} />
        </div>
        <div>
          <Label className="text-xs flex items-center gap-1">
            <span className="text-green-600 font-bold">T</span> GTM Container ID
          </Label>
          <Input value={gtm} onChange={(e) => setGtm(e.target.value)} placeholder="GTM-XXXXXXX" disabled={isLoading} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mt-3">
        <Button onClick={save} disabled={saving || isLoading} className="w-full md:w-auto">
          <Save className="w-4 h-4 mr-2" />
          {saving ? 'Saving...' : 'Save Restaurant Pixels'}
        </Button>
        <Button
          variant="outline"
          disabled={!fb && !ga}
          onClick={async () => {
            const pixelId = fb.trim() || null;
            const gaId = ga.trim() || null;
            // 1) Browser-side test fire (Meta Test Events + GA DebugView)
            trackPageView(pixelId, gaId, restaurantId);
            trackAddToCart(pixelId, gaId, { name: 'TEST_ITEM', price: 100, itemId: 'test_item', restaurantId });
            const orderId = `test_${Date.now()}`;
            trackPurchase(pixelId, gaId, { value: 100, orderId, restaurantId });
            // 2) Server-side CAPI test fire with matching event_id for dedup
            try {
              await supabase.functions.invoke('meta-capi', {
                body: {
                  restaurant_id: restaurantId, event_name: 'Purchase',
                  event_id: orderId, value: 100, currency: 'BDT', order_id: orderId,
                  test: 'TEST12345', page_url: window.location.href,
                },
              });
            } catch { /* logged server-side */ }
            toast({
              title: '🔥 Test events fired',
              description: 'Check Meta Events Manager → Test Events tab, GA4 DebugView, and Pixel Analytics page.',
            });
          }}
        >
          <Zap className="w-4 h-4 mr-2" /> Test Fire (Pixel + CAPI)
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground mt-2">
        Events fired: <b>PageView</b> (QR scan), <b>ViewContent</b> (item দেখা), <b>AddToCart</b>, <b>Purchase</b> (order placed)। Owner এই setting দেখতে পাবে না।
      </p>
    </Card>
  );
};
