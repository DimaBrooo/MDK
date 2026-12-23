const API_BASE = window.location.protocol.startsWith('http') ? '' : 'http://127.0.0.1:8000';
const priorityLabels = { high: 'Высокий приоритет', medium: 'Средний приоритет', low: 'Низкий приоритет' };
const priorityRank = { high: 0, medium: 1, low: 2 };
const state = { tasks: [], filter: 'all', search: '', sort: 'newest', editingId: null };

const taskForm = document.getElementById('task-form');
const titleInput = document.getElementById('title');
const descriptionInput = document.getElementById('description');
const priorityInput = document.getElementById('priority');
const dueDateInput = document.getElementById('due-date');
const addButton = document.getElementById('add-button');
const taskList = document.getElementById('task-list');
const emptyState = document.getElementById('empty-state');
const emptyTitle = document.getElementById('empty-title');
const emptyText = document.getElementById('empty-text');
const resultCount = document.getElementById('result-count');
const errorBanner = document.getElementById('error-banner');
const searchInput = document.getElementById('search');
const sortSelect = document.getElementById('sort');
const clearCompletedButton = document.getElementById('clear-completed');
const filterButtons = document.querySelectorAll('.filter-btn');
const modal = document.getElementById('edit-modal');
const editForm = document.getElementById('edit-form');
const editTitle = document.getElementById('edit-title');
const editDescription = document.getElementById('edit-description');
const editPriority = document.getElementById('edit-priority');
const editDueDate = document.getElementById('edit-due-date');
const saveEditButton = document.getElementById('save-edit');
const toast = document.getElementById('toast');
const confettiBox = document.getElementById('confetti');
let toastTimer;

async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Ошибка сервера');
  }
  return data;
}

function todayString() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function formatDate(dateString) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(dateString + 'T00:00:00'));
}

function isOverdue(task) {
  return !task.completed && task.due_date && task.due_date < todayString();
}

function getVisibleTasks() {
  const query = state.search.trim().toLowerCase();
  const visible = state.tasks.filter((task) => {
    const matchesFilter = state.filter === 'all' || (state.filter === 'active' && !task.completed) || (state.filter === 'completed' && task.completed);
    const matchesSearch = !query || task.title.toLowerCase().includes(query) || task.description.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });

  visible.sort((a, b) => {
    if (state.sort === 'oldest') return a.id - b.id;
    if (state.sort === 'priority') return priorityRank[a.priority] - priorityRank[b.priority] || b.id - a.id;
    if (state.sort === 'due') {
      if (!a.due_date && !b.due_date) return b.id - a.id;
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date.localeCompare(b.due_date) || b.id - a.id;
    }
    return b.id - a.id;
  });
  return visible;
}

function createTaskElement(task) {
  const overdue = isOverdue(task);
  const article = document.createElement('article');
  article.className = 'task priority-' + task.priority + (task.completed ? ' completed' : '') + (overdue ? ' overdue' : '');
  article.dataset.id = task.id;

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'task-check';
  checkbox.checked = task.completed;
  checkbox.dataset.action = 'toggle';
  checkbox.setAttribute('aria-label', 'Отметить задачу «' + task.title + '» выполненной');

  const content = document.createElement('div');
  content.className = 'task-content';
  const heading = document.createElement('h3');
  heading.textContent = task.title;
  content.appendChild(heading);

  if (task.description) {
    const description = document.createElement('p');
    description.textContent = task.description;
    content.appendChild(description);
  }

  const meta = document.createElement('div');
  meta.className = 'task-meta';
  const priorityBadge = document.createElement('span');
  priorityBadge.className = 'badge ' + task.priority;
  priorityBadge.textContent = priorityLabels[task.priority];
  meta.appendChild(priorityBadge);

  if (task.due_date) {
    const dueBadge = document.createElement('span');
    dueBadge.className = 'badge due' + (overdue ? ' overdue' : '');
    dueBadge.textContent = '📅 ' + formatDate(task.due_date) + (overdue ? ' · просрочено' : '');
    meta.appendChild(dueBadge);
  }
  content.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'task-actions';
  const editButton = document.createElement('button');
  editButton.type = 'button';
  editButton.className = 'icon-btn';
  editButton.dataset.action = 'edit';
  editButton.textContent = '✎';
  editButton.title = 'Редактировать';
  editButton.setAttribute('aria-label', 'Редактировать задачу «' + task.title + '»');

  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'icon-btn delete';
  deleteButton.dataset.action = 'delete';
  deleteButton.textContent = '🗑';
  deleteButton.title = 'Удалить';
  deleteButton.setAttribute('aria-label', 'Удалить задачу «' + task.title + '»');

  actions.append(editButton, deleteButton);
  article.append(checkbox, content, actions);
  return article;
}

function render() {
  const total = state.tasks.length;
  const done = state.tasks.filter((task) => task.completed).length;
  const active = total - done;
  const percent = total ? Math.round((done / total) * 100) : 0;
  document.getElementById('total-count').textContent = total;
  document.getElementById('active-count').textContent = active;
  document.getElementById('done-count').textContent = done;
  document.getElementById('progress-text').textContent = percent + '%';
  document.getElementById('progress-bar').style.width = percent + '%';
  clearCompletedButton.disabled = done === 0;

  const visible = getVisibleTasks();
  resultCount.textContent = 'Показано: ' + visible.length + ' из ' + total;
  taskList.replaceChildren(...visible.map(createTaskElement));
  emptyState.hidden = visible.length > 0;

  if (visible.length === 0) {
    if (total === 0) {
      emptyTitle.textContent = 'Пока нет задач';
      emptyText.textContent = 'Добавь первую задачу в форме слева.';
    } else if (state.search.trim()) {
      emptyTitle.textContent = 'Ничего не нашлось';
      emptyText.textContent = 'Попробуй изменить поисковый запрос.';
    } else if (state.filter === 'active') {
      emptyTitle.textContent = 'Активных задач нет';
      emptyText.textContent = 'Все задачи выполнены. Отличная работа!';
    } else if (state.filter === 'completed') {
      emptyTitle.textContent = 'Выполненных задач пока нет';
      emptyText.textContent = 'Отметь задачу галочкой, когда закончишь её.';
    } else {
      emptyTitle.textContent = 'Список пуст';
      emptyText.textContent = 'Добавь новую задачу.';
    }
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function launchConfetti() {
  const colors = ['#7c3aed', '#06b6d4', '#22c55e', '#f59e0b', '#ec4899'];
  confettiBox.replaceChildren();
  for (let i = 0; i < 90; i++) {
    const piece = document.createElement('span');
    piece.style.left = Math.random() * 100 + 'vw';
    piece.style.background = colors[i % colors.length];
    piece.style.animationDuration = 2.3 + Math.random() * 1.4 + 's';
    piece.style.animationDelay = Math.random() * 0.35 + 's';
    piece.style.transform = 'rotate(' + Math.random() * 180 + 'deg)';
    confettiBox.appendChild(piece);
  }
  setTimeout(() => confettiBox.replaceChildren(), 4300);
}

function replaceTask(updatedTask) {
  const index = state.tasks.findIndex((task) => task.id === updatedTask.id);
  if (index !== -1) state.tasks[index] = updatedTask;
}

function setFilter(filter) {
  state.filter = filter;
  filterButtons.forEach((button) => button.classList.toggle('active', button.dataset.filter === filter));
  render();
}

async function loadTasks() {
  try {
    const data = await api('/api/tasks');
    state.tasks = data.tasks;
    errorBanner.hidden = true;
    render();
  } catch (error) {
    errorBanner.textContent = 'Не удалось подключиться к серверу. Запусти start.bat или команду python server.py, затем обнови страницу.';
    errorBanner.hidden = false;
    resultCount.textContent = 'Сервер недоступен';
    emptyState.hidden = false;
    emptyTitle.textContent = 'Backend не запущен';
    emptyText.textContent = 'TODO-лист хранит данные на сервере, поэтому одного открытия HTML-файла недостаточно.';
    showToast(error.message);
  }
}

taskForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  addButton.disabled = true;
  addButton.textContent = 'Добавляем...';
  try {
    const data = await api('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title: titleInput.value,
        description: descriptionInput.value,
        priority: priorityInput.value,
        due_date: dueDateInput.value || null,
      }),
    });
    state.tasks.unshift(data.task);
    taskForm.reset();
    priorityInput.value = 'medium';
    setFilter('all');
    showToast('Задача добавлена');
    titleInput.focus();
  } catch (error) {
    showToast(error.message);
  } finally {
    addButton.disabled = false;
    addButton.textContent = '+ Добавить задачу';
  }
});

taskList.addEventListener('change', async (event) => {
  const checkbox = event.target.closest('[data-action=toggle]');
  if (!checkbox) return;
  const id = Number(checkbox.closest('.task').dataset.id);
  checkbox.disabled = true;
  try {
    const data = await api('/api/tasks/' + id, {
      method: 'PATCH',
      body: JSON.stringify({ completed: checkbox.checked }),
    });
    replaceTask(data.task);
    render();
    showToast(data.task.completed ? 'Задача выполнена' : 'Задача снова активна');
    if (data.task.completed && state.tasks.length > 0 && state.tasks.every((task) => task.completed)) {
      launchConfetti();
    }
  } catch (error) {
    checkbox.checked = !checkbox.checked;
    checkbox.disabled = false;
    showToast(error.message);
  }
});

taskList.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.closest('.task').dataset.id);
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;

  if (button.dataset.action === 'edit') {
    state.editingId = id;
    editTitle.value = task.title;
    editDescription.value = task.description;
    editPriority.value = task.priority;
    editDueDate.value = task.due_date || '';
    modal.hidden = false;
    editTitle.focus();
    return;
  }

  if (button.dataset.action === 'delete') {
    if (!confirm('Удалить задачу «' + task.title + '»?')) return;
    button.disabled = true;
    try {
      await api('/api/tasks/' + id, { method: 'DELETE' });
      state.tasks = state.tasks.filter((item) => item.id !== id);
      render();
      showToast('Задача удалена');
    } catch (error) {
      button.disabled = false;
      showToast(error.message);
    }
  }
});

function closeModal() {
  modal.hidden = true;
  state.editingId = null;
}

document.getElementById('close-modal').addEventListener('click', closeModal);
document.getElementById('cancel-edit').addEventListener('click', closeModal);
modal.addEventListener('click', (event) => {
  if (event.target === modal) closeModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !modal.hidden) closeModal();
});

editForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.editingId) return;
  saveEditButton.disabled = true;
  saveEditButton.textContent = 'Сохраняем...';
  try {
    const data = await api('/api/tasks/' + state.editingId, {
      method: 'PATCH',
      body: JSON.stringify({
        title: editTitle.value,
        description: editDescription.value,
        priority: editPriority.value,
        due_date: editDueDate.value || null,
      }),
    });
    replaceTask(data.task);
    closeModal();
    render();
    showToast('Изменения сохранены');
  } catch (error) {
    showToast(error.message);
  } finally {
    saveEditButton.disabled = false;
    saveEditButton.textContent = 'Сохранить';
  }
});

filterButtons.forEach((button) => {
  button.addEventListener('click', () => setFilter(button.dataset.filter));
});

searchInput.addEventListener('input', () => {
  state.search = searchInput.value;
  render();
});

sortSelect.addEventListener('change', () => {
  state.sort = sortSelect.value;
  render();
});

clearCompletedButton.addEventListener('click', async () => {
  if (!confirm('Удалить все выполненные задачи?')) return;
  clearCompletedButton.disabled = true;
  try {
    const data = await api('/api/tasks/completed', { method: 'DELETE' });
    state.tasks = state.tasks.filter((task) => !task.completed);
    render();
    showToast('Удалено выполненных задач: ' + data.deleted);
  } catch (error) {
    render();
    showToast(error.message);
  }
});

loadTasks();
