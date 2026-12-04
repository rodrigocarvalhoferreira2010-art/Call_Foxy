# CallFoxy Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` contains `email` and is readable/writable ONLY by `request.auth.uid == userId`. Non-PII public fields live in `/publicProfiles/{userId}`.
2. **Private Room Non-Discoverability**: `list` on `/rooms` MUST enforce `resource.data.isPublic == true` (or `resource.data.hostId == request.auth.uid`), preventing private rooms from ever appearing in public queries.
3. **Host Authority**: Only the room host (`get(.../rooms/{roomId}).data.hostId == request.auth.uid`) may update room settings/permissions, close/delete the room, ban/unban users, kick participants, or manage invitations.
4. **Participant Integrity & Ban Enforcement**: A user cannot create a participant doc for another UID (`participantId == request.auth.uid`), cannot set `isHost: true` unless they are the room's `hostId`, and cannot join if a ban document exists at `/rooms/{roomId}/bans/{request.auth.uid}`.
5. **Message Integrity**: Only non-banned participants (or the room host) of an active room may post messages, and `senderId` must equal `request.auth.uid`.
6. **Immutable Ownership & Timestamps**: `createdAt`, `hostId`, `ownerId`, and `uid` fields cannot be reassigned on update; `createdAt`/`updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on User Profile**: `{ uid: "u1", email: "a@b.com", username: "Bob", status: "online", isAdmin: true, createdAt: serverTimestamp, updatedAt: serverTimestamp }` -> `PERMISSION_DENIED` (`hasOnly` rejects `isAdmin`).
2. **Cross-User Profile Read/Write**: User `u2` attempts `get` or `update` on `/users/u1` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: Authenticated user with `email_verified == false` attempts to create `/rooms/r1` -> `PERMISSION_DENIED`.
4. **Private Room Listing Scrape**: Client queries `/rooms` without `where('isPublic', '==', true)` -> `PERMISSION_DENIED`.
5. **Host Spoofing on Room Creation**: User `u2` creates `/rooms/r1` with `hostId: "u1"` -> `PERMISSION_DENIED`.
6. **Non-Host Room Settings Mutation**: Non-host `u2` attempts `update` on `/rooms/r1` changing `maxParticipants` or `allowSoundboard` -> `PERMISSION_DENIED`.
7. **Self-Promotion in Participant Doc**: User `u2` creates `/rooms/r1/participants/u2` with `isHost: true` -> `PERMISSION_DENIED`.
8. **Banned User Rejoin Attempt**: User `u2` (listed in `/rooms/r1/bans/u2`) attempts to create `/rooms/r1/participants/u2` -> `PERMISSION_DENIED`.
9. **Non-Host Ban Creation**: User `u2` attempts to create `/rooms/r1/bans/u3` -> `PERMISSION_DENIED`.
10. **Message Sender Spoofing**: User `u2` sends message in `/rooms/r1/messages/m1` with `senderId: "u1"` -> `PERMISSION_DENIED`.
11. **ID Poisoning / 1MB String Overflow**: User attempts write with `roomId` length > 128 or `content` length > 1000 -> `PERMISSION_DENIED`.
12. **Terminal Room Lock Bypass**: User attempts to post a message or join `/rooms/r1` after `status == 'closed'` -> `PERMISSION_DENIED`.
