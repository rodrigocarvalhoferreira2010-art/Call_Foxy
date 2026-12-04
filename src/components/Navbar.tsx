import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useCallFoxy, type ActiveNavSection } from '../hooks/useCallFoxySession';

export function Navbar() {
  const { user, activeSection, setActiveSection, activeRoom, logout } = useCallFoxy();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const navItems: { id: ActiveNavSection; label: string; show: boolean }[] = [
    { id: 'home', label: 'Home', show: true },
    { id: 'browse', label: 'Browse Rooms', show: true },
    { id: 'create', label: 'Create Room', show: true },
    { id: 'profile', label: 'Profile', show: true },
    { id: 'settings', label: 'Settings', show: true },
  ];

  const handleSelect = (id: ActiveNavSection) => {
    setActiveSection(id);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#0B0C10]/95 backdrop-blur-md border-b border-white/8">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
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
        <nav aria-label="Main navigation" className="hidden md:flex items-center gap-6">
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`text-sm font-medium whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-white border-[#FF6B2C]'
                      : 'text-zinc-400 border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
        </nav>

        {/* Zone 3: Single Primary Contextual Action */}
        <div className="flex items-center gap-3 shrink-0">
          {activeRoom ? (
            <button
              type="button"
              onClick={() => handleSelect('room')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer transition-opacity ${
                activeSection === 'room'
                  ? 'bg-[#1A1D26] border border-orange-500/50'
                  : 'callfoxy-gradient hover:opacity-95'
              }`}
            >
              Active Room
            </button>
          ) : (
            <button
              type="button"
              onClick={logout}
              className="hidden md:inline-flex px-4 py-2 rounded-xl text-xs font-medium text-zinc-300 bg-[#1A1D26] hover:bg-[#232734] border border-white/8 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="md:hidden p-2 rounded-xl text-zinc-300 bg-[#1A1D26] border border-white/8 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu Drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-white/8 bg-[#13151C] px-4 py-3 space-y-1"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer ${
                activeSection === item.id
                  ? 'bg-[#1A1D26] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              logout();
            }}
            className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium text-rose-400 hover:bg-[#1A1D26] cursor-pointer"
          >
            Sign Out
          </button>
        </nav>
      )}
    </header>
  );
}
