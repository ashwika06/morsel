// Morsel "Forgot password": a Vercel serverless function at /api/recovery
// Uses recovery codes instead of email, because Morsel accounts are username-only.
// Environment variables on Vercel (never in this file):
//   SUPABASE_URL        - Project URL
//   SUPABASE_KEY        - publishable key (to check who is logged in)
//   SUPABASE_SECRET_KEY - secret key (sb_secret_... or legacy service_role). SECRET: Vercel only.
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L mix-ups
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

const base = () => new URL(process.env.SUPABASE_URL.trim()).origin;
const hash = code => crypto.createHash('sha256').update(code.replace(/[^A-Z0-9]/gi, '').toUpperCase()).digest('hex');

function adminHeaders(extra = {}) {
    const key = process.env.SUPABASE_SECRET_KEY.trim();
    // New sb_secret_ keys go in the apikey header only; legacy service_role JWTs need both headers.
    const h = { apikey: key, 'Content-Type': 'application/json', ...extra };
    if (!key.startsWith('sb_')) h.Authorization = `Bearer ${key}`;
    return h;
}

function newCode() {
    const bytes = crypto.randomBytes(20);
    let s = '';
    for (let i = 0; i < 20; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
    return s.match(/.{5}/g).join('-'); // e.g. K7QMZ-4RT2X-...
}

async function saveCode(userId) {
    const code = newCode();
    const r = await fetch(`${base()}/rest/v1/recovery_codes`, {
        method: 'POST',
        headers: adminHeaders({ Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify({ user_id: userId, code_hash: hash(code), created_at: new Date().toISOString() })
    });
    if (!r.ok) throw new Error(`Saving code failed ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return code;
}

// Slow down guessing: max 5 reset attempts per 15 minutes per IP and per username
const attempts = new Map();
function limited(key) {
    const now = Date.now();
    const list = (attempts.get(key) || []).filter(t => now - t < 15 * 60_000);
    list.push(now);
    attempts.set(key, list);
    return list.length > 5;
}

module.exports = async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY || !process.env.SUPABASE_SECRET_KEY) {
        return res.status(500).json({ error: 'Password reset is not set up yet (missing environment variables on Vercel).' });
    }
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

    try {
        // 1. Logged-in user asks for a (new) recovery code
        if (body.action === 'create') {
            const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
            const r = await fetch(`${base()}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_KEY, Authorization: `Bearer ${token}` } });
            const user = r.ok ? await r.json() : null;
            if (!user?.id) return res.status(401).json({ error: 'Log in first.' });
            return res.status(200).json({ code: await saveCode(user.id) });
        }

        // 2. Someone resets their password with username + recovery code
        if (body.action === 'reset') {
            const username = String(body.username || '').trim().toLowerCase();
            const code = String(body.code || '');
            const password = String(body.password || '');
            const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
            if (limited(`ip:${ip}`) || limited(`user:${username}`)) {
                return res.status(429).json({ error: 'Too many tries. Wait 15 minutes and try again.' });
            }
            if (!PASSWORD_RULE.test(password)) {
                return res.status(400).json({ error: 'New password must be at least 8 characters, include an uppercase, a lowercase, a number, and a special character' });
            }
            const wrong = () => res.status(400).json({ error: 'That username and recovery code do not match.' });
            if (!/^[a-z0-9]{4,}$/.test(username) || code.replace(/[^A-Z0-9]/gi, '').length !== 20) return wrong();

            const p = await fetch(`${base()}/rest/v1/profiles?username=eq.${encodeURIComponent(username)}&select=id`, { headers: adminHeaders() });
            const userId = p.ok ? (await p.json())[0]?.id : null;
            if (!userId) return wrong();

            const c = await fetch(`${base()}/rest/v1/recovery_codes?user_id=eq.${userId}&select=code_hash`, { headers: adminHeaders() });
            const stored = c.ok ? (await c.json())[0]?.code_hash : null;
            const given = hash(code);
            if (!stored || !crypto.timingSafeEqual(Buffer.from(stored), Buffer.from(given))) return wrong();

            const u = await fetch(`${base()}/auth/v1/admin/users/${userId}`, {
                method: 'PUT', headers: adminHeaders(), body: JSON.stringify({ password })
            });
            if (!u.ok) throw new Error(`Password update failed ${u.status}: ${(await u.text()).slice(0, 200)}`);

            // The old code is used up: give them a fresh one
            return res.status(200).json({ ok: true, code: await saveCode(userId) });
        }

        res.status(400).json({ error: 'Unknown action' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Something went wrong. Try again.' });
    }
};
