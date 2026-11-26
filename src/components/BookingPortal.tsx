import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, Check, CheckCircle2, Clock, Search } from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  Department,
  Employee,
  EmployeeStatus,
  SalonService,
  SmartBookingRecommendation,
} from '../types/salon';
import {
  addDaysISO,
  formatCurrency,
  formatDateHeading,
  formatDuration,
  formatTimeDisplay,
  getAllShiftSlotsWithAvailability,
  getTodayISO,
} from '../utils/scheduling';
import { SalonImage } from './SalonImage';

interface BookingPortalProps {
  employees: Employee[];
  services: SalonService[];
  appointments: Appointment[];
  preselectedEmployeeId?: string | null;
  onClearPreselectedEmployee?: () => void;
  onCreateBooking: (payload: {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    serviceId: string;
    employeeId: string;
    date: string;
    startTime: string;
    notes: string;
  }) => Promise<Appointment>;
  onNavigateAdmin: () => void;
  onNavigateNotifications: () => void;
}

export function BookingPortal({
  employees,
  services,
  appointments,
  preselectedEmployeeId,
  onClearPreselectedEmployee,
  onCreateBooking,
  onNavigateAdmin,
  onNavigateNotifications,
}: BookingPortalProps) {
  const today = getTodayISO();
  const tomorrow = addDaysISO(today, 1);

  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [selectedTime, setSelectedTime] = useState<string>('');

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<Appointment | null>(null);

  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiRecommendation, setAiRecommendation] = useState<SmartBookingRecommendation | null>(null);

  // Initialize default service & specialist
  useEffect(() => {
    if (services.length === 0 || employees.length === 0) return;

    if (preselectedEmployeeId) {
      const emp = employees.find((e) => e.id === preselectedEmployeeId);
      if (emp) {
        setDepartmentFilter(emp.department);
        const matchingSrv = services.find((s) => s.department === emp.department) ?? services[0];
        setSelectedServiceId(matchingSrv.id);
        setSelectedEmployeeId(emp.id);
        onClearPreselectedEmployee?.();
        return;
      }
    }

    if (!selectedServiceId) {
      setSelectedServiceId(services[0].id);
    }
  }, [services, employees, preselectedEmployeeId, onClearPreselectedEmployee, selectedServiceId]);

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) ?? services[0],
    [services, selectedServiceId]
  );

  const visibleServices = useMemo(() => {
    if (departmentFilter === 'all') return services;
    return services.filter((s) => s.department === departmentFilter);
  }, [services, departmentFilter]);

  const eligibleEmployees = useMemo(() => {
    if (!selectedService) return employees;
    return employees.filter((e) => e.department === selectedService.department);
  }, [employees, selectedService]);

  useEffect(() => {
    if (eligibleEmployees.length === 0) return;
    const stillValid = eligibleEmployees.some((e) => e.id === selectedEmployeeId);
    if (!stillValid) {
      const firstActive =
        eligibleEmployees.find((e) => e.status === EmployeeStatus.ON_DUTY) ?? eligibleEmployees[0];
      setSelectedEmployeeId(firstActive.id);
      setSelectedTime('');
    }
  }, [eligibleEmployees, selectedEmployeeId]);

  const selectedEmployee = useMemo(
    () => eligibleEmployees.find((e) => e.id === selectedEmployeeId) ?? eligibleEmployees[0],
    [eligibleEmployees, selectedEmployeeId]
  );

  const slotStatuses = useMemo(() => {
    if (!selectedEmployee || !selectedService) return [];
    return getAllShiftSlotsWithAvailability(
      selectedEmployee,
      appointments,
      selectedDate,
      selectedService.durationMinutes
    );
  }, [selectedEmployee, selectedService, appointments, selectedDate]);

  useEffect(() => {
    if (slotStatuses.length === 0) {
      setSelectedTime('');
      return;
    }
    const stillOpen = slotStatuses.some((s) => s.time === selectedTime && s.available);
    if (!stillOpen) {
      const firstOpen = slotStatuses.find((s) => s.available);
      setSelectedTime(firstOpen ? firstOpen.time : '');
    }
  }, [slotStatuses, selectedTime]);

  // Live strip stats for Today
  const onDutyCount = employees.filter((e) => e.status === EmployeeStatus.ON_DUTY).length;
  const bookedTodayCount = appointments.filter(
    (a) => a.date === today && a.status !== AppointmentStatus.CANCELLED
  ).length;
  const openSlotsTodayCount = useMemo(() => {
    return employees.reduce((sum, emp) => {
      if (emp.status === EmployeeStatus.DAY_OFF) return sum;
      const slots = getAllShiftSlotsWithAvailability(emp, appointments, today, 60);
      return sum + slots.filter((s) => s.available).length;
    }, 0);
  }, [employees, appointments, today]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedService || !selectedEmployee) {
      setError('Please select a beauty service and specialist.');
      return;
    }

    if (!selectedTime) {
      setError('Please select an available green time slot.');
      return;
    }

    if (!customerName.trim() || !customerPhone.trim()) {
      setError('Please enter your full name and phone number.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await onCreateBooking({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        serviceId: selectedService.id,
        employeeId: selectedEmployee.id,
        date: selectedDate,
        startTime: selectedTime,
        notes: notes.trim(),
      });
      setConfirmedBooking(created);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete booking.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSmartMatch = async (e: FormEvent) => {
    e.preventDefault();
    setAiError(null);
    setAiRecommendation(null);
    if (!aiQuery.trim()) {
      setAiError('Please describe the beauty treatment or preference you want matched.');
      return;
    }

    setAiLoading(true);
    try {
      const res = await fetch('/api/ai/recommend-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: aiQuery.trim(),
          preferredDate: selectedDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to generate a smart match.');
      }
      setAiRecommendation(data as SmartBookingRecommendation);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach Smart Booking Matcher.');
    } finally {
      setAiLoading(false);
    }
  };

  const applyRecommendation = () => {
    if (!aiRecommendation) return;
    const srv = services.find((s) => s.id === aiRecommendation.serviceId);
    if (srv) {
      setDepartmentFilter(srv.department);
      setSelectedServiceId(srv.id);
    }
    setSelectedEmployeeId(aiRecommendation.employeeId);
    setSelectedDate(aiRecommendation.date);
    setSelectedTime(aiRecommendation.startTime);
    setConfirmedBooking(null);
  };

  return (
    <div className="space-y-12">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-[#E6DDD0] rounded-xl p-8 lg:p-10">
          <div className="space-y-5">
            <p className="text-xs font-medium tracking-wide text-[#5B3765]">
              TIMORA · Smart Salon Management System
            </p>
            <h1 className="font-editorial text-4xl lg:text-5xl font-semibold tracking-tight text-[#241B29] leading-[1.08] [text-wrap:balance]">
              Effortless beauty booking with live specialist availability.
            </h1>
            <p className="text-[15px] leading-relaxed text-[#5C535A] max-w-xl">
              Reserve your visit with any of our ten curated hair, skin, nail, and brow specialists.
              Live green and red time slots prevent double bookings and keep every chair organized.
            </p>
          </div>

          <div className="pt-8 mt-8 border-t border-[#E6DDD0] flex flex-wrap items-center gap-4">
            <a
              href="#booking-studio"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap shrink-0"
            >
              <Calendar className="w-4 h-4" />
              <span>Book an Appointment</span>
            </a>
            <button
              type="button"
              onClick={onNavigateAdmin}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#241B29] bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg hover:bg-[#F3EDE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Open Admin Dashboard</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-xl overflow-hidden border border-[#E6DDD0] bg-[#F3EDE4] min-h-[300px]">
          <SalonImage
            src="/src/assets/images/timora_hero_lounge_1795434204371.jpg"
            alt="TIMORA beauty salon interior in warm beige travertine stone with plum velvet lounge seating"
            fallbackTitle="TIMORA Salon Lounge"
            className="w-full h-full lg:h-full object-cover"
          />
        </div>
      </section>

      {/* 4-Column Live Studio Strip */}
      <section aria-label="Live Salon Availability Overview" className="bg-white border border-[#E6DDD0] rounded-xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6DDD0]">
          <div className="p-6">
            <p className="text-xs font-medium text-[#5C535A]">Specialists Active</p>
            <p className="mt-2 text-3xl font-semibold text-[#241B29] tabular-nums">
              {onDutyCount} / {employees.length}
            </p>
            <p className="mt-1.5 text-xs text-[#5C535A]">Hair, skin, nails &amp; brows</p>
          </div>

          <div className="p-6">
            <p className="text-xs font-medium text-[#5C535A]">Available Slots Today</p>
            <p className="mt-2 text-3xl font-semibold text-[#047857] tabular-nums">
              {openSlotsTodayCount}
            </p>
            <p className="mt-1.5 text-xs text-[#047857]">Green open windows ready</p>
          </div>

          <div className="p-6">
            <p className="text-xs font-medium text-[#5C535A]">Booked Today</p>
            <p className="mt-2 text-3xl font-semibold text-[#B91C1C] tabular-nums">
              {bookedTodayCount}
            </p>
            <p className="mt-1.5 text-xs text-[#5C535A]">Double-booking protected</p>
          </div>

          <div className="p-6">
            <p className="text-xs font-medium text-[#5C535A]">Customer Updates</p>
            <p className="mt-2 text-3xl font-semibold text-[#5B3765]">Instant</p>
            <p className="mt-1.5 text-xs text-[#5C535A]">Live confirmation receipts</p>
          </div>
        </div>
      </section>

      {/* Interactive Customer Appointment Booking Studio */}
      <section id="booking-studio" className="scroll-mt-24 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#5B3765]">Online Reservation Desk</p>
            <h2 className="font-editorial text-3xl lg:text-4xl font-semibold text-[#241B29]">
              Book Your Appointment
            </h2>
          </div>

          {/* Explicit Color-Blind-Safe Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-2 font-medium text-[#047857]">
              <span className="w-3.5 h-3.5 rounded-sm bg-[#ECFDF5] border border-[#10B981] inline-block" />
              <span>Green = Available</span>
            </span>
            <span className="inline-flex items-center gap-2 font-medium text-[#B91C1C]">
              <span className="w-3.5 h-3.5 rounded-sm bg-[#FEF2F2] border border-[#EF4444] inline-block" />
              <span>Red = Booked (Unavailable)</span>
            </span>
          </div>
        </div>

        {/* Immediate Confirmation Receipt Banner */}
        {confirmedBooking && (
          <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <CheckCircle2 className="w-6 h-6 text-[#047857] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#065F46]">
                  Booking Confirmed for {confirmedBooking.customerName}
                </p>
                <p className="text-xs text-[#047857]">
                  {services.find((s) => s.id === confirmedBooking.serviceId)?.name} with{' '}
                  {employees.find((e) => e.id === confirmedBooking.employeeId)?.name} on{' '}
                  {formatDateHeading(confirmedBooking.date)} at{' '}
                  {formatTimeDisplay(confirmedBooking.startTime)}. Slot is now marked as Booked (Red).
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onNavigateNotifications}
                className="px-3.5 py-2 text-xs font-medium text-[#065F46] bg-white border border-[#A7F3D0] rounded-lg hover:bg-[#FAF7F2] transition-colors whitespace-nowrap cursor-pointer"
              >
                View Notification
              </button>
              <button
                type="button"
                onClick={() => setConfirmedBooking(null)}
                className="text-xs font-medium text-[#047857] hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Smart Booking Matcher */}
        <div className="bg-white border border-[#E6DDD0] rounded-xl p-4 sm:p-5 space-y-3">
          <form onSubmit={handleSmartMatch} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#5B3765] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={aiQuery}
                onChange={(e) => setAiQuery(e.target.value)}
                placeholder="Smart Match: describe what you need (e.g. caramel highlights, sensitive skin facial, gel manicure)..."
                aria-label="Describe your preferred treatment for AI Smart Match"
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] placeholder:text-[#8E8289] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
            <button
              type="submit"
              disabled={aiLoading}
              className="px-5 py-2.5 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {aiLoading ? 'Matching...' : 'Find Best Match'}
            </button>
          </form>

          {aiError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{aiError}</span>
            </div>
          )}

          {aiRecommendation && (() => {
            const recSrv = services.find((s) => s.id === aiRecommendation.serviceId);
            const recEmp = employees.find((e) => e.id === aiRecommendation.employeeId);
            return (
              <div className="p-4 rounded-lg bg-[#F8F4F9] border border-[#5B3765]/35 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  {recEmp && (
                    <div className="w-12 h-12 rounded-lg overflow-hidden border border-[#E6DDD0] shrink-0 bg-[#F3EDE4]">
                      <SalonImage
                        src={recEmp.avatarUrl}
                        alt={recEmp.name}
                        fallbackTitle={recEmp.initials}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-medium text-[#5B3765]">
                      Recommended Match · {formatDateHeading(aiRecommendation.date)} ·{' '}
                      <span className="text-[#047857] font-semibold">
                        {formatTimeDisplay(aiRecommendation.startTime)} Available
                      </span>
                    </p>
                    <p className="text-sm font-semibold text-[#241B29]">
                      {recSrv?.name} with {recEmp?.name}
                    </p>
                    <p className="text-xs text-[#5C535A]">{aiRecommendation.reason}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={applyRecommendation}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Apply to Booking
                </button>
              </div>
            );
          })()}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 Columns: Step 1 Service & Step 2 Specialist */}
          <div className="lg:col-span-7 space-y-6">
            {/* Step 1: Choose Beauty Service */}
            <div className="bg-white border border-[#E6DDD0] rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-[#241B29]">
                  1. Choose a Beauty Service
                </h3>
                <div className="flex flex-wrap items-center gap-1">
                  {['all', ...Object.values(Department)].map((dept) => (
                    <button
                      key={dept}
                      type="button"
                      onClick={() => {
                        setDepartmentFilter(dept);
                        if (dept !== 'all' && selectedService?.department !== dept) {
                          const firstInDept = services.find((s) => s.department === dept);
                          if (firstInDept) {
                            setSelectedServiceId(firstInDept.id);
                            setConfirmedBooking(null);
                          }
                        }
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        departmentFilter === dept
                          ? 'bg-[#5B3765] text-white'
                          : 'bg-[#FAF7F2] text-[#5C535A] hover:text-[#241B29]'
                      }`}
                    >
                      {dept === 'all' ? 'All' : dept}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {visibleServices.map((srv) => {
                  const isSelected = srv.id === selectedService?.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setSelectedServiceId(srv.id);
                        setConfirmedBooking(null);
                      }}
                      className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#F8F4F9] border-[#5B3765]'
                          : 'bg-[#FAF7F2]/60 border-[#E6DDD0] hover:border-[#5B3765]/50'
                      }`}
                    >
                      <div>
                        <p className="text-[11px] font-medium text-[#5B3765]">{srv.department}</p>
                        <p className="text-sm font-semibold text-[#241B29] mt-0.5">{srv.name}</p>
                      </div>
                      <div className="flex items-center justify-between text-xs pt-2 border-t border-[#E6DDD0]/80">
                        <span className="text-[#5C535A] tabular-nums">
                          {formatDuration(srv.durationMinutes)}
                        </span>
                        <span className="font-mono font-semibold text-[#241B29] tabular-nums">
                          {formatCurrency(srv.price)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Choose Specialist (with Profile Picture & Working Schedule) */}
            <div className="bg-white border border-[#E6DDD0] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-[#241B29]">
                  2. Select Your Specialist
                </h3>
                <span className="text-xs text-[#5C535A]">
                  Showing {eligibleEmployees.length} specialists for {selectedService?.department}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {eligibleEmployees.map((emp) => {
                  const isSelected = emp.id === selectedEmployee?.id;
                  const empSlots = getAllShiftSlotsWithAvailability(
                    emp,
                    appointments,
                    selectedDate,
                    selectedService?.durationMinutes ?? 60
                  );
                  const openCount = empSlots.filter((s) => s.available).length;
                  const bookedCount = empSlots.length - openCount;

                  return (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => {
                        setSelectedEmployeeId(emp.id);
                        setConfirmedBooking(null);
                      }}
                      className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-3.5 ${
                        isSelected
                          ? 'bg-[#F8F4F9] border-[#5B3765]'
                          : 'bg-[#FAF7F2]/60 border-[#E6DDD0] hover:border-[#5B3765]/50'
                      }`}
                    >
                      <div className="w-14 h-14 rounded-lg overflow-hidden border border-[#E6DDD0] shrink-0 bg-[#F3EDE4]">
                        <SalonImage
                          src={emp.avatarUrl}
                          alt={emp.name}
                          fallbackTitle={emp.initials}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-sm font-semibold text-[#241B29] truncate">{emp.name}</p>
                        <p className="text-xs text-[#5C535A] truncate">
                          {emp.role} · {emp.station}
                        </p>
                        <p className="text-[11px] font-mono text-[#5C535A] tabular-nums">
                          {emp.workingDays} · {emp.shiftStart}–{emp.shiftEnd}
                        </p>
                        <p className="text-[11px] font-medium pt-0.5 tabular-nums">
                          {emp.status === EmployeeStatus.DAY_OFF ? (
                            <span className="text-[#B91C1C]">Day Off (Unavailable)</span>
                          ) : (
                            <>
                              <span className="text-[#047857]">{openCount} Available</span>
                              <span className="text-[#5C535A]"> · </span>
                              <span className="text-[#B91C1C]">{bookedCount} Booked</span>
                            </>
                          )}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 5 Columns: Step 3 Date, Green/Red Availability Grid & Customer Form */}
          <div className="lg:col-span-5 bg-white border border-[#E6DDD0] rounded-xl p-6 space-y-5">
            <div className="space-y-3">
              <h3 className="text-base font-semibold text-[#241B29]">
                3. Pick Date &amp; Time Slot
              </h3>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDate(today)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    selectedDate === today
                      ? 'bg-[#5B3765] text-white border-[#5B3765]'
                      : 'bg-[#FAF7F2] text-[#241B29] border-[#E6DDD0]'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(tomorrow)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    selectedDate === tomorrow
                      ? 'bg-[#5B3765] text-white border-[#5B3765]'
                      : 'bg-[#FAF7F2] text-[#241B29] border-[#E6DDD0]'
                  }`}
                >
                  Tomorrow
                </button>
                <input
                  type="date"
                  value={selectedDate}
                  min={today}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  aria-label="Appointment date"
                  className="flex-1 min-w-[140px] px-3 py-1.5 text-xs font-mono tabular-nums bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                />
              </div>
            </div>

            {/* Live Green / Red Slot Grid */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[#5C535A]">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#5B3765]" />
                  <span>{selectedEmployee?.name}&apos;s Schedule</span>
                </span>
                <span className="font-mono tabular-nums">{formatDateHeading(selectedDate)}</span>
              </div>

              {selectedEmployee?.status === EmployeeStatus.DAY_OFF ? (
                <div className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  {selectedEmployee.name} is marked as Day Off. Select another specialist or date.
                </div>
              ) : slotStatuses.length === 0 ? (
                <div className="p-4 rounded-lg bg-[#FAF7F2] border border-[#E6DDD0] text-xs text-[#5C535A]">
                  No shift windows available for this duration.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[260px] overflow-y-auto pr-1">
                  {slotStatuses.map((slot) => {
                    const isPicked = slot.available && selectedTime === slot.time;
                    if (!slot.available) {
                      return (
                        <button
                          key={slot.time}
                          type="button"
                          disabled
                          title="Already booked — double booking prevented"
                          className="px-2.5 py-2 rounded-lg border bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C] text-left cursor-not-allowed opacity-90"
                        >
                          <span className="block font-mono text-xs font-medium tabular-nums line-through">
                            {formatTimeDisplay(slot.time)}
                          </span>
                          <span className="block text-[10px] font-semibold">Booked</span>
                        </button>
                      );
                    }

                    return (
                      <button
                        key={slot.time}
                        type="button"
                        onClick={() => setSelectedTime(slot.time)}
                        className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          isPicked
                            ? 'bg-[#5B3765] border-[#5B3765] text-white'
                            : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857] hover:border-[#047857]'
                        }`}
                      >
                        <span className="block font-mono text-xs font-semibold tabular-nums">
                          {formatTimeDisplay(slot.time)}
                        </span>
                        <span className="block text-[10px] font-medium">
                          {isPicked ? 'Selected' : 'Available'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Guest Form */}
            <form onSubmit={handleSubmit} className="pt-4 border-t border-[#E6DDD0] space-y-3.5">
              {error && (
                <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="portal-name" className="block text-xs font-medium text-[#241B29]">
                  Your Full Name
                </label>
                <input
                  id="portal-name"
                  type="text"
                  required
                  placeholder="e.g. Sophia Laurent"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="portal-phone" className="block text-xs font-medium text-[#241B29]">
                    Phone Number
                  </label>
                  <input
                    id="portal-phone"
                    type="tel"
                    required
                    placeholder="(415) 555-0188"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="portal-email" className="block text-xs font-medium text-[#5C535A]">
                    Email (Confirmation)
                  </label>
                  <input
                    id="portal-email"
                    type="email"
                    placeholder="you@example.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="portal-notes" className="block text-xs font-medium text-[#5C535A]">
                  Styling Notes (Optional)
                </label>
                <input
                  id="portal-notes"
                  type="text"
                  placeholder="Preferences, allergies, or special occasion"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF7F2] border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                />
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                <div className="text-xs">
                  <p className="text-[#5C535A]">Total Treatment</p>
                  <p className="font-mono font-semibold text-[#241B29] tabular-nums">
                    {selectedService ? formatCurrency(selectedService.price) : '$0'} ·{' '}
                    {selectedService ? formatDuration(selectedService.durationMinutes) : ''}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={submitting || !selectedTime}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <span>Confirming...</span>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Confirm Appointment</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
