import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api.js';
import { useAuth } from './auth.jsx';
import { Loading } from './components/ui.jsx';
import Account from './pages/Account.jsx';
import Admin from './pages/Admin.jsx';
import { AdminAudit, AdminLayout, AdminPayments, AdminSettings, AdminUsers } from './pages/admin/index.js';
import AgentProfile from './pages/AgentProfile.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Home from './pages/Home.jsx';
import ListingDetail from './pages/ListingDetail.jsx';
import ListingForm from './pages/ListingForm.jsx';
import { ForgotPassword, Login, Register, ResetPassword } from './pages/AuthPages.jsx';
import { Privacy, Terms } from './pages/Legal.jsx';
import Messages from './pages/Messages.jsx';
import DealReceipt from './pages/DealReceipt.jsx';
import OfferLetter from './pages/OfferLetter.jsx';
import PaymentCallback from './pages/PaymentCallback.jsx';
import Pricing from './pages/Pricing.jsx';
import Welcome from './pages/Welcome.jsx';
import { useSettings } from './settings.jsx';

function RequireAuth({ children, roles }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

const DISMISSED_KEY = '9jl_dismissed_announcement';

// Admin announcement (dismissible per message) and the maintenance notice (not dismissible).
function SiteBanners() {
  const { site } = useSettings();
  const { user } = useAuth();
  const { announcement, maintenance } = site;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISSED_KEY);
    } catch {
      return null;
    }
  });
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, announcement.text);
    } catch {
      // Not persisted; hidden for this visit only.
    }
    setDismissed(announcement.text);
  };

  return (
    <>
      {maintenance.enabled && (
        <div className="site-banner banner-warning" role="status">
          <div className="container">
            🛠️ {maintenance.message}
            {user?.role === 'admin' && <> <Link to="/admin/settings">Read-only mode is on: turn it off in Settings</Link></>}
          </div>
        </div>
      )}
      {announcement.enabled && announcement.text && dismissed !== announcement.text && (
        <div className={`site-banner banner-${announcement.tone}`} role="status">
          <div className="container">
            {announcement.text}
            <button className="banner-close" onClick={dismiss} aria-label="Dismiss announcement">×</button>
          </div>
        </div>
      )}
    </>
  );
}

function Header() {
  const { user, logout, isAdvertiser } = useAuth();
  const { site } = useSettings();
  const [unread, setUnread] = useState(0);
  const location = useLocation();

  useEffect(() => {
    if (!user) return setUnread(0);
    api('/messages/unread-count').then((d) => setUnread(d.count)).catch(() => {});
  }, [user, location.pathname]);

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link to="/" className="logo">
          {site.name.startsWith('9ja')
            ? <><span className="logo-mark" aria-hidden="true">9ja</span>{site.name.slice(3)}</>
            : <><span className="logo-mark" aria-hidden="true">⌂</span>{site.name}</>}
        </Link>
        <nav className="nav">
          <NavLink to="/" end>Browse</NavLink>
          <NavLink to="/pricing">For agents</NavLink>
          {user && <NavLink to="/dashboard">Dashboard</NavLink>}
          {user && (
            <NavLink to="/messages">
              Messages{unread > 0 && <span className="pill">{unread}</span>}
            </NavLink>
          )}
          {user?.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              {isAdvertiser && <Link className="btn btn-primary btn-sm" to="/listings/new">Post a property</Link>}
              <Link to="/account" className="btn btn-sm">{user.name.split(' ')[0]}</Link>
              <button className="btn btn-sm btn-ghost" onClick={logout}>Sign out</button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn btn-sm btn-ghost">Sign in</Link>
              <Link to="/register?role=agent" className="btn btn-primary btn-sm">List a property</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export default function App() {
  const { site, features } = useSettings();
  return (
    <>
      <SiteBanners />
      <Header />
      <main className="container main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/listings/new" element={<RequireAuth roles={['agent', 'landlord']}><ListingForm /></RequireAuth>} />
          <Route path="/listings/:id/edit" element={<RequireAuth roles={['agent', 'landlord', 'admin']}><ListingForm /></RequireAuth>} />
          <Route path="/listings/:id" element={<ListingDetail />} />
          <Route path="/agents/:id" element={<AgentProfile />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/welcome" element={features.onboarding ? <Welcome /> : <Navigate to="/" replace />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
          <Route path="/messages" element={<RequireAuth><Messages /></RequireAuth>} />
          <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
          <Route path="/payment/callback" element={<RequireAuth><PaymentCallback /></RequireAuth>} />
          <Route path="/offers/:id/letter" element={<RequireAuth><OfferLetter /></RequireAuth>} />
          <Route path="/deals/:id/receipt" element={<RequireAuth><DealReceipt /></RequireAuth>} />
          <Route path="/admin" element={<RequireAuth roles={['admin']}><AdminLayout /></RequireAuth>}>
            <Route index element={<Admin />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="payments" element={<AdminPayments />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="audit" element={<AdminAudit />} />
          </Route>
          <Route path="*" element={<div className="empty">Page not found. <Link to="/">Go home</Link></div>} />
        </Routes>
      </main>
      <footer className="site-footer">
        <div className="container">
          <strong>Stay safe:</strong> never pay rent or fees before you have inspected the property and met the landlord or
          agent. Only pay an inspection fee through {site.name}, where it’s held until your viewing happens. Report anyone who
          asks you to pay any other way.
          <div className="fine">
            © {new Date().getFullYear()} {site.name}
            {site.supportEmail && <> · <a href={`mailto:${site.supportEmail}`}>{site.supportEmail}</a></>}
            {site.supportPhone && <> · <a href={`tel:${site.supportPhone}`}>{site.supportPhone}</a></>}
            {' · '}<Link to="/terms">Terms</Link>{' · '}<Link to="/privacy">Privacy</Link>
          </div>
        </div>
      </footer>
    </>
  );
}
