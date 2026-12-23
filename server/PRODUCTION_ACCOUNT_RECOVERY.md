# Production Account Recovery

This document describes safe procedures for account recovery and deactivation in production. No production database changes are required or recommended by reading this document.

## Password Reset

### Generating a password hash

Never use a placeholder or example bcrypt hash in SQL statements. Always generate a hash with bcrypt for the specific password:

```bash
node -e "const bcrypt = require('bcryptjs'); bcrypt.hash('new-password-here', 10).then(console.log);"
```

Then update the user's password hash in the database using the generated value.

### Changing a password does NOT invalidate existing JWTs

JWTs are stateless, self-contained tokens signed with `JWT_SECRET`. When a user's password is changed:

- Already-issued JWTs remain valid until their natural expiration (`expiresIn: '7d'`).
- Changing the password in the database does **not** revoke or invalidate outstanding tokens.
- A compromised token continues to grant access until it expires.

If you need to immediately invalidate all existing sessions (for example, after a suspected credential leak), rotate `JWT_SECRET`. This invalidates every outstanding JWT at once because they can no longer be verified. All users will need to log in again.

## Safe Account Deactivation

To deactivate an account while also addressing existing tokens, use a layered approach:

### 1. Mark the account inactive

Add an `is_active` (or `status`) column to the `users` table and set it to `false`/`inactive` for the account:

```sql
ALTER TABLE users ADD COLUMN is_active INTEGER DEFAULT 1;
UPDATE users SET is_active = 0 WHERE email = 'user@example.com';
```

### 2. Enforce the inactive flag in authentication

Update the login route (`/api/auth/login`) and the `/api/auth/me` middleware to reject inactive accounts:

```javascript
// In login, after fetching the user:
if (!user.is_active) {
  return res.status(403).json({ error: 'Account deactivated' });
}

// In authenticateToken middleware, after fetching the user:
if (!user.is_active) {
  return res.status(403).json({ error: 'Account deactivated' });
}
```

### 3. Address existing JWTs

Because JWTs are stateless, marking `is_active = 0` does **not** by itself invalidate tokens that were issued before deactivation. To fully lock out the account:

- **Option A (immediate, all users):** Rotate `JWT_SECRET`. This invalidates all tokens for all users. Everyone must re-login.
- **Option B (targeted, no secret rotation):** Maintain a short-lived token blocklist (denylist) keyed by JWT `jti` (JWT ID), or reduce `expiresIn` so tokens expire quickly, then rely on the `is_active` check on `/api/auth/me` for subsequent requests.

No production database changes are executed by this document. Apply changes only after testing in a non-production environment.
