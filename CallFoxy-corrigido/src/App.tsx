/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CallFoxyProvider, useCallFoxy } from './hooks/useCallFoxySession';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/ToastContainer';
import { Navbar } from './components/Navbar';
import { AuthView } from './components/AuthView';
import { HomeView } from './components/HomeView';
import { BrowseRoomsView } from './components/BrowseRoomsView';
import { CreateRoomView } from './components/CreateRoomView';
import { ProfileView } from './components/ProfileView';
import { SettingsView } from './components/SettingsView';
import { ActiveRoomView } from './components/ActiveRoomView';

function CallFoxyShell() {
  const { authReady, user, activeSection, activeRoom } = useCallFoxy();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0C10] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/src/assets/images/callfoxy_brand_emblem_1796410113687.jpg"
            alt="CallFoxy loading"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-cover animate-pulse"
          />
          <p className="text-xs text-zinc-400">Initializing CallFoxy...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  return (
    <div className="min-h-screen bg-[#0B0C10] text-[#F4F5F7] flex flex-col">
      <Navbar />
      <div className="flex-1">
        {/* Um erro numa página já não deita abaixo a app inteira (sessão, ligação, etc.) */}
        <ErrorBoundary inline resetKey={activeSection}>
        {activeSection === 'room' && activeRoom ? (
          <ActiveRoomView />
        ) : activeSection === 'browse' ? (
          <BrowseRoomsView />
        ) : activeSection === 'create' ? (
          <CreateRoomView />
        ) : activeSection === 'profile' ? (
          <ProfileView />
        ) : activeSection === 'settings' ? (
          <SettingsView />
        ) : (
          <HomeView />
        )}
        </ErrorBoundary>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CallFoxyProvider>
        <CallFoxyShell />
        <ToastContainer />
      </CallFoxyProvider>
    </ErrorBoundary>
  );
}
