import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserRole, SiteSettings } from '../types';
import { UNIVERSAL_ADMIN_EMAIL } from '../services/db';
import {
  Users,
  QrCode,
  Mail,
  Settings,
  Plus,
  ExternalLink,
  Layers,
  Sparkles,
  ChevronDown,
  UserCheck,
  Check,
  Lock,
  HelpCircle,
  LogOut,
  User as UserIcon,
  Menu,
  X,
  LifeBuoy,
} from 'lucide-react';

interface NavbarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  currentRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  userEmail: string;
  userDisplayName?: string;
  onOpenPublicLink: (slug: string) => void;
  forms: { id: string; slug: string; title: string }[];
  siteSettings: SiteSettings;
  isUniversalAdmin?: boolean;
  isAdminLocked?: boolean;
  onLockAdmin?: () => void;
  onRequestAdminUnlock?: () => void;
  hasUserLockPin?: boolean;
  onLockWorkspace?: () => void;
  onSignOut?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onTabChange,
  currentRole,
  onRoleChange,
  userEmail,
  userDisplayName,
  onOpenPublicLink,
  forms,
  siteSettings,
  isUniversalAdmin = false,
  onLockAdmin,
  onRequestAdminUnlock,
  hasUserLockPin = false,
  onLockWorkspace,
  onSignOut,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [publicFormsExpanded, setPublicFormsExpanded] = useState(false);
  const [rolesExpanded, setRolesExpanded] = useState(false);

  const allNavItems = [
    { id: 'overview', label: 'Overview', icon: Sparkles, roles: ['super_admin', 'admin'], universalOnly: false },
    { id: 'users', label: 'Admin Manager Overall', icon: Users, roles: ['super_admin'], universalOnly: true },
    { id: 'forms', label: 'My Forms', icon: Layers, roles: ['super_admin', 'admin', 'event_officer'], universalOnly: false },
    { id: 'builder', label: 'Create Form', icon: Plus, roles: ['super_admin', 'admin'], universalOnly: false },
    { id: 'responses', label: 'Responses', icon: Users, roles: ['super_admin', 'admin', 'event_officer', 'agent'], universalOnly: false },
    { id: 'bulk', label: 'Bulk Reg', icon: UserCheck, roles: ['super_admin', 'admin', 'agent'], universalOnly: false },
    { id: 'checkin', label: 'Check-In', icon: QrCode, roles: ['super_admin', 'admin', 'checkin_officer'], universalOnly: false },
    { id: 'helpdesk', label: 'AI Help Desk', icon: HelpCircle, roles: ['super_admin'], universalOnly: true },
    { id: 'email', label: 'Email Centre', icon: Mail, roles: ['super_admin', 'admin'], universalOnly: false },
    { id: 'support', label: 'Support & Bug Reports', icon: LifeBuoy, roles: ['super_admin', 'admin', 'event_officer', 'agent', 'checkin_officer'], universalOnly: false },
    { id: 'settings', label: isUniversalAdmin ? 'Platform Settings' : 'Account Settings', icon: Settings, roles: ['super_admin', 'admin'], universalOnly: false },
  ];

  const availableNavItems = allNavItems.filter(
    (item) => item.roles.includes(currentRole) && (!item.universalOnly || isUniversalAdmin)
  );

  const roleLabels: Record<UserRole, { title: string; color: string; path: string }> = {
    super_admin: { title: 'Universal Admin', color: 'bg-indigo-600 text-white', path: '/admin' },
    admin: { title: 'Workspace Owner', color: 'bg-indigo-600 text-white', path: '/' },
    agent: { title: 'Registration Agent', color: 'bg-emerald-600 text-white', path: '/Agent' },
    event_officer: { title: 'Event Officer', color: 'bg-sky-600 text-white', path: '/Eventofficer' },
    checkin_officer: { title: 'Check-In Officer', color: 'bg-amber-600 text-white', path: '/checkiofficer' },
  };

  const isRoleRestricted = currentRole !== 'super_admin' && currentRole !== 'admin';
  const activeNavItem = availableNavItems.find((i) => i.id === activeTab) || availableNavItems[0];

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  const handleSelectTab = (tabId: string) => {
    onTabChange(tabId);
    setMenuOpen(false);
  };

  return (
    <>
      <header className="bg-white/95 backdrop-blur-md border-b border-gray-200/90 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-16 gap-3">
            {/* Brand Logo */}
            <button
              type="button"
              onClick={() => {
                if (availableNavItems.length > 0) {
                  handleSelectTab(availableNavItems[0].id);
                }
              }}
              className="flex items-center gap-2.5 text-left cursor-pointer group min-w-0"
            >
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center font-black text-white text-sm shadow-sm group-hover:scale-105 transition shrink-0"
                style={{ backgroundColor: siteSettings.accentColor || '#4f46e5' }}
              >
                {siteSettings.siteName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="font-black text-base sm:text-lg tracking-tight text-gray-900 flex items-center gap-1.5 leading-none">
                  <span className="truncate">{siteSettings.siteName}</span>
                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 tracking-wider shrink-0">
                    {isRoleRestricted
                      ? roleLabels[currentRole].title.toUpperCase()
                      : isUniversalAdmin
                      ? 'MASTER'
                      : 'FORGEX'}
                  </span>
                </div>
                <div className="text-[11px] text-gray-500 font-medium truncate max-w-[175px] sm:max-w-xs mt-0.5">
                  {isRoleRestricted
                    ? `Portal: ${roleLabels[currentRole].path}`
                    : `Powered by Forgex Network • ${siteSettings.siteTagline}`}
                </div>
              </div>
            </button>

            {/* Classical Three-Bar Navigation Control & Quick Mobile Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {activeNavItem && (
                <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200/80">
                  <activeNavItem.icon className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{activeNavItem.label}</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => onTabChange('support')}
                title="Support & Bug Reports"
                className="h-10 px-2.5 sm:px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <LifeBuoy className="w-4 h-4 shrink-0" />
                <span className="text-[11px] sm:text-xs">Support</span>
              </button>

              {!isUniversalAdmin && !isRoleRestricted && onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  title="Sign Out"
                  className="h-10 px-2.5 sm:px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/80 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] sm:text-xs">Sign Out</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                className={`inline-flex items-center justify-center gap-2 px-3.5 h-10 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  menuOpen
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white hover:bg-gray-50 text-gray-800 border-gray-200 shadow-2xs'
                }`}
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                <span className="hidden sm:inline">Menu</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Classical Slide-Over Navigation Drawer (Mobile & Desktop) */}
      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setMenuOpen(false)}
              className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] z-50"
            />

            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="fixed top-0 right-0 bottom-0 w-full max-w-xs sm:max-w-sm bg-white border-l border-gray-200 shadow-2xl z-50 flex flex-col"
            >
              {/* Drawer Header */}
              <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <UserIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-gray-900 truncate">
                      {userDisplayName || userEmail || 'Workspace Navigation'}
                    </div>
                    <div className="text-[11px] text-gray-500 truncate">
                      {isUniversalAdmin ? 'Universal Admin (/admin)' : userEmail}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center transition cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Drawer Scrollable Links */}
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {/* Main Workspace Links */}
                <div>
                  <div className="px-2 mb-2 text-[10px] font-extrabold uppercase tracking-wider text-gray-400">
                    Navigation
                  </div>
                  <nav className="space-y-1">
                    {availableNavItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTab(item.id)}
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            isActive
                              ? 'bg-indigo-600 text-white shadow-sm'
                              : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-gray-500'}`} />
                            <span>{item.label}</span>
                          </div>
                          {isActive && <Check className="w-3.5 h-3.5 text-white" />}
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {/* Live Public Registration Links */}
                <div className="pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setPublicFormsExpanded((prev) => !prev)}
                    className="w-full flex items-center justify-between px-2 py-1.5 text-xs font-bold text-gray-700 hover:text-indigo-600 transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ExternalLink className="w-3.5 h-3.5 text-indigo-600" />
                      Live Public Forms ({forms.length})
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-gray-400 transition-transform ${
                        publicFormsExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {publicFormsExpanded && (
                    <div className="mt-2 space-y-1 max-h-48 overflow-y-auto pl-1">
                      {forms.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-gray-400">No forms created yet.</div>
                      ) : (
                        forms.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              onOpenPublicLink(f.slug);
                              setMenuOpen(false);
                            }}
                            className="w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-indigo-50 hover:text-indigo-700 transition flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-semibold text-gray-800 truncate">{f.title}</span>
                            <span className="text-[10px] text-gray-400 font-mono shrink-0">/f/{f.slug}</span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Universal Admin Role Portals */}
                {isUniversalAdmin && (
                  <div className="pt-4 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => setRolesExpanded((prev) => !prev)}
                      className="w-full flex items-center justify-between px-2 py-1.5 text-xs font-bold text-gray-700 hover:text-indigo-600 transition cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-indigo-600" />
                        Role Portals ({roleLabels[currentRole].title})
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-gray-400 transition-transform ${
                          rolesExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {rolesExpanded && (
                      <div className="mt-2 space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            if (currentRole !== 'super_admin' && currentRole !== 'admin') {
                              if (onRequestAdminUnlock) {
                                onRequestAdminUnlock();
                              } else {
                                onRoleChange('super_admin');
                              }
                            }
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs transition flex items-center justify-between cursor-pointer ${
                            currentRole === 'super_admin' || currentRole === 'admin'
                              ? 'bg-indigo-50 text-indigo-900 font-bold'
                              : 'text-gray-700 hover:bg-gray-50 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Universal Admin</div>
                            <div className="text-[10px] text-gray-400">Protected • /admin</div>
                          </div>
                          {(currentRole === 'super_admin' || currentRole === 'admin') && (
                            <Check className="w-3.5 h-3.5 text-indigo-600" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            window.location.hash = 'agent';
                            onRoleChange('agent');
                            setMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs transition flex items-center justify-between cursor-pointer ${
                            currentRole === 'agent'
                              ? 'bg-emerald-50 text-emerald-900 font-bold'
                              : 'text-gray-700 hover:bg-gray-50 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Registration Agent</div>
                            <div className="text-[10px] text-gray-400">URL: /Agent • Bulk Entry</div>
                          </div>
                          {currentRole === 'agent' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            window.location.hash = 'eventofficer';
                            onRoleChange('event_officer');
                            setMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs transition flex items-center justify-between cursor-pointer ${
                            currentRole === 'event_officer'
                              ? 'bg-sky-50 text-sky-900 font-bold'
                              : 'text-gray-700 hover:bg-gray-50 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Event Officer</div>
                            <div className="text-[10px] text-gray-400">URL: /Eventofficer • Forms</div>
                          </div>
                          {currentRole === 'event_officer' && <Check className="w-3.5 h-3.5 text-sky-600" />}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            window.location.hash = 'checkiofficer';
                            onRoleChange('checkin_officer');
                            setMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs transition flex items-center justify-between cursor-pointer ${
                            currentRole === 'checkin_officer'
                              ? 'bg-amber-50 text-amber-900 font-bold'
                              : 'text-gray-700 hover:bg-gray-50 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Check-In Officer</div>
                            <div className="text-[10px] text-gray-400">URL: /checkiofficer • Scanner</div>
                          </div>
                          {currentRole === 'checkin_officer' && (
                            <Check className="w-3.5 h-3.5 text-amber-600" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Drawer Footer Actions */}
              <div className="p-4 border-t border-gray-100 bg-gray-50/80 space-y-2">
                {isUniversalAdmin && (currentRole === 'super_admin' || currentRole === 'admin') && onLockAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLockAdmin();
                    }}
                    className="w-full py-2.5 px-4 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                    Lock Universal Admin Session
                  </button>
                )}

                {!isUniversalAdmin &&
                  userEmail.trim().toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase() &&
                  onRequestAdminUnlock && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onRequestAdminUnlock();
                      }}
                      className="w-full py-2.5 px-4 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-indigo-600" />
                      Open Universal Admin Gateway
                    </button>
                  )}

                {!isUniversalAdmin && !isRoleRestricted && hasUserLockPin && onLockWorkspace && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLockWorkspace();
                    }}
                    className="w-full py-2.5 px-4 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                    Lock Workspace
                  </button>
                )}

                {!isUniversalAdmin && !isRoleRestricted && onSignOut && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full py-2.5 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                )}

                <div className="text-[10px] text-center text-gray-400 pt-1">
                  Powered by <strong className="text-gray-600">Forgex Network</strong>
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
};
