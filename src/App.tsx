import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarPlus, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AppointmentDrawer } from './components/AppointmentDrawer';
import { BookingPortal } from './components/BookingPortal';
import { EmployeeDirectory } from './components/EmployeeDirectory';
import { EmployeeDrawer } from './components/EmployeeDrawer';
import { NotificationsCenter } from './components/NotificationsCenter';
import {
  Appointment,
  AppointmentStatus,
  Department,
  Employee,
  EmployeeStatus,
  SalonNotification,
  SalonService,
  SalonStore,
} from './types/salon';
import { getTodayISO } from './utils/scheduling';

type ActiveTab = 'book' | 'team' | 'admin' | 'notifications';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('book');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayISO());
  const [preselectedEmployeeId, setPreselectedEmployeeId] = useState<string | null>(null);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [services, setServices] = useState<SalonService[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [notifications, setNotifications] = useState<SalonNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [toastNotification, setToastNotification] = useState<SalonNotification | null>(null);

  // Drawer states
  const [apptDrawerOpen, setApptDrawerOpen] = useState(false);
  const [apptDrawerMode, setApptDrawerMode] = useState<'create' | 'edit'>('create');
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [apptPrefill, setApptPrefill] = useState<{
    department?: Department;
    employeeId?: string;
    date?: string;
    startTime?: string;
    serviceId?: string;
  } | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);

  const fetchSalonData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/salon');
      if (!response.ok) {
        throw new Error('Failed to load TIMORA salon records.');
      }
      const data = (await response.json()) as SalonStore;
      setEmployees(data.employees);
      setServices(data.services);
      setAppointments(data.appointments);
      setNotifications(data.notifications ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to TIMORA server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSalonData();
  }, [fetchSalonData]);

  useEffect(() => {
    if (!toastNotification) return;
    const timer = setTimeout(() => setToastNotification(null), 6000);
    return () => clearTimeout(timer);
  }, [toastNotification]);

  const handleOpenNewAppointment = (prefill?: {
    department?: Department;
    employeeId?: string;
    date?: string;
    startTime?: string;
    serviceId?: string;
  }) => {
    setApptDrawerMode('create');
    setEditingAppointment(null);
    setApptPrefill(prefill ?? { date: selectedDate });
    setApptDrawerOpen(true);
  };

  const handleSelectAppointment = (appt: Appointment) => {
    setApptDrawerMode('edit');
    setEditingAppointment(appt);
    setApptPrefill(null);
    setApptDrawerOpen(true);
  };

  const handleCreateAppointment = async (payload: {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    serviceId: string;
    employeeId: string;
    date: string;
    startTime: string;
    notes: string;
  }): Promise<Appointment> => {
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not create appointment.');
    }
    const created = data.appointment as Appointment;
    const notif = data.notification as SalonNotification | undefined;
    setAppointments((prev) => [...prev, created]);
    if (notif) {
      setNotifications((prev) => [notif, ...prev]);
      setToastNotification(notif);
    }
    setSelectedDate(payload.date);
    return created;
  };

  const handleUpdateAppointment = async (id: string, updates: Partial<Appointment>) => {
    const res = await fetch(`/api/appointments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not update appointment.');
    }
    const updated = data.appointment as Appointment;
    const notif = data.notification as SalonNotification | undefined;
    setAppointments((prev) => prev.map((a) => (a.id === id ? updated : a)));
    if (notif) {
      setNotifications((prev) => [notif, ...prev]);
      setToastNotification(notif);
    }
  };

  const handleDeleteAppointment = async (id: string) => {
    const res = await fetch(`/api/appointments/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not delete appointment.');
    }
    const notif = data.notification as SalonNotification | undefined;
    setAppointments((prev) => prev.filter((a) => a.id !== id));
    if (notif) {
      setNotifications((prev) => [notif, ...prev]);
      setToastNotification(notif);
    }
  };

  const handleUpdateEmployee = async (id: string, updates: Partial<Employee>) => {
    const res = await fetch(`/api/employees/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not update specialist.');
    }
    const updated = data.employee as Employee;
    setEmployees((prev) => prev.map((e) => (e.id === id ? updated : e)));
  };

  const handleMarkNotificationsRead = async (id?: string, all?: boolean) => {
    const res = await fetch('/api/notifications/read', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, all }),
    });
    const data = await res.json();
    if (res.ok && Array.isArray(data.notifications)) {
      setNotifications(data.notifications as SalonNotification[]);
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'book', label: 'Book' },
    { id: 'team', label: 'Team (10)' },
    { id: 'admin', label: 'Admin' },
    {
      id: 'notifications',
      label: unreadCount > 0 ? `Notifications (${unreadCount})` : 'Notifications',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-[#241B29]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#FAF7F2]/95 backdrop-blur-xs border-b border-[#E6DDD0]">
        <div className="max-w-[1320px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('book')}
            className="font-editorial text-2xl font-bold tracking-wider text-[#5B3765] whitespace-nowrap shrink-0 cursor-pointer"
          >
            TIMORA
          </button>

          <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-7">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    isActive
                      ? 'text-[#5B3765] border-[#5B3765]'
                      : 'text-[#5C535A] border-transparent hover:text-[#241B29]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => handleOpenNewAppointment({ date: selectedDate })}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>New Booking</span>
          </button>
        </div>

        {/* Mobile Nav Row */}
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden border-t border-[#E6DDD0] px-3 py-2 flex items-center justify-around gap-1 bg-white overflow-x-auto"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 rounded-md cursor-pointer ${
                  isActive ? 'bg-[#5B3765] text-white' : 'text-[#5C535A]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-6 py-8 lg:py-10">
        {loading ? (
          <div className="space-y-6 animate-pulse">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-6 h-80 bg-white border border-[#E6DDD0] rounded-xl" />
              <div className="lg:col-span-6 h-80 bg-[#F3EDE4] border border-[#E6DDD0] rounded-xl" />
            </div>
            <div className="h-28 bg-white border border-[#E6DDD0] rounded-xl" />
          </div>
        ) : loadError ? (
          <div className="bg-white border border-[#E6DDD0] rounded-xl p-10 text-center space-y-4">
            <AlertCircle className="w-7 h-7 text-[#B91C1C] mx-auto" />
            <p className="text-sm font-medium text-[#241B29]">{loadError}</p>
            <button
              type="button"
              onClick={fetchSalonData}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'book' && (
              <BookingPortal
                employees={employees}
                services={services}
                appointments={appointments}
                preselectedEmployeeId={preselectedEmployeeId}
                onClearPreselectedEmployee={() => setPreselectedEmployeeId(null)}
                onCreateBooking={handleCreateAppointment}
                onNavigateAdmin={() => setActiveTab('admin')}
                onNavigateNotifications={() => setActiveTab('notifications')}
              />
            )}

            {activeTab === 'team' && (
              <EmployeeDirectory
                employees={employees}
                appointments={appointments}
                onBookWithEmployee={(emp) => {
                  setPreselectedEmployeeId(emp.id);
                  setActiveTab('book');
                  setTimeout(() => {
                    document.getElementById('booking-studio')?.scrollIntoView({ behavior: 'smooth' });
                  }, 50);
                }}
              />
            )}

            {activeTab === 'admin' && (
              <AdminDashboard
                employees={employees}
                services={services}
                appointments={appointments}
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                onOpenNewAppointment={handleOpenNewAppointment}
                onSelectAppointment={handleSelectAppointment}
                onQuickStatusChange={(id, nextStatus: AppointmentStatus) =>
                  handleUpdateAppointment(id, { status: nextStatus })
                }
                onEditEmployee={(emp) => setEditingEmployee(emp)}
                onChangeEmployeeStatus={(id, status: EmployeeStatus) =>
                  handleUpdateEmployee(id, { status })
                }
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsCenter
                notifications={notifications}
                onMarkRead={handleMarkNotificationsRead}
              />
            )}
          </>
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-[#E6DDD0] bg-white">
        <div className="max-w-[1320px] mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#5C535A]">
          <p>TIMORA — Smart Salon Management System · Open Daily 09:00 – 19:00</p>
          <p className="tabular-nums">
            {employees.length} Specialists · {services.length} Beauty Services
          </p>
        </div>
      </footer>

      {/* Live Notification Toast */}
      {toastNotification && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-white border border-[#5B3765] rounded-xl p-4 shadow-md flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-[#047857] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold text-[#241B29]">{toastNotification.title}</p>
            <p className="text-xs text-[#5C535A] leading-relaxed">{toastNotification.message}</p>
            <button
              type="button"
              onClick={() => {
                setActiveTab('notifications');
                setToastNotification(null);
              }}
              className="text-[11px] font-medium text-[#5B3765] hover:underline cursor-pointer"
            >
              Open Notifications
            </button>
          </div>
          <button
            type="button"
            onClick={() => setToastNotification(null)}
            aria-label="Dismiss notification"
            className="text-[#5C535A] hover:text-[#241B29] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Quick Booking & Admin Edit Drawers */}
      <AppointmentDrawer
        isOpen={apptDrawerOpen}
        mode={apptDrawerMode}
        employees={employees}
        services={services}
        appointments={appointments}
        initialAppointment={editingAppointment}
        prefill={apptPrefill}
        onClose={() => setApptDrawerOpen(false)}
        onCreate={async (payload) => {
          await handleCreateAppointment(payload);
        }}
        onUpdate={handleUpdateAppointment}
        onDelete={handleDeleteAppointment}
      />

      <EmployeeDrawer
        employee={editingEmployee}
        onClose={() => setEditingEmployee(null)}
        onSave={handleUpdateEmployee}
      />
    </div>
  );
}
