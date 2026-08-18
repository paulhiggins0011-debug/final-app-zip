import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Minus, Plus, ShoppingCart } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { useCustomerCart, type CustomerMenuItem } from '@/lib/customerCart';
import { imgCard } from '@/lib/imageTransform';
import { RestaurantTrackingLoader } from '@/components/RestaurantTrackingLoader';
import { trackViewContent } from '@/lib/trackingEvents';
import { toast } from '@/hooks/use-toast';

type PublicRestaurant = {
  id: string;
  name: string;
  slug: string;
  primary_color: string | null;
  logo_url: string | null;
  fb_pixel_id: string | null;
  ga_measurement_id: string | null;
  is_approved: boolean | null;
  is_suspended: boolean | null;
};

const CustomerItemDetail = () => {
  const { slug, tableNum, itemId } = useParams<{ slug: string; tableNum: string; itemId: string }>();
  const navigate = useNavigate();
  const { items, addItem, updateQuantity, getItemCount, setContext } = useCustomerCart();

  const { data: restaurant, isLoading: restaurantLoading } = useQuery({
    queryKey: ['public-item-detail-restaurant', slug],
    enabled: !!slug,
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from('restaurants_public')
        .select('id, name, slug, primary_color, logo_url, fb_pixel_id, ga_measurement_id, is_approved, is_suspended')
        .eq('slug', slug!).maybeSingle();
      if (error) throw error;
      return data as PublicRestaurant | null;
    },
  });

  const { data: item, isLoading: itemLoading } = useQuery({
    queryKey: ['public-item-detail', restaurant?.id, itemId],
    enabled: !!restaurant?.id && !!itemId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('menu_items')
        .select('id, restaurant_id, name, name_bn, description, price, category, image, is_available, is_hot_deal, meal_periods, weather_tags, created_at')
        .eq('id', itemId!)
        .eq('restaurant_id', restaurant!.id)
        .eq('is_available', true)
        .maybeSingle();
      if (error) throw error;
      return data as CustomerMenuItem | null;
    },
  });

  useEffect(() => {
    if (!restaurant || !slug || !tableNum) return;
    setContext(restaurant.id, slug, Number(tableNum) || 1);
  }, [restaurant, slug, tableNum, setContext]);

  useEffect(() => {
    if (!restaurant || !item) return;
    trackViewContent(restaurant.fb_pixel_id, restaurant.ga_measurement_id, {
      name: item.name,
      price: Number(item.price),
      itemId: item.id,
      restaurantId: restaurant.id,
    });
  }, [restaurant, item]);

  const brandColor = restaurant?.primary_color || '#D6246E';
  const quantity = items
    .filter((cartItem) => cartItem.id === item?.id)
    .reduce((total, cartItem) => total + cartItem.quantity, 0);
  const itemCount = getItemCount();
  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(`/r/${slug}/t/${tableNum}`);
  };

  if (restaurantLoading || itemLoading) {
    return <div className="min-h-screen grid place-items-center bg-background text-sm text-muted-foreground">Loading item...</div>;
  }

  if (!restaurant || !item || restaurant.is_suspended || restaurant.is_approved === false) {
    return (
      <div className="min-h-screen bg-background p-4">
        <Button variant="ghost" onClick={goBack} className="gap-2">
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <div className="min-h-[70vh] grid place-items-center text-center text-muted-foreground">
          <p>This item is currently unavailable.</p>
        </div>
      </div>
    );
  }

  const addToCart = () => {
    addItem(item);
    toast({ title: `${item.name} added`, description: 'Added to your order.' });
  };

  return (
    <div className="min-h-screen bg-background pb-28">
      <RestaurantTrackingLoader restaurantId={restaurant.id} />
      <div className="max-w-md mx-auto">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b bg-background/90 px-4 py-3 backdrop-blur-lg">
          <Button variant="ghost" size="icon" onClick={goBack} aria-label="Back to menu">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{restaurant.name}</p>
            <p className="text-[11px] text-muted-foreground">Item details</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => navigate(`/r/${slug}/t/${tableNum}/review`)} aria-label="Open cart">
            <ShoppingCart className="w-5 h-5" />
            {itemCount > 0 && <span className="absolute mt-[-18px] ml-5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">{itemCount}</span>}
          </Button>
        </header>

        <main>
          {item.image ? (
            <img src={imgCard(item.image)} alt={item.name} className="aspect-square w-full object-cover" />
          ) : (
            <div className="aspect-square w-full bg-muted" />
          )}
          <div className="space-y-5 px-5 py-5">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{item.category || 'Menu item'}</p>
              <h1 className="text-2xl font-extrabold leading-tight">{item.name}</h1>
              <p className="mt-3 text-xl font-extrabold" style={{ color: brandColor }}>৳{Number(item.price).toFixed(2)}</p>
            </div>
            <div className="border-t pt-4">
              <h2 className="mb-2 text-sm font-bold">Description</h2>
              <p className="whitespace-pre-wrap break-words text-sm leading-7 text-muted-foreground">
                {item.description || 'No description available for this item.'}
              </p>
            </div>
            {quantity > 0 && (
              <div className="flex items-center justify-center gap-4 rounded-xl bg-muted/60 py-3">
                <button type="button" onClick={() => {
                  const line = items.find((cartItem) => cartItem.id === item.id);
                  if (line) updateQuantity(line.cart_line_id, line.quantity - 1);
                }} className="flex h-9 w-9 items-center justify-center rounded-full bg-background" aria-label="Decrease quantity">
                  <Minus className="w-4 h-4" />
                </button>
                <span className="min-w-8 text-center font-bold">{quantity}</span>
                <button type="button" onClick={addToCart} className="flex h-9 w-9 items-center justify-center rounded-full text-white" style={{ backgroundColor: brandColor }} aria-label="Increase quantity">
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </main>

        <div className="fixed bottom-0 left-0 right-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur-lg">
          <div className="mx-auto max-w-md">
            <Button onClick={addToCart} className="h-12 w-full rounded-xl text-base font-bold text-white" style={{ backgroundColor: brandColor }}>
              <Plus className="mr-2 h-5 w-5" /> {quantity > 0 ? 'Add one more' : 'Add to order'} · ৳{Number(item.price).toFixed(2)}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CustomerItemDetail;