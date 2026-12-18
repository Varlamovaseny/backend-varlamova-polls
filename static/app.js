const metaBase = document.querySelector('meta[name="api-base"]');
const apiBase = metaBase ? metaBase.content : "";
const PAGE_SIZE = 8;
const VOTE_PAGE_SIZE = 10;

const state = {
  token: null,
  user: null,
  polls: [],
  offset: 0,
  total: 0,
  editingId: null,
  pollId: null,
  poll: null,
  votes: [],
  votesOffset: 0,
  votesTotal: 0,
  keepMessage: false,
};

const byId = (id) => document.getElementById(id);
const nodes = {
  message: byId("message"),
  authArea: byId("auth-area"),
  listView: byId("list-view"),
  detailView: byId("detail-view"),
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
  detailPoll: byId("detail-poll"),
  voteHint: byId("vote-hint"),
  voteForm: byId("vote-form"),
  voteOption: byId("vote-option"),
  voteEmail: byId("vote-email"),
  voteList: byId("vote-list"),
  votesTotal: byId("votes-total"),
  votesPrev: byId("votes-prev"),
  votesNext: byId("votes-next"),
  votesPageInfo: byId("votes-page-info"),
};

const fieldNames = {
  title: "Вопрос",
  description: "Пояснение",
  options: "Варианты ответа",
  status: "Статус",
  username: "Логин",
  password: "Пароль",
  option: "Вариант",
  email: "Email",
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

function lines(text) {
  return String(text)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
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

function renderAll() {
  renderAuth();
  renderPolls();
  renderDetail();
}

function dropSession() {
  state.token = null;
  state.user = null;
  state.editingId = null;
  renderAll();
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

function canManage(poll) {
  if (!state.user) return false;
  return state.user.role === "admin" || state.user.id === poll.owner_id;
}

function authorLabel(poll) {
  if (state.user && state.user.id === poll.owner_id) return "Ваш опрос";
  if (poll.owner_id) return `Автор № ${poll.owner_id}`;
  return "Автор не указан";
}

function pollParts(poll, titleTag) {
  const head = node("div", "poll-head");
  head.append(
    node(titleTag, "poll-title", poll.title),
    node("span", `pill ${poll.status}`, poll.status === "open" ? "открыт" : "закрыт"),
  );
  const parts = [head];
  if (poll.description) parts.push(node("p", "poll-text", poll.description));
  const options = node("ul", "options");
  poll.options.forEach((option) => options.append(node("li", "option", option)));
  parts.push(options);
  return parts;
}

function labeled(id, labelText, control) {
  const wrap = node("div");
  const label = node("label", "", labelText);
  label.htmlFor = id;
  control.id = id;
  wrap.append(label, control);
  return wrap;
}

function editCard(poll) {
  const card = node("li", "poll");
  const form = node("form", "edit-form");
  form.noValidate = true;

  const title = node("input");
  title.type = "text";
  title.value = poll.title;
  const description = node("input");
  description.type = "text";
  description.value = poll.description;
  const options = node("textarea");
  options.value = poll.options.join("\n");
  const status = node("select");
  [["open", "Открыт"], ["closed", "Закрыт"]].forEach(([value, text]) => {
    const option = node("option", "", text);
    option.value = value;
    status.append(option);
  });
  status.value = poll.status;

  const fields = node("div", "fields");
  fields.append(
    labeled(`edit-title-${poll.id}`, "Вопрос", title),
    labeled(`edit-description-${poll.id}`, "Пояснение", description),
    labeled(`edit-options-${poll.id}`, "Варианты ответа", options),
    labeled(`edit-status-${poll.id}`, "Статус", status),
  );

  const actions = node("div", "actions");
  const save = node("button", "primary", "Сохранить");
  save.type = "submit";
  const cancel = node("button", "secondary", "Отмена");
  cancel.type = "button";
  cancel.addEventListener("click", () => {
    state.editingId = null;
    renderPolls();
  });
  actions.append(save, cancel);
  form.append(fields, actions);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = {
      title: title.value,
      description: description.value,
      options: lines(options.value),
      status: status.value,
    };
    try {
      await request(`/api/polls/${poll.id}`, { method: "PATCH", body });
    } catch (error) {
      showMessage(error.message, "error");
      return;
    }
    state.editingId = null;
    await loadPolls();
    showMessage("Изменения сохранены.", "ok");
  });

  card.append(form);
  return card;
}

function pollCard(poll) {
  if (state.editingId === poll.id) return editCard(poll);

  const card = node("li", "poll");
  card.append(...pollParts(poll, "h3"));

  const foot = node("div", "poll-foot");
  foot.append(node("span", "", authorLabel(poll)));
  const actions = node("div", "foot-actions");

  const open = node("a", "", "Открыть");
  open.href = `#/polls/${poll.id}`;
  actions.append(open);

  if (canManage(poll)) {
    const edit = node("button", "link", "Изменить");
    edit.type = "button";
    edit.addEventListener("click", () => {
      state.editingId = poll.id;
      renderPolls();
    });
    const remove = node("button", "link danger", "Удалить");
    remove.type = "button";
    remove.addEventListener("click", () => removePoll(poll));
    actions.append(edit, remove);
  }

  foot.append(actions);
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

function renderDetail() {
  nodes.detailPoll.replaceChildren();
  if (!state.poll) return;
  const poll = state.poll;

  const card = node("li", "poll");
  card.append(...pollParts(poll, "h2"));
  const foot = node("div", "poll-foot");
  foot.append(node("span", "", authorLabel(poll)));
  card.append(foot);
  nodes.detailPoll.append(card);

  const signedIn = Boolean(state.user);
  const open = poll.status === "open";
  nodes.voteForm.hidden = !(signedIn && open);
  nodes.voteHint.hidden = signedIn && open;
  if (!signedIn) nodes.voteHint.textContent = "Чтобы проголосовать, войдите: форма входа есть на главной странице.";
  else if (!open) nodes.voteHint.textContent = "Опрос закрыт, голосовать в нём нельзя.";

  const options = poll.options.map((value) => {
    const option = node("option", "", value);
    option.value = value;
    return option;
  });
  nodes.voteOption.replaceChildren(...options);
}

function renderVotes() {
  nodes.voteList.replaceChildren();
  if (state.votes.length === 0) {
    nodes.voteList.append(node("li", "vote empty", "Голосов пока нет."));
  } else {
    state.votes.forEach((vote) => {
      const item = node("li", "vote");
      item.append(node("span", "vote-option", vote.option), node("span", "vote-email", vote.email));
      nodes.voteList.append(item);
    });
  }

  const pages = Math.max(1, Math.ceil(state.votesTotal / VOTE_PAGE_SIZE));
  const page = Math.floor(state.votesOffset / VOTE_PAGE_SIZE) + 1;
  nodes.votesTotal.textContent = state.votesTotal ? `Всего: ${state.votesTotal}` : "";
  nodes.votesPageInfo.textContent = `Страница ${page} из ${pages}`;
  nodes.votesPrev.disabled = state.votesOffset === 0;
  nodes.votesNext.disabled = state.votesOffset + VOTE_PAGE_SIZE >= state.votesTotal;
}

async function loadVotes() {
  const id = state.pollId;
  try {
    const { data, total } = await request(
      `/api/polls/${id}/votes?limit=${VOTE_PAGE_SIZE}&offset=${state.votesOffset}`,
      { auth: false },
    );
    if (state.pollId !== id) return;
    if (data.length === 0 && state.votesOffset > 0) {
      state.votesOffset = Math.max(0, state.votesOffset - VOTE_PAGE_SIZE);
      return loadVotes();
    }
    state.votes = data;
    state.votesTotal = total;
    renderVotes();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function goToLastVotesPage() {
  await loadVotes();
  const last = Math.max(0, Math.floor((state.votesTotal - 1) / VOTE_PAGE_SIZE) * VOTE_PAGE_SIZE);
  if (last !== state.votesOffset) {
    state.votesOffset = last;
    await loadVotes();
  }
}

function openList() {
  state.pollId = null;
  state.poll = null;
  nodes.detailView.hidden = true;
  nodes.listView.hidden = false;
  loadPolls();
}

async function openDetail(id) {
  state.pollId = id;
  state.poll = null;
  state.votes = [];
  state.votesOffset = 0;
  state.votesTotal = 0;
  nodes.listView.hidden = true;
  nodes.detailView.hidden = false;
  renderDetail();
  renderVotes();
  try {
    const { data } = await request(`/api/polls/${id}`, { auth: false });
    if (state.pollId !== id) return;
    state.poll = data;
  } catch (error) {
    showMessage(error.message, "error");
    state.keepMessage = true;
    location.hash = "#/";
    return;
  }
  renderDetail();
  await loadVotes();
}

function route() {
  if (state.keepMessage) state.keepMessage = false;
  else clearMessage();
  const match = location.hash.match(/^#\/polls\/(\d+)$/);
  if (match) openDetail(Number(match[1]));
  else openList();
}

async function signIn(username, password) {
  try {
    const { data } = await request("/auth/login", { method: "POST", body: { username, password }, auth: false });
    state.token = data.access_token;
    const me = await request("/auth/me");
    state.user = me.data;
    nodes.loginForm.reset();
    renderAll();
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

function onUpdate(payload) {
  if (!nodes.detailView.hidden) {
    const sameId = (value) => value === state.pollId;
    if (payload.type === "poll_deleted" && sameId(payload.id)) {
      showMessage("Этот опрос удалили.", "error");
      state.keepMessage = true;
      location.hash = "#/";
    } else if (payload.type === "poll_updated" && payload.poll && sameId(payload.poll.id)) {
      state.poll = payload.poll;
      renderDetail();
    } else if (payload.type === "vote_created" && payload.vote && sameId(payload.vote.poll_id)) {
      loadVotes();
    }
    return;
  }
  if (state.editingId === null) loadPolls();
}

function listenForUpdates() {
  if (typeof EventSource === "undefined") return;
  const source = new EventSource(apiBase + "/api/events");
  source.onmessage = (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch (error) {
      return;
    }
    onUpdate(payload);
  };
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
  const body = {
    title: String(form.get("title")),
    description: String(form.get("description")),
    options: lines(form.get("options")),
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

nodes.voteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = { option: nodes.voteOption.value, email: nodes.voteEmail.value };
  try {
    await request(`/api/polls/${state.pollId}/votes`, { method: "POST", body });
  } catch (error) {
    showMessage(error.message, "error");
    return;
  }
  nodes.voteEmail.value = "";
  await goToLastVotesPage();
  showMessage("Голос принят.", "ok");
});

nodes.prev.addEventListener("click", () => {
  state.offset = Math.max(0, state.offset - PAGE_SIZE);
  loadPolls();
});

nodes.next.addEventListener("click", () => {
  state.offset += PAGE_SIZE;
  loadPolls();
});

nodes.votesPrev.addEventListener("click", () => {
  state.votesOffset = Math.max(0, state.votesOffset - VOTE_PAGE_SIZE);
  loadVotes();
});

nodes.votesNext.addEventListener("click", () => {
  state.votesOffset += VOTE_PAGE_SIZE;
  loadVotes();
});

window.addEventListener("hashchange", route);

renderAuth();
route();
listenForUpdates();
