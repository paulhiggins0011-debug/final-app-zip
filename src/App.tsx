import { lazy, Suspense, useEffect } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createIDBPersister } from "@/lib/queryPersister";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { OwnerLayout } from "@/components/OwnerLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { OfflineStatusBar } from "@/components/OfflineStatusBar";
import { runOfflineGC } from "@/lib/offlineGC";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import ResetPassword from "./pages/ResetPassword";
import NotFound from "./pages/NotFound";
import SyncErrors from "./pages/SyncErrors";
import { AdminGate } from "./pages/admin/AdminGate";
import { AdminLayout } from "./pages/admin/AdminLayout";
import { TrackingPixelsLoader } from "./components/TrackingPixelsLoader";
import { PageViewTracker } from "./components/PageViewTracker";
import { RoleAwareInstallPrompt } from "./components/RoleAwareInstallPrompt";
import { FeatureGate } from "@/components/FeatureGate";
import { MaintenanceGate } from "@/components/MaintenanceGate";

// Phase 6: Lazy-loaded route chunks — heavy pages (admin, analytics, owner)
// only download when navigated to. Cuts initial JS bundle ~60-70%.
const OwnerDashboard = lazyWithRetry(() => import("./pages/owner/Dashboard"));
const MenuManager = lazyWithRetry(() => import("./pages/owner/MenuManager"));
const Tables = lazyWithRetry(() => import("./pages/owner/Tables"));
const Orders = lazyWithRetry(() => import("./pages/owner/Orders"));
const Kitchen = lazyWithRetry(() => import("./pages/owner/Kitchen"));
const TableHistory = lazyWithRetry(() => import("./pages/owner/TableHistory"));
const Branding = lazyWithRetry(() => import("./pages/owner/Branding"));
const OwnerCredits = lazyWithRetry(() => import("./pages/owner/Credits"));
const OwnerSpins = lazyWithRetry(() => import("./pages/owner/Spins"));
const OwnerUpsell = lazyWithRetry(() => import("./pages/owner/UpsellRules"));
const OwnerReviews = lazyWithRetry(() => import("./pages/owner/Reviews"));
const OwnerExpenses = lazyWithRetry(() => import("./pages/owner/Expenses"));
const OwnerAnalytics = lazyWithRetry(() => import("./pages/owner/Analytics"));
const OwnerStaff = lazyWithRetry(() => import("./pages/owner/Staff"));
const OwnerInventory = lazyWithRetry(() => import("./pages/owner/Inventory"));
const OwnerRecipes = lazyWithRetry(() => import("./pages/owner/Recipes"));
const OwnerLoyaltyOffers = lazyWithRetry(() => import("./pages/owner/LoyaltyOffers"));

const OwnerMemberships = lazyWithRetry(() => import("./pages/owner/Memberships"));
const OwnerChurn = lazyWithRetry(() => import("./pages/owner/Churn"));
const OwnerWhatsApp = lazyWithRetry(() => import("./pages/owner/WhatsAppMarketing"));
const OwnerReservations = lazyWithRetry(() => import("./pages/owner/Reservations"));
const OwnerPOS = lazyWithRetry(() => import("./pages/owner/POS"));
const OwnerTips = lazyWithRetry(() => import("./pages/owner/Tips"));
const OwnerMultiOutlet = lazyWithRetry(() => import("./pages/owner/MultiOutletAnalytics"));
const OwnerHotZone = lazyWithRetry(() => import("./pages/owner/HotZoneMap"));
const OwnerCashRegister = lazyWithRetry(() => import("./pages/owner/CashRegister"));
const OwnerDailyReports = lazyWithRetry(() => import("./pages/owner/DailyReports"));
const OwnerFinance = lazyWithRetry(() => import("./pages/owner/Finance"));
const OwnerTestChecklist = lazyWithRetry(() => import("./pages/owner/TestChecklist"));
const OwnerQrSimulator = lazyWithRetry(() => import("./pages/owner/QrOrderSimulator"));
const OwnerBookings = lazyWithRetry(() => import("./pages/owner/Bookings"));
const OwnerStock = lazyWithRetry(() => import("./pages/owner/Stock"));
const OwnerMenuHub = lazyWithRetry(() => import("./pages/owner/MenuHub"));
const OwnerInsights = lazyWithRetry(() => import("./pages/owner/Insights"));
const OwnerMarketing = lazyWithRetry(() => import("./pages/owner/Marketing"));

const CustomerMenu = lazyWithRetry(() => import("./pages/customer/CustomerMenu"));
const CustomerItemDetail = lazyWithRetry(() => import("./pages/customer/CustomerItemDetail"));
const CustomerReview = lazyWithRetry(() => import("./pages/customer/CustomerReview"));
const HostRoutedMenu = lazyWithRetry(() => import("./pages/customer/HostRoutedMenu"));
const CustomerSpin = lazyWithRetry(() => import("./pages/customer/CustomerSpin"));
const PreOrder = lazyWithRetry(() => import("./pages/customer/PreOrder"));
const RestaurantEntry = lazyWithRetry(() => import("./pages/customer/RestaurantEntry"));
const PreOrderConfirm = lazyWithRetry(() => import("./pages/customer/PreOrderConfirm"));
const OrderStatus = lazyWithRetry(() => import("./pages/customer/OrderStatus"));
const PickupLanding = lazyWithRetry(() => import("./pages/customer/PickupLanding"));
const PublicReservation = lazyWithRetry(() => import("./pages/customer/PublicReservation"));
const PublicWinners = lazyWithRetry(() => import("./pages/PublicWinners"));

const OnlineHub = lazyWithRetry(() => import("./pages/online/OnlineHub"));
const OnlineRestaurant = lazyWithRetry(() => import("./pages/online/OnlineRestaurant"));
const OnlineCheckout = lazyWithRetry(() => import("./pages/online/OnlineCheckout"));
const OnlineTrack = lazyWithRetry(() => import("./pages/online/OnlineTrack"));
const OnlineOrderChat = lazyWithRetry(() => import("./pages/online/OnlineOrderChat"));
const OnlineAuthGuard = lazyWithRetry(() => import("./components/online/OnlineAuthGuard"));
const OwnerOnlineDelivery = lazyWithRetry(() => import("./pages/owner/OnlineDelivery"));

const OwnerRiderChargeDeduction = lazyWithRetry(() => import("./pages/owner/RiderChargeDeduction"));

const StaffLogin = lazyWithRetry(() => import("./pages/staff/StaffLogin"));
const StaffDashboard = lazyWithRetry(() => import("./pages/staff/StaffDashboard"));
const KitchenLogin = lazyWithRetry(() => import("./pages/kitchen/KitchenLogin"));
const KitchenDashboard = lazyWithRetry(() => import("./pages/kitchen/KitchenDashboard"));

const RiderLogin = lazyWithRetry(() => import("./pages/rider/RiderLogin"));
const RiderLayout = lazyWithRetry(() => import("./pages/rider/RiderLayout"));
const RiderDashboard = lazyWithRetry(() => import("./pages/rider/RiderDashboard"));
const RiderActive = lazyWithRetry(() => import("./pages/rider/RiderActive"));
const RiderHistory = lazyWithRetry(() => import("./pages/rider/RiderHistory"));
const RiderEarnings = lazyWithRetry(() => import("./pages/rider/RiderEarnings"));
const RiderProfile = lazyWithRetry(() => import("./pages/rider/RiderProfile"));
const RiderOrderDetail = lazyWithRetry(() => import("./pages/rider/RiderOrderDetail"));
const RiderAdminChat = lazyWithRetry(() => import("./pages/rider/RiderAdminChat"));
const RiderHeatmap = lazyWithRetry(() => import("./pages/rider/RiderHeatmap"));

const AdminBootstrap = lazyWithRetry(() => import("./pages/admin/AdminBootstrap"));
const AdminOverview = lazyWithRetry(() => import("./pages/admin/AdminOverview"));
const AdminHub = lazyWithRetry(() => import("./pages/admin/AdminHub"));
const AdminRestaurants = lazyWithRetry(() => import("./pages/admin/AdminRestaurants"));
const AdminRestaurantDetail = lazyWithRetry(() => import("./pages/admin/AdminRestaurantDetail"));
const AdminAdmins = lazyWithRetry(() => import("./pages/admin/AdminAdmins"));
const AdminFinance = lazyWithRetry(() => import("./pages/admin/AdminFinance"));
const AdminCredits = lazyWithRetry(() => import("./pages/admin/AdminCredits"));
const AdminCustomerAppSettings = lazyWithRetry(() => import("./pages/admin/AdminCustomerAppSettings"));
const AdminEngagementSettings = lazyWithRetry(() => import("./pages/admin/AdminEngagementSettings"));
const AdminPushNotifications = lazyWithRetry(() => import("./pages/admin/AdminPushNotifications"));
const AdminRestaurantApps = lazyWithRetry(() => import("./pages/admin/AdminRestaurantApps"));
const AdminRiderApps = lazyWithRetry(() => import("./pages/admin/AdminRiderApps"));
const AdminRiderManagement = lazyWithRetry(() => import("./pages/admin/AdminRiderManagement"));
const AdminPartnerApps = lazyWithRetry(() => import("./pages/admin/AdminPartnerApps"));
const AdminDonations = lazyWithRetry(() => import("./pages/admin/AdminDonations"));
const AdminMemberOffers = lazyWithRetry(() => import("./pages/admin/AdminMemberOffers"));
const AdminReferrals = lazyWithRetry(() => import("./pages/admin/AdminReferrals"));
const AdminGreenActions = lazyWithRetry(() => import("./pages/admin/AdminGreenActions"));
const MoreHub = lazyWithRetry(() => import("./pages/online/MoreHub"));
const InviteFriends = lazyWithRetry(() => import("./pages/online/InviteFriends"));
const OnlineAccount = lazyWithRetry(() => import("./pages/online/OnlineAccount"));
const MyReviews = lazyWithRetry(() => import("./pages/online/MyReviews"));
const OnlineResetPassword = lazyWithRetry(() => import("./pages/online/OnlineResetPassword"));
const RestaurantRegister = lazyWithRetry(() => import("./pages/online/RestaurantRegister"));
const BecomeRider = lazyWithRetry(() => import("./pages/online/BecomeRider"));
const BecomePartner = lazyWithRetry(() => import("./pages/online/BecomePartner"));
const Donate = lazyWithRetry(() => import("./pages/online/Donate"));
const GreenAccount = lazyWithRetry(() => import("./pages/online/GreenAccount"));
const MemberOffersPage = lazyWithRetry(() => import("./pages/online/MemberOffersPage"));
const AdminAds = lazyWithRetry(() => import("./pages/admin/AdminAds"));
const AdminSpins = lazyWithRetry(() => import("./pages/admin/AdminSpins"));
const AdminFeatures = lazyWithRetry(() => import("./pages/admin/AdminFeatures"));
const AdminCustomers = lazyWithRetry(() => import("./pages/admin/AdminCustomers"));
const AdminHappyHour = lazyWithRetry(() => import("./pages/admin/AdminHappyHour"));
const AdminLoyalty = lazyWithRetry(() => import("./pages/admin/AdminLoyalty"));
const AdminLoyaltyOffers = lazyWithRetry(() => import("./pages/admin/AdminLoyaltyOffers"));
const AdminCheckinRewards = lazyWithRetry(() => import("./pages/admin/AdminCheckinRewards"));
const AdminControls = lazyWithRetry(() => import("./pages/admin/AdminControls"));

const AdminHealth = lazyWithRetry(() => import("./pages/admin/AdminHealth"));
const AdminCacheMetrics = lazyWithRetry(() => import("./pages/admin/AdminCacheMetrics"));
const AdminBranding = lazyWithRetry(() => import("./pages/admin/AdminBranding"));
const AdminPolicies = lazyWithRetry(() => import("./pages/admin/AdminPolicies"));
const AdminSuspensions = lazyWithRetry(() => import("./pages/admin/AdminSuspensions"));
const AdminAuditLog = lazyWithRetry(() => import("./pages/admin/AdminAuditLog"));
const AdminBlacklist = lazyWithRetry(() => import("./pages/admin/AdminBlacklist"));
const AdminFraudDetection = lazyWithRetry(() => import("./pages/admin/AdminFraudDetection"));
const AdminGpsAnomalies = lazyWithRetry(() => import("./pages/admin/AdminGpsAnomalies"));
const AdminExport = lazyWithRetry(() => import("./pages/admin/AdminExport"));
const AdminKillSwitches = lazyWithRetry(() => import("./pages/admin/AdminKillSwitches"));
const AdminNotificationProviders = lazyWithRetry(() => import("./pages/admin/AdminNotificationProviders"));
const AdminEmailTemplates = lazyWithRetry(() => import("./pages/admin/AdminEmailTemplates"));
const AdminBackups = lazyWithRetry(() => import("./pages/admin/AdminBackups"));
const AdminWhatsAppCampaigns = lazyWithRetry(() => import("./pages/admin/AdminWhatsAppCampaigns"));
const AdminPartnerApi = lazyWithRetry(() => import("./pages/admin/AdminPartnerApi"));
const AdminNotificationDebug = lazyWithRetry(() => import("./pages/admin/AdminNotificationDebug"));
const AdminSupportInbox = lazyWithRetry(() => import("./pages/admin/AdminSupportInbox"));
const AdminBackendMigration = lazyWithRetry(() => import("./pages/admin/AdminBackendMigration"));
const AdminMasterLink = lazyWithRetry(() => import("./pages/admin/AdminMasterLink"));
const AdminCoupons = lazyWithRetry(() => import("./pages/admin/AdminCoupons"));
const AdminDeliveryPricing = lazyWithRetry(() => import("./pages/admin/AdminDeliveryPricing"));
const AdminSurchargeSettings = lazyWithRetry(() => import("./pages/admin/AdminSurchargeSettings"));
const AdminRiderChat = lazyWithRetry(() => import("./pages/admin/AdminRiderChat"));
const AdminPaymentVerifications = lazyWithRetry(() => import("./pages/admin/AdminPaymentVerifications"));
const AdminPlatformPayoutAccounts = lazyWithRetry(() => import("./pages/admin/AdminPlatformPayoutAccounts"));
const AdminOwnerSettlements = lazyWithRetry(() => import("./pages/admin/AdminOwnerSettlements"));
const AdminTrustMonitor = lazyWithRetry(() => import("./pages/admin/AdminTrustMonitor"));
const AdminLiveCity = lazyWithRetry(() => import("./pages/admin/AdminLiveCity"));
const AdminRiderScoreFraud = lazyWithRetry(() => import("./pages/admin/AdminRiderScoreFraud"));
const AdminBusinessAnalytics = lazyWithRetry(() => import("./pages/admin/AdminBusinessAnalytics"));
const AdminAutoDiscountRules = lazyWithRetry(() => import("./pages/admin/AdminAutoDiscountRules"));
const AdminPixelAnalytics = lazyWithRetry(() => import("./pages/admin/AdminPixelAnalytics"));
const AdminDeliveryHub = lazyWithRetry(() => import("./pages/admin/AdminDeliveryHub"));
const AdminLateOrders = lazyWithRetry(() => import("./pages/admin/AdminLateOrders"));

// Phase 4 + Phase 3: Global caching defaults — fewer refetches, lower DB egress.
// Cost optimization: longer staleTime + gcTime → fewer Supabase queries.
// Most data (menu, settings, tier, features) rarely changes within a session.
// Realtime-critical hooks override staleTime: 0 explicitly.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15 * 60 * 1000,
      gcTime: 60 * 60 * 1000, // 1h in-memory; persister keeps it on disk longer
      refetchOnWindowFocus: false,
      refetchOnReconnect: 'always',
      refetchOnMount: false,
      retry: 1,
      // Mark queries as persistable so the IDB persister stores them.
      // (Default is true — we keep explicit for clarity.)
      networkMode: 'offlineFirst',
    },
    mutations: {
      networkMode: 'offlineFirst',
    },
  },
});

// Persist React Query cache to IndexedDB — Facebook-style offline UX.
// On boot, last-seen menu/orders/etc. render instantly even without internet.
const idbPersister = createIDBPersister();

const RouteFallback = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
  </div>
);

const App = () => {
  // Boot-time IDB housekeeping (idempotent, runs once).
  useEffect(() => { runOfflineGC(); }, []);
  return (
  <ErrorBoundary>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: idbPersister,
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
        // Bust the persisted cache on app version bumps.
        buster: 'v1',
        dehydrateOptions: {
          // Only persist successful queries — never store errors/loading shells.
          shouldDehydrateQuery: (q) => q.state.status === 'success',
        },
      }}
    >

      <TooltipProvider>
        <TrackingPixelsLoader />
        <Toaster />
        <Sonner />
        <OfflineStatusBar />
        <BrowserRouter>
          <AuthProvider>
            <PageViewTracker />
            <RoleAwareInstallPrompt />
            <MaintenanceGate>
            <Suspense fallback={<RouteFallback />}>
              <ErrorBoundary>
              <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/sync-errors" element={<SyncErrors />} />
              <Route path="/winners" element={<PublicWinners />} />
              <Route path="/staff/login" element={<StaffLogin />} />
              <Route path="/staff/login/:slug" element={<StaffLogin />} />
              <Route path="/staff/dashboard" element={<StaffDashboard />} />
              <Route path="/kitchen-login" element={<KitchenLogin />} />
              <Route path="/kitchen-login/:slug" element={<KitchenLogin />} />
              <Route path="/kitchen/dashboard" element={<KitchenDashboard />} />

              {/* Rider App — separate dark-themed mobile app */}
              <Route path="/rider/login" element={<RiderLogin />} />
              <Route path="/rider/apply" element={<BecomeRider />} />
              <Route path="/rider" element={<RiderLayout />}>
                <Route index element={<RiderDashboard />} />
                <Route path="active" element={<RiderActive />} />
                <Route path="history" element={<RiderHistory />} />
                <Route path="earnings" element={<RiderEarnings />} />
                <Route path="profile" element={<RiderProfile />} />
                <Route path="support" element={<RiderAdminChat />} />
                <Route path="heatmap" element={<RiderHeatmap />} />
              </Route>
              <Route path="/rider/order/:orderId" element={<RiderLayout />}>
                <Route index element={<RiderOrderDetail />} />
              </Route>

              {/* Online ordering — login required for placing orders */}
              <Route path="/order" element={<OnlineHub />} />
              <Route path="/order/r/:slug" element={<OnlineRestaurant />} />
              <Route path="/order/checkout" element={<OnlineAuthGuard><OnlineCheckout /></OnlineAuthGuard>} />
              <Route path="/order/track" element={<OnlineTrack />} />
              <Route path="/order/track/:code" element={<OnlineTrack />} />
              <Route path="/order/track/:code/chat/:counterpart" element={<OnlineOrderChat />} />
              <Route path="/order/more" element={<MoreHub />} />
              <Route path="/order/invite" element={<InviteFriends />} />
              <Route path="/order/account" element={<OnlineAccount />} />
              <Route path="/order/my-reviews" element={<MyReviews />} />
              <Route path="/order/reset-password" element={<OnlineResetPassword />} />
              <Route path="/order/register-restaurant" element={<RestaurantRegister />} />
              <Route path="/order/become-rider" element={<BecomeRider />} />
              <Route path="/order/become-partner" element={<BecomePartner />} />
              <Route path="/order/donate" element={<Donate />} />
              <Route path="/order/green" element={<GreenAccount />} />
              <Route path="/order/member-offers" element={<MemberOffersPage />} />

              {/* Entry portal — removed */}
              <Route path="/entry/*" element={<Navigate to="/" replace />} />

              {/* Customer routes — no login */}
              <Route path="/r/:slug" element={<RestaurantEntry />} />
              <Route path="/r/:slug/t/:tableNum/item/:itemId" element={<CustomerItemDetail />} />
              <Route path="/r/:slug/t/:tableNum" element={<CustomerMenu />} />
              <Route path="/r/:slug/t/:tableNum/review" element={<CustomerReview />} />
              <Route path="/r/:slug/t/:tableNum/spin/:resultId" element={<CustomerSpin />} />
              <Route path="/r/:slug/preorder" element={<PreOrder />} />
              <Route path="/r/:slug/preorder/confirm/:orderId" element={<PreOrderConfirm />} />
              <Route path="/r/:slug/order/:orderId" element={<OrderStatus />} />
              <Route path="/r/:slug/pickup/:code" element={<PickupLanding />} />
              <Route path="/r/:slug/reserve" element={<PublicReservation />} />

              {/* Custom-domain shortcut */}
              <Route path="/t/:tableNum" element={<HostRoutedMenu />} />
              <Route path="/t/:tableNum/review" element={<HostRoutedMenu />} />

              {/* Owner routes — protected */}
              <Route path="/owner" element={<ProtectedRoute><OwnerLayout /></ProtectedRoute>}>
                <Route path="dashboard" element={<OwnerDashboard />} />
                <Route path="menu-hub" element={<OwnerMenuHub />} />
                <Route path="menu" element={<Navigate to="/owner/menu-hub?tab=menu" replace />} />
                <Route path="tables" element={<Navigate to="/owner/menu-hub?tab=tables" replace />} />
                <Route path="recipes" element={<Navigate to="/owner/menu-hub?tab=recipes" replace />} />
                <Route path="orders" element={<Orders />} />
                <Route path="preorders" element={<Navigate to="/owner/orders" replace />} />
                <Route path="bookings" element={<OwnerBookings />} />
                <Route path="reservations" element={<Navigate to="/owner/bookings" replace />} />
                <Route path="kitchen" element={<Kitchen />} />
                <Route path="table-history" element={<TableHistory />} />
                <Route path="branding" element={<Branding />} />
                <Route path="credits" element={<OwnerCredits />} />
                <Route path="staff" element={<FeatureGate feature="staff_management" blockEntirePage title="👥 Staff Management"><OwnerStaff /></FeatureGate>} />
                <Route path="pos" element={<FeatureGate feature="pos" blockEntirePage title="🛒 POS / Manual Sales"><OwnerPOS /></FeatureGate>} />
                <Route path="stock" element={<OwnerStock />} />
                <Route path="inventory" element={<Navigate to="/owner/stock?tab=inventory" replace />} />
                <Route path="expenses" element={<Navigate to="/owner/stock?tab=expenses" replace />} />
                <Route path="marketing" element={<OwnerMarketing />} />
                <Route path="spins" element={<Navigate to="/owner/marketing?tab=spins" replace />} />
                <Route path="upsell" element={<Navigate to="/owner/marketing?tab=upsell" replace />} />
                <Route path="reviews" element={<Navigate to="/owner/marketing?tab=reviews" replace />} />
                <Route path="loyalty-offers" element={<Navigate to="/owner/marketing?tab=loyalty" replace />} />
                <Route path="memberships" element={<Navigate to="/owner/marketing?tab=memberships" replace />} />
                <Route path="churn" element={<Navigate to="/owner/marketing?tab=winback" replace />} />
                <Route path="whatsapp" element={<Navigate to="/owner/marketing?tab=whatsapp" replace />} />
                <Route path="insights" element={<OwnerInsights />} />
                <Route path="analytics" element={<Navigate to="/owner/insights?tab=analytics" replace />} />
                <Route path="multi-outlet" element={<Navigate to="/owner/insights?tab=multi-outlet" replace />} />
                <Route path="hot-zone" element={<Navigate to="/owner/insights?tab=hot-zone" replace />} />
                <Route path="tips" element={<Navigate to="/owner/finance?tab=tips" replace />} />
                <Route path="cash-register" element={<Navigate to="/owner/finance?tab=cash" replace />} />
                <Route path="daily-reports" element={<Navigate to="/owner/finance?tab=reports" replace />} />
                <Route path="finance" element={<OwnerFinance />} />
                <Route path="test-checklist" element={import.meta.env.PROD ? <Navigate to="/owner/dashboard" replace /> : <OwnerTestChecklist />} />
                <Route path="qr-test" element={<OwnerQrSimulator />} />
                <Route path="online" element={<OwnerOnlineDelivery />} />
                <Route path="rider-charge" element={<OwnerRiderChargeDeduction />} />
              </Route>

              {/* Admin portal */}
              <Route path="/admin-portal-x7k9/setup" element={<AdminBootstrap />} />
              <Route path="/admin-portal-x7k9" element={<AdminGate />}>
                <Route element={<AdminLayout />}>
                  <Route index element={<AdminOverview />} />
                  <Route path="hub/:groupId" element={<AdminHub />} />
                  <Route path="overview" element={<AdminOverview />} />
                  <Route path="restaurants" element={<AdminRestaurants />} />
                  <Route path="restaurants/:id" element={<AdminRestaurantDetail />} />
                  <Route path="admins" element={<AdminAdmins />} />
                  <Route path="finance" element={<AdminFinance />} />
                  <Route path="credits" element={<AdminCredits />} />
                  <Route path="entry-users" element={<Navigate to="/admin-portal-x7k9/overview" replace />} />
                  <Route path="customer-app-settings" element={<AdminCustomerAppSettings />} />
                  <Route path="engagement-settings" element={<AdminEngagementSettings />} />
                  <Route path="push-notifications" element={<AdminPushNotifications />} />
                  <Route path="restaurant-applications" element={<AdminRestaurantApps />} />
                  <Route path="rider-applications" element={<AdminRiderApps />} />
                  <Route path="rider-management" element={<AdminRiderManagement />} />
                  <Route path="partner-applications" element={<AdminPartnerApps />} />
                  <Route path="donations" element={<AdminDonations />} />
                  <Route path="member-offers" element={<AdminMemberOffers />} />
                  <Route path="referrals" element={<AdminReferrals />} />
                  <Route path="green-actions" element={<AdminGreenActions />} />
                  <Route path="ads" element={<AdminAds />} />
                  <Route path="spins" element={<AdminSpins />} />
                  <Route path="features" element={<AdminFeatures />} />
                  <Route path="customers" element={<AdminCustomers />} />
                  <Route path="happy-hour" element={<AdminHappyHour />} />
                  <Route path="loyalty" element={<AdminLoyalty />} />
                  <Route path="loyalty-offers" element={<AdminLoyaltyOffers />} />
                  <Route path="checkin-rewards" element={<AdminCheckinRewards />} />
                  <Route path="controls" element={<AdminControls />} />
                  <Route path="approvals" element={<Navigate to="/admin-portal-x7k9/restaurant-applications" replace />} />
                  <Route path="health" element={<AdminHealth />} />
                  <Route path="cache-metrics" element={<AdminCacheMetrics />} />
                  <Route path="branding" element={<AdminBranding />} />
                  <Route path="policies" element={<AdminPolicies />} />
                  <Route path="suspensions" element={<AdminSuspensions />} />
                  <Route path="audit-log" element={<AdminAuditLog />} />
                  <Route path="blacklist" element={<AdminBlacklist />} />
                  <Route path="fraud-detection" element={<AdminFraudDetection />} />
                  <Route path="gps-anomalies" element={<AdminGpsAnomalies />} />
                  <Route path="export" element={<AdminExport />} />
                  <Route path="kill-switches" element={<AdminKillSwitches />} />
                  <Route path="notifications" element={<AdminNotificationProviders />} />
                  <Route path="email-templates" element={<AdminEmailTemplates />} />
                  <Route path="backups" element={<AdminBackups />} />
                  <Route path="whatsapp-campaigns" element={<AdminWhatsAppCampaigns />} />
                  <Route path="partner-api" element={<AdminPartnerApi />} />
                  <Route path="notification-debug" element={<AdminNotificationDebug />} />
                  <Route path="support" element={<AdminSupportInbox />} />
                  <Route path="backend-migration" element={<AdminBackendMigration />} />
                  <Route path="master-link" element={<AdminMasterLink />} />
                  <Route path="coupons" element={<AdminCoupons />} />
                  <Route path="delivery-hub" element={<AdminDeliveryHub />} />
                  <Route path="delivery-pricing" element={<AdminDeliveryPricing />} />
                  <Route path="surcharge-settings" element={<AdminSurchargeSettings />} />
                  <Route path="rider-chat" element={<AdminRiderChat />} />
                  <Route path="entry-pricing" element={<Navigate to="/admin-portal-x7k9/overview" replace />} />
                  <Route path="payment-verifications" element={<AdminPaymentVerifications />} />
                  <Route path="payout-accounts" element={<AdminPlatformPayoutAccounts />} />
                  <Route path="owner-settlements" element={<AdminOwnerSettlements />} />
                  <Route path="trust-monitor" element={<AdminTrustMonitor />} />
                  <Route path="rider-score-fraud" element={<AdminRiderScoreFraud />} />
                  <Route path="business-analytics" element={<AdminBusinessAnalytics />} />
                  <Route path="auto-discount-rules" element={<AdminAutoDiscountRules />} />
                  <Route path="pixel-analytics" element={<AdminPixelAnalytics />} />
                  <Route path="live-city" element={<AdminLiveCity />} />
                  <Route path="entry-reports" element={<Navigate to="/admin-portal-x7k9/overview" replace />} />
                  <Route path="entry-promos" element={<Navigate to="/admin-portal-x7k9/overview" replace />} />
                  <Route path="entry-onboarding" element={<Navigate to="/admin-portal-x7k9/overview" replace />} />
                  <Route path="late-orders" element={<AdminLateOrders />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
              </ErrorBoundary>
            </Suspense>
            </MaintenanceGate>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </PersistQueryClientProvider>
  </ErrorBoundary>
  );
};

export default App;
