# CallFoxy Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` contains `email` and is readable/writable ONLY by `request.auth.uid == userId`. Non-PII public fields live in `/publicProfiles/{userId}`. Exact-email friend lookup uses `/emailLookup/{emailHash}` with `allow list: if false`.
2. **Unique Usernames**: `/usernames/{usernameKey}` enforces one owner `uid` per normalized username; only the owning UID may update or release their reservation.
3. **Friend & DM Privacy**: `/friendRequests/{requestId}` is visible only to `fromUid` or `toUid`; only `toUid` may accept/decline. `/dmThreads/{threadId}` and `/dmThreads/{threadId}/messages/{messageId}` are restricted strictly to the 2 `participantIds`.
4. **Private Group Isolation**: `/groups/{groupId}` and its `/members` & `/messages` subcollections are accessible only to group members verified via `/groups/{groupId}/members/{request.auth.uid}` or group owner.
5. **Private Room Non-Discoverability**: `list` on `/rooms` MUST enforce `resource.data.isPublic == true` (or `resource.data.hostId == request.auth.uid`), preventing private rooms from ever appearing in public queries.
6. **Host Authority**: Only the room host (`get(.../rooms/{roomId}).data.hostId == request.auth.uid`) may update room settings/permissions, close/delete the room, ban/unban users, kick participants, or manage invitations.
7. **Participant Integrity & Ban Enforcement**: A user cannot create a participant doc for another UID (`participantId == request.auth.uid`), cannot set `isHost: true` unless they are the room's `hostId`, and cannot join if a ban document exists at `/rooms/{roomId}/bans/{request.auth.uid}`.
8. **Immutable Ownership & Timestamps**: `createdAt`, `hostId`, `ownerId`, and `uid` fields cannot be reassigned on update; `createdAt`/`updatedAt` must equal `request.time`.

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
10. **Message Sender Spoofing**: User `u2` sends message in `/rooms/r1/messages/m1` or `/dmThreads/t1/messages/m1` with `senderId: "u1"` -> `PERMISSION_DENIED`.
11. **ID Poisoning / Email List Scrape**: Client attempts `list` on `/emailLookup` or write with `roomId` length > 128 -> `PERMISSION_DENIED`.
12. **Friend Request Self-Accept / DM Eavesdrop**: Sender `u1` attempts to update `/friendRequests/r1` status to `'accepted'` or `u3` attempts to read `/dmThreads/u1__u2/messages/m1` -> `PERMISSION_DENIED`.
