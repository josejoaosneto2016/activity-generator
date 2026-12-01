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

const activityLabels = {
  pt: { subject: 'Assunto', year: 'Ano escolar', level: 'Nível', name: 'Nome', date: 'Data', class: 'Turma', answer: 'Resposta', key: 'GABARITO / ORIENTAÇÕES DE RESPOSTA', title: 'ATIVIDADE DE', generated: 'Atividade gerada!', copy: '▣ Copiar atividade', print: 'Imprimir' },
  en: { subject: 'Topic', year: 'Grade', level: 'Level', name: 'Name', date: 'Date', class: 'Class', answer: 'Answer', key: 'ANSWER KEY / GUIDANCE', title: 'ACTIVITY: ', generated: 'Activity generated!', copy: '▣ Copy activity', print: 'Print' },
  es: { subject: 'Tema', year: 'Curso', level: 'Nivel', name: 'Nombre', date: 'Fecha', class: 'Clase', answer: 'Respuesta', key: 'RESPUESTAS / ORIENTACIONES', title: 'ACTIVIDAD DE', generated: '¡Actividad creada!', copy: '▣ Copiar actividad', print: 'Imprimir' }
};
function labelsFor(settings) { return activityLabels[settings.idioma] || activityLabels.pt; }

const profileKey = 'activity-generator-profile';
let activeProfile = null;
let profileAccessVersion = 0;
const planLimits = { standard: 25, plus: 50 };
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
  if (profile?.name) $('welcome-user').textContent = `Olá, ${profile.name}`;
  const storageKey = profile?.storageKey || profile?.email;
  recentActivities = storageKey ? loadRecentActivities(storageKey) : [];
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
  logo.src = isPlus ? './logo-activity-generator-plus-transparent.png' : './logo-activity-generator.png';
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
    return Array.isArray(items) ? items.filter((item) => item?.activity && item?.settings).slice(0, 5) : [];
  } catch { return []; }
}

function saveRecentActivities() {
  const profile = activeProfile;
  const storageKey = profile?.storageKey || profile?.email;
  if (!storageKey) return;
  try { localStorage.setItem(historyKey(storageKey), JSON.stringify(recentActivities.slice(0, 5))); }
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
let subscriberDatabase = false;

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
restoreRememberedPlan();
$('landing-plans').addEventListener('click', () => {
  openPlans();
  void restorePlan(null);
});
$('landing-quiz').addEventListener('submit', (event) => {
  event.preventDefault();
  const answer = new FormData(event.currentTarget).get('fraction');
  $('landing-quiz-feedback').textContent = answer === '3/8'
    ? 'Correto! São 3 fatias de um total de 8.'
    : 'Tente de novo. Pense em quantas fatias foram escolhidas e quantas há ao todo.';
});
$('landing-quiz').addEventListener('change', () => {
  $('landing-quiz-feedback').textContent = '';
});
document.querySelectorAll('[data-open-landing]').forEach((button) => button.addEventListener('click', openLanding));

$('restricted-open').addEventListener('click', () => {
  if (subscriberDatabase) {
    $('restricted-title').textContent = 'Área Restrita';
    restrictedForm.hidden = true;
    $('subscriber-management').hidden = false;
    restrictedDialog.showModal();
    return;
  }
  if (!activeProfile) {
    openProfileAccess();
    if (!activeProfile) return;
  }
  openRestrictedDialog(true);
});
$('owner-open').addEventListener('click', () => openRestrictedDialog(false));

function setOwnerAccess(allowed) {
  $('restricted-open').disabled = !allowed;
  $('owner-open').hidden = allowed;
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
  $('restricted-title').textContent = activate ? 'Área Restrita' : 'Entrar como proprietário';
  $('restricted-description').textContent = activate
    ? 'Após confirmar a assinatura, ative o plano para o perfil deste navegador.'
    : 'Entre com as credenciais do proprietário para liberar a Área Restrita.';
  $('restricted-submit').textContent = activate ? 'Ativar plano' : 'Entrar';
  $('restricted-error').hidden = true;
  restrictedDialog.showModal();
}

let restrictedRequest;
restrictedDialog.addEventListener('close', () => {
  restrictedRequest?.abort();
  restrictedForm.reset();
  setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
});

restrictedForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('restricted-submit');
  const error = $('restricted-error');
  error.hidden = true;
  if (location.protocol === 'file:') {
    error.textContent = 'Abra o clone pelo servidor local para acessar a Área Restrita.';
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
    if (!response.ok || result.authorized !== true) {
      if (activate && response.status === 403) setOwnerAccess(false);
      throw new Error(result.error || 'Não foi possível verificar o acesso.');
    }
    setOwnerAccess(result.owner === true);
    if (result.subscriberDatabase === true) subscriberDatabase = true;
    if (!activate) {
      restrictedDialog.close();
      $('restricted-open').focus();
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
  updateMonthlyUsage();
  $('landing-screen').hidden = true;
  $('signup-screen').hidden = true;
  $('activity-app').hidden = false;
  $('activity-app').inert = false;
  $('subscriber-signout').hidden = !profile.storageKey;
  window.scrollTo(0, 0);
  $('welcome-user').setAttribute('tabindex', '-1');
}

const subscriberDialog = $('subscriber-dialog');
const subscriberForm = $('subscriber-form');
const subscriberError = $('subscriber-error');
let subscriberRequest;

$('subscriber-open').addEventListener('click', () => {
  profileAccessVersion += 1;
  subscriberError.hidden = true;
  subscriberDialog.showModal();
});
subscriberDialog.addEventListener('close', () => {
  subscriberRequest?.abort();
  subscriberForm.reset();
  setPasswordVisibility($('subscriber-password'), $('subscriber-password-toggle'), false);
});

function openSubscriber(access) {
  if (!access?.userId || !Object.hasOwn(planLimits, access.plan) || !(access.expiresAt > Date.now())) return false;
  openWorkspace({ name: access.name, storageKey: access.userId }, access.plan);
  return true;
}

subscriberForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('subscriber-submit');
  if (submit.disabled) return;
  const request = new AbortController();
  subscriberRequest = request;
  submit.disabled = true;
  subscriberError.hidden = true;
  try {
    const response = await fetch(subscriberForm.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(subscriberForm))),
      signal: request.signal
    });
    const result = await response.json();
    if (request.signal.aborted || !subscriberDialog.open) return;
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
void restoreSubscriber();

async function restorePlan(profile) {
  if (location.protocol === 'file:') return;
  const version = profileAccessVersion;
  try {
    const response = await fetch(restrictedForm.action);
    if (!response.ok) return;
    const { access, owner, subscriberDatabase: usesDatabase } = await response.json();
    if (version === profileAccessVersion && !restrictedDialog.open) {
      subscriberDatabase = usesDatabase === true;
      setOwnerAccess(owner === true);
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

function monthlyUsageKey() {
  const now = new Date();
  const month = `${now.getFullYear()}-${now.getMonth() + 1}`;
  const key = activeProfile.storageKey || activeProfile.email.trim().toLowerCase();
  return `activity-generator-usage:${key}:${month}`;
}

function readMonthlyUsage(key) {
  return Number(localStorage.getItem(key)) || 0;
}

function updateMonthlyUsage() {
  const used = readMonthlyUsage(monthlyUsageKey());
  const limit = planLimits[activePlan];
  $('monthly-usage').textContent = `${used} de ${limit} atividades usadas neste mês.`;
  const meter = $('monthly-usage-meter');
  meter.max = limit;
  meter.value = Math.min(used, limit);
  meter.hidden = false;
}
window.addEventListener('pagehide', lockProfile);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    openLanding();
    restoreRememberedPlan();
    void restoreSubscriber();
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
    void restorePlan(profile);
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
  const questions = activity.questoes.map((question, index) => {
    const options = question.alternativas?.map((option, optionIndex) =>
      `<div class="option"><b>${String.fromCharCode(65 + optionIndex)})</b> <bdi>${escapeHtml(option)}</bdi></div>`
    ).join('') || `<div class="question-answer">${labels.answer}: __________________________________________________</div><div class="question-answer">___________________________________________________________</div>`;
    return `<div class="question"><strong>${index + 1}. <bdi>${escapeHtml(question.enunciado)}</bdi></strong>${renderQuestionImage(question.ilustracao)}${options}</div>`;
  }).join('');
  const answerKey = settings.gabarito === 'sim'
    ? `<div class="answer-key"><b>${labels.key}</b><ol>${activity.questoes.map((question) => `<li><bdi>${escapeHtml(question.resposta)}</bdi></li>`).join('')}</ol></div>`
    : '';
  $('saida').innerHTML = `
    <div class="result-top"><div><h3>${labels.generated}</h3><p>${escapeHtml(settings.materia)} · ${escapeHtml(settings.ano)} · ${labels.level} ${escapeHtml(settings.nivel.toLowerCase())}</p></div><div class="actions"><button class="copy" id="copiar" type="button">${labels.copy}</button><button class="secondary" id="imprimir" type="button">${labels.print}</button></div></div>
    <div id="conteudoAtividade"><div class="print-brand"><img src="/logo-activity-generator.png" alt="Activity Generator"><span>Crie. Aprenda. Compartilhe.</span></div><div class="worksheet-title"><h2>${labels.title} ${escapeHtml(settings.materia.toLocaleUpperCase())}</h2><div><b>${labels.subject}:</b> ${escapeHtml(settings.assunto)}</div><div class="student-line">${labels.name}: __________________________________________ &nbsp; ${labels.date}: ____/____/______</div><div class="student-line">${labels.class}: __________________________</div></div>${questions}${answerKey}</div>`;
  document.querySelector('.result').hidden = false;
  $('saida').hidden = false;
  $('copiar').addEventListener('click', copyActivity);
  $('imprimir').addEventListener('click', () => window.print());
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
    ? recentActivities.map((item, index) => `<button class="history-card" type="button" data-history-index="${index}"><strong>${escapeHtml(item.settings.materia)} · ${escapeHtml(item.settings.assunto)}</strong><span>${escapeHtml(item.settings.ano)} · ${escapeHtml(new Date(item.createdAt).toLocaleString('pt-BR'))}</span><span class="history-open">Abrir atividade →</span></button>`).join('')
    : '<span class="history-empty">Suas atividades recentes aparecerão aqui.</span>';
  $('historico').querySelectorAll('[data-history-index]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = recentActivities[Number(button.dataset.historyIndex)];
      if (!item) return;
      renderActivity(item.activity, item.settings);
      currentActivityText = buildActivityText(item.activity, item.settings.gabarito === 'sim', item.settings);
      document.querySelector('.result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

async function generateActivity(event) {
  event.preventDefault();
  if (!activeProfile || !activePlan) return;
  const form = $('formulario');
  if (!form.reportValidity()) return;
  const button = $('gerar');
  if (button.disabled) return;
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
  if (!settings.assunto) return;

  button.disabled = true;
  button.textContent = '⏳ Criando questões…';
  const profile = activeProfile;
  try {
    const usageKey = monthlyUsageKey();
    if (readMonthlyUsage(usageKey) >= planLimits[activePlan]) {
      throw new Error('Você atingiu o limite de atividades deste mês para este plano.');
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
    updateMonthlyUsage();
    renderActivity(payload.atividade, settings);
    currentActivityText = buildActivityText(payload.atividade, settings.gabarito === 'sim', settings);
    recentActivities.unshift({ activity: payload.atividade, settings, createdAt: new Date().toISOString() });
    recentActivities.splice(5);
    saveRecentActivities();
    renderHistory();
    showToast('Atividade criada! Confira as questões antes de usar.');
  } catch (error) {
    if (activeProfile === profile) showToast(error.message || 'Não foi possível conectar ao servidor. Tente novamente.');
  } finally {
    button.disabled = false;
    button.textContent = '✨ Gerar atividade';
  }
}

$('formulario').addEventListener('submit', generateActivity);
$('assunto').addEventListener('input', updateTopicCount);
$('ir-para-criador').addEventListener('click', () => {
  $('materia').focus();
  $('criador').scrollIntoView({ behavior: 'smooth' });
});
$('limpar').addEventListener('click', () => {
  recentActivities.length = 0;
  saveRecentActivities();
  renderHistory();
  showToast('Lista limpa.');
});
