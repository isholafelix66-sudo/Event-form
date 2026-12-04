import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserRole, SiteSettings, GlobalNotification } from '../types';
import { dbService } from '../services/db';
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
  CheckCheck,
  Lock,
  HelpCircle,
  LogOut,
  Menu,
  X,
  LifeBuoy,
  Bell,
  Megaphone,
  User as UserIcon,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface NavbarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  currentRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  userEmail: string;
  notificationUid?: string;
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
  notificationUid,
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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<GlobalNotification[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [publicFormsExpanded, setPublicFormsExpanded] = useState(false);
  const [rolesExpanded, setRolesExpanded] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const allNavItems = [
    { id: 'overview', label: 'Overview', icon: Sparkles, roles: ['super_admin', 'admin'], universalOnly: false },
    { id: 'users', label: 'Admin Manager Overall', icon: Users, roles: ['super_admin'], universalOnly: true },
    { id: 'forms', label: 'My Forms', icon: Layers, roles: ['super_admin', 'admin', 'event_officer'], universalOnly: false },
    { id: 'builder', label: 'Create Form', icon: Plus, roles: ['super_admin', 'admin'], universalOnly: false },
    { id: 'responses', label: 'Responses', icon: Users, roles: ['super_admin', 'admin', 'event_officer', 'agent'], universalOnly: false },
    { id: 'bulk', label: 'Bulk Reg', icon: UserCheck, roles: ['super_admin', 'admin', 'agent'], universalOnly: false },
    { id: 'checkin', label: 'Check-In Desk', icon: QrCode, roles: ['super_admin', 'admin', 'checkin_officer'], universalOnly: false },
    { id: 'helpdesk', label: 'AI Help Desk', icon: HelpCircle, roles: ['super_admin'], universalOnly: true },
    { id: 'email', label: 'Email Centre', icon: Mail, roles: ['super_admin', 'admin'], universalOnly: false },
    { id: 'support', label: 'Support & Bug Reports', icon: LifeBuoy, roles: ['super_admin', 'admin', 'event_officer', 'agent', 'checkin_officer'], universalOnly: false },
    { id: 'settings', label: isUniversalAdmin ? 'Platform Settings' : 'Account Settings', icon: Settings, roles: ['super_admin', 'admin'], universalOnly: false },
  ];

  const availableNavItems = allNavItems.filter(
    (item) => item.roles.includes(currentRole) && (!item.universalOnly || isUniversalAdmin)
  );

  const roleLabels: Record<UserRole, { title: string; color: string; path: string }> = {
    super_admin: { title: 'Universal Admin', color: 'bg-[#A3E635] text-[#050706]', path: '/admin' },
    admin: { title: 'Workspace Owner', color: 'bg-[#A3E635] text-[#050706]', path: '/' },
    agent: { title: 'Registration Agent', color: 'bg-lime-200 text-[#050706]', path: '/Agent' },
    event_officer: { title: 'Event Officer', color: 'bg-[#050706] text-[#A3E635]', path: '/Eventofficer' },
    checkin_officer: { title: 'Check-In Officer', color: 'bg-amber-400 text-[#050706]', path: '/checkiofficer' },
  };

  const isRoleRestricted = currentRole !== 'super_admin' && currentRole !== 'admin';
  const activeNavItem = availableNavItems.find((i) => i.id === activeTab) || availableNavItems[0];

  const getUserInitials = () => {
    const source = (userDisplayName || userEmail || 'EF').trim();
    if (!source) return 'EF';
    const parts = source.split(/[\s.@_-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  };

  const effectiveNotificationUid = (notificationUid || userEmail || 'guest').trim();

  useEffect(() => {
    const unsubNotifs = dbService.subscribeGlobalNotifications(
      (list) => setNotifications(list),
      false
    );
    const unsubReads = dbService.subscribeUserNotificationReads(
      effectiveNotificationUid,
      (ids) => setReadIds(Array.from(ids))
    );
    return () => {
      unsubNotifs();
      unsubReads();
    };
  }, [effectiveNotificationUid]);

  const unreadCount = notifications.filter((n) => !readIds.includes(n.id)).length;

  const handleMarkRead = async (id: string) => {
    if (!effectiveNotificationUid || readIds.includes(id)) return;
    await dbService.markGlobalNotificationRead(effectiveNotificationUid, id);
  };

  const handleMarkAllRead = async () => {
    if (!effectiveNotificationUid || notifications.length === 0) return;
    await dbService.markAllGlobalNotificationsRead(
      effectiveNotificationUid,
      notifications.map((n) => n.id)
    );
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleSelectTab = (tabId: string) => {
    onTabChange(tabId);
    setMenuOpen(false);
    setNotificationsOpen(false);
  };

  return (
    <>
      <header className="bg-[#050706]/95 backdrop-blur-xl border-b border-white/10 sticky top-0 z-40 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-16 gap-3">
            {/* Consistent Brand Logo */}
            <button
              type="button"
              onClick={() => {
                if (availableNavItems.length > 0) {
                  handleSelectTab(availableNavItems[0].id);
                }
              }}
              className="flex items-center gap-2.5 text-left cursor-pointer group min-w-0"
            >
              <BrandLogo
                variant="light"
                label={siteSettings.siteName}
                size="md"
                showText={false}
                className="group-hover:scale-105 transition shrink-0"
              />
              <div className="min-w-0">
                <div className="font-black text-base sm:text-lg tracking-tight text-white flex items-center gap-1.5 leading-none">
                  <span className="truncate">{siteSettings.siteName}</span>
                  {(isUniversalAdmin || isRoleRestricted) && (
                    <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-md bg-lime-400/15 text-[#A3E635] border border-lime-400/35 tracking-wider shrink-0">
                      {isRoleRestricted
                        ? roleLabels[currentRole].title.toUpperCase()
                        : 'MASTER'}
                    </span>
                  )}
                </div>
                <div className="hidden sm:block text-[11px] text-zinc-400 font-medium truncate max-w-xs mt-0.5">
                  {isRoleRestricted
                    ? `Portal: ${roleLabels[currentRole].path}`
                    : `Powered by Forgex Network • ${siteSettings.siteTagline}`}
                </div>
              </div>
            </button>

            {/* Compact Right Header Actions (Full Navigation lives in Menu Drawer & Mobile Bottom Bar) */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              {activeNavItem && (
                <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#A3E635]/10 text-[#A3E635] text-xs font-bold border border-[#A3E635]/30">
                  <activeNavItem.icon className="w-3.5 h-3.5 text-[#A3E635]" />
                  <span>{activeNavItem.label}</span>
                </span>
              )}

              {/* Notifications / Global Announcements Bell */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((prev) => !prev)}
                  title="Notifications & Announcements"
                  aria-label="Notifications and Announcements"
                  className="relative w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/10 transition flex items-center justify-center cursor-pointer"
                >
                  <Bell className="w-4 h-4 text-zinc-200" />
                  {unreadCount > 0 && (
                    <span
                      data-testid="notification-unread-badge"
                      className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#A3E635] text-[#050706] text-[10px] font-black flex items-center justify-center shadow-md tabular-nums"
                    >
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                <AnimatePresence>
                  {notificationsOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      transition={{ duration: 0.16 }}
                      className="fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-16 sm:top-auto sm:mt-2 sm:w-96 bg-[#0D110E] border border-lime-400/25 rounded-2xl shadow-2xl p-4 z-50 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-white/10 pb-2.5 gap-2">
                        <div className="flex items-center gap-2 text-xs font-black text-[#A3E635] uppercase tracking-wider">
                          <Megaphone className="w-3.5 h-3.5 shrink-0" />
                          <span>Notifications</span>
                          {unreadCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#A3E635] text-[#050706] text-[10px] font-black tabular-nums">
                              {unreadCount} unread
                            </span>
                          )}
                        </div>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={handleMarkAllRead}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#A3E635] hover:text-lime-300 transition cursor-pointer shrink-0"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                            <span>Mark all read</span>
                          </button>
                        )}
                      </div>

                      <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                        {notifications.length === 0 ? (
                          <div className="text-xs text-zinc-400 py-6 text-center">
                            No notifications published right now.
                          </div>
                        ) : (
                          notifications.map((n) => {
                            const isRead = readIds.includes(n.id);
                            const typeLabel =
                              n.type === 'alert'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                : n.type === 'maintenance'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                : n.type === 'feature'
                                ? 'bg-[#A3E635]/15 text-[#A3E635] border-[#A3E635]/35'
                                : 'bg-white/10 text-zinc-200 border-white/15';

                            return (
                              <div
                                key={n.id}
                                onClick={() => handleMarkRead(n.id)}
                                className={`p-3 rounded-xl border space-y-1.5 transition cursor-pointer ${
                                  isRead
                                    ? 'bg-black/45 border-white/10 opacity-75 hover:opacity-100'
                                    : 'bg-[#A3E635]/10 border-[#A3E635]/40'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {!isRead && (
                                      <span className="w-2 h-2 rounded-full bg-[#A3E635] shrink-0" />
                                    )}
                                    <span className="text-xs font-bold text-white truncate">
                                      {n.title}
                                    </span>
                                  </div>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold uppercase tracking-wider shrink-0 ${typeLabel}`}
                                  >
                                    {n.type}
                                  </span>
                                </div>
                                <p className="text-[11px] text-zinc-300 leading-relaxed whitespace-pre-line">
                                  {n.message}
                                </p>
                                <div className="flex items-center justify-between pt-1 text-[10px] text-zinc-400">
                                  <span>
                                    {new Date(n.updatedAt || n.createdAt).toLocaleDateString('en-US', {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric',
                                    })}
                                  </span>
                                  {!isRead ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMarkRead(n.id);
                                      }}
                                      className="font-bold text-[#A3E635] hover:underline cursor-pointer"
                                    >
                                      Mark read
                                    </button>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-zinc-500">
                                      <Check className="w-3 h-3" /> Read
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectTab('support')}
                        className="w-full py-2 px-3 rounded-xl bg-[#A3E635]/15 hover:bg-[#A3E635]/25 text-[#A3E635] border border-[#A3E635]/30 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <LifeBuoy className="w-3.5 h-3.5" />
                        <span>Open Support & Help Desk</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* User Avatar Badge */}
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                title={userDisplayName || userEmail}
                className="hidden sm:flex items-center gap-2 h-10 pl-1.5 pr-3 rounded-full bg-white/5 hover:bg-white/10 border border-white/15 transition cursor-pointer"
              >
                <span className="w-7 h-7 rounded-full bg-[#A3E635] text-[#050706] text-[11px] font-black flex items-center justify-center shrink-0">
                  {getUserInitials()}
                </span>
                <span className="hidden lg:inline text-xs font-bold text-zinc-200 max-w-[120px] truncate">
                  {userDisplayName || userEmail.split('@')[0]}
                </span>
              </button>

              {/* Menu Toggle Button (Desktop & Mobile) */}
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                className={`inline-flex items-center justify-center gap-2 px-3 sm:px-3.5 h-10 rounded-xl text-xs font-extrabold border transition cursor-pointer whitespace-nowrap shrink-0 ${
                  menuOpen
                    ? 'bg-[#A3E635] text-[#050706] border-[#A3E635] shadow-sm'
                    : 'bg-white/5 hover:bg-white/10 text-white border-white/15'
                }`}
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                <span className="hidden sm:inline">Menu</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Slide-out Navigation Menu Drawer (Hidden on Desktop & Mobile until toggled) */}
      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setMenuOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-xs z-50"
            />

            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 36 }}
              className="fixed top-0 right-0 bottom-0 w-full max-w-xs sm:max-w-sm bg-[#0D110E] border-l border-lime-500/25 shadow-2xl z-50 flex flex-col text-white"
            >
              {/* Drawer Header */}
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#050706]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#A3E635]/15 text-[#A3E635] border border-[#A3E635]/30 flex items-center justify-center shrink-0 font-black text-xs">
                    {userDisplayName || userEmail ? getUserInitials() : <UserIcon className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-white truncate">
                      {userDisplayName || userEmail || 'Workspace Navigation'}
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate">
                      {isUniversalAdmin ? 'Universal Admin (/admin)' : userEmail}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-zinc-200 flex items-center justify-center transition cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Drawer Scrollable Links */}
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {/* Main Workspace Links */}
                <div>
                  <div className="px-2 mb-2 text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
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
                              ? 'bg-[#A3E635] text-[#050706] font-extrabold shadow-sm'
                              : 'text-zinc-200 hover:bg-white/5 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <Icon className={`w-4 h-4 ${isActive ? 'text-[#050706]' : 'text-[#A3E635]'}`} />
                            <span>{item.label}</span>
                          </div>
                          {isActive && <Check className="w-3.5 h-3.5 text-[#050706]" />}
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {/* Live Public Registration Links */}
                <div className="pt-4 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setPublicFormsExpanded((prev) => !prev)}
                    className="w-full flex items-center justify-between px-2 py-1.5 text-xs font-bold text-zinc-200 hover:text-[#A3E635] transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ExternalLink className="w-3.5 h-3.5 text-[#A3E635]" />
                      Live Public Forms ({forms.length})
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-zinc-400 transition-transform ${
                        publicFormsExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {publicFormsExpanded && (
                    <div className="mt-2 space-y-1 max-h-48 overflow-y-auto pl-1">
                      {forms.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-zinc-400">No forms created yet.</div>
                      ) : (
                        forms.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              onOpenPublicLink(f.slug);
                              setMenuOpen(false);
                            }}
                            className="w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-white/5 hover:text-[#A3E635] transition flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-semibold text-zinc-200 truncate">{f.title}</span>
                            <span className="text-[10px] text-zinc-400 font-mono shrink-0">/f/{f.slug}</span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Universal Admin Role Portals */}
                {isUniversalAdmin && (
                  <div className="pt-4 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setRolesExpanded((prev) => !prev)}
                      className="w-full flex items-center justify-between px-2 py-1.5 text-xs font-bold text-zinc-200 hover:text-[#A3E635] transition cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-[#A3E635]" />
                        Role Portals ({roleLabels[currentRole].title})
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-zinc-400 transition-transform ${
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
                              ? 'bg-[#A3E635]/15 text-[#A3E635] font-bold border border-[#A3E635]/35'
                              : 'text-zinc-300 hover:bg-white/5 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Universal Admin</div>
                            <div className="text-[10px] text-zinc-400">Protected • /admin</div>
                          </div>
                          {(currentRole === 'super_admin' || currentRole === 'admin') && (
                            <Check className="w-3.5 h-3.5 text-[#A3E635]" />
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
                              ? 'bg-[#A3E635]/15 text-[#A3E635] font-bold border border-[#A3E635]/35'
                              : 'text-zinc-300 hover:bg-white/5 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Registration Agent</div>
                            <div className="text-[10px] text-zinc-400">URL: /Agent • Bulk Entry</div>
                          </div>
                          {currentRole === 'agent' && <Check className="w-3.5 h-3.5 text-[#A3E635]" />}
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
                              ? 'bg-[#A3E635]/15 text-[#A3E635] font-bold border border-[#A3E635]/35'
                              : 'text-zinc-300 hover:bg-white/5 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Event Officer</div>
                            <div className="text-[10px] text-zinc-400">URL: /Eventofficer • Forms</div>
                          </div>
                          {currentRole === 'event_officer' && <Check className="w-3.5 h-3.5 text-[#A3E635]" />}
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
                              ? 'bg-[#A3E635]/15 text-[#A3E635] font-bold border border-[#A3E635]/35'
                              : 'text-zinc-300 hover:bg-white/5 font-medium'
                          }`}
                        >
                          <div>
                            <div className="font-bold">Check-In Officer</div>
                            <div className="text-[10px] text-zinc-400">URL: /checkiofficer • Scanner</div>
                          </div>
                          {currentRole === 'checkin_officer' && (
                            <Check className="w-3.5 h-3.5 text-[#A3E635]" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Drawer Footer Actions */}
              <div className="p-4 border-t border-white/10 bg-[#050706] space-y-2">
                {isUniversalAdmin && (currentRole === 'super_admin' || currentRole === 'admin') && onLockAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLockAdmin();
                    }}
                    className="w-full py-2.5 px-4 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    Lock Universal Admin Session
                  </button>
                )}

                {!isUniversalAdmin && !isRoleRestricted && hasUserLockPin && onLockWorkspace && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLockWorkspace();
                    }}
                    className="w-full py-2.5 px-4 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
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
                    className="w-full py-2.5 px-4 bg-lime-400/10 hover:bg-lime-400/20 text-[#A3E635] border border-lime-400/30 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 text-[#A3E635]" />
                    Sign Out
                  </button>
                )}

                <div className="text-[10px] text-center text-zinc-500 pt-1">
                  Powered by <strong className="text-zinc-300">Forgex Network</strong>
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
};
