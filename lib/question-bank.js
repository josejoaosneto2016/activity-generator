const { randomInt } = require('node:crypto');

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function topic(settings) {
  return settings.assunto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function question(s, index, enunciado, correct, pool) {
  const open = s.tipo === 'abertas' || (s.tipo === 'mistas' && index % 2);
  const wrong = shuffled(new Set(pool.filter(item => item !== correct))).slice(0, 3);
  return { enunciado, resposta: correct, alternativas: open ? [] : shuffled([correct, ...wrong]) };
}

function pairs(s, rows, prompt) {
  if (s.withImages || rows.length < s.quantidade) return null;
  const pool = rows.map(row => row[1]);
  return { questoes: shuffled(rows).slice(0, s.quantidade).map(([word, answer], i) =>
    question(s, i, prompt.replace('{}', word), answer, pool)) };
}

const capitals = 'Acre:Rio Branco|Alagoas:Maceió|Amapá:Macapá|Amazonas:Manaus|Bahia:Salvador|Ceará:Fortaleza|Espírito Santo:Vitória|Goiás:Goiânia|Maranhão:São Luís|Mato Grosso:Cuiabá|Mato Grosso do Sul:Campo Grande|Minas Gerais:Belo Horizonte|Pará:Belém|Paraíba:João Pessoa|Paraná:Curitiba|Pernambuco:Recife|Piauí:Teresina|Rio de Janeiro:Rio de Janeiro|Rio Grande do Norte:Natal|Rio Grande do Sul:Porto Alegre|Rondônia:Porto Velho|Roraima:Boa Vista|Santa Catarina:Florianópolis|São Paulo:São Paulo|Sergipe:Aracaju|Tocantins:Palmas';
const antonyms = 'alto:baixo|alegre:triste|claro:escuro|perto:longe|quente:frio|largo:estreito|rápido:lento|seco:molhado|abrir:fechar|entrar:sair|cheio:vazio|antes:depois|fácil:difícil|forte:fraco|começo:fim|dia:noite|ganhar:perder|novo:velho|limpo:sujo|subir:descer|acordar:dormir|comprar:vender';
const plurals = 'flor:flores|papel:papéis|animal:animais|pão:pães|cão:cães|avião:aviões|mês:meses|luz:luzes|jardim:jardins|azul:azuis|livro:livros|anel:anéis|farol:faróis|país:países|fóssil:fósseis|leão:leões|mão:mãos|raiz:raízes|lápis:lápis|coração:corações|nariz:narizes|mulher:mulheres';
const animals = 'dog:cachorro|cat:gato|horse:cavalo|cow:vaca|sheep:ovelha|lion:leão|tiger:tigre|fish:peixe|bear:urso|fox:raposa|rabbit:coelho|elephant:elefante|shark:tubarão|dolphin:golfinho|whale:baleia|monkey:macaco|duck:pato|chicken:galinha|wolf:lobo|owl:coruja|snake:cobra|frog:sapo';
const groups = 'cachorro:mamíferos|baleia:mamíferos|morcego:mamíferos|golfinho:mamíferos|onça:mamíferos|sabiá:aves|pinguim:aves|galinha:aves|avestruz:aves|coruja:aves|jacaré:répteis|iguana:répteis|jabuti:répteis|jiboia:répteis|sapo:anfíbios|rã:anfíbios|salamandra:anfíbios|perereca:anfíbios|sardinha:peixes|tubarão:peixes|tilápia:peixes|salmão:peixes';
const elements = 'H:hidrogênio|He:hélio|Li:lítio|Be:berílio|B:boro|C:carbono|N:nitrogênio|O:oxigênio|F:flúor|Ne:neônio|Na:sódio|Mg:magnésio|Al:alumínio|Si:silício|P:fósforo|S:enxofre|Cl:cloro|Ar:argônio|K:potássio|Ca:cálcio|Fe:ferro|Au:ouro|Ag:prata|Cu:cobre';
const tables = [
  [/Geografia|Conhecimentos gerais/, /^(?:estados e )?capitais(?: brasileiras| do brasil| dos estados brasileiros)?$/, capitals, 'Qual é a capital do estado indicado a seguir? {}.'],
  [/Português/, /^antonimos?(?: em portugues)?$/, antonyms, 'Qual é o antônimo de “{}”?'],
  [/Português/, /^(?:singular e )?plural(?: de substantivos| das palavras)?$/, plurals, 'Escreva o plural de “{}”.'],
  [/Inglês/, /^(?:nomes de )?(?:animais|animals)(?: em ingles)?$/, animals, 'Como se traduz “{}” para o português?'],
  [/Ciências|Biologia/, /^(?:classificacao dos )?(?:animais )?vertebrados$/, groups, 'A qual grupo de vertebrados pertence o animal “{}”?'],
  [/Química|Ciências/, /^(?:tabela periodica|elementos quimicos|simbolos quimicos)$/, elements, 'Qual elemento químico é representado pelo símbolo {}?']
];

function fractions(s) {
  const options = [];
  for (let d = 2; d <= 12; d++) {
    for (let n = 1; n < d; n++) options.push([n,d]);
  }
  return { questoes: shuffled(options).slice(0,s.quantidade).map(([n,d],i) => {
    const prompt = s.withImages ? 'Observe a barra ' + (i+1) + '. Qual fração representa a parte azul?'
      : 'Uma barra tem ' + d + ' partes iguais. Quantas partes do todo, em forma de fração, representam ' + n + ' dessas partes?';
    const q = question(s,i,prompt,n+'/'+d,[d+'/'+n,(n+1)+'/'+d,n+'/'+(d+1)]);
    if (s.withImages) q.ilustracao = {
      descricao: 'Barra dividida em ' + d + ' partes iguais, com ' + n + ' em azul.',
      formas: Array.from({length:d},(_,j) => ({
        forma:'retangulo', x:10+j*Math.floor(340/d), y:45, largura:Math.floor(340/d)-2,
        altura:70, cor:j<n?'azul':'cinza', texto:''
      }))
    };
    return q;
  }) };
}

function arithmetic(s, text) {
  if (/^fracoes( simples| proprias)?$/.test(text)) return fractions(s);
  if (s.withImages) return null;
  const names = {adicao:'+',soma:'+',somar:'+',subtracao:'−',subtrair:'−',multiplicacao:'×',tabuada:'×',divisao:'÷'};
  const clean = text.replace(/ (?:de|com) (?:numeros )?naturais$/, '').replace(/^(?:contas|operacoes) de /,'');
  const times = clean.match(/^tabuada (?:do|de) (\d{1,2})$/);
  const ops = times ? ['×'] : /^(?:as )?(?:4|quatro) operacoes(?: basicas)?$|^operacoes basicas$/.test(clean)
    ? ['+','−','×','÷'] : clean.split(/,\s*| e /).map(name=>names[name]);
  if (ops.some(op=>!op)) return null;
  const year = parseInt(s.ano,10);
  const base = year <= 2 ? 10 : year <= 4 ? 50 : 100;
  const scale = {'Fácil':1,'Médio':2,'Difícil':5}[s.nivel];
  const limit = base*scale;
  const questions = new Map();
  for (let attempt=0; questions.size<s.quantidade && attempt<500; attempt++) {
    const i = questions.size;
    const op = ops[i%ops.length];
    let a = randomInt(1,limit+1), b = randomInt(1,limit+1);
    if (op==='×' || op==='÷') {
      a = times ? Number(times[1]) : randomInt(2,10*scale+1);
      b = times ? (i+1) : randomInt(1,11);
    }
    if (op==='−' && a<b) [a,b]=[b,a];
    if (op==='÷') a*=b;
    const answer = {'+':a+b,'−':a-b,'×':a*b,'÷':a/b}[op];
    const expression = a+' '+op+' '+b;
    const wrong = [answer+1,answer+2,answer+3,answer-1,answer-2,answer+10].filter(v=>v>=0).map(String);
    if (!questions.has(expression)) questions.set(expression,question(s,i,'Calcule '+expression+'.',String(answer),wrong));
  }
  return {questoes:[...questions.values()]};
}

const regions = {
  Norte: 'AC AP AM PA RO RR TO', Nordeste: 'AL BA CE MA PB PE PI RN SE',
  'Centro-Oeste': 'DF GO MT MS', Sudeste: 'ES MG RJ SP', Sul: 'PR RS SC'
};
const codes = 'AC AL AP AM BA CE ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO DF'.split(' ');
const names = capitals.split('|').map(row => row.split(':')[0]).concat('Distrito Federal');
const localStates = codes.map((sigla,i) => ({
  nome: names[i], sigla, regiao: {nome: Object.keys(regions).find(name => regions[name].split(' ').includes(sigla))}
}));

function stateQuestions(s, states) {
  const abbreviations = topic(s).includes('siglas');
  const rows = states.map(state => [state.nome, abbreviations ? state.sigla : state.regiao.nome]);
  return pairs(s, rows, abbreviations ? 'Qual é a sigla da unidade federativa {}?' : 'A qual região do Brasil pertence {}?');
}

function useStates(s) {
  return s.idioma === 'pt' && !s.withImages && ['Geografia','Conhecimentos gerais'].includes(s.materia)
    && /^(?:estados(?: e regioes)?|regioes|siglas dos estados|unidades federativas)(?: do brasil| brasileiras| brasileiros)?$/.test(topic(s));
}

async function fromIBGE(s) {
  if (!useStates(s)) return null;
  const response = await fetch('https://servicodados.ibge.gov.br/api/v1/localidades/estados', {
    signal: AbortSignal.timeout(5000), redirect: 'error'
  });
  if (!response.ok) return null;
  const states = await response.json();
  if (states.length !== 27 || !states.every(state => codes.includes(state.sigla) &&
      typeof state.nome === 'string' && Object.hasOwn(regions, state.regiao?.nome))) return null;
  return stateQuestions(s, states);
}

function create(s) {
  if (s.idioma !== 'pt') return null;
  const text = topic(s).replace(/[.!?]+$/,'');
  if (s.materia==='Matemática') return arithmetic(s,text);
  if (useStates(s)) return stateQuestions(s, localStates);
  const match = tables.find(([subject,pattern])=>subject.test(s.materia) && pattern.test(text));
  return match ? pairs(s,match[2].split('|').map(row=>row.split(':')),match[3]) : null;
}

module.exports = { create, fromIBGE };

