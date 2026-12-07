# Security Specification & Threat Model (`PixelPet Studio`)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied for both read and write.
2. **Admin Authorization**: Admin operations require a verified Google account (`request.auth.token.email_verified == true`) matching either the bootstrapped owner email (`jbruno.klock@gmail.com`) or an existing document in `/admins/{request.auth.uid}`. Users cannot self-assign admin privileges.
3. **Store Configuration**: Only `/storeConfig/main` is readable publicly so visitors can see live prices, texts, and catalog options; all writes require `isAdmin()` and strict schema validation.
4. **Coupon Privacy & Integrity**: Guests and customers may `get` a specific coupon by its exact uppercase code (`/coupons/{couponId}`) to validate checkout discounts, but cannot `list` all coupons (preventing scraping of private promo codes). Only admins can `list`, `create`, `delete`, or edit coupon terms. Verified customers can atomically increment `usedCount` by exactly `1` during checkout.
5. **Order PII Isolation**: Orders contain customer name and email. `get` and `list` are strictly scoped to `isAdmin() || (isSignedIn() && resource.data.userId == request.auth.uid)`. Never delegates filtering to the client.
6. **Immutable & Terminal Order Fields**: `userId`, `orderNumber`, `createdAt`, `subtotal`, `discountAmount`, and `totalAmount` cannot be tampered with after creation by non-admins. Once an order reaches terminal status `refunded`, non-admins are permanently locked out of updates.
7. **Temporal Integrity**: `createdAt` on create and `updatedAt` on update must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: Auth token claims `email: 'jbruno.klock@gmail.com'` with `email_verified: false` attempting to update `/storeConfig/main`.
2. **Self-Assigned Admin Escalation**: Regular verified user attempting `create` on `/admins/{theirUid}` with `{ uid: theirUid, email: 'user@example.com', role: 'admin' }`.
3. **Shadow Field Injection on Order**: Verified user creating `/orders/ord1` with extra ghost field `isAdminApproved: true`.
4. **Identity Spoofing on Order**: User A creating `/orders/ord2` with `userId: 'userB'`.
5. **Cross-User PII Read**: User A calling `get` on `/orders/ordOfUserB`.
6. **Blanket Order List Scraping**: User A calling `list` on `/orders` without scoping to `userId == userA`.
7. **Coupon List Enumeration**: Non-admin user calling `list` on `/coupons`.
8. **Coupon Price Tampering**: Non-admin user attempting to update `discountValue` on `/coupons/PIXEL15`.
9. **ID Poisoning**: Creating `/orders/` with a 200-character document ID containing invalid symbols (`../admin`).
10. **Value Poisoning on Update**: Owner attempting to update `status` on `/orders/ord1` to a 5000-character string or non-enum value, or mutating `totalAmount` to `0`.
11. **Terminal State Bypass**: Owner attempting to update an order whose `existing().status == 'refunded'`.
12. **Client-Forged Timestamp**: Creating `/orders/ord3` with a backdated client timestamp instead of `serverTimestamp()` (`request.time`).
