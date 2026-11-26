import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import {
  AdminAiResponse,
  Appointment,
  AppointmentStatus,
  Department,
  Employee,
  EmployeeStatus,
  SalonService,
} from '../types/salon';
import {
  addDaysISO,
  formatCurrency,
  formatDateHeading,
  formatDuration,
  formatTimeDisplay,
  getAllShiftSlotsWithAvailability,
  getEmployeeDayMetrics,
  getTodayISO,
  minutesToTime,
  timeToMinutes,
} from '../utils/scheduling';
import { SalonImage } from './SalonImage';

interface AdminDashboardProps {
  employees: Employee[];
  services: SalonService[];
  appointments: Appointment[];
  selectedDate: string;
  onChangeDate: (date: string) => void;
  onOpenNewAppointment: (prefill?: {
    department?: Department;
    employeeId?: string;
    date?: string;
    startTime?: string;
  }) => void;
  onSelectAppointment: (appointment: Appointment) => void;
  onQuickStatusChange: (id: string, nextStatus: AppointmentStatus) => Promise<void>;
  onEditEmployee: (employee: Employee) => void;
  onChangeEmployeeStatus: (id: string, status: EmployeeStatus) => Promise<void>;
}

const GRID_START_MIN = 9 * 60;
const GRID_END_MIN = 19 * 60;
const SLOT_STEP_MIN = 30;
const SLOT_HEIGHT_PX = 40;

export function AdminDashboard({
  employees,
  services,
  appointments,
  selectedDate,
  onChangeDate,
  onOpenNewAppointment,
  onSelectAppointment,
  onQuickStatusChange,
  onEditEmployee,
  onChangeEmployeeStatus,
}: AdminDashboardProps) {
  const [adminView, setAdminView] = useState<'matrix' | 'queue' | 'employees' | 'ai'>('matrix');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [aiQuestion, setAiQuestion] = useState('');
  const [lastAskedQuestion, setLastAskedQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiData, setAiData] = useState<AdminAiResponse | null>(null);

  const today = getTodayISO();
  const tomorrow = addDaysISO(today, 1);

  const timeSlots = useMemo(() => {
    const list: number[] = [];
    for (let m = GRID_START_MIN; m < GRID_END_MIN; m += SLOT_STEP_MIN) {
      list.push(m);
    }
    return list;
  }, []);

  const visibleEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      if (departmentFilter !== 'all' && emp.department !== departmentFilter) return false;
      if (employeeFilter !== 'all' && emp.id !== employeeFilter) return false;
      if (adminView === 'employees' && q) {
        const hay = `${emp.name} ${emp.role} ${emp.station} ${emp.specialties.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, departmentFilter, employeeFilter, adminView, searchQuery]);

  const dayAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appointments
      .filter((appt) => {
        if (appt.date !== selectedDate) return false;
        const emp = employees.find((e) => e.id === appt.employeeId);
        const srv = services.find((s) => s.id === appt.serviceId);

        if (departmentFilter !== 'all' && emp?.department !== departmentFilter) return false;
        if (employeeFilter !== 'all' && appt.employeeId !== employeeFilter) return false;
        if (statusFilter !== 'all' && appt.status !== statusFilter) return false;

        if (q) {
          const hay = `${appt.customerName} ${appt.customerPhone} ${srv?.name ?? ''} ${emp?.name ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  }, [appointments, selectedDate, employees, services, departmentFilter, employeeFilter, statusFilter, searchQuery]);

  // Daily KPI metrics
  const allActiveForDay = appointments.filter(
    (a) => a.date === selectedDate && a.status !== AppointmentStatus.CANCELLED
  );
  const onDutyCount = employees.filter((e) => e.status === EmployeeStatus.ON_DUTY).length;
  const projectedRevenue = allActiveForDay.reduce((sum, a) => sum + a.price, 0);
  const availableSlotsForDay = useMemo(() => {
    return employees.reduce((sum, emp) => {
      if (emp.status === EmployeeStatus.DAY_OFF) return sum;
      const slots = getAllShiftSlotsWithAvailability(emp, appointments, selectedDate, 60);
      return sum + slots.filter((s) => s.available).length;
    }, 0);
  }, [employees, appointments, selectedDate]);

  const getService = (id: string) => services.find((s) => s.id === id);
  const getEmployee = (id: string) => employees.find((e) => e.id === id);

  const nextActionForStatus = (
    status: AppointmentStatus
  ): { label: string; next: AppointmentStatus } | null => {
    switch (status) {
      case AppointmentStatus.CONFIRMED:
        return { label: 'Check In', next: AppointmentStatus.CHECKED_IN };
      case AppointmentStatus.CHECKED_IN:
        return { label: 'Seat', next: AppointmentStatus.IN_CHAIR };
      case AppointmentStatus.IN_CHAIR:
        return { label: 'Complete', next: AppointmentStatus.COMPLETED };
      default:
        return null;
    }
  };

  const handleAdvanceStatus = async (appt: Appointment, next: AppointmentStatus) => {
    setUpdatingId(appt.id);
    try {
      await onQuickStatusChange(appt.id, next);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleEmployeeStatusClick = async (id: string, next: EmployeeStatus) => {
    setUpdatingId(id);
    try {
      await onChangeEmployeeStatus(id, next);
    } finally {
      setUpdatingId(null);
    }
  };

  const runAdminAnalysis = useCallback(
    async (customQuestion?: string) => {
      const asked = (customQuestion !== undefined ? customQuestion : aiQuestion).trim();
      setAiLoading(true);
      setAiError(null);
      try {
        const res = await fetch('/api/ai/admin-insights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            focusDate: selectedDate,
            question: asked,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Unable to generate AI operational insights.');
        }
        setLastAskedQuestion(asked);
        setAiData(data as AdminAiResponse);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Unable to reach AI Admin Assistant.');
      } finally {
        setAiLoading(false);
      }
    },
    [selectedDate, aiQuestion]
  );

  useEffect(() => {
    if (
      adminView === 'ai' &&
      !aiLoading &&
      !aiError &&
      (!aiData || aiData.metrics.focusDate !== selectedDate)
    ) {
      runAdminAnalysis('');
    }
  }, [adminView, aiData, aiLoading, aiError, selectedDate, runAdminAnalysis]);

  return (
    <div className="space-y-6">
      {/* Header & Date Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#5B3765]">TIMORA Operations Command</p>
          <h1 className="font-editorial text-3xl lg:text-4xl font-semibold text-[#241B29]">
            Salon Admin Dashboard
          </h1>
          <p className="mt-1 text-sm text-[#5C535A]">
            Monitor all {employees.length} specialists, view green/red slot availability, and organize daily bookings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center bg-white border border-[#E6DDD0] rounded-lg p-1">
            <button
              type="button"
              onClick={() => onChangeDate(addDaysISO(selectedDate, -1))}
              aria-label="Previous day"
              className="p-1.5 rounded-md text-[#5C535A] hover:text-[#241B29] hover:bg-[#FAF7F2] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeDate(today)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                selectedDate === today
                  ? 'bg-[#5B3765] text-white'
                  : 'text-[#5C535A] hover:text-[#241B29]'
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => onChangeDate(tomorrow)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                selectedDate === tomorrow
                  ? 'bg-[#5B3765] text-white'
                  : 'text-[#5C535A] hover:text-[#241B29]'
              }`}
            >
              Tomorrow
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && onChangeDate(e.target.value)}
              aria-label="Choose admin schedule date"
              className="px-2 py-1 text-xs font-mono tabular-nums text-[#241B29] bg-transparent border-none focus:outline-none cursor-pointer"
            />
            <button
              type="button"
              onClick={() => onChangeDate(addDaysISO(selectedDate, 1))}
              aria-label="Next day"
              className="p-1.5 rounded-md text-[#5C535A] hover:text-[#241B29] hover:bg-[#FAF7F2] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 4-Column Admin KPI Strip */}
      <section aria-label="Admin Daily Metrics" className="bg-white border border-[#E6DDD0] rounded-xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6DDD0]">
          <div className="p-5">
            <p className="text-xs font-medium text-[#5C535A]">Daily Bookings ({formatDateHeading(selectedDate)})</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#B91C1C] tabular-nums">
              {allActiveForDay.length} Booked
            </p>
            <p className="mt-1 text-xs text-[#5C535A]">Red slots locked from double-booking</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-[#5C535A]">Open 1-Hr Availability</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#047857] tabular-nums">
              {availableSlotsForDay} Available
            </p>
            <p className="mt-1 text-xs text-[#5C535A]">Green open windows across team</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-[#5C535A]">Specialists On Duty</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#241B29] tabular-nums">
              {onDutyCount} / {employees.length}
            </p>
            <p className="mt-1 text-xs text-[#5C535A]">Live shift roster status</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-[#5C535A]">Projected Day Revenue</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#5B3765] tabular-nums">
              {formatCurrency(projectedRevenue)}
            </p>
            <p className="mt-1 text-xs text-[#5C535A]">Confirmed &amp; completed visits</p>
          </div>
        </div>
      </section>

      {/* Admin Sub-View Switcher & Filters */}
      <div className="bg-white border border-[#E6DDD0] rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg p-1 gap-1">
          <button
            type="button"
            onClick={() => setAdminView('matrix')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              adminView === 'matrix'
                ? 'bg-[#5B3765] text-white'
                : 'text-[#5C535A] hover:text-[#241B29]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Schedule Matrix (Green / Red)</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminView('queue')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              adminView === 'queue'
                ? 'bg-[#5B3765] text-white'
                : 'text-[#5C535A] hover:text-[#241B29]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Daily Bookings Queue ({allActiveForDay.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminView('employees')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              adminView === 'employees'
                ? 'bg-[#5B3765] text-white'
                : 'text-[#5C535A] hover:text-[#241B29]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Manage 10 Employees</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminView('ai')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              adminView === 'ai'
                ? 'bg-[#5B3765] text-white'
                : 'text-[#5C535A] hover:text-[#241B29]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>AI Assistant</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={departmentFilter}
            onChange={(e) => {
              setDepartmentFilter(e.target.value);
              setEmployeeFilter('all');
            }}
            aria-label="Filter by department"
            className="px-3 py-1.5 text-xs bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
          >
            <option value="all">All Departments ({employees.length})</option>
            {Object.values(Department).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          {adminView !== 'employees' && (
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              aria-label="Filter by specialist"
              className="px-3 py-1.5 text-xs bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
            >
              <option value="all">All Specialists</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.station})
                </option>
              ))}
            </select>
          )}

          <div className="relative flex-1 sm:w-60">
            <Search className="w-3.5 h-3.5 text-[#5C535A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guest or specialist..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] placeholder:text-[#8E8289] focus:outline-none focus:border-[#5B3765]"
            />
          </div>
        </div>
      </div>

      {/* VIEW 1: SCHEDULE MATRIX (GREEN = AVAILABLE, RED = BOOKED) */}
      {adminView === 'matrix' && (
        <div className="bg-white border border-[#E6DDD0] rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#FAF7F2] border-b border-[#E6DDD0] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#047857]">
                <span className="w-3 h-3 rounded-xs bg-[#ECFDF5] border border-[#10B981] inline-block" />
                <span>Green = Available Slot (Click to Book)</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-[#B91C1C]">
                <span className="w-3 h-3 rounded-xs bg-[#FEF2F2] border border-[#EF4444] inline-block" />
                <span>Red = Booked Slot (Click to Manage)</span>
              </span>
            </div>
            <span className="font-mono tabular-nums text-[#5C535A]">
              {formatDateHeading(selectedDate)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[980px]">
              {/* Specialist Headers with Profile Photos */}
              <div
                className="grid border-b border-[#E6DDD0] bg-[#FAF7F2]/60"
                style={{
                  gridTemplateColumns: `84px repeat(${visibleEmployees.length}, minmax(160px, 1fr))`,
                }}
              >
                <div className="p-3 border-r border-[#E6DDD0] flex items-center justify-center text-[11px] font-medium text-[#5C535A]">
                  <Clock className="w-3.5 h-3.5 mr-1" />
                  <span>Time</span>
                </div>
                {visibleEmployees.map((emp) => (
                  <div
                    key={emp.id}
                    className="p-3 border-r last:border-r-0 border-[#E6DDD0] flex items-center gap-2.5"
                  >
                    <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#E6DDD0] shrink-0 bg-[#F3EDE4]">
                      <SalonImage
                        src={emp.avatarUrl}
                        alt={emp.name}
                        fallbackTitle={emp.initials}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#241B29] truncate">{emp.name}</p>
                      <p className="text-[11px] text-[#5C535A] truncate">
                        {emp.station} ·{' '}
                        <span
                          className={
                            emp.status === EmployeeStatus.ON_DUTY
                              ? 'text-[#047857] font-medium'
                              : emp.status === EmployeeStatus.ON_BREAK
                                ? 'text-[#B45309] font-medium'
                                : 'text-[#B91C1C] font-medium'
                          }
                        >
                          {emp.status}
                        </span>
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Time Slots Body */}
              <div
                className="grid relative"
                style={{
                  gridTemplateColumns: `84px repeat(${visibleEmployees.length}, minmax(160px, 1fr))`,
                }}
              >
                <div className="border-r border-[#E6DDD0] bg-[#FAF7F2]/40">
                  {timeSlots.map((mins) => (
                    <div
                      key={mins}
                      style={{ height: `${SLOT_HEIGHT_PX}px` }}
                      className="px-2.5 border-b border-[#E6DDD0]/70 flex items-start pt-1.5 justify-end"
                    >
                      {mins % 60 === 0 ? (
                        <span className="font-mono text-[11px] font-medium text-[#5C535A] tabular-nums">
                          {formatTimeDisplay(minutesToTime(mins))}
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-[#8E8289] tabular-nums">:30</span>
                      )}
                    </div>
                  ))}
                </div>

                {visibleEmployees.map((emp) => {
                  const empShiftStart = timeToMinutes(emp.shiftStart);
                  const empShiftEnd = timeToMinutes(emp.shiftEnd);
                  const empAppts = dayAppointments.filter(
                    (a) => a.employeeId === emp.id && a.status !== AppointmentStatus.CANCELLED
                  );

                  return (
                    <div
                      key={emp.id}
                      className="relative border-r last:border-r-0 border-[#E6DDD0]"
                    >
                      {timeSlots.map((mins) => {
                        const isOffDuty =
                          emp.status === EmployeeStatus.DAY_OFF ||
                          mins < empShiftStart ||
                          mins >= empShiftEnd;
                        const slotStr = minutesToTime(mins);

                        return (
                          <button
                            key={mins}
                            type="button"
                            disabled={isOffDuty}
                            onClick={() =>
                              onOpenNewAppointment({
                                employeeId: emp.id,
                                department: emp.department,
                                date: selectedDate,
                                startTime: slotStr,
                              })
                            }
                            style={{ height: `${SLOT_HEIGHT_PX}px` }}
                            className={`w-full block border-b border-[#E6DDD0]/60 text-left transition-colors group ${
                              isOffDuty
                                ? 'bg-[#F3EDE4]/70 cursor-not-allowed'
                                : 'bg-[#ECFDF5]/45 hover:bg-[#ECFDF5] cursor-pointer'
                            }`}
                          >
                            {!isOffDuty && (
                              <span className="opacity-0 group-hover:opacity-100 text-[10px] font-medium text-[#047857] px-2 flex items-center gap-1 h-full">
                                <Plus className="w-3 h-3" />
                                <span>Available · {formatTimeDisplay(slotStr)}</span>
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {/* Booked Appointment Blocks (RED Booked state) */}
                      {empAppts.map((appt) => {
                        const startMin = timeToMinutes(appt.startTime);
                        const offsetSlots = (startMin - GRID_START_MIN) / SLOT_STEP_MIN;
                        const spanSlots = appt.durationMinutes / SLOT_STEP_MIN;
                        const topPx = Math.max(0, offsetSlots * SLOT_HEIGHT_PX + 2);
                        const heightPx = Math.max(SLOT_HEIGHT_PX - 4, spanSlots * SLOT_HEIGHT_PX - 4);
                        const srv = getService(appt.serviceId);

                        return (
                          <button
                            key={appt.id}
                            type="button"
                            onClick={() => onSelectAppointment(appt)}
                            style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                            className="absolute left-1 right-1 z-10 rounded-lg border bg-[#FEF2F2] border-[#FECACA] hover:border-[#B91C1C] px-2.5 py-1.5 text-left flex flex-col justify-between overflow-hidden transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center justify-between gap-1.5">
                                <p className="text-xs font-semibold text-[#241B29] truncate">
                                  {appt.customerName}
                                </p>
                                <span className="text-[10px] font-semibold text-[#B91C1C] whitespace-nowrap shrink-0">
                                  Booked · {appt.status}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#5C535A] truncate">
                                {srv?.name ?? 'Treatment'}
                              </p>
                            </div>
                            {heightPx >= 60 && (
                              <p className="text-[10px] font-mono text-[#78716C] tabular-nums truncate">
                                {formatTimeDisplay(appt.startTime)} · {formatDuration(appt.durationMinutes)}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: DAILY BOOKINGS QUEUE */}
      {adminView === 'queue' && (
        <div className="bg-white border border-[#E6DDD0] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E6DDD0] flex flex-wrap items-center justify-between gap-3 bg-[#FAF7F2]">
            <div className="flex flex-wrap items-center gap-1.5">
              {['all', ...Object.values(AppointmentStatus)].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#5B3765] text-white'
                      : 'text-[#5C535A] hover:text-[#241B29] hover:bg-white'
                  }`}
                >
                  {st === 'all' ? 'All Visits' : st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onOpenNewAppointment({ date: selectedDate })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Booking</span>
            </button>
          </div>

          {dayAppointments.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-3">
              <Calendar className="w-6 h-6 text-[#5B3765] mx-auto" />
              <p className="text-sm font-medium text-[#241B29]">
                No bookings found for this date and filter
              </p>
              <button
                type="button"
                onClick={() => onOpenNewAppointment({ date: selectedDate })}
                className="px-4 py-2 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] cursor-pointer"
              >
                Create Booking
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6DDD0] text-[11px] font-medium text-[#5C535A] bg-[#FAF7F2]/60">
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Service</th>
                    <th className="py-2.5 px-4">Specialist</th>
                    <th className="py-2.5 px-4 text-right">Price</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6DDD0] text-sm">
                  {dayAppointments.map((appt) => {
                    const emp = getEmployee(appt.employeeId);
                    const srv = getService(appt.serviceId);
                    const quickAction = nextActionForStatus(appt.status);

                    return (
                      <tr key={appt.id} className="hover:bg-[#FAF7F2]/70 transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-[#241B29] tabular-nums whitespace-nowrap">
                          {formatTimeDisplay(appt.startTime)}
                          <span className="block text-[11px] text-[#5C535A]">
                            {formatDuration(appt.durationMinutes)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-[#241B29]">{appt.customerName}</p>
                          <p className="text-xs font-mono text-[#5C535A] tabular-nums">
                            {appt.customerPhone}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-[#241B29]">{srv?.name ?? 'Treatment'}</p>
                          {appt.notes && (
                            <p className="text-xs text-[#5C535A] truncate max-w-xs">{appt.notes}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            {emp && (
                              <div className="w-7 h-7 rounded-md overflow-hidden border border-[#E6DDD0] shrink-0">
                                <SalonImage
                                  src={emp.avatarUrl}
                                  alt={emp.name}
                                  fallbackTitle={emp.initials}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            )}
                            <div>
                              <p className="text-xs font-medium text-[#241B29]">{emp?.name}</p>
                              <p className="text-[11px] text-[#5C535A]">{emp?.station}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-[#241B29] tabular-nums whitespace-nowrap">
                          {formatCurrency(appt.price)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${
                              appt.status === AppointmentStatus.CANCELLED
                                ? 'text-[#047857]'
                                : appt.status === AppointmentStatus.COMPLETED
                                  ? 'text-[#5C535A]'
                                  : 'text-[#B91C1C]'
                            }`}
                          >
                            {appt.status === AppointmentStatus.CANCELLED
                              ? 'Cancelled (Slot Open)'
                              : `Booked · ${appt.status}`}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {quickAction && (
                              <button
                                type="button"
                                disabled={updatingId === appt.id}
                                onClick={() => handleAdvanceStatus(appt, quickAction.next)}
                                className="px-2.5 py-1 text-xs font-medium text-white bg-[#5B3765] rounded-md hover:bg-[#46284F] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {quickAction.label}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onSelectAppointment(appt)}
                              className="px-2.5 py-1 text-xs font-medium text-[#241B29] bg-[#FAF7F2] border border-[#E6DDD0] rounded-md hover:bg-[#F3EDE4] transition-colors cursor-pointer"
                            >
                              Manage
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: MANAGE ALL 10 EMPLOYEES */}
      {adminView === 'employees' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {visibleEmployees.map((emp) => {
            const metrics = getEmployeeDayMetrics(emp, appointments, selectedDate);
            const slots = getAllShiftSlotsWithAvailability(emp, appointments, selectedDate, 60);
            const openCount = slots.filter((s) => s.available).length;

            return (
              <article
                key={emp.id}
                className="bg-white border border-[#E6DDD0] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-14 h-14 rounded-lg overflow-hidden border border-[#E6DDD0] bg-[#F3EDE4] shrink-0">
                      <SalonImage
                        src={emp.avatarUrl}
                        alt={emp.name}
                        fallbackTitle={emp.initials}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-[#241B29] truncate">{emp.name}</h2>
                      <p className="text-xs text-[#5C535A] truncate">
                        {emp.role} · {emp.station}
                      </p>
                      <p className="text-xs font-medium text-[#5B3765] mt-0.5 truncate">
                        {emp.specialties.join(' · ')}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onEditEmployee(emp)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#241B29] bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg hover:bg-[#F3EDE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="pt-3 border-t border-[#E6DDD0] grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <p className="text-[#5C535A]">Schedule</p>
                    <p className="mt-0.5 font-mono font-medium text-[#241B29] tabular-nums">
                      {emp.workingDays}
                    </p>
                    <p className="font-mono text-[11px] text-[#5C535A] tabular-nums">
                      {emp.shiftStart}–{emp.shiftEnd}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#5C535A]">Availability</p>
                    <p className="mt-0.5 font-mono font-medium text-[#047857] tabular-nums">
                      {emp.status === EmployeeStatus.DAY_OFF ? '0 Open' : `${openCount} Open`}
                    </p>
                    <p className="font-mono text-[11px] text-[#B91C1C] tabular-nums">
                      {metrics.bookedCount} Booked
                    </p>
                  </div>
                  <div>
                    <p className="text-[#5C535A]">Booked Value</p>
                    <p className="mt-0.5 font-mono font-medium text-[#241B29] tabular-nums">
                      {formatCurrency(metrics.revenue)}
                    </p>
                    <p className="font-mono text-[11px] text-[#5C535A] tabular-nums">
                      {metrics.utilizationPct}% load
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E6DDD0] flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg p-0.5">
                    {Object.values(EmployeeStatus).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={updatingId === emp.id}
                        onClick={() => handleEmployeeStatusClick(emp.id, st)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          emp.status === st
                            ? st === EmployeeStatus.ON_DUTY
                              ? 'bg-[#047857] text-white'
                              : st === EmployeeStatus.ON_BREAK
                                ? 'bg-[#B45309] text-white'
                                : 'bg-[#B91C1C] text-white'
                            : 'text-[#5C535A] hover:text-[#241B29]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEmployeeFilter(emp.id);
                      setAdminView('matrix');
                    }}
                    className="text-xs font-medium text-[#5B3765] hover:underline cursor-pointer"
                  >
                    View Chair Column
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* VIEW 4: AI ADMIN ASSISTANT */}
      {adminView === 'ai' && (
        <div className="space-y-6">
          {/* Prompt & Refresh Toolbar */}
          <div className="bg-white border border-[#E6DDD0] rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-2xl font-semibold text-[#241B29]">
                  AI Admin Assistant
                </h2>
                <p className="text-xs text-[#5C535A]">
                  Live daily &amp; weekly booking review, peak hours analysis, top services, and shift balancing.
                </p>
              </div>
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => runAdminAnalysis()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                <span>{aiLoading ? 'Analyzing...' : 'Refresh Analysis'}</span>
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAdminAnalysis(aiQuestion.trim());
              }}
              className="flex flex-col sm:flex-row gap-3"
            >
              <input
                type="text"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                placeholder="Ask a question (e.g. Which specialist needs relief during peak hours? / ما هي أوقات الذروة؟)"
                aria-label="Ask AI Admin Assistant"
                className="flex-1 px-3.5 py-2 text-sm bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] placeholder:text-[#8E8289] focus:outline-none focus:border-[#5B3765]"
              />
              <button
                type="submit"
                disabled={aiLoading}
                className="px-4 py-2 text-xs font-medium text-[#241B29] bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg hover:bg-[#F3EDE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                Ask Assistant
              </button>
            </form>

            {aiError && (
              <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}
          </div>

          {aiLoading && !aiData && (
            <div className="bg-white border border-[#E6DDD0] rounded-xl p-8 text-center text-sm text-[#5C535A]">
              Analyzing salon bookings, peak hours, and specialist schedules...
            </div>
          )}

          {aiData && (
            <div className="space-y-6">
              {/* Executive Summary & Daily/Weekly Totals */}
              <div className="bg-white border border-[#E6DDD0] rounded-xl p-6 space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-4 border-b border-[#E6DDD0]">
                  <div>
                    <p className="text-xs text-[#5C535A]">Daily Bookings</p>
                    <p className="mt-1 text-xl font-semibold text-[#241B29] tabular-nums">
                      {aiData.metrics.dailyBookingsCount} visits ·{' '}
                      {formatCurrency(aiData.metrics.dailyRevenue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C535A]">Weekly Window (7 Days)</p>
                    <p className="mt-1 text-xl font-semibold text-[#5B3765] tabular-nums">
                      {aiData.metrics.weeklyBookingsCount} visits ·{' '}
                      {formatCurrency(aiData.metrics.weeklyRevenue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C535A]">Leading Service</p>
                    <p className="mt-1 text-sm font-semibold text-[#241B29] truncate">
                      {aiData.metrics.topServices[0]?.name ?? 'N/A'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C535A]">Peak Hour</p>
                    <p className="mt-1 text-xl font-semibold text-[#241B29] tabular-nums">
                      {
                        [...aiData.metrics.peakHours].sort((a, b) => b.count - a.count)[0]
                          ?.hourLabel
                      }
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-[#241B29]">Operational Summary</h3>
                  <p className="text-sm leading-relaxed text-[#5C535A]">{aiData.insights.summary}</p>
                  {lastAskedQuestion && aiData.insights.answerToQuestion && (
                    <div className="mt-3 p-4 rounded-lg bg-[#F8F4F9] border border-[#E6DDD0] space-y-1">
                      <p className="text-xs font-medium text-[#5B3765]">Answer to Your Question</p>
                      <p className="text-sm text-[#241B29] leading-relaxed">
                        {aiData.insights.answerToQuestion}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Peak Hours & Top Requested Services */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-[#E6DDD0] rounded-xl p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#241B29]">Peak Hours Analysis</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#5C535A]">
                      {aiData.insights.peakHoursAnalysis}
                    </p>
                  </div>
                  <div className="space-y-2 pt-2 border-t border-[#E6DDD0]">
                    {aiData.metrics.peakHours.map((slot) => {
                      const maxCount = Math.max(
                        1,
                        ...aiData.metrics.peakHours.map((p) => p.count)
                      );
                      const pct = Math.round((slot.count / maxCount) * 100);
                      return (
                        <div key={slot.hourLabel} className="flex items-center gap-3 text-xs">
                          <span className="font-mono text-[#5C535A] tabular-nums w-16 shrink-0">
                            {slot.hourLabel}
                          </span>
                          <div className="flex-1 h-2 bg-[#FAF7F2] rounded-sm overflow-hidden">
                            <div
                              className="h-full bg-[#5B3765]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono font-medium text-[#241B29] tabular-nums w-14 text-right">
                            {slot.count} visits
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white border border-[#E6DDD0] rounded-xl p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#241B29]">
                      Most Requested Services
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#5C535A]">
                      {aiData.insights.topServicesInsight}
                    </p>
                  </div>
                  <div className="divide-y divide-[#E6DDD0] border-t border-[#E6DDD0]">
                    {aiData.metrics.topServices.map((srv) => (
                      <div
                        key={srv.serviceId}
                        className="py-3 flex items-center justify-between gap-4 text-xs"
                      >
                        <span className="font-medium text-[#241B29]">{srv.name}</span>
                        <span className="font-mono text-[#5C535A] tabular-nums shrink-0">
                          {srv.bookings} bookings · {formatCurrency(srv.revenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Schedule Distribution Recommendations */}
              <div className="bg-white border border-[#E6DDD0] rounded-xl p-6 space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-[#241B29]">
                    Schedule Optimization Recommendations
                  </h3>
                  <p className="text-xs text-[#5C535A]">
                    AI-suggested shift and workload improvements across the 10 specialists.
                  </p>
                </div>

                <div className="divide-y divide-[#E6DDD0] border-t border-[#E6DDD0]">
                  {aiData.insights.scheduleRecommendations.map((rec, idx) => {
                    const matchedEmp = employees.find(
                      (e) => e.name.toLowerCase() === rec.employeeName.toLowerCase()
                    );
                    return (
                      <div
                        key={`${rec.employeeName}-${idx}`}
                        className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {matchedEmp && (
                            <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#E6DDD0] shrink-0">
                              <SalonImage
                                src={matchedEmp.avatarUrl}
                                alt={matchedEmp.name}
                                fallbackTitle={matchedEmp.initials}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-[#241B29]">
                              {rec.employeeName} ·{' '}
                              <span className="font-mono text-[#5B3765] tabular-nums">
                                {rec.currentLoad}
                              </span>
                            </p>
                            <p className="text-xs text-[#5C535A] leading-relaxed">
                              {rec.recommendation}
                            </p>
                          </div>
                        </div>

                        {matchedEmp && (
                          <button
                            type="button"
                            onClick={() => onEditEmployee(matchedEmp)}
                            className="px-3 py-1.5 text-xs font-medium text-[#241B29] bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg hover:bg-[#F3EDE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Edit Shift
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
