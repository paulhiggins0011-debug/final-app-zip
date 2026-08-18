import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Activity, CheckCircle2, XCircle, RefreshCw, Pencil, Trash2, Zap, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import {
  trackPageView, trackViewContent, trackAddToCart,
  trackInitiateCheckout, trackPurchase,
} from '@/lib/trackingEvents';

type Restaurant = {
  id: string; name: string;
  fb_pixel_id: string | null; ga_measurement_id: string | null; gtm_container_id: string | null;
  fb_tracking_code: string | null; google_tracking_code: string | null;
  fb_capi_access_token: string | null;
  tracking_active: boolean | null;
};

type EventRow = {
  id: number; restaurant_id: string | null; event_name: string;
  value_bdt: number | null; fired_at: string; status: string;
};

type Health = 'healthy' | 'stale' | 'broken' | 'no_events' | 'no_ids' | 'paused';
const healthLabel = (h: Health) =>
  h === 'healthy' ? 'Healthy' : h === 'stale' ? 'Stale (>24h)' : h === 'broken' ? 'Broken' :
  h === 'paused' ? 'Paused' : h === 'no_ids' ? 'No IDs' : 'No events';


export default function AdminPixelAnalytics() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [days, setDays] = useState(7);
  const [editing, setEditing] = useState<Restaurant | null>(null);

  const { data: restaurants = [] } = useQuery({
    queryKey: ['admin-pixel-restaurants'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('restaurants')
        .select('id,name,fb_pixel_id,ga_measurement_id,gtm_container_id,fb_tracking_code,google_tracking_code,tracking_active')
        .order('name');
      if (error) throw error;
      return (data || []) as Restaurant[];
    },
  });

  const { data: summary = [], refetch, isFetching } = useQuery({
    queryKey: ['admin-pixel-events-summary', days],
    queryFn: async () => {
      // Server-side aggregation — one row per restaurant, not raw events
      const { data, error } = await (supabase as any).rpc('admin_pixel_event_summary', { days_back: days });
      if (error) throw error;
      return (data || []) as Array<{
        restaurant_id: string | null; total: number; purchases: number;
        revenue: number; failed: number; last_at: string | null; last_success_at: string | null;
      }>;
    },
  });

  // Keep `events` name for downstream code-paths that expected per-event rows; now an empty array
  const events: EventRow[] = [];

  const perRestaurant = useMemo(() => {
    const map = new Map<string, { total: number; purchases: number; revenue: number; failed: number; lastAt?: string; lastSuccessAt?: string }>();
    for (const s of summary) {
      const key = s.restaurant_id || '__platform__';
      map.set(key, {
        total: Number(s.total),
        purchases: Number(s.purchases),
        revenue: Number(s.revenue),
        failed: Number(s.failed),
        lastAt: s.last_at || undefined,
        lastSuccessAt: s.last_success_at || undefined,
      });
    }
    return map;
  }, [summary]);

  const computeHealth = (r: Restaurant, stat?: { total: number; failed: number; lastSuccessAt?: string }): Health => {
    const hasAny = !!(r.fb_pixel_id || r.ga_measurement_id || r.gtm_container_id || r.fb_tracking_code || r.google_tracking_code);
    if (!hasAny) return 'no_ids';
    if (r.tracking_active === false) return 'paused';
    if (!stat || stat.total === 0) return 'no_events';
    const failRatio = stat.failed / stat.total;
    if (failRatio > 0.5) return 'broken';
    if (!stat.lastSuccessAt) return 'broken';
    const ageMs = Date.now() - new Date(stat.lastSuccessAt).getTime();
    if (ageMs > 24 * 3600_000) return 'stale';
    return 'healthy';
  };


  const filtered = restaurants.filter((r) =>
    !search || r.name.toLowerCase().includes(search.toLowerCase())
  );

  const totals = events.length;
  const purchases = events.filter((e) => /purchase/i.test(e.event_name)).length;
  const revenue = events
    .filter((e) => /purchase/i.test(e.event_name))
    .reduce((s, e) => s + Number(e.value_bdt || 0), 0);

  const toggleActive = async (r: Restaurant, next: boolean) => {
    const { error } = await supabase.from('restaurants').update({ tracking_active: next }).eq('id', r.id);
    if (error) return toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    toast({ title: next ? '✅ Tracking ON' : '⏸️ Tracking OFF', description: r.name });
    qc.invalidateQueries({ queryKey: ['admin-pixel-restaurants'] });
    qc.invalidateQueries({ queryKey: ['restaurant-tracking-pixels', r.id] });
  };

  const clearIds = async (r: Restaurant) => {
    if (!confirm(`Delete all pixel IDs for ${r.name}?`)) return;
    const { error } = await supabase.from('restaurants').update({
      fb_pixel_id: null, ga_measurement_id: null, gtm_container_id: null,
      fb_tracking_code: null, google_tracking_code: null,
    }).eq('id', r.id);
    if (error) return toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    toast({ title: '🗑️ Pixel IDs cleared', description: r.name });
    qc.invalidateQueries({ queryKey: ['admin-pixel-restaurants'] });
    qc.invalidateQueries({ queryKey: ['restaurant-tracking-pixels', r.id] });
  };

  const testFire = async (r: Restaurant) => {
    const pixelId = r.fb_pixel_id?.trim() || null;
    const gaId = r.ga_measurement_id?.trim() || null;
    if (!pixelId && !gaId) {
      return toast({ title: 'No pixel IDs', description: 'Add a Facebook Pixel or GA4 ID first.', variant: 'destructive' });
    }
    if (r.tracking_active === false) {
      return toast({ title: 'Tracking is OFF', description: 'Enable the toggle first.', variant: 'destructive' });
    }
    const orderId = `test_${Date.now()}`;
    trackPageView(pixelId, gaId, r.id);
    trackViewContent(pixelId, gaId, { name: `TEST_VIEW_${r.name}`, price: 50, itemId: 'test_view', restaurantId: r.id });
    trackAddToCart(pixelId, gaId, { name: 'TEST_ITEM', price: 100, quantity: 1, itemId: 'test_item', restaurantId: r.id });
    trackInitiateCheckout(pixelId, gaId, { value: 100, numItems: 1, restaurantId: r.id });
    trackPurchase(pixelId, gaId, { value: 100, orderId, restaurantId: r.id });
    try {
      await supabase.functions.invoke('meta-capi', {
        body: {
          restaurant_id: r.id, event_name: 'Purchase',
          event_id: orderId, value: 100, currency: 'BDT', order_id: orderId,
          test: 'TEST12345', page_url: window.location.href,
        },
      });
    } catch { /* logged server-side */ }
    toast({
      title: '🔥 Test events fired',
      description: `${r.name}: PageView + ViewContent + AddToCart + InitiateCheckout + Purchase (browser + CAPI). Refresh below to see logs.`,
    });
    setTimeout(() => refetch(), 1500);
  };

  return (
    <div className="container mx-auto p-4 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold">📊 Pixel & Ads Analytics</h1>
          <p className="text-sm text-muted-foreground">
            Per-restaurant Facebook Pixel + GA4 + GTM — edit IDs, toggle ON/OFF, and fire test events.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="border rounded px-2 py-1 text-sm"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={1}>Last 24h</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
          <Button size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard icon={<Activity className="w-4 h-4" />} label="Total events" value={totals.toLocaleString()} />
        <StatCard icon={<CheckCircle2 className="w-4 h-4 text-green-600" />} label="Purchase events" value={purchases.toLocaleString()} />
        <StatCard icon="৳" label="Revenue tracked" value={`৳${revenue.toLocaleString()}`} />
        <StatCard
          icon={<Badge variant="secondary">{restaurants.filter((r) => r.fb_pixel_id || r.ga_measurement_id || r.fb_tracking_code || r.google_tracking_code).length}</Badge>}
          label="Restaurants with pixels"
          value={`${restaurants.length} total`}
        />
      </div>

      <GlobalSettingsCard />


      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-base">
            <span>Per-restaurant pixel management</span>
            <Input
              placeholder="Search restaurant..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-xs"
            />
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="text-left">
                  <th className="p-3">Restaurant</th>
                  <th className="p-3">Active</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Health</th>
                  <th className="p-3">FB Pixel</th>
                  <th className="p-3">GA4</th>
                  <th className="p-3">GTM</th>
                  <th className="p-3 text-right">Events</th>
                  <th className="p-3 text-right">Purchases</th>
                  <th className="p-3 text-right">Revenue</th>
                  <th className="p-3">Last event</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const stat = perRestaurant.get(r.id);
                  const hasAny = !!(r.fb_pixel_id || r.ga_measurement_id || r.gtm_container_id || r.fb_tracking_code || r.google_tracking_code);
                  const hasBuiltInIds = !!(r.fb_pixel_id || r.ga_measurement_id || r.gtm_container_id);
                  const recent = stat?.lastAt ? new Date(stat.lastAt) : null;
                  const isOn = r.tracking_active !== false;
                  const healthy = hasAny && isOn && stat && stat.total > 0;
                  const health = computeHealth(r, stat);
                  const healthBadge =
                    health === 'healthy' ? <Badge className="bg-green-500 hover:bg-green-500 gap-1"><CheckCircle2 className="w-3 h-3" /> Healthy</Badge> :
                    health === 'stale' ? <Badge className="bg-amber-500 hover:bg-amber-500 gap-1">Stale &gt;24h</Badge> :
                    health === 'broken' ? <Badge variant="destructive" className="gap-1"><XCircle className="w-3 h-3" /> Broken</Badge> :
                    health === 'paused' ? <Badge variant="secondary">Paused</Badge> :
                    health === 'no_ids' ? <Badge variant="outline">No IDs</Badge> :
                    <Badge variant="secondary">No events</Badge>;
                  return (
                    <tr key={r.id} className="border-t">
                      <td className="p-3 font-medium">{r.name}</td>
                      <td className="p-3">
                        <Switch checked={isOn} onCheckedChange={(v) => toggleActive(r, v)} />
                      </td>
                      <td className="p-3">
                        {!hasAny ? (
                          <Badge variant="outline" className="gap-1"><XCircle className="w-3 h-3" /> No IDs</Badge>
                        ) : !isOn ? (
                          <Badge variant="secondary" className="gap-1">Paused</Badge>
                        ) : healthy ? (
                          <Badge className="bg-green-500 hover:bg-green-500 gap-1"><CheckCircle2 className="w-3 h-3" /> Active</Badge>
                        ) : (
                          <Badge variant="secondary" className="gap-1">Configured, no events</Badge>
                        )}
                      </td>
                      <td className="p-3" title={stat?.lastSuccessAt ? `Last success: ${new Date(stat.lastSuccessAt).toLocaleString()} · ${stat.failed}/${stat.total} failed` : 'No success yet'}>
                        {healthBadge}
                      </td>
                      <td className="p-3 font-mono text-xs">{mask(r.fb_pixel_id)}</td>
                      <td className="p-3 font-mono text-xs">{mask(r.ga_measurement_id)}</td>
                      <td className="p-3 font-mono text-xs">{mask(r.gtm_container_id)}</td>
                      <td className="p-3 text-right">{stat?.total || 0}</td>
                      <td className="p-3 text-right">{stat?.purchases || 0}</td>
                      <td className="p-3 text-right">৳{Math.round(stat?.revenue || 0).toLocaleString()}</td>
                      <td className="p-3 text-xs text-muted-foreground whitespace-nowrap">
                        {recent ? recent.toLocaleString() : '—'}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => setEditing(r)} title="Edit IDs">
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" disabled={!hasBuiltInIds || !isOn} onClick={() => testFire(r)} title="Test fire pixel + CAPI">
                            <Zap className="w-3.5 h-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" disabled={!hasAny} onClick={() => clearIds(r)} title="Delete all IDs" className="text-destructive hover:text-destructive">
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr><td colSpan={12} className="p-6 text-center text-muted-foreground">No restaurants found</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Recent events</CardTitle></CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 sticky top-0">
                <tr className="text-left">
                  <th className="p-2">When</th>
                  <th className="p-2">Restaurant</th>
                  <th className="p-2">Event</th>
                  <th className="p-2 text-right">Value</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {events.slice(0, 200).map((e) => {
                  const r = restaurants.find((x) => x.id === e.restaurant_id);
                  return (
                    <tr key={e.id} className="border-t">
                      <td className="p-2 whitespace-nowrap">{new Date(e.fired_at).toLocaleString()}</td>
                      <td className="p-2">{r?.name || (e.restaurant_id ? '—' : 'Platform')}</td>
                      <td className="p-2 font-mono">{e.event_name}</td>
                      <td className="p-2 text-right">{e.value_bdt ? `৳${Math.round(e.value_bdt)}` : ''}</td>
                      <td className="p-2">
                        {e.status === 'success'
                          ? <Badge className="bg-green-500 hover:bg-green-500">ok</Badge>
                          : <Badge variant="destructive">{e.status}</Badge>}
                      </td>
                    </tr>
                  );
                })}
                {events.length === 0 && (
                  <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No events in this window</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {editing && (
        <EditDialog
          restaurant={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            qc.invalidateQueries({ queryKey: ['admin-pixel-restaurants'] });
            qc.invalidateQueries({ queryKey: ['restaurant-tracking-pixels', editing.id] });
            qc.invalidateQueries({ queryKey: ['admin-restaurant-tracking', editing.id] });
          }}
        />
      )}
    </div>
  );
}

function EditDialog({ restaurant, onClose, onSaved }: { restaurant: Restaurant; onClose: () => void; onSaved: () => void }) {
  const [fb, setFb] = useState(restaurant.fb_pixel_id || '');
  const [ga, setGa] = useState(restaurant.ga_measurement_id || '');
  const [gtm, setGtm] = useState(restaurant.gtm_container_id || '');
  const [fbCode, setFbCode] = useState(restaurant.fb_tracking_code || '');
  const [googleCode, setGoogleCode] = useState(restaurant.google_tracking_code || '');
  const [capi, setCapi] = useState('');
  const [saving, setSaving] = useState(false);

  // fb_capi_access_token is server-protected; load via RPC for admins.
  useEffect(() => {
    (async () => {
      const { data } = await (supabase as any).rpc('get_restaurant_capi_token', { _restaurant_id: restaurant.id });
      setCapi((data as string | null) || '');
    })();
  }, [restaurant.id]);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from('restaurants').update({
      fb_pixel_id: fb.trim() || null,
      ga_measurement_id: ga.trim() || null,
      gtm_container_id: gtm.trim() || null,
      fb_tracking_code: fbCode.trim() || null,
      google_tracking_code: googleCode.trim() || null,
      fb_capi_access_token: capi.trim() || null,
    }).eq('id', restaurant.id);
    setSaving(false);
    if (error) return toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
    toast({ title: '✅ Tracking saved', description: `${restaurant.name}-এর pixel IDs আপডেট হয়েছে।` });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit pixel IDs — {restaurant.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs">Facebook Pixel ID</Label>
            <Input value={fb} onChange={(e) => setFb(e.target.value)} placeholder="123456789012345" inputMode="numeric" />
          </div>
          <div>
            <Label className="text-xs">Meta CAPI Access Token (optional)</Label>
            <Input type="password" value={capi} onChange={(e) => setCapi(e.target.value)} placeholder="EAA…" />
            <p className="text-[10px] text-muted-foreground mt-1">
              Per-restaurant Conversion API token. Leave blank to use the global token from Global Settings.
            </p>
          </div>
          <div>
            <Label className="text-xs">GA4 Measurement ID</Label>
            <Input value={ga} onChange={(e) => setGa(e.target.value)} placeholder="G-XXXXXXXXXX" />
          </div>
          <div>
            <Label className="text-xs">GTM Container ID</Label>
            <Input value={gtm} onChange={(e) => setGtm(e.target.value)} placeholder="GTM-XXXXXXX" />
          </div>
          <div>
            <Label className="text-xs">Facebook / Meta custom header code</Label>
            <Textarea
              value={fbCode} onChange={(e) => setFbCode(e.target.value)}
              placeholder={'<script>/* Meta code */</script>'} rows={4}
              className="font-mono text-xs mt-1"
            />
          </div>
          <div>
            <Label className="text-xs">Google custom header code</Label>
            <Textarea
              value={googleCode} onChange={(e) => setGoogleCode(e.target.value)}
              placeholder={'<script>/* GA / GTM / Ads code */</script>'} rows={4}
              className="font-mono text-xs mt-1"
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Leave a field blank to remove that ID. Save below applies instantly to both scan-menu and online-order flows.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>
            <Save className="w-4 h-4 mr-2" />
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GlobalSettingsCard() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['admin-global-tracking-settings'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('platform_settings')
        .select('fb_pixel_id, ga_measurement_id, gtm_container_id, fb_tracking_code, google_tracking_code, fb_capi_access_token, tracking_enabled')
        .eq('id', 1).maybeSingle();
      if (error) throw error;
      return data as any;
    },
  });

  const [enabled, setEnabled] = useState(true);
  const [fb, setFb] = useState('');
  const [ga, setGa] = useState('');
  const [gtm, setGtm] = useState('');
  const [fbCode, setFbCode] = useState('');
  const [googleCode, setGoogleCode] = useState('');
  const [capi, setCapi] = useState('');
  const [saving, setSaving] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useMemo(() => {
    if (!data || hydrated) return;
    setEnabled(data.tracking_enabled !== false);
    setFb(data.fb_pixel_id || '');
    setGa(data.ga_measurement_id || '');
    setGtm(data.gtm_container_id || '');
    setFbCode(data.fb_tracking_code || '');
    setGoogleCode(data.google_tracking_code || '');
    setCapi(data.fb_capi_access_token || '');
    setHydrated(true);
  }, [data, hydrated]);

  const persist = async (patch: Record<string, unknown>) => {
    const { error } = await (supabase.from('platform_settings') as any).update(patch).eq('id', 1);
    if (error) toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
    else qc.invalidateQueries({ queryKey: ['admin-global-tracking-settings'] });
    qc.invalidateQueries({ queryKey: ['platform-tracking-pixels'] });
  };

  const saveAll = async () => {
    setSaving(true);
    await persist({
      fb_pixel_id: fb.trim() || null,
      ga_measurement_id: ga.trim() || null,
      gtm_container_id: gtm.trim() || null,
      fb_tracking_code: fbCode.trim() || null,
      google_tracking_code: googleCode.trim() || null,
      fb_capi_access_token: capi.trim() || null,
      tracking_enabled: enabled,
    });
    setSaving(false);
    toast({ title: '✅ Global tracking saved', description: 'Applies platform-wide.' });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between text-base">
          <span>🌐 Global tracking settings</span>
          <div className="flex items-center gap-2 text-sm font-normal">
            <span className={enabled ? 'text-green-600' : 'text-muted-foreground'}>
              {enabled ? 'Tracking ON' : 'Tracking PAUSED'}
            </span>
            <Switch
              checked={enabled}
              onCheckedChange={async (v) => { setEnabled(v); await persist({ tracking_enabled: v }); toast({ title: v ? '✅ Tracking enabled' : '⏸️ Tracking paused', description: 'Master switch — affects all restaurants.' }); }}
              disabled={isLoading}
            />
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xs text-muted-foreground mb-3">
          Master switch + platform-wide fallback IDs. Each restaurant can override with its own IDs below. CAPI access token here is used when a restaurant doesn't have its own.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Global Facebook Pixel ID</Label>
            <Input value={fb} onChange={(e) => setFb(e.target.value)} placeholder="123456789012345" inputMode="numeric" disabled={isLoading} />
          </div>
          <div>
            <Label className="text-xs">Global Meta CAPI Access Token</Label>
            <Input type="password" value={capi} onChange={(e) => setCapi(e.target.value)} placeholder="EAA…" disabled={isLoading} />
          </div>
          <div>
            <Label className="text-xs">Global GA4 Measurement ID</Label>
            <Input value={ga} onChange={(e) => setGa(e.target.value)} placeholder="G-XXXXXXXXXX" disabled={isLoading} />
          </div>
          <div>
            <Label className="text-xs">Global GTM Container ID</Label>
            <Input value={gtm} onChange={(e) => setGtm(e.target.value)} placeholder="GTM-XXXXXXX" disabled={isLoading} />
          </div>
          <div>
            <Label className="text-xs">Global Facebook / Meta custom header code</Label>
            <Textarea
              value={fbCode} onChange={(e) => setFbCode(e.target.value)}
              placeholder={'<script>/* Meta Pixel / CAPI code */</script>'}
              rows={4} disabled={isLoading} className="font-mono text-xs mt-1"
            />
          </div>
          <div>
            <Label className="text-xs">Global Google custom header code</Label>
            <Textarea
              value={googleCode} onChange={(e) => setGoogleCode(e.target.value)}
              placeholder={'<script>/* GA / GTM / Google Ads code */</script>'}
              rows={4} disabled={isLoading} className="font-mono text-xs mt-1"
            />
          </div>
        </div>
        <div className="flex justify-end mt-3">
          <Button onClick={saveAll} disabled={saving || isLoading}>
            <Save className="w-4 h-4 mr-2" />
            {saving ? 'Saving...' : 'Save global settings'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function StatCard({ icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">{icon} {label}</div>
        <div className="text-2xl font-bold mt-1">{value}</div>
      </CardContent>
    </Card>
  );
}

function mask(v: string | null): string {
  if (!v) return '—';
  if (v.length <= 6) return v;
  return v.slice(0, 4) + '••••' + v.slice(-3);
}
