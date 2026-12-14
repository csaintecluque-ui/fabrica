// Évaluateur d'expressions sûr (pas d'eval) : nombres, + - * / ^, parenthèses,
// paramètres nommés, fonctions sqrt/min/max/abs/round/sin/cos/tan (degrés).
// Virgule décimale française acceptée ("2,5") ; séparateur d'arguments : ";".

const FUNCS = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  min: Math.min, max: Math.max,
  sin: (x) => Math.sin((x * Math.PI) / 180),
  cos: (x) => Math.cos((x * Math.PI) / 180),
  tan: (x) => Math.tan((x * Math.PI) / 180),
};

function tokenize(src) {
  const t = [];
  let i = 0;
  const s = src.replace(/\s+/g, ' ');
  while (i < s.length) {
    const c = s[i];
    if (c === ' ') { i++; continue; }
    if (/[0-9.,]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.,]/.test(s[j])) j++;
      const num = parseFloat(s.slice(i, j).replace(',', '.'));
      if (!isFinite(num)) throw new Error('Nombre invalide');
      t.push({ k: 'n', v: num });
      i = j;
      continue;
    }
    if (/[A-Za-zÀ-ÿ_]/.test(c)) {
      let j = i;
      while (j < s.length && /[A-Za-zÀ-ÿ_0-9]/.test(s[j])) j++;
      t.push({ k: 'id', v: s.slice(i, j) });
      i = j;
      continue;
    }
    if ('+-*/^();×÷'.includes(c)) {
      t.push({ k: 'op', v: c === '×' ? '*' : c === '÷' ? '/' : c });
      i++;
      continue;
    }
    throw new Error('Caractère inattendu « ' + c + ' »');
  }
  return t;
}

export function evalExpr(src, scope = {}) {
  const toks = tokenize(String(src));
  if (!toks.length) throw new Error('Vide');
  let p = 0;
  const peek = () => toks[p];
  const eat = (v) => {
    const x = toks[p];
    if (x && x.k === 'op' && x.v === v) { p++; return true; }
    return false;
  };
  function expr() {
    let v = term();
    for (;;) {
      if (eat('+')) v += term();
      else if (eat('-')) v -= term();
      else return v;
    }
  }
  function term() {
    let v = unary();
    for (;;) {
      if (eat('*')) v *= unary();
      else if (eat('/')) {
        const d = unary();
        if (d === 0) throw new Error('Division par zéro');
        v /= d;
      } else return v;
    }
  }
  function unary() {
    if (eat('-')) return -unary();
    if (eat('+')) return unary();
    return power();
  }
  function power() {
    const b = primary();
    if (eat('^')) return Math.pow(b, unary());
    return b;
  }
  function primary() {
    const x = peek();
    if (!x) throw new Error('Expression incomplète');
    if (x.k === 'n') { p++; return x.v; }
    if (x.k === 'id') {
      p++;
      if (eat('(')) {
        const args = [];
        if (!eat(')')) {
          do { args.push(expr()); } while (eat(';'));
          if (!eat(')')) throw new Error('Parenthèse manquante');
        }
        const f = FUNCS[x.v.toLowerCase()];
        if (!f) throw new Error('Fonction inconnue : ' + x.v);
        return f(...args);
      }
      if (x.v.toLowerCase() === 'pi') return Math.PI;
      if (Object.prototype.hasOwnProperty.call(scope, x.v)) return scope[x.v];
      throw new Error('Paramètre inconnu : ' + x.v);
    }
    if (eat('(')) {
      const v = expr();
      if (!eat(')')) throw new Error('Parenthèse manquante');
      return v;
    }
    throw new Error('Expression invalide');
  }
  const r = expr();
  if (p < toks.length) throw new Error('Expression invalide');
  if (!isFinite(r)) throw new Error('Résultat invalide');
  return r;
}

// Valeur numérique d'un champ (nombre ou expression).
export function N(v, scope, def = 0) {
  if (typeof v === 'number') return v;
  if (v === undefined || v === null || v === '') return def;
  return evalExpr(v, scope);
}

// Texte saisi → nombre si c'est un nombre simple, sinon expression (chaîne).
export function parseField(text) {
  const t = String(text).trim();
  if (/^-?\d+([.,]\d+)?$/.test(t)) return parseFloat(t.replace(',', '.'));
  return t;
}
