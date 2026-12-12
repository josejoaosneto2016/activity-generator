const $ = (id) => document.getElementById(id);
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
  try { return JSON.parse(localStorage.getItem(profileKey) || 'null'); }
  catch { return null; }
}
function showProfile(profile) {
  activeProfile = profile;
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
  const hasProfile = Boolean(saved?.name && saved?.email);
  const hasPassword = Boolean(saved?.passwordHash && saved?.passwordSalt);
  $('signup-name-field').hidden = hasProfile;
  $('signup-name').required = !hasProfile;
  $('signup-email').value = saved?.email || '';
  $('signup-password').autocomplete = hasPassword ? 'current-password' : 'new-password';
  $('signup-title').textContent = hasProfile ? 'Acesse seu perfil' : 'Vamos começar?';
  $('signup-description').textContent = hasPassword
    ? 'Digite seu e-mail e senha para continuar.'
    : hasProfile
      ? 'Confirme seu e-mail e defina uma senha para seu perfil.'
      : 'Crie seu perfil para preparar sua primeira atividade.';
  $('signup-submit').textContent = hasProfile ? 'Entrar' : 'Criar perfil';
}

async function derivePasswordHash(password, salt) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const hash = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, key, 256
  );
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function setPasswordVisibility(input, button, visible) {
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-label', visible ? 'Ocultar senha' : 'Mostrar senha');
}

function lockProfile() {
  profileAccessVersion += 1;
  if (restrictedDialog.open) restrictedDialog.close();
  const password = $('signup-password');
  password.value = '';
  setPasswordVisibility(password, $('signup-password-toggle'), false);
  $('signup-error').hidden = true;
  showProfile(null);
  prepareProfileAccess();
}

const restrictedDialog = $('restricted-dialog');
const restrictedForm = $('restricted-form');
const subscriberManagement = $('subscriber-management');
const ownerPage = new URLSearchParams(location.search).get('area') === 'proprietario';
let subscriberDatabase = false;
let ownerAllowed = false;

function openProfileAccess() {
  profileAccessVersion += 1;
  $('landing-screen').hidden = true;
  const profile = loadProfile();
  if (profile?.rememberAccess === true && profile.name && profile.email && profile.passwordHash && profile.passwordSalt) {
    showProfile(profile);
    openPlans();
    void restorePlan(profile);
    return;
  }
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
  window.scrollTo(0, 0);
  $('landing-title').focus();
}

lockProfile();
$('landing-plans').addEventListener('click', () => {
  openPlans();
  void restorePlan(null);
});
$('landing-quiz').addEventListener('submit', (event) => {
  event.preventDefault();
  const answer = new FormData(event.currentTarget).get('fraction');
  const feedback = $('landing-quiz-feedback');
  const correct = answer === '3/8';
  feedback.dataset.result = correct ? 'correct' : 'retry';
  feedback.textContent = correct
    ? 'Correto! São 3 fatias de um total de 8.'
    : 'Tente de novo. Pense em quantas fatias foram escolhidas e quantas há ao todo.';
});
$('landing-quiz').addEventListener('change', () => {
  const feedback = $('landing-quiz-feedback');
  feedback.textContent = '';
  delete feedback.dataset.result;
});
document.querySelectorAll('[data-open-landing]').forEach((button) => button.addEventListener('click', openLanding));
$('restricted-open').addEventListener('click', () => {
  profileAccessVersion += 1;
  openRestrictedDialog(false);
});

function openOwnerArea() {
  if (subscriberDatabase) {
    $('restricted-title').textContent = 'Área Restrita';
    $('restricted-description').textContent = 'Gerencie as assinaturas do Activity Generator.';
    restrictedForm.hidden = true;
    subscriberManagement.hidden = false;
    $('paid-email').focus();
    void manageSubscriberCards('list-subscribers');
    return;
  }
  if (!activeProfile) {
    restrictedDialog.addEventListener('close', () => {
      openProfileAccess();
      if (activeProfile) openRestrictedDialog(true);
    }, { once: true });
    restrictedDialog.close();
    return;
  }
  openRestrictedDialog(true);
}

function openRestrictedDialog(activate) {
  restrictedForm.reset();
  restrictedForm.hidden = false;
  $('subscriber-management').hidden = true;
  setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
  $('owner-fields').hidden = activate;
  $('owner-fields').disabled = activate;
  $('activation-fields').hidden = !activate;
  $('activation-fields').disabled = !activate;
  $('restricted-title').textContent = activate ? 'Área Restrita' : 'Entrar na Área Restrita';
  $('restricted-description').textContent = activate
    ? 'Após confirmar a assinatura, ative o plano para o perfil deste navegador.'
    : 'Informe seu e-mail e sua senha para acessar a Área Restrita.';
  $('restricted-submit').textContent = activate ? 'Ativar plano' : 'Entrar';
  $('restricted-error').hidden = true;
  if (!restrictedDialog.open) restrictedDialog.showModal();
  $(activate ? 'restricted-plan' : 'restricted-email').focus();
}

let restrictedRequest;
let subscriberManagementRequest;
restrictedDialog.addEventListener('close', () => {
  restrictedRequest?.abort();
  subscriberManagementRequest?.abort();
  restrictedForm.reset();
  subscriberManagement.reset();
  $('paid-registration-status').textContent = '';
  $('subscriber-cards-list').replaceChildren();
  setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
});

subscriberManagement.addEventListener('submit', (event) => {
  event.preventDefault();
  void manageSubscriberCards('register-subscriber', Object.fromEntries(new FormData(subscriberManagement)));
});

function renderSubscriberCards(subscribers) {
  const list = $('subscriber-cards-list');
  const date = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });
  list.replaceChildren();
  if (!subscribers.length) list.textContent = 'Nenhum assinante ativo.';
  for (const subscriber of subscribers) {
    const card = document.createElement('article');
    card.className = 'subscriber-list-card';
    const details = document.createElement('div');
    for (const [label, value] of [['Usuário', subscriber.username], ['E-mail', subscriber.email || 'Não informado']]) {
      const field = document.createElement('p');
      const title = document.createElement('strong');
      title.textContent = label + ': ';
      field.append(title, value);
      details.append(field);
    }
    const expiry = document.createElement('small');
    expiry.textContent = 'Vence em ' + date.format(new Date(subscriber.active_until));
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
    card.append(details, expiry, remove);
    list.append(card);
  }
}

async function manageSubscriberCards(action, data = {}) {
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
        message = 'Assinante cadastrado. A pessoa já pode pedir um código de acesso usando o nome de usuário e o e-mail cadastrados.';
      } else {
        message = 'Assinatura excluída. O acesso ao plano foi encerrado.';
      }
    }
    const { subscribers } = await send('list-subscribers');
    if (request.signal.aborted) return;
    renderSubscriberCards(subscribers);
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

restrictedForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('restricted-submit');
  const error = $('restricted-error');
  error.hidden = true;
  if (location.protocol === 'file:') {
    error.textContent = 'Abra o Activity Generator pelo endereço do servidor local para entrar na Área Restrita.';
    error.hidden = false;
    return;
  }

  const request = new AbortController();
  restrictedRequest = request;
  const activate = !$('activation-fields').disabled;
  const body = Object.fromEntries(new FormData(restrictedForm));
  if (activate) body.profileEmail = activeProfile.email;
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
    if (!response.ok || result.authorized !== true || (!activate && result.owner !== true)) {
      if (activate && response.status === 403) ownerAllowed = false;
      throw new Error(result.error || 'Não foi possível verificar o acesso.');
    }
    ownerAllowed = result.owner === true;
    if (result.subscriberDatabase === true) subscriberDatabase = true;
    if (!activate) {
      openOwnerArea();
      return;
    }
    if (!openVerifiedPlan(activeProfile, result.access)) {
      throw new Error('Não foi possível ativar o plano.');
    }
    restrictedDialog.close();
    $('welcome-user').focus();
  } catch (failure) {
    if (request.signal.aborted) return;
    error.textContent = failure instanceof SyntaxError
      ? 'O servidor da Área Restrita está indisponível.'
      : failure.message;
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

function openVerifiedPlan(profile, access) {
  if (!access || access.email !== profile.email.trim().toLowerCase() ||
      !Object.hasOwn(planLimits, access.plan) || !(access.expiresAt > Date.now())) return false;
  openWorkspace(profile, access.plan);
  return true;
}

function openWorkspace(profile, plan) {
  showProfile(profile);
  activePlan = plan;
  applyWorkspaceTheme(activePlan);
  $('account-plan').textContent = plan === 'plus' ? 'Plano Activity Generator+' : 'Plano Activity Generator';
  updateActivityUsage();
  $('landing-screen').hidden = true;
  $('signup-screen').hidden = true;
  $('activity-app').hidden = false;
  $('activity-app').inert = false;
  $('subscriber-signout').hidden = !profile.storageKey;
  window.scrollTo(0, 0);
}

const subscriberDialog = $('subscriber-dialog');
const subscriberForm = $('subscriber-form');
const subscriberError = $('subscriber-error');
const subscriberMethod = $('subscriber-method');
const subscriberCodeStatus = $('subscriber-code-status');
let subscriberRequest;
let codeRequested = false;

function updateSubscriberMethod() {
  const withCode = subscriberMethod.value === 'code';
  const showCode = withCode && codeRequested;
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

subscriberMethod.addEventListener('change', resetSubscriberCode);
for (const id of ['subscriber-username', 'subscriber-email']) $(id).addEventListener('input', resetSubscriberCode);

$('subscriber-open').addEventListener('click', () => {
  profileAccessVersion += 1;
  subscriberError.hidden = true;
  subscriberDialog.showModal();
});
subscriberDialog.addEventListener('close', () => {
  subscriberRequest?.abort();
  subscriberForm.reset();
  resetSubscriberCode();
  setPasswordVisibility($('subscriber-password'), $('subscriber-password-toggle'), false);
});

function openSubscriber(access) {
  if (!access?.userId || !Object.hasOwn(planLimits, access.plan) || !(access.expiresAt > Date.now())) return false;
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
  const action = subscriberMethod.value === 'password' ? 'password' : codeRequested ? 'verify-code' : 'request-code';
  try {
    const response = await fetch(subscriberForm.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...Object.fromEntries(new FormData(subscriberForm)), action }),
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
      subscriberCodeStatus.textContent = 'Se os dados corresponderem a uma assinatura ativa, você receberá um código por e-mail.';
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
    submit.disabled = false;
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
  if (ownerPage) {
    openRestrictedDialog(false);
    return;
  }
  restoreRememberedPlan();
  void restoreSubscriber();
}
restoreEntry();

async function restorePlan(profile) {
  if (location.protocol === 'file:') return;
  const version = profileAccessVersion;
  try {
    const response = await fetch(restrictedForm.action);
    if (!response.ok) return;
    const { access, owner, subscriberDatabase: usesDatabase } = await response.json();
    if (version === profileAccessVersion && !restrictedDialog.open) {
      subscriberDatabase = usesDatabase === true;
      ownerAllowed = owner === true;
      if (profile) openVerifiedPlan(profile, access);
    }
  } catch {
    // The public site remains available when the server cannot verify a plan.
  }
}

function restoreRememberedPlan() {
  const profile = loadProfile();
  if (profile?.rememberAccess === true && profile.name && profile.email && profile.passwordHash && profile.passwordSalt) {
    void restorePlan(profile);
  } else {
    void restorePlan(null);
  }
}

function monthlyUsageKey(year, month) {
  const key = activeProfile.storageKey || activeProfile.email.trim().toLowerCase();
  return `activity-generator-usage:${key}:${year}-${month}`;
}

function readMonthlyUsage(key) {
  return Number(localStorage.getItem(key)) || 0;
}

function readAnnualUsage(now) {
  const year = now.getFullYear();
  let used = 0;
  for (let month = 1; month <= 12; month++) {
    used += readMonthlyUsage(monthlyUsageKey(year, month));
  }
  return used;
}

function updateActivityUsage() {
  const used = readAnnualUsage(new Date());
  const limit = planLimits[activePlan];
  $('activity-usage').textContent = `${used} de ${limit} atividades usadas neste ano.`;
  const meter = $('activity-usage-meter');
  meter.max = limit;
  meter.value = Math.min(used, limit);
  meter.hidden = false;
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

$('signup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const submit = $('signup-submit');
  const error = $('signup-error');
  if (submit.disabled) return;
  const saved = loadProfile();
  const email = $('signup-email').value.trim();
  const name = saved?.name || $('signup-name').value.trim();
  const password = $('signup-password').value;
  error.hidden = true;
  if (!name || !email || password.length < 8) return;
  if (saved?.email && historyKey(email) !== historyKey(saved.email)) {
    error.textContent = 'Confira o e-mail do seu perfil.';
    error.hidden = false;
    return;
  }
  submit.disabled = true;
  const accessVersion = profileAccessVersion;
  try {
    const hasPassword = Boolean(saved?.passwordHash && saved?.passwordSalt);
    const salt = hasPassword ? Uint8Array.from(saved.passwordSalt) : crypto.getRandomValues(new Uint8Array(16));
    const passwordHash = await derivePasswordHash(password, salt);
    if (accessVersion !== profileAccessVersion) return;
    if (hasPassword && passwordHash !== saved.passwordHash) {
      error.textContent = 'Senha incorreta. Tente novamente.';
      error.hidden = false;
      return;
    }
    if (JSON.stringify(loadProfile()) !== JSON.stringify(saved)) {
      prepareProfileAccess();
      error.textContent = 'O perfil mudou em outra aba. Confira os dados e tente novamente.';
      error.hidden = false;
      return;
    }
    const profile = { name, email: saved?.email || email, passwordHash, passwordSalt: Array.from(salt), rememberAccess: true };
    localStorage.setItem(profileKey, JSON.stringify(profile));
    $('signup-password').value = '';
    showProfile(profile);
    openPlans();
    if (ownerAllowed) openRestrictedDialog(true);
    else void restorePlan(profile);
  } catch {
    if (accessVersion !== profileAccessVersion) return;
    error.textContent = 'Não foi possível verificar o perfil. Confira as permissões do navegador e tente novamente.';
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.style.display = 'block';
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => { toast.style.display = 'none'; }, 2800);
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

function renderActivity(activity, settings) {
  const labels = labelsFor(settings);
  currentActivityText = buildActivityText(activity, settings.gabarito === 'sim', settings);
  const questions = activity.questoes.map((question, index) => {
    const options = question.alternativas?.map((option, optionIndex) =>
      `<div class="option"><b>${String.fromCharCode(65 + optionIndex)})</b> <bdi>${escapeHtml(option)}</bdi></div>`
    ).join('') || `<div class="question-answer">${labels.answer}: __________________________________________________</div><div class="question-answer">___________________________________________________________</div>`;
    return `<div class="question"><strong>${index + 1}. <bdi>${escapeHtml(question.enunciado)}</bdi></strong>${renderQuestionImage(question.ilustracao)}${options}<button class="secondary question-edit" type="button" data-question-index="${index}" aria-label="Editar questão ${index + 1}">Editar</button></div>`;
  }).join('');
  const answerKey = settings.gabarito === 'sim'
    ? `<div class="answer-key"><b>${labels.key}</b><ol>${activity.questoes.map((question) => `<li><bdi>${escapeHtml(question.resposta)}</bdi></li>`).join('')}</ol></div>`
    : '';
  $('saida').innerHTML = `
    <div class="result-top"><div><h3 tabindex="-1">${labels.generated}</h3><p>${escapeHtml(settings.materia)} · ${escapeHtml(settings.ano)} · ${labels.level} ${escapeHtml(settings.nivel.toLowerCase())}</p></div><div class="actions"><button class="copy" id="copiar" type="button">${labels.copy}</button><button class="secondary" id="imprimir" type="button">Imprimir folha do aluno</button>${answerKey ? '<button class="secondary" id="imprimir-professor" type="button">Imprimir com gabarito</button>' : ''}</div></div>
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
      document.querySelector('.result').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
  button.textContent = '⏳ Criando questões…';
  const profile = activeProfile;
  try {
    const now = new Date();
    const usageKey = monthlyUsageKey(now.getFullYear(), now.getMonth() + 1);
    if (readAnnualUsage(now) >= planLimits[activePlan]) {
      throw new Error('Você atingiu o limite de atividades deste ano para este plano.');
    }
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Não foi possível gerar a atividade.');
    localStorage.setItem(usageKey, String(readMonthlyUsage(usageKey) + 1));
    if (activeProfile !== profile || !activePlan) return;
    updateActivityUsage();
    renderActivity(payload.atividade, settings);
    recentActivities.unshift({ activity: payload.atividade, settings, createdAt: new Date().toISOString() });
    recentActivities.splice(historyLimit);
    saveRecentActivities();
    renderHistory();
    $('saida').querySelector('.result-top h3').focus();
    showToast('Atividade criada! Confira as questões antes de usar.');
  } catch (error) {
    if (activeProfile === profile) {
      generationError.textContent = error.message || 'Não foi possível conectar ao servidor. Tente novamente.';
      generationError.hidden = false;
    }
  } finally {
    button.disabled = false;
    button.textContent = '✨ Gerar atividade';
  }
}

$('formulario').addEventListener('submit', generateActivity);
$('history-search').addEventListener('input', filterHistory);
$('activity-template').addEventListener('change', (event) => {
  const templates = {
    review: { quantity: 5, type: 'mistas', answerKey: 'sim' },
    practice: { quantity: 10, type: 'abertas', answerKey: 'sim' },
    assessment: { quantity: 15, type: 'mistas', answerKey: 'nao' }
  };
  const template = templates[event.target.value];
  if (!template) return;
  $(activePlan === 'plus' ? 'quantidade-plus' : 'quantidade').value = template.quantity;
  $('tipo').value = template.type;
  $('gabarito').value = template.answerKey;
});
$('assunto').addEventListener('input', updateTopicCount);
$('ir-para-criador').addEventListener('click', () => {
  $('materia').focus();
  $('criador').scrollIntoView({ behavior: 'smooth' });
});
$('limpar').addEventListener('click', () => {
  if (!recentActivities.length || !window.confirm('Excluir todas as atividades do histórico neste navegador?')) return;
  recentActivities.length = 0;
  saveRecentActivities();
  renderHistory();
  showToast('Lista limpa.');
});
