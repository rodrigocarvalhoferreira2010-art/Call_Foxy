import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  MessageSquare,
  Music2,
  Plus,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useLanguage } from '../hooks/useLanguage';
import type { GroupChatSummary, RoomParticipantState } from '../types/callfoxy';

export type ParticipantFriendStatus = 'none' | 'friends' | 'outgoing' | 'incoming';

interface ParticipantContextMenuProps {
  participant: RoomParticipantState;
  position: { x: number; y: number };
  onClose: () => void;
  localMuted: boolean;
  localVolume: number;
  onToggleLocalMute: () => void;
  onVolumeChange: (volume: number) => void;
  soundboardMuted: boolean;
  onToggleSoundboardMute: () => void;
  friendStatus: ParticipantFriendStatus;
  onAddFriend: () => void;
  onAcceptFriend: () => void;
  onSendDm: () => void;
  onOpenGroupModal: () => void;
}

export function ParticipantContextMenu({
  participant,
  position,
  onClose,
  localMuted,
  localVolume,
  onToggleLocalMute,
  onVolumeChange,
  soundboardMuted,
  onToggleSoundboardMute,
  friendStatus,
  onAddFriend,
  onAcceptFriend,
  onSendDm,
  onOpenGroupModal,
}: ParticipantContextMenuProps) {
  const { t } = useLanguage();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>(() => ({
    left: position.x,
    top: position.y,
  }));

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setCoords({
      left: Math.min(Math.max(pad, position.x), maxLeft),
      top: Math.min(Math.max(pad, position.y), maxTop),
    });
  }, [position]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [onClose]);

  const pct = localMuted ? 0 : Math.round(localVolume * 100);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t('ctx.openMenu', { name: participant.username })}
      style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
      className="fixed z-[70] w-68 max-w-[calc(100vw-24px)] rounded-2xl bg-[#13151C]/98 backdrop-blur-md border border-white/12 shadow-2xl p-2 space-y-1 text-left"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="px-2.5 py-2 border-b border-white/8 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-white truncate">{participant.username}</p>
          <p className="text-[11px] text-zinc-400">
            {participant.isGuest ? t('common.guest') : t('common.member')}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 1. Local Mute + Volume Slider */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleLocalMute();
          onClose();
        }}
        className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 text-zinc-200 hover:bg-white/8 cursor-pointer"
      >
        <span className="inline-flex items-center gap-2.5 min-w-0">
          {localMuted ? (
            <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <VolumeX className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span className="truncate">{localMuted ? t('ctx.unmuteForMe') : t('ctx.muteForMe')}</span>
        </span>
      </button>

      <div className="px-2.5 py-2 rounded-xl bg-[#0B0C10]/80 border border-white/6 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>{t('ctx.userVolume')}</span>
          <span className="font-mono tabular-nums text-white">{pct}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={pct}
          aria-label={t('ctx.userVolume')}
          onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
          className="w-full accent-[#FF6B2C] cursor-pointer"
        />
      </div>

      {/* 2. Mute Soundboard from this user */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleSoundboardMute();
          onClose();
        }}
        className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 text-zinc-200 hover:bg-white/8 cursor-pointer"
      >
        <span className="inline-flex items-center gap-2.5 min-w-0">
          <Music2 className={`w-4 h-4 shrink-0 ${soundboardMuted ? 'text-emerald-400' : 'text-amber-400'}`} />
          <span className="truncate">
            {soundboardMuted ? t('ctx.unmuteSoundboard') : t('ctx.muteSoundboard')}
          </span>
        </span>
      </button>

      <div className="h-px bg-white/8 my-1" />

      {/* 3. Direct Message */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onSendDm();
          onClose();
        }}
        className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 text-zinc-200 hover:bg-white/8 cursor-pointer"
      >
        <MessageSquare className="w-4 h-4 text-sky-400 shrink-0" />
        <span className="truncate">{t('ctx.sendDm')}</span>
      </button>

      {/* 4. Add Friend / Status */}
      {friendStatus === 'friends' ? (
        <div className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 text-emerald-300 bg-emerald-500/10">
          <UserCheck className="w-4 h-4 shrink-0" />
          <span className="truncate">{t('ctx.alreadyFriends')}</span>
        </div>
      ) : friendStatus === 'outgoing' ? (
        <div className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 text-zinc-400 bg-white/4">
          <Check className="w-4 h-4 shrink-0" />
          <span className="truncate">{t('ctx.requestSent')}</span>
        </div>
      ) : friendStatus === 'incoming' ? (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onAcceptFriend();
            onClose();
          }}
          className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2.5 text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          <span className="truncate">{t('ctx.acceptFriend')}</span>
        </button>
      ) : (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onAddFriend();
            onClose();
          }}
          className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 text-zinc-200 hover:bg-white/8 cursor-pointer"
        >
          <UserPlus className="w-4 h-4 text-orange-400 shrink-0" />
          <span className="truncate">{t('ctx.addFriend')}</span>
        </button>
      )}

      {/* 5. Invite to Group / Create Group */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onOpenGroupModal();
          onClose();
        }}
        className="w-full min-h-10 px-2.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 text-zinc-200 hover:bg-white/8 cursor-pointer"
      >
        <Users className="w-4 h-4 text-violet-400 shrink-0" />
        <span className="truncate">{t('ctx.inviteGroup')}</span>
      </button>
    </div>
  );
}

interface GroupInviteModalProps {
  target: RoomParticipantState | null;
  groups: GroupChatSummary[];
  onInviteToGroup: (groupId: string, targetUid: string, targetName: string) => Promise<boolean>;
  onCreateGroupWithTarget: (name: string, targetUid: string) => Promise<GroupChatSummary | null>;
  onClose: () => void;
}

export function GroupInviteModal({
  target,
  groups,
  onInviteToGroup,
  onCreateGroupWithTarget,
  onClose,
}: GroupInviteModalProps) {
  const { t } = useLanguage();
  const [groupName, setGroupName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (!target) return null;

  const handleInvite = async (groupId: string) => {
    setBusyId(groupId);
    try {
      await onInviteToGroup(groupId, target.uid, target.username);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (groupName.trim().length < 2) return;
    setCreating(true);
    try {
      const created = await onCreateGroupWithTarget(groupName.trim(), target.uid);
      if (created) {
        setGroupName('');
        onClose();
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ctx-group-modal-title"
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#13151C] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="ctx-group-modal-title" className="font-display text-base sm:text-lg font-semibold text-white truncate">
            {t('ctx.groupModalTitle', { name: target.username })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="text-zinc-400 hover:text-white p-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-zinc-300">{t('ctx.existingGroups')}</p>
          {groups.length === 0 ? (
            <p className="text-xs text-zinc-500 py-2">{t('ctx.noGroupsYet')}</p>
          ) : (
            <div className="max-h-44 overflow-y-auto space-y-2">
              {groups.map((g) => {
                const alreadyIn = g.memberIds.includes(target.uid);
                return (
                  <div
                    key={g.id}
                    className="px-3 py-2.5 rounded-xl bg-[#0B0C10] border border-white/8 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{g.name}</p>
                      <p className="text-[11px] text-zinc-500">
                        {t('social.groupMembersCount', { count: g.members.length })}
                      </p>
                    </div>
                    {alreadyIn ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-medium shrink-0">
                        {t('ctx.inGroup')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === g.id}
                        onClick={() => handleInvite(g.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-medium text-white cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {t('ctx.inviteBtn')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <form onSubmit={handleCreate} className="pt-4 border-t border-white/8 space-y-2.5">
          <label htmlFor="ctx-new-group-name" className="block text-xs font-semibold text-zinc-300">
            {t('ctx.createNewGroup')}
          </label>
          <div className="flex items-center gap-2">
            <input
              id="ctx-new-group-name"
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder={t('ctx.groupNamePlaceholder')}
              maxLength={50}
              minLength={2}
              required
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
            />
            <button
              type="submit"
              disabled={creating || groupName.trim().length < 2}
              className="px-3.5 py-2.5 rounded-xl callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('ctx.createGroupBtn')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
