# ARKAN Firestore Security Specification

## Data Invariants
1. **PII Isolation**: User email addresses and Google profile photos live strictly in `/playersPrivate/{uid}` and are readable only by `uid == request.auth.uid` or verified Admins. Public leaderboards read `/players/{uid}` which contains zero PII.
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Admin Bootstrap & Spoof Defense**: Admin privileges require either an entry in `/admins/{uid}` OR (`request.auth.token.email == 'mohammad.attas@gmail.com' && request.auth.token.email_verified == true`).
4. **Sponsored Ad State Machine**:
   - Creation must start at `status == 'pending_player_approval'` with `sponsorId == request.auth.uid` and an existing `targetPlayerId` in `/players`.
   - Only `targetPlayerId` can transition `pending_player_approval -> awaiting_payment | declined`.
   - Only `sponsorId` can transition `awaiting_payment -> payment_sent`.
   - Only `targetPlayerId` can transition `payment_sent -> active`.
   - Any verified user may report an `active` ad (`active -> reported`) while keeping all other fields immutable.
   - Only Admin can resolve a `reported` ad to `active` (keep) or `removed`.
5. **Moderation Integrity**: Only Admins can modify `flagStatus` or `songStatus` on another player's profile, or resolve `/reports/{reportId}` (`open -> removed | kept`).
6. **URL Scheme Guard**: `imageUrl`, `linkUrl`, `flagImageUrl`, and `entranceSongUrl` must be empty (where optional) or start with `https://`.
7. **Temporal & Schema Integrity**: `createdAt == request.time` on create (immutable thereafter), `updatedAt == request.time` on update, strict `hasAll` / `hasOnly` key allowlists, and `.size()` caps on every string and array.
8. **Shared 3D Character Models (`/characterModels/{characterId}` + `/chunks/{chunkId}`)**:
   - Publicly readable so every player and guest renders the uploaded 3D fighters across all environments and devices.
   - Strictly Admin-only for create, update, and delete; non-admin write attempts or invalid character IDs / oversized chunk payloads (> 750,000 chars) return `PERMISSION_DENIED`.

## Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Player Create**: Creating `/players/uid1` with extra `{ isAdmin: true }`.
2. **Identity Spoofing on Player Create**: User `uidA` creating `/players/uidB` or setting `uid: 'uidB'`.
3. **Unverified Email Write**: Creating a SponsoredAd when `request.auth.token.email_verified == false`.
4. **PII Leak Attempt**: User `uidA` calling `get` on `/playersPrivate/uidB`.
5. **Ad State Shortcutting (Skip Payment)**: Sponsor updating `/sponsoredAds/ad1` directly from `pending_player_approval` to `active`.
6. **Wrong Actor Payment Confirmation**: Sponsor updating `/sponsoredAds/ad1` from `payment_sent` to `active` (only `targetPlayerId` can confirm!).
7. **JavaScript XSS URL in Sponsored Ad**: Creating `/sponsoredAds/ad1` with `linkUrl: 'javascript:alert(1)'`.
8. **Self-Unban of Removed Flag**: Player updating their own `/players/uid1` to change `flagStatus` from `removed` back to `active`.
9. **Non-Admin Report Resolution**: Regular player updating `/reports/rep1` to `status: 'kept'`.
10. **Terminal State Tampering**: Updating a `removed` or `declined` SponsoredAd as a non-admin.
11. **Oversized Replay Array Poisoning**: Creating `/recordedMatches/m1` with `replayFrames.size() > 260` or `participants.size() > 4`.
12. **Client Timestamp Forgery / Non-Admin 3D Model Overwrite**: Creating `/reports/rep1` with a past `createdAt` or writing `/characterModels/asian` as a non-admin.

