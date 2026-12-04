const metaBase = document.querySelector('meta[name="api-base"]');
const apiBase = metaBase ? metaBase.content : "";
const PAGE_SIZE = 8;

const state = { token: null, user: null, polls: [], offset: 0, total: 0 };

const byId = (id) => document.getElementById(id);
const nodes = {
  message: byId("message"),
  authArea: byId("auth-area"),
  loginPanel: byId("login-panel"),
  loginForm: byId("login-form"),
  registerButton: byId("register-button"),
  createPanel: byId("create-panel"),
  createForm: byId("create-form"),
  list: byId("poll-list"),
  total: byId("total"),
  prev: byId("prev"),
  next: byId("next"),
  pageInfo: byId("page-info"),
};

const fieldNames = {
  title: "Вопрос",
  description: "Пояснение",
  options: "Варианты ответа",
  status: "Статус",
  username: "Логин",
  password: "Пароль",
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function describe(status, data, retryAfter) {
  const detail = data && data.error ? data.error : "";
  const known = data && data.field && fieldNames[data.field];
  if (status === 400) {
    if (known) return `Проверьте поле «${known}»: ${detail}.`;
    return detail ? `Запрос не принят: ${detail}.` : "Запрос не принят.";
  }
  if (status === 401) {
    if (detail === "неверный логин или пароль") return "Неверный логин или пароль.";
    return "Нужно войти, чтобы выполнить это действие.";
  }
  if (status === 403) return "Это чужая запись, менять её нельзя.";
  if (status === 404) return "Такой записи нет, возможно, её уже удалили.";
  if (status === 409) return detail ? `${capitalize(detail)}.` : "Сейчас это действие недоступно.";
  if (status === 429) return `Слишком много неудачных попыток. Подождите ${retryAfter || 60} с и повторите.`;
  if (status >= 500) return "На сервере что-то пошло не так. Попробуйте позже.";
  return `Не получилось выполнить запрос (код ${status}).`;
}

async function request(path, { method = "GET", body, auth = true } = {}) {
  const headers = {};
  const hadToken = Boolean(state.token) && auth;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (hadToken) headers["Authorization"] = `Bearer ${state.token}`;

  let response;
  try {
    response = await fetch(apiBase + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new ApiError(0, "Не удалось связаться с сервером. Проверьте, что он запущен.");
  }

  let data = null;
  if (response.status !== 204) {
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && hadToken) {
      dropSession();
      throw new ApiError(401, "Сессия закончилась, войдите снова.");
    }
    throw new ApiError(response.status, describe(response.status, data, response.headers.get("Retry-After")));
  }
  return { data, total: Number(response.headers.get("X-Total-Count")) };
}

function showMessage(text, kind) {
  nodes.message.textContent = text;
  nodes.message.className = `message ${kind}`;
  nodes.message.hidden = false;
}

function clearMessage() {
  nodes.message.hidden = true;
  nodes.message.textContent = "";
}

function dropSession() {
  state.token = null;
  state.user = null;
  renderAuth();
  renderPolls();
}

function renderAuth() {
  nodes.authArea.replaceChildren();
  const signedIn = Boolean(state.user);
  nodes.loginPanel.hidden = signedIn;
  nodes.createPanel.hidden = !signedIn;
  if (!signedIn) return;

  nodes.authArea.append(node("span", "", state.user.username));
  if (state.user.role === "admin") nodes.authArea.append(node("span", "badge", "администратор"));
  const logout = node("button", "link", "Выйти");
  logout.type = "button";
  logout.addEventListener("click", () => {
    dropSession();
    showMessage("Вы вышли из аккаунта.", "ok");
  });
  nodes.authArea.append(logout);
}

function canDelete(poll) {
  if (!state.user) return false;
  return state.user.role === "admin" || state.user.id === poll.owner_id;
}

function pollCard(poll) {
  const card = node("li", "poll");

  const head = node("div", "poll-head");
  head.append(
    node("h3", "poll-title", poll.title),
    node("span", `pill ${poll.status}`, poll.status === "open" ? "открыт" : "закрыт"),
  );
  card.append(head);

  if (poll.description) card.append(node("p", "poll-text", poll.description));

  const options = node("ul", "options");
  poll.options.forEach((option) => options.append(node("li", "option", option)));
  card.append(options);

  const foot = node("div", "poll-foot");
  const mine = state.user && state.user.id === poll.owner_id;
  let author = "Автор не указан";
  if (mine) author = "Ваш опрос";
  else if (poll.owner_id) author = `Автор № ${poll.owner_id}`;
  foot.append(node("span", "", author));
  if (canDelete(poll)) {
    const button = node("button", "link danger", "Удалить");
    button.type = "button";
    button.addEventListener("click", () => removePoll(poll));
    foot.append(button);
  }
  card.append(foot);
  return card;
}

function renderPolls() {
  nodes.list.replaceChildren();
  if (state.polls.length === 0) {
    nodes.list.append(node("li", "empty", "Пока нет ни одного опроса."));
  } else {
    state.polls.forEach((poll) => nodes.list.append(pollCard(poll)));
  }

  const pages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
  const page = Math.floor(state.offset / PAGE_SIZE) + 1;
  nodes.total.textContent = state.total ? `Всего: ${state.total}` : "";
  nodes.pageInfo.textContent = `Страница ${page} из ${pages}`;
  nodes.prev.disabled = state.offset === 0;
  nodes.next.disabled = state.offset + PAGE_SIZE >= state.total;
}

async function loadPolls() {
  try {
    const { data, total } = await request(`/api/polls?limit=${PAGE_SIZE}&offset=${state.offset}`, { auth: false });
    if (data.length === 0 && state.offset > 0) {
      state.offset = Math.max(0, state.offset - PAGE_SIZE);
      return loadPolls();
    }
    state.polls = data;
    state.total = total;
    renderPolls();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function goToLastPage() {
  await loadPolls();
  const last = Math.max(0, Math.floor((state.total - 1) / PAGE_SIZE) * PAGE_SIZE);
  if (last !== state.offset) {
    state.offset = last;
    await loadPolls();
  }
}

async function signIn(username, password) {
  try {
    const { data } = await request("/auth/login", { method: "POST", body: { username, password }, auth: false });
    state.token = data.access_token;
    const me = await request("/auth/me");
    state.user = me.data;
    nodes.loginForm.reset();
    renderAuth();
    renderPolls();
    showMessage(`Вы вошли как ${state.user.username}.`, "ok");
  } catch (error) {
    state.token = null;
    state.user = null;
    showMessage(error.message, "error");
  }
}

async function removePoll(poll) {
  if (!window.confirm(`Удалить опрос «${poll.title}»?`)) return;
  try {
    await request(`/api/polls/${poll.id}`, { method: "DELETE" });
    showMessage("Опрос удалён.", "ok");
  } catch (error) {
    showMessage(error.message, "error");
  }
  await loadPolls();
}

nodes.loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(nodes.loginForm);
  signIn(String(form.get("username")), String(form.get("password")));
});

nodes.registerButton.addEventListener("click", async () => {
  const form = new FormData(nodes.loginForm);
  const username = String(form.get("username"));
  const password = String(form.get("password"));
  try {
    await request("/auth/register", { method: "POST", body: { username, password }, auth: false });
  } catch (error) {
    showMessage(error.message, "error");
    return;
  }
  await signIn(username, password);
});

nodes.createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(nodes.createForm);
  const options = String(form.get("options"))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const body = {
    title: String(form.get("title")),
    description: String(form.get("description")),
    options,
  };
  try {
    await request("/api/polls", { method: "POST", body });
  } catch (error) {
    showMessage(error.message, "error");
    return;
  }
  nodes.createForm.reset();
  await goToLastPage();
  showMessage("Опрос создан.", "ok");
});

nodes.prev.addEventListener("click", () => {
  state.offset = Math.max(0, state.offset - PAGE_SIZE);
  loadPolls();
});

nodes.next.addEventListener("click", () => {
  state.offset += PAGE_SIZE;
  loadPolls();
});

renderAuth();
loadPolls();