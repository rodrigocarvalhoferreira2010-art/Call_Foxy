import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  MessageSquare,
  PhoneCall,
  Plus,
  Search,
  Send,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';
import { resolveMediaUrl } from '../config/api';
import type { PublicUserSummary } from '../types/callfoxy';

const DEFAULT_AVATAR = '/src/assets/images/avatar_fox_orange_1796410113166.jpg';

function PresenceDot({ user }: { user: PublicUserSummary }) {
  if (!user.online) {
    return <span className="w-2.5 h-2.5 rounded-full bg-zinc-600 ring-2 ring-[#13151C] shrink-0" />;
  }
  if (user.activeRoomId || user.status === 'in-call') {
    return <span className="w-2.5 h-2.5 rounded-full bg-orange-400 ring-2 ring-[#13151C] shrink-0" />;
  }
  if (user.status === 'busy') {
    return <span className="w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-[#13151C] shrink-0" />;
  }
  if (user.status === 'away') {
    return <span className="w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[#13151C] shrink-0" />;
  }
  return <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#13151C] shrink-0" />;
}

export function SocialView() {
  const {
    user,
    socialTab,
    setSocialTab,
    friends,
    incomingRequests,
    outgoingRequests,
    dmThreads,
    groups,
    activeDmThreadId,
    dmMessagesByThread,
    activeGroupId,
    groupMessagesByGroup,
    searchSocialUsers,
    sendFriendRequest,
    respondFriendRequest,
    removeFriend,
    openDmWithUser,
    selectDmThread,
    sendDmMessage,
    createPrivateGroup,
    inviteUserToGroup,
    leavePrivateGroup,
    selectGroup,
    sendGroupMessage,
    startGroupCall,
    joinGroupCall,
  } = useCallFoxy();
  const { t } = useLanguage();

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchSubmitted, setSearchSubmitted] = useState(false);
  const [searchResults, setSearchResults] = useState<PublicUserSummary[]>([]);

  // DM input
  const [dmText, setDmText] = useState('');
  const dmEndRef = useRef<HTMLDivElement | null>(null);

  // Group input & modals
  const [groupText, setGroupText] = useState('');
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const groupEndRef = useRef<HTMLDivElement | null>(null);

  const activeThread = useMemo(
    () => dmThreads.find((item) => item.id === activeDmThreadId) || null,
    [dmThreads, activeDmThreadId]
  );
  const activeDmMessages = useMemo(
    () => (activeDmThreadId ? dmMessagesByThread[activeDmThreadId] || [] : []),
    [dmMessagesByThread, activeDmThreadId]
  );

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) || null,
    [groups, activeGroupId]
  );
  const activeGroupMessages = useMemo(
    () => (activeGroupId ? groupMessagesByGroup[activeGroupId] || [] : []),
    [groupMessagesByGroup, activeGroupId]
  );

  const dmUnreadTotal = useMemo(
    () => dmThreads.reduce((acc, item) => acc + (item.unreadCount || 0), 0),
    [dmThreads]
  );
  const groupUnreadTotal = useMemo(
    () => groups.reduce((acc, g) => acc + (g.unreadCount || 0), 0),
    [groups]
  );

  useEffect(() => {
    dmEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeDmMessages.length]);

  useEffect(() => {
    groupEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeGroupMessages.length]);

  // Ensure initial messages load if active thread/group is selected
  useEffect(() => {
    if (socialTab === 'dms' && activeDmThreadId && !dmMessagesByThread[activeDmThreadId]) {
      selectDmThread(activeDmThreadId);
    }
  }, [activeDmThreadId, dmMessagesByThread, selectDmThread, socialTab]);

  useEffect(() => {
    if (socialTab === 'groups' && activeGroupId && !groupMessagesByGroup[activeGroupId]) {
      selectGroup(activeGroupId);
    }
  }, [activeGroupId, groupMessagesByGroup, selectGroup, socialTab]);

  if (!user) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    setSearchSubmitted(true);
    try {
      const results = await searchSocialUsers(searchQuery.trim());
      setSearchResults(results);
    } finally {
      setSearching(false);
    }
  };

  const handleSendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !dmText.trim()) return;
    const text = dmText.trim();
    setDmText('');
    await sendDmMessage(activeThread.id, text);
  };

  const handleSendGroupMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !groupText.trim()) return;
    const text = groupText.trim();
    setGroupText('');
    await sendGroupMessage(activeGroup.id, text);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newGroupName.trim().length < 2) return;
    const created = await createPrivateGroup(newGroupName.trim(), selectedMemberIds);
    if (created) {
      setNewGroupName('');
      setSelectedMemberIds([]);
      setCreateGroupOpen(false);
    }
  };

  const renderPresenceLabel = (u: PublicUserSummary) => {
    if (!u.online) return t('common.offline');
    if (u.activeRoomId || u.status === 'in-call') return t('social.inRoomBadge');
    if (u.status === 'busy') return t('common.busy');
    if (u.status === 'away') return t('common.away');
    return t('common.online');
  };

  const availableFriendsToAdd = activeGroup
    ? friends.filter((f) => !activeGroup.memberIds.includes(f.uid))
    : [];

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header + 3 Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {t('social.title')}
          </h1>
          <p className="text-sm text-zinc-400 mt-1">{t('social.subtitle')}</p>
        </div>

        <div
          role="tablist"
          aria-label={t('social.title')}
          className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 bg-[#13151C] rounded-xl border border-white/8 w-full lg:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={socialTab === 'friends'}
            onClick={() => setSocialTab('friends')}
            className={`min-h-10 flex-1 sm:flex-initial px-2.5 sm:px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              socialTab === 'friends' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{t('social.tabFriends')}</span>
            {incomingRequests.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full callfoxy-gradient text-white text-[10px] font-bold">
                {incomingRequests.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={socialTab === 'dms'}
            onClick={() => setSocialTab('dms')}
            className={`min-h-10 flex-1 sm:flex-initial px-2.5 sm:px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              socialTab === 'dms' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>{t('social.tabDms')}</span>
            {dmUnreadTotal > 0 && (
              <span className="px-1.5 py-0.5 rounded-full callfoxy-gradient text-white text-[10px] font-bold">
                {dmUnreadTotal}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={socialTab === 'groups'}
            onClick={() => setSocialTab('groups')}
            className={`min-h-10 flex-1 sm:flex-initial px-2.5 sm:px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              socialTab === 'groups' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>{t('social.tabGroups')}</span>
            {groupUnreadTotal > 0 && (
              <span className="px-1.5 py-0.5 rounded-full callfoxy-gradient text-white text-[10px] font-bold">
                {groupUnreadTotal}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: FRIENDS */}
      {socialTab === 'friends' && (
        <div className="space-y-6">
          {/* Search by unique username or exact email */}
          <section className="bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base sm:text-lg font-semibold text-white">
              {t('social.searchTitle')}
            </h2>
            <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  aria-label={t('social.searchTitle')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('social.searchPlaceholder')}
                  minLength={2}
                  required
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                />
              </div>
              <button
                type="submit"
                disabled={searching || searchQuery.trim().length < 2}
                className="min-h-11 px-5 py-2.5 rounded-xl callfoxy-gradient text-white text-xs sm:text-sm font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {searching ? t('social.searching') : t('social.searchBtn')}
              </button>
            </form>

            {searchSubmitted && (
              <div className="space-y-2 pt-2">
                {searchResults.length === 0 ? (
                  <p className="text-xs text-zinc-400">{t('social.noSearchResults')}</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {searchResults.map((item) => {
                      const isFriend = friends.some((f) => f.uid === item.uid);
                      const isOutgoing = outgoingRequests.some(
                        (r) => r.toUid === item.uid && r.status === 'pending'
                      );
                      const incomingReq = incomingRequests.find(
                        (r) => r.fromUid === item.uid && r.status === 'pending'
                      );

                      return (
                        <div
                          key={item.uid}
                          className="p-3.5 rounded-xl bg-[#1A1D26] border border-white/8 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative shrink-0">
                              <img
                                src={resolveMediaUrl(item.avatarUrl) || DEFAULT_AVATAR}
                                alt={item.username}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-xl object-cover border border-white/10"
                              />
                              <span className="absolute -bottom-0.5 -right-0.5">
                                <PresenceDot user={item} />
                              </span>
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white truncate">{item.username}</p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {item.isGuest ? t('common.guest') : t('common.member')} · {renderPresenceLabel(item)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isFriend ? (
                              <button
                                type="button"
                                onClick={() => openDmWithUser(item.uid)}
                                className="min-h-9 px-3 py-1.5 rounded-lg bg-[#0B0C10] hover:bg-white/10 border border-white/10 text-xs font-medium text-white cursor-pointer"
                              >
                                {t('social.messageBtn')}
                              </button>
                            ) : incomingReq ? (
                              <button
                                type="button"
                                onClick={() => respondFriendRequest(incomingReq.id, 'accept')}
                                className="min-h-9 px-3 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-500/40 text-xs font-semibold text-emerald-200 cursor-pointer"
                              >
                                {t('social.accept')}
                              </button>
                            ) : isOutgoing ? (
                              <span className="px-2.5 py-1.5 rounded-lg bg-[#0B0C10] text-zinc-400 text-xs">
                                {t('social.pending')}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => sendFriendRequest(item.uid, item.username)}
                                className="min-h-9 px-3 py-1.5 rounded-lg callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>{t('ctx.addFriend')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Incoming Friend Requests */}
          {incomingRequests.length > 0 && (
            <section className="bg-[#13151C] border border-orange-500/30 rounded-2xl p-5 sm:p-6 space-y-3">
              <h2 className="font-display text-base font-semibold text-white">
                {t('social.incomingRequests', { count: incomingRequests.length })}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-xl bg-[#1A1D26] border border-white/8 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={resolveMediaUrl(req.fromAvatar) || DEFAULT_AVATAR}
                        alt={req.fromUsername}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
                      />
                      <p className="text-sm font-semibold text-white truncate">{req.fromUsername}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => respondFriendRequest(req.id, 'accept')}
                        className="min-h-9 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('social.accept')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => respondFriendRequest(req.id, 'decline')}
                        className="min-h-9 px-3 py-1.5 rounded-lg bg-[#0B0C10] hover:bg-rose-500/20 border border-white/10 text-zinc-300 hover:text-rose-200 text-xs font-medium cursor-pointer"
                      >
                        {t('social.decline')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Friends List */}
          <section className="bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base sm:text-lg font-semibold text-white">
              {t('social.friendsList', { count: friends.length })}
            </h2>

            {friends.length === 0 ? (
              <p className="text-sm text-zinc-400 py-4">{t('social.noFriends')}</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {friends.map((f) => (
                  <div
                    key={f.uid}
                    className="p-4 rounded-xl bg-[#1A1D26] border border-white/8 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative shrink-0">
                        <img
                          src={resolveMediaUrl(f.avatarUrl) || DEFAULT_AVATAR}
                          alt={f.username}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-xl object-cover border border-white/10"
                        />
                        <span className="absolute -bottom-0.5 -right-0.5">
                          <PresenceDot user={f} />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate">{f.username}</p>
                        <p className="text-xs text-zinc-400">{renderPresenceLabel(f)}</p>
                        {f.bio && <p className="text-xs text-zinc-400 line-clamp-1 mt-1">{f.bio}</p>}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/6">
                      <button
                        type="button"
                        onClick={() => openDmWithUser(f.uid)}
                        className="min-h-9 px-3 py-1.5 rounded-lg bg-[#0B0C10] hover:bg-white/10 border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                        <span>{t('social.messageBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFriend(f.uid, f.username)}
                        aria-label={`${t('social.removeFriend')} ${f.username}`}
                        className="min-h-9 px-2.5 py-1.5 rounded-lg bg-[#0B0C10] hover:bg-rose-500/20 border border-white/10 text-zinc-400 hover:text-rose-300 text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>{t('social.removeFriend')}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {outgoingRequests.length > 0 && (
              <div className="pt-4 border-t border-white/8 space-y-2">
                <p className="text-xs font-semibold text-zinc-400">
                  {t('social.outgoingRequests', { count: outgoingRequests.length })}
                </p>
                <div className="flex flex-wrap gap-2">
                  {outgoingRequests.map((req) => (
                    <span
                      key={req.id}
                      className="px-3 py-1.5 rounded-xl bg-[#0B0C10] border border-white/8 text-xs text-zinc-300 inline-flex items-center gap-2"
                    >
                      <span>{req.toUsername}</span>
                      <span className="text-zinc-500">· {t('social.pending')}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: DIRECT MESSAGES */}
      {socialTab === 'dms' && (
        <div className="bg-[#13151C] border border-white/8 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[min(72dvh,640px)]">
          {/* Thread List */}
          <aside
            className={`${
              activeThread ? 'hidden md:flex' : 'flex'
            } md:col-span-4 border-r border-white/8 flex-col min-h-0`}
          >
            <div className="px-4 py-3 border-b border-white/8">
              <h2 className="text-xs font-semibold text-zinc-300">{t('social.dmThreads')}</h2>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {dmThreads.length === 0 ? (
                <p className="text-xs text-zinc-500 p-4 text-center">{t('social.noDmThreads')}</p>
              ) : (
                dmThreads.map((th) => {
                  const selected = th.id === activeDmThreadId;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => selectDmThread(th.id)}
                      className={`w-full p-2.5 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                        selected ? 'bg-[#1A1D26] border border-white/10' : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <img
                            src={resolveMediaUrl(th.otherUser.avatarUrl) || DEFAULT_AVATAR}
                            alt={th.otherUser.username}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-xl object-cover border border-white/10"
                          />
                          <span className="absolute -bottom-0.5 -right-0.5">
                            <PresenceDot user={th.otherUser} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {th.otherUser.username}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {th.lastMessage ? th.lastMessage.content : renderPresenceLabel(th.otherUser)}
                          </p>
                        </div>
                      </div>
                      {th.unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full callfoxy-gradient text-white text-[10px] font-bold shrink-0">
                          {th.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Active DM Chat */}
          <section
            className={`${
              activeThread ? 'flex' : 'hidden md:flex'
            } md:col-span-8 flex-col min-h-0 bg-[#0B0C10]/60`}
          >
            {!activeThread ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <p className="text-sm text-zinc-500">{t('social.selectDmPrompt')}</p>
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-white/8 bg-[#13151C] flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => selectDmThread(null)}
                    aria-label={t('common.close')}
                    className="md:hidden p-1.5 rounded-lg bg-[#1A1D26] text-zinc-300 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="relative shrink-0">
                    <img
                      src={resolveMediaUrl(activeThread.otherUser.avatarUrl) || DEFAULT_AVATAR}
                      alt={activeThread.otherUser.username}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-xl object-cover border border-white/10"
                    />
                    <span className="absolute -bottom-0.5 -right-0.5">
                      <PresenceDot user={activeThread.otherUser} />
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {activeThread.otherUser.username}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {renderPresenceLabel(activeThread.otherUser)}
                    </p>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {activeDmMessages.length === 0 ? (
                    <p className="text-xs text-zinc-500 text-center py-8">{t('social.noDmMessages')}</p>
                  ) : (
                    activeDmMessages.map((m) => {
                      const mine = m.senderId === user.uid;
                      return (
                        <div
                          key={m.id}
                          className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm break-words ${
                              mine
                                ? 'callfoxy-gradient text-white'
                                : 'bg-[#1A1D26] border border-white/8 text-zinc-100'
                            }`}
                          >
                            <p>{m.content}</p>
                          </div>
                          <span className="text-[10px] font-mono text-zinc-500 mt-1 px-1">
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      );
                    })
                  )}
                  <div ref={dmEndRef} />
                </div>

                <form onSubmit={handleSendDm} className="p-3 border-t border-white/8 bg-[#13151C] flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={dmText}
                    onChange={(e) => setDmText(e.target.value)}
                    placeholder={t('social.typeDmPlaceholder', { name: activeThread.otherUser.username })}
                    maxLength={1000}
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                  />
                  <button
                    type="submit"
                    aria-label={t('social.send')}
                    className="min-h-10 px-4 py-2.5 rounded-xl callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('social.send')}</span>
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: PRIVATE GROUPS */}
      {socialTab === 'groups' && (
        <div className="bg-[#13151C] border border-white/8 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[min(72dvh,640px)]">
          {/* Group List */}
          <aside
            className={`${
              activeGroup ? 'hidden md:flex' : 'flex'
            } md:col-span-4 border-r border-white/8 flex-col min-h-0`}
          >
            <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-zinc-300">{t('social.groupsList')}</h2>
              <button
                type="button"
                onClick={() => setCreateGroupOpen(true)}
                className="px-2.5 py-1.5 rounded-lg callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('social.createGroupBtn')}</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {groups.length === 0 ? (
                <p className="text-xs text-zinc-500 p-4 text-center">{t('social.noGroups')}</p>
              ) : (
                groups.map((g) => {
                  const selected = g.id === activeGroupId;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => selectGroup(g.id)}
                      className={`w-full p-3 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                        selected ? 'bg-[#1A1D26] border border-white/10' : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-white truncate">{g.name}</p>
                          {g.activeRoomId && (
                            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {t('social.groupMembersCount', { count: g.members.length })}
                        </p>
                      </div>
                      {g.unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full callfoxy-gradient text-white text-[10px] font-bold shrink-0">
                          {g.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Active Group Chat & Quick Call */}
          <section
            className={`${
              activeGroup ? 'flex' : 'hidden md:flex'
            } md:col-span-8 flex-col min-h-0 bg-[#0B0C10]/60`}
          >
            {!activeGroup ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <p className="text-sm text-zinc-500">{t('social.selectGroupPrompt')}</p>
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-white/8 bg-[#13151C] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => selectGroup(null)}
                      aria-label={t('common.close')}
                      className="md:hidden p-1.5 rounded-lg bg-[#1A1D26] text-zinc-300 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-white truncate">{activeGroup.name}</h3>
                      <p className="text-[11px] text-zinc-400">
                        {t('social.groupMembersCount', { count: activeGroup.members.length })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeGroup.activeRoomId ? (
                      <button
                        type="button"
                        onClick={() => joinGroupCall(activeGroup)}
                        className="min-h-9 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>{t('social.joinGroupCall')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startGroupCall(activeGroup.id)}
                        className="min-h-9 px-3 py-1.5 rounded-xl callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>{t('social.startGroupCall')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setAddMemberOpen(true)}
                      className="min-h-9 px-2.5 py-1.5 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5 text-orange-400" />
                      <span className="hidden sm:inline">{t('social.addMember')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => leavePrivateGroup(activeGroup.id)}
                      className="min-h-9 px-2.5 py-1.5 rounded-xl bg-[#1A1D26] hover:bg-rose-500/20 border border-white/10 text-xs text-rose-300 cursor-pointer"
                    >
                      {t('social.leaveGroup')}
                    </button>
                  </div>
                </div>

                {/* Group Member Strip */}
                <div className="px-4 py-2 border-b border-white/6 bg-[#0F1117] flex items-center gap-2 overflow-x-auto shrink-0">
                  {activeGroup.members.map((m) => (
                    <span
                      key={m.uid}
                      className="px-2 py-1 rounded-lg bg-[#1A1D26] border border-white/6 text-[11px] text-zinc-200 inline-flex items-center gap-1.5 shrink-0"
                    >
                      <PresenceDot user={m} />
                      <span>{m.username}</span>
                    </span>
                  ))}
                </div>

                {activeGroup.activeRoomId && (
                  <div className="px-4 py-2 bg-emerald-500/15 border-b border-emerald-500/30 flex items-center justify-between gap-2 shrink-0">
                    <span className="text-xs font-medium text-emerald-200 inline-flex items-center gap-1.5">
                      <PhoneCall className="w-3.5 h-3.5" />
                      {t('social.groupCallActiveBanner')}
                    </span>
                    <button
                      type="button"
                      onClick={() => joinGroupCall(activeGroup)}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      {t('social.joinGroupCall')}
                    </button>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {activeGroupMessages.map((m) => {
                    if (m.type === 'system') {
                      return (
                        <div key={m.id} className="text-center text-[11px] text-zinc-400 py-1">
                          {m.content}
                        </div>
                      );
                    }
                    if (m.type === 'call') {
                      return (
                        <div
                          key={m.id}
                          className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2 text-xs text-emerald-200 min-w-0">
                            <PhoneCall className="w-4 h-4 shrink-0" />
                            <span className="truncate">{m.content}</span>
                          </div>
                          {m.roomId && (
                            <button
                              type="button"
                              onClick={() =>
                                joinGroupCall({
                                  ...activeGroup,
                                  activeRoomId: m.roomId,
                                  activeInviteCode: m.inviteCode || activeGroup.activeInviteCode,
                                })
                              }
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0 cursor-pointer"
                            >
                              {t('common.join')}
                            </button>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div key={m.id} className="flex items-start gap-2.5">
                        <img
                          src={resolveMediaUrl(m.senderAvatar) || DEFAULT_AVATAR}
                          alt={m.senderName}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-lg object-cover shrink-0 mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs font-semibold text-white truncate">
                              {m.senderName}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-500">
                              {new Date(m.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-sm text-zinc-200 break-words leading-snug mt-0.5">
                            {m.content}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={groupEndRef} />
                </div>

                <form
                  onSubmit={handleSendGroupMessage}
                  className="p-3 border-t border-white/8 bg-[#13151C] flex items-center gap-2 shrink-0"
                >
                  <input
                    type="text"
                    value={groupText}
                    onChange={(e) => setGroupText(e.target.value)}
                    placeholder={t('social.typeGroupPlaceholder', { name: activeGroup.name })}
                    maxLength={1000}
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                  />
                  <button
                    type="submit"
                    aria-label={t('social.send')}
                    className="min-h-10 px-4 py-2.5 rounded-xl callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('social.send')}</span>
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {/* Create Private Group Modal */}
      {createGroupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-group-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="create-group-title" className="font-display text-lg font-semibold text-white">
                {t('social.createGroupTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setCreateGroupOpen(false)}
                aria-label={t('common.close')}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-group-name" className="block text-xs font-medium text-zinc-300">
                {t('social.groupNameLabel')}
              </label>
              <input
                id="new-group-name"
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder={t('ctx.groupNamePlaceholder')}
                minLength={2}
                maxLength={50}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            {friends.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-zinc-300">{t('social.selectFriendsLabel')}</p>
                <div className="max-h-44 overflow-y-auto space-y-1.5">
                  {friends.map((f) => {
                    const checked = selectedMemberIds.includes(f.uid);
                    return (
                      <label
                        key={f.uid}
                        className="px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/8 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="text-xs text-white truncate">{f.username}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedMemberIds((prev) => [...prev, f.uid]);
                            } else {
                              setSelectedMemberIds((prev) => prev.filter((id) => id !== f.uid));
                            }
                          }}
                          className="accent-[#FF6B2C]"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCreateGroupOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#1A1D26] text-xs font-medium text-zinc-300 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={newGroupName.trim().length < 2}
                className="px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {t('social.createGroupBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Friend to Existing Group Modal */}
      {addMemberOpen && activeGroup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-member-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-sm bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="add-member-title" className="font-display text-base font-semibold text-white">
                {t('social.addMember')}
              </h2>
              <button
                type="button"
                onClick={() => setAddMemberOpen(false)}
                aria-label={t('common.close')}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {availableFriendsToAdd.length === 0 ? (
              <p className="text-xs text-zinc-400">{t('social.noFriends')}</p>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-2">
                {availableFriendsToAdd.map((f) => (
                  <div
                    key={f.uid}
                    className="px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/8 flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium text-white truncate">{f.username}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await inviteUserToGroup(activeGroup.id, f.uid, f.username);
                      }}
                      className="px-3 py-1 rounded-lg callfoxy-gradient text-white text-xs font-semibold cursor-pointer"
                    >
                      {t('ctx.inviteBtn')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
