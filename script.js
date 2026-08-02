const API_BASE = 'https://morsel-be.onrender.com/api';

let logs = JSON.parse(localStorage.getItem('macroLogs')) || [];
let activities = JSON.parse(localStorage.getItem('macroActivities')) || [];
let goals = JSON.parse(localStorage.getItem('macroGoals')) || { calories: 2000, protein: 150, fats: 70, carbs: 200 };
let chartInstance = null;
let currentView = 'weekly';
let currentUser = JSON.parse(localStorage.getItem('macroUser')) || null;
let authMode = 'guest';

document.getElementById('showRegisterBtn').addEventListener('click', function() {
    document.getElementById('loginSection').style.display = 'none';
    document.getElementById('registerSection').style.display = 'block';
});

document.getElementById('showLoginBtn').addEventListener('click', function() {
    document.getElementById('registerSection').style.display = 'none';
    document.getElementById('loginSection').style.display = 'block';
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
        const response = await fetch(`${API_BASE}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: usernameInput, password: passwordInput })
        });

        const data = await response.json();

        if (!response.ok) {
            messageEl.textContent = data.message || 'Login failed.';
            messageEl.style.color = 'red';
            return;
        }

        messageEl.textContent = 'Login successful!';
        messageEl.style.color = 'green';

        currentUser = { userId: data.userId, username: data.username };
        localStorage.setItem('macroUser', JSON.stringify(currentUser));
        this.reset();
        await syncGuestDataToAccount();
        
        setTimeout(() => {
            enterApp('logged_in');
            messageEl.textContent = '';
        }, 1000);

    } catch (err) {
        messageEl.textContent = 'Server connection error.';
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

    try {
        const response = await fetch(`${API_BASE}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: usernameInput, password: passwordInput })
        });

        const data = await response.json();

        if (!response.ok) {
            messageEl.textContent = data.message || 'Registration failed.';
            messageEl.style.color = 'red';
            return;
        }

        messageEl.textContent = 'Registration successful!';
        messageEl.style.color = 'green';

        currentUser = { userId: data.userId, username: data.username };
        localStorage.setItem('macroUser', JSON.stringify(currentUser));
        this.reset();
        await syncGuestDataToAccount();
        
        setTimeout(() => {
            enterApp('logged_in');
            messageEl.textContent = '';
        }, 1000);

    } catch (err) {
        messageEl.textContent = 'Server connection error.';
        messageEl.style.color = 'red';
    }
});

function logoutUser() {
    currentUser = null;
    localStorage.removeItem('macroUser');
    authMode = 'guest';
    updateAppUI();
    showAuthScreen();
}

async function syncGuestDataToAccount() {
    if (!currentUser) return;
    const guestLogs = JSON.parse(localStorage.getItem('macroLogs')) || [];
    const guestActivities = JSON.parse(localStorage.getItem('macroActivities')) || [];
}

function showAuthScreen() {
    document.getElementById('appSection').style.display = 'none';
    document.getElementById('loginSection').style.display = 'block';
}

function enterApp(mode) {
    authMode = mode;
    document.getElementById('loginSection').style.display = 'none';
    document.getElementById('registerSection').style.display = 'none';
    document.getElementById('appSection').style.display = 'block';
    
    updateAppUI();
    document.getElementById('date').valueAsDate = new Date();
    renderLogs();
    renderActivities();
    updateGoalProgress();
    
    const activeTab = document.querySelector('.tab-btn.active').dataset.tab;
    if(activeTab === 'graphTab' && chartInstance) updateChart();
}

function updateAppUI() {
    const headerBtn = document.getElementById('headerAuthBtn');
    const friendsGuest = document.getElementById('friendsGuestView');
    const friendsAuth = document.getElementById('friendsAuthView');

    if (authMode === 'logged_in') {
        headerBtn.textContent = 'Logout';
        friendsGuest.style.display = 'none';
        friendsAuth.style.display = 'block';
    } else {
        headerBtn.textContent = 'Login / Sign Up';
        friendsGuest.style.display = 'block';
        friendsAuth.style.display = 'none';
    }
}

if (localStorage.getItem('theme') === 'dark') {
    document.body.classList.add('dark-mode');
}

document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    localStorage.setItem('theme', document.body.classList.contains('dark-mode') ? 'dark' : 'light');
    if(chartInstance) updateChart();
});

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        
        e.target.classList.add('active');
        const targetId = e.target.dataset.tab;
        document.getElementById(targetId).classList.add('active');
        
        if (targetId === 'graphTab') {
            updateChart();
        }
    });
});

document.getElementById('goalCalories').value = goals.calories;
document.getElementById('goalProtein').value = goals.protein;
document.getElementById('goalFats').value = goals.fats;
document.getElementById('goalCarbs').value = goals.carbs;

document.getElementById('goalsForm').addEventListener('submit', function(e) {
    e.preventDefault();
    goals = {
        calories: Number(document.getElementById('goalCalories').value),
        protein: Number(document.getElementById('goalProtein').value),
        fats: Number(document.getElementById('goalFats').value),
        carbs: Number(document.getElementById('goalCarbs').value)
    };
    localStorage.setItem('macroGoals', JSON.stringify(goals));
    updateGoalProgress();
});

document.getElementById('logForm').addEventListener('submit', function(e) {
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
    logs.push(entry);
    localStorage.setItem('macroLogs', JSON.stringify(logs));
    this.reset();
    document.getElementById('date').valueAsDate = new Date();
    updateGoalProgress();
    renderLogs();
    
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
});

document.getElementById('activityForm').addEventListener('submit', function(e) {
    e.preventDefault();
    const stepsVal = document.getElementById('steps').value;
    const nameVal = document.getElementById('exerciseName').value;
    const repsVal = document.getElementById('exerciseReps').value;
    const caloriesBurntVal = document.getElementById('caloriesBurnt').value;
    
    const entry = {
        id: Date.now(),
        date: document.getElementById('date').value || new Date().toISOString().split('T')[0],
        steps: stepsVal ? Number(stepsVal) : 0,
        exercise: nameVal,
        reps: repsVal,
        caloriesBurnt: caloriesBurntVal ? Number(caloriesBurntVal) : 0
    };
    activities.push(entry);
    localStorage.setItem('macroActivities', JSON.stringify(activities));
    this.reset();
    renderActivities();
    
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
});

document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        currentView = e.target.dataset.view;
        updateChart();
    });
});

window.deleteLog = function(id) {
    logs = logs.filter(log => log.id !== id);
    localStorage.setItem('macroLogs', JSON.stringify(logs));
    renderLogs();
    updateGoalProgress();
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
};

window.deleteActivity = function(id) {
    activities = activities.filter(act => act.id !== id);
    localStorage.setItem('macroActivities', JSON.stringify(activities));
    renderActivities();
    if(document.querySelector('.tab-btn.active').dataset.tab === 'graphTab') updateChart();
};

function renderLogs() {
    const container = document.getElementById('logHistory');
    container.innerHTML = '';
    const sortedLogs = [...logs].sort((a, b) => b.id - a.id);
    
    if (sortedLogs.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:var(--progress-text); padding: 1rem;">No logs yet.</p>';
        return;
    }

    sortedLogs.forEach(log => {
        const div = document.createElement('div');
        div.className = 'log-item';
        const mealName = log.meal.charAt(0).toUpperCase() + log.meal.slice(1);
        const weightText = log.weight ? ` | ${log.weight}kg` : '';
        
        div.innerHTML = `
            <div class="log-details">
                <span class="log-title">${log.date} - ${mealName}${weightText}</span>
                <span class="log-macros">${log.calories} kcal | P: ${log.protein}g | F: ${log.fats}g | C: ${log.carbs}g</span>
            </div>
            <button class="delete-btn" onclick="deleteLog(${log.id})">Delete</button>
        `;
        container.appendChild(div);
    });
}

function renderActivities() {
    const container = document.getElementById('exerciseList');
    container.innerHTML = '';
    const sortedActivities = [...activities].sort((a, b) => b.id - a.id);
    
    sortedActivities.forEach(act => {
        const div = document.createElement('div');
        div.className = 'log-item';
        
        const stepsText = act.steps > 0 ? `${act.steps} Steps` : '';
        const exText = act.exercise ? `${act.exercise} (${act.reps})` : '';
        const calText = act.caloriesBurnt > 0 ? `${act.caloriesBurnt} kcal burnt` : '';
        
        const details = [stepsText, exText, calText].filter(Boolean).join(' | ');
        
        div.innerHTML = `
            <div class="log-details">
                <span class="log-title">${act.date}</span>
                <span class="log-macros">${details}</span>
            </div>
            <button class="delete-btn" onclick="deleteActivity(${act.id})">Delete</button>
        `;
        container.appendChild(div);
    });
}

function getTodayTotals() {
    const todayStr = new Date().toISOString().split('T')[0];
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
    container.innerHTML = `
        <div class="progress-item">
            <div class="progress-label">Calories</div>
            <div class="progress-value">${today.calories} / ${goals.calories}</div>
        </div>
        <div class="progress-item">
            <div class="progress-label">Protein</div>
            <div class="progress-value">${today.protein} / ${goals.protein}</div>
        </div>
        <div class="progress-item">
            <div class="progress-label">Fats</div>
            <div class="progress-value">${today.fats} / ${goals.fats}</div>
        </div>
        <div class="progress-item">
            <div class="progress-label">Carbs</div>
            <div class="progress-value">${today.carbs} / ${goals.carbs}</div>
        </div>
    `;
}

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
    Chart.defaults.color = isDark ? '#a1a1aa' : '#52525b';

    const datasets = [
        {
            label: 'Steps',
            data: labels.map(l => data[l].steps),
            borderColor: '#f43f5e',
            backgroundColor: '#f43f5e',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y3'
        },
        {
            label: 'Calories (kcal)',
            data: labels.map(l => data[l].calories),
            borderColor: '#10b981',
            backgroundColor: '#10b981',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y1'
        },
        {
            label: 'Weight',
            data: labels.map(l => data[l].weightCount > 0 ? (data[l].weightSum / data[l].weightCount).toFixed(1) : null),
            borderColor: '#8b5cf6',
            backgroundColor: '#8b5cf6',
            borderWidth: 2,
            tension: 0.1,
            spanGaps: true,
            yAxisID: 'y2'
        },
        {
            label: 'Protein (g)',
            data: labels.map(l => data[l].protein),
            borderColor: '#3b82f6',
            backgroundColor: '#3b82f6',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y'
        },
        {
            label: 'Carbs (g)',
            data: labels.map(l => data[l].carbs),
            borderColor: '#f97316',
            backgroundColor: '#f97316',
            borderWidth: 2,
            tension: 0.1,
            yAxisID: 'y'
        },
        {
            label: 'Fats (g)',
            data: labels.map(l => data[l].fats),
            borderColor: '#a1a1aa',
            backgroundColor: '#a1a1aa',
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
                x: { grid: { color: isDark ? '#27272a' : '#e4e4e7' } },
                y: { 
                    type: 'linear', display: true, position: 'left', beginAtZero: true,
                    grid: { color: isDark ? '#27272a' : '#e4e4e7' }, ticks: { precision: 0 },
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
