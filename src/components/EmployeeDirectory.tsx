import { useMemo, useState } from 'react';
import { Calendar, Clock, Search } from 'lucide-react';
import {
  Appointment,
  Department,
  Employee,
  EmployeeStatus,
} from '../types/salon';
import {
  getAllShiftSlotsWithAvailability,
  getTodayISO,
} from '../utils/scheduling';
import { SalonImage } from './SalonImage';

interface EmployeeDirectoryProps {
  employees: Employee[];
  appointments: Appointment[];
  onBookWithEmployee: (employee: Employee) => void;
}

export function EmployeeDirectory({
  employees,
  appointments,
  onBookWithEmployee,
}: EmployeeDirectoryProps) {
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const today = getTodayISO();

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      if (departmentFilter !== 'all' && emp.department !== departmentFilter) return false;
      if (q) {
        const hay = `${emp.name} ${emp.role} ${emp.specialties.join(' ')} ${emp.workingDays}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, departmentFilter, searchQuery]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#5B3765]">TIMORA Atelier Specialists</p>
          <h1 className="font-editorial text-3xl lg:text-4xl font-semibold text-[#241B29]">
            Our 10 Beauty Specialists
          </h1>
          <p className="mt-1 text-sm text-[#5C535A]">
            Browse each specialist&apos;s beauty services, individual working schedule, and live green/red availability.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-[#5C535A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search specialist or service..."
            className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] placeholder:text-[#8E8289] focus:outline-none focus:border-[#5B3765]"
          />
        </div>
      </div>

      {/* Department Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setDepartmentFilter('all')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
            departmentFilter === 'all'
              ? 'bg-[#5B3765] text-white'
              : 'bg-white border border-[#E6DDD0] text-[#5C535A] hover:text-[#241B29]'
          }`}
        >
          All Specialists ({employees.length})
        </button>
        {Object.values(Department).map((dept) => (
          <button
            key={dept}
            type="button"
            onClick={() => setDepartmentFilter(dept)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              departmentFilter === dept
                ? 'bg-[#5B3765] text-white'
                : 'bg-white border border-[#E6DDD0] text-[#5C535A] hover:text-[#241B29]'
            }`}
          >
            {dept}
          </button>
        ))}
      </div>

      {/* 10 Employee Showcase Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {filtered.map((emp) => {
          const slots = getAllShiftSlotsWithAvailability(emp, appointments, today, 60);
          const availableCount = slots.filter((s) => s.available).length;
          const bookedCount = slots.length - availableCount;

          return (
            <article
              key={emp.id}
              className="bg-white border border-[#E6DDD0] rounded-xl p-6 flex flex-col justify-between gap-5"
            >
              <div className="flex flex-col sm:flex-row gap-5">
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-[#E6DDD0] bg-[#F3EDE4] shrink-0">
                  <SalonImage
                    src={emp.avatarUrl}
                    alt={`${emp.name} — ${emp.role}`}
                    fallbackTitle={emp.initials}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-sans text-lg font-semibold text-[#241B29]">
                        {emp.name}
                      </h2>
                      <p className="text-xs text-[#5C535A]">
                        {emp.role} · {emp.department} · {emp.station}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        emp.status === EmployeeStatus.ON_DUTY
                          ? 'text-[#047857]'
                          : emp.status === EmployeeStatus.ON_BREAK
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                      }`}
                    >
                      {emp.status}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-[#5C535A]">{emp.bio}</p>

                  {/* Beauty Services (clean unboxed text) */}
                  <p className="text-xs font-medium text-[#5B3765]">
                    {emp.specialties.join(' · ')}
                  </p>
                </div>
              </div>

              {/* Working Schedule & Live Green/Red Availability Footer */}
              <div className="pt-4 border-t border-[#E6DDD0] flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 text-xs">
                  <p className="text-[#241B29] font-medium flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#5B3765]" />
                    <span>
                      {emp.workingDays} ·{' '}
                      <span className="font-mono tabular-nums">
                        {emp.shiftStart}–{emp.shiftEnd}
                      </span>
                    </span>
                  </p>
                  <p className="text-[11px] font-medium tabular-nums">
                    {emp.status === EmployeeStatus.DAY_OFF ? (
                      <span className="text-[#B91C1C]">Off Today · 0 Available</span>
                    ) : (
                      <>
                        <span className="text-[#047857]">{availableCount} Available Today</span>
                        <span className="text-[#5C535A]"> · </span>
                        <span className="text-[#B91C1C]">{bookedCount} Booked</span>
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={emp.status === EmployeeStatus.DAY_OFF}
                  onClick={() => onBookWithEmployee(emp)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Book with {emp.name.split(' ')[0]}</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
