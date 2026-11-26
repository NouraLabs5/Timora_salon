import { useMemo, useState } from 'react';
import { Bell, CheckCheck, CheckCircle2, Info, XCircle } from 'lucide-react';
import { NotificationType, SalonNotification } from '../types/salon';

interface NotificationsCenterProps {
  notifications: SalonNotification[];
  onMarkRead: (id?: string, all?: boolean) => Promise<void>;
}

export function NotificationsCenter({
  notifications,
  onMarkRead,
}: NotificationsCenterProps) {
  const [filter, setFilter] = useState<string>('all');
  const [busy, setBusy] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const visible = useMemo(() => {
    if (filter === 'all') return notifications;
    if (filter === 'unread') return notifications.filter((n) => !n.read);
    return notifications.filter((n) => n.type === filter);
  }, [notifications, filter]);

  const handleMarkAll = async () => {
    setBusy(true);
    try {
      await onMarkRead(undefined, true);
    } finally {
      setBusy(false);
    }
  };

  const iconForType = (type: NotificationType) => {
    switch (type) {
      case NotificationType.CONFIRMATION:
        return <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />;
      case NotificationType.CANCELLATION:
        return <XCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />;
      default:
        return <Info className="w-4 h-4 text-[#5B3765] shrink-0 mt-0.5" />;
    }
  };

  const formatTimestamp = (iso: string) => {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#5B3765]">Customer Alerts &amp; Confirmations</p>
          <h1 className="font-editorial text-3xl lg:text-4xl font-semibold text-[#241B29]">
            Notifications Center
          </h1>
          <p className="mt-1 text-sm text-[#5C535A] tabular-nums">
            {notifications.length} total alerts · {unreadCount} unread
          </p>
        </div>

        <button
          type="button"
          disabled={unreadCount === 0 || busy}
          onClick={handleMarkAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#241B29] bg-white border border-[#E6DDD0] rounded-lg hover:bg-[#F3EDE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <CheckCheck className="w-3.5 h-3.5 text-[#5B3765]" />
          <span>Mark All Read</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { id: 'all', label: 'All Updates' },
          { id: 'unread', label: `Unread (${unreadCount})` },
          { id: NotificationType.CONFIRMATION, label: 'Confirmations' },
          { id: NotificationType.UPDATE, label: 'Schedule Updates' },
          { id: NotificationType.CANCELLATION, label: 'Cancellations' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              filter === tab.id
                ? 'bg-[#5B3765] text-white'
                : 'bg-white border border-[#E6DDD0] text-[#5C535A] hover:text-[#241B29]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Feed */}
      <div className="bg-white border border-[#E6DDD0] rounded-xl divide-y divide-[#E6DDD0]">
        {visible.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <Bell className="w-6 h-6 text-[#5B3765] mx-auto" strokeWidth={1.5} />
            <p className="text-sm font-medium text-[#241B29]">No notifications in this view</p>
            <p className="text-xs text-[#5C535A]">
              New booking confirmations and appointment changes appear here automatically.
            </p>
          </div>
        ) : (
          visible.map((item) => (
            <div
              key={item.id}
              className={`p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 transition-colors ${
                item.read ? 'bg-white' : 'bg-[#F8F4F9]/60'
              }`}
            >
              <div className="flex items-start gap-3.5 min-w-0">
                {iconForType(item.type)}
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-[#5B3765]">{item.type}</span>
                    <span aria-hidden="true" className="text-[#8E8289]">·</span>
                    <span className="font-mono text-[#5C535A] tabular-nums">
                      {formatTimestamp(item.timestamp)}
                    </span>
                    {!item.read && (
                      <>
                        <span aria-hidden="true" className="text-[#8E8289]">·</span>
                        <span className="font-semibold text-[#5B3765]">Unread</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-sm font-semibold text-[#241B29]">{item.title}</h2>
                  <p className="text-xs leading-relaxed text-[#5C535A]">{item.message}</p>
                  <p className="text-[11px] font-mono text-[#78716C] tabular-nums">
                    Sent to {item.customerName} ({item.customerContact})
                  </p>
                </div>
              </div>

              {!item.read && (
                <button
                  type="button"
                  onClick={() => onMarkRead(item.id, false)}
                  className="px-3 py-1.5 text-xs font-medium text-[#5B3765] bg-white border border-[#E6DDD0] rounded-lg hover:bg-[#FAF7F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
