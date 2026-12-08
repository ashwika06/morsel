// ---- Supabase connection ----
// The URL and publishable key live in config.js (loaded before this file).
const { SUPABASE_KEY } = window.MORSEL_CONFIG;
// Keep only https://xxxx.supabase.co, in case extra bits like /rest/v1/ got pasted in
const SUPABASE_URL = new URL(window.MORSEL_CONFIG.SUPABASE_URL.trim()).origin;
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Usernames are turned into a private login email behind the scenes,
// so people still sign in with just a username and password.
const usernameToEmail = u => `${u.trim().toLowerCase()}@users.morsel.app`;

// Row mapping between the database and the app's entry shape
const logFromRow = r => ({ id: r.id, date: r.date, meal: r.meal, foodName: r.food_name, weight: r.weight === null ? null : Number(r.weight), calories: Number(r.calories), protein: Number(r.protein), fats: Number(r.fats), carbs: Number(r.carbs) });
const logToRow = e => ({ source: e.source || 'manual', date: e.date, meal: e.meal, food_name: e.foodName || null, weight: e.weight, calories: e.calories, protein: e.protein, fats: e.fats, carbs: e.carbs });
const actFromRow = r => ({ id: r.id, date: r.date, steps: r.steps, exercise: r.exercise || '', reps: r.reps || '', caloriesBurnt: Number(r.calories_burnt) });
const actToRow = e => ({ date: e.date, steps: e.steps, exercise: e.exercise || null, reps: e.reps || null, calories_burnt: e.caloriesBurnt });

let logs = JSON.parse(localStorage.getItem('macroLogs')) || [];
let activities = JSON.parse(localStorage.getItem('macroActivities')) || [];
let goals = JSON.parse(localStorage.getItem('macroGoals')) || { calories: 2000, protein: 150, fats: 70, carbs: 200 };
let chartInstance = null;
let currentView = 'weekly';
let currentUser = null;
localStorage.removeItem('macroUser');
let authMode = 'guest';

document.getElementById('showRegisterBtn').addEventListener('click', function() {
    document.getElementById('loginSection').style.display = 'none';
    document.getElementById('registerSection').style.display = '';
});

document.getElementById('showForgotBtn').addEventListener('click', function() {
    document.getElementById('loginSection').style.display = 'none';
    document.getElementById('forgotSection').style.display = '';
});
document.getElementById('forgotBackBtn').addEventListener('click', function() {
    document.getElementById('forgotSection').style.display = 'none';
    document.getElementById('loginSection').style.display = '';
});

document.getElementById('showLoginBtn').addEventListener('click', function() {
    document.getElementById('registerSection').style.display = 'none';
    document.getElementById('loginSection').style.display = '';
});

document.getElementById('guestBtn').addEventListener('click', () => enterApp('guest'));
document.getElementById('guestBtnReg').addEventListener('click', () => enterApp('guest'));

document.getElementById('friendsLoginBtn').addEventListener('click', showAuthScreen);
document.getElementById('headerAuthBtn').addEventListener('click', function() {
    if (authMode === 'guest') {
        showAuthScreen();
    } else {
        logoutUser();
    }
});

// --- NEW: Password Rule Display Logic ---
const regPassword = document.getElementById('registerPassword');
const passwordRule = document.getElementById('password-rule');

if (regPassword && passwordRule) {
    regPassword.addEventListener('focus', () => {
        passwordRule.style.display = 'block';
    });
    regPassword.addEventListener('blur', () => {
        passwordRule.style.display = 'none';
    });
}
// ----------------------------------------

document.getElementById('loginForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    const usernameInput = document.getElementById('loginUsername').value;
    const passwordInput = document.getElementById('loginPassword').value;
    const messageEl = document.getElementById('loginMessage');
    
    messageEl.textContent = '';
    messageEl.style.color = '';

    try {
        const { data, error } = await db.auth.signInWithPassword({
            email: usernameToEmail(usernameInput),
            password: passwordInput
        });

        if (error) {
            messageEl.textContent = error.message === 'Invalid login credentials' ? 'Invalid username or password.' : error.message;
            messageEl.style.color = 'red';
            return;
        }

        messageEl.textContent = 'Login successful!';
        messageEl.style.color = 'green';
        this.reset();
        await startUserSession(data.user);

        setTimeout(() => {
            enterApp('logged_in');
            messageEl.textContent = '';
        }, 1000);

    } catch (err) {
        messageEl.textContent = 'Could not reach the server. Check your connection.';
        messageEl.style.color = 'red';
    }
});

document.getElementById('registerForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    const usernameInput = document.getElementById('registerUsername').value;
    const passwordInput = document.getElementById('registerPassword').value;
    const messageEl = document.getElementById('registerMessage');

    messageEl.textContent = '';
    messageEl.style.color = '';

    if (!/^[a-zA-Z0-9]{4,}$/.test(usernameInput)) {
        messageEl.textContent = 'Username must be at least 4 characters and contain only letters and numbers';
        messageEl.style.color = 'red';
        return;
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/.test(passwordInput)) {
        messageEl.textContent = 'Password must be at least 8 characters, include an uppercase, a lowercase, a number, and a special character';
        messageEl.style.color = 'red';
        return;
    }

    try {
        const { data, error } = await db.auth.signUp({
            email: usernameToEmail(usernameInput),
            password: passwordInput,
            options: { data: { username: usernameInput.toLowerCase() } }
        });

        if (error || !data.session) {
            const msg = error ? error.message : 'Sign up needs "Confirm email" turned off in Supabase.';
            messageEl.textContent = /already registered|already exists/i.test(msg) ? 'Username already exists' : msg;
            messageEl.style.color = 'red';
            return;
        }

        messageEl.textContent = 'Registration successful!';
        messageEl.style.color = 'green';
        this.reset();
        await startUserSession(data.user);
        showNewRecoveryCode(); // runs in the background, pops up once the code is ready

        setTimeout(() => {
            enterApp('logged_in');
            messageEl.textContent = '';
        }, 1000);

    } catch (err) {
        messageEl.textContent = 'Could not reach the server. Check your connection.';
        messageEl.style.color = 'red';
    }
});

async function logoutUser() {
    await db.auth.signOut();
    currentUser = null;
    authMode = 'guest';
    loadGuestData();
    updateAppUI();
    showAuthScreen();
}

function loadGuestData() {
    logs = JSON.parse(localStorage.getItem('macroLogs')) || [];
    activities = JSON.parse(localStorage.getItem('macroActivities')) || [];
    goals = JSON.parse(localStorage.getItem('macroGoals')) || { calories: 2000, protein: 150, fats: 70, carbs: 200 };
    fillGoalInputs();
}

// Called after login, sign up, or when a saved session is found on page load
async function startUserSession(user) {
    const { data: profile } = await db.from('profiles').select('username').eq('id', user.id).single();
    currentUser = { userId: user.id, username: profile?.username || user.user_metadata?.username || '' };
    await syncGuestDataToAccount();
    await loadUserData();
}

async function loadUserData() {
    const [logRes, actRes, goalRes] = await Promise.all([
        db.from('food_logs').select('*').order('date').order('id'),
        db.from('activities').select('*').order('date').order('id'),
        db.from('goals').select('*').maybeSingle()
    ]);
    if (logRes.error || actRes.error || goalRes.error) {
        console.error(logRes.error || actRes.error || goalRes.error);
        alertSaveError();
    }
    logs = (logRes.data || []).map(logFromRow);
    activities = (actRes.data || []).map(actFromRow);
    if (goalRes.data) {
        goals = { calories: goalRes.data.calories, protein: goalRes.data.protein, fats: goalRes.data.fats, carbs: goalRes.data.carbs };
    }
    fillGoalInputs();
}

// Anything logged as a guest on this device is moved into the account once
async function syncGuestDataToAccount() {
    if (!currentUser) return;
    const guestLogs = JSON.parse(localStorage.getItem('macroLogs')) || [];
    const guestActivities = JSON.parse(localStorage.getItem('macroActivities')) || [];
    if (guestLogs.length) {
        const { error } = await db.from('food_logs').insert(guestLogs.map(logToRow));
        if (!error) localStorage.removeItem('macroLogs');
    }
    if (guestActivities.length) {
        const { error } = await db.from('activities').insert(guestActivities.map(actToRow));
        if (!error) localStorage.removeItem('macroActivities');
    }
}

function alertSaveError() {
    console.warn('Morsel: could not reach the database. Changes may not be saved.');
}

function isCloud() {
    return authMode === 'logged_in' && currentUser !== null;
}

function showAuthScreen() {
    document.getElementById('appSection').style.display = 'none';
    document.getElementById('chatFab').style.display = 'none';
    document.getElementById('assistantSlot').hidden = true;
    document.getElementById('loginSection').style.display = '';
}

function enterApp(mode) {
    authMode = mode;
    document.getElementById('loginSection').style.display = 'none';
    document.getElementById('registerSection').style.display = 'none';
    document.getElementById('forgotSection').style.display = 'none';
    document.getElementById('recoveryNavBtn').style.display = mode === 'logged_in' ? '' : 'none';
    document.getElementById('appSection').style.display = '';
    document.getElementById('chatFab').style.display = document.getElementById('assistantSlot').hidden ? '' : 'none';
    
    updateAppUI();
    document.getElementById('date').value = localDateStr();
    renderLogs();
    renderActivities();
    updateGoalProgress();
    
    const activeTab = document.querySelector('.tab-btn.active').dataset.tab;
    if(activeTab === 'graphTab' && chartInstance) updateChart();
}

function updateAppUI() {
    const friendsGuest = document.getElementById('friendsGuestView');
    const friendsAuth = document.getElementById('friendsAuthView');

    if (authMode === 'logged_in') {
        document.getElementById('headerAuthLabel').textContent = 'Log out';
        friendsGuest.style.display = 'none';
        friendsAuth.style.display = 'block';
    } else {
        document.getElementById('headerAuthLabel').textContent = 'Log in / Sign up';
        friendsGuest.style.display = 'block';
        friendsAuth.style.display = 'none';
    }
    renderGreeting();
}

if (localStorage.getItem('theme') === 'dark') {
    document.body.classList.add('dark-mode');
}

document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    updateThemeLabel();
    localStorage.setItem('theme', document.body.classList.contains('dark-mode') ? 'dark' : 'light');
    if(chartInstance) updateChart();
});

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        
        e.currentTarget.classList.add('active');
        const targetId = e.currentTarget.dataset.tab;
        document.getElementById(targetId).classList.add('active');
        
        document.body.dataset.tab = targetId;
        document.querySelector('.main-col').scrollTop = 0;
        if (window.innerWidth <= 1024) window.scrollTo({ top: 0, behavior: 'smooth' });
        if (targetId === 'graphTab') {
            updateChart();
        }
    });
});

function fillGoalInputs() {
    document.getElementById('goalCalories').value = goals.calories;
    document.getElementById('goalProtein').value = goals.protein;
    document.getElementById('goalFats').value = goals.fats;
    document.getElementById('goalCarbs').value = goals.carbs;
}
fillGoalInputs();

document.getElementById('goalsForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    goals = {
        calories: Number(document.getElementById('goalCalories').value),
        protein: Number(document.getElementById('goalProtein').value),
        fats: Number(document.getElementById('goalFats').value),
        carbs: Number(document.getElementById('goalCarbs').value)
    };
    if (isCloud()) {
        const { error } = await db.from('goals').upsert({ user_id: currentUser.userId, ...goals, updated_at: new Date().toISOString() });
        if (error) { console.error(error); alertSaveError(); }
    } else {
        localStorage.setItem('macroGoals', JSON.stringify(goals));
    }
    updateGoalProgress();
    document.getElementById('goalsBox').open = false;
});

document.getElementById('logForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    const weightVal = document.getElementById('weight').value;
    const entry = {
        id: Date.now(),
        date: document.getElementById('date').value,
        meal: document.getElementById('meal').value,
        weight: weightVal ? Number(weightVal) : null,
        calories: Number(document.getElementById('calories').value),
        protein: Number(document.getElementById('protein').value),
        fats: Number(document.getElementById('fats').value),
        carbs: Number(document.getElementById('carbs').value)
    };
    if (isCloud()) {
        const { data, error } = await db.from('food_logs').insert(logToRow(entry)).select().single();
        if (error) { console.error(error); alertSaveError(); return; }
        logs.push(logFromRow(data));
    } else {
        logs.push(entry);
        localStorage.setItem('macroLogs', JSON.stringify(logs));
    }
    const keptDate = entry.date;
    this.reset();
    document.getElementById('date').value = keptDate;
    updateGoalProgress();
    renderLogs();
    
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
});

document.getElementById('activityForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    const stepsVal = document.getElementById('steps').value;
    const nameVal = document.getElementById('exerciseName').value;
    const repsVal = document.getElementById('exerciseReps').value;
    const caloriesBurntVal = document.getElementById('caloriesBurnt').value;
    
    const entry = {
        id: Date.now(),
        date: document.getElementById('date').value || localDateStr(),
        steps: stepsVal ? Number(stepsVal) : 0,
        exercise: nameVal,
        reps: repsVal,
        caloriesBurnt: caloriesBurntVal ? Number(caloriesBurntVal) : 0
    };
    if (isCloud()) {
        const { data, error } = await db.from('activities').insert(actToRow(entry)).select().single();
        if (error) { console.error(error); alertSaveError(); return; }
        activities.push(actFromRow(data));
    } else {
        activities.push(entry);
        localStorage.setItem('macroActivities', JSON.stringify(activities));
    }
    this.reset();
    renderActivities();
    
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
});

document.querySelectorAll('.chart-view-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.chart-view-btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        currentView = e.currentTarget.dataset.view;
        updateChart();
    });
});

window.deleteLog = async function(id) {
    if (isCloud()) {
        const { error } = await db.from('food_logs').delete().eq('id', id);
        if (error) { console.error(error); alertSaveError(); return; }
    }
    logs = logs.filter(log => log.id !== id);
    if (!isCloud()) localStorage.setItem('macroLogs', JSON.stringify(logs));
    renderLogs();
    updateGoalProgress();
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
};

window.deleteActivity = async function(id) {
    if (isCloud()) {
        const { error } = await db.from('activities').delete().eq('id', id);
        if (error) { console.error(error); alertSaveError(); return; }
    }
    activities = activities.filter(act => act.id !== id);
    if (!isCloud()) localStorage.setItem('macroActivities', JSON.stringify(activities));
    renderActivities();
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
};

const MEAL_ICONS = { breakfast: '🍳', lunch: '🥗', snacks: '🍎', dinner: '🍲' };
const MEAL_ORDER = ['breakfast', 'lunch', 'snacks', 'dinner'];
const MEAL_TIMES = { breakfast: 'Morning', lunch: 'Midday', snacks: 'Afternoon', dinner: 'Evening' };

function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function localDateStr(d = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function renderLogs() {
    const container = document.getElementById('logHistory');
    container.innerHTML = '';
    const sortedLogs = [...logs].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

    if (sortedLogs.length === 0) {
        container.innerHTML = '<p class="empty">No logs yet. Log your first meal to see it here.</p>';
    }

    sortedLogs.forEach(log => {
        const div = document.createElement('div');
        div.className = 'log-item';
        const weightText = log.weight ? ` · ${log.weight} kg` : '';

        div.innerHTML = `
            <span class="log-icon ${escapeHtml(log.meal)}">${MEAL_ICONS[log.meal] || '🍽️'}</span>
            <div class="log-details">
                <span class="log-title">${escapeHtml(capitalize(log.meal))}${log.foodName ? ` · ${escapeHtml(log.foodName)}` : ''}</span>
                <span class="log-macros">${formatDate(log.date)}${weightText} · P ${log.protein}g · F ${log.fats}g · C ${log.carbs}g</span>
            </div>
            <span class="log-pill">${log.calories} kcal</span>
            <button class="delete-btn" title="Delete" onclick="deleteLog(${log.id})">&times;</button>
        `;
        container.appendChild(div);
    });
    renderTimeline();
    renderCalendar();
}

function renderActivities() {
    const container = document.getElementById('exerciseList');
    container.innerHTML = '';
    const sortedActivities = [...activities].sort((a, b) => b.id - a.id);

    sortedActivities.forEach(act => {
        const div = document.createElement('div');
        div.className = 'log-item';

        const stepsText = act.steps > 0 ? `${act.steps} steps` : '';
        const exText = act.exercise ? `${escapeHtml(act.exercise)}${act.reps ? ` (${escapeHtml(act.reps)})` : ''}` : '';
        const details = [formatDate(act.date), stepsText].filter(Boolean).join(' · ');

        div.innerHTML = `
            <span class="log-icon activity">🏃</span>
            <div class="log-details">
                <span class="log-title">${exText || 'Activity'}</span>
                <span class="log-macros">${details}</span>
            </div>
            ${act.caloriesBurnt > 0 ? `<span class="log-pill">−${act.caloriesBurnt} kcal</span>` : ''}
            <button class="delete-btn" title="Delete" onclick="deleteActivity(${act.id})">&times;</button>
        `;
        container.appendChild(div);
    });
}

function getTodayTotals() {
    const todayStr = localDateStr();
    const todayLogs = logs.filter(log => log.date === todayStr);
    return todayLogs.reduce((acc, curr) => {
        acc.calories += curr.calories;
        acc.protein += curr.protein;
        acc.fats += curr.fats;
        acc.carbs += curr.carbs;
        return acc;
    }, { calories: 0, protein: 0, fats: 0, carbs: 0 });
}

function updateGoalProgress() {
    const today = getTodayTotals();
    const container = document.getElementById('goalProgress');
    const pct = (v, g) => g > 0 ? Math.min(100, Math.round((v / g) * 100)) : 0;
    const left = (v, g) => Math.max(0, g - v);

    // Calories per meal for the mini bar chart
    const todayStr = localDateStr();
    const perMeal = MEAL_ORDER.map(m => logs.filter(l => l.date === todayStr && l.meal === m).reduce((a, l) => a + l.calories, 0));
    const maxMeal = Math.max(...perMeal, 1);
    const mealBars = MEAL_ORDER.map((m, i) => `
        <div class="meal-bar">
            ${perMeal[i] > 0 ? `<i style="height:${Math.max(8, Math.round(perMeal[i] / maxMeal * 28))}px" title="${perMeal[i]} kcal"></i>` : '<i class="none"></i>'}
            <span title="${capitalize(m)}">${MEAL_ICONS[m]}</span>
        </div>`).join('');

    const card = (key, title, unit, value, goal, extra = '') => `
        <div class="stat-card ${key} ${value > goal ? 'over' : ''}">
            <span class="deco"></span>
            <p class="stat-title">${title}</p>
            <p class="stat-big">${value}<small>${unit || 'kcal'}</small></p>
            <p class="stat-sub">of ${goal}${unit} · ${value > goal ? `${value - goal}${unit} over` : `${left(value, goal)}${unit} left`}</p>
            ${extra}
            <div class="stat-bar"><i style="width:${pct(value, goal)}%"></i></div>
        </div>`;

    container.innerHTML =
        card('calories', 'Calories', '', today.calories, goals.calories, `<div class="stat-meals">${mealBars}</div>`) +
        card('protein', 'Protein', 'g', today.protein, goals.protein) +
        card('carbs', 'Carbs', 'g', today.carbs, goals.carbs) +
        card('fats', 'Fats', 'g', today.fats, goals.fats);

    document.getElementById('goalsSummary').textContent =
        `${goals.calories} kcal · P${goals.protein} F${goals.fats} C${goals.carbs}`;
    renderGreeting();
}

function renderGreeting() {
    const now = new Date();
    const hour = now.getHours();
    const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const name = (authMode === 'logged_in' && currentUser) ? currentUser.username : '';
    document.getElementById('greetingTitle').textContent = name ? `${part}, ${name}` : part;
    document.getElementById('todayLabel').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

    const t = getTodayTotals();
    const remaining = goals.calories - t.calories;
    const mealsToday = logs.filter(l => l.date === localDateStr()).length;
    let msg;
    if (mealsToday === 0) {
        msg = `Nothing logged yet today. You have ${goals.calories} kcal and ${goals.protein}g of protein to play with.`;
    } else if (remaining >= 0) {
        msg = `You've logged ${mealsToday} meal${mealsToday > 1 ? 's' : ''} today and have ${remaining} kcal left. ${t.protein < goals.protein ? `Still ${goals.protein - t.protein}g of protein to go.` : 'Protein goal smashed.'}`;
    } else {
        msg = `You're ${-remaining} kcal over today's goal across ${mealsToday} meal${mealsToday > 1 ? 's' : ''}. Tomorrow's a fresh start.`;
    }
    document.getElementById('greetingSub').textContent = msg;
}

// ---------- Right column: timeline ----------
function renderTimeline() {
    const container = document.getElementById('timeline');
    const selected = document.getElementById('date').value || localDateStr();
    const isToday = selected === localDateStr();
    document.getElementById('timelineTitle').textContent = isToday ? "Today's timeline" : `Timeline · ${formatDate(selected)}`;

    const dayLogs = logs.filter(l => l.date === selected);
    container.innerHTML = MEAL_ORDER.map(meal => {
        const items = dayLogs.filter(l => l.meal === meal);
        const kcal = items.reduce((a, l) => a + l.calories, 0);
        const p = items.reduce((a, l) => a + l.protein, 0);
        return `
            <div class="tl-row">
                <span class="tl-time">${MEAL_TIMES[meal]}</span>
                <div class="tl-card ${items.length ? '' : 'empty-slot'}">
                    <span class="log-icon ${meal}">${MEAL_ICONS[meal]}</span>
                    <div>
                        <b>${capitalize(meal)}</b>
                        <small>${items.length ? `${kcal} kcal · ${p}g protein` : 'Not logged'}</small>
                    </div>
                </div>
            </div>`;
    }).join('');
}

// ---------- Right column: calendar ----------
let calCursor = new Date();
calCursor.setDate(1);

function renderCalendar() {
    const grid = document.getElementById('calGrid');
    const year = calCursor.getFullYear();
    const month = calCursor.getMonth();
    document.getElementById('calMonth').textContent = calCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

    const loggedDays = new Set(logs.map(l => l.date));
    const todayStr = localDateStr();
    const selected = document.getElementById('date').value;
    const firstDow = (new Date(year, month, 1).getDay() + 6) % 7; // Monday first
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    let html = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => `<span class="cal-dow">${d}</span>`).join('');
    for (let i = 0; i < firstDow; i++) html += '<span></span>';
    for (let d = 1; d <= daysInMonth; d++) {
        const ds = localDateStr(new Date(year, month, d));
        const cls = ['cal-day'];
        if (ds === todayStr) cls.push('today');
        if (ds === selected && ds !== todayStr) cls.push('selected');
        if (loggedDays.has(ds)) cls.push('has-log');
        if (ds > todayStr) cls.push('muted');
        html += `<button type="button" class="${cls.join(' ')}" data-date="${ds}">${d}</button>`;
    }
    grid.innerHTML = html;
}

document.getElementById('calGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('.cal-day');
    if (!btn) return;
    document.getElementById('date').value = btn.dataset.date;
    renderCalendar();
    renderTimeline();
});
document.getElementById('date').addEventListener('change', () => {
    renderCalendar();
    renderTimeline();
});
document.getElementById('calPrev').addEventListener('click', () => { calCursor.setMonth(calCursor.getMonth() - 1); renderCalendar(); });
document.getElementById('calNext').addEventListener('click', () => { calCursor.setMonth(calCursor.getMonth() + 1); renderCalendar(); });

function updateThemeLabel() {
    const dark = document.body.classList.contains('dark-mode');
    document.getElementById('themeLabel').textContent = dark ? 'Light mode' : 'Dark mode';
}
updateThemeLabel();

function aggregateData() {
    const aggregated = {};
    const today = new Date();

    logs.forEach(log => {
        const logDate = new Date(log.date);
        let key;
        if (currentView === 'weekly') {
            const diffDays = Math.ceil(Math.abs(today - logDate) / (1000 * 60 * 60 * 24));
            if (diffDays <= 7) key = log.date;
        } else if (currentView === 'monthly') {
            if (logDate.getMonth() === today.getMonth() && logDate.getFullYear() === today.getFullYear()) key = log.date;
        } else if (currentView === 'yearly') {
            if (logDate.getFullYear() === today.getFullYear()) key = logDate.toLocaleString('default', { month: 'short' });
        }

        if (key) {
            if (!aggregated[key]) aggregated[key] = { calories: 0, protein: 0, fats: 0, carbs: 0, weightSum: 0, weightCount: 0, steps: 0 };
            aggregated[key].calories += log.calories;
            aggregated[key].protein += log.protein;
            aggregated[key].fats += log.fats;
            aggregated[key].carbs += log.carbs;
            if (log.weight) {
                aggregated[key].weightSum += log.weight;
                aggregated[key].weightCount += 1;
            }
        }
    });

    activities.forEach(act => {
        const actDate = new Date(act.date);
        let key;
        if (currentView === 'weekly') {
            const diffDays = Math.ceil(Math.abs(today - actDate) / (1000 * 60 * 60 * 24));
            if (diffDays <= 7) key = act.date;
        } else if (currentView === 'monthly') {
            if (actDate.getMonth() === today.getMonth() && actDate.getFullYear() === today.getFullYear()) key = act.date;
        } else if (currentView === 'yearly') {
            if (actDate.getFullYear() === today.getFullYear()) key = actDate.toLocaleString('default', { month: 'short' });
        }

        if (key) {
            if (!aggregated[key]) aggregated[key] = { calories: 0, protein: 0, fats: 0, carbs: 0, weightSum: 0, weightCount: 0, steps: 0 };
            aggregated[key].steps += act.steps;
        }
    });

    return aggregated;
}

function updateChart() {
    const data = aggregateData();
    const ObjectKeys = Object.keys(data);
    let labels = [];
    
    if (currentView === 'yearly') {
        const monthOrder = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        labels = ObjectKeys.sort((a, b) => monthOrder.indexOf(a) - monthOrder.indexOf(b));
    } else {
        labels = ObjectKeys.sort((a, b) => new Date(a) - new Date(b));
    }

    const isDark = document.body.classList.contains('dark-mode');
    Chart.defaults.color = isDark ? '#a9a59b' : '#5b5850';
    Chart.defaults.font.family = '"DM Sans", system-ui, sans-serif';

    const datasets = [
        {
            label: 'Steps',
            data: labels.map(l => data[l].steps),
            borderColor: '#e58fbf',
            backgroundColor: '#e58fbf',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y3'
        },
        {
            label: 'Calories (kcal)',
            data: labels.map(l => data[l].calories),
            borderColor: '#e2b93a',
            backgroundColor: '#e2b93a',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y1'
        },
        {
            label: 'Weight',
            data: labels.map(l => data[l].weightCount > 0 ? (data[l].weightSum / data[l].weightCount).toFixed(1) : null),
            borderColor: isDark ? '#f4efe4' : '#141414',
            backgroundColor: isDark ? '#f4efe4' : '#141414',
            borderWidth: 2,
            tension: 0.1,
            spanGaps: true,
            yAxisID: 'y2'
        },
        {
            label: 'Protein (g)',
            data: labels.map(l => data[l].protein),
            borderColor: '#d9485f',
            backgroundColor: '#d9485f',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y'
        },
        {
            label: 'Carbs (g)',
            data: labels.map(l => data[l].carbs),
            borderColor: '#7d8f48',
            backgroundColor: '#7d8f48',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y'
        },
        {
            label: 'Fats (g)',
            data: labels.map(l => data[l].fats),
            borderColor: '#8ea6d8',
            backgroundColor: '#8ea6d8',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y'
        }
    ];

    const ctx = document.getElementById('macroChart').getContext('2d');

    if (chartInstance) {
        chartInstance.destroy();
    }

    chartInstance = new Chart(ctx, {
        type: 'line',
        data: { labels: labels, datasets: datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
                x: { grid: { color: isDark ? '#34333a' : '#ece4d3' } },
                y: { 
                    type: 'linear', display: true, position: 'left', beginAtZero: true,
                    grid: { color: isDark ? '#34333a' : '#ece4d3' }, ticks: { precision: 0 },
                    title: { display: true, text: 'Macros (g)' }
                },
                y1: {
                    type: 'linear', display: true, position: 'right', beginAtZero: true,
                    grid: { drawOnChartArea: false }, ticks: { precision: 0 },
                    title: { display: true, text: 'Calories' }
                },
                y2: {
                    type: 'linear', display: false, position: 'right',
                    grid: { drawOnChartArea: false }, title: { display: true, text: 'Weight' }
                },
                y3: {
                    type: 'linear', display: false, position: 'right', beginAtZero: true,
                    grid: { drawOnChartArea: false }, title: { display: true, text: 'Steps' }
                }
            },
            elements: { point: { radius: 3, hoverRadius: 6 } }
        }
    });
}

// If the user logged in before, Supabase remembers them: skip the login screen
(async () => {
    const { data: { session } } = await db.auth.getSession();
    if (session) {
        await startUserSession(session.user);
        enterApp('logged_in');
    }
})();

// ---------- Food assistant ----------
const chatHistory = [];
const chatBox = document.getElementById('chatMessages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');

function guessMeal() {
    const h = new Date().getHours();
    if (h < 11) return 'breakfast';
    if (h < 16) return 'lunch';
    if (h < 19) return 'snacks';
    return 'dinner';
}

function addBubble(text, who) {
    const p = document.createElement('p');
    p.className = `chat-bubble ${who}`;
    p.textContent = text;
    chatBox.appendChild(p);
    chatBox.scrollTop = chatBox.scrollHeight;
    return p;
}

function addResultCard(items) {
    const total = items.reduce((t, i) => ({
        calories: t.calories + i.calories, protein: t.protein + i.protein,
        carbs: t.carbs + i.carbs, fats: t.fats + i.fats
    }), { calories: 0, protein: 0, carbs: 0, fats: 0 });
    const r1 = n => Math.round(n * 10) / 10;

    const card = document.createElement('div');
    card.className = 'chat-result';
    card.innerHTML = `
        <ul>${items.map(i => `
            <li><span>${escapeHtml(i.name)}<small>${escapeHtml(i.portion)}</small></span><span>${i.calories} kcal</span></li>`).join('')}
        </ul>
        <div class="chat-total">Total ${Math.round(total.calories)} kcal · P ${r1(total.protein)}g · C ${r1(total.carbs)}g · F ${r1(total.fats)}g</div>
        <div class="chat-log-row">
            <select aria-label="Meal">${MEAL_ORDER.map(m => `<option value="${m}" ${m === guessMeal() ? 'selected' : ''}>${capitalize(m)}</option>`).join('')}</select>
            <button type="button">Log it</button>
        </div>`;
    const btn = card.querySelector('button');
    btn.addEventListener('click', async () => {
        btn.disabled = true;
        const entry = {
            id: Date.now(),
            date: document.getElementById('date').value || localDateStr(),
            meal: card.querySelector('select').value,
            foodName: items.map(i => i.name).join(', ').slice(0, 200),
            weight: null,
            calories: Math.round(total.calories),
            protein: r1(total.protein), fats: r1(total.fats), carbs: r1(total.carbs),
            source: 'chatbot'
        };
        if (isCloud()) {
            const { data, error } = await db.from('food_logs').insert(logToRow(entry)).select().single();
            if (error) { console.error(error); btn.disabled = false; btn.textContent = 'Try again'; return; }
            logs.push(logFromRow(data));
        } else {
            logs.push(entry);
            localStorage.setItem('macroLogs', JSON.stringify(logs));
        }
        btn.textContent = 'Logged ✓';
        renderLogs();
        updateGoalProgress();
        if (document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
    });
    chatBox.appendChild(card);
    chatBox.scrollTop = chatBox.scrollHeight;
}

chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = chatInput.value.trim();
    if (!message) return;

    const { data: { session } } = await db.auth.getSession();
    if (!session) {
        addBubble('Log in or sign up to use the food assistant. It keeps the free AI quota safe.', 'bot error');
        return;
    }

    addBubble(message, 'user');
    chatInput.value = '';
    chatInput.disabled = true;
    chatForm.querySelector('button').disabled = true;
    const typing = addBubble('Thinking…', 'bot chat-typing');

    try {
        const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ message, history: chatHistory.slice(-6) })
        });
        const data = await res.json().catch(() => ({ error: 'The assistant is not reachable right now.' }));
        typing.remove();
        if (!res.ok) { addBubble(data.error || 'Something went wrong.', 'bot error'); return; }
        if (data.reply) addBubble(data.reply, 'bot');
        if (data.items && data.items.length) addResultCard(data.items);
        chatHistory.push({ role: 'user', text: message }, { role: 'assistant', text: data.reply || '' });
    } catch (err) {
        typing.remove();
        addBubble('Could not reach the assistant. Check your connection.', 'bot error');
    } finally {
        chatInput.disabled = false;
        chatForm.querySelector('button').disabled = false;
        chatInput.focus();
    }
});

// Chat opens and closes as a floating panel
const chatPanel = document.getElementById('assistantSlot');
const chatFab = document.getElementById('chatFab');
function setChatOpen(open) {
    chatPanel.hidden = !open;
    chatFab.style.display = open ? 'none' : '';
    if (open) { chatInput.focus(); chatBox.scrollTop = chatBox.scrollHeight; }
}
chatFab.addEventListener('click', () => setChatOpen(true));
document.getElementById('chatClose').addEventListener('click', () => setChatOpen(false));
document.getElementById('assistantNavBtn').addEventListener('click', () => setChatOpen(chatPanel.hidden));
document.getElementById('homeAskBtn').addEventListener('click', () => setChatOpen(true));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !chatPanel.hidden) setChatOpen(false); });

// Buttons like "+ Log a meal" jump to another page
function goTab(id) { document.querySelector(`.tab-btn[data-tab="${id}"]`).click(); }
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => goTab(b.dataset.go)));
document.body.dataset.tab = 'homeTab';

// ---------- Recovery codes (forgot password) ----------
function openCodeModal(code) {
    document.getElementById('codeModalValue').textContent = code;
    document.getElementById('codeModal').hidden = false;
}
document.getElementById('codeDoneBtn').addEventListener('click', () => {
    document.getElementById('codeModal').hidden = true;
});
document.getElementById('codeCopyBtn').addEventListener('click', async (e) => {
    try {
        await navigator.clipboard.writeText(document.getElementById('codeModalValue').textContent);
        e.currentTarget.textContent = 'Copied ✓';
    } catch { e.currentTarget.textContent = 'Select and copy it'; }
});

async function showNewRecoveryCode() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) return false;
    try {
        const res = await fetch('/api/recovery', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ action: 'create' })
        });
        const data = await res.json();
        if (!res.ok || !data.code) throw new Error(data.error || 'No code');
        document.getElementById('codeCopyBtn').textContent = 'Copy';
        openCodeModal(data.code);
        return true;
    } catch (err) {
        console.warn('Recovery code not created:', err.message);
        return false;
    }
}

document.getElementById('recoveryNavBtn').addEventListener('click', async () => {
    if (!confirmNewCode()) return;
    const ok = await showNewRecoveryCode();
    if (!ok) addToast('Could not make a recovery code right now. Try again later.');
});
function confirmNewCode() {
    return window.confirm('Make a new recovery code? Your old code will stop working.');
}
function addToast(text) { console.warn(text); window.alert(text); }

document.getElementById('forgotForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    const messageEl = document.getElementById('forgotMessage');
    const btn = this.querySelector('button[type="submit"]');
    messageEl.textContent = '';
    btn.disabled = true;
    try {
        const res = await fetch('/api/recovery', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'reset',
                username: document.getElementById('forgotUsername').value,
                code: document.getElementById('forgotCode').value,
                password: document.getElementById('forgotPassword').value
            })
        });
        const data = await res.json().catch(() => ({ error: 'Password reset is not reachable right now.' }));
        if (!res.ok) {
            messageEl.textContent = data.error || 'Reset failed.';
            messageEl.style.color = 'red';
            return;
        }
        this.reset();
        messageEl.textContent = 'Password changed! Log in with your new password.';
        messageEl.style.color = 'green';
        document.getElementById('codeCopyBtn').textContent = 'Copy';
        document.getElementById('codeModalTitle').textContent = 'Your old code is used up. Save this new one';
        openCodeModal(data.code);
        document.getElementById('codeDoneBtn').onclick = () => {
            document.getElementById('codeModalTitle').textContent = 'Save your recovery code';
            document.getElementById('forgotSection').style.display = 'none';
            document.getElementById('loginSection').style.display = '';
            document.getElementById('codeDoneBtn').onclick = null;
        };
    } catch (err) {
        messageEl.textContent = 'Could not reach the server. Check your connection.';
        messageEl.style.color = 'red';
    } finally {
        btn.disabled = false;
    }
});
