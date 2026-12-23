const API_BASE = window.location.protocol.startsWith('http') ? '' : 'http://127.0.0.1:8001';
const usernameInput = document.getElementById('username');
const autoReplyInput = document.getElementById('auto-reply');
const aiApiKeyInput = document.getElementById('ai-api-key');
const aiModelInput = document.getElementById('ai-model');
const aiBaseUrlInput = document.getElementById('ai-base-url');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const messagesBox = document.getElementById('messages');
const emptyState = document.getElementById('empty-state');
const form = document.getElementById('message-form');
const messageInput = document.getElementById('message-input');
const sendButton = document.getElementById('send-button');
const charCount = document.getElementById('char-count');
let lastId = 0;
const renderedIds = new Set();

usernameInput.value = localStorage.getItem('chatUsername') || 'Студент';
usernameInput.addEventListener('input', () => {
  localStorage.setItem('chatUsername', usernameInput.value.trim());
});

aiApiKeyInput.value = localStorage.getItem('chatAiApiKey') || '';
aiModelInput.value = localStorage.getItem('chatAiModel') || 'gpt-4o-mini';
aiBaseUrlInput.value = localStorage.getItem('chatAiBaseUrl') || 'https://api.openai.com/v1/chat/completions';
[[aiApiKeyInput, 'chatAiApiKey'], [aiModelInput, 'chatAiModel'], [aiBaseUrlInput, 'chatAiBaseUrl']].forEach(([input, key]) => {
  input.addEventListener('input', () => localStorage.setItem(key, input.value.trim()));
});

function setStatus(online) {
  statusDot.className = 'status-dot ' + (online ? 'online' : 'offline');
  statusText.textContent = online ? 'Сервер подключён' : 'Нет связи с сервером';
}

function formatTime(createdAt) {
  const date = new Date(createdAt.replace(' ', 'T') + 'Z');
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(date);
}

function appendMessage(message) {
  if (renderedIds.has(message.id)) return;
  renderedIds.add(message.id);
  lastId = Math.max(lastId, message.id);
  if (emptyState) emptyState.remove();

  const wasNearBottom = messagesBox.scrollHeight - messagesBox.scrollTop - messagesBox.clientHeight < 140;
  const isOwn = message.username === (usernameInput.value.trim() || 'Гость');
  const article = document.createElement('article');
  article.className = 'message' + (isOwn ? ' own' : '');

  const avatar = document.createElement('img');
  avatar.className = 'avatar';
  avatar.src = message.username === 'Помощник' ? 'images/avatar-bot.svg' : 'images/avatar-user.svg';
  avatar.alt = 'Аватар пользователя ' + message.username;

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  const meta = document.createElement('div');
  meta.className = 'meta';
  const name = document.createElement('strong');
  name.textContent = message.username;
  const time = document.createElement('time');
  time.textContent = formatTime(message.created_at);
  meta.append(name, time);
  const text = document.createElement('p');
  text.textContent = message.text;
  bubble.append(meta, text);
  article.append(avatar, bubble);
  messagesBox.appendChild(article);

  if (wasNearBottom || isOwn || renderedIds.size <= 3) {
    messagesBox.scrollTop = messagesBox.scrollHeight;
  }
}

async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Ошибка сервера');
  return data;
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function pollMessages() {
  while (true) {
    try {
      const data = await api('/api/messages?after=' + lastId);
      setStatus(true);
      data.messages.forEach(appendMessage);
      if (lastId === 0 && data.messages.length === 0 && emptyState) {
        emptyState.textContent = 'Пока нет сообщений. Напиши первое!';
      }
    } catch (error) {
      setStatus(false);
      if (emptyState && renderedIds.size === 0) {
        emptyState.textContent = 'Не удалось подключиться к серверу. Запусти start.bat и обнови страницу.';
      }
      await sleep(2000);
    }
  }
}

function updateCounter() {
  charCount.textContent = messageInput.value.length + ' / 500';
}

messageInput.addEventListener('input', updateCounter);
messageInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

document.querySelectorAll('.emoji-btn').forEach((button) => {
  button.addEventListener('click', () => {
    if (messageInput.value.length + button.dataset.emoji.length <= 500) {
      messageInput.value += button.dataset.emoji;
      updateCounter();
      messageInput.focus();
    }
  });
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  sendButton.disabled = true;
  sendButton.textContent = 'Отправляем...';
  try {
    const data = await api('/api/messages', {
      method: 'POST',
      body: JSON.stringify({
        username: usernameInput.value.trim() || 'Гость',
        text,
        auto_reply: autoReplyInput.checked,
        ai_api_key: aiApiKeyInput.value.trim(),
        ai_model: aiModelInput.value.trim(),
        ai_base_url: aiBaseUrlInput.value.trim(),
      }),
    });
    appendMessage(data.message);
    messageInput.value = '';
    updateCounter();
    setStatus(true);
    messageInput.focus();
  } catch (error) {
    setStatus(false);
    alert(error.message + '. Проверь, запущен ли сервер через start.bat.');
  } finally {
    sendButton.disabled = false;
    sendButton.textContent = 'Отправить';
  }
});

updateCounter();
pollMessages();
