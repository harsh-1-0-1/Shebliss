import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, Navigate } from 'react-router-dom';
import { MoreHorizontal, Search, X } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { useAdminCounts, type AdminCounts } from '@/hooks/useAdmin';
import { ADMIN_SETTINGS_NAV, isNavActive, navForUser, staffCanOpen, type AdminNavItem } from './adminNav';
import CommandPalette from './CommandPalette';
import NotificationBell from './NotificationBell';
import Spinner from '@/components/ui/Spinner';

function Badge({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-md bg-gray-200 text-gray-800 text-[11px] font-bold flex items-center justify-center">
      {count > 99 ? '99+' : count}
    </span>
  );
}

function NavLinks({ pathname, counts, onNavigate, isAdmin }: { pathname: string; counts?: AdminCounts; onNavigate?: () => void; isAdmin: boolean }) {
  function renderItem(item: AdminNavItem) {
    const active = isNavActive(pathname, item);
    const selfActive = item.to === '/admin' ? active : pathname === item.to;
    return (
      <div key={item.to + item.label}>
        <Link
          to={item.to}
          onClick={onNavigate}
          className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition ${
            active && (selfActive || !item.children) ? 'bg-primary/10 text-primary font-semibold' : active ? 'text-gray-900 font-semibold' : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          <item.icon size={17} />
          <span>{item.label}</span>
          <Badge count={item.badge ? counts?.[item.badge] : undefined} />
        </Link>
        {active && item.children && (
          <div className="ml-[26px] mt-0.5 mb-1 space-y-0.5 border-l pl-2">
            {item.children.map((c) => {
              const childActive = pathname === c.to || pathname.startsWith(`${c.to}/`);
              return (
                <Link
                  key={c.to}
                  to={c.to}
                  onClick={onNavigate}
                  className={`flex items-center px-2.5 py-1.5 text-[13px] rounded-md transition ${
                    childActive ? 'bg-primary/10 text-primary font-semibold' : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <span>{c.label}</span>
                  <Badge count={c.badge ? counts?.[c.badge] : undefined} />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <nav className="space-y-0.5">{navForUser(isAdmin).map(renderItem)}</nav>
      {isAdmin && <div className="mt-auto pt-3 border-t">{renderItem(ADMIN_SETTINGS_NAV)}</div>}
    </>
  );
}

export default function AdminLayout() {
  const { user, isUserLoading } = useAuthStore();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const isAdmin = !!user?.is_admin;
  const canEnter = isAdmin || !!user?.is_staff;
  const nav = navForUser(isAdmin);
  const mobileTabs = nav.slice(0, 3);
  const { data: counts } = useAdminCounts();

  useBodyScrollLock(moreOpen);

  useEffect(() => {
    if (!canEnter) return;
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEnter]);

  if (!canEnter && isUserLoading) return <Spinner className="py-32" />;
  if (!canEnter) return <Navigate to="/" replace />;
  if (!isAdmin && !staffCanOpen(pathname)) return <Navigate to="/admin/orders" replace />;

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="flex min-h-screen">
      <aside className="w-60 shrink-0 bg-white border-r hidden md:flex flex-col self-start sticky top-[68px] h-[calc(100vh-88px)]">
        <div className="px-4 py-3 border-b">
          <h2 className="font-bold text-primary text-sm uppercase tracking-wider">Admin Panel</h2>
          {user?.full_name && <p className="text-[11px] text-gray-500 truncate mt-0.5">{user.full_name}</p>}
        </div>
        <div className="flex-1 flex flex-col p-2 overflow-y-auto">
          <NavLinks pathname={pathname} counts={counts} isAdmin={isAdmin} />
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-[60px] sm:top-[68px] z-30 bg-white/95 backdrop-blur border-b px-3 sm:px-6 py-2 flex items-center gap-3">
          <button
            onClick={() => setSearchOpen(true)}
            className="flex-1 max-w-md mx-auto flex items-center gap-2 px-3 py-2 text-sm text-gray-500 bg-gray-100 hover:bg-gray-200/70 rounded-lg transition"
          >
            <Search size={15} />
            <span className="flex-1 text-left">Search</span>
            <kbd className="hidden sm:inline text-[11px] text-gray-400 font-sans">{isMac ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <NotificationBell />
        </header>

        <main className="flex-1 p-3 sm:p-6 bg-gray-50/50 overflow-auto mb-16 md:mb-0">
          <Outlet />
        </main>
      </div>

      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t z-40 safe-bottom">
        <div className="flex items-center justify-around h-14">
          {mobileTabs.map((n) => {
            const active = isNavActive(pathname, n);
            const count = n.badge ? counts?.[n.badge] : undefined;
            return (
              <Link
                key={n.to}
                to={n.to}
                className={`relative flex flex-col items-center justify-center gap-0.5 w-16 touch-target ${active ? 'text-primary' : 'text-gray-400'}`}
              >
                <n.icon size={20} strokeWidth={active ? 2.5 : 1.5} />
                <span className="text-[11px] font-medium">{n.label}</span>
                {!!count && (
                  <span className="absolute top-0 right-3 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </Link>
            );
          })}
          <button
            onClick={() => setMoreOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 w-16 touch-target ${
              [...nav.slice(3), ...(isAdmin ? [ADMIN_SETTINGS_NAV] : [])].some((m) => isNavActive(pathname, m)) ? 'text-primary' : 'text-gray-400'
            }`}
          >
            <MoreHorizontal size={20} />
            <span className="text-[11px] font-medium">More</span>
          </button>
        </div>
      </div>

      {moreOpen && (
        <>
          <div className="fixed inset-0 bg-black/40 z-50 md:hidden" onClick={() => setMoreOpen(false)} />
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-2xl shadow-2xl md:hidden safe-bottom max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b">
              <span className="font-bold text-sm">Menu</span>
              <button onClick={() => setMoreOpen(false)} className="p-2 touch-target"><X size={18} /></button>
            </div>
            <div className="p-3 overflow-y-auto flex flex-col">
              <NavLinks pathname={pathname} counts={counts} isAdmin={isAdmin} onNavigate={() => setMoreOpen(false)} />
            </div>
          </div>
        </>
      )}

      {searchOpen && <CommandPalette onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
