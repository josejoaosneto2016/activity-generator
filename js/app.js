const $ = (id) => document.getElementById(id);
const exampleMotion = matchMedia('(prefers-reduced-motion: no-preference)');
for (const radio of document.querySelectorAll('.example-switch input')) {
  let pulse;
  radio.addEventListener('click', () => {
    if (!exampleMotion.matches) return;
    pulse?.cancel();
    pulse = radio.closest('label').animate([
      { transform: 'scale(.97)', boxShadow: '0 0 0 0 var(--landing-accent)' },
      { transform: 'scale(1.02)', boxShadow: '0 0 0 5px transparent', offset: .55 },
      { transform: 'scale(1)' }
    ], { duration: 420, easing: 'ease-out' });
  });
}
const installButton = $('install-button');
const installHelp = $('install-help');
let installPrompt;

function showInstalledApp() {
  installPrompt = null;
  installButton.hidden = true;
  installHelp.hidden = true;
  $('install-status').textContent = 'O Activity Generator já está instalado neste dispositivo.';
}

if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
  showInstalledApp();
} else {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
  });
  window.addEventListener('appinstalled', showInstalledApp);
  installButton.addEventListener('click', async () => {
    const prompt = installPrompt;
    installPrompt = null;
    installButton.hidden = true;
    try {
      const result = await prompt.prompt();
      if (result.outcome === 'dismissed') installHelp.scrollIntoView({ block: 'nearest' });
    } catch {
      installHelp.scrollIntoView({ block: 'nearest' });
    }
  });
}
// Reserve the original header space so pinning never moves the page content.
const pageHeaders = document.querySelectorAll('.landing-header, .app > header');
const root = document.documentElement;
function pinHeader() {
  root.classList.toggle('header-pinned', window.scrollY > 0);
}
function measureHeader() {
  root.classList.remove('header-pinned');
  const header = Array.from(pageHeaders).find(item => item.offsetHeight);
  root.style.setProperty('--header-space', (header?.offsetHeight || 0) + 'px');
  pinHeader();
}
const headerObserver = new ResizeObserver(entries => {
  for (const { target } of entries) {
    if (!target.offsetHeight) continue;
    if (!root.classList.contains('header-pinned')) {
      root.style.setProperty('--header-space', target.offsetHeight + 'px');
    }
    root.style.setProperty('--header-height', target.offsetHeight + 'px');
  }
});
pageHeaders.forEach(header => headerObserver.observe(header));
window.addEventListener('scroll', pinHeader, { passive: true });
window.addEventListener('resize', measureHeader);
measureHeader();

// Track the section entering the reading area below the fixed header.
for (const header of pageHeaders) {
  const nav = header.querySelector('.header-nav');
  const items = Array.from(nav.querySelectorAll('a[href^="#"]'), link => ({
    link,
    section: $(link.hash.slice(1)).closest('section')
  }));
  let current;
  let frame;

  function updateNavigation() {
    frame = null;
    if (!nav.offsetWidth) return;
    const bottom = header.getBoundingClientRect().bottom;
    const line = bottom + Math.min(180, (innerHeight - bottom) * 0.3);
    const atEnd = scrollY + innerHeight >= root.scrollHeight - 2;
    const active = atEnd ? items.at(-1) :
      items.findLast(item => item.section.getBoundingClientRect().top <= line) || items[0];
    const { link } = active;
    if (current !== link) {
      current?.removeAttribute('aria-current');
      link.setAttribute('aria-current', 'location');
      current = link;
    }
    nav.style.setProperty('--marker-x', link.offsetLeft + 'px');
    nav.style.setProperty('--marker-width', link.offsetWidth + 'px');
  }

  function scheduleNavigation() {
    if (!frame) frame = requestAnimationFrame(updateNavigation);
  }
  const observer = new ResizeObserver(scheduleNavigation);
  observer.observe(header);
  for (const { section, link } of items) {
    observer.observe(section);
    observer.observe(link);
  }
  window.addEventListener('scroll', scheduleNavigation, { passive: true });
  window.addEventListener('resize', scheduleNavigation);
}

const landingTheme = $('landing-theme-toggle');
const landingThemeKey = 'activity-generator-landing-theme';

function setLandingTheme(dark) {
  $('landing-screen').classList.toggle('landing-dark', dark);
  landingTheme.setAttribute('aria-pressed', String(dark));
  landingTheme.title = dark ? 'Ativar tema claro' : 'Ativar tema escuro';
}

try {
  setLandingTheme(localStorage.getItem(landingThemeKey) === 'dark');
} catch {
  setLandingTheme(false);
}
landingTheme.addEventListener('click', () => {
  const dark = landingTheme.getAttribute('aria-pressed') !== 'true';
  setLandingTheme(dark);
  try { localStorage.setItem(landingThemeKey, dark ? 'dark' : 'light'); }
  catch { /* The theme still applies until the page is closed. */ }
});

let recentActivities = [];
let currentActivityText = '';
const historyLimit = 30;

const activityLabels = {
  pt: { subject: 'Assunto', year: 'Ano escolar', level: 'Nível', name: 'Nome', date: 'Data', class: 'Turma', answer: 'Resposta', key: 'GABARITO / ORIENTAÇÕES DE RESPOSTA', title: 'ATIVIDADE DE', generated: 'Atividade gerada!', copy: '▣ Copiar atividade', print: 'Imprimir' },
  en: { subject: 'Topic', year: 'Grade', level: 'Level', name: 'Name', date: 'Date', class: 'Class', answer: 'Answer', key: 'ANSWER KEY / GUIDANCE', title: 'ACTIVITY: ', generated: 'Activity generated!', copy: '▣ Copy activity', print: 'Print' },
  es: { subject: 'Tema', year: 'Curso', level: 'Nivel', name: 'Nombre', date: 'Fecha', class: 'Clase', answer: 'Respuesta', key: 'RESPUESTAS / ORIENTACIONES', title: 'ACTIVIDAD DE', generated: '¡Actividad creada!', copy: '▣ Copiar actividad', print: 'Imprimir' }
};
function labelsFor(settings) { return activityLabels[settings.idioma] || activityLabels.pt; }

const profileKey = 'activity-generator-profile';
let activeProfile = null;
let profileAccessVersion = 0;
const planLimits = { standard: 300, plus: 600 };
let activePlan = null;
function loadProfile() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(profileKey) || 'null'); }
  catch { return null; }
  if (!saved?.name || !saved?.email) return null;
  const profile = { name: saved.name, email: saved.email };
  if (Object.hasOwn(saved, 'passwordHash') || Object.hasOwn(saved, 'passwordSalt') || Object.hasOwn(saved, 'rememberAccess')) {
    try { localStorage.setItem(profileKey, JSON.stringify(profile)); }
    catch { /* The profile can still be read when browser storage is full. */ }
  }
  return profile;
}
const backupOption = $('allow-vireonix');
function backupKey() {
  return activeProfile?.storageKey ? 'activity:vireonix:v1:' + activeProfile.storageKey : null;
}

function restoreBackupOption() {
  const key = backupKey();
  backupOption.checked = false;
  if (!key) return;
  try { backupOption.checked = localStorage.getItem(key) === 'yes'; }
  catch { /* Sem armazenamento, a escolha fica restrita à sessão. */ }
}

backupOption.addEventListener('change', () => {
  const key = backupKey();
  if (!key) return;
  try {
    if (backupOption.checked) localStorage.setItem(key, 'yes');
    else localStorage.removeItem(key);
  } catch {
    showToast('O navegador não salvou a preferência. A alteração vale apenas nesta sessão.');
  }
});
window.addEventListener('storage', event => {
  if (event.key === null || event.key === backupKey()) restoreBackupOption();
});

function showProfile(profile) {
  activeProfile = profile;
  restoreBackupOption();
  activePlan = null;
  applyWorkspaceTheme(null);
  $('activity-app').hidden = true;
  $('activity-app').inert = true;
  $('generation-error').hidden = true;
  const name = profile?.name?.trim();
  $('account-name').textContent = name ? `Olá, ${name}` : 'Seu espaço de aprendizagem';
  $('account-avatar').textContent = name
    ? name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR')
    : 'AG';
  const storageKey = profile?.storageKey || profile?.email;
  recentActivities = storageKey ? loadRecentActivities(storageKey) : [];
  $('history-search').value = '';
  currentActivityText = '';
  $('saida').replaceChildren();
  $('saida').hidden = true;
  $('saida').parentElement.hidden = true;
  renderHistory();
}

function applyWorkspaceTheme(plan) {
  const isPlus = plan === 'plus';
  document.body.classList.toggle('workspace-plus', isPlus);
  const logo = $('workspace-logo');
  logo.src = isPlus ? './logo-activity-generator-plus-transparent.png' : './logo-activity-generator-transparent.png';
  logo.alt = isPlus ? 'Activity Generator+' : 'Activity Generator';
  $('quantidade').hidden = $('quantidade').disabled = isPlus;
  $('quantidade-plus').hidden = $('quantidade-plus').disabled = !isPlus;
  $('quantidade-hint').hidden = !isPlus;
  $('quantidade-label').htmlFor = isPlus ? 'quantidade-plus' : 'quantidade';
  const tier = isPlus ? 'plus' : 'standard';
  const options = globalThis.activityOptions;
  const language = $('idioma');
  if (options && language.dataset.plan !== tier) {
    const previousLanguage = language.value;
    const languages = options.languages[tier];
    language.replaceChildren(...Object.entries(languages).map(([code, name]) => new Option(name, code)));
    language.value = Object.hasOwn(languages, previousLanguage) ? previousLanguage : 'pt';
    language.dataset.plan = tier;

    const subject = $('materia');
    const previousSubject = subject.value;
    const subjects = options.subjects[tier];
    subject.replaceChildren(...subjects.map((name) => new Option(name)));
    subject.value = subjects.includes(previousSubject) ? previousSubject : subjects[0];

    const grade = $('ano');
    const previousGrade = grade.value;
    const grades = options.grades[tier];
    grade.replaceChildren(...grades.map((name) => new Option(name)));
    grade.value = grades.includes(previousGrade) ? previousGrade : (
      isPlus ? '5º ano do Ensino Fundamental' : '5º Ano'
    );

    const type = $('tipo');
    const previousType = type.value;
    const types = Object.entries(options.questionTypes);
    const choices = isPlus ? types.concat(types.map(([id, label]) => [id + '-imagem', label + ' com imagens'])) : types;
    type.replaceChildren(...choices.map(([id, label]) => new Option(label, id)));
    type.value = choices.some(([id]) => id === previousType) ? previousType : 'mistas';
  }
  updateTopicCount();
}

function updateTopicCount() {
  const topic = $('assunto');
  $('topic-count').textContent = `${topic.value.length.toLocaleString('pt-BR')} / ${topic.maxLength.toLocaleString('pt-BR')}`;
}

function historyKey(email) {
  return `activity-generator-history:${email.trim().toLocaleLowerCase('pt-BR')}`;
}

function loadRecentActivities(email) {
  try {
    const items = JSON.parse(localStorage.getItem(historyKey(email)) || '[]');
    return Array.isArray(items) ? items.filter((item) => item?.activity && item?.settings).slice(0, historyLimit) : [];
  } catch { return []; }
}

function saveRecentActivities() {
  const profile = activeProfile;
  const storageKey = profile?.storageKey || profile?.email;
  if (!storageKey) return;
  try { localStorage.setItem(historyKey(storageKey), JSON.stringify(recentActivities.slice(0, historyLimit))); }
  catch { showToast('Atividade criada, mas não foi possível salvar a lista neste navegador.'); }
}
function prepareProfileAccess() {
  const saved = loadProfile();
  const hasProfile = Boolean(saved);
  $('signup-name').value = saved?.name || '';
  $('signup-email').value = saved?.email || '';
  $('signup-title').textContent = hasProfile ? 'Edite seu perfil local' : 'Crie seu perfil local';
}

function setPasswordVisibility(input, button, visible) {
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-label', (visible ? 'Ocultar ' : 'Mostrar ') + (button.dataset.label || 'senha'));
}

function lockProfile() {
  profileAccessVersion += 1;
  if (restrictedDialog.open) restrictedDialog.close();
  $('signup-error').hidden = true;
  showProfile(null);
  prepareProfileAccess();
}

const restrictedDialog = $('restricted-dialog');
const restrictedForm = $('restricted-form');
const subscriberManagement = $('subscriber-management');
function openProfileAccess() {
  profileAccessVersion += 1;
  $('landing-screen').hidden = true;
  prepareProfileAccess();
  $('signup-screen').hidden = false;
  $('signup-title').focus();
}

function openPlans() {
  profileAccessVersion += 1;
  $('landing-screen').hidden = false;
  $('signup-screen').hidden = true;
  $('plans-title').focus({ preventScroll: true });
  $('plans-title').scrollIntoView({ block: 'start' });
}

function openLanding() {
  lockProfile();
  $('signup-screen').hidden = true;
  $('landing-screen').hidden = false;
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  $('landing-title').focus();
}

lockProfile();
$('landing-plans').addEventListener('click', openPlans);
const landingVideo = document.querySelector('.landing-video');
if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  landingVideo.autoplay = true;
}
document.querySelectorAll('[data-open-landing]').forEach((button) => button.addEventListener('click', openLanding));

let dashboardRequest;
const releaseInput = $('release-input');
const releaseSave = $('release-save');
const releaseStatus = $('release-status');
let releaseRequest;
let releaseSaving = false;

function showReleaseEstimate(estimate) {
  for (const element of document.querySelectorAll('.release-estimate')) {
    element.hidden = !estimate;
    element.textContent = estimate ? 'Prazo estimado de liberação após o envio do comprovante: ' + estimate : '';
  }
}

async function loadReleaseEstimate(editing = false) {
  if (releaseSaving) return;
  releaseRequest?.abort();
  const request = new AbortController();
  releaseRequest = request;
  if (editing) {
    releaseInput.disabled = releaseSave.disabled = true;
    releaseStatus.textContent = 'Consultando o prazo…';
  }
  try {
    const response = await fetch('/api/release-estimate', { signal: request.signal });
    const data = await response.json();
    if (request.signal.aborted) return;
    if (!response.ok || typeof data.estimate !== 'string') throw new Error();
    showReleaseEstimate(data.estimate);
    if (editing) {
      releaseInput.value = data.estimate;
      releaseStatus.textContent = data.estimate ? '' : 'Nenhum prazo configurado.';
      releaseInput.disabled = releaseSave.disabled = false;
    }
  } catch {
    if (editing && !request.signal.aborted) {
      releaseStatus.textContent = 'Não foi possível consultar o prazo. Use Atualizar para tentar novamente.';
    }
  }
}
void loadReleaseEstimate();

releaseSave.addEventListener('click', async () => {
  releaseRequest?.abort();
  releaseSaving = true;
  releaseInput.disabled = releaseSave.disabled = true;
  releaseStatus.textContent = 'Salvando…';
  try {
    const response = await fetch(restrictedForm.action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save-release-estimate', estimate: releaseInput.value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    showReleaseEstimate(data.estimate);
    releaseInput.value = data.estimate;
    releaseStatus.textContent = data.estimate ? 'Prazo salvo e exibido no site.' : 'Prazo ocultado no site.';
  } catch (error) {
    releaseStatus.textContent = error.message || 'Não foi possível salvar o prazo.';
  } finally {
    releaseSaving = false;
    releaseInput.disabled = releaseSave.disabled = false;
  }
});
releaseInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    releaseSave.click();
  }
});
const dashboardTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
});

function displayDashboard(data, status) {
  const { today, openrouter, vireonix } = data;
  const percent = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
  $('usage-today').textContent = today ?? '—';
  $('usage-router').textContent = openrouter ? openrouter.remaining + ' de ' + openrouter.limit : '—';
  $('usage-backup').textContent = vireonix ? percent(vireonix.overall) : '—';
  $('usage-breakdown').textContent = vireonix
    ? 'Entrada ' + percent(vireonix.input) + ' · Saída ' + percent(vireonix.output) +
      (vireonix.reset ? ' · Renova em ' + dashboardTime.format(vireonix.reset) : '')
    : '';
  const routerBar = $('usage-router-bar');
  routerBar.hidden = !openrouter?.limit;
  if (openrouter?.limit) {
    routerBar.max = openrouter.limit;
    routerBar.value = openrouter.remaining;
  }
  $('usage-backup-bar').hidden = !vireonix;
  if (vireonix) $('usage-backup-bar').value = vireonix.overall;
  $('usage-status').textContent = status;
}

async function refreshDashboard() {
  dashboardRequest?.abort();
  const request = new AbortController();
  dashboardRequest = request;
  $('usage-refresh').disabled = true;
  displayDashboard({}, 'Consultando as cotas…');
  try {
    const response = await fetch(restrictedForm.action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'dashboard' }), signal: request.signal
    });
    const data = await response.json();
    if (request.signal.aborted || !restrictedDialog.open) return;
    if (!response.ok) {
      displayDashboard({}, data.error || 'Painel indisponível. Tente atualizar.');
      return;
    }
    const missing = data.today == null || !data.openrouter || !data.vireonix;
    displayDashboard(data, 'Consulta em ' + dashboardTime.format(data.checkedAt) + ' (Brasília).' +
      (missing ? ' O traço indica um dado indisponível.' : ''));
  } catch {
    if (!request.signal.aborted) displayDashboard({}, 'Não foi possível consultar o painel. Tente atualizar.');
  } finally {
    if (dashboardRequest === request) $('usage-refresh').disabled = false;
  }
}
$('usage-refresh').addEventListener('click', () => {
  void loadReleaseEstimate(true);
  void refreshDashboard();
  void manageSubscriberCards('list-subscribers');
});

function openOwnerArea() {
  void loadReleaseEstimate(true);
  $('restricted-title').textContent = 'Área Restrita';
  $('restricted-description').textContent = 'Acompanhe as atividades, consulte as cotas e gerencie assinaturas.';
  restrictedForm.hidden = true;
  subscriberManagement.hidden = false;
  $('owner-signout').focus({ preventScroll: true });
  restrictedDialog.scrollTop = 0;
  void refreshDashboard();
  void manageSubscriberCards('list-subscribers');
}

const loginDescription = $('restricted-description').textContent;
function openRestrictedDialog() {
  $('restricted-description').textContent = loginDescription;
  restrictedForm.reset();
  restrictedForm.hidden = false;
  $('subscriber-management').hidden = true;
  setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
  $('restricted-error').hidden = true;
  if (!restrictedDialog.open) restrictedDialog.showModal();
  $('restricted-email').focus();
}

let restrictedRequest;
let subscriberManagementRequest;
restrictedDialog.addEventListener('close', () => {
  dashboardRequest?.abort();
  displayDashboard({}, '');
  restrictedRequest?.abort();
  subscriberManagementRequest?.abort();
  $('owner-login-help').open = false;
  restrictedForm.reset();
  subscriberManagement.reset();
  $('paid-registration-status').textContent = '';
  $('subscriber-cards-list').replaceChildren();
  ownerSearch.value = '';
  $('owner-results').textContent = '';
  setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
});

subscriberManagement.addEventListener('submit', (event) => {
  event.preventDefault();
  void manageSubscriberCards('register-subscriber', Object.fromEntries(new FormData(subscriberManagement)));
});

const passwordDialog = $('password-dialog');
const passwordForm = $('owner-password-form');
let passwordTarget;
$('cancel-password').addEventListener('click', () => passwordDialog.close());
passwordDialog.addEventListener('close', () => {
  passwordForm.reset();
  for (const button of passwordForm.querySelectorAll('.password-toggle')) {
    setPasswordVisibility($(button.getAttribute('aria-controls')), button, false);
  }
  passwordTarget = null;
});
passwordDialog.addEventListener('cancel', event => {
  if ($('save-password').disabled) event.preventDefault();
});
passwordForm.addEventListener('submit', async event => {
  event.preventDefault();
  const save = $('save-password');
  const error = $('owner-password-error');
  if (save.disabled || !passwordTarget) return;
  const password = $('new-subscriber-password').value;
  if (password.trim().length < 12 || password !== $('confirm-subscriber-password').value) {
    error.textContent = 'Use pelo menos 12 caracteres e repita a mesma senha.';
    return;
  }
  const { userId, email, feedback } = passwordTarget;
  save.disabled = $('cancel-password').disabled = true;
  error.textContent = 'Salvando…';
  try {
    const response = await fetch(passwordForm.action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save-subscriber-password', userId, email, password })
    });
    const result = await response.json();
    if (!response.ok || !result.saved) {
      error.textContent = result.error || 'Não foi possível salvar a senha.';
      return;
    }
    feedback.textContent = 'Senha salva. O assinante já pode entrar com a nova senha.';
    passwordDialog.close();
  } catch {
    error.textContent = 'Não foi possível confirmar a alteração. Verifique a conexão.';
  } finally {
    save.disabled = $('cancel-password').disabled = false;
  }
});

const limitDialog = $('limit-dialog');
const limitInput = $('limit-input');
let limitTarget;

function previewLimit() {
  const available = Math.max(0, limitInput.valueAsNumber - limitTarget.completed - limitTarget.pending);
  $('limit-preview').textContent = !limitInput.validity.valid ? 'Digite um número inteiro a partir de zero.'
    : available ? 'Saldo após a alteração: ' + available + ' atividades.'
    : 'Saldo zero. O assinante não poderá iniciar novas atividades com este saldo.';
}

function editLimit(subscriber) {
  limitTarget = subscriber;
  $('limit-account').textContent = subscriber.username + ' · ' + subscriber.email;
  $('limit-current').textContent = 'Limite atual: ' + subscriber.quota + '. Geradas: ' + subscriber.completed +
    '. Em andamento: ' + subscriber.pending + '.';
  limitInput.value = subscriber.quota;
  $('limit-default').textContent = 'Usar padrão do plano (' + planLimits[subscriber.plan] + ')';
  $('limit-error').textContent = '';
  previewLimit();
  limitDialog.showModal();
  limitInput.focus();
  limitInput.select();
}

limitInput.addEventListener('input', previewLimit);
$('limit-default').addEventListener('click', () => {
  limitInput.value = planLimits[limitTarget.plan];
  previewLimit();
});
$('limit-cancel').addEventListener('click', () => limitDialog.close());
limitDialog.addEventListener('cancel', event => {
  if ($('limit-save').disabled) event.preventDefault();
});
$('limit-form').addEventListener('submit', async event => {
  event.preventDefault();
  const save = $('limit-save');
  if (save.disabled || !limitTarget) return;
  const { user_id: userId, plan, quota: previous } = limitTarget;
  const limit = limitInput.valueAsNumber;
  if (limit === previous) return limitDialog.close();
  if (subscriberManagementRequest && !subscriberManagementRequest.signal.aborted) {
    $('limit-error').textContent = 'Aguarde a atualização da lista e salve novamente.';
    return;
  }
  save.disabled = limitInput.disabled = $('limit-cancel').disabled = $('limit-default').disabled = true;
  $('limit-error').textContent = 'Salvando…';
  try {
    const response = await fetch(subscriberManagement.action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'set-subscriber-limit', userId, plan, previous, limit })
    });
    const result = await response.json();
    if (!response.ok || !result.saved) {
      $('limit-error').textContent = result.error || 'Não foi possível salvar o limite.';
      return;
    }
    limitDialog.close();
    await manageSubscriberCards('list-subscribers', {}, { userId, limit });
  } catch {
    $('limit-error').textContent = 'Não foi possível confirmar a alteração. Atualize o painel.';
  } finally {
    save.disabled = limitInput.disabled = $('limit-cancel').disabled = $('limit-default').disabled = false;
  }
});

function subscriberUsage(subscriber) {
  const usage = document.createElement('section');
  usage.className = 'subscriber-usage';
  const title = document.createElement('strong');
  const plan = subscriber.plan === 'plus' ? 'Plus' : 'Padrão';
  title.textContent = plan + ' · ' + subscriber.quota + ' atividades em ' + subscriber.usage_year;
  const counts = document.createElement('div');
  for (const [label, value] of [['Geradas', subscriber.completed], ['Disponíveis', subscriber.remaining]]) {
    const stat = document.createElement('span');
    const number = document.createElement('b');
    number.textContent = value;
    stat.append(label + ' ', number);
    counts.append(stat);
  }
  const bar = document.createElement('progress');
  bar.max = subscriber.quota || 1;
  bar.hidden = subscriber.quota === 0;
  bar.value = Math.min(subscriber.completed, subscriber.quota);
  bar.setAttribute('aria-label', 'Atividades geradas por ' + subscriber.username);
  usage.append(title, counts, bar);
  if (subscriber.pending > 0) {
    const pending = document.createElement('small');
    pending.textContent = 'Em andamento: ' + subscriber.pending + '. Já descontadas do saldo disponível.';
    usage.append(pending);
  }
  return usage;
}

const subscriptionDialog = $('subscription-dialog');
const subscriptionDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
let subscriptionTarget;

function editSubscription(subscriber) {
  subscriptionTarget = subscriber;
  $('subscription-account').textContent = subscriber.username + ' · ' + subscriber.email;
  $('subscription-plan').value = subscriber.plan;
  $('subscription-expiry').value = subscriptionDate.format(new Date(subscriber.active_until));
  $('subscription-status').textContent = '';
  subscriptionDialog.showModal();
  $('subscription-plan').focus();
}

$('subscription-cancel').addEventListener('click', () => subscriptionDialog.close());
subscriptionDialog.addEventListener('cancel', event => {
  if ($('subscription-save').disabled) event.preventDefault();
});
$('subscription-form').addEventListener('submit', async event => {
  event.preventDefault();
  const save = $('subscription-save');
  if (save.disabled || !subscriptionTarget) return;
  const status = $('subscription-status');
  if (subscriberManagementRequest && !subscriberManagementRequest.signal.aborted) {
    status.textContent = 'Aguarde a atualização da lista e salve novamente.';
    return;
  }
  const { user_id: userId, plan: previousPlan, active_until: previousExpiry } = subscriptionTarget;
  const plan = $('subscription-plan').value;
  const expiry = $('subscription-expiry').value;
  const changedDate = expiry !== subscriptionDate.format(new Date(previousExpiry));
  if (!changedDate && plan === previousPlan) return subscriptionDialog.close();
  if (changedDate && expiry <= subscriptionDate.format(new Date()) &&
      !window.confirm('Essa data deixa a assinatura vencida e impede o acesso ao gerador. Deseja continuar?')) return;
  const fields = Array.from(event.currentTarget.elements);
  fields.forEach(field => { field.disabled = true; });
  status.textContent = 'Salvando…';
  try {
    const response = await fetch(subscriberManagement.action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action:'edit-subscription', userId, plan, expiry, previousPlan, previousExpiry })
    });
    const result = await response.json();
    if (!response.ok || !result.saved) {
      status.textContent = result.error || 'Não foi possível salvar a assinatura.';
      return;
    }
    subscriptionDialog.close();
    await manageSubscriberCards('list-subscribers', {}, { userId, subscription: true });
  } catch {
    status.textContent = 'Não foi possível confirmar a alteração. Atualize o painel.';
  } finally {
    fields.forEach(field => { field.disabled = false; });
  }
});

const ownerSearch = $('owner-search');
for (const button of subscriberManagement.querySelectorAll('[data-jump]')) {
  button.addEventListener('click', () => {
    const target = $(button.dataset.jump);
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center' });
  });
}
ownerSearch.addEventListener('keydown', event => {
  if (event.key === 'Enter') event.preventDefault();
});
function filterSubscribers() {
  const query = ownerSearch.value.trim().toLowerCase();
  const cards = $('subscriber-cards-list').children;
  let count = 0;
  for (const card of cards) {
    card.hidden = !card.dataset.search.includes(query);
    if (!card.hidden) count++;
  }
  $('owner-results').textContent = cards.length ? (count ? count + ' de ' + cards.length + ' em exibição' : 'Nenhum resultado. Tente outro nome ou e-mail.') : '';
}
ownerSearch.addEventListener('input', filterSubscribers);

function renderSubscriberCards(subscribers, updated) {
  const list = $('subscriber-cards-list');
  const date = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });
  list.replaceChildren();
  if (!subscribers.length) list.textContent = 'Nenhuma assinatura cadastrada.';
  for (const subscriber of subscribers) {
    const card = document.createElement('article');
    card.className = 'subscriber-list-card';
    card.dataset.search = (subscriber.username + ' ' + (subscriber.email || '')).toLowerCase();
    const details = document.createElement('div');
    for (const [label, value] of [['Usuário', subscriber.username], ['E-mail', subscriber.email || 'Não informado']]) {
      const field = document.createElement('p');
      const title = document.createElement('strong');
      title.textContent = label + ': ';
      field.append(title, value);
      details.append(field);
    }
    const expiry = document.createElement('small');
    const expired = Date.parse(subscriber.active_until) <= Date.now();
    expiry.textContent = (expired ? 'Vencida em ' : 'Vence em ') + date.format(new Date(subscriber.active_until));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary subscriber-card-delete';
    remove.textContent = 'Excluir';
    remove.setAttribute('aria-label', 'Excluir assinatura de ' + subscriber.username);
    remove.addEventListener('click', () => {
      if (window.confirm('Excluir esta assinatura e encerrar o acesso ao plano?')) {
        void manageSubscriberCards('delete-subscriber', { userId: subscriber.user_id });
      }
    });
    const actions = document.createElement('div');
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    if (updated && updated.userId === subscriber.user_id && updated.limit === subscriber.quota) {
      feedback.textContent = 'Limite anual atualizado para ' + subscriber.quota + '.';
    }
    const password = document.createElement('button');
    password.type = 'button';
    password.className = 'secondary';
    password.textContent = 'Cadastrar ou redefinir senha';
    password.addEventListener('click', () => {
      passwordTarget = { userId: subscriber.user_id, email: subscriber.email, feedback };
      $('password-account').textContent = subscriber.username + ' · ' + subscriber.email;
      $('owner-password-error').textContent = '';
      feedback.textContent = '';
      passwordDialog.showModal();
      $('new-subscriber-password').focus();
    });
    actions.className = 'subscriber-card-actions';
    const limit = document.createElement('button');
    limit.type = 'button';
    limit.className = 'secondary';
    limit.textContent = 'Alterar limite';
    limit.setAttribute('aria-label', 'Alterar limite de ' + subscriber.username);
    limit.addEventListener('click', () => editLimit(subscriber));
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'secondary';
    edit.textContent = 'Alterar plano e vencimento';
    edit.setAttribute('aria-label', 'Alterar plano e vencimento de ' + subscriber.username);
    edit.addEventListener('click', () => editSubscription(subscriber));
    actions.append(edit);
    if (!expired) actions.append(limit, password);
    actions.append(remove);
    if (updated?.subscription && updated.userId === subscriber.user_id) feedback.textContent = 'Assinatura atualizada.';
    card.append(details, expiry, subscriberUsage(subscriber), actions, feedback);
    list.append(card);
    if (updated?.userId === subscriber.user_id) (updated.subscription || expired ? edit : limit).focus();
  }
  filterSubscribers();
}

async function manageSubscriberCards(action, data = {}, updated) {
  const button = $('paid-registration-submit');
  const status = $('paid-registration-status');
  if (subscriberManagementRequest && !subscriberManagementRequest.signal.aborted) return;
  const request = new AbortController();
  subscriberManagementRequest = request;
  button.disabled = true;
  status.textContent = 'Atualizando assinantes…';
  const send = async (operation, fields = {}) => {
    const response = await fetch(subscriberManagement.action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, action: operation }), signal: request.signal
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Não foi possível atualizar os assinantes.');
    return result;
  };
  let message = '';
  try {
    if (action !== 'list-subscribers') {
      await send(action, data);
      if (request.signal.aborted) return;
      if (action === 'register-subscriber') {
        subscriberManagement.reset();
        ownerSearch.value = '';
        message = 'Assinante cadastrado. Defina a senha no cartão do assinante abaixo.';
      } else {
        message = 'Assinatura excluída. O acesso ao plano foi encerrado.';
      }
    }
    const { subscribers } = await send('list-subscribers');
    if (request.signal.aborted) return;
    renderSubscriberCards(subscribers, updated);
    status.textContent = message;
  } catch (error) {
    if (!request.signal.aborted) {
      const details = error instanceof SyntaxError ? 'O servidor de cadastro está indisponível.' : error.message;
      status.textContent = [message, details].filter(Boolean).join(' ');
    }
  } finally {
    if (subscriberManagementRequest === request) {
      subscriberManagementRequest = null;
      button.disabled = false;
    }
  }
}

restrictedForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitOwnerLogin();
});

function showDelayedSpinner(control) {
  const timer = setTimeout(() => control.classList.add('show-spinner'), 3000);
  return () => {
    clearTimeout(timer);
    control.classList.remove('show-spinner');
  };
}

const pixDialog = $('pix-dialog');
const pixReceipt = $('pix-receipt');
for (const button of document.querySelectorAll('[data-pix]')) {
  button.addEventListener('click', () => $(button.dataset.pix).click());
}
for (const button of document.querySelectorAll('.plan-pix')) {
  button.addEventListener('click', () => {
    const card = button.closest('.plan-card');
    pixDialog.classList.toggle('plan-plus', card.classList.contains('plan-plus'));
    $('pix-amount').textContent = card.querySelector('.plan-price strong').textContent;
    $('pix-plan').textContent = card.querySelector('h3').textContent;
    $('pix-form').reset();
    $('pix-filename').textContent = 'Escolher foto ou PDF';
    pixReceipt.setCustomValidity('');
    $('pix-status').textContent = '';
    pixDialog.showModal();
  });
}
$('pix-close').addEventListener('click', () => pixDialog.close());
$('pix-copy').addEventListener('click', async () => {
  const key = $('pix-email');
  try {
    await navigator.clipboard.writeText(key.textContent);
    $('pix-status').textContent = 'Chave Pix copiada.';
  } catch {
    window.getSelection().selectAllChildren(key);
    $('pix-status').textContent = 'Copie o e-mail selecionado para usar no aplicativo do banco.';
  }
});
pixReceipt.addEventListener('invalid', () => {
  pixReceipt.setCustomValidity('Escolha uma foto ou arquivo do comprovante para continuar.');
});
pixReceipt.addEventListener('change', () => {
  pixReceipt.setCustomValidity('');
  $('pix-filename').textContent = pixReceipt.files[0]?.name || 'Escolher foto ou PDF';
});
$('pix-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const payment = pixDialog.classList.contains('plan-plus')
    ? 'do Activity Generator+'
    : 'de ' + $('pix-amount').textContent + ' pelo Activity Generator';
  const message = 'Olá! Fiz o pagamento ' + payment + '. Vou enviar o comprovante para conferência.';
  window.open('https://wa.me/5598988222276?text=' + encodeURIComponent(message), '_blank', 'noopener,noreferrer');
});

async function submitOwnerLogin() {
  const submit = $('restricted-submit');
  if (submit.disabled) return;
  const error = $('restricted-error');
  error.hidden = true;
  if (location.protocol === 'file:') {
    error.textContent = 'Abra o Activity Generator pelo endereço do servidor local para entrar na Área Restrita.';
    error.hidden = false;
    return;
  }

  const request = new AbortController();
  restrictedRequest = request;
  const body = Object.fromEntries(new FormData(restrictedForm));
  const stopSpinner = showDelayedSpinner(submit);
  submit.textContent = 'Verificando…';
  submit.disabled = true;
  try {
    const response = await fetch(restrictedForm.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: request.signal
    });
    const result = await response.json();
    if (request.signal.aborted || !restrictedDialog.open) return;
    if (!response.ok || result.authorized !== true || result.owner !== true) {
      throw new Error(result.error || 'Não foi possível verificar o acesso.');
    }
    restrictedForm.reset();
    setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
    openOwnerArea();
  } catch (failure) {
    if (request.signal.aborted) return;
    error.textContent = failure instanceof SyntaxError
      ? 'O servidor da Área Restrita está indisponível.'
      : failure.message;
    error.hidden = false;
  } finally {
    stopSpinner();
    submit.textContent = 'Entrar no painel';
    submit.disabled = false;
  }
}

function openWorkspace(profile, plan) {
  showProfile(profile);
  activePlan = plan;
  applyWorkspaceTheme(activePlan);
  document.querySelectorAll('[data-template]').forEach(item => item.setAttribute('aria-pressed', 'false'));
  updateCreator();
  $('account-plan').textContent = plan === 'plus' ? 'Plano Activity Generator+' : 'Plano Activity Generator';
  void refreshActivityUsage(profile);
  $('landing-screen').hidden = true;
  $('signup-screen').hidden = true;
  $('activity-app').hidden = false;
  $('activity-app').inert = false;
  $('subscriber-signout').hidden = !profile.storageKey;
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
}

const subscriberDialog = $('subscriber-dialog');
const subscriberForm = $('subscriber-form');
const subscriberError = $('subscriber-error');
const subscriberMethod = $('subscriber-method');
const subscriberCodeStatus = $('subscriber-code-status');
let subscriberRequest;
let codeRequested = false;

function updateSubscriberMethod() {
  const withCode = subscriberForm.elements.loginMethod.value === 'code';
  const showCode = withCode && codeRequested;
  $('login-instructions').textContent = withCode
    ? (showCode ? 'Digite o código recebido para concluir o acesso.' : 'Selecione “Enviar código” para receber um código no e-mail cadastrado.')
    : 'Use a senha fornecida pelo administrador.';
  $('subscriber-password-field').hidden = withCode;
  $('subscriber-password').disabled = withCode;
  $('subscriber-password').required = !withCode;
  $('subscriber-code-field').hidden = !showCode;
  $('subscriber-code').disabled = !showCode;
  $('subscriber-code').required = showCode;
  subscriberCodeStatus.hidden = !showCode;
  $('subscriber-submit').textContent = withCode && !showCode ? 'Enviar código' : 'Entrar';
}

function resetSubscriberCode() {
  subscriberRequest?.abort();
  codeRequested = false;
  $('subscriber-code').value = '';
  subscriberError.hidden = true;
  updateSubscriberMethod();
}

for (const help of document.querySelectorAll('.login-help')) {
  help.addEventListener('toggle', () => {
    if (help.open) help.scrollIntoView({ block: 'nearest' });
  });
}

$('owner-to-subscriber').addEventListener('click', () => {
  restrictedDialog.close();
  const url = new URL(location.href);
  url.searchParams.delete('area');
  history.replaceState(history.state, '', url);
  $('subscriber-open').click();
});

$('login-use-code').addEventListener('click', () => {
  const codeOption = subscriberMethod.querySelector('input[value="code"]');
  if (!codeOption.checked) codeOption.click();
  $('login-help').open = false;
  const next = subscriberForm.querySelector('input:enabled:invalid') || $('subscriber-submit');
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'center' });
});

subscriberMethod.addEventListener('change', () => {
  $('subscriber-password').value = '';
  setPasswordVisibility($('subscriber-password'), $('subscriber-password-toggle'), false);
  resetSubscriberCode();
});
for (const id of ['subscriber-username', 'subscriber-email']) $(id).addEventListener('input', resetSubscriberCode);

function openSubscriberLogin() {
  profileAccessVersion += 1;
  subscriberError.hidden = true;
  $('subscriber-email').value = loadProfile()?.email || '';
  resetSubscriberCode();
  subscriberDialog.showModal();
  subscriberDialog.scrollTop = 0;
}
$('subscriber-open').addEventListener('click', openSubscriberLogin);
$('signup-guide-login').addEventListener('click', openSubscriberLogin);
subscriberDialog.addEventListener('close', () => {
  subscriberRequest?.abort();
  $('login-help').open = false;
  subscriberForm.reset();
  resetSubscriberCode();
  setPasswordVisibility($('subscriber-password'), $('subscriber-password-toggle'), false);
});

function openSubscriber(access) {
  if (!access?.userId || !Object.hasOwn(planLimits, access.plan) || !(access.expiresAt > Date.now())) return false;
  $('plan-expiry').textContent = new Date(access.expiresAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  openWorkspace({ name: access.name, storageKey: access.userId }, access.plan);
  return true;
}

subscriberForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (location.protocol === 'file:') {
    subscriberError.textContent = 'Para entrar, abra o Activity Generator pelo endereço do servidor local exibido ao rodar npm run dev.';
    subscriberError.hidden = false;
    return;
  }
  const submit = $('subscriber-submit');
  if (submit.disabled) return;
  const request = new AbortController();
  subscriberRequest = request;
  submit.disabled = true;
  subscriberError.hidden = true;
  const { loginMethod, ...credentials } = Object.fromEntries(new FormData(subscriberForm));
  const action = loginMethod === 'code' ? (codeRequested ? 'verify-code' : 'request-code') : 'password';
  const stopSpinner = showDelayedSpinner(submit);
  submit.textContent = action === 'request-code' ? 'Enviando…' : 'Entrando…';
  try {
    const response = await fetch(subscriberForm.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...credentials, action }),
      signal: request.signal
    });
    if (request.signal.aborted || !subscriberDialog.open) return;
    if (!response.headers.get('content-type')?.includes('application/json')) {
      subscriberError.textContent = 'O endereço aberto não respondeu à API de login. Se estiver usando o projeto localmente, abra o endereço exibido ao rodar npm run dev.';
      subscriberError.hidden = false;
      return;
    }
    const result = await response.json();
    if (request.signal.aborted || !subscriberDialog.open) return;
    if (response.ok && action === 'request-code' && result.codeRequested === true) {
      codeRequested = true;
      subscriberCodeStatus.textContent = 'Se os dados corresponderem a uma assinatura ativa, o código chegará por e-mail. Se não aparecer, confira a pasta de spam.';
      updateSubscriberMethod();
      $('subscriber-code').focus();
      return;
    }
    if (!response.ok || !openSubscriber(result.access)) {
      subscriberError.textContent = result.error || 'Não foi possível entrar.';
      subscriberError.hidden = false;
      return;
    }
    subscriberDialog.close();
    $('welcome-user').focus();
  } catch {
    if (!request.signal.aborted) {
      subscriberError.textContent = 'Não foi possível conectar ao servidor. Tente novamente.';
      subscriberError.hidden = false;
    }
  } finally {
    stopSpinner();
    submit.disabled = false;
    updateSubscriberMethod();
  }
});

async function restoreSubscriber() {
  if (location.protocol === 'file:') return;
  const version = profileAccessVersion;
  try {
    const response = await fetch(subscriberForm.action);
    if (!response.ok) return;
    const { access } = await response.json();
    if (version === profileAccessVersion && !subscriberDialog.open && !restrictedDialog.open) openSubscriber(access);
  } catch {
    // Keep the public site available when the session cannot be checked.
  }
}

$('subscriber-signout').addEventListener('click', async () => {
  const button = $('subscriber-signout');
  button.disabled = true;
  try {
    const response = await fetch(subscriberForm.action, { method: 'DELETE' });
    if (!response.ok) throw new Error();
    openLanding();
  } catch {
    showToast('Não foi possível sair. Tente novamente.');
  } finally {
    button.disabled = false;
  }
});
function restoreEntry() {
  if (new URLSearchParams(location.search).get('area') === 'proprietario') {
    openRestrictedDialog();
    return;
  }
  void restoreSubscriber();
}
restoreEntry();

function updateActivityUsage({ used, limit }) {
  $('activity-usage').textContent = Math.max(0, limit - used) + ' de ' + limit + ' disponíveis';
  const meter = $('activity-usage-meter');
  meter.max = limit || 1;
  meter.value = Math.max(0, limit - used);
  meter.hidden = limit === 0;
}

async function refreshActivityUsage(profile) {
  $('activity-usage').textContent = 'Consultando o limite anual…';
  $('activity-usage-meter').hidden = true;
  try {
    const response = await fetch('/api/generate');
    const { usage } = await response.json();
    if (!response.ok || !usage) throw new Error();
    if (activeProfile === profile) updateActivityUsage(usage);
  } catch {
    if (activeProfile === profile) $('activity-usage').textContent = 'Limite anual temporariamente indisponível.';
  }
}
window.addEventListener('pagehide', lockProfile);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    openLanding();
    restoreEntry();
  }
});
document.querySelectorAll('.password-toggle').forEach((button) => {
  const password = $(button.getAttribute('aria-controls'));
  button.addEventListener('click', () => {
    setPasswordVisibility(password, button, password.type === 'password');
  });
});

$('signup-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const error = $('signup-error');
  const email = $('signup-email').value.trim();
  const name = $('signup-name').value.trim();
  error.hidden = true;
  if (!name || !email) return;
  try {
    localStorage.setItem(profileKey, JSON.stringify({ name, email }));
    openLanding();
  } catch {
    error.textContent = 'Não foi possível salvar o perfil. Confira as permissões do navegador e tente novamente.';
    error.hidden = false;
  }
});

$('footer-year').textContent = new Date().getFullYear();
if ('IntersectionObserver' in window) {
  const flightObserver = new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting) return;
    entry.target.classList.add('in-view');
    observer.disconnect();
  }, { threshold: 0.5 });
  flightObserver.observe(document.querySelector('.footer-flight'));
  const sectionObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in-view');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.2 });
  document.querySelectorAll('.landing-step, .plan-card, .plans-comparison, .plans-signup-step').forEach(section => sectionObserver.observe(section));
}

$('privacy-open').addEventListener('click', () => {
  $('profile-preferences-open').hidden = $('landing-screen').hidden;
  $('privacy-dialog').showModal();
});

$('profile-preferences-open').addEventListener('click', () => {
  $('privacy-dialog').close();
  openProfileAccess();
});

$('owner-signout').addEventListener('click', async () => {
  const button = $('owner-signout');
  button.disabled = true;
  try {
    const response = await fetch(restrictedForm.action, { method: 'DELETE' });
    if (!response.ok) throw new Error();
    restrictedDialog.close();
    showToast('Você saiu da Área Restrita.');
  } catch {
    $('paid-registration-status').textContent = 'Não foi possível encerrar a sessão. Tente novamente.';
  } finally {
    button.disabled = false;
  }
});

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => { toast.classList.remove('visible'); }, 2800);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function buildActivityText(activity, includeAnswerKey, settings) {
  const labels = labelsFor(settings);
  const lines = [
    `${labels.title} ${settings.materia.toLocaleUpperCase()}`,
    `${labels.subject}: ${settings.assunto}`,
    `${labels.year}: ${settings.ano} | ${labels.level}: ${settings.nivel}`,
    `${labels.name}: ______________________________ ${labels.date}: ____/____/______`,
    ''
  ];
  activity.questoes.forEach((question, index) => {
    lines.push(`${index + 1}. ${question.enunciado}`);
    if (question.ilustracao?.descricao) lines.push(question.ilustracao.descricao);
    question.alternativas?.forEach((option, optionIndex) => lines.push(`${String.fromCharCode(65 + optionIndex)}) ${option}`));
    if (!question.alternativas?.length) lines.push(`${labels.answer}: ______________________________________________`, '_________________________________________________________');
    lines.push('');
  });
  if (includeAnswerKey) {
    lines.push(`${labels.key}:`);
    activity.questoes.forEach((question, index) => lines.push(`${index + 1}. ${question.resposta}`));
  }
  return lines.join('\n');
}

function renderQuestionImage(image) {
  if (typeof image?.descricao !== 'string' || !Array.isArray(image.formas)) return '';
  const colors = { azul: '#2957b8', verde: '#237a55', vermelho: '#ba3042', amarelo: '#d89f22', cinza: '#374259' };
  const shapes = image.formas.map((item) => {
    if (!item) return '';
    const { forma, x, y, largura, altura, cor, texto } = item;
    if (![x, y, largura, altura].every(Number.isFinite) || !Object.hasOwn(colors, cor)) return '';
    const color = colors[cor];
    if (forma === 'retangulo') return `<rect x="${x}" y="${y}" width="${largura}" height="${altura}" fill="${color}"/>`;
    if (forma === 'elipse') return `<ellipse cx="${x + largura / 2}" cy="${y + altura / 2}" rx="${largura / 2}" ry="${altura / 2}" fill="${color}"/>`;
    if (forma === 'linha') return `<line x1="${x}" y1="${y}" x2="${x + largura}" y2="${y + altura}" stroke="${color}" stroke-width="2"/>`;
    if (forma === 'texto') return `<text x="${x}" y="${y}" fill="${color}" font-size="15">${escapeHtml(texto)}</text>`;
    return '';
  }).join('');
  return `<svg class="question-image" viewBox="0 0 360 160" role="img" aria-label="${escapeHtml(image.descricao)}">${shapes}</svg>`;
}

const editIcon = '<svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4"/></svg>';
const copyIcon = '<svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 9h11v12H9z M5 15H3V3h11v2"/></svg>';
const printIcon = '<svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V3h12v6 M6 17H2V9h20v8h-4 M6 14h12v7H6z M18 12h.1"/></svg>';

function renderActivity(activity, settings) {
  const labels = labelsFor(settings);
  currentActivityText = buildActivityText(activity, settings.gabarito === 'sim', settings);
  const questions = activity.questoes.map((question, index) => {
    const options = question.alternativas?.map((option, optionIndex) =>
      `<div class="option"><b>${String.fromCharCode(65 + optionIndex)})</b> <bdi>${escapeHtml(option)}</bdi></div>`
    ).join('') || `<div class="question-answer">${labels.answer}: __________________________________________________</div><div class="question-answer">___________________________________________________________</div>`;
    return `<div class="question"><strong>${index + 1}. <bdi>${escapeHtml(question.enunciado)}</bdi></strong>${renderQuestionImage(question.ilustracao)}${options}<button class="secondary question-edit" type="button" data-question-index="${index}" aria-label="Editar questão ${index + 1}">${editIcon}Editar</button></div>`;
  }).join('');
  const answerKey = settings.gabarito === 'sim'
    ? `<div class="answer-key"><b>${labels.key}</b><ol>${activity.questoes.map((question) => `<li><bdi>${escapeHtml(question.resposta)}</bdi></li>`).join('')}</ol></div>`
    : '';
  $('saida').innerHTML = `
    <div class="result-top"><div><h3 tabindex="-1">${labels.generated}</h3><p>${escapeHtml(settings.materia)} · ${escapeHtml(settings.ano)} · ${labels.level} ${escapeHtml(settings.nivel.toLowerCase())}</p></div><div class="actions"><button class="copy" id="copiar" type="button">${copyIcon}${labels.copy}</button><button class="secondary" id="imprimir" type="button">${printIcon}Imprimir folha do aluno</button>${answerKey ? `<button class="secondary" id="imprimir-professor" type="button">${printIcon}Imprimir com gabarito</button>` : ''}</div></div>
    <div id="conteudoAtividade"><div class="print-brand"><img src="/logo-activity-generator-transparent.png" alt="Activity Generator"><span>Crie. Aprenda. Compartilhe.</span></div><div class="worksheet-title"><h2>${labels.title} ${escapeHtml(settings.materia.toLocaleUpperCase())}</h2><div><b>${labels.subject}:</b> ${escapeHtml(settings.assunto)}</div><div class="student-line">${labels.name}: __________________________________________ &nbsp; ${labels.date}: ____/____/______</div><div class="student-line">${labels.class}: __________________________</div></div>${questions}${answerKey}</div>`;
  document.querySelector('.result').hidden = false;
  $('saida').hidden = false;
  $('copiar').addEventListener('click', copyActivity);
  $('imprimir').addEventListener('click', () => printActivity(false));
  $('imprimir-professor')?.addEventListener('click', () => printActivity(true));
  $('saida').querySelectorAll('[data-question-index]').forEach((button) => {
    button.addEventListener('click', () => editQuestion(activity, settings, Number(button.dataset.questionIndex)));
  });
}

function printActivity(withAnswers) {
  document.body.classList.toggle('print-with-answers', withAnswers);
  window.print();
}

window.addEventListener('afterprint', () => document.body.classList.remove('print-with-answers'));

function editQuestion(activity, settings, index) {
  const dialog = $('question-editor');
  const form = $('question-editor-form');
  const error = $('question-editor-error');
  const question = activity.questoes[index];
  const multipleChoice = question.alternativas.length > 0;
  $('question-statement').value = question.enunciado;
  $('question-options-field').hidden = !multipleChoice;
  $('question-options').value = question.alternativas.join('\n');
  $('question-answer').value = question.resposta;
  error.hidden = true;
  form.onsubmit = (event) => {
    event.preventDefault();
    const enunciado = $('question-statement').value.trim();
    const resposta = $('question-answer').value.trim();
    const alternativas = multipleChoice ? $('question-options').value.split('\n').map((option) => option.trim()).filter(Boolean) : [];
    if (!enunciado || !resposta || (multipleChoice && (alternativas.length !== 4 || new Set(alternativas.map((option) => option.toLocaleLowerCase())).size !== 4))) {
      error.textContent = 'Preencha o enunciado e o gabarito. Questões de múltipla escolha precisam de quatro alternativas diferentes.';
      error.hidden = false;
      return;
    }
    Object.assign(question, { enunciado, resposta, alternativas });
    saveRecentActivities();
    dialog.close();
    renderActivity(activity, settings);
    $('saida').querySelectorAll('[data-question-index]')[index].focus();
    showToast('Questão atualizada.');
  };
  dialog.showModal();
}

async function copyActivity() {
  try {
    await navigator.clipboard.writeText(currentActivityText);
    showToast('Atividade copiada! Agora cole no Word.');
  } catch {
    const textArea = document.createElement('textarea');
    textArea.value = currentActivityText;
    document.body.append(textArea);
    textArea.select();
    document.execCommand('copy');
    textArea.remove();
    showToast('Atividade copiada! Agora cole no Word.');
  }
}

function renderHistory() {
  $('historico').innerHTML = recentActivities.length
    ? recentActivities.map((item, index) => `<article><button class="history-card" type="button" data-history-index="${index}"><strong>${escapeHtml(item.settings.materia)} · ${escapeHtml(item.settings.assunto)}</strong><span>${escapeHtml(item.settings.ano)} · ${escapeHtml(new Date(item.createdAt).toLocaleString('pt-BR'))}</span><span class="history-open">Abrir atividade →</span></button><button class="secondary" type="button" data-history-remove="${index}" aria-label="Excluir atividade ${escapeHtml(item.settings.assunto)}">Excluir</button></article>`).join('')
    : '<span class="history-empty">Suas atividades recentes aparecerão aqui.</span>';
  $('historico').querySelectorAll('[data-history-index]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = recentActivities[Number(button.dataset.historyIndex)];
      if (!item) return;
      renderActivity(item.activity, item.settings);
      document.querySelector('.result').scrollIntoView({ block: 'start' });
    });
  });
  $('historico').querySelectorAll('[data-history-remove]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!window.confirm('Excluir esta atividade do histórico?')) return;
      recentActivities.splice(Number(button.dataset.historyRemove), 1);
      saveRecentActivities();
      renderHistory();
      $('historico').querySelector('[data-history-index]')?.focus();
    });
  });
  filterHistory();
}

function filterHistory() {
  const query = $('history-search').value.trim().toLocaleLowerCase('pt-BR');
  $('historico').querySelectorAll('[data-history-index]').forEach((button) => {
    const { assunto, materia, ano } = recentActivities[Number(button.dataset.historyIndex)].settings;
    button.parentElement.hidden = ![assunto, materia, ano].join(' ').toLocaleLowerCase('pt-BR').includes(query);
  });
}

async function generateActivity(event) {
  event.preventDefault();
  if (!activeProfile || !activePlan) return;
  const form = $('formulario');
  if (!form.reportValidity()) return;
  const button = $('gerar');
  if (button.disabled) return;
  const generationError = $('generation-error');
  generationError.hidden = true;
  const settings = {
    materia: $('materia').value,
    idioma: $('idioma').value,
    ano: $('ano').value,
    nivel: $('nivel').value,
    assunto: $('assunto').value.trim(),
    quantidade: Number($(activePlan === 'plus' ? 'quantidade-plus' : 'quantidade').value),
    tipo: $('tipo').value,
    gabarito: $('gabarito').value
  };
  if (!settings.assunto) {
    generationError.textContent = 'Informe o assunto da atividade.';
    generationError.hidden = false;
    $('assunto').focus();
    return;
  }

  button.disabled = true;
  const stopSpinner = showDelayedSpinner(button);
  button.textContent = 'Criando questões…';
  const allowVireonix = backupOption.checked;
  const profile = activeProfile;
  try {
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...settings, allowVireonix })
    });
    const payload = await response.json();
    if (activeProfile === profile && payload.usage) updateActivityUsage(payload.usage);
    if (!response.ok) throw new Error(payload.error || 'Não foi possível gerar a atividade.');
    if (activeProfile !== profile || !activePlan) return;
    renderActivity(payload.atividade, settings);
    recentActivities.unshift({ activity: payload.atividade, settings, createdAt: new Date().toISOString() });
    recentActivities.splice(historyLimit);
    saveRecentActivities();
    renderHistory();
    const result = $('saida');
    if (matchMedia('screen and (prefers-reduced-motion: no-preference)').matches) {
      result.animate(
        [{ opacity: 0.25, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 450, easing: 'ease-out' }
      );
    }
    result.querySelector('.result-top h3').focus({ preventScroll: true });
    result.closest('.result').scrollIntoView({ block: 'start' });
    const notice = { bank: 'Atividade montada com o banco de questões.', ibge: 'Atividade criada com dados do IBGE.' };
    showToast((notice[payload.source] || 'Atividade criada!') + ' Confira as questões antes de usar.');
  } catch (error) {
    if (activeProfile === profile) {
      generationError.textContent = error.message || 'Não foi possível conectar ao servidor. Tente novamente.';
      generationError.hidden = false;
    }
  } finally {
    stopSpinner();
    button.disabled = false;
    button.textContent = '✨ Gerar atividade';
  }
}

$('formulario').addEventListener('submit', generateActivity);
$('history-search').addEventListener('input', filterHistory);
function updateCreator() {
  const qty = $(activePlan === 'plus' ? 'quantidade-plus' : 'quantidade').value;
  const type = $('tipo').selectedOptions[0]?.textContent;
  $('creator-summary').textContent = [$('materia').value, $('ano').value, $('idioma').selectedOptions[0]?.textContent,
    'Nível ' + $('nivel').value, qty ? qty + (qty === '1' ? ' questão' : ' questões') : 'Escolha a quantidade',
    type, $('gabarito').value === 'sim' ? 'Com gabarito' : 'Sem gabarito'].join(' · ');
  const topics = {
    Português: ['Antônimos', 'Plural', 'Interpretação de texto'],
    Matemática: ['Frações', 'Quatro operações', 'Tabuada do 7'],
    Ciências: ['Vertebrados', 'Ciclo da água', 'Tabela periódica'],
    Geografia: ['Capitais do Brasil', 'Regiões do Brasil'],
    História: ['Brasil colonial', 'Independência do Brasil'],
    Inglês: ['Animais', 'Dias da semana']
  };
  const ideas = $('topic-ideas');
  const subject = $('materia').value;
  if (ideas.dataset.subject === subject) return;
  ideas.dataset.subject = subject;
  ideas.replaceChildren();
  for (const topic of topics[subject] || []) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = topic;
    button.addEventListener('click', () => {
      if ($('assunto').value.trim() && !confirm('Substituir o assunto atual por “' + topic + '”?')) return;
      $('assunto').value = topic;
      updateTopicCount();
      $('assunto').focus();
    });
    ideas.append(button);
  }
}
const starters = document.querySelectorAll('[data-template]');
starters.forEach(button => button.addEventListener('click', () => {
  const [quantity, type, key] = {
    review: [5,'mistas','sim'], practice: [10,'abertas','sim'], assessment: [15,'mistas','nao']
  }[button.dataset.template];
  $(activePlan === 'plus' ? 'quantidade-plus' : 'quantidade').value = quantity;
  $('tipo').value = type;
  $('gabarito').value = key;
  starters.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  updateCreator();
}));
$('formulario').addEventListener('input', event => {
  if (['quantidade','quantidade-plus','tipo','gabarito'].includes(event.target.id)) {
    starters.forEach(item => item.setAttribute('aria-pressed','false'));
  }
  if (event.target.id !== 'assunto') updateCreator();
});
$('assunto').addEventListener('input', updateTopicCount);
$('limpar').addEventListener('click', () => {
  if (!recentActivities.length || !window.confirm('Excluir todas as atividades do histórico neste navegador?')) return;
  recentActivities.length = 0;
  saveRecentActivities();
  renderHistory();
  showToast('Lista limpa.');
});
