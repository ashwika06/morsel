// Morsel food assistant: a Vercel serverless function at /api/chat
// Secrets live in Vercel > Settings > Environment Variables, never in this file:
//   GEMINI_API_KEY  - your Google AI Studio key (secret)
//   SUPABASE_URL    - same Project URL as in config.js
//   SUPABASE_KEY    - same publishable key as in config.js
//   GEMINI_MODEL    - optional, defaults to gemini-flash-latest

// If one model is busy (Google returns 503), the next one is tried automatically
const MODELS = [process.env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter(Boolean);

const SYSTEM_PROMPT = `You are Morsel's food assistant, a friendly nutrition helper inside a calorie and macro tracker.
The user describes food they ate or plan to eat, often Indian home food, in any wording.
Estimate calories and macros for each item using typical home-style portions when the amount is not given, and say what portion you assumed.
Use realistic values from standard nutrition data (USDA / IFCT style). Round calories to whole numbers and grams to one decimal.
If the message is not about food or nutrition, reply briefly and return an empty items list.
Keep "reply" short: one or two sentences, no markdown.`;

const RESPONSE_SCHEMA = {
    type: 'OBJECT',
    properties: {
        reply: { type: 'STRING' },
        items: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    name: { type: 'STRING' },
                    portion: { type: 'STRING' },
                    calories: { type: 'NUMBER' },
                    protein: { type: 'NUMBER' },
                    carbs: { type: 'NUMBER' },
                    fats: { type: 'NUMBER' }
                },
                required: ['name', 'portion', 'calories', 'protein', 'carbs', 'fats']
            }
        }
    },
    required: ['reply', 'items']
};

// Light per-user limit so nobody burns through the free Gemini quota
const recent = new Map();
function tooMany(userId) {
    const now = Date.now();
    const list = (recent.get(userId) || []).filter(t => now - t < 60_000);
    list.push(now);
    recent.set(userId, list);
    return list.length > 8;
}

async function getUser(token) {
    const base = new URL(process.env.SUPABASE_URL.trim()).origin;
    const r = await fetch(`${base}/auth/v1/user`, {
        headers: { apikey: process.env.SUPABASE_KEY, Authorization: `Bearer ${token}` }
    });
    return r.ok ? r.json() : null;
}

async function askGemini(message, history) {
    const contents = [
        ...history.slice(-6).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.text).slice(0, 500) }] })),
        { role: 'user', parts: [{ text: message }] }
    ];
    let lastError = 'No model available';
    for (const model of MODELS) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
                contents,
                generationConfig: { responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA, temperature: 0.3 }
            })
        });
        if (r.status === 404) { lastError = `Model ${model} not found`; continue; }
        if (r.status === 503 || r.status === 500) { lastError = `Model ${model} busy (${r.status})`; console.warn(lastError); continue; }
        if (r.status === 429) throw Object.assign(new Error('The free AI limit was hit. Try again in a minute.'), { status: 429 });
        if (!r.ok) throw new Error(`Gemini error ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const data = await r.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) throw new Error('Empty answer from Gemini');
        return JSON.parse(text);
    }
    throw Object.assign(new Error(lastError), { status: 503, userMessage: 'Google\'s free AI is busy right now. Try again in a minute.' });
}

module.exports = async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
    if (!process.env.GEMINI_API_KEY || !process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
        return res.status(500).json({ error: 'The assistant is not set up yet (missing environment variables on Vercel).' });
    }

    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = token && await getUser(token).catch(() => null);
    if (!user?.id) return res.status(401).json({ error: 'Log in to use the food assistant.' });
    if (tooMany(user.id)) return res.status(429).json({ error: 'Slow down a little, try again in a minute.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const message = String(body.message || '').trim().slice(0, 500);
    if (!message) return res.status(400).json({ error: 'Type what you ate.' });
    const history = Array.isArray(body.history) ? body.history : [];

    try {
        const result = await askGemini(message, history);
        const items = (result.items || []).map(i => ({
            name: String(i.name), portion: String(i.portion || ''),
            calories: Math.round(Number(i.calories) || 0),
            protein: Math.round((Number(i.protein) || 0) * 10) / 10,
            carbs: Math.round((Number(i.carbs) || 0) * 10) / 10,
            fats: Math.round((Number(i.fats) || 0) * 10) / 10
        }));
        res.status(200).json({ reply: String(result.reply || ''), items });
    } catch (err) {
        console.error(err);
        res.status(err.status || 500).json({ error: err.userMessage || (err.status ? err.message : 'The assistant had a problem. Try again.') });
    }
};
