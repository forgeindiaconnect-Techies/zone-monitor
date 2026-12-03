import React from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  CheckSquare,
  Map,
  Ban,
  Settings,
  LogOut,
  Shield,
  Activity,
  X,
  Clock,
  CreditCard
} from 'lucide-react';

const Sidebar = ({ isOpen, setIsOpen }) => {
  const { user, logout } = useAuth();
  const role = user?.role || 'Visitor';
  const isExpiredLocked = Boolean(user?.isExpired && role !== 'SaaS Super Admin');

  const navSections = [
    {
      id: 'overview',
      title: null,
      isAdminSection: false,
      items: [
        {
          name: 'Dashboard',
          path: '/',
          icon: LayoutDashboard,
          roles: ['SaaS Super Admin', 'Super Admin', 'Company Admin', 'MD', 'Admin', 'Security', 'Visitor', 'HR', 'Receptionist', 'Employee']
        }
      ]
    },
    {
      id: 'visitor-management',
      title: 'Visitor Management',
      isAdminSection: false,
      items: [
        {
          name: 'Pre-Bookings',
          path: '/pre-bookings',
          icon: CalendarCheck,
          roles: ['SaaS Super Admin', 'Super Admin', 'Company Admin', 'MD', 'Admin', 'HR', 'Receptionist', 'Security']
        },
        {
          name: 'Pre-Booking Registration',
          path: '/invitations',
          icon: CalendarCheck,
          roles: ['SaaS Super Admin', 'Super Admin', 'Company Admin', 'MD', 'Admin', 'HR', 'Receptionist']
        },
        {
          name: 'Direct Visit',
          path: '/visitors',
          icon: Users,
          roles: ['Super Admin', 'Company Admin', 'MD', 'Admin', 'Security', 'HR', 'Receptionist']
        },
        {
          name: 'Host Approvals',
          path: '/approvals',
          icon: CheckSquare,
          roles: ['SaaS Super Admin', 'Super Admin', 'Company Admin', 'MD', 'Admin', 'HR', 'Receptionist', 'Employee']
        },
        {
          name: 'Blacklist',
          path: '/blacklist',
          icon: Ban,
          roles: ['Super Admin', 'Company Admin', 'MD', 'Admin', 'Security', 'Receptionist']
        }
      ]
    },
    {
      id: 'setup-admin',
      title: 'Setup & Administration',
      isAdminSection: true,
      items: [
        {
          name: 'User Management',
          path: '/users',
          icon: Shield,
          roles: ['Super Admin', 'Company Admin']
        },
        {
          name: 'Branch Setup',
          path: '/branches',
          icon: Map,
          roles: ['Super Admin', 'Company Admin']
        },
        {
          name: 'Attendance',
          path: '/attendance',
          icon: Clock,
          roles: ['Super Admin', 'SaaS Super Admin', 'MD']
        },
        {
          name: 'Audit Logs',
          path: '/audit-logs',
          icon: Activity,
          roles: ['Super Admin', 'Company Admin', 'MD', 'Admin']
        },
        {
          name: 'Subscription',
          path: '/subscription',
          icon: CreditCard,
          roles: ['Super Admin', 'Company Admin', 'MD', 'Admin']
        },
        {
          name: 'Settings',
          path: '/settings',
          icon: Settings,
          roles: ['Super Admin', 'Company Admin', 'MD', 'Admin', 'Visitor', 'HR', 'Receptionist', 'Employee']
        }
      ]
    }
  ];

  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (!item.roles.includes(role)) return false;
        if (isExpiredLocked) return item.name === 'Subscription';
        return true;
      })
    }))
    .filter((section) => section.items.length > 0);

  return (
    <aside
      className={`w-64 max-w-[85vw] bg-[var(--color-brand-indigo)] text-white h-screen h-dvh fixed top-0 left-0 flex flex-col shadow-xl z-20 transition-transform duration-300 ease-in-out ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      <div className="h-16 flex items-center justify-between px-5 border-b border-white/15 shrink-0">
        {user?.branding?.logoUrl ? (
          <img src={user.branding.logoUrl} alt="Logo" className="h-8 max-w-[160px] object-contain" />
        ) : (
          <h1 className="text-lg font-bold tracking-wider text-white truncate">
            {user?.companyName || 'FIC VMS'}
          </h1>
        )}
        <button
          type="button"
          aria-label="Close sidebar"
          className="md:hidden p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors"
          onClick={() => setIsOpen(false)}
        >
          <X size={20} />
        </button>
      </div>

      <nav className="flex-1 min-h-0 py-3 px-3 overflow-y-auto overscroll-contain hide-scrollbar space-y-3">
        {visibleSections.map((section, sectionIndex) => (
          <div
            key={section.id}
            className={
              section.isAdminSection
                ? `${sectionIndex > 0 ? 'mt-3' : ''} -mx-1.5 px-1.5 py-2.5 rounded-xl bg-black/15 border border-white/10`
                : sectionIndex > 0
                  ? 'pt-2.5 border-t border-white/10'
                  : ''
            }
          >
            {section.title && (
              <div className="px-3 mb-1.5 flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    section.isAdminSection ? 'bg-[var(--color-brand-yellow)]' : 'bg-sky-300'
                  }`}
                />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white/65 select-none">
                  {section.title}
                </span>
              </div>
            )}

            <div className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.name}
                    to={item.path}
                    end={item.path === '/'}
                    title={item.name}
                    onClick={() => {
                      if (window.innerWidth < 768) {
                        setIsOpen(false);
                      }
                    }}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 px-3 py-2 2xl:py-2.5 rounded-lg text-[13px] 2xl:text-[13.5px] leading-snug transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                        isActive
                          ? 'bg-white text-[var(--color-brand-indigo)] font-semibold shadow-sm'
                          : 'text-white/85 font-medium hover:bg-white/15 hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-[var(--color-brand-yellow)]"
                          />
                        )}
                        <span
                          className={`w-5 h-5 flex items-center justify-center shrink-0 transition-colors duration-150 ${
                            isActive
                              ? 'text-[var(--color-brand-indigo)]'
                              : 'text-white/75 group-hover:text-white'
                          }`}
                        >
                          <Icon size={18} strokeWidth={isActive ? 2.25 : 1.9} />
                        </span>
                        <span className="truncate">{item.name}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-white/15 px-3 pt-3 pb-3 bg-black/15">
        <button
          type="button"
          onClick={logout}
          className="w-full flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 active:bg-red-700 text-white px-4 py-2.5 rounded-lg transition-colors duration-150 text-sm font-semibold shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <LogOut size={17} className="shrink-0" />
          <span>Logout</span>
        </button>

        <div className="mt-3 pt-2.5 border-t border-white/10 text-[11px] tracking-wide text-white/65 text-center select-none">
          &copy; 2026 FIC VMS Portal
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
