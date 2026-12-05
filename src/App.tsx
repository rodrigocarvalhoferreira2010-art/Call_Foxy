/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from 'react';
import { LanguageProvider, useLanguage } from './hooks/useLanguage';
import { CallFoxyProvider, useCallFoxy } from './hooks/useCallFoxySession';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/ToastContainer';
import { Navbar } from './components/Navbar';
import { AuthView } from './components/AuthView';
import { HomeView } from './components/HomeView';
import { BrowseRoomsView } from './components/BrowseRoomsView';
import { CreateRoomView } from './components/CreateRoomView';
import { SocialView } from './components/SocialView';
import { ProfileView } from './components/ProfileView';
import { SettingsView } from './components/SettingsView';
import { ActiveRoomView } from './components/ActiveRoomView';
import { OfflineIndicator } from './components/OfflineIndicator';

function CallFoxyShell() {
  const { authReady, user, activeSection, activeRoom } = useCallFoxy();
  const { t } = useLanguage();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeSection]);

  if (!authReady) {
    return (
      <div className="min-h-dvh bg-[#0B0C10] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/src/assets/images/callfoxy_brand_emblem_1796410113687.jpg"
            alt="CallFoxy loading"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-cover animate-pulse"
          />
          <p className="text-xs text-zinc-400">{t('app.initializing')}</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  return (
    <div className="min-h-dvh bg-[#0B0C10] text-[#F4F5F7] flex flex-col">
      <Navbar />
      <div className="flex-1 min-h-0">
        {/* Keep ActiveRoomView mounted whenever a call is active so navigating to Social/DMs/Settings preserves WebRTC audio/video */}
        {activeRoom && (
          <div className={activeSection === 'room' ? 'block' : 'hidden'}>
            <ErrorBoundary inline resetKey={activeRoom.id}>
              <ActiveRoomView />
            </ErrorBoundary>
          </div>
        )}

        {activeSection !== 'room' && (
          <ErrorBoundary inline resetKey={activeSection}>
            {activeSection === 'browse' ? (
              <BrowseRoomsView />
            ) : activeSection === 'create' ? (
              <CreateRoomView />
            ) : activeSection === 'social' ? (
              <SocialView />
            ) : activeSection === 'profile' ? (
              <ProfileView />
            ) : activeSection === 'settings' ? (
              <SettingsView />
            ) : (
              <HomeView />
            )}
          </ErrorBoundary>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <CallFoxyProvider>
          <CallFoxyShell />
          <ToastContainer />
          <OfflineIndicator />
        </CallFoxyProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
