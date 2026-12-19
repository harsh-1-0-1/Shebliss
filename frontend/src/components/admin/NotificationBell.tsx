import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Bell, Briefcase, Inbox, ShieldAlert, Star } from 'lucide-react';
import { useAdminNotifications, useMarkNotificationsRead, type AdminNotification } from '@/hooks/useAdmin';

const KIND_ICONS: Record<string, typeof Bell> = {
  order: Inbox,
  low_stock: AlertTriangle,
  damage_claim: ShieldAlert,
  inquiry: Briefcase,
  review: Star,
};

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useAdminNotifications();
  const markRead = useMarkNotificationsRead();
  const unread = data?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  function openItem(n: AdminNotification) {
    if (!n.is_read) markRead.mutate([n.id]);
    setOpen(false);
    if (!n.link) return;
    if (n.link.startsWith('/admin')) navigate(n.link);
    else window.open(n.link, '_blank', 'noopener');
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative p-2 rounded-lg text-gray-600 hover:bg-gray-100 transition"
        aria-label={unread ? `${unread} unread notifications` : 'Notifications'}
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-1.5rem))] bg-white border rounded-xl shadow-xl z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <span className="text-sm font-bold text-gray-900">Notifications</span>
            {unread > 0 && (
              <button onClick={() => markRead.mutate(undefined)} className="text-xs font-semibold text-primary hover:underline">
                Mark all as read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {!data?.items.length && (
              <p className="px-4 py-10 text-center text-xs text-gray-400">You're all caught up.</p>
            )}
            {data?.items.map((n) => {
              const Icon = KIND_ICONS[n.kind] ?? Bell;
              return (
                <button
                  key={n.id}
                  onClick={() => openItem(n)}
                  className={`w-full flex gap-3 px-4 py-3 text-left border-b last:border-0 hover:bg-gray-50 transition ${n.is_read ? '' : 'bg-primary/5'}`}
                >
                  <span className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                    <Icon size={15} className="text-gray-600" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm truncate ${n.is_read ? 'text-gray-700' : 'text-gray-900 font-semibold'}`}>{n.title}</span>
                    {n.body && <span className="block text-xs text-gray-500 truncate">{n.body}</span>}
                    <span className="block text-[11px] text-gray-400 mt-0.5">{timeAgo(n.created_at)}</span>
                  </span>
                  {!n.is_read && <span className="w-2 h-2 rounded-full bg-primary mt-2 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
