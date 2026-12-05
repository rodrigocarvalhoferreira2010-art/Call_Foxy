import { useState } from 'react';
import { Globe, Menu, X } from 'lucide-react';
import { useCallFoxy, type ActiveNavSection } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';
import { PWAInstallButton } from './PWAInstallButton';
import type { LanguageCode } from '../utils/validation';

export function Navbar() {
  const { user, activeSection, setActiveSection, activeRoom, logout, socialUnreadCount, changeLanguage } =
    useCallFoxy();
  const { language, languages, t } = useLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const navItems: { id: ActiveNavSection; label: string; badge?: number }[] = [
    { id: 'home', label: t('nav.home') },
    { id: 'browse', label: t('nav.browse') },
    { id: 'create', label: t('nav.create') },
    { id: 'social', label: t('nav.social'), badge: socialUnreadCount },
    { id: 'profile', label: t('nav.profile') },
    { id: 'settings', label: t('nav.settings') },
  ];

  const handleSelect = (id: ActiveNavSection) => {
    setActiveSection(id);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#0B0C10]/95 backdrop-blur-md border-b border-white/8">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-6">
        {/* Zone 1: Brand Title */}
        <button
          type="button"
          onClick={() => handleSelect('home')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-orange-500 rounded-lg"
        >
          <img
            src="/src/assets/images/callfoxy_brand_emblem_1796410113687.jpg"
            alt="CallFoxy emblem"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover border border-white/10"
          />
          <span className="font-display text-lg font-bold tracking-tight text-white">
            CallFoxy
          </span>
        </button>

        {/* Zone 2: Primary Navigation Links */}
        <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-5">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  isActive
                    ? 'text-white border-[#FF6B2C]'
                    : 'text-zinc-400 border-transparent hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full callfoxy-gradient text-white text-[10px] font-bold leading-none">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Language Switcher + PWA Install + Contextual Action */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="hidden sm:inline-flex">
            <PWAInstallButton />
          </div>
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#13151C] border border-white/8">
            <Globe className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <select
              aria-label={t('nav.language')}
              value={language}
              onChange={(e) => changeLanguage(e.target.value as LanguageCode)}
              className="bg-transparent text-xs font-semibold text-zinc-200 focus:outline-none cursor-pointer"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-[#13151C] text-white">
                  {lang.shortLabel}
                </option>
              ))}
            </select>
          </div>

          {activeRoom ? (
            <button
              type="button"
              onClick={() => handleSelect('room')}
              className={`min-h-10 px-3 sm:px-4 py-2 rounded-xl text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer transition-opacity ${
                activeSection === 'room'
                  ? 'bg-[#1A1D26] border border-orange-500/50'
                  : 'callfoxy-gradient hover:opacity-95'
              }`}
            >
              {t('nav.activeRoom')}
            </button>
          ) : (
            <button
              type="button"
              onClick={logout}
              className="hidden lg:inline-flex min-h-10 items-center px-4 py-2 rounded-xl text-xs font-medium text-zinc-300 bg-[#1A1D26] hover:bg-[#232734] border border-white/8 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('nav.signOut')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={mobileOpen}
            className="lg:hidden relative min-h-10 min-w-10 p-2 rounded-xl text-zinc-300 bg-[#1A1D26] border border-white/8 cursor-pointer flex items-center justify-center"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            {!mobileOpen && socialUnreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full callfoxy-gradient text-white text-[10px] font-bold flex items-center justify-center">
                {socialUnreadCount > 9 ? '9+' : socialUnreadCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Mobile Menu Drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden border-t border-white/8 bg-[#13151C] px-4 py-3 space-y-1.5"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full min-h-11 text-left px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer flex items-center justify-between ${
                activeSection === item.id
                  ? 'bg-[#1A1D26] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="px-2 py-0.5 rounded-full callfoxy-gradient text-white text-xs font-bold">
                  {item.badge}
                </span>
              )}
            </button>
          ))}

          {/* Mobile Language Selector */}
          <div className="pt-2 border-t border-white/8 flex items-center justify-between px-3 py-2">
            <span className="text-xs font-medium text-zinc-400 inline-flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-orange-400" />
              <span>{t('nav.language')}</span>
            </span>
            <div className="flex items-center gap-1">
              {languages.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => changeLanguage(lang.code)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    language === lang.code
                      ? 'callfoxy-gradient text-white'
                      : 'bg-[#0B0C10] text-zinc-400'
                  }`}
                >
                  {lang.shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-1">
            <PWAInstallButton fullWidth />
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              logout();
            }}
            className="w-full min-h-11 text-left px-3 py-2.5 rounded-xl text-sm font-medium text-rose-400 hover:bg-[#1A1D26] cursor-pointer"
          >
            {t('nav.signOut')}
          </button>
        </nav>
      )}
    </header>
  );
}
