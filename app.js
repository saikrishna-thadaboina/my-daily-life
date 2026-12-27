
"use strict";

/* =========================================
   MY DAILY LIFE — Application Engine
   Storage: IndexedDB + LocalStorage
   ========================================= */

const DB_NAME = "MyDailyLifeDB";
const DB_VERSION = 1;

const STORES = [
  "habits", "habitLogs", "diary", "tasks",
  "routine", "study", "goals"
];

let db;
let studyInterval = null;
let diarySaveTimer = null;

const $ = id => document.getElementById(id);

const today = () => new Date().toLocaleDateString("en-CA");

const makeId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

const dateOffset = days => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA");
};

const formatDate = value => {
  if (!value) return "";
  return new Date(value + "T12:00:00").toLocaleDateString(
    undefined, { day: "numeric", month: "short", year: "numeric" }
  );
};

const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;",
  '"': "&quot;", "'": "&#039;"
})[c]);

const minutesText = minutes => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
};

const showToast = (message, type = "success") => {
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "error" : ""}`;
  toast.textContent = message;
  $("toastContainer").appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
};

/* ---------- IndexedDB ---------- */

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = event => {
      const database = event.target.result;

      STORES.forEach(name => {
        if (!database.objectStoreNames.contains(name)) {
          database.createObjectStore(name, { keyPath: "id" });
        }
      });
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getAll(store) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readonly")
      .objectStore(store).getAll();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getRecord(store, id) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readonly")
      .objectStore(store).get(id);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function saveRecord(store, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function deleteRecord(store, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

function clearStore(store) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/* ---------- Preferences ---------- */

function getSettings() {
  try {
    return JSON.parse(localStorage.getItem("mdlSettings")) || {};
  } catch {
    return {};
  }
}

function savePreferences(settings) {
  localStorage.setItem(
    "mdlSettings",
    JSON.stringify({ ...getSettings(), ...settings })
  );
}

function applyTheme(theme) {
  document.documentElement.dataset.theme =
    theme === "dark" ? "dark" : "light";

  $("themeSelect").value = theme;
  $("themeToggle").textContent = theme === "dark" ? "☀" : "◐";
}

function loadSettings() {
  const s = getSettings();

  applyTheme(s.theme || "light");

  $("userName").value = s.userName || "";
  $("weekStart").value = String(s.weekStart ?? 1);
  $("studyGoalMinutes").value = s.studyGoalMinutes || 180;

  const name = s.userName || "there";
  $("greeting").textContent =
    `${new Date().getHours() < 12 ? "GOOD MORNING" :
      new Date().getHours() < 17 ? "GOOD AFTERNOON" :
      "GOOD EVENING"}, ${name.toUpperCase()}`;
}

/* ---------- Navigation ---------- */

function showView(name) {
  const view = $(`view-${name}`);
  if (!view) return;

  document.querySelectorAll(".view")
    .forEach(el => el.classList.remove("active"));

  view.classList.add("active");

  document.querySelectorAll("[data-view]")
    .forEach(el => el.classList.toggle(
      "active", el.dataset.view === name
    ));

  window.scrollTo({ top: 0, behavior: "smooth" });

  renderCurrentView(name);
}

function renderCurrentView(name) {
  const renderers = {
    dashboard: renderDashboard,
    habits: renderHabits,
    diary: renderDiary,
    todos: renderTasks,
    routine: renderRoutine,
    study: renderStudy,
    goals: renderGoals,
    analytics: renderAnalytics,
    backup: () => {},
    settings: () => {}
  };

  renderers[name]?.();
}

/* ---------- Dashboard ---------- */

function updateHeader() {
  const now = new Date();

  $("headerDate").textContent = now.toLocaleDateString(
    undefined, { weekday: "short", day: "numeric", month: "short" }
  );

  $("dashboardDate").textContent = now.toLocaleDateString(
    undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }
  );
}

async function renderDashboard() {
  const [habits, logs, tasks, study] = await Promise.all([
    getAll("habits"), getAll("habitLogs"),
    getAll("tasks"), getAll("study")
  ]);

  const activeHabits = habits.filter(h => isScheduled(h, today()));
  const completedHabits = activeHabits.filter(h =>
    logs.some(l => l.habitId === h.id && l.date === today() && l.done)
  );

  const habitPercent = activeHabits.length
    ? Math.round(completedHabits.length / activeHabits.length * 100) : 0;

  const pending = tasks.filter(t => !t.completed);
  const todayMinutes = study
    .filter(s => s.date === today())
    .reduce((sum, s) => sum + s.duration, 0);

  const taskPercent = tasks.length
    ? Math.round(tasks.filter(t => t.completed).length / tasks.length * 100) : 0;

  $("dashHabitPercent").textContent = `${habitPercent}%`;
  $("dashHabitBar").style.width = `${habitPercent}%`;
  $("dashPendingTasks").textContent = pending.length;
  $("dashStudyHours").textContent = minutesText(todayMinutes);

  const overall = Math.round(
    (habitPercent + taskPercent) / 2
  );

  $("dashProgress").textContent = `${overall}%`;

  $("dashHabits").className = "compact-list";
  $("dashHabits").innerHTML = activeHabits.length
    ? activeHabits.map(h => {
      const done = logs.some(l =>
        l.habitId === h.id && l.date === today() && l.done
      );

      return `<div class="habit-item ${done ? "completed" : ""}">
        <input type="checkbox" data-habit-check="${escapeHTML(h.id)}"
          ${done ? "checked" : ""} aria-label="Complete ${escapeHTML(h.name)}">
        <div class="list-item-content"><strong>${escapeHTML(h.name)}</strong></div>
      </div>`;
    }).join("")
    : `<div class="empty-state">Add your first habit to get started.</div>`;

  $("dashTasks").className = "compact-list";
  $("dashTasks").innerHTML = pending.length
    ? pending.slice(0, 5).map(t => `
      <div class="task-item">
        <div class="list-item-content">
          <strong>${escapeHTML(t.title)}</strong>
          <small>${escapeHTML(t.category)} · ${escapeHTML(t.priority)}</small>
        </div>
        <span class="priority priority-${t.priority.toLowerCase()}">
          ${escapeHTML(t.priority)}
        </span>
      </div>`).join("")
    : `<div class="empty-state">You're all caught up!</div>`;

  $("dailySummary").textContent =
    `You've completed ${completedHabits.length} of ${activeHabits.length} habits, ` +
    `have ${pending.length} pending tasks and studied for ${minutesText(todayMinutes)} today.`;

  $("dailyQuote").textContent = [
    "Small progress is still progress.",
    "Discipline creates the freedom to achieve.",
    "Your future is created by what you do today.",
    "One focused hour is better than a distracted day."
  ][new Date().getDate() % 4];

  $("dailyQuote").nextElementSibling.textContent = "— Daily reminder";
}

/* ---------- Habit Tracker ---------- */

function isScheduled(habit, date) {
  const day = new Date(date + "T12:00:00").getDay();

  if (habit.schedule === "weekdays") return day >= 1 && day <= 5;
  if (habit.schedule === "weekends") return day === 0 || day === 6;

  return true;
}

async function habitStreak(habitId, logs) {
  let streak = 0;
  let date = today();

  while (true) {
    const done = logs.some(l =>
      l.habitId === habitId && l.date === date && l.done
    );

    if (!done) break;

    streak++;
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() - 1);
    date = d.toLocaleDateString("en-CA");
  }

  return streak;
}

async function renderHabits() {
  const [habits, logs] = await Promise.all([
    getAll("habits"), getAll("habitLogs")
  ]);

  const selectedDate = $("habitDate").value || today();
  $("habitDateLabel").textContent = formatDate(selectedDate);

  const scheduled = habits.filter(h => isScheduled(h, selectedDate));

  const doneCount = scheduled.filter(h =>
    logs.some(l => l.habitId === h.id &&
      l.date === selectedDate && l.done)
  ).length;

  $("habitTodayPercent").textContent = scheduled.length
    ? `${Math.round(doneCount / scheduled.length * 100)}%` : "0%";

  $("habitCompletedCount").textContent =
    `${doneCount} / ${scheduled.length}`;

  const streaks = await Promise.all(
    habits.map(h => habitStreak(h.id, logs))
  );

  $("habitBestStreak").textContent =
    `${Math.max(0, ...streaks)} days`;

  $("habitList").innerHTML = scheduled.length
    ? scheduled.map(h => {
      const done = logs.some(l =>
        l.habitId === h.id && l.date === selectedDate && l.done
      );

      const streak = streaks[habits.indexOf(h)];

      return `<div class="habit-item ${done ? "completed" : ""}">
        <input type="checkbox" data-habit-check="${escapeHTML(h.id)}"
          ${done ? "checked" : ""} aria-label="Mark ${escapeHTML(h.name)} complete">
        <div class="list-item-content">
          <strong>${escapeHTML(h.name)}</strong>
          <small>${escapeHTML(h.schedule)} · ${streak} day streak</small>
        </div>
        <div class="item-actions">
          <button data-edit-habit="${escapeHTML(h.id)}" type="button">Edit</button>
          <button data-delete-habit="${escapeHTML(h.id)}" type="button">×</button>
        </div>
      </div>`;
    }).join("")
    : `<div class="empty-state">No habits scheduled for this day. Add a habit to begin.</div>`;

  renderBarChart(
    "habitWeeklyChart",
    Array.from({ length: 7 }, (_, i) => {
      const date = dateOffset(i - 6);
      const dayHabits = habits.filter(h => isScheduled(h, date));
      const completed = dayHabits.filter(h => logs.some(l =>
        l.habitId === h.id && l.date === date && l.done
      )).length;

      return {
        label: new Date(date + "T12:00:00").toLocaleDateString(
          undefined, { weekday: "short" }
        ),
        value: dayHabits.length
          ? completed / dayHabits.length * 100 : 0
      };
    })
  );
}

async function toggleHabit(habitId) {
  const date = $("habitDate").value || today();
  const existing = (await getAll("habitLogs")).find(l =>
    l.habitId === habitId && l.date === date
  );

  if (existing) {
    await deleteRecord("habitLogs", existing.id);
  } else {
    await saveRecord("habitLogs", {
      id: makeId(), habitId, date, done: true
    });
  }

  renderHabits();
  renderDashboard();
}

function openHabitForm(habit = null) {
  $("habitForm").reset();
  $("habitId").value = habit?.id || "";
  $("habitName").value = habit?.name || "";
  $("habitSchedule").value = habit?.schedule || "daily";
  $("habitFormTitle").textContent = habit ? "Edit habit" : "Add a habit";
  $("habitFormWrap").hidden = false;
  $("habitName").focus();
}

/* ---------- Diary ---------- */

function resetDiaryForm() {
  $("diaryForm").reset();
  $("diaryId").value = "";
  $("diaryDate").value = today();
  $("diaryEditorTitle").textContent = "Today's journal";
  $("diarySaveStatus").textContent = "Your writing is saved on this device.";
}

async function renderDiary() {
  const entries = await getAll("diary");
  const query = $("diarySearch").value.toLowerCase();

  const filtered = entries
    .filter(e => `${e.title} ${e.content} ${e.tags.join(" ")}`.toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date));

  $("diaryEntries").innerHTML = filtered.length
    ? filtered.map(e => `
      <div class="diary-item">
        <div class="diary-mood">${escapeHTML(e.mood.split(" ")[0])}</div>
        <div class="list-item-content">
          <strong>${escapeHTML(e.title || "Untitled entry")}</strong>
          <small>${formatDate(e.date)} · ${escapeHTML(e.mood)}</small>
          <p>${escapeHTML(e.content.slice(0, 100))}${e.content.length > 100 ? "…" : ""}</p>
          <small>${e.tags.map(escapeHTML).join(" · ")}</small>
        </div>
        <div class="item-actions">
          <button data-edit-diary="${escapeHTML(e.id)}" type="button">Edit</button>
          <button data-delete-diary="${escapeHTML(e.id)}" type="button">×</button>
        </div>
      </div>`).join("")
    : `<div class="empty-state">No journal entries found.</div>`;
}

async function saveDiary() {
  const content = $("diaryContent").value.trim();

  if (!content) return;

  const record = {
    id: $("diaryId").value || makeId(),
    date: $("diaryDate").value,
    mood: $("diaryMood").value,
    title: $("diaryTitle").value.trim(),
    content,
    tags: $("diaryTags").value.split(",")
      .map(t => t.trim()).filter(Boolean),
    updatedAt: new Date().toISOString()
  };

  const old = await getRecord("diary", record.id);

  if (old) record.createdAt = old.createdAt;
  else record.createdAt = record.updatedAt;

  await saveRecord("diary", record);

  $("diaryId").value = record.id;
  $("diarySaveStatus").textContent = "Saved just now.";
  $("diaryEditorTitle").textContent = record.title || "Journal entry";

  renderDiary();
}

function scheduleDiaryAutosave() {
  clearTimeout(diarySaveTimer);

  $("diarySaveStatus").textContent = "Saving...";

  diarySaveTimer = setTimeout(async () => {
    if ($("diaryContent").value.trim()) {
      try {
        await saveDiary();
      } catch {
        showToast("Could not save diary entry.", "error");
      }
    }
  }, 1000);
}

/* ---------- To-do List ---------- */

async function renderTasks() {
  const all = await getAll("tasks");

  $("taskTotal").textContent = all.length;
  $("taskCompleted").textContent = all.filter(t => t.completed).length;
  $("taskPending").textContent = all.filter(t => !t.completed).length;

  const filter = $("taskFilter").value;
  const category = $("taskCategoryFilter").value;
  const sort = $("taskSort").value;

  let tasks = all.filter(t => {
    const overdue = !t.completed && t.due && t.due < today();

    if (filter === "pending" && t.completed) return false;
    if (filter === "completed" && !t.completed) return false;
    if (filter === "overdue" && !overdue) return false;
    if (category !== "all" && t.category !== category) return false;

    return true;
  });

  tasks.sort((a, b) => {
    if (sort === "priority") {
      const rank = { High: 0, Medium: 1, Low: 2 };
      return rank[a.priority] - rank[b.priority];
    }

    if (sort === "newest") return b.createdAt.localeCompare(a.createdAt);

    return (a.due || "9999").localeCompare(b.due || "9999");
  });

  $("taskList").innerHTML = tasks.length
    ? tasks.map(t => {
      const overdue = !t.completed && t.due && t.due < today();

      return `<div class="task-item ${t.completed ? "completed" : ""}">
        <input type="checkbox" data-task-check="${escapeHTML(t.id)}"
          ${t.completed ? "checked" : ""} aria-label="Complete ${escapeHTML(t.title)}">
        <div class="list-item-content">
          <strong>${escapeHTML(t.title)}</strong>
          <small>${escapeHTML(t.category)} · ${t.due ? formatDate(t.due) : "No due date"}
          ${overdue ? '<span class="overdue-label"> · Overdue</span>' : ""}</small>
        </div>
        <span class="priority priority-${t.priority.toLowerCase()}">${escapeHTML(t.priority)}</span>
        <div class="item-actions">
          <button data-edit-task="${escapeHTML(t.id)}" type="button">Edit</button>
          <button data-delete-task="${escapeHTML(t.id)}" type="button">×</button>
        </div>
      </div>`;
    }).join("")
    : `<div class="empty-state">No tasks match this filter.</div>`;
}

function openTaskForm(task = null) {
  $("taskForm").reset();
  $("taskId").value = task?.id || "";
  $("taskTitle").value = task?.title || "";
  $("taskDue").value = task?.due || "";
  $("taskPriority").value = task?.priority || "Medium";
  $("taskCategory").value = task?.category || "Personal";
  $("taskFormTitle").textContent = task ? "Edit task" : "Add a task";
  $("taskFormWrap").hidden = false;
  $("taskTitle").focus();
}

/* ---------- Daily Routine ---------- */

async function renderRoutine() {
  const [items, logs] = await Promise.all([
    getAll("routine"), getAll("habitLogs")
  ]);

  const doneIds = logs.filter(l =>
    l.type === "routine" && l.date === today() && l.done
  ).map(l => l.habitId);

  items.sort((a, b) => a.start.localeCompare(b.start));

  const done = items.filter(i => doneIds.includes(i.id)).length;
  const percent = items.length ? Math.round(done / items.length * 100) : 0;

  $("routineProgress").textContent = `${percent}%`;
  $("routineProgressBar").style.width = `${percent}%`;

  $("routineList").innerHTML = items.length
    ? items.map(item => `
      <div class="routine-item">
        <input type="checkbox" data-routine-check="${escapeHTML(item.id)}"
          ${doneIds.includes(item.id) ? "checked" : ""}>
        <div class="routine-time">${escapeHTML(item.start)} – ${escapeHTML(item.end)}</div>
        <div class="list-item-content"><strong>${escapeHTML(item.title)}</strong></div>
        <div class="item-actions">
          <button data-edit-routine="${escapeHTML(item.id)}" type="button">Edit</button>
          <button data-delete-routine="${escapeHTML(item.id)}" type="button">×</button>
        </div>
      </div>`).join("")
    : `<div class="empty-state">Create your first daily activity.</div>`;
}

async function toggleRoutine(id) {
  const logs = await getAll("habitLogs");
  const existing = logs.find(l =>
    l.type === "routine" && l.habitId === id && l.date === today()
  );

  if (existing) {
    await deleteRecord("habitLogs", existing.id);
  } else {
    await saveRecord("habitLogs", {
      id: makeId(), type: "routine",
      habitId: id, date: today(), done: true
    });
  }

  renderRoutine();
}

/* ---------- Study Tracker ---------- */

function getActiveStudy() {
  try {
    return JSON.parse(localStorage.getItem("mdlActiveStudy"));
  } catch {
    return null;
  }
}

function saveActiveStudy(record) {
  localStorage.setItem("mdlActiveStudy", JSON.stringify(record));
}

function formatTimer(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds % 3600 / 60);
  const s = seconds % 60;

  return [h, m, s].map(v => String(v).padStart(2, "0")).join(":");
}

function updateTimer() {
  const active = getActiveStudy();

  if (!active) return;

  const seconds = Math.max(
    0, Math.floor((Date.now() - active.startedAt) / 1000)
  );

  $("studyTimer").textContent = formatTimer(seconds);
}

function setStudyControls(running) {
  $("startStudyButton").disabled = running;
  $("stopStudyButton").disabled = !running;
  $("studySubject").disabled = running;
}

async function startStudy() {
  const subject = $("studySubject").value.trim();

  if (!subject) {
    showToast("Enter a subject before starting.", "error");
    $("studySubject").focus();
    return;
  }

  if (getActiveStudy()) return;

  saveActiveStudy({
    subject,
    startedAt: Date.now()
  });

  setStudyControls(true);
  $("studyTimerStatus").textContent = `Studying: ${subject}`;

  updateTimer();
  studyInterval = setInterval(updateTimer, 1000);
}

async function stopStudy() {
  const active = getActiveStudy();

  if (!active) return;

  const endedAt = Date.now();
  const duration = Math.max(
    1, Math.round((endedAt - active.startedAt) / 60000)
  );

  if (!confirm(`Save ${minutesText(duration)} of study time for ${active.subject}?`)) {
    return;
  }

  await saveRecord("study", {
    id: makeId(),
    subject: active.subject,
    startedAt: active.startedAt,
    endedAt,
    duration,
    date: new Date(active.startedAt).toLocaleDateString("en-CA")
  });

  localStorage.removeItem("mdlActiveStudy");

  clearInterval(studyInterval);
  studyInterval = null;

  $("studyTimer").textContent = "00:00:00";
  $("studyTimerStatus").textContent = "Session saved. Great work!";
  $("studySubject").value = "";
  setStudyControls(false);

  renderStudy();
  renderDashboard();
  showToast("Study session saved.");
}

async function renderStudy() {
  const sessions = await getAll("study");

  const todayMinutes = sessions
    .filter(s => s.date === today())
    .reduce((sum, s) => sum + s.duration, 0);

  $("studyTodayTotal").textContent = minutesText(todayMinutes);

  $("studyHistory").innerHTML = sessions.length
    ? sessions.sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 30).map(s => `
        <div class="study-item">
          <div class="list-item-content">
            <strong>${escapeHTML(s.subject)}</strong>
            <small>${formatDate(s.date)} · ${minutesText(s.duration)}</small>
          </div>
          <div class="item-actions">
            <button data-delete-study="${escapeHTML(s.id)}" type="button">×</button>
          </div>
        </div>`).join("")
    : `<div class="empty-state">Your study sessions will appear here.</div>`;

  renderBarChart(
    "studyWeeklyChart",
    Array.from({ length: 7 }, (_, i) => {
      const date = dateOffset(i - 6);
      const total = sessions.filter(s => s.date === date)
        .reduce((sum, s) => sum + s.duration, 0);

      return {
        label: new Date(date + "T12:00:00").toLocaleDateString(
          undefined, { weekday: "short" }
        ),
        value: total
      };
    })
  );

  const active = getActiveStudy();

  if (active) {
    setStudyControls(true);
    $("studySubject").value = active.subject;
    $("studyTimerStatus").textContent = `Studying: ${active.subject}`;
    updateTimer();

    clearInterval(studyInterval);
    studyInterval = setInterval(updateTimer, 1000);
  } else {
    setStudyControls(false);
  }
}

/* ---------- Personal Goals ---------- */

async function renderGoals() {
  const goals = await getAll("goals");

  $("goalList").innerHTML = goals.length
    ? goals.map(g => {
      const total = g.milestones.length;
      const completed = g.milestones.filter(m => m.done).length;
      const percent = total ? Math.round(completed / total * 100) : 0;

      return `<article class="goal-card">
        <div class="panel-heading">
          <span class="priority priority-medium">${g.completed ? "Completed" : "In progress"}</span>
          <div class="item-actions">
            <button data-edit-goal="${escapeHTML(g.id)}" type="button">Edit</button>
            <button data-delete-goal="${escapeHTML(g.id)}" type="button">×</button>
          </div>
        </div>
        <h2>${escapeHTML(g.title)}</h2>
        <p>${escapeHTML(g.description || "")}</p>
        <small class="muted">Target: ${g.target ? formatDate(g.target) : "Not set"}</small>
        <div class="progress-track"><span style="width:${percent}%"></span></div>
        <p>${percent}% completed · ${completed}/${total} milestones</p>
        <div>${g.milestones.map((m, i) => `
          <label class="milestone-item">
            <input type="checkbox" data-milestone="${escapeHTML(g.id)}" data-index="${i}"
              ${m.done ? "checked" : ""}>
            <span>${escapeHTML(m.title)}</span>
          </label>`).join("")}</div>
      </article>`;
    }).join("")
    : `<div class="panel empty-state">Set a goal and start making progress.</div>`;
}

function openGoalForm(goal = null) {
  $("goalForm").reset();
  $("goalId").value = goal?.id || "";
  $("goalTitle").value = goal?.title || "";
  $("goalDescription").value = goal?.description || "";
  $("goalDate").value = goal?.target || "";
  $("goalMilestones").value =
    goal?.milestones.map(m => m.title).join("\n") || "";
  $("goalFormTitle").textContent = goal ? "Edit goal" : "Add a goal";
  $("goalFormWrap").hidden = false;
}

/* ---------- Analytics ---------- */

function renderBarChart(elementId, data) {
  const el = $(elementId);
  if (!el) return;

  const max = Math.max(1, ...data.map(d => d.value));

  el.innerHTML = data.map(d => {
    const height = Math.max(2, d.value / max * 100);

    return `<div class="chart-column">
      <div class="chart-bar-track">
        <div class="chart-bar" style="height:${height}%"></div>
      </div>
      <small>${escapeHTML(d.label)}</small>
    </div>`;
  }).join("");
}

async function renderAnalytics() {
  const period = Number($("analyticsPeriod").value);
  const [habits, logs, tasks, sessions] = await Promise.all([
    getAll("habits"), getAll("habitLogs"),
    getAll("tasks"), getAll("study")
  ]);

  const start = dateOffset(-(period - 1));
  const relevantLogs = logs.filter(l =>
    l.date >= start && l.date <= today() && l.done && !l.type
  );

  const possible = [];

  for (let i = 0; i < period; i++) {
    const date = dateOffset(i - (period - 1));
    possible.push(...habits.filter(h => isScheduled(h, date)).map(h => ({
      habitId: h.id, date
    })));
  }

  const habitPercent = possible.length
    ? Math.round(relevantLogs.length / possible.length * 100) : 0;

  const completedTasks = tasks.filter(t => t.completed).length;
  const taskPercent = tasks.length
    ? Math.round(completedTasks / tasks.length * 100) : 0;

  const totalMinutes = sessions.filter(s =>
    s.date >= start && s.date <= today()
  ).reduce((sum, s) => sum + s.duration, 0);

  const studyGoal = Number(getSettings().studyGoalMinutes) || 180;
  const days = Math.max(1, period);
  const studyPercent = Math.min(100, Math.round(
    totalMinutes / (studyGoal * days) * 100
  ));

  const score = Math.round(
    (habitPercent + taskPercent + studyPercent) / 3
  );

  $("analyticsHabit").textContent = `${habitPercent}%`;
  $("analyticsTasks").textContent = completedTasks;
  $("analyticsStudy").textContent = `${(totalMinutes / 60).toFixed(1)}h`;
  $("analyticsScore").textContent = `${score}%`;

  const chartDates = Array.from({ length: Math.min(period, 14) }, (_, i) =>
    dateOffset(i - (Math.min(period, 14) - 1))
  );

  renderBarChart("analyticsStudyChart", chartDates.map(date => ({
    label: date.slice(5),
    value: sessions.filter(s => s.date === date)
      .reduce((sum, s) => sum + s.duration, 0)
  })));

  renderBarChart("analyticsHabitChart", chartDates.map(date => {
    const scheduled = habits.filter(h => isScheduled(h, date));
    const completed = scheduled.filter(h => logs.some(l =>
      l.habitId === h.id && l.date === date && l.done && !l.type
    )).length;

    return {
      label: date.slice(5),
      value: scheduled.length ? completed / scheduled.length * 100 : 0
    };
  }));

  $("analyticsTaskSummary").innerHTML = `
    <p>${completedTasks} completed out of ${tasks.length} tasks.</p>
    <div class="analytics-bar"><span style="width:${taskPercent}%"></span></div>
    <p class="muted">${taskPercent}% of your tasks are complete.</p>`;
}

/* ---------- Backup and Restore ---------- */

async function exportBackup() {
  const backup = {
    app: "MY DAILY LIFE",
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {}
  };

  for (const store of STORES) {
    backup.data[store] = await getAll(store);
  }

  const blob = new Blob(
    [JSON.stringify(backup, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `MY-DAILY-LIFE-backup-${today()}.json`;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);

  $("backupLastExport").textContent =
    `Exported on ${new Date().toLocaleString()}`;

  showToast("Backup downloaded successfully.");
}

async function importBackup() {
  const file = $("backupFile").files[0];

  if (!file) {
    showToast("Choose a backup JSON file first.", "error");
    return;
  }

  try {
    const text = await file.text();

    if (file.size > 20 * 1024 * 1024) {
      throw new Error("Backup file is too large.");
    }

    const backup = JSON.parse(text);

    if (
      backup.app !== "MY DAILY LIFE" ||
      !backup.data ||
      typeof backup.data !== "object"
    ) {
      throw new Error("This is not a valid MY DAILY LIFE backup.");
    }

    for (const store of STORES) {
      const records = backup.data[store];

      if (!Array.isArray(records)) {
        throw new Error(`Invalid or missing ${store} data.`);
      }

      if (records.some(r => !r || typeof r.id !== "string")) {
        throw new Error(`Invalid record found in ${store}.`);
      }
    }

    const mode = $("restoreMode").value;

    const message = mode === "replace"
      ? "This will replace ALL current application data. Continue?"
      : "This will merge backup records with your current data. Matching IDs will be updated. Continue?";

    if (!confirm(message)) return;

    if (mode === "replace") {
      for (const store of STORES) await clearStore(store);
    }

    for (const store of STORES) {
      for (const record of backup.data[store]) {
        await saveRecord(store, record);
      }
    }

    $("backupFile").value = "";

    await refreshAll();
    showToast("Backup restored successfully.");
  } catch (error) {
    showToast(error.message || "Could not restore backup.", "error");
  }
}

/* ---------- Reset ---------- */

async function resetApplication() {
  const first = confirm(
    "This will permanently delete all habits, diary entries, tasks, routine, study sessions and goals on this device. Have you exported a backup?"
  );

  if (!first) return;

  const second = confirm(
    "Are you absolutely sure? This action cannot be undone."
  );

  if (!second) return;

  for (const store of STORES) await clearStore(store);

  localStorage.removeItem("mdlActiveStudy");
  localStorage.removeItem("mdlSettings");

  clearInterval(studyInterval);
  studyInterval = null;

  loadSettings();
  resetDiaryForm();
  await refreshAll();

  showView("dashboard");
  showToast("Application data reset.");
}

/* ---------- Refresh all modules ---------- */

async function refreshAll() {
  updateHeader();
  loadSettings();

  await Promise.all([
    renderDashboard(),
    renderHabits(),
    renderDiary(),
    renderTasks(),
    renderRoutine(),
    renderStudy(),
    renderGoals(),
    renderAnalytics()
  ]);
}

/* ---------- Event handling ---------- */

function bindEvents() {

  // Navigation
  document.addEventListener("click", event => {
    const viewButton = event.target.closest("[data-view]");

    if (viewButton) {
      event.preventDefault();
      showView(viewButton.dataset.view);
      return;
    }

    const close = event.target.closest("[data-close]");

    if (close) {
      $(close.dataset.close).hidden = true;
    }
  });
  // Dashboard: Open pending tasks
  const pendingCard = $("pendingTasksCard");

  pendingCard.addEventListener("click", () => {
    $("taskFilter").value = "pending";
    $("taskCategoryFilter").value = "all";

    showView("todos");
    renderTasks();
  });

  pendingCard.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      pendingCard.click();
    }
  });
  // Theme
  $("themeToggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark"
      ? "light" : "dark";

    applyTheme(next);
    savePreferences({ theme: next });
  });

  // Settings
  $("saveSettingsButton").addEventListener("click", () => {
    const minutes = Number($("studyGoalMinutes").value);

    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      showToast("Study goal must be between 1 and 1440 minutes.", "error");
      return;
    }

    savePreferences({
      theme: $("themeSelect").value,
      userName: $("userName").value.trim(),
      weekStart: Number($("weekStart").value),
      studyGoalMinutes: minutes
    });

    loadSettings();
    showToast("Settings saved.");
    renderDashboard();
  });

  $("themeSelect").addEventListener("change", () => {
    applyTheme($("themeSelect").value);
    savePreferences({ theme: $("themeSelect").value });
  });

  // Habit buttons
  $("addHabitButton").addEventListener("click", () => openHabitForm());

  $("habitDate").value = today();

  $("habitDate").addEventListener("change", renderHabits);

  $("habitForm").addEventListener("submit", async event => {
    event.preventDefault();

    const name = $("habitName").value.trim();
    if (!name) return;

    const id = $("habitId").value || makeId();

    await saveRecord("habits", {
      id,
      name,
      schedule: $("habitSchedule").value,
      createdAt: new Date().toISOString()
    });

    $("habitFormWrap").hidden = true;
    await renderHabits();
    renderDashboard();
    showToast("Habit saved.");
  });

  // Habit checkbox and action delegation
  document.addEventListener("change", async event => {
    const check = event.target.closest("[data-habit-check]");

    if (check) {
      const id = check.dataset.habitCheck;
      const date = $("habitDate").value || today();

      const existing = (await getAll("habitLogs")).find(l =>
        l.habitId === id && l.date === date && !l.type
      );

      if (check.checked && !existing) {
        await saveRecord("habitLogs", {
          id: makeId(), habitId: id, date, done: true
        });
      } else if (!check.checked && existing) {
        await deleteRecord("habitLogs", existing.id);
      }

      renderHabits();
      renderDashboard();
    }
  });

  // Diary
  $("newDiaryButton").addEventListener("click", resetDiaryForm);
  $("clearDiaryButton").addEventListener("click", resetDiaryForm);
  $("diarySearch").addEventListener("input", renderDiary);

  ["diaryContent", "diaryTitle", "diaryTags", "diaryMood", "diaryDate"]
    .forEach(id => $(id).addEventListener("input", scheduleDiaryAutosave));

  $("diaryForm").addEventListener("submit", async event => {
    event.preventDefault();

    if (!$("diaryContent").value.trim()) {
      showToast("Write something before saving.", "error");
      return;
    }

    clearTimeout(diarySaveTimer);
    await saveDiary();
    showToast("Diary entry saved.");
  });

  // Task buttons
  $("addTaskButton").addEventListener("click", () => openTaskForm());

  $("taskForm").addEventListener("submit", async event => {
    event.preventDefault();

    const id = $("taskId").value || makeId();
    const old = await getRecord("tasks", id);

    await saveRecord("tasks", {
      id,
      title: $("taskTitle").value.trim(),
      due: $("taskDue").value,
      priority: $("taskPriority").value,
      category: $("taskCategory").value,
      completed: old?.completed || false,
      createdAt: old?.createdAt || new Date().toISOString()
    });

    $("taskFormWrap").hidden = true;
    renderTasks();
    renderDashboard();
    showToast("Task saved.");
  });

  ["taskFilter", "taskCategoryFilter", "taskSort"]
    .forEach(id => $(id).addEventListener("change", renderTasks));

  document.addEventListener("change", async event => {
    const check = event.target.closest("[data-task-check]");

    if (check) {
      const task = await getRecord("tasks", check.dataset.taskCheck);

      if (task) {
        task.completed = check.checked;
        task.completedAt = check.checked ? new Date().toISOString() : null;
        await saveRecord("tasks", task);
        renderTasks();
        renderDashboard();
      }
    }
  });

  // Routine
  $("addRoutineButton").addEventListener("click", () => {
    $("routineForm").reset();
    $("routineId").value = "";
    $("routineFormTitle").textContent = "Add activity";
    $("routineFormWrap").hidden = false;
  });

  $("routineForm").addEventListener("submit", async event => {
    event.preventDefault();

    const start = $("routineStart").value;
    const end = $("routineEnd").value;

    if (end <= start) {
      showToast("End time must be later than start time.", "error");
      return;
    }

    const id = $("routineId").value || makeId();

    await saveRecord("routine", {
      id,
      title: $("routineTitle").value.trim(),
      start,
      end
    });

    $("routineFormWrap").hidden = true;
    renderRoutine();
    showToast("Routine activity saved.");
  });

  document.addEventListener("change", event => {
    const check = event.target.closest("[data-routine-check]");
    if (check) toggleRoutine(check.dataset.routineCheck);
  });

  // Study
  $("startStudyButton").addEventListener("click", startStudy);
  $("stopStudyButton").addEventListener("click", stopStudy);

  // Goals
  $("addGoalButton").addEventListener("click", () => openGoalForm());

  $("goalForm").addEventListener("submit", async event => {
    event.preventDefault();

    const id = $("goalId").value || makeId();
    const old = await getRecord("goals", id);

    const previous = old?.milestones || [];

    const milestones = $("goalMilestones").value
      .split("\n")
      .map(t => t.trim())
      .filter(Boolean)
      .map(title => {
        const match = previous.find(m => m.title === title);
        return { title, done: match?.done || false };
      });

    await saveRecord("goals", {
      id,
      title: $("goalTitle").value.trim(),
      description: $("goalDescription").value.trim(),
      target: $("goalDate").value,
      milestones,
      createdAt: old?.createdAt || new Date().toISOString()
    });

    $("goalFormWrap").hidden = true;
    renderGoals();
    showToast("Goal saved.");
  });

  document.addEventListener("change", async event => {
    const check = event.target.closest("[data-milestone]");

    if (check) {
      const goal = await getRecord("goals", check.dataset.milestone);
      const index = Number(check.dataset.index);

      if (goal && goal.milestones[index]) {
        goal.milestones[index].done = check.checked;
        await saveRecord("goals", goal);
        renderGoals();
      }
    }
  });

  // Analytics
  $("analyticsPeriod").addEventListener("change", renderAnalytics);

  // Backup
  $("exportBackupButton").addEventListener("click", exportBackup);
  $("importBackupButton").addEventListener("click", importBackup);

  // Reset
  $("resetAppButton").addEventListener("click", resetApplication);

  // Quick action
  document.querySelector('[data-action="quick-task"]')
    .addEventListener("click", () => {
      showView("todos");
      openTaskForm();
    });

  // Edit and delete actions
  document.addEventListener("click", async event => {
    const target = event.target;

    if (target.closest("[data-edit-habit]")) {
      const id = target.closest("[data-edit-habit]").dataset.editHabit;
      openHabitForm(await getRecord("habits", id));
    }

    if (target.closest("[data-delete-habit]")) {
      const id = target.closest("[data-delete-habit]").dataset.deleteHabit;

      if (confirm("Delete this habit and its history?")) {
        const logs = await getAll("habitLogs");

        for (const log of logs.filter(l => l.habitId === id && !l.type)) {
          await deleteRecord("habitLogs", log.id);
        }

        await deleteRecord("habits", id);
        renderHabits();
        renderDashboard();
        showToast("Habit deleted.");
      }
    }

    if (target.closest("[data-edit-task]")) {
      const id = target.closest("[data-edit-task]").dataset.editTask;
      openTaskForm(await getRecord("tasks", id));
    }

    if (target.closest("[data-delete-task]")) {
      const id = target.closest("[data-delete-task]").dataset.deleteTask;

      if (confirm("Delete this task?")) {
        await deleteRecord("tasks", id);
        renderTasks();
        renderDashboard();
        showToast("Task deleted.");
      }
    }

    if (target.closest("[data-edit-diary]")) {
      const id = target.closest("[data-edit-diary]").dataset.editDiary;
      const entry = await getRecord("diary", id);

      if (entry) {
        $("diaryId").value = entry.id;
        $("diaryDate").value = entry.date;
        $("diaryMood").value = entry.mood;
        $("diaryTitle").value = entry.title;
        $("diaryContent").value = entry.content;
        $("diaryTags").value = entry.tags.join(", ");
        $("diaryEditorTitle").textContent = entry.title || "Journal entry";
        $("diarySaveStatus").textContent = "Editing saved entry.";
        $("diaryContent").focus();
      }
    }

    if (target.closest("[data-delete-diary]")) {
      const id = target.closest("[data-delete-diary]").dataset.deleteDiary;

      if (confirm("Permanently delete this diary entry?")) {
        await deleteRecord("diary", id);
        renderDiary();
        showToast("Diary entry deleted.");
      }
    }

    if (target.closest("[data-edit-routine]")) {
      const id = target.closest("[data-edit-routine]").dataset.editRoutine;
      const item = await getRecord("routine", id);

      if (item) {
        $("routineId").value = item.id;
        $("routineTitle").value = item.title;
        $("routineStart").value = item.start;
        $("routineEnd").value = item.end;
        $("routineFormTitle").textContent = "Edit activity";
        $("routineFormWrap").hidden = false;
      }
    }

    if (target.closest("[data-delete-routine]")) {
      const id = target.closest("[data-delete-routine]").dataset.deleteRoutine;

      if (confirm("Delete this routine activity?")) {
        await deleteRecord("routine", id);
        renderRoutine();
        showToast("Activity deleted.");
      }
    }

    if (target.closest("[data-delete-study]")) {
      const id = target.closest("[data-delete-study]").dataset.deleteStudy;

      if (confirm("Delete this study session?")) {
        await deleteRecord("study", id);
        renderStudy();
        renderDashboard();
        showToast("Study session deleted.");
      }
    }

    if (target.closest("[data-edit-goal]")) {
      const id = target.closest("[data-edit-goal]").dataset.editGoal;
      openGoalForm(await getRecord("goals", id));
    }

    if (target.closest("[data-delete-goal]")) {
      const id = target.closest("[data-delete-goal]").dataset.deleteGoal;

      if (confirm("Delete this goal and its milestones?")) {
        await deleteRecord("goals", id);
        renderGoals();
        showToast("Goal deleted.");
      }
    }
  });
}

/* ---------- App startup ---------- */

async function initApp() {
  try {
    db = await openDatabase();

    bindEvents();
    loadSettings();
    resetDiaryForm();
    updateHeader();

    $("habitDate").value = today();

    await refreshAll();

    $("appLoading").classList.add("hidden");

    // Register service worker when served through localhost or HTTPS.
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("./service-worker.js")
        .catch(error => console.error("Service worker registration failed:", error));
    }

    console.log("MY DAILY LIFE initialized successfully.");
  } catch (error) {
    console.error("Application startup failed:", error);

    $("appLoading").innerHTML =
      "<p>Unable to open application storage. Please use a supported browser and reload.</p>";
  }
}

document.addEventListener("DOMContentLoaded", initApp);
