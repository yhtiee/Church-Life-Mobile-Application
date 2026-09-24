/**
 * Keys for data the app caches on the device.
 *
 * Anything tied to the signed-in person belongs in USER_SCOPED_CACHE_KEYS, so
 * it is cleared on logout and account deletion. Otherwise the next person to
 * sign in on the same phone inherits it.
 */

/** Offline copy of the member's Mass bookings, re-synced on the next visit. */
export const BOOKINGS_CACHE_KEY = '@churchlife_mass_bookings';

export const USER_SCOPED_CACHE_KEYS = [BOOKINGS_CACHE_KEY];
