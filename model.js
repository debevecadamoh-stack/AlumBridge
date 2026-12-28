/* Matching and scoring. Runs entirely in the browser; no data leaves the page. */
const Model = (() => {
  const DAY = 864e5;
  function parseCSV(t) {
    t = t.replace(/^\uFEFF/, ''); const out = []; let row = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"' && f === '') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; out.push(row); row = []; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); out.push(row); }
    return out.filter(r => r.some(x => x.trim() !== ''));
  }
  const COLS = {
    id: ['alumni id', 'id', 'constituent id', 'donor id'], first: ['first name', 'first', 'firstname', 'given name'],
    last: ['last name', 'last', 'lastname', 'surname'], name: ['name', 'full name', 'student name', 'donor name', 'student'],
    maiden: ['maiden name', 'maiden', 'former name', 'birth name', 'name at graduation'],
    year: ['class year', 'class', 'grad year', 'graduation year', 'class of', 'year'],
    email: ['email', 'email address', 'e mail'], phone: ['phone', 'phone number', 'mobile', 'cell'],
    zip: ['zip', 'zip code', 'zipcode', 'postal code'], reunions: ['reunions attended', 'reunions', 'events attended'],
    volunteer: ['volunteer', 'volunteered'], dnc: ['do not contact', 'dnc', 'opt out'], dead: ['deceased'],
    amount: ['amount', 'gift amount', 'donation', 'donation amount', 'gift'], date: ['donation date', 'gift date', 'date'],
    acts: ['activities', 'activity', 'clubs', 'clubs and sports'], lead: ['leadership roles', 'leadership', 'roles', 'offices']
  };
  const LABEL = { year: 'class year', amount: 'amount', date: 'donation date', acts: 'activities' };
  // Rename a file's headers using {field: original header}; used after Claude reads unfamiliar column names
  const remap = (text, map) => { const rows = parseCSV(text), h = rows[0].map(x => x.trim()), used = {}; for (const k in map) { const i = COLS[k] ? h.indexOf(map[k]) : -1; if (i >= 0) used[i] = COLS[k][0]; } rows[0] = h.map((x, i) => used[i] || 'other ' + x); return rows.map(r => r.map(c => /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c).join(',')).join('\n'); };
  const NEED = { alumni: ['alumni contact list', ['year']], donors: ['donor list', ['amount', 'date']], yearbook: ['yearbook file', ['acts']] };
  const check = (kind, text) => { try { table(text, ...NEED[kind]); return null; } catch (e) { return e.message; } };
  function table(text, what, need) {
    const rows = parseCSV(text || ''); if (rows.length < 2) throw Error(`The ${what} is empty.`);
    const head = rows[0].map(h => h.toLowerCase().replace(/[^a-z]+/g, ' ').trim()), ix = {};
    for (const k in COLS) for (const s of COLS[k]) { const i = head.indexOf(s); if (i >= 0) { ix[k] = i; break; } }
    const miss = need.filter(k => ix[k] == null).map(k => LABEL[k]);
    if (ix.name == null && (ix.first == null || ix.last == null)) miss.unshift('name (or first name and last name)');
    if (miss.length) throw Error(`The ${what} needs a column for: ${miss.join(', ')}. Columns found: ${rows[0].join(', ')}.`);
    return rows.slice(1).map(r => {
      const o = {}; for (const k in ix) o[k] = (r[ix[k]] || '').trim();
      if (!o.first && !o.last && o.name) {
        if (o.name.includes(',')) { const [l, f] = o.name.split(','); o.last = l.trim(); o.first = (f || '').trim(); }
        else { const p = o.name.replace(/\s+(jr|sr|ii|iii|iv)\.?$/i, '').split(/\s+/); o.last = p.length > 1 ? p.pop() : ''; o.first = p.join(' '); }
      }
      const y = parseInt((o.year || '').replace(/\D/g, ''), 10); o.year = y >= 1900 && y < 2100 ? y : null;
      return o;
    });
  }
  const lev = (a, b) => { if (Math.abs(a.length - b.length) > 2) return 9; let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; };
  const NICK = {}; ['william bill will billy', 'robert bob rob bobby', 'james jim jimmy', 'elizabeth liz beth betsy', 'margaret peggy maggie meg', 'katherine kathy kate katie catherine cathy', 'michael mike', 'richard rick dick', 'thomas tom', 'daniel dan danny', 'joseph joe', 'susan sue', 'patricia pat patty', 'deborah debbie deb', 'christopher chris', 'jennifer jen jenny', 'matthew matt', 'steven steve stephen', 'edward ed eddie', 'timothy tim', 'andrew andy drew', 'jessica jess', 'barbara barb', 'kenneth ken', 'donald don', 'anthony tony', 'nicholas nick', 'samantha sam', 'benjamin ben', 'alexander alex'].forEach(g => { const a = g.split(' '); a.forEach(n => NICK[n] = a[0]); });
  const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z ]/g, '').trim();
  const canon = s => { const f = norm(s).split(' ')[0]; return NICK[f] || f; };
  const zip5 = z => { const d = (z || '').split('-')[0].replace(/\D/g, ''); return d ? d.padStart(5, '0').slice(0, 5) : ''; };
  const yes = s => /^(y|yes|true|1|x)$/i.test(s || '');
  const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const sum = a => a.reduce((x, y) => x + y, 0), mean = a => a.length ? sum(a) / a.length : 0;
  function when(s) {
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s || ''); if (m) return Date.UTC(+m[1], m[2] - 1, +m[3]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s || ''); if (m) return Date.UTC(m[3].length < 3 ? (+m[3] > 50 ? 1900 : 2000) + +m[3] : +m[3], m[1] - 1, +m[2]);
    return NaN;
  }
  function solve(A, b) {
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i] || 1e-9;
      for (let r = i + 1; r < n; r++) { const k = M[r][i] / d; if (k) for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c]; }
    }
    const x = Array(n); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let c = i + 1; c < n; c++) s -= M[i][c] * x[c]; x[i] = s / (M[i][i] || 1e-9); } return x;
  }
  function scaler(X) { const p = X[0].length, mu = [], sd = []; for (let j = 0; j < p; j++) { const c = X.map(r => r[j]); mu[j] = mean(c); sd[j] = Math.sqrt(mean(c.map(v => (v - mu[j]) ** 2))) || 1; } return x => [1, ...x.map((v, j) => (v - mu[j]) / sd[j])]; }
  function fit(X, y, lam, logistic) { // ridge regression, linear or logistic (Newton steps)
    const s = scaler(X), Z = X.map(s), p = Z[0].length; let b = Array(p).fill(0);
    for (let it = 0; it < (logistic ? 12 : 1); it++) {
      const A = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => i === j && i ? lam : 0)), g = b.map((v, i) => i ? -lam * v : 0);
      Z.forEach((z, r) => { let e = 0; for (let j = 0; j < p; j++) e += z[j] * b[j]; const m = logistic ? 1 / (1 + Math.exp(-e)) : e, w = logistic ? Math.max(m * (1 - m), 1e-5) : 1, d = y[r] - m; for (let i = 0; i < p; i++) { if (!z[i]) continue; g[i] += z[i] * d; for (let j = 0; j < p; j++) A[i][j] += w * z[i] * z[j]; } });
      const st = solve(A, g); b = b.map((v, i) => v + st[i]); if (Math.max(...st.map(Math.abs)) < 1e-6) break;
    }
    const parts = x => s(x).map((v, i) => v * b[i]), lin = x => sum(parts(x));
    return { b, parts, predict: x => logistic ? 1 / (1 + Math.exp(-lin(x))) : lin(x) };
  }
  function auc(p, y) { const o = p.map((v, i) => [v, y[i]]).sort((a, b) => a[0] - b[0]); let r = 0, n1 = 0; for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let k = i; k < j; k++) if (o[k][1]) { r += (i + j + 1) / 2; n1++; } i = j; } return (r - n1 * (n1 + 1) / 2) / (n1 * (o.length - n1)); }

  function analyze(files, zips, opt = {}) {
    const links = opt.links || {}, now = opt.now || Date.now(), useHome = opt.useHome !== false;
    const A = table(files.alumni, 'alumni contact list', ['year']), D = table(files.donors, 'donor list', ['amount', 'date']), Y = table(files.yearbook, 'yearbook file', ['acts']);
    const people = A.map((r, i) => ({ i, id: r.id || '', first: r.first, last: r.last, maiden: r.maiden || '', year: r.year, email: r.email || '', phone: r.phone || '', zip: zip5(r.zip), home: zips.get(zip5(r.zip)) || null, reunions: parseInt(r.reunions, 10) || 0, volunteer: yes(r.volunteer), dnc: yes(r.dnc), dead: yes(r.dead), acts: [], lead: '', yb: false, gifts: [] }));
    const byId = new Map(), byKey = new Map(), byName = new Map(), add = (m, k, v) => { const a = m.get(k); a ? a.includes(v) || a.push(v) : m.set(k, [v]); };
    for (const p of people) { if (p.id) byId.set(p.id, p); for (const l of [p.last, p.maiden]) if (norm(l)) { add(byKey, `${norm(l)}|${canon(p.first)}|${p.year}`, p); add(byName, `${norm(l)}|${canon(p.first)}`, p); } }
    const review = new Map(), label = r => `${r.first} ${r.last}${r.year ? ', class of ' + r.year : ''}`;
    const near = r => people.filter(p => { const f = canon(p.first) === canon(r.first), fl = lev(norm(p.first), norm(r.first)) <= 2, d = Math.min(...[p.last, p.maiden].filter(Boolean).map(l => lev(norm(l), norm(r.last)))), gap = r.year && p.year ? Math.abs(p.year - r.year) : 0; return (f && d <= 2 && gap <= 1) || (fl && d === 0 && gap === 0 && r.year); }).slice(0, 6);
    const find = (r, kind) => { const k = `${kind}:${norm(r.first)}|${norm(r.last)}|${r.year || ''}`; if (links[k] != null && people[links[k]]) return [people[links[k]]]; const m = exact(r); if (m.length !== 1 && !review.has(k)) { const c = m.length ? m.slice(0, 6) : near(r); if (c.length) review.set(k, { key: k, kind, record: label(r), options: c.map(p => ({ i: p.i, text: label(p) + (p.maiden ? `, maiden name ${p.maiden}` : '') })) }); } return m; };
    const exact = r => { if (r.id && byId.has(r.id)) return [byId.get(r.id)]; const k = `${norm(r.last)}|${canon(r.first)}`; return (r.year ? byKey.get(`${k}|${r.year}`) : byName.get(k)) || []; };
    const stat = { alumni: people.length, gifts: 0, badGifts: 0, donorMiss: new Map(), donorDup: new Map(), ybRows: Y.length, ybMatched: 0, ybMiss: [], noZip: people.filter(p => !p.home).length };
    const G = [];
    for (const r of D) {
      const amt = parseFloat((r.amount || '').replace(/[$,\s]/g, '')), t = when(r.date);
      if (!(amt > 0) || isNaN(t) || t > now + DAY) { stat.badGifts++; continue; }
      const m = find(r, 'donor'), g = { amt, t, year: r.year, who: `${norm(r.first)}|${norm(r.last)}|${r.year || ''}`, zip: zip5(r.zip) };
      if (m.length === 1) { m[0].gifts.push(g); g.who = 'p' + m[0].i; g.year = g.year || m[0].year; g.home = m[0].home; } else { (m.length ? stat.donorDup : stat.donorMiss).set(g.who, `${r.first} ${r.last}${r.year ? ', class of ' + r.year : ''}`); g.home = zips.get(g.zip) || null; }
      G.push(g);
    }
    stat.gifts = G.length; if (!G.length) throw Error('No usable donations were found in the donor list. Check that amounts are numbers and dates look like 2024-05-31 or 5/31/2024.');
    for (const r of Y) { const m = find(r, 'yearbook'); if (m.length !== 1) { stat.ybMiss.push(`${r.first} ${r.last}${r.year ? ', class of ' + r.year : ''}`); continue; } const p = m[0]; stat.ybMatched++; p.yb = true; for (const a of (r.acts || '').split(/[;|]/)) { const n = a.trim(); if (n) { const c = n[0].toUpperCase() + n.slice(1).toLowerCase(); p.acts.includes(c) || p.acts.push(c); } } if (r.lead && !/^(no|none|n)$/i.test(r.lead)) p.lead = r.lead; }
    const asOf = Math.max(...G.map(g => g.t)), asY = new Date(asOf).getUTCFullYear(), span = (asOf - Math.min(...G.map(g => g.t))) / DAY / 365.25, T0 = asOf - 365 * DAY;
    const pool = people.filter(p => p.year && !p.dead && p.year < new Date(now).getFullYear()); stat.excluded = people.length - pool.length;
    const donors = pool.filter(p => p.gifts.length), overall = donors.length / pool.length;
    if (donors.length < 30 || pool.length - donors.length < 30) throw Error(`Only ${donors.length} donors could be matched to the contact list. At least 30 are needed, plus 30 alumni who haven't given, to find a pattern. Check that names and class years are written the same way in each file.`);

    // Patterns
    const known = pool.filter(p => p.yb), actN = new Map(); known.forEach(p => p.acts.forEach(a => add(actN, a, p)));
    const minN = Math.max(15, Math.round(known.length * .01));
    const activities = [...actN].filter(([, m]) => m.length >= minN).map(([name, m]) => { const d = m.filter(p => p.gifts.length), g = d.flatMap(p => p.gifts.map(x => x.amt)); return { name, members: m.length, donors: d.length, rate: d.length / m.length, avg: mean(g) }; }).sort((a, b) => b.rate - a.rate);
    const cls = new Map(); G.forEach(g => { if (g.year) { const c = cls.get(g.year) || { year: g.year, total: 0, gifts: 0, who: new Set() }; c.total += g.amt; c.gifts++; c.who.add(g.who); cls.set(g.year, c); } });
    const classes = [...cls.values()].map(c => ({ year: c.year, total: c.total, gifts: c.gifts, donors: c.who.size, avg: c.total / c.gifts })).sort((a, b) => a.year - b.year);
    const donorHomes = new Map(); G.forEach(g => g.home && donorHomes.set(g.who, g.home));

    // Model 1: who resembles a donor (ever gave), tested on people it was not trained on
    const cap = [...G.map(g => g.amt)].sort((a, b) => a - b)[Math.floor(G.length * .98)], actList = activities.map(a => a.name), homeMean = mean(pool.filter(p => p.home).map(p => Math.log(p.home)));
    const base = p => [(asY - p.year) / 10, ((asY - p.year) / 10 - 2.5) ** 2, p.lead ? 1 : 0, Math.min(p.reunions, 3), p.volunteer ? 1 : 0, p.yb ? 1 : 0, ...(useHome ? [p.home ? Math.log(p.home) : homeMean] : [])];
    const fx = p => [...base(p), ...actList.map(a => p.acts.includes(a) ? 1 : 0)], X = pool.map(fx), y = pool.map(p => p.gifts.length ? 1 : 0), K = 5, oof = Array(pool.length);
    for (let k = 0; k < K; k++) { const tr = [], ty = []; X.forEach((x, i) => { if ((i * 7919) % K !== k) { tr.push(x); ty.push(y[i]); } }); const m = fit(tr, ty, 8, true); X.forEach((x, i) => { if ((i * 7919) % K === k) oof[i] = m.predict(x); }); }

    // Match score: which characteristics separate top donors from alumni who have never given
    const total = p => sum(p.gifts.map(g => g.amt)), topN = Math.min(donors.length, Math.max(25, Math.round(donors.length * (opt.topShare || .25))));
    const topD = [...donors].sort((a, b) => total(b) - total(a)).slice(0, topN), isTop = new Set(topD), T = pool.map((p, i) => i).filter(i => isTop.has(pool[i]) || !pool[i].gifts.length);
    const yT = T.map(i => isTop.has(pool[i]) ? 1 : 0), seen = [0, 0], fold = yT.map(v => seen[v]++ % K), raw = Array(pool.length);
    for (let k = 0; k < K; k++) { const tr = T.filter((_, j) => fold[j] !== k), m = fit(tr.map(i => X[i]), yT.filter((_, j) => fold[j] !== k), 8, true); T.forEach((i, j) => { if (fold[j] === k) raw[i] = m.predict(X[i]); }); }
    const full = fit(T.map(i => X[i]), yT, 8, true), bench = T.filter((_, j) => yT[j]).map(i => raw[i]);
    const match = v => Math.min(99, Math.round(100 * bench.filter(b => b < v).length / bench.length));
    const order = [...T.keys()].sort((a, b) => raw[T[b]] - raw[T[a]]).slice(0, Math.round(T.length * .2));
    const quality = { auc: auc(T.map(i => raw[i]), yT), topShare: sum(order.map(j => yT[j])) / topN, overall };

    // Named characteristics, compared between the two groups, and the closest top donor for each person
    const fresh = pool.filter(p => !p.gifts.length), tags = p => [...p.acts.filter(a => actList.includes(a)), ...(p.lead ? ['Leadership role'] : []), ...(p.volunteer ? ['Volunteer'] : []), ...(p.reunions ? ['Attended a reunion'] : [])];
    const share = (g, t) => { const isAct = actList.includes(t) || t === 'Leadership role', b = isAct ? g.filter(p => p.yb) : g; return b.length ? b.filter(p => tags(p).includes(t)).length / b.length : 0; };
    const traits = [...actList, 'Leadership role', 'Volunteer', 'Attended a reunion'].map(name => ({ name, top: share(topD, name), rest: share(fresh, name) })).filter(t => t.top || t.rest).sort((a, b) => (b.top - b.rest) - (a.top - a.rest));
    // One-to-one similarity: the share of two people's combined characteristics that they have in common. Rarer ones weigh more.
    const wt = Object.fromEntries(traits.map(t => [t.name, Math.log(1 / Math.min(.9, Math.max(t.rest, .02)))])), tagOf = new Map(pool.map(p => [p, tags(p)]));
    const similar = (p, d) => {
      const mine = tagOf.get(p), theirs = tagOf.get(d), both = mine.filter(t => theirs.includes(t)), gap = Math.abs(p.year - d.year), hr = p.home && d.home ? Math.abs(Math.log(p.home / d.home)) : 9;
      const got = sum(both.map(t => wt[t])) + 1.5 * Math.max(0, 1 - gap / 15) + (useHome ? Math.max(0, 1 - hr / .5) : 0);
      const all = sum([...new Set([...mine, ...theirs])].map(t => wt[t])) + 1.5 + (useHome ? 1 : 0) + (both.length ? 0 : 2.5); // class year and ZIP alone can't make a strong match
      return { v: got / all, shared: [...both.sort((a, b) => wt[b] - wt[a]), ...(gap <= 5 ? [gap ? 'graduated within 5 years' : 'same class'] : []), ...(useHome && hr < .22 ? ['similar ZIP home value'] : [])] };
    };
    const twin = p => { let best = null; for (const d of topD) { const m = similar(p, d); if (!best || m.v > best.v) best = { ...m, name: `${d.first} ${d.last}`, year: d.year }; } return best; };

    // Turn resemblance into a 12-month chance using how many first gifts arrived last year
    let nFirst = 0, risk = 0; pool.forEach((p, i) => { const f = Math.min(...p.gifts.map(g => g.t)); if (!p.gifts.length || f > T0) { risk += oof[i]; if (p.gifts.length) nFirst++; } });
    const scale = (nFirst + .5) / (risk || 1);

    // Model 2: past donors giving again, learned from the most recent 12 months
    const hist = (p, T) => { const g = p.gifts.filter(x => x.t <= T); return g.length ? [Math.min((T - Math.max(...g.map(x => x.t))) / DAY / 365, 8), Math.log(new Set(g.map(x => Math.floor((T - x.t) / DAY / 365))).size), Math.min(p.reunions, 3)] : null; };
    const H = pool.map(p => ({ h: hist(p, T0), y: p.gifts.some(g => g.t > T0) ? 1 : 0 })).filter(r => r.h), again = sum(H.map(r => r.y)), enough = H.length >= 40 && again >= 10 && H.length - again >= 10, rep = enough ? fit(H.map(r => r.h), H.map(r => r.y), 3, true) : null, flat = (again + 2) / (H.length + 5);

    // Typical gift
    const lg = p => mean(p.gifts.map(g => Math.log(Math.min(g.amt, cap)))), size = fit(donors.map(p => base(p)), donors.map(lg), 12, false), muG = mean(donors.map(lg)), lo = Math.min(...donors.map(lg));
    const names = ['era', 'era2', 'lead', 'reunions', 'volunteer', 'yb', ...(useHome ? ['home'] : []), ...actList];
    const list = pool.map((p, i) => {
      const n = p.gifts.length, last = n ? Math.max(...p.gifts.map(g => g.t)) : null;
      const chance = Math.min(.95, n ? (rep ? rep.predict(hist(p, asOf)) : flat) : oof[i] * scale);
      const gift = Math.exp(n ? (n * lg(p) + muG) / (n + 1) : Math.min(Math.log(cap), Math.max(lo, size.predict(base(p)))));
      const c = full.parts(X[i]).slice(1), era = c[0] + c[1], why = [];
      if (n) why.push([9, `Gave ${n === 1 ? 'once' : n + ' times'}, last in ${new Date(last).getUTCFullYear()}`]);
      names.forEach((k, j) => { if (c[j] < .06) return; if (k === 'lead') p.lead && why.push([c[j], p.lead]); else if (k === 'reunions') p.reunions && why.push([c[j], `${p.reunions} reunion${p.reunions > 1 ? 's' : ''}`]); else if (k === 'volunteer') p.volunteer && why.push([c[j], 'Volunteer']); else if (k === 'home') why.push([c[j], 'ZIP home value']); else if (!['era', 'era2', 'yb'].includes(k) && p.acts.includes(k)) why.push([c[j], k]); });
      if (era > .15) why.push([era, `Class of ${p.year} age group`]);
      return { p, donor: n > 0, top: isTop.has(p), total: total(p), match: n ? null : match(raw[i]), raw: raw[i] || 0, twin: n ? null : twin(p), chance, like: oof[i], gift, value: chance * gift, avg: n ? mean(p.gifts.map(g => g.amt)) : null, why: why.sort((a, b) => b[0] - a[0]).slice(0, 3).map(w => w[1]) };
    });
    const rows = list.filter(r => !r.p.dnc), open = rows.filter(r => !r.donor);
    return {
      matchesFor: d => open.map(r => ({ r, ...similar(r.p, d) })).sort((a, b) => b.v - a.v || b.r.raw - a.r.raw), hasTags: d => tagOf.get(d).length > 0,
      review: [...review.values()], asOf, span, stat, quality, traits, topN, topMin: total(topD.at(-1)), topShareOfMoney: sum(topD.map(total)) / sum(donors.map(total)), activities, classes, pool: pool.length, donors: donors.length, list: rows, dnc: list.filter(r => r.p.dnc).length,
      money: { total: sum(G.map(g => g.amt)), avg: mean(G.map(g => g.amt)), median: median(G.map(g => g.amt)), donors: new Set(G.map(g => g.who)).size },
      homes: { donors: median([...donorHomes.values()]), alumni: median(people.filter(p => p.home).map(p => p.home)), top: median(topD.filter(p => p.home).map(p => p.home)), rest: median(pool.filter(p => p.home && !p.gifts.length).map(p => p.home)) }
    };
  }
  return { analyze, parseCSV, remap, check, fields: Object.keys(COLS) };
})();
if (typeof module !== 'undefined') module.exports = Model;
