// コンテストの結果のページ（GAS用・1ファイルにまとめたもの。審査ツール・受付ページとは別のスクリプト）
// 結果ページ専用のスプレッドシートのスクリプトに貼り付け、ウェブアプリとして公開する（受付局リストとは別のURL）
// 元のファイル: src/result/ フォルダ（受付ページの src/public/60_public_page.js も使う）。編集は src/ で行い、node tools/build_gas.js でこの1ファイルを作り直す

// ===== 01_util.js =====
/**
 * 共通の小さな関数（GASとNodeの両方で動く書き方にしている）
 */

/** 'YYYY-MM-DD' と 'hh:mm'（または 'hhmm'）をJSTとして、1970年からの分数に変換する */
function jstToMinutes(dateStr, timeStr) {
  const d = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/.exec(String(dateStr || '').trim());
  const t = /^(\d{1,2}):?(\d{2})(?::\d{2})?$/.exec(String(timeStr || '').trim());
  if (!d || !t) return null;
  const h = +t[1], m = +t[2];
  if (h > 24 || m > 59) return null;
  return Date.UTC(+d[1], +d[2] - 1, +d[3], h, m) / 60000 - 9 * 60;
}

/** 'YYYY-MM-DD hh:mm' 形式（JST）を分数に変換する */
function jstStringToMinutes(s) {
  const p = String(s || '').trim().split(/\s+/);
  return jstToMinutes(p[0], p[1] || '00:00');
}

/** 分数をJSTの 'YYYY-MM-DD hh:mm' に戻す */
function minutesToJst(min) {
  const dt = new Date((min + 9 * 60) * 60000);
  const z = function (n) { return (n < 10 ? '0' : '') + n; };
  return dt.getUTCFullYear() + '-' + z(dt.getUTCMonth() + 1) + '-' + z(dt.getUTCDate()) +
    ' ' + z(dt.getUTCHours()) + ':' + z(dt.getUTCMinutes());
}

/** 文字列の編集距離（呼出符号の打ち間違い検出に使う） */
function editDistance(a, b) {
  a = String(a); b = String(b);
  const dp = [];
  for (let i = 0; i <= a.length; i++) { dp.push([i]); }
  for (let j = 1; j <= b.length; j++) { dp[0][j] = j; }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** 全角英数字・記号を半角にする */
function toHankaku(s) {
  return String(s || '').replace(/[！-～]/g, function (c) {
    return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
  }).replace(/　/g, ' ');
}

const ERA_START = { '明治': 1868, '大正': 1912, '昭和': 1926, '平成': 1989, '令和': 2019, M: 1868, T: 1912, S: 1926, H: 1989, R: 2019 };

/** 漢数字（「二十二」「二〇一〇」「十」など）を数にする */
function kanjiNumber(k) {
  const digit = function (c) { return '〇一二三四五六七八九'.indexOf(c); };
  const t = k.indexOf('十');
  if (t < 0) return +k.split('').map(digit).join('');
  return (t === 0 ? 1 : digit(k.charAt(t - 1))) * 10 + (t === k.length - 1 ? 0 : digit(k.charAt(t + 1)));
}

/**
 * 文中の日付をすべて取り出す（全角は半角にしてから読む）。戻り値: [{date:'YYYY-MM-DD', index:文中の位置}]
 * 読める書き方：2008-04-02、2008/4/2、2008.4.2、2008年4月2日、平成20年4月2日、H20.4.2、H.20.4.2、平成元年…、20080402、
 * 平成二十年四月二日（年・月・日の前の漢数字）
 */
function findDatesInText(text) {
  const s = toHankaku(text).replace(/([〇一二三四五六七八九十]+)(?=\s*[年月日])/g, function (m, k) { return String(kanjiNumber(k)); });
  const out = [];
  const z = function (n) { return (n < 10 ? '0' : '') + n; };
  const push = function (y, m, d, idx) {
    y = +y; m = +m; d = +d;
    if (m < 1 || m > 12 || d < 1 || d > 31) return;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return; // 2月30日など
    out.push({ date: y + '-' + z(m) + '-' + z(d), index: idx });
  };
  let m;
  const era = /(明治|大正|昭和|平成|令和|[MTSHR])\.?\s*(元|\d{1,2})\s*[年.\/\-]\s*(\d{1,2})\s*[月.\/\-]\s*(\d{1,2})\s*日?/gi;
  while ((m = era.exec(s)) !== null) {
    const base = ERA_START[m[1].length === 1 ? m[1].toUpperCase() : m[1]];
    push(base + (m[2] === '元' ? 1 : +m[2]) - 1, m[3], m[4], m.index);
  }
  const west = /(?:^|[^\d])((?:19|20)\d{2})\s*[年.\/\-]\s*(\d{1,2})\s*[月.\/\-]\s*(\d{1,2})\s*日?/g;
  while ((m = west.exec(s)) !== null) push(m[1], m[2], m[3], m.index + m[0].indexOf(m[1]));
  const packed = /(?:^|[^\d])((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/g;
  while ((m = packed.exec(s)) !== null) push(m[1], m[2], m[3], m.index + m[0].indexOf(m[1]));
  return out.sort(function (a, b) { return a.index - b.index; });
}

/** 1つの日付の文字列（シートの値など）を 'YYYY-MM-DD' にする。読めなければ null */
function parseDateText(s) {
  const d = findDatesInText(s);
  return d.length ? d[0].date : null;
}

// ===== 02_callsign.js =====
/**
 * 呼出符号の正規化
 *  full   : 大文字・空白なしの全体（移動表示を含む）例 JR0ZAX/0
 *  base   : 移動表示を除いた本体 例 JR0ZAX
 *  suffix : 移動表示 例 '0'（なければ ''）
 *  area   : 本体のエリア数字 例 '0'
 *  opArea : 運用エリア（移動表示が数字ならそれ、なければ area）
 *  valid  : 日本のアマチュア局の呼出符号として形式が正しいか
 */
const JA_CALL_RE = /^(J[A-S]|7[J-N]|8[J-N])([0-9])([A-Z]{1,4})$/;

function normalizeCall(raw) {
  const full = toHankaku(raw).toUpperCase().replace(/\s+/g, '');
  const parts = full.split('/').filter(function (p) { return p !== ''; });
  let base = '', suffix = '', prefixPart = '';
  // 本体は日本の呼出符号の形をしている部分
  for (let i = 0; i < parts.length; i++) {
    if (JA_CALL_RE.test(parts[i])) { base = parts[i]; }
  }
  if (base) {
    const idx = parts.indexOf(base);
    prefixPart = parts.slice(0, idx).join('/');
    suffix = parts.slice(idx + 1).join('/');
  } else {
    base = parts.length ? parts.reduce(function (a, b) { return b.length > a.length ? b : a; }) : '';
  }
  const m = JA_CALL_RE.exec(base);
  const area = m ? m[2] : '';
  const opArea = /^[0-9]$/.test(suffix) ? suffix : area;
  return {
    full: full,
    base: base,
    suffix: suffix,
    area: area,
    opArea: opArea,
    valid: !!m && prefixPart === '' && (suffix === '' || /^[0-9]$/.test(suffix))
  };
}

// ===== 03_master.js =====
/**
 * マスタデータ（市郡区ナンバー・都府県支庁ナンバー・エリア）
 *
 * ナンバーの種類は桁数で決まる。
 *   2〜3桁 : 都府県支庁（都府県は2桁、北海道の地域は101〜114）
 *   4桁    : 市（JCC）
 *   5桁    : 郡（JCG）
 *   5桁＋英字1字 : 郡の町村（例：39001F。高知県マラソンコンテストの「市町村ナンバー」。種類は「郡」として扱う。申し送り No.198）
 *   6桁    : 区（政令指定都市の区）
 */

/** 都府県番号と名称。本番ではJARLの shicho-list.txt から取り込んだものに置き換わる */
const PREF_TABLE = {
  '01': '北海道', '02': '青森県', '03': '岩手県', '04': '秋田県', '05': '山形県', '06': '宮城県',
  '07': '福島県', '08': '新潟県', '09': '長野県', '10': '東京都', '11': '神奈川県', '12': '千葉県',
  '13': '埼玉県', '14': '茨城県', '15': '栃木県', '16': '群馬県', '17': '山梨県', '18': '静岡県',
  '19': '岐阜県', '20': '愛知県', '21': '三重県', '22': '京都府', '23': '滋賀県', '24': '奈良県',
  '25': '大阪府', '26': '和歌山県', '27': '兵庫県', '28': '富山県', '29': '福井県', '30': '石川県',
  '31': '岡山県', '32': '島根県', '33': '山口県', '34': '鳥取県', '35': '広島県', '36': '香川県',
  '37': '徳島県', '38': '愛媛県', '39': '高知県', '40': '福岡県', '41': '佐賀県', '42': '長崎県',
  '43': '熊本県', '44': '大分県', '45': '宮崎県', '46': '鹿児島県', '47': '沖縄県', '48': '小笠原'
};

/**
 * 北海道の地域ナンバー（101〜114）と振興局の名前。北海道の一部だけが管内のコンテスト（石狩後志・オール釧根・渡島檜山）で、
 * 「管内の都府県」（cfg.homePrefs）に、都府県番号の代わりにこの番号を書く（例：['106', '108']＝石狩・後志。申し送り No.195、指示書の 3.2）
 */
const HOKKAIDO_AREA_TABLE = {
  '101': '宗谷総合振興局', '102': '留萌振興局', '103': '上川総合振興局', '104': 'オホーツク総合振興局', '105': '空知総合振興局',
  '106': '石狩振興局', '107': '根室振興局', '108': '後志総合振興局', '109': '十勝総合振興局', '110': '釧路総合振興局',
  '111': '日高振興局', '112': '胆振総合振興局', '113': '檜山振興局', '114': '渡島総合振興局'
};
// 名前は北海道の今の名前（宗谷・オホーツクなど9つは「総合振興局」、留萌・石狩・根室・日高・檜山は「振興局」）。番号は JARL の地域ナンバー

/** 管内の都府県・振興局の番号の表示名（都府県名、または振興局名） */
function prefDisplayName(code) {
  return PREF_TABLE[code] || HOKKAIDO_AREA_TABLE[code] || '';
}

/**
 * 都府県名・振興局名（「石狩」「石狩振興局」「石狩総合振興局」「檜山」「桧山」も）・番号から、番号を返す。分からなければ null。
 * 設定（「管内の都府県」）の読み込みで使える
 */
function prefCodeOfName(s) {
  const t = toHankaku(String(s || '')).trim().replace(/^北海道/, '').replace(/桧/g, '檜');
  if (PREF_TABLE[t] || HOKKAIDO_AREA_TABLE[t]) return t;
  const keys = Object.keys(PREF_TABLE);
  for (let i = 0; i < keys.length; i++) if (PREF_TABLE[keys[i]] === t) return keys[i];
  const short = t.replace(/(総合)?振興局$/, '');
  const ak = Object.keys(HOKKAIDO_AREA_TABLE);
  for (let i = 0; i < ak.length; i++) if (short && HOKKAIDO_AREA_TABLE[ak[i]].replace(/(総合)?振興局$/, '') === short) return ak[i];
  return null;
}

/** 管内に北海道の振興局（地域ナンバー）が入っているか（北海道の一部だけが管内のコンテスト） */
function homeHasHokkaidoAreas(cfg) {
  return (cfg.homePrefs || []).some(function (p) { return !!HOKKAIDO_AREA_TABLE[p]; });
}

/**
 * 管内の番号か（numberInfo の home）。ふつうは、ナンバーの都府県番号が「管内の都府県」に入っていれば管内。
 * 管内に北海道の振興局があるとき（homeHasHokkaidoAreas）、北海道のナンバー（都府県番号 01）は：
 *   ・地域ナンバー（101〜114）：その番号が管内の振興局なら管内
 *   ・市郡区：マルチ一覧にあれば管内。このコンテストのマルチ一覧（zLog の DAT）には、管内の振興局の市郡区だけが入っている前提
 *     （市郡区がどの振興局かの表はプログラムに持たない。全道の市郡区を入れたマルチ一覧で審査すると、道内の局がみな管内局になる）
 */
function isHomeNumber(no, kind, pref, cfg, master) {
  if (!pref) return false;
  if ((cfg.homePrefs || []).indexOf(pref) >= 0) return true;
  if (pref !== '01' || !homeHasHokkaidoAreas(cfg)) return false;
  if (kind === '都府県支庁') return cfg.homePrefs.indexOf(no) >= 0;
  return !!(master && master.exists(no));
}

/** 都府県番号が管内か（住所・登録クラブなど、ナンバーでないもの）。北海道の振興局が管内なら、北海道（01）も管内とみなす（振興局までは分からないため） */
function isHomePref(pref, cfg) {
  if (!pref) return false;
  if ((cfg.homePrefs || []).indexOf(pref) >= 0) return true;
  return pref === '01' && homeHasHokkaidoAreas(cfg);
}

/** エリア数字と都府県番号の対応 */
const AREA_PREFS = {
  '0': ['08', '09'],
  '1': ['10', '11', '12', '13', '14', '15', '16', '17'],
  '2': ['18', '19', '20', '21'],
  '3': ['22', '23', '24', '25', '26', '27'],
  '4': ['31', '32', '33', '34', '35'],
  '5': ['36', '37', '38', '39'],
  '6': ['40', '41', '42', '43', '44', '45', '46', '47'],
  '7': ['02', '03', '04', '05', '06', '07'],
  '8': ['01'],
  '9': ['28', '29', '30']
};

/** 桁数からナンバーの種類を返す */
function numberKind(no) {
  if (/^\d{5}[A-Z]$/.test(no)) return '郡'; // 郡の町村（例：39001F）。郡の中の町村なので「郡」（「管内局が送るナンバー」の「郡」で選べる）
  if (!/^\d+$/.test(no)) return null;
  if (no.length === 2) return '都府県支庁';
  if (no.length === 3) return /^1(0[1-9]|1[0-4])$/.test(no) ? '都府県支庁' : null;
  if (no.length === 4) return '市';
  if (no.length === 5) return '郡';
  if (no.length === 6) return '区';
  return null;
}

/** ナンバーの都府県番号 */
function numberPref(no) {
  if (numberKind(no) === '都府県支庁') return no.length === 3 ? '01' : no;
  return no.substring(0, 2);
}

/**
 * ナンバーマスタ
 * entries: [{no, kind, pref, name, validFrom(分数 or null), validTo(分数 or null)}]
 */
function NumberMaster(entries) {
  this.map = {};
  const self = this;
  (entries || []).forEach(function (e) {
    (self.map[e.no] = self.map[e.no] || []).push(e);
  });
}

/** 指定時点で有効なナンバーを返す（なければ null） */
NumberMaster.prototype.lookup = function (no, atMinutes) {
  const list = this.map[no];
  if (!list) return null;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if ((e.validFrom == null || atMinutes >= e.validFrom) &&
        (e.validTo == null || atMinutes <= e.validTo)) return e;
  }
  return null;
};

/** 有効期間を問わず、登録があるか */
NumberMaster.prototype.exists = function (no) { return !!this.map[no]; };

/** 都府県支庁ナンバーを PREF_TABLE から作る（取り込み前の仮データ） */
function defaultPrefEntries() {
  const list = [];
  Object.keys(PREF_TABLE).forEach(function (k) {
    if (k === '01') return; // 北海道は地域ナンバー
    list.push({ no: k, kind: '都府県支庁', pref: k, name: PREF_TABLE[k], validFrom: null, validTo: null });
  });
  for (let n = 101; n <= 114; n++) {
    list.push({ no: String(n), kind: '都府県支庁', pref: '01', name: '北海道の地域', validFrom: null, validTo: null });
  }
  return list;
}

/**
 * zLogのマルチ定義ファイル（.DAT）を読む。
 * 1行目は見出し（例 "non-aja JA0VHF.DAT for ZLOGCG.EXE"）、最後は "end of file ..."。
 * データ行の例: "080101     新潟市北区"  "0802       長岡市"  "16         群馬県"  "39001F     吾川郡いの町"（郡の町村。No.198）
 * 文字コードはShift_JIS。GASでは getContentText('Shift_JIS') などで文字列にしてから渡す。
 * DATには有効期間がないため、validFrom・validTo は null（その時点で有効なものだけが載っている前提）。
 */
function parseZlogDat(text) {
  const out = [];
  String(text).split(/\r?\n/).forEach(function (line) {
    const m = /^\s*(\d{5}[A-Za-z]|\d{2,6})\s+(.*?)\s*$/.exec(line);
    if (!m) return;
    const no = m[1].toUpperCase();
    const kind = numberKind(no);
    if (!kind) return;
    out.push({ no: no, kind: kind, pref: numberPref(no), name: m[2], validFrom: null, validTo: null });
  });
  return out;
}

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

/**
 * JARLの市郡区番号リスト（jcc-list.txt / jcg-list.txt / ku-list.txt）を読む。
 * データ行の例:
 *   "  0901   Nagano               長野"
 *   "* 0716   Wakamatsu            若松      \"Dec.31,1954\""   ← 行頭*は消滅、日付は消滅日
 * 文字コードはShift_JIS。GASでは blob.getDataAsString('Shift_JIS') で文字列にしてから渡す。
 */
function parseJarlNumberList(text) {
  const out = [];
  String(text).split(/\r?\n/).forEach(function (line) {
    const m = /^\s*(\*)?\s*(\d{4,6})\s+(.*)$/.exec(line);
    if (!m) return;
    const no = m[2];
    const kind = numberKind(no);
    if (!kind || kind === '都府県支庁') return;
    let rest = m[3];
    let validTo = null;
    const dm = /"\s*([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2}),\s*(\d{4})\s*"/.exec(rest);
    if (dm) {
      const mon = MONTHS[dm[1].toUpperCase()];
      if (mon) validTo = Date.UTC(+dm[3], mon - 1, +dm[2], 23, 59) / 60000 - 9 * 60;
      rest = rest.replace(dm[0], '');
    }
    out.push({
      no: no, kind: kind, pref: no.substring(0, 2), name: rest.trim().replace(/\s+/g, ' '),
      validFrom: null, validTo: m[1] ? (validTo == null ? 0 : validTo) : null
    });
  });
  return out;
}

/**
 * 登録クラブ番号をそろえる（全角→半角、区切りの「ー－」→「-」、数字の頭の0を取る）。
 * 例：「０８－１－０２」→「08-1-2」、「09-01-01」→「09-1-1」、「01A-1-1」→「01A-1-1」。読めなければ null
 */
function normalizeClubNumber(s) {
  const t = toHankaku(s).toUpperCase().replace(/[\s　]/g, '').replace(/[ー－‐−―]/g, '-');
  const m = /^(\d{2}[A-H]?)-(0?\d)-(\d{1,4})$/.exec(t);
  return m ? m[1] + '-' + (+m[2]) + '-' + (+m[3]) : null;
}

/** 登録クラブ番号の都府県番号（先頭の2桁） */
function clubPref(no) { return no ? no.substring(0, 2) : null; }

/**
 * 登録クラブの一覧のページ（JARL本部の「登録クラブ一覧」や、支部のページ）から、登録番号とクラブ名を取り出す。
 * HTMLの表（<tr><td>…）でも、文字だけの一覧でも読める。1列目が登録番号、2列目がクラブ名の行を拾う。
 * prefs を渡すと、その都府県番号のクラブだけを返す（例：['08','09']）。
 * 戻り値: [{no, name, pref}]（番号の順。同じ番号は最初のもの）
 */
function parseClubList(html, prefs) {
  const decode = function (s) {
    return String(s).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, function (a, n) { return String.fromCharCode(+n); })
      .replace(/[\s　]+/g, ' ').trim();
  };
  const rows = [];
  const src = String(html || '');
  // HTMLの表
  const trs = src.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  trs.forEach(function (tr) {
    const cells = (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(decode);
    if (cells.length >= 2) rows.push(cells);
  });
  // 表がなければ、文字の行（「|」区切り・タブ区切り・2つ以上の空白区切り）
  if (!rows.length) {
    decode(src.replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n').replace(/\n/g, '\u0001')).split('\u0001').forEach(function (line) {
      const cells = line.indexOf('|') >= 0 ? line.split('|') : line.split(/\t|\s{2,}/);
      const c = cells.map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
      if (c.length >= 2) rows.push(c);
    });
  }
  const out = [], seen = {};
  rows.forEach(function (c) {
    const no = normalizeClubNumber(c[0]);
    if (!no || seen[no]) return;
    if (prefs && prefs.indexOf(clubPref(no)) < 0) return;
    seen[no] = true;
    out.push({ no: no, name: c[1], pref: clubPref(no) });
  });
  return out.sort(function (a, b) {
    const pa = a.no.split('-'), pb = b.no.split('-');
    return pa[0] < pb[0] ? -1 : pa[0] > pb[0] ? 1 : (+pa[1] - +pb[1]) || (+pa[2] - +pb[2]);
  });
}

// ===== 11_settings.js =====
/**
 * 規約のファイル：規約を書いた日本語の表（シート）から、設定（cfg）を作る・確かめる
 *
 * Googleのサービスを使わない（Node.jsのテスト test/run_settings.js でも動く）。
 * 規約のファイル（審査用とは別のスプレッドシート）とシートを作る・読むのは 92_gas_settings.js。
 *   settingsTablesFromConfig(cfg) … 設定 → 表（「1. 初期設定」でシートに書く中身）
 *   configFromSettingsTables(tables) … 表 → 設定。おかしい値は、シート名・行・直し方を日本語でエラーにする
 * 表は {シート名: 2次元の配列（1行目は見出し）}。列は見出しの名前で探す（列の順番を入れ替えても読める）。
 * コンテスト名・開催回・開催期間・表彰の基準・ジュニア部門の生年月日は、ここでは読まない
 * （今までどおり「基本設定」「開催期間」から 90_gas_main.js の loadConfig_ が入れる）。
 */

const SETTINGS_SHEETS = {
  basic: '規約_基本',
  bands: '規約_バンド',
  categories: '規約_種目',
  multi: '規約_マルチ',
  checks: '規約_チェック',
  divisions: '規約_部門と表彰',
  sections: '規約_開催部門', // 新潟コンテストの「7MHz部門」など（docs/決定_新潟・ギガヘルツ対応.md の 0.）。使わないコンテストは見出しだけ
  points: '規約_得点',       // バンドごとの得点（同 10.）。空なら「規約_基本」の「1交信の得点」
  coefficients: '規約_係数', // 局ごとの係数（京都のニューカマー係数・フィールドデーの FD-A。指示書_△から対応する20件 の J5。申し送り No.304）。空なら係数なし
  allWorked: '規約_全部と交信', // 全部と交信したら掛ける数（奈良 2m SSB の B マルチ。指示書_奈良2mSSBと1エリアAM_K1 の K1。申し送り No.331）。空なら掛けない
  prizes: '規約_賞',        // 交信局数で出す賞（参加証・ステッカー・10局賞など。指示書_QSOパーティー形式_L1〜L6 の L2。申し送り No.337）。空なら賞はない
  commentWishes: '規約_意見欄の希望', // 意見欄の語で読む希望（JAG の「ステッカー希望」など。L3。No.337）。空なら読まない
  conditions: '規約_条件',  // 参加の条件（「県内局と1局以上」など。指示書_洗い出しの22件_小さな追加H1〜H8 の H7。申し送り No.275）。空なら条件なし
  message: '規約_電文',      // 電文を交換する形（JA0-OSO）の点と電文の決まり（指示書_JA0-OSO の P1。申し送り No.345）。「規約_基本」の「審査の形」が「電文」のときだけ使う
  bandTimes: '規約_時間帯'   // バンド（とモード）ごとの時間帯（指示書_ほぼ対応の5件_小さな追加 の F2。申し送り No.224）。空なら開催期間だけ
};
// 前の版の規約のファイルにはないシート（なければ空として読む。「1. 初期設定」で作られる）
const SETTINGS_OPTIONAL_SHEETS = ['規約_開催部門', '規約_得点', '規約_時間帯', '規約_条件', '規約_係数', '規約_全部と交信', '規約_賞', '規約_意見欄の希望', '規約_電文'];
// 前の版のシートにはない列（なければ空として読む。「1. 初期設定」で右の端に足される）
const SETTINGS_OPTIONAL_COLUMNS = { '規約_種目': ['モード', '開催部門', 'エントリーの枠', 'SWL', 'シングルバンドへの読み替え', '電力の上限（W）', '移動得点', 'AJD',
    '開催期間のどれか1つだけ', 'またがったときに読み替える種目', '名前の欄で見分ける語'], // I1・I4（No.293）
  '規約_得点': ['自局の局区分', '相手の印', '自局の種目', '相手の市町村の種類', '相手の呼出符号', 'ナンバーの一部がない交信'],
  '規約_マルチ': ['大陸', '第2のマルチ', '印を送った交信の数を足す', '管外のナンバーを数える相手の印', '使うバンド', '一覧にない値のとき'],
  '規約_開催部門': ['種目コードに付ける頭'], '規約_時間帯': ['種目'], '規約_係数': ['自局のナンバーにこの語があれば入れる'] }; // 係数の自動（No.320） // 「ナンバーの一部がない交信」「印を送った交信の数を足す」「管外のナンバーを数える相手の印」「使うバンド」「一覧にない値のとき」「種目」は J2〜J12（No.304） // 「相手の市町村の種類」「相手の呼出符号」「大陸」「第2のマルチ」は H1〜H8（No.275） // 「自局の局区分」は得点の表を広げたとき（No.240）、「相手の印」「自局の種目」は印で点を決めるとき（No.252）に足した
// 「コンテスト名の照合の語」で、どれか1つが入っていればよい語をつなぐ記号（例：ギガヘルツ／GHZ）
const SETTINGS_ANY_OF_MARK = /[／\/]/;

// 選ぶ値：[表の表示, 設定の値]
const SETTINGS_CHOICES = {
  yesNo: [['する', true], ['しない', false]],
  cls: [['管内局', '管内局'], ['管外局', '管外局']],
  op: [['シングルオペ', '個人'], ['マルチオペ', '社団']], // 読むときの言葉（「個人」「社団」も SETTINGS_CHOICE_ALIASES で読む）。中の値は前のまま。書く・出す言葉は呼び方（opTerms）で決める
  opTerms: [['個人／社団', 'individualClub'], ['シングルオペ／マルチオペ', 'singleMulti']],
  numberKind: [['市', '市'], ['郡', '郡'], ['区', '区'], ['都府県支庁', '都府県支庁']],
  allWorkedKind: [['市', '市'], ['郡', '郡'], ['区', '区']], // 「規約_全部と交信」の「ナンバーの種類」のプルダウン（K1。No.331）
  // 「規約_マルチ」だけに書ける言葉（D。指示書_受けた値のマルチと運用日数 の 2.1。No.258）
  multiCount: [['受けた値', '受けた値'], ['サフィックスの最後の文字', 'サフィックスの最後の文字'],
    // H6：呼出符号からマルチを作る（ALL JA0。No.275）。「相手の呼出符号」は受信した局の数（SWL）
    ['相手のプリフィックス', '相手のプリフィックス'], ['相手の呼出符号の2文字目＋ラストレター', '相手の呼出符号の2文字目＋ラストレター'], ['相手の呼出符号', '相手の呼出符号']],
  // H1〜H8（指示書_洗い出しの22件_小さな追加H1〜H8。No.275）
  multiCls: [['管内局', '管内局'], ['管外局', '管外局'], ['SWL', 'SWL']], // 「規約_マルチ」の「局区分」のプルダウン（SWL の行も書ける。H6）
  continentMulti: [['数える', true]],                     // 「規約_マルチ」の「大陸」（H1）
  secondMulti: [['管内局と交信したバンドの数', 'homeBands'], // 「規約_マルチ」の「第2のマルチ」（H3）
    ['受けた値の種類', 'receivedValue'], ['相手のサフィックスの最後の文字', 'suffix']], // K2（奈良県支部 V・UHF。No.320）：バンドごとに数え、第1のマルチの数に掛ける
  townKind: [['市', '市'], ['町', '町'], ['村', '村']],      // 「規約_得点」の「相手の市町村の種類」（H2）
  conditionFail: [['チェックログ', 'checklog'], ['順位の対象外', 'unranked']], // 「規約_条件」の「満たさないとき」（H7）
  dupUnit: [['バンドごと', 'band'], ['バンドとモードごと', 'bandmode'], ['バンドとモード欄ごと', 'bandrawmode'],
    ['バンドと日付ごと（日本時間）', 'bandday'], ['バンドと日付ごと（UTC）', 'banddayutc'], // L4（ニューカマー・山形マラソン。No.337）
    ['期間中1回', 'contest']], // 日付・バンド・モードが違っても、同じ局は1回だけ（JA0-OSO。P1。No.345）
  judgeType: [['ナンバー', 'number'], ['電文', 'message']], // 「規約_基本」の「審査の形」（JA0-OSO。P1。No.345）
  clubPartners: [['無効にする', true], ['要確認にする', 'review'], ['しない', false]], // 要確認にする＝交信は有効のまま、交信した局に「要確認」を出す（KCWA。No.356）
  // 「規約_基本」の「社団局との交信」（JA0-OSO。No.345）
  foreignPartners: [['有効にする', true], ['しない', false]], // 「規約_基本」の「海外局との交信」（FCWA。No.344）
  unrankedOrder: [['呼出符号の順', 'call'], ['運用日数の多い順、同じなら交信局数の多い順', 'daysThenQsos']], // L5（No.337）
  commentWish: [['希望する', 'yes'], ['希望しない', 'no'], ['台紙も希望', 'mount']], // 「規約_意見欄の希望」の「意味」（L3。No.337）
  scoreFormula: [['各バンドの得点の合計×各バンドのマルチの合計', 'sumPointsTimesSumMulti'],
    ['各バンドの得点の合計（マルチなし）', 'sumPoints'], // マルチのないコンテスト（JLRS 3・3雛・パーティー。J13。No.304）
    ['各バンドの総得点の合計', 'sumBandTotals']], // バンドごとに 得点の和×マルチの和 を出して足す（6mAM のマルチバンドの部。No.320）
  opDays: [['する', true], ['足す', 'add'], ['しない', false]], // 「規約_基本」の「運用日数をマルチに掛ける」。する＝掛ける、足す＝総得点に日数を足す（K3。香川マラソン。No.320）
  // J2〜J15（指示書_△から対応する20件_小さな追加J2〜J15。申し送り No.304）
  notInList: [['ナンバーの誤り', 'error'], ['得点にしてマルチにしない', 'pointsNoMulti']], // 「規約_マルチ」の「一覧にない値のとき」（J12。エスカルゴ）
  partMissing: [['一部がない', true]],                                    // 「規約_得点」の「ナンバーの一部がない交信」（J4。ACC ロケーター）
  clubScoreBy: [['得点の合計', 'sum'], ['順位の点', 'rankPoints']],         // 「登録クラブ対抗」の「クラブ対抗の数え方」（J15。大都市・ふるさと）
  // 'earlierFirstQso'：オール熊本の決まり（指示書_ローカルコンテスト11件の対応 の 3.3。申し送り No.194）。審査は審査担当が作る（No.195）
  tieBreak: [['最終交信時刻が早い局が上位', 'earlierLastQso'], ['同じ順位にする', 'sameRank'],
    ['交信を早く始めた局が上位（同時なら遅く終わった局）', 'earlierFirstQso']],
  endMinute: [['時間内', false], ['時間外（時報まで）', true]],
  rounding: [['切り捨て', 'floor'], ['切り上げ', 'ceil'], ['四捨五入', 'round']],
  catMode: [['電話', '電話'], ['電信', '電信'], ['電信・電話', ''], ['デジタル', 'デジタル']], // 「電信・電話」は空と同じ（両方）。デジタルは「デジタルのモード」（RTTY など。No.204）
  // 「規約_種目」の「モード」のプルダウン。2つ以上のモード（東海マラソンの個人電話の種目＝電話か D-STAR。指示書_受けた値のマルチと運用日数 の 3.2。No.258）も選べる。読むときは「、」で分けて catMode で1つずつ読む
  catModeList: [['電話', '電話'], ['電信', '電信'], ['電信・電話', ''], ['デジタル', 'デジタル'],
    ['電話、デジタル', '電話、デジタル'], ['電信、デジタル', '電信、デジタル'], ['電信、電話、デジタル', '電信、電話、デジタル']],
  homeStationBy: [['管内で運用した局', 'operation'], ['管内に住所があり、管内で運用した局', 'addressAndOperation'],
    ['送るナンバーの形', 'shape']], // 'shape'：「管内局が送るナンバーの形」に合うナンバーを送った局が管内局（ふるさとの町村の局。No.258）
  clubRankBy: [['全体', '全体'], ['都府県', '都府県'], ['管内と管外', '管内と管外']],
  portableMismatch: [['呼出符号の誤り', 'X'], ['一致とみなす', 'OK']],
  applyMode: [['意見欄の申告がある局だけ', 'declared'], ['申告がなくても電信の交信があれば対象', 'declaredOrLog']],
  divisionRankBy: [['全体', '全体'], ['局区分', '局区分'], ['都府県と管外', '都府県と管外']],
  prefRankBy: [['全体', '全体'], ['都府県', '都府県']],
  // SWL が受信してよい送信局（指示書_SWL部門 の 4.1。申し送り No.216）
  // 3つ目の局区分の局が交信できる相手（指示書_局区分を3つにする_Cabrillo形式 の 1.2。No.268）
  thirdClsMayWork: [['だれとでも', 'all'], ['管内局とだけ', 'homeOnly']],
  swlSenders: [['全部', 'all'], ['交信の片方が管内局', 'eitherHome'], ['送信局が管内局', 'senderHome']],
  catSwl: [['SWL', true]], // 「規約_種目」の「SWL」の列。空はふつうの種目
  catOnePeriod: [['する', true]], // 「規約_種目」の「開催期間のどれか1つだけ」（I1。オール岐阜のハーフの種目。No.293）。空ならふつうの種目
  noLogPartner: [['有効', false], ['得点にしない', true]], // 「規約_基本」の「相手局のログがない交信」（I2。オール横浜。No.293）
  catAjd: [['AJD', true]], // 「規約_種目」の「AJD」の列（島根の AJD 部門。F8。No.234）。空はふつうの種目
  // ここから下は、ほぼ対応の5件の小さな追加（指示書_ほぼ対応の5件_小さな追加。申し送り No.224）
  catReclass: [['しない', true]],                                       // F4：「規約_種目」の「シングルバンドへの読み替え」。空なら読み替える
  memorialHandling: [['一般の局と同じ', 'normal'], ['チェックログ', 'checklog']], // F5：記念局の扱い。空なら今までどおり（要確認）
  areaFirstCls: [['管内局', '管内局'], ['管外局', '管外局'], ['全部', 'all']], // F3：エリア別1位も表彰する局区分（「全部」は全国型のコンテスト）
  timeMode: [['電信', '電信'], ['電話', '電話'], ['デジタル', 'デジタル']],  // F2：「規約_時間帯」のモード。空なら全部
  // 得点の表（指示書_得点の表と文字のナンバー の 1.2。申し送り No.240）：「規約_得点」の相手局の局区分。空なら全部
  //   「同じ都府県の管内局」「違う都府県の管内局」は津軽海峡（青森側と北海道側）のため。都府県は、送った・受けたナンバーの都府県
  pointCls: [['管内局', '管内局'], ['管外局', '管外局'], ['同じ都府県の管内局', '同じ都府県の管内局'], ['違う都府県の管内局', '違う都府県の管内局']]
};

// 選ぶ値の、前の版の言葉・ほかの書き方（表の言葉 → 設定の値）。プルダウンには出さないが、読める
const SETTINGS_CHOICE_ALIASES = {
  op: { '個人': '個人', '社団': '社団' },  // 呼び方が「個人／社団」のときの言葉（どちらの呼び方の言葉でも読む）
  catMode: { 'MIX': '' },                  // 新潟の規約の書き方
  opDays: { '掛ける': true }               // K3（No.320）：「する」と同じ
};
// 見出しの、もう一つの呼び方の名前（プログラムの中の名前 → もう一つの名前）。どちらでも読む（「1. 初期設定」で、選んだ呼び方の名前に書き換える）
const SETTINGS_HEADER_ALIASES = { '規約_種目': { 'シングルオペ／マルチオペ': '個人／社団' },
  '規約_得点': { '相手局の局区分': '相手の局区分' } }; // 前の版の名前（「1. 初期設定」で今の名前に書き換える。No.240）
// 「県」の列で、管外局の種目に書いてよい言葉（空と同じ）
const SETTINGS_OUTSIDE_PREF = '県外';
// 「管内のエリア」に書ける言葉：国内のすべてのエリアが管内（KCJ・KCWA の国内局。No.309）
const SETTINGS_ALL_AREAS = '全部';
// 「重複のモードの分け方」に書ける言葉：同じバンドは点の高い1つだけ（JA9 VU。H4。No.275）
const SETTINGS_DUP_KEEP_HIGHEST = '同じバンドは点の高い1つだけ';
// 3つ目の局区分の名前を、選べる値に足す選択肢（「局区分」を選ぶ所。No.268）
const SETTINGS_CLS_CHOICES = ['cls', 'pointCls', 'areaFirstCls', 'multiCls'];

/**
 * 「シングルオペ・マルチオペの呼び方」（「規約_基本」。cfg.opTerms）ごとの言葉（2026-11-03。指示書_準本番で見つけた点の直し_2 の 1.）。
 * 2つの言い方は意味が違う（ゲストオペで個人局がマルチオペになることもある）ので、規約の書き方に合わせて選ぶ
 */
const SETTINGS_OP_TERMS = {
  individualClub: { name: '個人／社団', words: { '個人': '個人', '社団': '社団' } },             // JA0 VHF・ギガヘルツ。行がない・空のときも
  singleMulti: { name: 'シングルオペ／マルチオペ', words: { '個人': 'シングルオペ', '社団': 'マルチオペ' } } // 新潟
};
const SETTINGS_OP_TERMS_DEFAULT = 'individualClub';

/** cfg の呼び方（opTerms）。ない・知らない値なら「個人／社団」 */
function settingsOpTerms(cfg) {
  const t = cfg && cfg.opTerms;
  return SETTINGS_OP_TERMS[t] ? t : SETTINGS_OP_TERMS_DEFAULT;
}

/**
 * 種目の「個人」「社団」（中の値）を、画面・結果・LCRに出す言葉にする。cfg の呼び方（opTerms）に合わせて、
 * 「個人／社団」なら「個人」「社団」、「シングルオペ／マルチオペ」なら「シングルオペ」「マルチオペ」。ほかの値はそのまま。
 * cfg を渡さないときは、前の版（2026-11-01）と同じ「シングルオペ」「マルチオペ」を返す（審査担当が cfg を渡すように直すまでの間。No.165）
 */
function settingsOpLabel(op, cfg) {
  const terms = cfg ? settingsOpTerms(cfg) : 'singleMulti';
  return SETTINGS_OP_TERMS[terms].words[op] || (op || '');
}

/** 「シングルオペ／マルチオペ」を含む見出し・項目の名前を、呼び方 terms の言葉にする（例：「局長賞の個人／社団」） */
function settingsOpText(text, terms) {
  return String(text).replace(SETTINGS_OP_TERMS.singleMulti.name, (SETTINGS_OP_TERMS[terms] || SETTINGS_OP_TERMS[SETTINGS_OP_TERMS_DEFAULT]).name);
}

// 「規約_基本」の項目。type：list＝「、」区切り、number＝数、text＝文字、prefs＝都府県名の「、」区切り、kinds＝ナンバーの種類の「、」区切り、choice＝選ぶ
const SETTINGS_BASIC_ITEMS = [
  { key: 'contestNameKeywords', label: 'コンテスト名の照合の語', type: 'list', upper: true,
    help: 'サマリーシートのコンテスト名に、この語が全部含まれていなければ「注意」にする。「、」で区切る。「ギガヘルツ／GHZ」のように「／」でつないだ語は、どれか1つが入っていればよい' },
  { key: 'timeToleranceMin', label: 'クロスチェックの時刻の許容誤差（分）', type: 'number',
    help: '相手局のログと交信時刻が、前後この分だけずれていても同じ交信とみなす' },
  { key: 'cwModes', label: '電信のモード', type: 'list', upper: true, help: 'ログのモード欄がこれなら電信。「、」で区切る' },
  { key: 'phoneModes', label: '電話のモード', type: 'list', upper: true, help: 'ログのモード欄がこれなら電話。「、」で区切る' },
  { key: 'digitalModes', label: 'デジタルのモード', type: 'list', upper: true, optional: true, ifMissing: [],
    help: 'ログのモード欄がこれならデジタル（例：RTTY）。「、」で区切る。RSTが3桁でも電信にしない。空なら使わない（交信は電信と電話だけ）' },
  { key: 'cwIfRst3', label: 'RSTが3桁なら電信とみなす', type: 'choice', choices: 'yesNo',
    help: '「する」＝モード欄が読めなくても、RSTが3桁（599など）なら電信とみなす' },
  { key: 'homePrefs', label: '管内の都府県', type: 'prefs', optional: true, ifMissing: [],
    help: '管内局になる都府県。「新潟県、長野県」のように「、」で区切る。北海道の一部なら振興局名（例：石狩振興局、後志総合振興局）。1つの市だけが管内なら市の番号（JCC の4桁。HRTC 旭川の旭川市なら 0102。J3）。空なら全国型（管内・管外の区別がないコンテスト。XPO記念など）' },
  { key: 'homeArea', label: '管内のエリア', type: 'text', optional: true, ifMissing: '', help: '管内のエリアの数字（例：0）。全国型なら空。国内のすべての局が管内局のコンテスト（KCJ の国内局）は「全部」（0～9 のどのエリアも管内。No.309）' },
  { key: 'homeName', label: '管内の呼び名', type: 'text', optional: true, ifMissing: '', help: '審査結果やLCRで使う、管内の呼び名（例：信越）。全国型なら空' },
  { key: 'homeStationBy', label: '管内局の決め方', type: 'choice', choices: 'homeStationBy', optional: true, ifMissing: 'addressAndOperation',
    help: '「管内で運用した局」＝運用地（送ったナンバー）が管内なら管内局（地方コンテストのほとんどはこれ）。「管内に住所があり、管内で運用した局」＝住所も管内であることを確かめる（JA0 VHF）。空なら後のほう' },
  { key: 'opTerms', label: 'シングルオペ・マルチオペの呼び方', type: 'choice', choices: 'opTerms', optional: true, ifMissing: SETTINGS_OP_TERMS_DEFAULT,
    help: '規約の書き方に合わせて選ぶ。「個人／社団」（個人局・社団局）と「シングルオペ／マルチオペ」は意味が違う（ゲストオペで個人局がマルチオペになることもある）。結果・LCRなどに出る言葉と、「規約_種目」の見出し・「規約_部門と表彰」の項目の名前がこの言葉になる（「1. 初期設定」で書き換わる）。空なら「個人／社団」' },
  { key: 'insideNumberKinds', label: '管内局が送るナンバー', type: 'kinds', help: '市・郡・区・都府県支庁から選び、「、」で区切る' },
  { key: 'outsideNumberKinds', label: '管外局が送るナンバー', type: 'kinds', help: '市・郡・区・都府県支庁から選び、「、」で区切る' },
  // J7（指示書_△から対応する20件 の J7。No.304）
  { key: 'bandNumberKinds', label: 'バンドで変わるナンバー', type: 'bandKinds', optional: true, ifMissing: [],
    help: 'バンドによって送るナンバーの種類が変わるとき（6m AND DOWN・フィールドデーの 2400MHz 以上は市郡区）。「2400MHz以上＝市、郡、区」のように「バンド＝ナンバーの種類」と書き、2つ以上は「／」で区切る。バンドはバンド名かまとまりの名前（「、」で区切れる）。書いたバンドでは、管内局・管外局ともこの種類を送る。空なら今までどおり（J7）' },
  // 受けた値のマルチ（D。指示書_受けた値のマルチと運用日数 の 2.1。申し送り No.258）。前の版にはない行
  { key: 'insideNumberShape', label: '管内局が送るナンバーの形', type: 'shape', optional: true, ifMissing: '',
    help: 'JARL のナンバーでないものを送るときの形。「数字7桁」（神奈川県非常通信の郵便番号）、「数字1～2桁」、「数字」（1桁以上。東海マラソンの連番）、「都府県ナンバー＋文字」（ふるさとの町村名）、「グリッド4桁」（PM95。広島 WAS・オール岡山 FT8/FT4）、「グリッド6桁」（PM95RP。ACC ロケーター）、「なし」（シグナルレポートと印だけ。JLRS 3・3雛・パーティー）のどれか。受けたナンバーがこの形なら管内局のナンバーとみなし、形に合わなければナンバーの誤り。空＝JARL のナンバー（今までどおり）' },
  { key: 'outsideNumberShape', label: '管外局が送るナンバーの形', type: 'shape', optional: true, ifMissing: '',
    help: '書き方は「管内局が送るナンバーの形」と同じ。空＝JARL のナンバー（今までどおり）' },
  // 文字のナンバー（略符号。指示書_得点の表と文字のナンバー の 2.2。申し送り No.240）。前の版にはない行
  { key: 'abbrevNumbers', label: 'ナンバーに略符号を使う', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝管内局が、市区町村の略符号（宮城 02C・01GM、秋田 AK、静岡 FE など）を送るコンテスト。マルチ一覧（zLog の DAT）の略符号とそのまま比べる。「しない」・空＝数字のナンバー' },
  { key: 'outsideAbbrevs', label: '管外局の略符号', type: 'list', upper: true, optional: true, ifMissing: [],
    help: '管外局が送る略符号（鶴見川の X＝流域外）。「、」で区切る。マルチ一覧にも入れる。空なら、管外局は都府県支庁のナンバーを送る' },
  // J6・J14（No.304）
  { key: 'numberTailShapes', label: 'ナンバーの後ろの自由な部分', type: 'tailShapes', optional: true, ifMissing: [],
    help: 'ナンバーの後ろに付ける自由な部分の形（京都のイニシャル「英字2字」・3桁の番号「数字3桁」、KCWA の連番「数字」、6mAM の送信機の名前「どんな文字でも」）。「英字2字、数字3桁」のように「、」で区切る（書いた順に当てはめる）。前の部分は今までどおり読み、後ろの部分は相手局が送ったナンバーの後ろの部分と比べる（全角半角・大文字小文字・前後の空白はそろえる）。空なら使わない（J6）' },
  { key: 'tailMultiShapes', label: '後ろの部分をマルチに数える形', type: 'tailShapes', optional: true, ifMissing: [],
    help: '「ナンバーの後ろの自由な部分」の形のうち、受けた値の種類をマルチに数える形（京都の「数字3桁」、6mAM の送信機の名前の「どんな文字でも」）。空なら数えない（J6・K4）' },
  // K3 の続き（香川マラソン。No.320）：市町名で送られたナンバーを、初めから読み替える表
  { key: 'numberAliases', label: 'ナンバーの読み替え', type: 'aliases', optional: true, ifMissing: [],
    help: '受けたナンバーが名前（市町名など）のとき、どのナンバーとして読むか。「高松市＝3601、丸亀市＝3602」のように「名前＝ナンバー」を「、」で区切る。審査のファイルの「ナンバーの読み替え」のシートに、初めから入っているものとして使う（香川マラソン）。空ならない' },
  { key: 'nonNumericReview', label: '数字でないナンバーを要確認にする', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝受けたナンバーが数字でない（都市名など）交信は、ナンバーの誤りにせず有効にして、マルチには数えず「要確認」に出す。委員は読み替えの表に足して審査し直す（大都市。J14）。「しない」・空＝今までどおり（ナンバーの誤り）' },
  { key: 'numberMarks', label: 'ナンバーの後ろの印', type: 'list', upper: true, optional: true, ifMissing: [],
    help: 'ナンバーの後ろに付ける印（大阪の Y・X、KANHAM の Y・N、ALL JA8 の年代の印 A～J・M・X）。「、」で区切る。受けたナンバーは印を外して読み（マルチ・ナンバーの誤り・局区分）、点は「規約_得点」の「相手の印」で決める。照合は印も含めて比べる。空なら印はない' },
  // J4・J10（No.304）
  { key: 'numberPrefixMarks', label: 'ナンバーの前の印', type: 'list', upper: true, optional: true, ifMissing: [],
    help: 'ナンバーの前に付ける印（ACC ロケーターのメンバー局の M。MPM95RP）。「、」で区切る。読み方・点の決め方は「ナンバーの後ろの印」と同じ（「規約_得点」の「相手の印」に書ける）。空なら使わない（J4）' },
  { key: 'numberPartOptional', label: 'ナンバーの一部がなくてもよい', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝ナンバーのうちマルチの部分（ACC ロケーターのグリッド）を交換しなかった交信も、ナンバーの誤りにせず有効にする（マルチには数えない。点は「規約_得点」の「ナンバーの一部がない交信」の行）。「しない」・空＝今までどおり（J4）' },
  { key: 'noSignalReport', label: 'シグナルレポートを交換しない', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝ナンバーにシグナルレポート（RST）がないコンテスト（オール岡山 FT8/FT4 のグリッドだけ）。ログの RST の欄がない・空・「-」でも不備にしない。FT8 の「-10」のような dB の数も読み飛ばす。「しない」・空＝今までどおり（J10）' },
  { key: 'callMarks', label: '呼出符号の後ろの印', type: 'list', upper: true, optional: true, ifMissing: [],
    help: '呼出符号の後ろに付ける印（静岡の /QRP。ログには /Q・/2Q も可なら「/QRP、/Q、/2Q」）。「、」で区切り、どれも同じ印として扱う（「規約_得点」の「相手の印」には1つ目を書く）。相手局のログは印を外した呼出符号で探す。空なら印はない' },
  { key: 'sendPower', label: '電力記号を送る', type: 'choice', choices: 'yesNo', help: 'ナンバーの後ろに電力記号（P・L・M・Hなど）を付けるか' },
  { key: 'checklogCodes', label: 'チェックログの種目コード', type: 'list', upper: true,
    help: 'サマリーシートの種目欄がこれならチェックログ。「、」で区切る。最初のものを「種目の変更」で使う' },
  { key: 'memorialPrefixes', label: '記念局の頭', type: 'list', upper: true, optional: true, ifMissing: [],
    help: '記念局の呼出符号の頭。「8J、8K、8M、8N」のように「、」で区切る。空なら 8J・8N' },
  { key: 'memorialHandling', label: '記念局の扱い', type: 'choice', choices: 'memorialHandling', optional: true, ifMissing: '',
    help: '「一般の局と同じ」＝ふつうの局として審査する。「チェックログ」＝チェックログにする（委員は局の一覧で直せる）。空＝今までどおり、局の一覧の「要確認」に出して委員が決める' },
  // 電文を交換する形（指示書_JA0-OSO の P1。申し送り No.345）。前の版にはない行
  { key: 'judgeType', label: '審査の形', type: 'choice', choices: 'judgeType', optional: true, ifMissing: 'number',
    help: '「ナンバー」・空＝ナンバーを交換するコンテスト（今まで）。「電文」＝ナンバーの代わりに電文を送り合い、正しく受けた字の数で点を決める（JA0-OSO）。「電文」のときは「規約_電文」に点と電文の決まりを書く。ナンバーの行（管内局・管外局が送るナンバーなど）は空でよい' },
  { key: 'clubPartnersInvalid', label: '社団局との交信', type: 'choice', choices: 'clubPartners', optional: true, ifMissing: false,
    help: '「無効にする」＝社団局（呼出符号のエリアの数字の後ろが Y・Z で始まる局）との交信を無効にする（JA0-OSO）。「要確認にする」＝交信は有効のまま、社団局と交信した局に「要確認」を出して委員会が決める（KCWA。No.356）。「しない」・空＝今までどおり（No.345）' },
  { key: 'foreignPartners', label: '海外局との交信', type: 'choice', choices: 'foreignPartners', optional: true, ifMissing: false,
    help: '「有効にする」＝相手は全世界の局（FCWA CW QSO パーティ）。海外局（K1ABC など）との交信を、ナンバーがなくても有効にする（得点は1交信の得点）。「しない」・空＝今までどおり（大陸のマルチか管外局の略符号があるコンテストだけ海外局として扱う）（No.344）' },
  { key: 'outsideMayWorkOnlyHome', label: '管外局は管内局とだけ交信できる', type: 'choice', choices: 'yesNo',
    help: '「する」＝管外局どうしの交信は得点にならない' },
  { key: 'unmarkedPairInvalid', label: '印のない局どうしの交信は無効', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝どちらもナンバーの後ろの印を送らなかった局どうしの交信は無効（JLRS パーティーの OM 局どうし。J13）。「しない」・空＝今までどおり' },
  // F：3つ目の局区分（三重の県人局。指示書_局区分を3つにする_Cabrillo形式 の 1.2。No.268）。空なら今までどおり管内局・管外局の2つ
  { key: 'thirdClsName', label: '3つ目の局区分の名前', type: 'text', optional: true, ifMissing: '',
    help: '管内局・管外局のほかに、もう1つの局区分を使うときの名前（例：県人局）。空なら使わない（管内局・管外局の2つ）。3つ目の局は、管外局と同じナンバーを送るものとして数える' },
  { key: 'thirdClsMayWork', label: '3つ目の局区分の局が交信できる相手', type: 'choice', choices: 'thirdClsMayWork', optional: true, ifMissing: 'all',
    help: '「だれとでも」か「管内局とだけ」。空なら「だれとでも」。「3つ目の局区分の名前」が空なら空にする' },
  { key: 'thirdClsPrefs', label: '3つ目の局区分にする都府県', type: 'prefs', optional: true, ifMissing: [],
    help: '受けたナンバーがこの都府県（振興局）で、管内局でない局を3つ目の局区分にする（HRTC 旭川の、旭川市以外の北海道内の「道内局」。「北海道」と書く）。「、」で区切る。「3つ目の局区分の名前」が要る。空なら使わない（J3）' },
  { key: 'fallbackCategories', label: '種目表にないコードのときの種目', type: 'clsCodes', optional: true, ifMissing: [],
    help: '種目コードが種目表にない局を、その局区分のこの種目として受け付け・審査する（オール岐阜の「該当しないコードナンバーは電信電話オールバンド種目とみなす」。No.300）。「管内局＝G-SM、管外局＝X-SM」のように「局区分＝種目コード」を「、」で区切る。種目コードの欄が空のログとチェックログのコードは読み替えない。空なら今までどおり（「種目コードが規約にない」）' },
  { key: 'markCls', label: '印と局区分', type: 'markCls', optional: true, ifMissing: [],
    help: '相手局の局区分を、受けたナンバーの後ろの印で決めるとき（例：ME＝管内局、MEJ＝県人局、印なし＝管外局）。印は「ナンバーの後ろの印」に書いたもの。空ならナンバーで決める（局の一覧で委員会が決めていればそれを使う）' },
  { key: 'pointsPerQso', label: '1交信の得点', type: 'number', help: '1交信あたりの得点' },
  { key: 'dupUnit', label: '重複交信の単位', type: 'choice', choices: 'dupUnit',
    help: '同じ局との2回目以降を重複とする単位。「バンドとモードごと」なら電信・電話・デジタルで別に交信できる。「バンドとモード欄ごと」ならログのモード欄（CW・SSB・FM など）が違えば別に交信できる。「期間中1回」なら日付・バンド・モードが違っても同じ局は1回だけ（JA0-OSO。No.345）' },
  { key: 'dupPreferCw', label: '重複のときは電信を優先する', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝同じ局との重複の交信のうち、ほかの理由で無効にならない交信の中で、いちばん先の電信の交信を残す（電信がなければ、いちばん先の交信）。「しない」・空＝いちばん先の交信を残す' },
  { key: 'dupModeGroups', label: '重複のモードの分け方', type: 'modeGroups', optional: true, ifMissing: [],
    help: '「重複交信の単位」が「バンドとモードごと」のとき、モードを電信・電話・デジタルでなく、この組で分ける。「／」で組を分け、組の中のモードは「、」で区切る（例：電通大VUS の「CW／AM、SSB／FM」＝CW と、AM・SSB と、FM の3つ）。組にないモードは電信・電話・デジタルで分ける。空＝今までどおり（No.258）。「同じバンドは点の高い1つだけ」と書くと、「重複交信の単位」が「バンドごと」のとき、同じ局と同じバンドで2つ以上のモードで交信したら点の高い1つだけを有効にする（点が同じなら早い交信。JA9 VU。No.275）' },
  // H4・H5（指示書_洗い出しの22件_小さな追加H1〜H8。No.275）
  { key: 'ignoredModes', label: '数えないモード', type: 'list', upper: true, optional: true, ifMissing: [],
    help: 'ログのモード欄がこれ（例：FT8）の交信は、不備にせず得点対象外にする（JA9 VU）。「、」で区切る。空ならない。電信・電話・デジタルのモードと同じものは書けない' },
  { key: 'dailyDupCalls', label: '日ごとに重複を数える相手の呼出符号', type: 'list', upper: true, optional: true, ifMissing: [],
    help: 'この呼出符号の局とは、日本時間の日が違えば重複にしない（ACC ロケーターの ACC クラブ局）。「、」で区切る。移動の表示は付けない。空ならない（J4）' },
  { key: 'confirmedBonus', label: '照合できた交信に足す点', type: 'number', optional: true, ifMissing: 0,
    help: '相手局のログと照合できた交信に、さらに足す点（オール JA4 は 1。SWL は送信局のログと照合できたとき）。相手局がログを出していない交信には足さない。空なら足さない' },
  // I2・I3（指示書_読めなかった9件_小さな追加I1〜I5。No.293）
  { key: 'noLogPartnerNoPoints', label: '相手局のログがない交信', type: 'choice', choices: 'noLogPartner', optional: true, ifMissing: false,
    help: '「得点にしない」＝相手局がログを出していない交信は、確かめられないので得点にもマルチにもしない（減点はしない。オール横浜・ALL JA0）。チェックログを出した局は、ログを出した局として数える。「有効」・空＝今までどおり' },
  { key: 'portableIsOtherStation', label: '移動の表示が違えば別の局', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝JA0RL と JA0RL/0 のように移動の表示が違えば、別の局として重複を数える（マルチは二重に数えない。胆振日高）。照合も、移動の表示を含めた呼出符号で探す。「しない」・空＝今までどおり' },
  { key: 'endExclusive', label: '終了の分の交信', type: 'choice', choices: 'endMinute', optional: true, ifMissing: false,
    help: '開催期間の終了日時ちょうどの分の交信。「時間内」・空＝時間内（例：終了 12:00 なら 12:00 の交信は有効）。「時間外（時報まで）」＝時間外（12:00 の交信は無効。11:59 まで）' },
  { key: 'scoreFormula', label: '総得点の計算', type: 'choice', choices: 'scoreFormula', help: '総得点の出し方' },
  // 運用日数のマルチ（E。指示書_受けた値のマルチと運用日数 の 2.2。申し送り No.258）。前の版にはない行
  { key: 'opDaysMulti', label: '運用日数をマルチに掛ける', type: 'choice', choices: 'opDays', optional: true, ifMissing: false,
    help: '「する」（「掛ける」でもよい）＝総得点に運用日数（有効な交信が1つ以上ある日本時間の日の数）を掛ける（Awa9・東海マラソン）。「足す」＝総得点（得点の和×マルチの和）に運用日数を足す（香川マラソンの日数マルチ。K3）。「しない」・空＝使わない' },
  { key: 'opDaysMax', label: '運用日数の上限', type: 'number', optional: true, ifMissing: 0,
    help: '掛ける（足す）運用日数の上限（例：7、香川マラソンは 15）。空＝上限なし。「運用日数をマルチに掛ける」が「する」か「足す」のときだけ使う' },
  { key: 'bonusMulti', label: 'ボーナスマルチ', type: 'bonusMulti', optional: true, ifMissing: 0,
    help: 'マルチ（全部のバンドの合計）が1つ以上なら、マルチの合計に足す数。数だけ（例：1）なら全部の局区分に足す。局区分ごとに足すときは「管外局＝1」のように「局区分＝数」と書き、「、」で区切る（十勝は管外局だけ。書いていない局区分には足さない。No.327）。全体で1回だけ足す。空なら足さない（J9）' },
  { key: 'tieBreak', label: '同点のとき', type: 'choice', choices: 'tieBreak', help: '同点の局の順位の決め方。「同じ順位にする」＝総得点が同じなら同じ順位。「交信を早く始めた局が上位（同時なら遅く終わった局）」＝最初の交信の時刻が早い局が上位、同じなら最後の交信の時刻が遅い局が上位' },
  // L1・L2・L5（指示書_QSOパーティー形式_L1〜L6。No.337）。前の版にはない行
  { key: 'ranked', label: '順位を付ける', type: 'choice', choices: 'yesNo', optional: true, ifMissing: true,
    help: '「しない」＝QSO パーティーのように順位を付けない。総得点・順位・表彰を出さず、局ごとの有効な交信局数（SWL は受信局数）と「規約_賞」の賞を出す。「する」・空＝今までどおり（L1）' },
  { key: 'unrankedOrder', label: '順位を付けないときの並べ方', type: 'choice', choices: 'unrankedOrder', optional: true, ifMissing: 'call',
    help: '「順位を付ける」が「しない」のときの、参加局の一覧の並べ方。「呼出符号の順」・空＝呼出符号の順。「運用日数の多い順、同じなら交信局数の多い順」＝山形マラソン（運用日数は有効な交信が1つ以上ある日本時間の日の数）（L5）' },
  { key: 'minQsosToSubmit', label: 'ログを出せる交信局数', type: 'number', optional: true, ifMissing: 0,
    help: 'この数より少ない交信局数（SWL は受信局数）の局のログは「要確認」に出す（ニューイヤーは 20。受付では断らない）。空＝決まりなし（L2）' },
  { key: 'portableMismatch', label: '移動表示だけが違う呼出符号', type: 'choice', choices: 'portableMismatch',
    help: '相手局のログに JA0RL、自局のログに JA0RL/0 のように、移動表示だけが違うときの扱い' },
  { key: 'entriesPerStation', label: '1局が出せる種目の数', type: 'number', optional: true, ifMissing: 1,
    help: '1つの局が、種目ごとにいくつのログ（エントリー）を出せるか。1・空＝今までどおり（後の提出が前の提出を置き換える）。2以上なら、種目が重ならないログは別のエントリーとして受け付ける（重なれば出し直し）。重なるかは「規約_種目」の「エントリーの枠」で決める' },
  { key: 'singleBandReclass', label: '1つのバンドだけのログはシングルバンドの種目とみなす', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝マルチバンドの種目のログに1つのバンドの交信しかなければ、そのバンドのシングルバンドの種目（同じ局区分・シングルオペ／マルチオペ・モード・開催部門）に読み替える。「規約_種目」の「シングルバンドへの読み替え」が「しない」の種目は読み替えない。「しない」・空＝読み替えない' },
  { key: 'swlSendersHome', label: '管内の SWL が受信してよい送信局', type: 'choice', choices: 'swlSenders', optional: true, ifMissing: 'all',
    help: '局区分が管内局の SWL の種目で、得点になる受信の送信局。「全部」・空＝どの送信局でもよい。「交信の片方が管内局」＝送信局か相手局が管内局。「送信局が管内局」＝送信局が管内局のときだけ。SWL の種目がなければ使わない' },
  { key: 'swlSendersOutside', label: '管外の SWL が受信してよい送信局', type: 'choice', choices: 'swlSenders', optional: true, ifMissing: 'all',
    help: '局区分が管外局の SWL の種目で、得点になる受信の送信局。値は「管内の SWL が受信してよい送信局」と同じ' },
  { key: 'checkSentChange', label: '運用場所の変更を確かめる', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝1通のログの中で送ったナンバーが途中で変わっていたら「要確認」に出す（開催部門があれば開催部門ごと）。「しない」・空＝確かめない' },
  // G：Cabrillo 形式のログ（KANHAM など。指示書_局区分を3つにする_Cabrillo形式 の 2.2。No.268）
  { key: 'acceptCabrillo', label: 'Cabrillo 形式のログも受け付ける', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
    help: '「する」＝START-OF-LOG: で始まる Cabrillo 形式のログも受け付ける（読み取りは JARL 形式と同じ形にする）。空なら「しない」（JARL 形式だけ）' },
  // ここから下は設定（cfg）に入れない。取り込みのメニューが読むURL（settingsRegulationValue_。92_gas_settings.js）
  { key: 'zlogDatUrl', label: 'マルチ一覧（zLogのDAT）', type: 'text', optional: true, noCfg: true,
    value: 'http://ja6ycu.in.coocan.jp/ZLOG/ja0vhfi.dat',
    help: '「マルチ一覧を取り込む」で読む、zLogのマルチ定義ファイルのURL（またはドライブに置いたDATファイルのURL）。管内局用を指定する' },
  { key: 'clubListUrl', label: '登録クラブ一覧のURL', type: 'text', optional: true, noCfg: true,
    value: 'https://www.jarl.org/Japanese/A_Shiryo/A-B_Club/list.htm',
    help: '「登録クラブ一覧を取り込む」で読む一覧のページ（JARL本部の「登録クラブ一覧」、または支部のページ）。ドライブに置いたHTMLファイルのURLでもよい' }
];

// 「規約_部門と表彰」の部門と項目。使う（する／しない）が「しない」なら、その部門は設定に入れない。optional＝空でもよい
/**
 * 「規約_電文」の行（指示書_JA0-OSO の P1。申し送り No.345）。cfg.message の名前。「規約_基本」と同じ「項目・値・説明」の形。
 * 「審査の形」が「電文」のときだけ読む（「ナンバー」なら cfg.message は null）
 */
const SETTINGS_MESSAGE_ITEMS = [
  { key: 'sendPoint', label: '送信の点', type: 'number', help: '1交信で、自局の送った電文に付く点（JA0-OSO は 5）' },
  { key: 'rcvPoint', label: '受信の点', type: 'number', help: '1交信で、自局の受けた電文に付く点（JA0-OSO は 5）' },
  { key: 'unmatchedMinus', label: '照合できない交信の減点', type: 'number', help: '相手局のログがない・相手局のログにその交信がないとき、送信の点＋受信の点から引く点（JA0-OSO は 5）' },
  { key: 'errorMinus', label: '誤り1字の減点', type: 'number', help: '電文の誤り（抜けた字・余計な字・違う字）1字ごとに引く点。両局とも同じだけ引く（JA0-OSO は 1）' },
  { key: 'invalidErrors', label: '交信が無効になる誤りの字数', type: 'number', help: 'どちらかの電文の誤りがこの字数以上なら、交信全体を無効にする（JA0-OSO は 5＝5字以上で無効）。1以上の整数' },
  { key: 'length', label: '電文の字数', type: 'range', help: '送る電文の字数の範囲。「15～20」のように「下限～上限」と書く。濁点・半濁点は数えない（ガは1字）。「ー」は1字' },
  { key: 'mustWord', label: '電文に入れる言葉', type: 'word', optional: true, help: '送る電文に入れる言葉（JA0-OSO は クンレン）。空＝決まりなし' },
  { key: 'minKinds', label: '電文の種類', type: 'number', help: '送る電文を何種類以上用意するか（JA0-OSO は 3）。1以上の整数' },
  { key: 'noRepeat', label: '同じ電文を続けて使わない', type: 'choice', choices: 'yesNo', help: '「する」＝すぐ前の交信と同じ電文を送ってはいけない。「しない」＝決まりなし' },
  { key: 'repeaterPerDay', label: '同じレピータとの1日の交信の上限', type: 'number', optional: true,
    help: '同じレピータ（D-STAR を含む）を使った交信は、1日（日本時間）にこの数まで有効（JA0-OSO は 3）。空＝上限なし' }
];

const SETTINGS_DIVISION_BLOCKS = [
  { block: '電信部門', help: '各種目の参加局の電信の交信だけを抜き出して集計する別枠の部門（マルチバンドのみ）', items: [
    { key: 'applyKeyword', label: '申告の語', type: 'text', help: '意見欄にこの語があれば、電信部門の申告とみなす' },
    { key: 'opOnly', label: 'シングルオペ／マルチオペ', altLabel: '個人／社団', type: 'choice', choices: 'op', optional: true, help: '参加できる局。空なら両方' },
    { key: 'applyMode', label: '対象', type: 'choice', choices: 'applyMode', help: '申告のない局も対象にするか' },
    { key: 'includeOtherBands', label: 'シングルバンドの局の、ほかのバンドの電信交信も含める', type: 'choice', choices: 'yesNo',
      help: 'シングルバンド種目の局が、参加種目の外のバンドで交信した電信の交信も数えるか' },
    { key: 'rankBy', label: '順位の単位', type: 'choice', choices: 'divisionRankBy',
      help: '「全体」、「局区分」（管内局・管外局）、「都府県と管外」（管内の都府県ごとと、管外局）' }
  ] },
  { block: 'ジュニア部門', help: '意見欄で申告した局を、本来の種目の審査後総得点で、種目をまぜて順位を付ける部門', items: [
    { key: 'applyKeyword', label: '申告の語', type: 'text', help: '意見欄にこの語がある局だけが対象' },
    { key: 'opOnly', label: 'シングルオペ／マルチオペ', altLabel: '個人／社団', type: 'choice', choices: 'op', optional: true, help: '参加できる局。空なら両方' },
    { key: 'clsOnly', label: '局区分', type: 'choice', choices: 'cls', optional: true, help: '参加できる局区分。空なら両方' },
    { key: 'rankBy', label: '順位の単位', type: 'choice', choices: 'prefRankBy', help: '「全体」、または「都府県」（種目の県ごと）' },
    { key: 'needBirthDate', label: '生年月日の確認', type: 'choice', choices: 'yesNo',
      help: '「しない」＝意見欄に申告の語があれば対象にする（申告を信用する）。「する」＝意見欄の生年月日も確かめる（区切りの日は「基本設定」の「ジュニア部門の生年月日の区切り」）' }
  ] },
  { block: '登録クラブ対抗', help: 'サマリーシートの登録クラブ番号が同じ局の、審査後総得点を合計する', items: [
    { key: 'tag', label: 'サマリーシートの項目', type: 'text', upper: true, help: '登録クラブ番号を書くサマリーシートの項目名' },
    { key: 'clsOnly', label: '局区分', type: 'choice', choices: 'cls', optional: true, help: 'この局区分の局だけを数える。空なら両方' },
    { key: 'homeClubsOnly', label: '管内の登録クラブだけ', type: 'choice', choices: 'yesNo', help: '「する」＝管内の都府県の登録クラブだけが対象' },
    { key: 'rankBy', label: '順位の単位', type: 'choice', choices: 'clubRankBy',
      help: '「全体」、「都府県」（登録番号の頭の県ごと）、または「管内と管外」（登録番号の頭が管内の都府県かどうか）' },
    // J15（指示書_△から対応する20件 の J15。No.304）。前の版にはない行
    { key: 'scoreBy', label: 'クラブ対抗の数え方', type: 'choice', choices: 'clubScoreBy', optional: true, ifMissing: 'sum',
      help: '「得点の合計」・空＝クラブの局の審査後総得点の合計（今までどおり）。「順位の点」＝種目ごとの順位に「順位の点の表」の点を付けて、クラブの局の点を合計する（大都市・ふるさと）' },
    { key: 'rankPointTable', label: '順位の点の表', type: 'rankTable', optional: true, ifMissing: null,
      help: '「クラブ対抗の数え方」が「順位の点」のときの点。種目の参加局数ごとに1位の点を書く（例：「30局まで1位10点、50局まで1位15点、それ以上1位20点」）。2位からは1点ずつ減り、いちばん低くて1点' }
  ] },
  { block: '表彰', help: '順位表で、表彰する局（クラブ）に色を付ける', items: [
    { key: 'rule', label: '表彰の基準', type: 'text', optional: true,
      help: '種目・部門ごとの参加局数（順位に入った局の数。クラブ対抗はクラブの数）と、表彰する順位。例：「5局まで1位、10局まで2位、それ以上3位」、一律なら「3位まで」、参加局数の割合なら「参加10局につき1局、最大6位」（端数は下の「表彰の端数」）。空なら表彰の印を付けない。局長賞は、いつも1位だけ' },
    { key: 'rounding', label: '表彰の端数', type: 'choice', choices: 'rounding', optional: true, ifMissing: 'ceil',
      help: '「参加10局につき1局」の書き方のときの端数（例：15局なら、切り捨て＝1位まで、切り上げ・四捨五入＝2位まで）。空なら切り上げ' },
    { key: 'topName', label: '局長賞の名前', type: 'text', optional: true, help: '全体で最高得点の1局に出す賞の名前。空なら局長賞はない' },
    { key: 'topCls', label: '局長賞の局区分', type: 'choice', choices: 'cls', optional: true, help: '局長賞の対象の局区分。空なら両方' },
    { key: 'topOp', label: '局長賞のシングルオペ／マルチオペ', altLabel: '局長賞の個人／社団', type: 'choice', choices: 'op', optional: true, help: '局長賞の対象。空なら両方' },
    { key: 'topShow', label: '局長賞の参考に載せる局数', type: 'number', help: '局長賞の欄に、参考として上位何局まで載せるか' },
    { key: 'areaFirstCls', label: 'エリア別1位も表彰する局区分', type: 'choice', choices: 'areaFirstCls', optional: true,
      help: 'この局区分の種目は、上位局のほかにエリア別1位も表彰する。「全部」＝どの種目も（全国型のコンテスト）。空なら使わない' },
    { key: 'prefFirstPrefs', label: '都府県別1位を表彰する都府県', type: 'prefs', optional: true, ifMissing: [],
      help: 'この都府県で運用した局の、種目ごとの1位も表彰する（例：愛知県、岐阜県、三重県、静岡県）。「、」で区切る。空なら使わない' },
    { key: 'prefFirstCls', label: '都府県別1位を表彰する局区分', type: 'choice', choices: 'cls', optional: true, ifMissing: '',
      help: 'この局区分の種目だけ、都府県別1位も表彰する（関西V・U・S：管内局は府県別1位、管外局はエリア別1位。No.245）。空なら、「エリア別1位も表彰する局区分」が決まっていればその種目、なければ全部の種目（今までどおり）' },
    { key: 'firstWithinPercent', label: 'エリア別・都府県別1位の条件（上位○%以内）', type: 'number', optional: true, ifMissing: 0,
      help: 'エリア別1位・都府県別1位は、その種目の順位が上位この%以内の局だけ（例：30）。空・0 なら条件なし' },
    { key: 'firstExcludeAwarded', label: 'エリア別・都府県別1位から表彰の基準の局を除く', type: 'choice', choices: 'yesNo', optional: true, ifMissing: false,
      help: '「する」＝表彰の基準で表彰する局は、エリア別1位・都府県別1位にしない（次の局が1位になる）。「しない」・空＝除かない' }
  ] },
  // 部門ではないが、申し込み（電信部門・ジュニア部門）の書き方の案内なので、ここに置く。「使う」の行はない（noUse）
  { block: '意見欄', noUse: true, help: '参加者が意見欄に書く、部門の申し込みの案内', items: [
    { key: 'commentGuide', label: '意見欄の案内', type: 'text', optional: true,
      help: 'ログ入力フォームの意見欄の上に出す文。審査は意見欄の「電信部門」「ジュニア部門」の語で申し込みを読む（全角・半角・間の空白は問わない）。空なら出さない' }
  ] }
];

// 「規約_チェック」のコードと内容
const SETTINGS_CHECK_CODES = [
  ['D', '重複交信（無得点）'], ['X', '呼出符号の誤り（相手局のログとの照合。無得点）'],
  ['B', '呼出符号の形式の誤り、交信対象外の局（無得点）'], ['N', 'ナンバーの誤り（無得点）'],
  ['I', 'バンドの記載の誤り（無得点）'], ['A', '参加種目外の交信（得点対象外）'],
  ['O', 'コンテストの対象外のバンド（得点対象外）'], ['T', 'コンテスト時間外（無得点）'],
  ['Q', '10分間ルール違反（無得点）'], ['U', 'このログだけに記載されている呼出符号（減点なし）'],
  ['C', 'チェックログ（得点対象外）']
];

// 表の見出しと、見出しの説明（シートの見出しのメモに書く）
const SETTINGS_HEADERS = {
  '規約_基本': [['項目', '設定の名前（変えない）'], ['値', '設定の値'], ['説明', '値の書き方']],
  '規約_バンド': [
    ['バンド名', '審査結果やLCRに出るバンドの名前。種目の「対象バンド」にもこの名前を書く'],
    ['ログ上の表記', 'ログのバンド欄にこう書かれていたら、このバンドとみなす。「、」で区切る'],
    ['周波数の下限（MHz）', 'ログに周波数（145.00 など）で書かれていたとき、この範囲ならこのバンドとみなす'],
    ['周波数の上限（MHz）', '同上'],
    ['まとまり', '「1200MHz以上」のように、いくつかのバンドをまとめて1つの種目にするときの名前。なければ空'],
    ['メモ', '自由に書いてよい（読み込みには使わない）']],
  '規約_種目': [
    ['種目コード', 'サマリーシートの種目欄に書くコード。同じコードは、管内局の種目と管外局の種目に1つずつだけ書ける（局区分でどちらかに決まる）'],
    ['種目名', '審査結果やLCRに出る種目の名前'],
    ['局区分', '管内局・管外局から選ぶ'],
    ['県', '管内局の種目は県を選ぶ（北海道の一部なら振興局。空なら管内のどの県でもよい）。管外局は「県外」か空'],
    ['シングルオペ／マルチオペ', 'シングルオペ・マルチオペから選ぶ'],
    ['対象バンド', '空＝全バンド（マルチバンド）。「50MHz」のようなバンド名、または「1200MHz以上」のようなまとまりの名前'],
    ['メモ', '自由に書いてよい（読み込みには使わない）'],
    ['モード', '電話・電信・電信・電話・デジタルから選ぶ。「電信・電話」か空なら電信と電話の両方。デジタルは「規約_基本」の「デジタルのモード」の交信。「電話、デジタル」のように「、」で区切って2つ以上も書ける（No.258）。違うモードの交信は参加種目外になる'],
    ['開催部門', '「規約_開催部門」の開催部門名。開催部門を使わないコンテストは空'],
    ['エントリーの枠', '同じ枠の種目には、1つの局が1つしか出せない（例：和歌山の「HF」「V・UHF」）。空なら、種目のバンドとモードが重なるかで決める。「規約_基本」の「1局が出せる種目の数」が1なら使わない'],
    ['SWL', '「SWL」＝SWL（受信だけの参加）の種目。空＝ふつうの種目。管内・管外の共通の SWL の種目は、局区分を管内局にする（数え方が管内局と同じになる）'],
    ['シングルバンドへの読み替え', '「しない」＝「規約_基本」の「1つのバンドだけのログはシングルバンドの種目とみなす」が「する」でも、この種目は読み替えない（マルチオペなど）。空＝読み替える'],
    ['電力の上限（W）', 'この種目の空中線電力の上限（ワット。例：5）。サマリーの空中線電力がこれを超える・空なら「要確認」に出す。空なら確かめない'],
    ['移動得点', '呼出符号に移動の表示（/4 など）のある局に、審査がとりあえず総得点に足す点（例：1000。島根）。足したことは「要確認」に出し、委員会が条件を確かめて局の一覧の「加点」で直す。空なら使わない'],
    ['AJD', '「AJD」＝AJD 部門（0〜9 の10エリアの局と交信し終えた時刻で順位を決める。島根）の種目。空＝ふつうの種目'],
    ['開催期間のどれか1つだけ', '「する」＝開催期間のどれか1つだけで運用した局の種目（オール岐阜のハーフの種目。I1）。有効な交信が2つ以上の開催期間にまたがれば、右の「またがったときに読み替える種目」に読み替える。空＝ふつうの種目'],
    ['またがったときに読み替える種目', '「開催期間のどれか1つだけ」の種目の局が、2つ以上の開催期間で運用したときの種目コード（例：G-SHH → G-SHF）。「規約_種目」にあるコードを書く'],
    ['名前の欄で見分ける語', 'サマリーの種目コードの欄が「管内」「管外」などで種目表にないとき、名前の欄（CATEGORYNAME など）にこの語が全部入っていれば、この種目にする（胆振日高。I4）。「、」で区切る（例：社団、HF 電信マルチ）。全角・半角と空白は区別しない。空なら使わない']],
  '規約_マルチ': [
    ['局区分', '管内局・管外局から選ぶ（両方の行が要る）'],
    ['管内のナンバー', '管内局から受けたナンバーで、マルチに数える種類（市・郡・区・都府県支庁）。「、」で区切る'],
    ['管外のナンバー', '管外局から受けたナンバーで、マルチに数える種類。数えないなら空'],
    ['大陸', '「数える」＝日本以外の局との交信で、相手の大陸（AF・EU・AS・NA・SA・OC）をバンドごとにマルチに数える（宮崎。呼出符号のプリフィックスで決める）。空なら数えない'],
    ['第2のマルチ', '「管内局と交信したバンドの数」＝総得点に、管内局と有効な交信のあったバンドの数を掛ける（ALL 滋賀の県外局）。空なら掛けない'],
    ['メモ', '自由に書いてよい（読み込みには使わない）'],
    ['印を送った交信の数を足す', '印の名前（高校の HS）。そのバンドの有効な交信のうち、相手がこの印を送った交信の数を、そのバンドのマルチに足す（重複・無効は数えない）。印は「規約_基本」の「ナンバーの後ろの印」に書いたもの。空なら足さない（J2）'],
    ['管外のナンバーを数える相手の印', 'この印（「、」で区切る）を送った局と交信したときだけ、この行の「管外のナンバー」をマルチに数える（十勝の、管外で運用する M・GM の局と交信した都府県）。空なら印に関係なく数える（J8）'],
    ['使うバンド', 'この行の数え方を使うバンド（バンド名かまとまりの名前を「、」で区切る。6m AND DOWN の「2400MHz以上」）。同じ局区分に、空の行（ほかのバンド）と、使うバンドを書いた行を書ける。空なら全部のバンド（J7）'],
    ['一覧にない値のとき', '受けた値がマルチ一覧にないときの扱い。「ナンバーの誤り」・空＝今までどおり。「得点にしてマルチにしない」＝交信は得点にして、マルチには数えない（エスカルゴ。J12）']],
  '規約_チェック': [['コード', 'チェックコード（変えない）'], ['内容', 'チェックの内容'], ['使う', '「する」＝このチェックをする']],
  '規約_部門と表彰': [['部門', '部門の名前（変えない）'], ['項目', '設定の名前（変えない）'], ['値', '設定の値'], ['説明', '値の書き方']],
  '規約_開催部門': [
    ['開催部門名', '画面・結果・LCRに出る名前（例：7MHz部門）。開催部門を使わないコンテストは、行を書かない'],
    ['開催期間', '「基本設定」の開催期間の行の名前（例：開催期間1）。2つ以上なら「、」で区切る'],
    ['並び順', '審査結果・結果ページに並べる順（1、2、3…）'],
    ['メモ', '自由に書いてよい（読み込みには使わない）'],
    ['種目コードに付ける頭', '同じ種目コードを2つの開催部門で使うコンテスト（JA9 HF の電話の部と電信の部）で、種目表のコードの頭に付けた文字（例：P）。規約のとおりのコード（S19）で出したログは、交信のいちばん多い開催期間の開催部門の頭を付けて読み替える（PS19）。英数字。空なら読み替えない（No.287）']],
  '規約_時間帯': [
    ['バンド', 'この時間帯のバンド。バンド名かまとまりの名前を「、」で区切る。空なら全部のバンド'],
    ['モード', '電信・電話・デジタルから選ぶ。空なら全部のモード'],
    ['開始の時刻', '「15:00」のように時刻だけを書く（日付は書かない）'],
    ['終了の時刻', '「18:00」のように時刻だけを書く。「24:00」も書ける。開始より前の時刻なら次の日の時刻'],
    ['開催期間', '時刻がどの日かを、「基本設定」の開催期間の行の名前で書く（例：開催期間1）。その開催期間の開始の日の時刻になる。空なら開催期間1'],
    ['メモ', '自由に書いてよい（読み込みには使わない）'],
    ['種目', 'この時間帯がかかる種目コード（「、」で区切る。フィールドデーのオールバンドモーニング、電信電話記念日のジュニア）。その種目の局は、この時間帯の外の交信が時間外になる。空なら全部の種目（J11）']],
  '規約_得点': [
    ['バンド', '「規約_バンド」のバンド名か、まとまりの名前（「、」で区切って2つ以上書ける）。空なら全部のバンド。どの行にも当てはまらない交信は「規約_基本」の「1交信の得点」'],
    ['モード', '電信・電話・デジタルから選ぶ。空なら全部のモード'],
    ['自局の局区分', '管内局・管外局から選ぶ。空なら両方（SWL は送信局の局区分）'],
    ['相手局の局区分', '管内局・管外局・同じ都府県の管内局・違う都府県の管内局から選ぶ。空なら全部。相手局の局区分は、受けたナンバー（局の一覧で委員会が決めた局区分があればそれ）で決める'],
    ['得点', '1交信の得点（0以上の数）か、「×2」のような倍率（ほかの行で決めた点に掛ける）。1つの交信に当てはまる行が2つ以上あるときは、条件（バンド・モード・局区分・印・種目）の多い行を使う'],
    ['相手の印', '「規約_基本」の「ナンバーの後ろの印」のどれか（Y・X など）、「呼出符号の後ろの印」の1つ目（/QRP など）、または「記念局」（「記念局の頭」で決まる局）。空なら印を見ない'],
    ['自局の種目', '自局の種目コード（「、」で区切る。静岡の QRP の種目など）。空なら全部の種目'],
    ['相手の市町村の種類', '市・町・村から選ぶ（オール青森。相手が受けたナンバーの市・町・村。マルチ一覧の名前で決める）。空なら種類で点を変えない'],
    ['相手の呼出符号', 'この呼出符号の局との交信の点（ALL 滋賀の主催者の局など。「、」で区切る。移動の表示は付けない）。書いた行は、ほかの行より先に使う。空なら全部の局'],
    ['メモ', '自由に書いてよい（読み込みには使わない）'],
    ['ナンバーの一部がない交信', '「一部がない」＝ナンバーの一部（ACC ロケーターのグリッド）を交換しなかった交信の点。ほかの条件の行より先に使う。空ならナンバーがそろった交信と同じ（J4）']],
  '規約_条件': [
    ['局区分', 'この条件がかかる局の局区分。空なら全部の局区分'],
    ['種目', 'この条件がかかる種目コード（「、」で区切る）。空なら全部の種目'],
    ['相手の範囲', '「管内局」か、都府県の名前（「東京、神奈川、千葉」のように「、」で区切る。受けたナンバーの都府県）。相手の印で決めるときは「印：YL」のように書く（JLRS。J13）'],
    ['局数', 'この範囲の局と、有効な交信がいくつ以上要るか（1以上の整数）'],
    ['満たさないとき', 'チェックログ・順位の対象外から選ぶ。満たさない局は自動でこの扱いにして「要確認」に出す（委員は局の一覧で戻せる）'],
    ['メモ', '自由に書いてよい（読み込みには使わない）']],
  '規約_賞': [ // L2（No.337）
    ['賞の名前', '賞の名前（例：参加証、ステッカー、10局賞）。同じ名前は1回だけ。段階の賞は、局数の少ない順に1行ずつ書く'],
    ['交信局数', '有効な交信局数（SWL は受信局数）がこの数以上の局に出す（1以上の整数）'],
    ['相手の範囲', 'そのほかの条件の相手。空なら条件なし。「管内局」か、都府県の名前（「、」で区切る）。相手の印で決めるときは「印：N、C、HN」のように書く（どれかの印）'],
    ['相手の局数', '「相手の範囲」の局と、有効な交信がいくつ以上要るか。「相手の範囲」が空なら書かない。空なら 1'],
    ['参加証を送る', '「する」＝この賞に当たった局に参加証（電子のステッカー）を送る。「しない」・空＝送らない（賞状・郵送のものなど）'],
    ['メモ', '自由に書いてよい（読み込みには使わない）']],
  '規約_意見欄の希望': [ // L3（No.337）
    ['語', 'サマリーシートの意見欄にこの語があれば、その局の希望とする（例：ステッカー希望）。全角・半角と空白はそろえて比べる。いくつも当たるときは、いちばん長い語'],
    ['意味', '希望する・希望しない・台紙も希望から選ぶ'],
    ['メモ', '自由に書いてよい（読み込みには使わない）']],
  '規約_電文': [['項目', '設定の名前（変えない）'], ['値', '設定の値'], ['説明', '値の書き方']], // P1（No.345）
  '規約_全部と交信': [ // K1（No.331）
    ['都府県', 'マルチ一覧の、どの都府県のナンバーか（例：奈良県）。北海道の一部なら振興局名'],
    ['ナンバーの種類', '市・郡・区から選ぶ。マルチ一覧にあるその都府県のこの種類のナンバーの全部を、有効な交信で受けたら、総得点に「掛ける数」を掛ける'],
    ['掛ける数', '1より大きい数（例：2、3）。満たした行の数をすべて掛ける（奈良は 市の全部 ×2・郡の全部 ×3、両方で ×6）。どれも満たさなければ 1'],
    ['メモ', '自由に書いてよい（読み込みには使わない）']],
  '規約_係数': [ // J5（No.304）
    ['係数の名前', '局の一覧の「係数」で選ぶ名前（例：FD-A、18歳以下）。同じ名前は1回だけ'],
    ['倍率', '総得点に掛ける数（例：2、2.5、1.2）。0より大きい数'],
    ['端数', '掛けたあとの小数の扱い。切り捨て・切り上げ・四捨五入から選ぶ。空なら切り上げ'],
    ['自局のナンバーにこの語があれば入れる', '自局の送ったナンバーにこの語が入っていれば、審査がこの係数を自動で入れて「要確認」に出す（6mAM の「自作、改」）。「、」で区切る。空なら委員が局の一覧で選ぶだけ（No.320）'],
    ['メモ', '自由に書いてよい（読み込みには使わない）']]
};

/**
 * マスの値を文字に直す。シートの値は、文字のほか、数・true/false・日付で入っていることがあるので、
 * どの形でも同じ文字になるようにする（数 50 も 50.0 も「50」、true は「する」、日付は「2026-05-09」）
 */
function settingsCellText(v) {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'する' : 'しない';
  if (typeof v === 'number') return isFinite(v) ? String(v) : '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    const z = function (n) { return (n < 10 ? '0' : '') + n; };
    const d = v.getFullYear() + '-' + z(v.getMonth() + 1) + '-' + z(v.getDate());
    return v.getHours() || v.getMinutes() ? d + ' ' + z(v.getHours()) + ':' + z(v.getMinutes()) : d;
  }
  return String(v).trim();
}

// 「する／しない」で、ほかの書き方も受け付ける（全角は半角に、英字は大文字にしてから比べる）
const SETTINGS_YES_NO_WORDS = { 'TRUE': true, 'FALSE': false, 'はい': true, 'いいえ': false, '○': true, '◯': true, '×': false,
  'YES': true, 'NO': false, 'ON': true, 'OFF': false, '1': true, '0': false };

/**
 * 種目コードの種目を全部返す（ふつうは1つ。同じコードを管内局の種目と管外局の種目に書いたときは2つ。No.204）
 */
function categoriesOfCode(cfg, code) {
  const k = settingsNormalizeCategoryCode(code); // 全角・半角と空白をそろえて比べる（I5。No.293）
  return (cfg.categories || []).filter(function (c) { return settingsNormalizeCategoryCode(c.code) === k; });
}

/**
 * 種目コードを比べるための形にそろえる（I5。オール千葉の「C-電話」「X-QRP CW」など。No.293）。
 * 全角の英数字・記号を半角にし、ハイフンのような記号（－−‐–—―）を「-」にし、空白をなくし、英字を大文字にする。
 * 例：「Ｘ－ＱＲＰ　ＣＷ」「x-qrp cw」「X-QRPCW」→「X-QRPCW」。日本語（「電話」など）はそのまま。
 * 受付・審査・Web は、サマリーの種目コードと種目表のコードを、この関数でそろえてから比べる
 */
function settingsNormalizeCategoryCode(code) {
  return toHankaku(String(code == null ? '' : code)).replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, '').toUpperCase();
}

/**
 * 種目表にないコードのときの種目（「規約_基本」の「種目表にないコードのときの種目」。オール岐阜。No.300）。
 * cls：局の局区分（'管内局'・'管外局'・3つ目の局区分）、code：サマリーの種目コード（省けば、コードを見ずに cls の種目を返す）。
 * code が空・チェックログのコード・種目表にあるコードのとき、cls の行がないとき、行が空のコンテストは null（読み替えない）
 */
function settingsFallbackCategory(cfg, cls, code) {
  const list = (cfg && cfg.fallbackCategories) || [];
  if (!list.length || !cls) return null;
  if (arguments.length >= 3) {
    const k = settingsNormalizeCategoryCode(code);
    if (!k) return null;
    if (((cfg && cfg.checklogCodes) || []).some(function (x) { return settingsNormalizeCategoryCode(x) === k; })) return null;
    if (categoriesOfCode(cfg, code).length) return null;
  }
  const hit = list.filter(function (x) { return x.cls === cls; })[0];
  if (!hit) return null;
  return categoriesOfCode(cfg, hit.code).filter(function (c) { return c.cls === cls; })[0] || null;
}

/**
 * ハーフの種目（「開催期間のどれか1つだけ」。I1。オール岐阜。No.293）の局の有効な交信が、2つ以上の開催期間にまたがるとき、
 * 読み替える種目を返す。またがらない・ハーフの種目でない・読み替える種目がないときは null。
 * cat：局の種目、qsos：有効な交信の [{date, time}]（ログの日付・時刻の文字列）か分の数（jstToMinutes の値）の配列。
 * 開催期間は cfg.periods（92_gas_settings.js が「基本設定」から入れる）。終了の分は cfg.endExclusive を見る
 */
function settingsSpanCategory(cfg, cat, qsos) {
  if (!cat || !cat.onePeriodOnly || !cat.spanTo) return null;
  const periods = (cfg && cfg.periods) || [];
  const used = {};
  (qsos || []).forEach(function (q) {
    const m = typeof q === 'number' ? q : jstToMinutes(q && q.date, q && q.time);
    if (m == null) return;
    periods.forEach(function (p, i) {
      const st = jstStringToMinutes(p.start), en = jstStringToMinutes(p.end);
      if (st != null && en != null && m >= st && (cfg.endExclusive ? m < en : m <= en)) used[i] = true;
    });
  });
  if (Object.keys(used).length < 2) return null;
  return categoryFor(cfg, cat.spanTo, cat.cls);
}

/**
 * サマリーの種目コードの欄が種目表にないとき、名前の欄から種目を決める（I4。胆振日高。No.293）。
 * codeField：種目コードの欄（「管内」「管外」など）、nameField：名前の欄（R1.0 の CATEGORYNAME など）、cls：局区分（分かれば。'管内局' など）。
 * cls が空で、コードの欄が「管内」「管外」（「管内局」「管外局」）なら、それを局区分にする。
 * 「名前の欄で見分ける語」が全部入っている種目のうち、局区分が合い、語のいちばん多いものが1つに決まれば返す（「社団、HF 電信マルチ」は「HF 電信マルチ」より先）。
 * コードの欄が種目表にある・どれにも当たらない・1つに決まらないときは null（受付・審査は「要確認」）
 */
function settingsCategoryFromName(cfg, codeField, nameField, cls) {
  if (categoriesOfCode(cfg, codeField).length) return null;
  const f = settingsNormalizeCategoryCode(codeField);
  const k = cls || (f === '管内' || f === '管内局' ? '管内局' : f === '管外' || f === '管外局' ? '管外局' : '');
  const name = settingsNormalizeCategoryCode(nameField);
  if (!name) return null;
  const hits = ((cfg && cfg.categories) || []).filter(function (c) {
    return c.nameWords && c.nameWords.length && (!k || c.cls === k) && c.nameWords.every(function (w) { return name.indexOf(w) >= 0; });
  });
  if (!hits.length) return null;
  const most = Math.max.apply(null, hits.map(function (c) { return c.nameWords.length; }));
  const top = hits.filter(function (c) { return c.nameWords.length === most; });
  return top.length === 1 ? top[0] : null;
}

/** 種目コードが、管内局の種目と管外局の種目の両方に書かれているか（No.204） */
function categoryCodeIsShared(cfg, code) {
  return categoriesOfCode(cfg, code).length > 1;
}

/**
 * 種目コードと局区分（'管内局'・'管外局'）から種目を1つ決める（No.204）。
 * コードの種目が1つなら、局区分にかかわらずそれ。2つ（管内局と管外局）なら、局区分が同じほう。
 * 2つあって局区分が決まらない（null・空）ときは null（審査は「要確認」に出す）。コードがなければ null
 */
function categoryFor(cfg, code, cls) {
  const list = categoriesOfCode(cfg, code);
  if (list.length <= 1) return list[0] || null;
  return list.filter(function (c) { return c.cls === cls; })[0] || null;
}

/** 種目のバンド名の一覧（対象バンドが空なら全バンド、まとまりならそのまとまりのバンド）。No.209 */
function categoryBandNames(cfg, c) {
  const all = (cfg.bands || []).map(function (b) { return b.name; });
  if (c.bandGroup) return (cfg.bands || []).filter(function (b) { return b.group === c.bandGroup; }).map(function (b) { return b.name; });
  return c.bands && c.bands.length ? c.bands.slice() : all;
}

/** 種目のモードの区分（'電信'・'電話'・'デジタル'）。モードが空の種目は電信と電話（デジタルは入らない。No.205）。No.209 */
function categoryModeClasses(c) {
  if (c.extraModes && c.extraModes.length) return [c.mode || ''].concat(c.extraModes).filter(String); // 2つ以上のモード（東海の「電話、デジタル」。No.258）
  return c.mode ? [c.mode] : ['電信', '電話'];
}

/**
 * 2つの種目が重なるか（1つの局が両方に出せないか）。No.209
 *   ・どちらも「エントリーの枠」があれば、枠が同じなら重なる
 *   ・どちらかの枠が空なら、バンドとモードの区分がどちらも重なれば重なる（全バンド・モードが空の種目は広く重なる）
 *   ・同じ種目どうしは重なる
 * 受付（新しいエントリーか出し直しか）と審査が使う
 */
function categoriesOverlap(cfg, a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.entrySlot && b.entrySlot) return a.entrySlot === b.entrySlot;
  const has = function (list) { return function (x) { return list.indexOf(x) >= 0; }; };
  return categoryBandNames(cfg, a).some(has(categoryBandNames(cfg, b))) && categoryModeClasses(a).some(has(categoryModeClasses(b)));
}

/** SWL（受信だけの参加）の種目か。No.216 */
function categoryIsSwl(c) {
  return !!(c && c.swl);
}

/** AJD 部門（0〜9 の10エリアと交信し終えた時刻で順位を決める。島根）の種目か。F8。No.234 */
function categoryIsAjd(c) {
  return !!(c && c.ajd);
}

/**
 * 受けたナンバーからエリアの数字（'0'〜'9'）を返す。分からなければ null。F8（AJD）。No.234
 * 都府県支庁（2桁）は AREA_PREFS（03_master.js。エリア別1位と同じ表）。市・郡・区（4〜6桁）は頭の2桁の都府県。
 * 北海道の地域（101〜114）は 8、小笠原（48）は 1。電力記号などの英字は無視する
 */
function settingsAreaOfNumber(no) {
  const t = toHankaku(String(no == null ? '' : no)).replace(/[^0-9]/g, '');
  if (/^1(0[1-9]|1[0-4])$/.test(t)) return '8';
  if (t.length !== 2 && (t.length < 4 || t.length > 6)) return null;
  const p = t.slice(0, 2);
  if (p === '48') return t.length === 2 ? '1' : null;
  if (typeof AREA_PREFS === 'undefined') return null; // 03_master.js の入っていないスクリプト（結果ページ）では使えない
  for (const a of Object.keys(AREA_PREFS)) if (AREA_PREFS[a].indexOf(p) >= 0) return a;
  return null;
}

/** 略符号のナンバーを使うコンテストか（「規約_基本」の「ナンバーに略符号を使う」。宮城・秋田・静岡・鶴見川。No.240） */
function settingsUsesAbbrev(cfg) {
  return !!(cfg && cfg.abbrevNumbers);
}

/**
 * ナンバー（RS(T) を除いた所）を比べる形にする：全角を半角に、英字を大文字に、空白を外す。No.240
 * 略符号を使うコンテストでは、この形のままマルチ一覧の略符号と比べる（数字の後ろの英字を電力記号・郡の印として外さない。宮城の 02C の C は略符号の一部）
 */
function settingsNormalizeNumber(no) {
  return toHankaku(String(no == null ? '' : no)).replace(/\s+/g, '').toUpperCase();
}

/**
 * 受けたナンバーの後ろの印を外す（「規約_基本」の「ナンバーの後ろの印」。指示書_ナンバーと呼出符号の印で点を決める の 2.1。No.252）。
 * 戻り値 {no: 印を外したナンバー, mark: 外した印（なければ ''）}。ナンバーは settingsNormalizeNumber の形にする。
 * 長い印から試す。外すと残りが空になるときは外さない（ナンバーの形が「なし」のコンテストは外す。No.304）。印がないコンテストでは、ナンバーをそのまま返す（電力記号は今までどおり審査が読む）
 */
function settingsSplitNumberMark(cfg, no) {
  const n = settingsNormalizeNumber(no);
  const marks = ((cfg && cfg.numberMarks) || []).slice().sort(function (a, b) { return b.length - a.length; });
  const noNumber = !!cfg && (cfg.insideNumberShape === 'なし' || cfg.outsideNumberShape === 'なし'); // ナンバーを送らないコンテストは、印だけでも外す（JLRS の「YL」。No.304）
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m && (n.length > m.length || (n.length === m.length && noNumber)) && n.slice(-m.length) === m) return { no: n.slice(0, n.length - m.length), mark: m };
  }
  return { no: n, mark: '' };
}

/**
 * 呼出符号の後ろの印を外す（「規約_基本」の「呼出符号の後ろの印」。静岡の /QRP・/Q・/2Q。No.252）。
 * 戻り値 {call: 印を外した呼出符号, mark: 印の代表（「呼出符号の後ろの印」の1つ目。なければ ''）}。呼出符号は全角を半角・大文字にする。
 * 長い印から試す。外すと残りが空になるときは外さない。相手局のログは、印を外した呼出符号で探す
 */
function settingsSplitCallMark(cfg, call) {
  const c = toHankaku(String(call == null ? '' : call)).replace(/\s+/g, '').toUpperCase();
  const all = (cfg && cfg.callMarks) || [];
  const marks = all.slice().sort(function (a, b) { return b.length - a.length; });
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m && c.length > m.length && c.slice(-m.length) === m) return { call: c.slice(0, c.length - m.length), mark: all[0] };
  }
  return { call: c, mark: '' };
}

// ---- 受けた値のマルチ（D）・運用日数（E）・重複のモードの分け方（指示書_受けた値のマルチと運用日数。申し送り No.258）。審査・受付・Web が使う

/** ナンバーの形の書き方をそろえる。「数字」「数字7桁」「数字1～2桁」「都府県ナンバー＋文字」。空は ''。読めなければ null */
function settingsNormalizeShape(v) {
  const t = toHankaku(String(v == null ? '' : v)).replace(/\s+/g, '').replace(/[〜~－-]/g, '～').replace(/[+＋]/g, '＋');
  if (!t) return '';
  if (t === '数字') return t;
  let m = /^数字(\d+)桁$/.exec(t);
  if (m && Number(m[1]) > 0) return '数字' + Number(m[1]) + '桁';
  m = /^数字(\d+)～(\d+)桁$/.exec(t);
  if (m && Number(m[1]) > 0 && Number(m[1]) < Number(m[2])) return '数字' + Number(m[1]) + '～' + Number(m[2]) + '桁';
  if (t === '都府県ナンバー＋文字' || t === '都府県支庁ナンバー＋文字') return '都府県ナンバー＋文字';
  m = /^(?:グリッド|GL|グリッドロケーター)([46])(?:桁|文字)$/i.exec(t); // グリッドロケーター（広島 WAS・オール岡山 FT8/FT4 は4桁、ACC ロケーターは6桁。No.304）
  if (m) return 'グリッド' + m[1] + '桁';
  if (t === 'なし') return 'なし'; // シグナルレポートと印だけで、ナンバーを送らない（JLRS 3・3雛・パーティー。No.304）
  return null;
}

/**
 * 「都府県ナンバー＋文字」のナンバーを、都府県支庁ナンバーと文字に分ける（ふるさとの「10HINODE」「13ARAKAWAT」）。
 * 都府県支庁ナンバーは 01～48・101～114。文字は数字で始まらない1文字以上。空白は外し、英字は大文字にする。合わなければ null
 */
function settingsShapedNumberParts(no) {
  const t = toHankaku(String(no == null ? '' : no)).replace(/\s+/g, '').toUpperCase();
  const m = /^(1(?:0[1-9]|1[0-4])|0[1-9]|[1-3]\d|4[0-8])(\D.*)$/.exec(t);
  return m ? { pref: m[1], text: m[2] } : null;
}

/** ナンバーが形に合うか（形は settingsNormalizeShape でそろえたもの。'' なら false） */
function settingsNumberShapeMatches(shape, no) {
  const t = toHankaku(String(no == null ? '' : no)).replace(/\s+/g, '');
  if (shape === 'なし') return !t; // ナンバーを送らない（印を外したあとが空。No.304）
  if (!shape || !t) return false;
  if (shape === '数字') return /^\d+$/.test(t);
  if (shape === '都府県ナンバー＋文字') return !!settingsShapedNumberParts(t);
  if (shape === 'グリッド4桁') return /^[A-R]{2}\d{2}$/i.test(t); // 例：PM95（No.304）
  if (shape === 'グリッド6桁') return /^[A-R]{2}\d{2}[A-X]{2}$/i.test(t); // 例：PM95RP
  let m = /^数字(\d+)桁$/.exec(shape);
  if (m) return new RegExp('^\\d{' + m[1] + '}$').test(t);
  m = /^数字(\d+)～(\d+)桁$/.exec(shape);
  if (m) return new RegExp('^\\d{' + m[1] + ',' + m[2] + '}$').test(t);
  return false;
}

/** その局区分（'管内局'|'管外局'）の局が送るナンバーの形。'' なら JARL のナンバー */
function settingsNumberShapeOf(cfg, cls) {
  const outside = cls === '管外局' || (cls && cls === settingsThirdCls(cfg)); // 3つ目の局区分は管外局と同じナンバーを送る（No.268）
  return (outside ? cfg && cfg.outsideNumberShape : cfg && cfg.insideNumberShape) || '';
}

/**
 * 相手の呼出符号のサフィックスの最後の英字（東海マラソンのマルチ）。移動の表示（/2・/P など）や印は外して、本体の呼出符号で見る。
 * 例：JA0RL/2 → 'L'、JR0ZAX → 'X'。英字がなければ ''
 */
function settingsSuffixLastLetter(call) {
  const parts = toHankaku(String(call == null ? '' : call)).replace(/\s+/g, '').toUpperCase().split('/').filter(String);
  // いちばん長い部分を本体とみなす（8J1RL/1 → 8J1RL。JA0RL/2 → JA0RL）
  const body = parts.slice().sort(function (a, b) { return b.length - a.length; })[0] || '';
  const m = /([A-Z])[^A-Z]*$/.exec(body.replace(/^.*\d(?=[A-Z]+$)/, ''));
  return m ? m[1] : '';
}

/**
 * マルチの数え方（「規約_マルチ」）。selfCls：自局の局区分、partnerCls：相手局の局区分。
 * 返す形：{ kinds: マルチ一覧と照らすナンバーの種類（市・郡・区・都府県支庁）, receivedValue: 受けた値（印を外した値）の種類を数えるか, suffix: 相手のサフィックスの最後の文字を数えるか,
 *   prefix: 相手のプリフィックス, secondLast: 相手の呼出符号の2文字目＋ラストレター, call: 相手の呼出符号の種類（SWL が受信した局の数）を数えるか（H6）,
 *   continents: 日本以外の局の大陸をバンドごとに数えるか（H1）, secondMulti: 'homeBands'（管内局と交信したバンドの数を掛ける。H3）・
 *   'receivedValue'（受けた値の種類）・'suffix'（相手のサフィックスの最後の文字）（どちらもバンドごとに数え、第1のマルチの数に掛ける。K2。No.320）か '' }
 * isSwl：自局が SWL の種目なら true（「規約_マルチ」に「SWL」の行があれば、その行で数える。No.275）
 */
function settingsMultiCounting(cfg, selfCls, partnerCls, isSwl) {
  const rules = (cfg && cfg.multiRules) || {};
  const rule = (isSwl && rules.SWL) || rules[selfCls] || { home: [], other: [] }; // SWL の種目は「SWL」の行があればそれ（H6。No.275）
  const outside = partnerCls === '管外局' || (partnerCls && partnerCls === settingsThirdCls(cfg)); // 3つ目の局区分の相手は「管外のナンバー」で数える（No.268）
  const list = (outside ? rule.other : rule.home) || [];
  const has = function (k) { return list.indexOf(k) >= 0; };
  return { kinds: list.filter(function (k) { return SETTINGS_CHOICES.numberKind.some(function (x) { return x[0] === k; }); }),
    receivedValue: has('受けた値'), suffix: has('サフィックスの最後の文字'),
    // H6（No.275）：相手のプリフィックス（settingsCallPrefix）・2文字目＋ラストレター（settingsSecondAndLastLetter）・相手の呼出符号（受信した局の数）
    prefix: has('相手のプリフィックス'), secondLast: has('相手の呼出符号の2文字目＋ラストレター'), call: has('相手の呼出符号'),
    continents: !!rule.continents, secondMulti: rule.secondMulti || '' }; // H1・H3（No.275。相手局の局区分によらない）
}

/**
 * 種目コードの読み替え（JA9 HF の電話の部と電信の部のように、同じコードを2つの開催部門で使うコンテスト。申し送り No.287。受付・審査・Web が使う）。
 *   cfg：規約（cfg.sections[].codePrefix と、「基本設定」から入れた sections[].periods が要る）、code：サマリーの種目コード、
 *   qsos：交信の [{date, time}]（ログの日付・時刻の文字列）か、分（jstToMinutes の値）の配列
 * 戻り値：{ code: 使うコード, original: もとのコード, resolved: 読み替えたか, section: 読み替えに使った開催部門名（読み替えなければ ''） }
 *   ・コードがそのまま種目表にあれば、そのまま
 *   ・なければ、交信がいちばん多く入る開催期間の開催部門の「種目コードに付ける頭」を付け、種目表にあればそれ
 *   ・どちらでもなければ、もとのコードのまま（今までどおり「種目コードが規約にない」）
 */
function settingsResolveCategoryCode(cfg, code, qsos) {
  const original = String(code == null ? '' : code);
  const c = settingsNormalizeCategoryCode(original); // 全角・空白をそろえて比べる（I5。No.293）
  const keep = { code: original, original: original, resolved: false, section: '' };
  const cats = (cfg && cfg.categories) || [];
  const find = function (x) { return cats.filter(function (k) { return settingsNormalizeCategoryCode(k.code) === x; })[0]; };
  if (!c) return keep;
  if (find(c)) return { code: find(c).code, original: original, resolved: false, section: '' };
  const secs = ((cfg && cfg.sections) || []).filter(function (x) { return x.codePrefix && x.periods && x.periods.length; });
  if (!secs.length) return keep;
  const count = {};
  (qsos || []).forEach(function (q) {
    const m = typeof q === 'number' ? q : jstToMinutes(q && q.date, q && q.time);
    if (m == null) return;
    secs.forEach(function (x) {
      const hit = x.periods.some(function (p) {
        const st = jstStringToMinutes(p.start), en = jstStringToMinutes(p.end);
        return st != null && en != null && m >= st && (cfg.endExclusive ? m < en : m <= en);
      });
      if (hit) count[x.name] = (count[x.name] || 0) + 1;
    });
  });
  const best = secs.filter(function (x) { return count[x.name]; }).sort(function (a, b) { return count[b.name] - count[a.name] || a.order - b.order; })[0];
  if (!best || !find(best.codePrefix + c)) return keep;
  return { code: find(best.codePrefix + c).code, original: original, resolved: true, section: best.name };
}

/** K3：総得点に足す運用日数（「運用日数をマルチに掛ける」が「足す」のときだけ。上限まで。ほかは 0。香川マラソン。No.320） */
function settingsOpDaysAddend(cfg, days) {
  if (!cfg || cfg.opDaysMulti !== 'add') return 0;
  const d = Math.max(0, Math.floor(Number(days) || 0));
  return cfg.opDaysMax ? Math.min(d, cfg.opDaysMax) : d;
}

/** 運用日数をマルチに掛ける数（「運用日数をマルチに掛ける」が「しない」なら 1。上限まで。日数が 0 なら 0） */
function settingsOpDaysFactor(cfg, days) {
  if (!cfg || !cfg.opDaysMulti || cfg.opDaysMulti === 'add') return 1; // 「足す」なら掛けない（settingsOpDaysAddend。K3。No.320）
  const d = Math.max(0, Math.floor(Number(days) || 0));
  return cfg.opDaysMax ? Math.min(d, cfg.opDaysMax) : d;
}

/**
 * 重複を数えるモードの組の名前（「重複交信の単位」が「バンドとモードごと」のとき）。rawMode：ログのモード欄（CW・SSB など）、modeClass：'電信'|'電話'|'デジタル'。
 * 「重複のモードの分け方」の組にあるモードなら組の名前（例：'AM、SSB'）、なければ modeClass
 */
function settingsDupModeKey(cfg, rawMode, modeClass) {
  const m = toHankaku(String(rawMode == null ? '' : rawMode)).replace(/\s+/g, '').toUpperCase();
  const g = ((cfg && cfg.dupModeGroups) || []).filter(function (x) { return x.indexOf(m) >= 0; })[0];
  return g ? g.join('、') : modeClass;
}

/** 略符号が管外局の略符号か（「規約_基本」の「管外局の略符号」。鶴見川の X＝流域外。No.240） */
function settingsIsOutsideAbbrev(cfg, no) {
  return ((cfg && cfg.outsideAbbrevs) || []).indexOf(settingsNormalizeNumber(no)) >= 0;
}

/**
 * 略符号のマルチ一覧（zLog の DAT）を読む。No.240。マルチ一覧の取り込み（審査担当の menuImportZlogDat）が、略符号のコンテストで使う。
 * 返す形は parseZlogDat（03_master.js）と同じ：[{no, kind, pref, name, validFrom: null, validTo: null}]
 *   ・データ行：「01W        仙台市青葉区」「AK         秋田市」「X          流域外」。1行目の見出し（non-aja …）と最後の「end of file」は読まない
 *   ・数字だけのナンバー（都府県支庁 02・101 など、市郡区）：今までどおり、桁数で種類と都府県を決める（numberKind・numberPref）
 *   ・略符号：種類は名前で決める（終わりが区→区、市→市、町・村か名前に「郡」→郡、そのほか→市）。「管外局の略符号」なら都府県支庁（管外局が送るもの）
 *     都府県は、名前の頭に都府県名があればその都府県（鶴見川の「東京都町田市」）、なければ「管内の都府県」の1つ目
 */
function settingsParseAbbrevDat(text, cfg) {
  const out = [];
  const prefs = (cfg && cfg.homePrefs) || [];
  const prefOfName = function (name) {
    if (typeof PREF_TABLE === 'object') {
      const ks = Object.keys(PREF_TABLE);
      for (let i = 0; i < ks.length; i++) if (/[都道府県]$/.test(PREF_TABLE[ks[i]]) && name.indexOf(PREF_TABLE[ks[i]]) === 0) return ks[i]; // 都道府県の名前だけ（小笠原村は小笠原（48）でなく管内の都府県）
    }
    const p = prefs.filter(function (x) { return x.length === 2; })[0] || prefs[0] || '';
    return p.length === 3 ? '01' : p; // 北海道の振興局（101〜114）は北海道
  };
  String(text).split(/\r?\n/).forEach(function (line) {
    const m = /^\s*([0-9A-Z]{1,8})\s+(.*?)\s*$/.exec(line); // 8文字まで（愛媛の島 38003PA は7文字。No.320）
    if (!m) return;
    const no = m[1], name = m[2];
    if (/^\d+$/.test(no)) {
      const kind = typeof numberKind === 'function' ? numberKind(no) : null;
      // 東京UHF は都内の市区町村に、数字だけの独自のナンバーを使う（002 八王子市・101 千代田区など。101 は JARL の宗谷と同じ数字）。
      // 名前が市・区・町・村で終わり、JARL のナンバーとしては読めないか都府県支庁になる行は、略符号と同じに名前で種類を決める（No.240）
      const townLike = /[市区町村]$/.test(name);
      if (kind && !(kind === '都府県支庁' && townLike)) {
        out.push({ no: no, kind: kind, pref: numberPref(no), name: name, validFrom: null, validTo: null });
        return;
      }
      if (!townLike) return;
    }
    let kind;
    if (settingsIsOutsideAbbrev(cfg, no)) kind = '都府県支庁';
    else if (/区$/.test(name)) kind = '区';
    else if (/市$/.test(name)) kind = '市';
    else if (/[町村]$/.test(name) || /郡/.test(name)) kind = '郡'; // 静岡の DAT は「賀茂郡東伊豆」のように町・村を書かない
    else kind = '市';
    out.push({ no: no, kind: kind, pref: kind === '都府県支庁' ? '' : prefOfName(name), name: name, validFrom: null, validTo: null });
  });
  return out;
}

/**
 * その局区分（'管内局'・'管外局'）の SWL が受信してよい送信局。No.216
 *   'all'＝どの送信局でもよい、'eitherHome'＝送信局か相手局が管内局、'senderHome'＝送信局が管内局のときだけ
 */
function swlSendersFor(cfg, cls) {
  const v = (cls === '管外局' || (cls && cls === settingsThirdCls(cfg))) ? cfg.swlSendersOutside : cfg.swlSendersHome; // 3つ目の局区分は管外局と同じ（No.268）
  return v || 'all';
}

// ---- 洗い出しの22件の小さな追加（H1〜H8。指示書_洗い出しの22件_小さな追加H1〜H8。申し送り No.275）。審査・受付・送信・Web が使う

/** 移動の表示（/0・/P・KH0/ など）を外した呼出符号（いちばん長い部分。全角は半角・大文字）。例：JA0RL/1 → JA0RL */
function settingsBaseCall(call) {
  const parts = toHankaku(String(call == null ? '' : call)).replace(/\s+/g, '').toUpperCase().split('/').filter(String);
  return parts.slice().sort(function (a, b) { return b.length - a.length; })[0] || '';
}

/** 相手のプリフィックス（H6。ALL JA0 の管内局のマルチ）：移動の表示を外した呼出符号の、最後の数字まで。例：JA0RL → JA0、JR0ZAX/1 → JR0。形が違えば '' */
function settingsCallPrefix(call) {
  const m = /^(.*\d)[A-Z]+$/.exec(settingsBaseCall(call));
  return m ? m[1] : '';
}

/** 呼出符号の2文字目＋ラストレター（H6。ALL JA0 の管外局のマルチ）：移動の表示を外した呼出符号で見る。例：JA0RL → AL、JR0ZAX → RX、JA0RL/1 → AL。形が違えば '' */
function settingsSecondAndLastLetter(call) {
  const b = settingsBaseCall(call);
  const m = /^.(.).*\d[A-Z]*([A-Z])$/.exec(b);
  return m && /[A-Z]/.test(m[1]) ? m[1] + m[2] : '';
}

/** 日本の局の呼出符号か（JA〜JS・7J〜7N・8J〜8N。移動の表示は外して見る） */
function settingsIsJapaneseCall(call) {
  return /^(J[A-S]|7[J-N]|8[J-N])\d/.test(settingsBaseCall(call));
}

// プリフィックスと大陸の表（H1。宮崎の大陸のマルチ。主なプリフィックス）。長いプリフィックスから当てる。ロシアは数字（8・9・0 はアジア）で分ける
const SETTINGS_CONTINENT_PREFIXES = {
  AS: ['HL', 'DS', 'DT', '6K', '6L', '6M', '6N', 'BY', 'BA', 'BD', 'BG', 'BH', 'BI', 'BV', 'BX', 'VR2', 'XX9', 'HS', 'E2', '9M2', '9V', 'VU', '4X', '4Z',
    'A4', 'A6', 'A7', 'A9', 'HZ', '7Z', 'EP', 'AP', '4S', 'S2', 'XV', '3W', 'XU', 'XW', 'XZ', 'UN', 'UP', 'UQ', 'EX', 'EY', 'EZ', 'UK', '4L', 'EK', '4J', '4K',
    'JT', 'JY', 'OD', 'YI', 'YK', '9K', 'TA', '8Q', '9N', 'A5', 'UA9', 'UA0', 'RA9', 'RA0', 'R9', 'R0', 'R8'],
  EU: ['G', 'M', '2E', 'F', 'DL', 'DA', 'DB', 'DC', 'DD', 'DF', 'DG', 'DH', 'DJ', 'DK', 'DM', 'DO', 'DP', 'DR', 'I', 'EA', 'CT', 'ON', 'PA', 'PB', 'PD', 'PE', 'PH', 'OZ',
    'SM', 'SA', 'SK', 'LA', 'LB', 'OH', 'OK', 'OL', 'OM', 'SP', 'SQ', 'SN', 'HA', 'HG', 'YO', 'LZ', 'YU', 'YT', '9A', 'S5', 'OE', 'HB', 'LX', 'EI', 'UA', 'RA', 'R',
    'UR', 'US', 'UT', 'UX', 'UY', 'UZ', 'EM', 'EO', 'EW', 'LY', 'YL', 'ES', 'SV', 'SX', 'Z3', 'E7', 'ZA', '4O', 'T7', '3A', 'HV', 'TF', 'OY', 'ER', 'C3'],
  NA: ['K', 'W', 'N', 'AA', 'AB', 'AC', 'AD', 'AE', 'AF', 'AG', 'AI', 'AJ', 'AK', 'KL7', 'AL7', 'KP4', 'NP4', 'WP4', 'VE', 'VA', 'VO', 'VY', 'XE', 'XF', 'CO', 'CM', 'TI',
    'YN', 'HR', 'HP', 'TG', 'YS', 'HI', '6Y', 'V3', 'J3', 'J6', 'J7', 'J8', 'V2', 'V4', 'VP2', 'VP5', 'VP9', 'ZF', 'C6', '8P', '9Y', 'PJ', 'FM', 'FG', 'FS', 'KP2', 'OX'],
  SA: ['PY', 'PP', 'PQ', 'PR', 'PS', 'PT', 'PU', 'ZV', 'ZW', 'ZX', 'ZY', 'ZZ', 'LU', 'LO', 'LP', 'LQ', 'LR', 'LS', 'LT', 'LV', 'LW', 'AY', 'CE', 'CA', 'CB', 'CC', 'CD', 'XQ',
    'OA', 'OB', 'OC', 'HK', '5J', '5K', 'YV', 'HC', 'CP', 'ZP', 'CX', 'PZ', '8R', 'FY'],
  OC: ['VK', 'ZL', 'KH6', 'NH6', 'WH6', 'AH6', 'KH2', 'KH0', 'KH8', 'FK', 'FO', '3D2', 'A3', '5W', 'YJ', 'H4', 'P2', 'T2', 'T3', 'V7', 'V6', 'ZK', 'E5', 'YB', 'YC',
    'YD', 'YE', 'YF', 'YG', 'YH', '9M6', '9M8', 'DU', 'DV', 'DW', 'DX', 'DY', 'DZ', '4D', '4E', '4F', '4G', '4H', '4I', 'V8', '4W', 'C2', 'KC6', 'T8'],
  AF: ['ZS', 'ZR', 'ZT', 'ZU', '5H', '5N', '5Z', '5R', 'CN', '7X', 'SU', 'ST', 'ET', 'EA8', 'EA9', 'CT3', 'D4', 'D2', '6W', 'TU', '9G', '9J', '9Q', 'V5', 'A2', '3B8',
    'FR', 'S7', '3V', 'TZ', 'TT', 'TR', 'TJ', '5X', '7Q', 'C9', '9X', '9U', '5T', '5U', '5V', 'EL', '9L', '3X', 'J5', 'TY', 'Z2', '7P', '3DA', 'ZD7', 'ZD8', 'D6', 'TL', 'E3', 'J2', 'T5']
};

/** 相手の大陸（H1）：'AF'・'EU'・'AS'・'NA'・'SA'・'OC'。日本の局・表にない呼出符号は ''（表にない海外局は審査が「要確認」に出す） */
function settingsContinentOf(call) {
  const b = settingsBaseCall(call);
  if (!b || settingsIsJapaneseCall(b)) return '';
  const ru = /^(U[A-I]|R[A-Z]?)(\d)/.exec(b); // ロシア：数字が 8・9・0 ならアジア
  if (ru && /^(U[A-I]|R)/.test(b)) return /[890]/.test(ru[2]) ? 'AS' : 'EU';
  let best = '', cont = '';
  Object.keys(SETTINGS_CONTINENT_PREFIXES).forEach(function (c) {
    SETTINGS_CONTINENT_PREFIXES[c].forEach(function (p) {
      if (p.length > best.length && b.indexOf(p) === 0) { best = p; cont = c; }
    });
  });
  return cont;
}

/** マルチ一覧の名前から、市・町・村の種類（H2。オール青森）。「○○市」→'市'、「○○町」→'町'、「○○村」→'村'。ほか（区・郡・都府県）は '' */
function settingsTownKindOf(name) {
  const m = /([市町村])$/.exec(String(name == null ? '' : name).replace(/[\s　]+/g, ''));
  return m ? m[1] : '';
}

/** ログのモード欄が「数えないモード」（FT8 など。H4）か。当たる交信は不備にせず得点対象外にする */
function settingsIsIgnoredMode(cfg, rawMode) {
  const m = toHankaku(String(rawMode == null ? '' : rawMode)).replace(/\s+/g, '').toUpperCase();
  return !!m && ((cfg && cfg.ignoredModes) || []).indexOf(m) >= 0;
}

/**
 * その局区分・種目の局にかかる参加の条件（「規約_条件」。H7）。戻り値は cfg.entryConditions の行の配列：
 * {cls: 局区分（'' は全部）, categories: 種目コードの配列（空は全部）, partnerCls: '管内局' など（'' なら partnerPrefs）, partnerPrefs: 都府県の番号の配列, count: 局数, fail: 'checklog'|'unranked'}
 */
function settingsEntryConditionsFor(cfg, cls, code) {
  return ((cfg && cfg.entryConditions) || []).filter(function (c) {
    return (!c.cls || c.cls === cls) && (!c.categories.length || c.categories.indexOf(code) >= 0);
  });
}

// ---- △から対応する20件の小さな追加（指示書_△から対応する20件_小さな追加J2〜J15。申し送り No.304）。審査・受付・送信・Web が使う

/** K4：「ナンバーの後ろの自由な部分」の形のうち、どんな文字でもよい形（6mAM の送信機の名前 FT991AM・TS600改・自作。No.320） */
const SETTINGS_ANY_TAIL = 'どんな文字でも';

/**
 * K4：「どんな文字でも」の後ろの部分を、比べる形にそろえる（全角を半角、英字を大文字、「-」と空白を外す。FT-991AM と FT991AM は同じ。No.320）。
 * それでも似ている名前（IC-905 と IC905XG など）は、そろえない（委員が読み替えの表で直す）
 */
function settingsNormalizeAnyTail(v) {
  return toHankaku(String(v == null ? '' : v)).toUpperCase().replace(/[\s\-‐－−―]/g, '');
}

/** J6：ナンバーの後ろの自由な部分の形をそろえる（「英字2字」「数字3桁」「数字」「英字」「英数字」「英数字4字」）。読めなければ null */
function settingsNormalizeTailShape(v) {
  const t = toHankaku(String(v == null ? '' : v)).replace(/\s+/g, '');
  if (t === SETTINGS_ANY_TAIL) return t; // K4（6mAM の送信機の名前。No.320）
  const m = /^(英字|数字|英数字)(?:(\d+)(字|桁))?$/.exec(t);
  if (!m) return null;
  if (m[2] && !(Number(m[2]) > 0)) return null;
  return m[1] + (m[2] ? Number(m[2]) + (m[1] === '数字' ? '桁' : '字') : '');
}

/** J6：比べる前にそろえる（全角を半角、英字を大文字、前後の空白を外す。途中の空白・記号はそのまま。指示書の 5. の 5） */
function settingsNormalizeFreeText(v) {
  return toHankaku(String(v == null ? '' : v)).trim().toUpperCase();
}

/**
 * J6：ナンバーを前の部分と後ろの自由な部分に分ける（京都の「市区郡符号＋イニシャル2字」、KCWA の「都府県支庁略称＋連番」）。
 * 「規約_基本」の「ナンバーの後ろの自由な部分」の形を書いた順に当てはめ、前の部分が1文字以上残る最初の形で分ける。
 * 戻り値 {head: 前の部分, tail: 後ろの部分, shape: 当てはまった形}。形がない・当てはまらなければ {head: そろえたナンバー, tail: '', shape: ''}。
 * 後ろの部分は、相手局が送ったナンバーの後ろの部分と settingsNormalizeFreeText でそろえて比べる。長い文字（JA0-OSO の電文）でも動く
 */
function settingsSplitNumberTail(cfg, no) {
  const n = settingsNormalizeFreeText(no);
  const shapes = (cfg && cfg.numberTailShapes) || [];
  for (let i = 0; i < shapes.length; i++) {
    if (shapes[i] === SETTINGS_ANY_TAIL) { // K4（No.320）：空白があれば最初の空白の前、なければ先頭の数字の続きが前の部分。後ろの部分は settingsNormalizeAnyTail でそろえる
      const sp = /^(\S+)\s+(.+)$/.exec(n), dg = /^(\d+)(.*\D.*)$/.exec(n);
      const r = sp || dg;
      const tail = r ? settingsNormalizeAnyTail(r[2]) : '';
      if (r && tail) return { head: r[1], tail: tail, shape: shapes[i] };
      continue;
    }
    const m = /^(英字|数字|英数字)(?:(\d+)(?:字|桁))?$/.exec(shapes[i]);
    if (!m) continue;
    const cls = m[1] === '英字' ? '[A-Z]' : m[1] === '数字' ? '[0-9]' : '[A-Z0-9]';
    const re = new RegExp('^(.+?)(' + cls + (m[2] ? '{' + m[2] + '}' : '+') + ')$');
    const r = re.exec(n);
    if (r) return { head: r[1], tail: r[2], shape: shapes[i] };
  }
  return { head: n, tail: '', shape: '' };
}

/** J6：後ろの部分をマルチに数えるか（「後ろの部分をマルチに数える形」に、その形があるか） */
function settingsTailIsMulti(cfg, shape) {
  return !!shape && ((cfg && cfg.tailMultiShapes) || []).indexOf(shape) >= 0;
}

/**
 * J4：受けたナンバーの前の印を外す（ACC ロケーターのメンバー局の M。MPM95RP → PM95RP）。
 * 戻り値 {no: 印を外したナンバー, mark: 外した印（なければ ''）}。長い印から試す。外すと残りが空になるときは外さない
 */
function settingsSplitNumberPrefixMark(cfg, no) {
  const n = settingsNormalizeNumber(no);
  const marks = ((cfg && cfg.numberPrefixMarks) || []).slice().sort(function (a, b) { return b.length - a.length; });
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m && n.length > m.length && n.slice(0, m.length) === m) return { no: n.slice(m.length), mark: m };
  }
  return { no: n, mark: '' };
}

/**
 * そのエリア（呼出符号のエリアの数字 '0'～'9'）が管内のエリアか。「管内のエリア」が「全部」なら、どのエリアも管内（KCJ・KCWA の国内局。No.309）。
 * 全国型（「管内のエリア」が空）なら false
 */
function settingsIsHomeArea(cfg, area) {
  const h = cfg && cfg.homeArea;
  if (!h || area == null || area === '') return false;
  if (h === SETTINGS_ALL_AREAS) return /^[0-9]$/.test(String(area));
  return String(area) === h;
}

/** J4：この相手局とは、日が違えば重複にしないか（「日ごとに重複を数える相手の呼出符号」。移動の表示は外して比べる） */
function settingsIsDailyDupCall(cfg, call) {
  const list = (cfg && cfg.dailyDupCalls) || [];
  return list.length > 0 && list.indexOf(settingsBaseCall(call)) >= 0;
}

/**
 * J7：そのバンドで、その局区分の局が送るナンバーの種類（['市','郡','区'] など）。
 * 「規約_基本」の「バンドで変わるナンバー」にそのバンド（かまとまり）があれば、その種類。なければ「管内局が送るナンバー」か「管外局が送るナンバー」
 */
function settingsNumberKindsFor(cfg, cls, bandName) {
  const band = ((cfg && cfg.bands) || []).filter(function (b) { return b.name === bandName; })[0];
  const hit = ((cfg && cfg.bandNumberKinds) || []).filter(function (x) {
    return x.bands.indexOf(bandName) >= 0 || !!(band && band.group && x.bands.indexOf(band.group) >= 0);
  })[0];
  if (hit) return hit.kinds.slice();
  return ((cls === '管内局' ? cfg.insideNumberKinds : cfg.outsideNumberKinds) || []).slice();
}

/**
 * J7：そのバンドで使う、その局区分のマルチの数え方（cfg.multiRules[cls] か、その bandRules のうちそのバンドを書いた行）。
 * 戻り値は {home, other, continents?, secondMulti?, markCountAdd?, otherMarks?, notInList?, bands?}。局区分の行がなければ null
 */
function settingsMultiRuleFor(cfg, cls, bandName) {
  const base = cfg && cfg.multiRules ? cfg.multiRules[cls] : null;
  if (!base) return null;
  const band = ((cfg && cfg.bands) || []).filter(function (b) { return b.name === bandName; })[0];
  const hit = (base.bandRules || []).filter(function (x) {
    return x.bands.indexOf(bandName) >= 0 || !!(band && band.group && x.bands.indexOf(band.group) >= 0);
  })[0];
  return hit || base;
}

/**
 * J3：受けたナンバーの都府県（振興局）から、相手局を3つ目の局区分にするか（HRTC 旭川の道内局）。
 * pref は numberPref の値（北海道の振興局・市郡区は '01'）か振興局の番号。「3つ目の局区分にする都府県」が空なら false。
 * 管内局かどうかは先に決める（管内局ならこれは使わない）
 */
function settingsIsThirdClsPref(cfg, pref) {
  const list = (cfg && cfg.thirdClsPrefs) || [];
  if (!list.length || !pref || !settingsThirdCls(cfg)) return false;
  const p = String(pref);
  return list.some(function (x) { return x === p || (x === '01' && /^1(0[1-9]|1[0-4])$/.test(p)); });
}

/** J3：「管内の都府県」に書いた市の番号（JCC の4〜6桁。HRTC 旭川の '0102'）。なければ [] */
function settingsHomeCityCodes(cfg) {
  return ((cfg && cfg.homePrefs) || []).filter(function (p) { return /^\d{4,6}$/.test(p); });
}

/** J5：係数の行（「規約_係数」）。名前がなければ null */
function settingsCoefficient(cfg, name) {
  const n = toHankaku(String(name == null ? '' : name)).trim();
  return ((cfg && cfg.coefficients) || []).filter(function (c) { return c.name === n; })[0] || null;
}

/** J5：総得点に係数を掛けて、端数を決める（切り捨て・切り上げ・四捨五入）。係数の名前が空・ないときは、そのままの総得点 */
function settingsApplyCoefficient(cfg, name, score) {
  const c = settingsCoefficient(cfg, name);
  if (!c) return score;
  const v = Math.round(score * c.factor * 1e6) / 1e6; // 2.5 × 3 の 7.5000000001 のような誤差をなくす
  return c.rounding === 'floor' ? Math.floor(v) : c.rounding === 'round' ? Math.round(v) : Math.ceil(v);
}

/**
 * その局区分の局に足すボーナスマルチの数（No.327）。「ボーナスマルチ」が「管外局＝1」のように局区分ごとなら、その局区分の数（書いていない局区分は 0）。
 * 数だけなら、どの局区分も cfg.bonusMulti。cls を渡さないときは cfg.bonusMulti（今までどおり。局区分ごとなら、いちばん大きい数）
 */
function settingsBonusMultiFor(cfg, cls) {
  const by = (cfg && cfg.bonusMultiByCls) || {};
  if (cls && Object.keys(by).length) return by[cls] || 0;
  return (cfg && cfg.bonusMulti) || 0;
}

/** J9：ボーナスマルチを足したマルチの合計（マルチの合計が1つ以上のときだけ足す。全体で1回）。cls：自局の局区分（局区分ごとのとき。No.327） */
function settingsMultiWithBonus(cfg, multiTotal, cls) {
  const b = settingsBonusMultiFor(cfg, cls);
  return multiTotal > 0 && b > 0 ? multiTotal + b : multiTotal;
}

/**
 * K1：全部と交信したら掛ける数（「規約_全部と交信」。奈良 2m SSB の B マルチ。No.331）。
 *   entries：マルチ一覧（parseZlogDat・settingsParseAbbrevDat の [{no, kind, pref}]）、receivedNos：有効な交信で受けたナンバー（印を外したもの）の配列
 * 戻り値 {factor: 満たした行の掛ける数をすべて掛けた数（なければ 1）, rows: [{pref, kind, factor, need: 一覧にある数, got: 受けた数, done: 満たしたか}]}。
 * 一覧にその都府県・種類のナンバーが1つもない行は満たさない
 */
function settingsAllWorkedFactor(cfg, entries, receivedNos) {
  const got = {};
  (receivedNos || []).forEach(function (n) { got[toHankaku(String(n == null ? '' : n)).replace(/\s+/g, '').toUpperCase()] = true; });
  let factor = 1;
  const rows = ((cfg && cfg.allWorkedFactors) || []).map(function (x) {
    const nos = {};
    (entries || []).forEach(function (e) { if (e && e.pref === x.pref && e.kind === x.kind) nos[String(e.no).toUpperCase()] = true; });
    const all = Object.keys(nos);
    const have = all.filter(function (n) { return got[n]; }).length;
    const done = all.length > 0 && have === all.length;
    if (done) factor *= x.factor;
    return { pref: x.pref, kind: x.kind, factor: x.factor, need: all.length, got: have, done: done };
  });
  return { factor: factor, rows: rows };
}

/** 順位を付けるか（「規約_基本」の「順位を付ける」。空＝付ける。L1。No.337） */
function settingsRanked(cfg) {
  return !(cfg && cfg.ranked === false);
}

/**
 * 交信局数で当たった賞（「規約_賞」。L2。No.337）。
 * count：有効な交信局数（SWL は受信局数）。partners：有効な交信の相手の配列 [{ cls: '管内局' など, pref: 都府県の番号, marks: 受けた印の配列 }]（同じ局は1回）。
 * 戻り値：当たった賞の配列（「規約_賞」の行の順。段階の賞は当たったものを全部。いちばん上は最後のもの）。それぞれ { name, minQsos, sendCertificate }
 */
function settingsPrizesFor(cfg, count, partners) {
  return ((cfg && cfg.prizes) || []).filter(function (x) {
    if (!(count >= x.minQsos)) return false;
    if (!x.partnerCls && !(x.partnerPrefs || []).length && !(x.partnerMarks || []).length) return true;
    const hit = (partners || []).filter(function (p) {
      if (!p) return false;
      if ((x.partnerMarks || []).length) return (p.marks || []).some(function (m) { return x.partnerMarks.indexOf(String(m).toUpperCase()) >= 0; });
      if (x.partnerCls) return p.cls === x.partnerCls;
      return x.partnerPrefs.indexOf(p.pref) >= 0;
    }).length;
    return hit >= (x.partnerCount || 1);
  }).map(function (x) { return { name: x.name, minQsos: x.minQsos, sendCertificate: !!x.sendCertificate }; });
}

function settingsNormalizeWish_(s) {
  return toHankaku(String(s == null ? '' : s)).replace(/[\s　]+/g, '').toUpperCase();
}

/**
 * 意見欄の希望（「規約_意見欄の希望」。L3。No.337）。comment：サマリーシートの意見欄の文。
 * 戻り値：'yes'（希望する）・'no'（希望しない）・'mount'（台紙も希望）・''（当たる語がない）。いくつも当たるときは、いちばん長い語の意味
 */
function settingsCommentWish(cfg, comment) {
  const c = settingsNormalizeWish_(comment);
  let best = null;
  ((cfg && cfg.commentWishes) || []).forEach(function (x) {
    const w = settingsNormalizeWish_(x.word);
    if (w && c.indexOf(w) >= 0 && (!best || w.length > best.len)) best = { len: w.length, wish: x.wish };
  });
  return best ? best.wish : '';
}

/**
 * 重複を日付ごとに数えるときの、交信の日（「重複交信の単位」が「バンドと日付ごと」。L4。No.337）。
 * date：ログの日付（日本時間。'2027-01-02' か '2027/1/2' など）、time：時刻（'0830' か '08:30'）。
 * 戻り値：'bandday' なら日本時間の日、'banddayutc' なら UTC の日（9時間引いた日）を 'YYYY-MM-DD' で。ほかの単位・読めないときは ''
 */
function settingsDupDay(cfg, date, time) {
  const unit = cfg && cfg.dupUnit;
  if (unit !== 'bandday' && unit !== 'banddayutc') return '';
  const m = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/.exec(toHankaku(String(date == null ? '' : date)).trim());
  if (!m) return '';
  const pad = function (n) { return (n < 10 ? '0' : '') + n; };
  if (unit === 'bandday') return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
  const t = /^(\d{1,2}):?(\d{2})/.exec(toHankaku(String(time == null ? '' : time)).trim());
  const h = t ? +t[1] : 0;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], h - 9, t ? +t[2] : 0));
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}

/** J13：総得点にマルチを使わないコンテストか（「総得点の計算」が「各バンドの得点の合計（マルチなし）」） */
function settingsNoMulti(cfg) {
  return !!cfg && cfg.scoreFormula === 'sumPoints';
}

/** 総得点を、バンドごとの総得点（得点の和×マルチの和）の合計にするか（「総得点の計算」が「各バンドの総得点の合計」。6mAM。No.320） */
function settingsSumBandTotals(cfg) {
  return !!cfg && cfg.scoreFormula === 'sumBandTotals';
}

/**
 * 自局の送ったナンバーから、自動で入れる係数（「規約_係数」の「自局のナンバーにこの語があれば入れる」。6mAM の自作機・改造機。No.320）。
 * sentNumbers：自局が送ったナンバー（1つか配列）。語が入っている最初の係数を返す（なければ null）。語は settingsNormalizeAnyTail でそろえて探す
 */
function settingsAutoCoefficient(cfg, sentNumbers) {
  const list = [].concat(sentNumbers == null ? [] : sentNumbers).map(settingsNormalizeAnyTail);
  return ((cfg && cfg.coefficients) || []).filter(function (c) {
    return (c.autoWords || []).some(function (w) { const k = settingsNormalizeAnyTail(w); return !!k && list.some(function (n) { return n.indexOf(k) >= 0; }); });
  })[0] || null;
}

/** J13：この2局の交信が、印のない局どうしなので無効か（「印のない局どうしの交信は無効」。印は受けた・送ったナンバーの後ろの印） */
function settingsUnmarkedPairInvalid(cfg, selfMark, otherMark) {
  return !!(cfg && cfg.unmarkedPairInvalid) && !selfMark && !otherMark;
}

/** J15：順位の点の表の文字を読む。「30局まで1位10点、50局まで1位15点、それ以上1位20点」→ [{max: 30, top: 10}, {max: 50, top: 15}, {max: 0, top: 20}]（max 0 は上限なし）。読めなければ null */
function settingsParseRankTable(v) {
  const parts = toHankaku(String(v == null ? '' : v)).split(/[、,，]/).map(function (x) { return x.replace(/\s+/g, ''); }).filter(String);
  if (!parts.length) return null;
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const m = /^(?:(\d+)局まで|それ以上)1位(\d+)点$/.exec(parts[i]);
    if (!m || !(Number(m[2]) >= 1)) return null;
    const max = m[1] ? Number(m[1]) : 0;
    if ((i < parts.length - 1) !== !!max) return null;           // 「それ以上」はいちばん後ろだけ
    if (max && out.length && max <= out[out.length - 1].max) return null; // 局数は小さい順
    out.push({ max: max, top: Number(m[2]) });
  }
  return out;
}

/** J15：順位の点の表を文字にする（settingsParseRankTable の逆） */
function settingsRankTableText(t) {
  return (t || []).map(function (x) { return (x.max ? x.max + '局まで' : 'それ以上') + '1位' + x.top + '点'; }).join('、');
}

/** J15：その種目の順位（1〜）と参加局数から、クラブ対抗の点（1位の点から1点ずつ減り、いちばん低くて1点）。順位の点を使わないコンテストは null */
function settingsClubRankPoints(cfg, rank, entrants) {
  const cc = cfg && cfg.clubCompetition;
  if (!cc || cc.scoreBy !== 'rankPoints' || !cc.rankPointTable || !(rank >= 1)) return null;
  const row = cc.rankPointTable.filter(function (x) { return !x.max || entrants <= x.max; })[0];
  if (!row) return null;
  return Math.max(row.top - rank + 1, 1);
}

// ---- 局区分を3つにする（F。指示書_局区分を3つにする_Cabrillo形式。申し送り No.268）。審査・受付・送信・Web が使う

/** 3つ目の局区分の名前（三重なら '県人局'）。使わないコンテストは '' */
function settingsThirdCls(cfg) {
  return (cfg && cfg.thirdClsName) || '';
}

/** 局区分の一覧：['管内局', '管外局'] か、3つ目があれば ['管内局', '管外局', '県人局'] */
function settingsClsList(cfg) {
  const t = settingsThirdCls(cfg);
  return ['管内局', '管外局'].concat(t ? [t] : []);
}

/**
 * 受けたナンバーの後ろの印から決まる相手局の局区分（「印と局区分」）。mark：settingsSplitNumberMark の mark（印なしは ''）。
 * 「印と局区分」が空、または書いていない印なら ''（今までどおりナンバーで決める）
 */
function settingsClsOfMark(cfg, mark) {
  const m = String(mark == null ? '' : mark).toUpperCase();
  const hit = ((cfg && cfg.markCls) || []).filter(function (x) { return x.mark === m; })[0];
  return hit ? hit.cls : '';
}

/**
 * 局区分 a の局と b の局が交信できるか。管内局が入れば交信できる。3つ目の局区分は「3つ目の局区分の局が交信できる相手」
 * （「管内局とだけ」なら管内局とだけ）。管外局どうしは「管外局は管内局とだけ交信できる」が「する」なら交信できない
 */
function settingsMayWork(cfg, a, b) {
  if (a === '管内局' || b === '管内局') return true;
  const t = settingsThirdCls(cfg);
  if (t && (a === t || b === t)) return cfg.thirdClsMayWork !== 'homeOnly';
  return !(cfg && cfg.outsideMayWorkOnlyHome);
}

// ---- ほぼ対応の5件の小さな追加（指示書_ほぼ対応の5件_小さな追加。申し送り No.224）。審査・受付・Web が使う

/** 全国型のコンテスト（「管内の都府県」が空。管内・管外の区別がない。F1）か */
function settingsIsNationwide(cfg) {
  if (cfg && cfg.homeStationBy === 'shape') return false; // 管内局を送るナンバーの形で決めるコンテスト（ふるさと）は全国型にしない（No.258）
  return !((cfg && cfg.homePrefs) || []).length;
}

/**
 * 「規約_時間帯」の1行の時刻（'15:00' など）を、開催期間（byLabel：periodsFromBasicRows の byLabel）の開始の日の日時にする。F2
 * 戻り値 {start, end}（'YYYY-MM-DD hh:mm'）。終了が開始より前（同じ）なら次の日。'24:00' は次の日の 00:00。開催期間がなければ null
 */
function settingsBandTimePeriod(bt, byLabel) {
  const p = (byLabel || {})[bt.periodLabel || '開催期間1'];
  if (!p) return null;
  const day = String(p.start).slice(0, 10);
  const s = jstStringToMinutes(day + ' ' + bt.start);
  let e = jstStringToMinutes(day + ' ' + bt.end);
  if (e <= s) e += 24 * 60;
  return { start: minutesToJst(s), end: minutesToJst(e) };
}

/**
 * そのバンド（バンド名）・モードの区分（'電信'・'電話'・'デジタル'）の交信に当てはまる時間帯 [{start, end}]。F2
 * 「規約_時間帯」に当てはまる行がなければ null（開催期間だけで見る）。行の時間帯は settingsConfigWithBasic_ が bt.periods に入れる
 */
/** 得点の表の1行の条件の数（バンド・モード・自局・相手局のうち空でないもの。相手局の「同じ／違う都府県の管内局」は「管内局」より細かいので2つと数える） */
function pointRuleWeight(pr) {
  return (pr.band || pr.bands ? 1 : 0) + (pr.mode ? 1 : 0) + (pr.selfCls ? 1 : 0) + (pr.otherCls ? (/都府県/.test(pr.otherCls) ? 2 : 1) : 0) +
    (pr.otherMark ? 1 : 0) + (pr.selfCategories ? 1 : 0) + // 相手の印・自局の種目（No.252）
    (pr.otherTownKind ? 1 : 0) + (pr.otherCalls ? 100 : 0) +
    (pr.numberPartMissing ? 50 : 0); // ナンバーの一部がない交信（J4）の行は、印などの行より先に使う（No.304） // 相手の市町村の種類（H2）。相手の呼出符号（H8）の行は、ほかの行より先に使う（No.275）
}

/** 得点の表の1行のバンドの条件（バンド名かまとまりの名前の配列。空なら null）。No.252 で「、」区切りの2つ以上を書けるようにした */
function pointRuleBands(pr) {
  return pr.bands ? pr.bands : pr.band ? [pr.band] : null;
}

/** 得点の表の行 r が、行 a の条件を全部持っているか（同じ値で）。重なる2行を両方含む行があればエラーにしない（静岡の ×2・×2・×4。No.252） */
function pointRuleCovers(r, a) {
  const same = function (x, y) { return JSON.stringify(x || null) === JSON.stringify(y || null); };
  if (pointRuleBands(a) && !same(pointRuleBands(r), pointRuleBands(a))) return false;
  if (a.mode && r.mode !== a.mode) return false;
  if (a.selfCls && r.selfCls !== a.selfCls) return false;
  if (a.otherCls && r.otherCls !== a.otherCls) return false;
  if (a.otherMark && r.otherMark !== a.otherMark) return false;
  if (a.selfCategories && !same(r.selfCategories, a.selfCategories)) return false;
  if (a.otherTownKind && r.otherTownKind !== a.otherTownKind) return false;
  if (a.otherCalls && !same(r.otherCalls, a.otherCalls)) return false;
  if (a.numberPartMissing && !r.numberPartMissing) return false; // J4（No.304）
  return true;
}

/** 得点の表の2行が、同じ交信に当てはまりうるか（読み込みのエラーで使う） */
function pointRulesOverlap(a, b, cfg) {
  const ab = pointRuleBands(a), bb = pointRuleBands(b);
  if (ab && bb) {
    const namesOf = function (list) {
      return (cfg.bands || []).filter(function (bd) { return list.indexOf(bd.name) >= 0 || (bd.group && list.indexOf(bd.group) >= 0); }).map(function (bd) { return bd.name; });
    };
    const bn = namesOf(bb);
    if (!namesOf(ab).some(function (n) { return bn.indexOf(n) >= 0; })) return false;
  }
  if (a.otherMark && b.otherMark && a.otherMark !== b.otherMark) return false;
  if (a.otherTownKind && b.otherTownKind && a.otherTownKind !== b.otherTownKind) return false;
  if (a.otherCalls && b.otherCalls && !a.otherCalls.some(function (c) { return b.otherCalls.indexOf(c) >= 0; })) return false;
  if (a.selfCategories && b.selfCategories && !a.selfCategories.some(function (c) { return b.selfCategories.indexOf(c) >= 0; })) return false;
  if (a.mode && b.mode && a.mode !== b.mode) return false;
  if (a.selfCls && b.selfCls && a.selfCls !== b.selfCls) return false;
  if (a.otherCls && b.otherCls && a.otherCls !== b.otherCls) {
    const base = function (x) { return /管内局$/.test(x) ? '管内局' : x; };
    if (base(a.otherCls) !== base(b.otherCls)) return false;           // 管内局と管外局
    if (a.otherCls !== '管内局' && b.otherCls !== '管内局') return false; // 同じ都府県と違う都府県
  }
  return true;
}

/** 得点の表の1行が、交信 q に当てはまるか（pointsForQso の中身） */
function pointRuleMatches(pr, q) {
  const bands = pointRuleBands(pr);
  if (bands) {
    const b = q.band || {};
    if (bands.indexOf(b.name) < 0 && !(b.group && bands.indexOf(b.group) >= 0)) return false;
  }
  if (pr.otherMark && (q.otherMarks || []).indexOf(pr.otherMark) < 0) return false;
  if (pr.selfCategories && pr.selfCategories.indexOf(q.selfCategory) < 0) return false;
  if (pr.otherTownKind && q.otherTownKind !== pr.otherTownKind) return false; // H2（No.275）
  if (pr.otherCalls && pr.otherCalls.indexOf(settingsBaseCall(q.otherCall)) < 0) return false; // H8（No.275）
  if (pr.numberPartMissing && !q.numberPartMissing) return false; // J4（No.304）
  if (pr.mode && q.modeClass !== pr.mode) return false;
  if (pr.selfCls && q.selfCls !== pr.selfCls) return false;
  if (pr.otherCls) {
    if (pr.otherCls !== '同じ都府県の管内局' && pr.otherCls !== '違う都府県の管内局') return q.otherCls === pr.otherCls; // 管内局・管外局・3つ目の局区分（No.268）
    if (q.otherCls !== '管内局' || !q.selfPref || !q.otherPref) return false; // 都府県が分からなければ当てはまらない
    return (q.selfPref === q.otherPref) === (pr.otherCls === '同じ都府県の管内局');
  }
  return true;
}

/**
 * 1交信の得点（指示書_得点の表と文字のナンバー の 1.2。申し送り No.240。審査・送信・Web が使う）。
 * q：{band: {name, group}（cfg.bands の1つ）, modeClass: '電信'|'電話'|'デジタル', selfCls: 自局の局区分, otherCls: 相手局の局区分（'管内局'|'管外局'|3つ目の局区分の名前）,
 *     selfPref: 自局が送ったナンバーの都府県番号, otherPref: 受けたナンバーの都府県番号,
 *     otherMarks: 相手の印の配列（受けたナンバーの印・相手の呼出符号の印の代表・相手が記念局なら '記念局'。No.252）, selfCategory: 自局の種目コード（No.252）,
 *     otherTownKind: 相手が受けたナンバーの市・町・村（settingsTownKindOf。H2）, otherCall: 相手の呼出符号（H8。移動の表示は外して比べる）,
 *     numberPartMissing: ナンバーの一部（ACC ロケーターのグリッド）を交換しなかった交信なら true（J4。No.304）}。
 *     分からないものは空でよい（その条件の行に当てはまらない）
 *   ・都府県番号は numberPref の値（北海道の振興局・市郡区は '01'）。「同じ／違う都府県の管内局」の行だけが使う
 *   ・SWL のログは、自局＝送信局、相手局＝送信局の交信相手
 * 「規約_得点」の点の行のうち、当てはまって条件のいちばん多い行の点（なければ「1交信の得点」）に、
 * 倍率の行のうち、当てはまって条件のいちばん多い行の倍率を掛ける。「規約_得点」がバンドの列だけなら、今までの pointsForBand と同じ点
 */
function pointsForQso(cfg, q) {
  q = q || {};
  let best = null, mul = null;
  (cfg.pointRules || []).forEach(function (pr) {
    if (!pointRuleMatches(pr, q)) return;
    if (pr.multiplier) { if (!mul || pointRuleWeight(pr) > pointRuleWeight(mul)) mul = pr; }
    else if (!best || pointRuleWeight(pr) > pointRuleWeight(best)) best = pr;
  });
  const p = best ? best.points : cfg.pointsPerQso;
  return mul ? p * mul.multiplier : p;
}

// bandTimesFor：上の説明のとおり。categoryCode（自局の種目コード）を渡すと、「規約_時間帯」の「種目」にその種目を書いた行だけを使う（J11。No.304）。
// 渡さないとき・その種目の行がないときは、「種目」が空の行だけを使う（今までどおり）
function bandTimesFor(cfg, bandName, modeClass, categoryCode) {
  const band = ((cfg && cfg.bands) || []).filter(function (b) { return b.name === bandName; })[0];
  const key = settingsNormalizeCategoryCode(categoryCode || '');
  const forCat = function (bt) { return bt.categories && key && bt.categories.some(function (c) { return settingsNormalizeCategoryCode(c) === key; }); };
  const all = ((cfg && cfg.bandTimes) || []).filter(function (bt) {
    const okBand = !bt.bands || bt.bands.indexOf(bandName) >= 0 || !!(band && band.group && bt.bands.indexOf(band.group) >= 0);
    return okBand && (!bt.mode || bt.mode === modeClass);
  });
  // 種目を書いた行（J11。No.304）は、その種目の局だけにかかり、その種目では種目のない行より先に使う
  const mine = all.filter(forCat);
  const rows = mine.length ? mine : all.filter(function (bt) { return !bt.categories; });
  if (!rows.length) return null;
  const out = [];
  rows.forEach(function (bt) { (bt.periods || []).forEach(function (p) { out.push(p); }); });
  return out;
}

/**
 * 1つのバンドだけのログの、読み替え先のシングルバンドの種目。F4
 * 「規約_基本」の「1つのバンドだけのログはシングルバンドの種目とみなす」が「しない」、種目 c が「読み替えない」・SWL・もうそのバンドだけの種目なら null。
 * 読み替え先：同じ局区分・シングルオペ／マルチオペ・モード・開催部門で、SWL でなく、対象バンドがそのバンド1つだけの種目。なければ null
 */
function singleBandCategoryFor(cfg, c, bandName) {
  if (!cfg || !cfg.singleBandReclass || !c || c.noSingleBandReclass || c.swl) return null;
  const only = function (x) { return !x.bandGroup && x.bands && x.bands.length === 1 && x.bands[0] === bandName; };
  if (only(c)) return null;
  return (cfg.categories || []).filter(function (x) {
    return x !== c && only(x) && !x.swl && x.cls === c.cls && x.op === c.op && (x.mode || '') === (c.mode || '') && (x.section || '') === (c.section || '');
  })[0] || null;
}

/** 記念局の呼出符号の頭（「規約_基本」の「記念局の頭」。空なら今までの 8J・8N）。F5 */
function settingsMemorialPrefixes(cfg) {
  const p = (cfg && cfg.memorialPrefixes) || [];
  return p.length ? p.slice() : ['8J', '8N'];
}

/**
 * サマリーの空中線電力（<POWER>）をワットの数にする。「5」「5W」「0.5W」「500mW」「1kW」「５Ｗ」など。読めなければ null。F6
 * 電力記号（P・L・M・H）だけのときは読めない（null）
 */
function summaryPowerWatts(text) {
  const t = toHankaku(String(text == null ? '' : text)).replace(/[\s,]/g, '').toUpperCase();
  const m = /^(\d+(?:\.\d+)?)(MW|KW|W)?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === 'MW' ? n / 1000 : m[2] === 'KW' ? n * 1000 : n;
}

/** 都府県名・振興局名の書き方の案内（読めなかったときのエラーの文） */
const SETTINGS_PREF_HINT = '「長野県」のように都府県名で書いてください。北海道の一部なら振興局名（例：石狩振興局）';

/**
 * 都府県名・振興局名・番号 → 番号（'15'、'106' など）。分からなければ null。
 * 振興局（北海道の一部だけが管内のコンテスト。申し送り No.200）は、03_master.js の prefCodeOfName で読む。
 * 03_master.js が入っていない組み立て（結果ページ）では、都府県だけを読む
 */
function settingsPrefCode(s) {
  if (typeof prefCodeOfName === 'function') return prefCodeOfName(s);
  const t = toHankaku(String(s || '')).trim();
  if (PREF_TABLE[t]) return t;
  const keys = Object.keys(PREF_TABLE);
  for (let i = 0; i < keys.length; i++) if (PREF_TABLE[keys[i]] === t) return keys[i];
  return null;
}

/** 番号 → 都府県名・振興局名（書き出し用）。分からなければ '' */
function settingsPrefName(code) {
  if (typeof prefDisplayName === 'function') return prefDisplayName(code);
  return PREF_TABLE[code] || '';
}

/** 設定 → 表（{シート名: 2次元の配列}）。値はすべて文字 */
function settingsTablesFromConfig(cfg) {
  const label = function (choices, value) {
    const c = SETTINGS_CHOICES[choices].filter(function (x) { return x[1] === value; })[0];
    if (!c && SETTINGS_CLS_CHOICES.indexOf(choices) >= 0 && value && value === settingsThirdCls(cfg)) return value; // 3つ目の局区分（No.268）
    return c ? c[0] : '';
  };
  const cell = function (item, value) {
    if (value == null) return '';
    if (item.key === 'thirdClsMayWork' && !settingsThirdCls(cfg)) return ''; // 3つ目の局区分を使わないコンテストは空（No.268）
    if (item.type === 'choice') return item.choices === 'op' ? settingsOpLabel(value, cfg) : label(item.choices, value);
    if (item.type === 'prefs') return value.map(function (p) { return settingsPrefName(p) || p; }).join('、');
    if (item.type === 'list' || item.type === 'kinds') return value.join('、');
    if (item.type === 'modeGroups') return cfg.dupKeepHighest ? SETTINGS_DUP_KEEP_HIGHEST : value.map(function (g) { return g.join('、'); }).join('／'); // No.258・No.275
    if (item.type === 'clsCodes') return value.map(function (x) { return x.cls + '＝' + x.code; }).join('、'); // No.300
    if (item.type === 'bandKinds') return value.map(function (x) { return x.bands.join('、') + '＝' + x.kinds.join('、'); }).join('／'); // J7（No.304）
    if (item.type === 'tailShapes') return value.join('、'); // J6（No.304）
    if (item.type === 'aliases') return value.map(function (x) { return x.from + '＝' + x.to; }).join('、'); // No.320
    if (item.type === 'rankTable') return settingsRankTableText(value); // J15（No.304）
    if (item.type === 'markCls') return value.map(function (x) { return (x.mark || '印なし') + '＝' + x.cls; }).join('、'); // No.268
    if (item.key === 'bonusMulti' && Object.keys(cfg.bonusMultiByCls || {}).length) { // 局区分ごと（No.327）
      return Object.keys(cfg.bonusMultiByCls).map(function (k) { return k + '＝' + cfg.bonusMultiByCls[k]; }).join('、');
    }
    if ((item.type === 'number' || item.type === 'bonusMulti') && item.optional && value === 0 && (item.key === 'opDaysMax' || item.key === 'confirmedBonus' || item.key === 'bonusMulti')) return ''; // 上限なし（No.258）・足さない（No.275）
    return String(value);
  };
  const terms = settingsOpTerms(cfg); // 「規約_種目」の見出し・値、「規約_部門と表彰」の項目の名前・値は、この呼び方の言葉で書く
  const headers = function (name) { return SETTINGS_HEADERS[name].map(function (h) { return settingsOpText(h[0], terms); }); };
  const out = {};

  out[SETTINGS_SHEETS.basic] = [headers(SETTINGS_SHEETS.basic)].concat(SETTINGS_BASIC_ITEMS.map(function (it) {
    if (it.key === 'contestNameKeywords') { // どれか1つでよい語（contestNameAnyOf）は「／」でつないで、同じマスに書く
      return [it.label, (cfg.contestNameKeywords || []).concat((cfg.contestNameAnyOf || []).map(function (g) { return g.join('／'); })).join('、'), it.help];
    }
    return [it.label, it.noCfg ? (it.key in cfg ? cfg[it.key] : it.value) : cell(it, cfg[it.key]), it.help];
  }));

  out[SETTINGS_SHEETS.bands] = [headers(SETTINGS_SHEETS.bands)].concat(cfg.bands.map(function (b) {
    return [b.name, b.labels.join('、'), String(b.mhz[0]), String(b.mhz[1]), b.group || '', ''];
  }));

  out[SETTINGS_SHEETS.categories] = [headers(SETTINGS_SHEETS.categories)].concat(cfg.categories.map(function (c) {
    return [c.code, c.name, c.cls, c.pref ? settingsPrefName(c.pref) : (c.cls === '管外局' ? SETTINGS_OUTSIDE_PREF : ''), settingsOpLabel(c.op, cfg), c.bandGroup || (c.bands || []).join('、'), '', [c.mode || ''].concat(c.extraModes || []).filter(String).join('、'), c.section || '', c.entrySlot || '', c.swl ? 'SWL' : '', c.noSingleBandReclass ? 'しない' : '', c.maxPowerW ? String(c.maxPowerW) : '', c.portablePoints ? String(c.portablePoints) : '', c.ajd ? 'AJD' : '',
      c.onePeriodOnly ? 'する' : '', c.spanTo || '', (c.nameWords || []).join('、')];
  }));

  // 「種目コードに付ける頭」（No.287）の列は、使う開催部門があるときだけ書く（使わないコンテストは前の版と同じ4列）
  const usePrefix = (cfg.sections || []).some(function (sec) { return sec.codePrefix; });
  out[SETTINGS_SHEETS.sections] = [headers(SETTINGS_SHEETS.sections).slice(0, usePrefix ? 5 : 4)].concat((cfg.sections || []).map(function (sec) {
    return [sec.name, (sec.periodLabels || []).join('、'), String(sec.order), ''].concat(usePrefix ? [sec.codePrefix || ''] : []);
  }));

  out[SETTINGS_SHEETS.points] = [headers(SETTINGS_SHEETS.points)].concat((cfg.pointRules || []).map(function (pr) {
    return [(pointRuleBands(pr) || []).join('、'), pr.mode || '', pr.selfCls || '', pr.otherCls || '', pr.multiplier ? '×' + pr.multiplier : String(pr.points),
      pr.otherMark || '', (pr.selfCategories || []).join('、'), pr.otherTownKind || '', (pr.otherCalls || []).join('、'), '', pr.numberPartMissing ? '一部がない' : ''];
  }));

  out[SETTINGS_SHEETS.bandTimes] = [headers(SETTINGS_SHEETS.bandTimes)].concat((cfg.bandTimes || []).map(function (bt) {
    return [(bt.bands || []).join('、'), bt.mode || '', bt.start, bt.end, bt.periodLabel || '開催期間1', '', (bt.categories || []).join('、')];
  }));

  out[SETTINGS_SHEETS.conditions] = [headers(SETTINGS_SHEETS.conditions)].concat((cfg.entryConditions || []).map(function (c) { // H7（No.275）
    return [c.cls || '', (c.categories || []).join('、'), c.partnerMark ? '印：' + c.partnerMark : c.partnerCls || (c.partnerPrefs || []).map(function (p) { return settingsPrefName(p) || p; }).join('、'),
      String(c.count), label('conditionFail', c.fail), ''];
  }));

  out[SETTINGS_SHEETS.prizes] = [headers(SETTINGS_SHEETS.prizes)].concat((cfg.prizes || []).map(function (x) { // L2（No.337）
    const range = x.partnerMarks && x.partnerMarks.length ? '印：' + x.partnerMarks.join('、') : x.partnerCls || (x.partnerPrefs || []).map(function (p) { return settingsPrefName(p) || p; }).join('、');
    return [x.name, String(x.minQsos), range, range ? String(x.partnerCount) : '', x.sendCertificate ? 'する' : '', ''];
  }));
  out[SETTINGS_SHEETS.commentWishes] = [headers(SETTINGS_SHEETS.commentWishes)].concat((cfg.commentWishes || []).map(function (x) { // L3（No.337）
    return [x.word, label('commentWish', x.wish), ''];
  }));
  out[SETTINGS_SHEETS.message] = [headers(SETTINGS_SHEETS.message)].concat(SETTINGS_MESSAGE_ITEMS.map(function (it) { // P1（No.345）。行は「審査の形」が「ナンバー」でも書く（値は空）
    const m = cfg.judgeType === 'message' ? cfg.message : null;
    if (!m) return [it.label, '', it.help];
    let v = '';
    if (it.type === 'range') v = m.minLen + '～' + m.maxLen;
    else if (it.type === 'choice') v = label(it.choices, !!m[it.key]);
    else if (it.key === 'repeaterPerDay') v = m.repeaterPerDay ? String(m.repeaterPerDay) : '';
    else v = m[it.key] == null ? '' : String(m[it.key]);
    return [it.label, v, it.help];
  }));
  out[SETTINGS_SHEETS.allWorked] = [headers(SETTINGS_SHEETS.allWorked)].concat((cfg.allWorkedFactors || []).map(function (x) { // K1（No.331）
    return [settingsPrefName(x.pref) || x.pref, x.kind, String(x.factor), ''];
  }));
  out[SETTINGS_SHEETS.coefficients] = [headers(SETTINGS_SHEETS.coefficients)].concat((cfg.coefficients || []).map(function (c) { // J5（No.304）
    return [c.name, String(c.factor), label('rounding', c.rounding), (c.autoWords || []).join('、'), ''];
  }));

  out[SETTINGS_SHEETS.multi] = [headers(SETTINGS_SHEETS.multi)].concat(Object.keys(cfg.multiRules).sort(function (a, b) { // 管内局・管外局・3つ目の順（No.268）
    const o = settingsClsList(cfg); return (o.indexOf(a) < 0 ? 9 : o.indexOf(a)) - (o.indexOf(b) < 0 ? 9 : o.indexOf(b));
  }).map(function (cls) {
    const m = cfg.multiRules[cls];
    const row = function (x) {
      return [cls, x.home.join('、'), x.other.join('、'), x.continents ? '数える' : '', x.secondMulti ? label('secondMulti', x.secondMulti) : '', '',
        x.markCountAdd || '', (x.otherMarks || []).join('、'), (x.bands || []).join('、'), x.notInList ? label('notInList', x.notInList) : '']; // J2・J8・J7・J12（No.304）
    };
    return [row(m)].concat((m.bandRules || []).map(row));
  }).reduce(function (a, b) { return a.concat(b); }, []));

  out[SETTINGS_SHEETS.checks] = [headers(SETTINGS_SHEETS.checks)].concat(SETTINGS_CHECK_CODES.map(function (c) {
    return [c[0], c[1], cfg.checks[c[0]] ? 'する' : 'しない'];
  }));

  const aw = cfg.awards;
  const blockValues = {
    '電信部門': (cfg.divisions || []).filter(function (d) { return d.name === '電信部門'; })[0],
    'ジュニア部門': (cfg.entryDivisions || []).filter(function (d) { return d.name === 'ジュニア部門'; })[0],
    '登録クラブ対抗': cfg.clubCompetition,
    '表彰': aw ? { rule: aw.rule || '', topName: aw.top ? aw.top.name : '', topCls: aw.top ? aw.top.cls : '', topOp: aw.top ? aw.top.op : '',
      topShow: aw.top ? aw.top.show : 0, areaFirstCls: aw.areaFirstCls || '', rounding: aw.rounding || 'ceil',
      prefFirstPrefs: aw.prefFirstPrefs || [], prefFirstCls: aw.prefFirstCls || '', firstWithinPercent: aw.firstWithinPercent || 0, firstExcludeAwarded: !!aw.firstExcludeAwarded } : null,
    '意見欄': { commentGuide: cfg.commentGuide || '' }
  };
  const rows = [headers(SETTINGS_SHEETS.divisions)];
  SETTINGS_DIVISION_BLOCKS.forEach(function (b) {
    const v = blockValues[b.block];
    if (!b.noUse) rows.push([b.block, '使う', v ? 'する' : 'しない', b.help]);
    b.items.forEach(function (it) { rows.push([b.block, settingsOpText(it.label, terms), v ? cell(it, v[it.key]) : '', it.help]); });
  });
  out[SETTINGS_SHEETS.divisions] = rows;
  return out;
}

/** 表 → 設定。おかしい値があれば、全部まとめて1つのエラーにする */
function configFromSettingsTables(tables) {
  const errors = [];
  const err = function (sheet, row, msg) { errors.push('規約のファイルの「' + sheet + '」シート' + (row ? 'の' + row + '行目' : '') + '：' + msg); };
  const text = settingsCellText;
  const num = function (v) { const t = toHankaku(text(v)).replace(/[,\s]/g, ''); return t === '' ? NaN : Number(t); }; // 「1,200」も読む
  const norm = function (v) { return toHankaku(text(v)).replace(/\s+/g, '').toUpperCase(); };
  const split = function (v) { return text(v).split(/[、,，]/).map(function (s) { return s.trim(); }).filter(String); };
  const pref = settingsPrefCode;

  // 選べる値。「局区分」を選ぶ所は、3つ目の局区分の名前（「規約_基本」で読んだもの）も選べる（No.268）
  const choicesOf = function (choices) {
    const t = settingsThirdCls(cfg); // cfg は「規約_基本」から読む（readCell は cfg を作ったあとにだけ呼ぶ）
    return SETTINGS_CHOICES[choices].concat(t && SETTINGS_CLS_CHOICES.indexOf(choices) >= 0 ? [[t, t]] : []);
  };
  // 1つのマスを読む。読めなければ undefined（エラーは足してある）
  const readCell = function (sheet, row, item, raw) {
    const v = text(raw);
    const what = item.label + '「' + v + '」';
    if (!v) {
      if (item.optional) return item.type === 'number' || item.type === 'bonusMulti' ? 0 : '';
      if (item.type === 'kinds' || item.type === 'list' && item.optional) return [];
      err(sheet, row, item.label + 'が空です。' + (item.type === 'choice' ? choiceHint(item.choices) : '値を入れてください'));
      return undefined;
    }
    if (item.type === 'bonusMulti' && /[＝=]/.test(v)) { // 局区分ごとのボーナスマルチ（No.327）。「管外局＝1」→ {管外局: 1}。局区分の確かめは「規約_基本」を読んだあと
      const out = {};
      split(v).forEach(function (part) {
        const m = /^(.+?)[＝=](.+)$/.exec(String(part).replace(/\s+/g, ''));
        const n = m ? num(m[2]) : NaN;
        if (!m || !isFinite(n) || n < 0 || Math.floor(n) !== n) { err(sheet, row, item.label + 'の「' + part + '」は、「管外局＝1」のように「局区分＝0以上の整数」と書いてください'); return; }
        if (m[1] in out) { err(sheet, row, item.label + 'の局区分「' + m[1] + '」が2回書かれています'); return; }
        out[m[1]] = n;
      });
      return { byCls: out };
    }
    if (item.type === 'number' || item.type === 'bonusMulti') {
      const n = num(v);
      if (v === '' || !isFinite(n) || n < 0) { err(sheet, row, what + 'は、0以上の数にしてください'); return undefined; }
      return n;
    }
    if (item.type === 'choice') {
      let c = choicesOf(item.choices).filter(function (x) { return norm(x[0]) === norm(v); })[0];
      if (!c && item.choices === 'yesNo' && norm(v) in SETTINGS_YES_NO_WORDS) c = [v, SETTINGS_YES_NO_WORDS[norm(v)]];
      const alias = SETTINGS_CHOICE_ALIASES[item.choices] || {};
      if (!c) Object.keys(alias).forEach(function (a) { if (!c && norm(a) === norm(v)) c = [v, alias[a]]; });
      if (!c) { err(sheet, row, what + 'は、' + choiceHint(item.choices)); return undefined; }
      return c[1];
    }
    if (item.type === 'list') return split(v).map(function (s) { return item.upper ? toHankaku(s).toUpperCase() : s; });
    if (item.type === 'prefs') {
      const out = [];
      split(v).forEach(function (s) {
        const p = pref(s);
        const city = toHankaku(s).trim(); // 市の番号（HRTC 旭川の 0102。J3。No.304）は「管内の都府県」だけ
        if (!p && item.key === 'homePrefs' && /^\d{4,6}$/.test(city)) { out.push(city); return; }
        if (!p && item.key === 'thirdClsPrefs' && city === '北海道') { out.push('01'); return; } // 北海道の全部（振興局は 101〜114 で、settingsIsThirdClsPref が 01 に含める）
        if (p) out.push(p); else err(sheet, row, item.label + 'の「' + s + '」が分かりません。' + SETTINGS_PREF_HINT);
      });
      return out;
    }
    if (item.type === 'kinds') return readKinds(sheet, row, item.label, v);
    if (item.type === 'shape') { // ナンバーの形（No.258）
      const sh = settingsNormalizeShape(v);
      if (sh === null) { err(sheet, row, what + 'は、「数字7桁」「数字1～2桁」「数字」「都府県ナンバー＋文字」「グリッド4桁」「グリッド6桁」「なし」のような形にしてください（空なら JARL のナンバー）'); return undefined; }
      return sh;
    }
    if (item.type === 'bandKinds') { // バンドで変わるナンバー（J7。No.304）。「2400MHz以上＝市、郡、区」→ [{bands:['2400MHz以上'], kinds:['市','郡','区']}]。バンドの確かめは「規約_バンド」を読んだあと
      const out = [];
      toHankaku(v).split(/[／\/]/).map(function (x) { return x.trim(); }).filter(String).forEach(function (part) {
        const m = /^(.+?)[＝=](.+)$/.exec(part);
        if (!m) { err(sheet, row, item.label + 'の「' + part + '」は、「2400MHz以上＝市、郡、区」のように「バンド＝ナンバーの種類」と書いてください'); return; }
        const kinds = readKinds(sheet, row, item.label, m[2]);
        if (kinds.length) out.push({ bands: split(m[1]), kinds: kinds });
      });
      return out;
    }
    if (item.type === 'tailShapes') { // ナンバーの後ろの自由な部分の形（J6。No.304）
      const out = [];
      split(v).forEach(function (x) {
        const sh = settingsNormalizeTailShape(x);
        if (!sh) err(sheet, row, item.label + 'の「' + x + '」は、「英字2字」「数字3桁」「数字」「英字」「英数字」「どんな文字でも」のような形にしてください');
        else if (out.indexOf(sh) < 0) out.push(sh);
      });
      return out;
    }
    if (item.type === 'aliases') { // ナンバーの読み替え（No.320）。「高松市＝3601、丸亀市＝3602」→ [{from:'高松市', to:'3601'}, ...]
      const out = [];
      split(v).forEach(function (part) {
        const m = /^(.+?)[＝=](.+)$/.exec(String(part).trim());
        const to = m ? toHankaku(m[2]).replace(/\s+/g, '').toUpperCase() : '';
        if (!m || !to) { err(sheet, row, item.label + 'の「' + part + '」は、「高松市＝3601」のように「名前＝ナンバー」と書いてください'); return; }
        const from = m[1].trim();
        if (out.some(function (x) { return settingsNormalizeFreeText(x.from) === settingsNormalizeFreeText(from); })) { err(sheet, row, item.label + 'の「' + from + '」が2回書かれています'); return; }
        out.push({ from: from, to: to });
      });
      return out;
    }
    if (item.type === 'rankTable') { // 順位の点の表（J15。No.304）
      const t = settingsParseRankTable(v);
      if (!t) { err(sheet, row, item.label + '「' + v + '」は、「30局まで1位10点、50局まで1位15点、それ以上1位20点」のように書いてください（いちばん後ろは「それ以上」）'); return undefined; }
      return t;
    }
    if (item.type === 'clsCodes') { // 種目表にないコードのときの種目（No.300）。「管内局＝G-SM、管外局＝X-SM」→ [{cls:'管内局', code:'G-SM'}, ...]。確かめは種目を読んだあと
      const out = [];
      split(v).forEach(function (part) {
        const m = /^(.+?)[＝=](.+)$/.exec(String(part).trim());
        if (!m) { err(sheet, row, item.label + 'の「' + part + '」は、「管内局＝G-SM」のように「局区分＝種目コード」と書いてください'); return; }
        out.push({ cls: m[1].trim(), code: toHankaku(m[2]).trim().toUpperCase() });
      });
      return out;
    }
    if (item.type === 'markCls') { // 印と局区分（No.268）。「ME＝管内局、MEJ＝県人局、印なし＝管外局」→ [{mark:'ME', cls:'管内局'}, ...]。確かめは「規約_基本」を読んだあと
      const out = [];
      split(v).forEach(function (part) {
        const m = /^(.+?)[＝=](.+)$/.exec(part.replace(/\s+/g, ''));
        if (!m) { err(sheet, row, item.label + 'の「' + part + '」は、「ME＝管内局」のように「印＝局区分」と書いてください（印のないナンバーは「印なし＝管外局」）'); return; }
        const mk = toHankaku(m[1]).toUpperCase();
        out.push({ mark: mk === '印なし' ? '' : mk, cls: m[2] });
      });
      return out;
    }
    if (item.type === 'modeGroups') { // 重複のモードの分け方（No.258）。「CW／AM、SSB／FM」→ [['CW'], ['AM', 'SSB'], ['FM']]
      if (norm(v) === norm(SETTINGS_DUP_KEEP_HIGHEST)) return SETTINGS_DUP_KEEP_HIGHEST; // H4（No.275）。「規約_基本」を読んだあとに dupKeepHighest にする
      return toHankaku(v).split(/[／\/]/).map(function (g) { return split(g).map(function (m) { return toHankaku(m).toUpperCase(); }); })
        .filter(function (g) { return g.length; });
    }
    return item.upper ? toHankaku(v).toUpperCase() : v;
  };
  const choiceHint = function (choices) {
    let list = choicesOf(choices).map(function (x) { return x[0]; });
    if (list.some(function (x) { return x.indexOf('・') >= 0; })) list = list.map(function (x) { return '「' + x + '」'; }); // 「電信・電話」のように「・」を含む言葉があるとき
    return (list.length === 2 ? list.join('・') + 'のどちらか' : list.join('・') + 'のどれか') + 'にしてください';
  };
  const readKinds = function (sheet, row, label, v, withCount) {
    const ok = SETTINGS_CHOICES.numberKind.concat(withCount ? SETTINGS_CHOICES.multiCount : []).map(function (x) { return x[0]; }); // 「規約_マルチ」は「受けた値」なども（No.258）
    return split(v).filter(function (s) {
      if (ok.indexOf(s) >= 0) return true;
      err(sheet, row, label + 'の「' + s + '」は、' + ok.join('・') + 'のどれかにしてください');
      return false;
    });
  };

  // 表を見出しで読む。{rows: [{row: シートの行番号, get: function(見出し)}]}。読めなければ null
  const readTable = function (sheet, needed) {
    const t = tables[sheet];
    if (!t || !t.length) {
      if (SETTINGS_OPTIONAL_SHEETS.indexOf(sheet) >= 0) return []; // 前の版の規約のファイルにはないシート（空として読む）
      err(sheet, 0, 'シートがないか、空です。メニューの「1. 初期設定」を実行すると作られます'); return null;
    }
    const head = t[0].map(text);
    const col = {};
    const optionalCols = SETTINGS_OPTIONAL_COLUMNS[sheet] || [];
    let ok = true;
    const aliases = SETTINGS_HEADER_ALIASES[sheet] || {};
    needed.forEach(function (h) {
      col[h] = head.indexOf(h);
      if (col[h] < 0 && aliases[h]) col[h] = head.indexOf(aliases[h]); // 前の版の見出しの名前
      if (col[h] < 0 && optionalCols.indexOf(h) < 0) { err(sheet, 1, '見出し「' + h + '」がありません。見出しの名前は変えないでください'); ok = false; }
    });
    if (!ok) return null;
    const rows = [];
    const cellOf = function (r, h) { return col[h] < 0 ? '' : text(r[col[h]]); }; // 前の版にない列は空
    for (let i = 1; i < t.length; i++) {
      const r = t[i];
      if (!needed.some(function (h) { return cellOf(r, h); })) continue; // 空の行
      rows.push({ row: i + 1, get: function (h) { return cellOf(r, h); } });
    }
    return rows;
  };
  const headersOf = function (sheet) {
    return SETTINGS_HEADERS[sheet].map(function (h) { return h[0]; }).filter(function (h) { return h !== '説明' && h !== 'メモ' && h !== '内容'; });
  };

  const cfg = { contestName: '', contestNumber: '' };

  // 規約_基本
  const sb = SETTINGS_SHEETS.basic;
  const basicRows = readTable(sb, headersOf(sb));
  let basicLabelRow = function () { return 0; }; // 規約_基本の項目の行（エラーの場所を示すため）
  if (basicRows) {
    const byLabel = {};
    basicRows.forEach(function (r) { if (!byLabel[r.get('項目')]) byLabel[r.get('項目')] = r; });
    SETTINGS_BASIC_ITEMS.forEach(function (it) {
      if (it.noCfg) return; // 設定に入れない行（取り込みのURL）。なくてもよい
      const r = byLabel[it.label];
      if (!r && 'ifMissing' in it) { cfg[it.key] = Array.isArray(it.ifMissing) ? it.ifMissing.slice() : it.ifMissing; return; } // 後から足した行（前の版の規約のファイルにはない）
      if (!r) { err(sb, 0, '「' + it.label + '」の行がありません。メニューの「1. 初期設定」を実行すると足されます'); return; }
      cfg[it.key] = readCell(sb, r.row, it, r.get('値'));
      if (cfg[it.key] === '' && 'ifMissing' in it) cfg[it.key] = Array.isArray(it.ifMissing) ? it.ifMissing.slice() : it.ifMissing;
    });
    // 同じモード（例：RTTY）を、電信・電話・デジタルのモードの2つ以上に書かない（No.204）
    const modeOwner = {};
    [['cwModes', '電信のモード'], ['phoneModes', '電話のモード'], ['digitalModes', 'デジタルのモード']].forEach(function (m) {
      (cfg[m[0]] || []).forEach(function (x) {
        if (modeOwner[x] && modeOwner[x] !== m[1]) err(sb, byLabel[m[1]] ? byLabel[m[1]].row : 0, 'モード「' + x + '」が「' + modeOwner[x] + '」と「' + m[1] + '」の両方にあります。どちらか1つにしてください');
        else modeOwner[x] = m[1];
      });
    });
    // 1局が出せる種目の数：空・0（・行がない前の版）は 1。1以上の整数（No.209）
    if (cfg.entriesPerStation === 0) cfg.entriesPerStation = 1;
    else if (cfg.entriesPerStation !== undefined && (Math.floor(cfg.entriesPerStation) !== cfg.entriesPerStation || cfg.entriesPerStation < 1)) {
      err(sb, byLabel['1局が出せる種目の数'] ? byLabel['1局が出せる種目の数'].row : 0, '1局が出せる種目の数「' + cfg.entriesPerStation + '」は、1以上の整数にしてください（空なら1）');
    }
    // ナンバーの後ろの印と電力記号がぶつかるとき（No.252）：電力記号（P・L・M・H）を送るコンテストで、同じ英字を印にはできない
    if (cfg.sendPower) {
      const clash = (cfg.numberMarks || []).filter(function (m) { return ['P', 'L', 'M', 'H'].indexOf(m) >= 0; });
      if (clash.length) err(sb, byLabel['ナンバーの後ろの印'] ? byLabel['ナンバーの後ろの印'].row : 0, 'ナンバーの後ろの印「' + clash.join('、') + '」は、電力記号（P・L・M・H）と同じです。「電力記号を送る」が「する」のコンテストでは使えません');
    }
    // H4（No.275）：「同じバンドは点の高い1つだけ」は「重複交信の単位」が「バンドごと」のときだけ。数えないモードは、電信・電話・デジタルのモードと重ならない
    cfg.dupKeepHighest = cfg.dupModeGroups === SETTINGS_DUP_KEEP_HIGHEST;
    if (cfg.dupKeepHighest) {
      cfg.dupModeGroups = [];
      if (cfg.dupUnit !== 'band') err(sb, byLabel['重複のモードの分け方'] ? byLabel['重複のモードの分け方'].row : 0, '「' + SETTINGS_DUP_KEEP_HIGHEST + '」は、「重複交信の単位」が「バンドごと」のときだけ書けます');
    }
    // 重複のモードの分け方（No.258）：「バンドとモードごと」のときだけ。モードは電信・電話・デジタルのモードにあるもの。同じモードを2つの組に書かない
    if ((cfg.dupModeGroups || []).length) {
      const gRow = byLabel['重複のモードの分け方'] ? byLabel['重複のモードの分け方'].row : 0;
      if (cfg.dupUnit !== 'bandmode') err(sb, gRow, '重複のモードの分け方は、「重複交信の単位」が「バンドとモードごと」のときだけ書けます');
      const seen = {};
      cfg.dupModeGroups.forEach(function (g) {
        g.forEach(function (m) {
          if (!modeOwner[m]) err(sb, gRow, '重複のモードの分け方の「' + m + '」が、電信・電話・デジタルのモードにありません');
          if (seen[m]) err(sb, gRow, '重複のモードの分け方の「' + m + '」が2つの組にあります');
          seen[m] = true;
        });
      });
    }
    (cfg.ignoredModes || []).forEach(function (m) {
      if (modeOwner[m]) err(sb, byLabel['数えないモード'] ? byLabel['数えないモード'].row : 0, '数えないモード「' + m + '」が「' + modeOwner[m] + '」にもあります。どちらか1つにしてください');
    });
    if (cfg.confirmedBonus && !(cfg.confirmedBonus > 0)) cfg.confirmedBonus = 0;
    // 運用日数の上限（No.258）：0（空）か1以上の整数
    if (cfg.opDaysMax && Math.floor(cfg.opDaysMax) !== cfg.opDaysMax) {
      err(sb, byLabel['運用日数の上限'] ? byLabel['運用日数の上限'].row : 0, '運用日数の上限「' + cfg.opDaysMax + '」は、1以上の整数にしてください（空なら上限なし）');
    }
    // 3つ目の局区分（No.268）：名前は管内局・管外局と違う名前で、区切りの記号を含まない。交信できる相手・印と局区分を確かめる
    const rowOfLabel = function (l) { return byLabel[l] ? byLabel[l].row : 0; };
    basicLabelRow = rowOfLabel;
    // J3・J4・J6（No.304）
    if ((cfg.thirdClsPrefs || []).length && !settingsThirdCls(cfg)) err(sb, rowOfLabel('3つ目の局区分にする都府県'), '3つ目の局区分にする都府県を書くなら、「3つ目の局区分の名前」も書いてください（例：道内局）');
    (cfg.tailMultiShapes || []).forEach(function (sh) {
      if ((cfg.numberTailShapes || []).indexOf(sh) < 0) err(sb, rowOfLabel('後ろの部分をマルチに数える形'), '後ろの部分をマルチに数える形の「' + sh + '」は、「ナンバーの後ろの自由な部分」にも書いてください');
    });
    (cfg.dailyDupCalls || []).forEach(function (c) {
      if (!/^[0-9A-Z]{3,}$/.test(c) || !/\d/.test(c)) err(sb, rowOfLabel('日ごとに重複を数える相手の呼出符号'), '日ごとに重複を数える相手の呼出符号の「' + c + '」が呼出符号の形ではありません（例：JA0RL。移動の表示は付けない）');
    });
    (cfg.numberPrefixMarks || []).forEach(function (m) {
      if ((cfg.numberMarks || []).indexOf(m) >= 0) err(sb, rowOfLabel('ナンバーの前の印'), 'ナンバーの前の印「' + m + '」が、「ナンバーの後ろの印」にもあります。どちらか1つに書いてください');
    });
    const third = cfg.thirdClsName || '';
    if (third && (['管内局', '管外局', '印なし'].indexOf(third) >= 0 || /[、,，＝=／\/]/.test(third))) {
      err(sb, rowOfLabel('3つ目の局区分の名前'), '3つ目の局区分の名前「' + third + '」は使えません。管内局・管外局と違う名前で、「、」「＝」「／」を含まない名前にしてください（例：県人局）');
      cfg.thirdClsName = '';
    }
    if (!cfg.thirdClsName && byLabel['3つ目の局区分の局が交信できる相手'] && text(byLabel['3つ目の局区分の局が交信できる相手'].get('値'))) {
      err(sb, rowOfLabel('3つ目の局区分の局が交信できる相手'), '3つ目の局区分の局が交信できる相手は、「3つ目の局区分の名前」を書いたときだけ書けます');
    }
    // ボーナスマルチ（No.327）：数だけなら全部の局区分（bonusMulti）、「局区分＝数」なら bonusMultiByCls
    if (cfg.bonusMulti && typeof cfg.bonusMulti === 'object') {
      const by = cfg.bonusMulti.byCls || {};
      const okCls = settingsClsList(cfg).concat(['SWL']);
      Object.keys(by).forEach(function (k) { if (okCls.indexOf(k) < 0) err(sb, rowOfLabel('ボーナスマルチ'), 'ボーナスマルチの局区分「' + k + '」が分かりません。' + okCls.join('・') + 'のどれかにしてください'); });
      // bonusMulti には、いちばん大きい数を入れておく（局区分を渡さない呼び方の、今までどおりの値。審査が局区分を渡すまでの間も足されるように）
      cfg.bonusMulti = Object.keys(by).reduce(function (a, k) { return Math.max(a, by[k]); }, 0);
      cfg.bonusMultiByCls = by;
    } else cfg.bonusMultiByCls = {};
    const clsNames = settingsClsList(cfg), seenMark = {};
    (cfg.markCls || []).forEach(function (x) {
      const r = rowOfLabel('印と局区分');
      if (x.mark && (cfg.numberMarks || []).indexOf(x.mark) < 0) err(sb, r, '印と局区分の印「' + x.mark + '」が、「ナンバーの後ろの印」にありません');
      if (clsNames.indexOf(x.cls) < 0) err(sb, r, '印と局区分の局区分「' + x.cls + '」は、' + clsNames.join('・') + 'のどれかにしてください');
      if (seenMark[x.mark]) err(sb, r, '印と局区分の「' + (x.mark || '印なし') + '」が2回書かれています');
      seenMark[x.mark] = true;
    });
    // 管内局の決め方が「送るナンバーの形」なら、管内局が送るナンバーの形が要る（No.258）
    if (cfg.homeStationBy === 'shape' && !cfg.insideNumberShape) {
      err(sb, byLabel['管内局の決め方'] ? byLabel['管内局の決め方'].row : 0, '管内局の決め方が「送るナンバーの形」のときは、「管内局が送るナンバーの形」を書いてください');
    }
    // 管内のエリア：管内の都府県があれば要る（全国型なら空でよい。F1）
    const areaRow = byLabel['管内のエリア'] ? byLabel['管内のエリア'].row : 0;
    if (cfg.homeArea === '' || cfg.homeArea === undefined) {
      cfg.homeArea = '';
      if ((cfg.homePrefs || []).length) err(sb, areaRow, '管内のエリアが空です。管内のエリアの数字（例：0）を入れてください（「管内の都府県」が空の全国型のコンテストなら空でよい）');
    } else if (toHankaku(cfg.homeArea).replace(/\s+/g, '') === SETTINGS_ALL_AREAS) cfg.homeArea = SETTINGS_ALL_AREAS; // 国内のすべてのエリア（KCJ の国内局。No.309）
    else if (!/^[0-9]$/.test(toHankaku(cfg.homeArea))) err(sb, areaRow, '管内のエリア「' + cfg.homeArea + '」は、0～9の数字1つにしてください（国内のすべてのエリアなら「全部」）');
    else cfg.homeArea = toHankaku(cfg.homeArea);
    // 「ギガヘルツ／GHZ」のように「／」でつないだ語は、どれか1つが入っていればよい（contestNameAnyOf）。ほかは今までどおり全部
    const words = cfg.contestNameKeywords || [];
    cfg.contestNameKeywords = words.filter(function (w) { return !SETTINGS_ANY_OF_MARK.test(w); });
    cfg.contestNameAnyOf = words.filter(function (w) { return SETTINGS_ANY_OF_MARK.test(w); }).map(function (w) {
      return w.split(SETTINGS_ANY_OF_MARK).map(function (x) { return x.trim(); }).filter(String);
    }).filter(function (g) { return g.length; });
  }
  cfg.periods = [];

  // 規約_バンド
  const sbd = SETTINGS_SHEETS.bands;
  const bandRows = readTable(sbd, headersOf(sbd));
  cfg.bands = [];
  if (bandRows) {
    bandRows.forEach(function (r) {
      const name = r.get('バンド名');
      if (!name) { err(sbd, r.row, 'バンド名が空です'); return; }
      if (cfg.bands.some(function (b) { return b.name === name; })) { err(sbd, r.row, 'バンド名「' + name + '」が2回書かれています'); return; }
      const labels = split(r.get('ログ上の表記')).map(function (s) {
        return toHankaku(s).toUpperCase().replace(/^(\d+)\.0+$/, '$1'); // 数の表示の「50.00」は「50」
      });
      if (!labels.length) err(sbd, r.row, 'バンド「' + name + '」のログ上の表記が空です（例：144、144M）');
      const lo = num(r.get('周波数の下限（MHz）')), hi = num(r.get('周波数の上限（MHz）'));
      if (!r.get('周波数の下限（MHz）') || !r.get('周波数の上限（MHz）') || !isFinite(lo) || !isFinite(hi)) {
        err(sbd, r.row, 'バンド「' + name + '」の周波数の下限・上限は、MHzの数にしてください（例：144 と 146）'); return;
      }
      if (lo >= hi) { err(sbd, r.row, 'バンド「' + name + '」の周波数の上限は、下限より大きくしてください'); return; }
      const b = { name: name, labels: labels, mhz: [lo, hi] };
      if (r.get('まとまり')) b.group = r.get('まとまり');
      cfg.bands.push(b);
    });
    if (!bandRows.length) err(sbd, 0, 'バンドが1つもありません');
  }

  // 規約_開催部門（新潟コンテストの「7MHz部門」など。使わないコンテストは行がない）
  const ss = SETTINGS_SHEETS.sections;
  const secRows = readTable(ss, headersOf(ss));
  cfg.sections = [];
  if (secRows) {
    secRows.forEach(function (r, i) {
      const name = r.get('開催部門名');
      if (!name) { err(ss, r.row, '開催部門名が空です'); return; }
      if (cfg.sections.some(function (x) { return x.name === name; })) { err(ss, r.row, '開催部門名「' + name + '」が2回書かれています'); return; }
      const labels = split(r.get('開催期間')).map(function (x) { return toHankaku(x).replace(/\s+/g, ''); });
      if (!labels.length) err(ss, r.row, '開催部門「' + name + '」の開催期間が空です（例：開催期間1）');
      labels.forEach(function (x) { if (!/^開催期間\d+$/.test(x)) err(ss, r.row, '開催期間「' + x + '」は、「基本設定」の開催期間の行の名前（例：開催期間1）にしてください'); });
      const o = r.get('並び順');
      const order = o ? num(o) : i + 1;
      if (!isFinite(order)) err(ss, r.row, '並び順「' + o + '」は、数にしてください');
      const pre = toHankaku(r.get('種目コードに付ける頭') || '').replace(/\s+/g, '').toUpperCase(); // 同じ種目コードを開催部門で読み替える（No.287）
      if (pre && !/^[0-9A-Z]+$/.test(pre)) err(ss, r.row, '開催部門「' + name + '」の種目コードに付ける頭「' + pre + '」は、英数字にしてください（例：P）');
      cfg.sections.push(pre ? { name: name, periodLabels: labels, order: order, codePrefix: pre } : { name: name, periodLabels: labels, order: order });
    });
    cfg.sections.sort(function (a, b) { return a.order - b.order; });
  }

  // 規約_種目
  const sc = SETTINGS_SHEETS.categories;
  const catRows = readTable(sc, headersOf(sc));
  cfg.categories = [];
  if (catRows) {
    const bandNames = cfg.bands.map(function (b) { return b.name; });
    const groups = cfg.bands.map(function (b) { return b.group; }).filter(Boolean);
    const spanChecks = []; // 「またがったときに読み替える種目」は、種目を全部読んでから確かめる（I1。No.293）
    catRows.forEach(function (r) {
      const code = toHankaku(r.get('種目コード')).trim().toUpperCase(); // 日本語や空白の入ったコードも書ける（「C-電話」「X-QRP CW」。I5。No.293）。比べるときは settingsNormalizeCategoryCode でそろえる
      if (!code) { err(sc, r.row, '種目コードが空です'); return; }
      const c = { code: code, name: r.get('種目名') };
      if (!c.name) err(sc, r.row, '種目「' + code + '」の種目名が空です');
      c.cls = readCell(sc, r.row, { label: '局区分', type: 'choice', choices: 'cls' }, r.get('局区分'));
      // 同じ種目コードは、管内局の種目と管外局の種目に1つずつだけ書ける（石狩後志など。審査が局区分でどちらかに決める。No.204）
      const same = cfg.categories.filter(function (x) { return settingsNormalizeCategoryCode(x.code) === settingsNormalizeCategoryCode(code); });
      if (same.length && (!c.cls || same.some(function (x) { return x.cls === c.cls; }))) {
        err(sc, r.row, '種目コード「' + code + '」が2回書かれています。同じコードは、' + (settingsThirdCls(cfg) ? settingsClsList(cfg).join('・') + 'の種目' : '管内局の種目と管外局の種目') + 'に1つずつだけ書けます');
        return;
      }
      const p = r.get('県');
      const outside = toHankaku(p).replace(/\s+/g, '') === SETTINGS_OUTSIDE_PREF;
      if (c.cls === '管外局' || (c.cls && c.cls === settingsThirdCls(cfg))) { // 3つ目の局区分の種目も、管外局と同じく県はない（No.268）
        if (p && !outside) err(sc, r.row, c.cls + 'の種目「' + code + '」は、県を「' + SETTINGS_OUTSIDE_PREF + '」か空にしてください');
        c.pref = null;
      } else if (c.cls === '管内局' && outside) {
        err(sc, r.row, '管内局の種目「' + code + '」は、県を「' + SETTINGS_OUTSIDE_PREF + '」にできません。管内の県を選ぶか、空（管内のどの県でもよい）にしてください');
        c.pref = null;
      } else if (c.cls === '管内局') {
        c.pref = p ? pref(p) : null; // 空なら、管内のどの県でもよい（ギガヘルツコンテストの管内局の種目など）
        if (p && !c.pref) err(sc, r.row, '県「' + p + '」が分かりません。' + SETTINGS_PREF_HINT);
        else if (c.pref && cfg.homePrefs && cfg.homePrefs.indexOf(c.pref) < 0) err(sc, r.row, '県「' + p + '」は、「規約_基本」の管内の都府県に入っていません');
      }
      c.op = readCell(sc, r.row, { label: 'シングルオペ／マルチオペ', type: 'choice', choices: 'op' }, r.get('シングルオペ／マルチオペ'));
      const target = split(r.get('対象バンド'));
      if (!target.length) c.bands = null;
      else if (target.length === 1 && groups.indexOf(target[0]) >= 0 && bandNames.indexOf(target[0]) < 0) c.bandGroup = target[0];
      else {
        target.forEach(function (t) {
          if (bandNames.indexOf(t) < 0) err(sc, r.row, '対象バンド「' + t + '」が「規約_バンド」にありません。バンド名かまとまりの名前を書いてください（全バンドなら空）');
        });
        c.bands = target;
      }
      // モード。空なら両方（MIX）。「電話、デジタル」のように2つ以上書ける（1つ目を mode、残りを extraModes。No.258）。「電信、電話」は空と同じ
      const modeParts = split(r.get('モード')).map(function (m) { return readCell(sc, r.row, { label: 'モード', type: 'choice', choices: 'catMode', optional: true }, m); });
      if (modeParts.length > 1 && modeParts.indexOf('') >= 0) err(sc, r.row, '種目「' + code + '」のモードに「電信・電話」を、ほかのモードと一緒に書けません。「電信、電話、デジタル」のように書いてください');
      if (modeParts.length > 1 && modeParts.length === 2 && modeParts.indexOf('電信') >= 0 && modeParts.indexOf('電話') >= 0) c.mode = '';
      else if (modeParts.length > 1) {
        modeParts.forEach(function (m, i) { if (modeParts.indexOf(m) !== i) err(sc, r.row, '種目「' + code + '」のモード「' + m + '」が2回書かれています'); });
        c.mode = modeParts[0]; c.extraModes = modeParts.slice(1);
      } else c.mode = modeParts.length ? modeParts[0] : '';
      if (c.mode === undefined) c.mode = '';
      if (categoryModeClasses(c).indexOf('デジタル') >= 0 && !(cfg.digitalModes || []).length) {
        err(sc, r.row, '種目「' + code + '」のモードは「デジタル」ですが、「規約_基本」の「デジタルのモード」が空です。RTTY などのモードを書いてください');
      }
      c.section = r.get('開催部門');
      const slot = r.get('エントリーの枠').trim();
      if (slot) c.entrySlot = slot; // 空なら持たない（バンドとモードで重なりを決める。No.209）
      if (readCell(sc, r.row, { label: 'SWL', type: 'choice', choices: 'catSwl', optional: true }, r.get('SWL')) === true) c.swl = true; // 空なら持たない（No.216）
      if (readCell(sc, r.row, { label: 'シングルバンドへの読み替え', type: 'choice', choices: 'catReclass', optional: true }, r.get('シングルバンドへの読み替え')) === true) c.noSingleBandReclass = true; // 空なら持たない（F4）
      const pw = r.get('電力の上限（W）');
      if (pw) { // 空なら持たない（F6）
        const w = num(pw);
        if (!isFinite(w) || w <= 0) err(sc, r.row, '種目「' + code + '」の電力の上限（W）「' + pw + '」は、0より大きい数にしてください（例：5。空なら確かめない）');
        else c.maxPowerW = w;
      }
      if (readCell(sc, r.row, { label: 'AJD', type: 'choice', choices: 'catAjd', optional: true }, r.get('AJD')) === true) c.ajd = true; // 空なら持たない（F8。No.234）
      // I1・I4（No.293）。どれも空なら持たない
      if (readCell(sc, r.row, { label: '開催期間のどれか1つだけ', type: 'choice', choices: 'catOnePeriod', optional: true }, r.get('開催期間のどれか1つだけ')) === true) c.onePeriodOnly = true;
      const spanTo = toHankaku(r.get('またがったときに読み替える種目')).trim().toUpperCase();
      if (spanTo) {
        if (!c.onePeriodOnly) err(sc, r.row, '種目「' + code + '」の「またがったときに読み替える種目」は、「開催期間のどれか1つだけ」を「する」にした種目にだけ書けます');
        else spanChecks.push({ row: r.row, code: code, to: spanTo, cat: c });
      }
      const words = String(r.get('名前の欄で見分ける語') || '').split(/[、,，]/).map(function (x) { return settingsNormalizeCategoryCode(x); }).filter(Boolean);
      if (words.length) c.nameWords = words;
      const pp = r.get('移動得点');
      if (pp) { // 空なら持たない（F7。申し送り No.231）
        const v = num(pp);
        if (!isFinite(v) || v <= 0) err(sc, r.row, '種目「' + code + '」の移動得点「' + pp + '」は、0より大きい数にしてください（例：1000。空なら使わない）');
        else c.portablePoints = v;
      }
      if (c.section && !cfg.sections.some(function (x) { return x.name === c.section; })) {
        err(sc, r.row, '開催部門「' + c.section + '」が「規約_開催部門」にありません');
      }
      cfg.categories.push(c);
    });
    spanChecks.forEach(function (x) {
      const to = categoriesOfCode(cfg, x.to)[0];
      if (!to) err(sc, x.row, '種目「' + x.code + '」の「またがったときに読み替える種目」の「' + x.to + '」が「規約_種目」の種目コードにありません');
      else if (to === x.cat) err(sc, x.row, '種目「' + x.code + '」の「またがったときに読み替える種目」に、同じ種目は書けません');
      else x.cat.spanTo = to.code;
    });
    // 種目表にないコードのときの種目（No.300）。局区分と種目コードを確かめ、種目表のコードの書き方にそろえる
    // バンドで変わるナンバー（J7。No.304）のバンドは「規約_バンド」のバンド名かまとまりの名前
    (cfg.bandNumberKinds || []).forEach(function (x) {
      x.bands.forEach(function (bd) {
        if (!cfg.bands.some(function (b) { return b.name === bd || b.group === bd; })) err(sb, basicLabelRow('バンドで変わるナンバー'), 'バンドで変わるナンバーのバンド「' + bd + '」が「規約_バンド」にありません。バンド名かまとまりの名前を書いてください');
      });
    });
    const fbRow = basicLabelRow('種目表にないコードのときの種目'), fbSeen = {};
    (cfg.fallbackCategories || []).forEach(function (x) {
      if (settingsClsList(cfg).indexOf(x.cls) < 0) { err(sb, fbRow, '種目表にないコードのときの種目の局区分「' + x.cls + '」は、' + settingsClsList(cfg).join('・') + 'のどれかにしてください'); return; }
      if (fbSeen[x.cls]) { err(sb, fbRow, '種目表にないコードのときの種目の「' + x.cls + '」が2回書かれています'); return; }
      fbSeen[x.cls] = true;
      const to = categoriesOfCode(cfg, x.code).filter(function (c) { return c.cls === x.cls; })[0];
      if (!to) { err(sb, fbRow, '種目表にないコードのときの種目の「' + x.code + '」が、「規約_種目」の' + x.cls + 'の種目コードにありません'); return; }
      x.code = to.code;
    });
    if (!catRows.length) err(sc, 0, '種目が1つもありません');
  }

  // 規約_得点（バンド・モード・自局と相手局の局区分ごとの1交信の点と倍率。No.240）
  const sp = SETTINGS_SHEETS.points;
  const pointRows = readTable(sp, headersOf(sp));
  cfg.pointRules = [];
  if (pointRows) {
    const bandNames = cfg.bands.map(function (b) { return b.name; });
    const groups = cfg.bands.map(function (b) { return b.group; }).filter(Boolean);
    const rowOf = [];
    const markChoices = (cfg.numberMarks || []).concat(cfg.numberPrefixMarks || [], (cfg.callMarks || []).slice(0, 1), ['記念局']); // 前の印（J4。No.304）
    const catCodes = cfg.categories.map(function (c) { return c.code; });
    const splitList = function (v) { return String(v || '').split(/[、,，]/).map(function (x) { return toHankaku(x).trim(); }).filter(Boolean); };
    pointRows.forEach(function (r) {
      const bandList = splitList(r.get('バンド')), band = bandList.length === 1 ? bandList[0] : '';
      const badBand = bandList.filter(function (b) { return bandNames.indexOf(b) < 0 && groups.indexOf(b) < 0; })[0];
      if (badBand) { err(sp, r.row, 'バンド「' + badBand + '」が「規約_バンド」にありません。バンド名かまとまりの名前を書いてください'); return; }
      const markText = toHankaku(r.get('相手の印')).replace(/\s+/g, '');
      const otherMark = markText === '記念局' ? markText : markText.toUpperCase();
      if (otherMark && markChoices.indexOf(otherMark) < 0) {
        err(sp, r.row, '相手の印「' + r.get('相手の印') + '」は、' + markChoices.join('・') + 'のどれかにしてください（印は「規約_基本」の「ナンバーの後ろの印」「呼出符号の後ろの印」に書く。呼出符号の印は1つ目を書く）'); return;
      }
      const selfCats = splitList(r.get('自局の種目')).map(function (x) { return settingsNormalizeCategoryCode(x); });
      const badCat = selfCats.filter(function (c) { return catCodes.map(function (x) { return settingsNormalizeCategoryCode(x); }).indexOf(c) < 0; })[0];
      if (badCat) { err(sp, r.row, '自局の種目「' + badCat + '」が「規約_種目」の種目コードにありません'); return; }
      const choice = function (label, choices) { return readCell(sp, r.row, { label: label, type: 'choice', choices: choices, optional: true }, r.get(label)); };
      const townKind = choice('相手の市町村の種類', 'townKind'); // H2（No.275）
      const otherCalls = splitList(r.get('相手の呼出符号')).map(function (x) { return settingsBaseCall(x); }); // H8（No.275）
      const badCall = otherCalls.filter(function (x) { return !/^[0-9A-Z]{3,}$/.test(x) || !/\d/.test(x); })[0];
      if (badCall !== undefined) { err(sp, r.row, '相手の呼出符号「' + badCall + '」が呼出符号の形ではありません（例：JA0RL。移動の表示は付けない）'); return; }
      if (townKind === undefined) return;
      const partMissing = choice('ナンバーの一部がない交信', 'partMissing'); // J4（No.304）
      if (partMissing === undefined) return;
      const mode = choice('モード', 'timeMode');
      const selfCls = choice('自局の局区分', 'cls');
      const otherCls = choice('相手局の局区分', 'pointCls');
      if (mode === undefined || selfCls === undefined || otherCls === undefined) return;
      if (!bandList.length && !mode && !selfCls && !otherCls && !otherMark && !selfCats.length && !townKind && !otherCalls.length && !partMissing) { err(sp, r.row, 'バンド・モード・自局の局区分・相手局の局区分・相手の印・自局の種目・相手の市町村の種類・相手の呼出符号が、どれも空です。全部の交信の点は「規約_基本」の「1交信の得点」に書いてください'); return; }
      const pv = toHankaku(r.get('得点')).replace(/\s+/g, '');
      const pr = { band: band };
      if (bandList.length > 1) pr.bands = bandList;
      if (mode) pr.mode = mode;
      if (selfCls) pr.selfCls = selfCls;
      if (otherCls) pr.otherCls = otherCls;
      if (otherMark) pr.otherMark = otherMark;
      if (townKind) pr.otherTownKind = townKind;
      if (otherCalls.length) pr.otherCalls = otherCalls;
      if (partMissing) pr.numberPartMissing = true;
      if (selfCats.length) pr.selfCategories = selfCats.map(function (c) { return catCodes.filter(function (x) { return settingsNormalizeCategoryCode(x) === c; })[0]; });
      const mm = /^[×xX*＊](\d+(\.\d+)?)$/.exec(pv);
      if (mm) {
        if (!(Number(mm[1]) > 0)) { err(sp, r.row, '倍率「' + r.get('得点') + '」は、0より大きい数にしてください'); return; }
        pr.multiplier = Number(mm[1]);
      } else {
        const n = num(pv);
        if (!pv || !isFinite(n) || n < 0) { err(sp, r.row, '得点「' + r.get('得点') + '」は、0以上の数か、「×2」のような倍率にしてください'); return; }
        pr.points = n;
      }
      cfg.pointRules.push(pr);
      rowOf.push(r.row);
    });
    // 当てはまる交信が同じになりうる、条件の数が同じ行（点の行どうし・倍率の行どうし）はエラー（どちらを使うか決まらない）。
    // ただし、2行の条件を両方持つ行（もっと条件の多い行）があれば、重なる交信はその行を使うのでエラーにしない（No.252）
    const bad = {};
    cfg.pointRules.forEach(function (pr, j) {
      for (let i = 0; i < j; i++) {
        const o = cfg.pointRules[i];
        if (bad[i] || !!o.multiplier !== !!pr.multiplier || pointRuleWeight(o) !== pointRuleWeight(pr) || !pointRulesOverlap(o, pr, cfg)) continue;
        if (cfg.pointRules.some(function (x) { return x !== o && x !== pr && !!x.multiplier === !!pr.multiplier && pointRuleCovers(x, o) && pointRuleCovers(x, pr); })) continue;
        err(sp, rowOf[j], rowOf[i] + '行目と同じ交信に当てはまります（条件の数も同じなので、どちらの' + (pr.multiplier ? '倍率' : '点') + 'を使うか決まりません）。条件を書き分けてください');
        bad[j] = true;
        return;
      }
    });
    cfg.pointRules = cfg.pointRules.filter(function (pr, j) { return !bad[j]; });
  }


  // 規約_時間帯（バンド（とモード）ごとの時間帯。F2。日時にするのは「基本設定」を読む所：92_gas_settings.js の settingsConfigWithBasic_）
  const st = SETTINGS_SHEETS.bandTimes;
  const timeRows = readTable(st, headersOf(st));
  cfg.bandTimes = [];
  if (timeRows) {
    const bandNames = cfg.bands.map(function (b) { return b.name; });
    const groups = cfg.bands.map(function (b) { return b.group; }).filter(Boolean);
    const time = function (row, label, v) {
      const m = /^(\d{1,2})[:：](\d{2})$/.exec(toHankaku(v).replace(/\s+/g, ''));
      const h = m ? Number(m[1]) : -1, mi = m ? Number(m[2]) : -1;
      if (!m || h > 24 || mi > 59 || (h === 24 && mi !== 0)) { err(st, row, label + '「' + v + '」は、「15:00」のような時刻にしてください（「24:00」も書ける）'); return ''; }
      return (h < 10 ? '0' : '') + h + ':' + m[2];
    };
    timeRows.forEach(function (r) {
      const bands = split(r.get('バンド'));
      bands.forEach(function (b) {
        if (bandNames.indexOf(b) < 0 && groups.indexOf(b) < 0) err(st, r.row, 'バンド「' + b + '」が「規約_バンド」にありません。バンド名かまとまりの名前を書いてください（全部なら空）');
      });
      const mode = readCell(st, r.row, { label: 'モード', type: 'choice', choices: 'timeMode', optional: true }, r.get('モード'));
      const start = time(r.row, '開始の時刻', r.get('開始の時刻')), end = time(r.row, '終了の時刻', r.get('終了の時刻'));
      if (start && end && start === end) err(st, r.row, '開始の時刻と終了の時刻が同じです');
      const label = toHankaku(r.get('開催期間')).replace(/\s+/g, '') || '開催期間1';
      if (!/^開催期間\d+$/.test(label)) err(st, r.row, '開催期間「' + label + '」は、「基本設定」の開催期間の行の名前（例：開催期間1）にしてください');
      const bt = { bands: bands.length ? bands : null, mode: mode || '', start: start, end: end, periodLabel: label };
      const cats = split(r.get('種目')); // 種目（J11。No.304）。空なら持たない（前の版と同じ形）
      cats.forEach(function (c) { if (!categoriesOfCode(cfg, c).length) err(st, r.row, '種目「' + c + '」が「規約_種目」の種目コードにありません'); });
      if (cats.length) bt.categories = cats.map(function (c) { return (categoriesOfCode(cfg, c)[0] || { code: c }).code; });
      cfg.bandTimes.push(bt);
    });
  }
  // 規約_条件（参加の条件。H7。No.275）。前の版はシートがない（空）
  const sq = SETTINGS_SHEETS.conditions;
  const condRows = readTable(sq, headersOf(sq));
  cfg.entryConditions = [];
  if (condRows) {
    const codes = cfg.categories.map(function (c) { return c.code; });
    condRows.forEach(function (r) {
      const cls = readCell(sq, r.row, { label: '局区分', type: 'choice', choices: 'cls', optional: true }, r.get('局区分'));
      const fail = readCell(sq, r.row, { label: '満たさないとき', type: 'choice', choices: 'conditionFail' }, r.get('満たさないとき'));
      if (cls === undefined || fail === undefined) return;
      const cats = split(r.get('種目')).map(function (x) { return toHankaku(x).toUpperCase(); });
      const badCat = cats.filter(function (c) { return codes.indexOf(c) < 0; })[0];
      if (badCat) { err(sq, r.row, '種目「' + badCat + '」が「規約_種目」の種目コードにありません'); return; }
      const range = split(r.get('相手の範囲'));
      if (!range.length) { err(sq, r.row, '相手の範囲が空です。「管内局」か、都府県の名前を「、」で区切って書いてください'); return; }
      const c = { cls: cls || '', categories: cats, partnerCls: '', partnerPrefs: [], count: 0, fail: fail };
      const mk = range.length === 1 ? /^印[:：](.+)$/.exec(toHankaku(range[0]).replace(/\s+/g, '')) : null; // 相手の印（JLRS の YL。J13。No.304）
      if (mk) {
        const m = mk[1].toUpperCase();
        if ((cfg.numberMarks || []).concat(cfg.numberPrefixMarks || []).indexOf(m) < 0) { err(sq, r.row, '相手の範囲の印「' + m + '」は、「規約_基本」の「ナンバーの後ろの印」「ナンバーの前の印」に書いてください'); return; }
        c.partnerMark = m;
      } else if (range.length === 1 && settingsClsList(cfg).indexOf(range[0]) >= 0) c.partnerCls = range[0];
      else range.forEach(function (x) { const p = pref(x); if (p) c.partnerPrefs.push(p); else err(sq, r.row, '相手の範囲の「' + x + '」が分かりません。「管内局」か、都府県の名前を書いてください'); });
      const n = num(r.get('局数'));
      if (!(n >= 1) || Math.floor(n) !== n) { err(sq, r.row, '局数「' + r.get('局数') + '」は、1以上の整数にしてください'); return; }
      c.count = n;
      cfg.entryConditions.push(c);
    });
  }

  // 規約_賞（L2。No.337）。前の版はシートがない（空）
  const spz = SETTINGS_SHEETS.prizes;
  const pzRows = readTable(spz, headersOf(spz));
  cfg.prizes = [];
  if (pzRows) {
    pzRows.forEach(function (r) {
      const name = text(r.get('賞の名前')).trim();
      if (!name) { err(spz, r.row, '賞の名前が空です'); return; }
      if (cfg.prizes.some(function (x) { return x.name === name; })) { err(spz, r.row, '賞の名前「' + name + '」が2回書かれています'); return; }
      const n = num(r.get('交信局数'));
      if (!(n >= 1) || Math.floor(n) !== n) { err(spz, r.row, '交信局数「' + text(r.get('交信局数')) + '」は、1以上の整数にしてください'); return; }
      const send = readCell(spz, r.row, { label: '参加証を送る', type: 'choice', choices: 'yesNo', optional: true }, r.get('参加証を送る'));
      if (send === undefined) return;
      const x = { name: name, minQsos: n, partnerCls: '', partnerPrefs: [], partnerMarks: [], partnerCount: 0, sendCertificate: !!send };
      const range = split(r.get('相手の範囲'));
      if (range.length) {
        const mk = /^印[:：](.+)$/.exec(toHankaku(range.join('、')).replace(/\s+/g, ''));
        if (mk) {
          const marks = mk[1].split(/[、,，]/).map(function (m) { return m.toUpperCase(); }).filter(String);
          const all = (cfg.numberMarks || []).concat(cfg.numberPrefixMarks || []);
          const bad = marks.filter(function (m) { return all.indexOf(m) < 0; })[0];
          if (bad) { err(spz, r.row, '相手の範囲の印「' + bad + '」は、「規約_基本」の「ナンバーの後ろの印」「ナンバーの前の印」に書いてください'); return; }
          x.partnerMarks = marks;
        } else if (range.length === 1 && settingsClsList(cfg).indexOf(range[0]) >= 0) x.partnerCls = range[0];
        else {
          let bad = '';
          range.forEach(function (y) { const p = pref(y); if (p) x.partnerPrefs.push(p); else bad = bad || y; });
          if (bad) { err(spz, r.row, '相手の範囲の「' + bad + '」が分かりません。「管内局」か、都府県の名前か、「印：N、C」のように書いてください'); return; }
        }
        const pc = text(r.get('相手の局数')).trim() === '' ? 1 : num(r.get('相手の局数'));
        if (!(pc >= 1) || Math.floor(pc) !== pc) { err(spz, r.row, '相手の局数「' + text(r.get('相手の局数')) + '」は、1以上の整数にしてください'); return; }
        x.partnerCount = pc;
      } else if (text(r.get('相手の局数')).trim() !== '') { err(spz, r.row, '相手の局数は、「相手の範囲」を書いたときだけ書けます'); return; }
      cfg.prizes.push(x);
    });
  }

  // 規約_意見欄の希望（L3。No.337）。前の版はシートがない（空）
  const scw = SETTINGS_SHEETS.commentWishes;
  const cwRows = readTable(scw, headersOf(scw));
  cfg.commentWishes = [];
  if (cwRows) {
    cwRows.forEach(function (r) {
      const word = text(r.get('語')).trim();
      if (!word) { err(scw, r.row, '語が空です'); return; }
      const wish = readCell(scw, r.row, { label: '意味', type: 'choice', choices: 'commentWish' }, r.get('意味'));
      if (wish === undefined) return;
      if (cfg.commentWishes.some(function (x) { return settingsNormalizeWish_(x.word) === settingsNormalizeWish_(word); })) { err(scw, r.row, '語「' + word + '」が2回書かれています'); return; }
      cfg.commentWishes.push({ word: word, wish: wish });
    });
  }
  if (cfg.ranked !== false && cfg.unrankedOrder === 'daysThenQsos') {
    err(SETTINGS_SHEETS.basic, basicLabelRow('順位を付けないときの並べ方'), '「順位を付けないときの並べ方」は、「順位を付ける」が「しない」のときだけ書けます');
  }

  // 規約_電文（P1。No.345）。「審査の形」が「電文」のときだけ読む。前の版はシートがない（空）
  cfg.message = null;
  if (cfg.judgeType === 'message') {
    const sms = SETTINGS_SHEETS.message;
    const msRows = readTable(sms, headersOf(sms)) || [];
    const msByLabel = {};
    msRows.forEach(function (r) { if (!msByLabel[r.get('項目')]) msByLabel[r.get('項目')] = r; });
    const m = {};
    let ok = true;
    SETTINGS_MESSAGE_ITEMS.forEach(function (it) {
      const r = msByLabel[it.label];
      const row = r ? r.row : 0;
      const raw = r ? text(r.get('値')).trim() : '';
      if (!r && !it.optional) { err(sms, 0, '「' + it.label + '」の行がありません。「審査の形」が「電文」のときは、このシートに書いてください（メニューの「1. 初期設定」で行が足されます）'); ok = false; return; }
      if (it.type === 'range') {
        const mm = /^(\d+)\s*[～〜~\-－ー]\s*(\d+)$/.exec(toHankaku(raw));
        const lo = mm ? Number(mm[1]) : NaN, hi = mm ? Number(mm[2]) : NaN;
        if (!mm || lo < 1 || lo > hi) { err(sms, row, it.label + '「' + raw + '」は、「15～20」のように「下限～上限」（1以上の整数。下限は上限以下）と書いてください'); ok = false; return; }
        m.minLen = lo; m.maxLen = hi; return;
      }
      if (it.type === 'word') { m[it.key] = raw; return; }
      const v = readCell(sms, row, it, raw);
      if (v === undefined) { ok = false; return; }
      if (it.type === 'number' && Math.floor(v) !== v) { err(sms, row, it.label + '「' + raw + '」は、整数にしてください'); ok = false; return; }
      if ((it.key === 'invalidErrors' || it.key === 'minKinds') && v < 1) { err(sms, row, it.label + '「' + raw + '」は、1以上の整数にしてください'); ok = false; return; }
      m[it.key] = it.key === 'repeaterPerDay' ? (v || 0) : v;
    });
    if (ok) cfg.message = m;
  }

  // 規約_全部と交信（K1。No.331）。前の版はシートがない（空）
  const saw = SETTINGS_SHEETS.allWorked;
  const awRows = readTable(saw, headersOf(saw));
  cfg.allWorkedFactors = [];
  if (awRows) {
    awRows.forEach(function (r) {
      const pref = settingsPrefCode(text(r.get('都府県')));
      if (!pref) { err(saw, r.row, '都府県「' + text(r.get('都府県')) + '」が分かりません。' + SETTINGS_PREF_HINT); return; }
      const kind = text(r.get('ナンバーの種類')).trim();
      if (['市', '郡', '区'].indexOf(kind) < 0) { err(saw, r.row, 'ナンバーの種類「' + kind + '」は、市・郡・区のどれかにしてください'); return; }
      const f = num(r.get('掛ける数'));
      if (!(f > 1)) { err(saw, r.row, '掛ける数「' + text(r.get('掛ける数')) + '」は、1より大きい数にしてください'); return; }
      if (cfg.allWorkedFactors.some(function (x) { return x.pref === pref && x.kind === kind; })) { err(saw, r.row, '「' + text(r.get('都府県')) + 'の' + kind + '」が2回書かれています'); return; }
      cfg.allWorkedFactors.push({ pref: pref, kind: kind, factor: f });
    });
  }

  // 規約_係数（局ごとの係数。J5。No.304）。前の版はシートがない（空）
  const sf = SETTINGS_SHEETS.coefficients;
  const coefRows = readTable(sf, headersOf(sf));
  cfg.coefficients = [];
  if (coefRows) {
    coefRows.forEach(function (r) {
      const name = toHankaku(r.get('係数の名前')).trim();
      if (!name) { err(sf, r.row, '係数の名前が空です'); return; }
      if (cfg.coefficients.some(function (x) { return x.name === name; })) { err(sf, r.row, '係数の名前「' + name + '」が2回書かれています'); return; }
      const f = num(r.get('倍率'));
      if (!(f > 0)) { err(sf, r.row, '倍率「' + r.get('倍率') + '」は、0より大きい数にしてください'); return; }
      const rounding = readCell(sf, r.row, { label: '端数', type: 'choice', choices: 'rounding', optional: true }, r.get('端数'));
      if (rounding === undefined) return;
      const words = split(r.get('自局のナンバーにこの語があれば入れる') || '');
      const c = { name: name, factor: f, rounding: rounding || 'ceil' };
      if (words.length) c.autoWords = words; // No.320
      cfg.coefficients.push(c);
    });
  }

  // 規約_マルチ
  const sm = SETTINGS_SHEETS.multi;
  const multiRows = readTable(sm, headersOf(sm));
  cfg.multiRules = {};
  if (multiRows) {
    multiRows.forEach(function (r) {
      const isSwlRow = norm(r.get('局区分')) === 'SWL'; // SWL の種目だけの数え方（ALL JA0。H6。No.275）
      const cls = isSwlRow ? 'SWL' : readCell(sm, r.row, { label: '局区分', type: 'choice', choices: 'cls' }, r.get('局区分'));
      if (cls === undefined) return;
      // 使うバンド（J7。No.304）：書いた行は、同じ局区分の「使うバンド」が空の行（ほかのバンド）のあとに bandRules として持つ
      const useBands = split(r.get('使うバンド'));
      useBands.forEach(function (bd) {
        if (!cfg.bands.some(function (x) { return x.name === bd || x.group === bd; })) err(sm, r.row, '使うバンド「' + bd + '」が「規約_バンド」にありません。バンド名かまとまりの名前を書いてください');
      });
      if (!useBands.length && cfg.multiRules[cls] && !cfg.multiRules[cls].pendingBase) { err(sm, r.row, '局区分「' + cls + '」が2回書かれています（バンドで数え方を変えるなら「使うバンド」を書いてください）'); return; }
      const rule = { home: readKinds(sm, r.row, '管内のナンバー', r.get('管内のナンバー'), true),
        other: readKinds(sm, r.row, '管外のナンバー', r.get('管外のナンバー'), true) };
      // 大陸（H1）・第2のマルチ（H3）。No.275。空なら今までどおり（中に入れない）
      const cont = readCell(sm, r.row, { label: '大陸', type: 'choice', choices: 'continentMulti', optional: true }, r.get('大陸'));
      const second = readCell(sm, r.row, { label: '第2のマルチ', type: 'choice', choices: 'secondMulti', optional: true }, r.get('第2のマルチ'));
      if (cont) rule.continents = true;
      if (second) rule.secondMulti = second;
      // 印を送った交信の数を足す（J2）・管外のナンバーを数える相手の印（J8）・一覧にない値のとき（J12）。No.304。空なら持たない
      const marks = (cfg.numberMarks || []).concat(cfg.numberPrefixMarks || []);
      const addMark = toHankaku(r.get('印を送った交信の数を足す')).replace(/\s+/g, '').toUpperCase();
      if (addMark && marks.indexOf(addMark) < 0) err(sm, r.row, '印を送った交信の数を足すの「' + addMark + '」は、「規約_基本」の「ナンバーの後ろの印」「ナンバーの前の印」に書いてください');
      else if (addMark) rule.markCountAdd = addMark;
      const otherMarks = split(r.get('管外のナンバーを数える相手の印')).map(function (x) { return toHankaku(x).toUpperCase(); });
      otherMarks.forEach(function (x) { if (marks.indexOf(x) < 0) err(sm, r.row, '管外のナンバーを数える相手の印の「' + x + '」は、「規約_基本」の「ナンバーの後ろの印」「ナンバーの前の印」に書いてください'); });
      if (otherMarks.length) rule.otherMarks = otherMarks;
      const notIn = readCell(sm, r.row, { label: '一覧にない値のとき', type: 'choice', choices: 'notInList', optional: true }, r.get('一覧にない値のとき'));
      if (notIn === 'pointsNoMulti') rule.notInList = notIn;
      if (useBands.length) {
        rule.bands = useBands;
        if (!cfg.multiRules[cls]) cfg.multiRules[cls] = { home: [], other: [], pendingBase: true }; // 「使うバンド」が空の行が、あとの行にあるとき
        (cfg.multiRules[cls].bandRules = cfg.multiRules[cls].bandRules || []).push(rule);
      } else {
        const keep = cfg.multiRules[cls] ? cfg.multiRules[cls].bandRules : null;
        cfg.multiRules[cls] = rule;
        if (keep) rule.bandRules = keep;
      }
      // 「受けた値」は、その側の「ナンバーの形」が要る（No.258）
      [['home', '管内のナンバー', 'insideNumberShape', '管内局が送るナンバーの形'], ['other', '管外のナンバー', 'outsideNumberShape', '管外局が送るナンバーの形']].forEach(function (x) {
        if (rule[x[0]].indexOf('受けた値') >= 0 && !cfg[x[2]]) {
          err(sm, r.row, x[1] + 'の「受けた値」は、「規約_基本」の「' + x[3] + '」が要ります（例：数字7桁）');
        }
      });
    });
    Object.keys(cfg.multiRules).forEach(function (cls) { // 「使うバンド」の行だけで、空の行がない（J7）
      if (cfg.multiRules[cls].pendingBase) { err(sm, 0, '局区分「' + cls + '」の、「使うバンド」が空の行（ほかのバンドの数え方）がありません'); delete cfg.multiRules[cls].pendingBase; }
    });
    settingsClsList(cfg).forEach(function (cls) { if (!cfg.multiRules[cls]) err(sm, 0, '局区分「' + cls + '」の行がありません'); }); // 3つ目の局区分があれば、その行も要る（No.268）
  }

  // 規約_チェック
  const sk = SETTINGS_SHEETS.checks;
  const checkRows = readTable(sk, headersOf(sk));
  cfg.checks = {};
  if (checkRows) {
    const codes = SETTINGS_CHECK_CODES.map(function (c) { return c[0]; });
    checkRows.forEach(function (r) {
      const code = toHankaku(r.get('コード')).toUpperCase();
      if (codes.indexOf(code) < 0) { err(sk, r.row, 'コード「' + code + '」は、' + codes.join('・') + 'のどれかにしてください'); return; }
      if (code in cfg.checks) { err(sk, r.row, 'コード「' + code + '」が2回書かれています'); return; }
      cfg.checks[code] = readCell(sk, r.row, { label: '使う', type: 'choice', choices: 'yesNo' }, r.get('使う'));
    });
    const sorted = {};
    codes.forEach(function (c) {
      if (!(c in cfg.checks)) err(sk, 0, 'コード「' + c + '」の行がありません');
      sorted[c] = cfg.checks[c];
    });
    cfg.checks = sorted;
  }

  // 規約_部門と表彰
  const sv = SETTINGS_SHEETS.divisions;
  const divRows = readTable(sv, headersOf(sv));
  cfg.divisions = [];
  cfg.entryDivisions = [];
  cfg.clubCompetition = null;
  cfg.awards = null;
  cfg.commentGuide = '';
  if (divRows) {
    const byKey = {};
    divRows.forEach(function (r) { const k = r.get('部門') + '|' + r.get('項目'); if (!byKey[k]) byKey[k] = r; });
    const blockValue = function (b) {
      const items = (b.noUse ? [] : [{ key: 'use', label: '使う', type: 'choice', choices: 'yesNo' }]).concat(b.items);
      const v = b.noUse ? { use: true } : {};
      let missing = false;
      items.forEach(function (it) {
        const r = byKey[b.block + '|' + it.label] || (it.altLabel ? byKey[b.block + '|' + it.altLabel] : null); // もう一つの呼び方の名前でも読む
        if (!r && 'ifMissing' in it) { v[it.key] = it.ifMissing; return; } // 後から足した行（前の版の規約のファイルにはない）
        if (!r) { err(sv, 0, '部門「' + b.block + '」の「' + it.label + '」の行がありません。メニューの「1. 初期設定」を実行すると足されます'); missing = true; return; }
        if (it.key === 'use' || v.use) v[it.key] = readCell(sv, r.row, it, r.get('値'));
        if (v[it.key] === '' && 'ifMissing' in it) v[it.key] = it.ifMissing;
      });
      return missing || !v.use ? null : v;
    };
    const blocks = {};
    SETTINGS_DIVISION_BLOCKS.forEach(function (b) { blocks[b.block] = blockValue(b); });
    const cw = blocks['電信部門'];
    if (cw) {
      cfg.divisions.push({ name: '電信部門', modeClass: '電信', applyKeyword: cw.applyKeyword, opOnly: cw.opOnly,
        applyMode: cw.applyMode, includeOtherBands: cw.includeOtherBands, rankBy: cw.rankBy });
    }
    const jr = blocks['ジュニア部門'];
    if (jr) {
      cfg.entryDivisions.push({ name: 'ジュニア部門', applyKeyword: jr.applyKeyword, opOnly: jr.opOnly, clsOnly: jr.clsOnly,
        rankBy: jr.rankBy, needBirthDate: jr.needBirthDate, bornOnOrAfter: '' }); // 生年月日の区切りは loadConfigFor_ が「基本設定」から入れる
    }
    if (blocks['意見欄']) cfg.commentGuide = blocks['意見欄'].commentGuide;
    const cc = blocks['登録クラブ対抗'];
    if (cc) {
      cfg.clubCompetition = { name: '登録クラブ対抗', tag: cc.tag, clsOnly: cc.clsOnly, homeClubsOnly: cc.homeClubsOnly, rankBy: cc.rankBy };
      if (cc.scoreBy === 'rankPoints') { // J15（No.304）。「得点の合計」なら持たない（前の版と同じ形）
        cfg.clubCompetition.scoreBy = 'rankPoints';
        cfg.clubCompetition.rankPointTable = cc.rankPointTable || null;
        if (!cc.rankPointTable) err(sv, 0, '登録クラブ対抗の「クラブ対抗の数え方」が「順位の点」なら、「順位の点の表」を書いてください');
      }
    }
    const aw = blocks['表彰'];
    if (aw) {
      cfg.awards = { rule: aw.rule,
        top: aw.topName ? { name: aw.topName, cls: aw.topCls, op: aw.topOp, show: aw.topShow } : null,
        areaFirstCls: aw.areaFirstCls, rounding: aw.rounding,
        prefFirstPrefs: aw.prefFirstPrefs || [], firstWithinPercent: aw.firstWithinPercent || 0, firstExcludeAwarded: !!aw.firstExcludeAwarded };
      if (aw.prefFirstCls) cfg.awards.prefFirstCls = aw.prefFirstCls; // 空なら持たない（前の版と同じ形。No.245）
    }
  }

  if (errors.length) throw new Error('規約のファイルに、直すところがあります。\n' + errors.join('\n'));
  return cfg;
}

// 比べるときの項目の日本語の名前（「規約_基本」の項目は SETTINGS_BASIC_ITEMS の名前を使う）
const SETTINGS_DIFF_TOP_NAMES = {
  bands: 'バンド', categories: '種目', multiRules: 'マルチ', checks: 'チェックコード', divisions: '別枠部門（電信部門など）',
  entryDivisions: '申告で入る部門（ジュニア部門など）', clubCompetition: '登録クラブ対抗', awards: '表彰', commentGuide: '意見欄の案内',
  sections: '開催部門', pointRules: '得点の表', bandTimes: '時間帯', entryConditions: '参加の条件', ignoredModes: '数えないモード', confirmedBonus: '照合できた交信に足す点', dupKeepHighest: '重複のモードの分け方（同じバンドは点の高い1つだけ）', contestNameAnyOf: 'コンテスト名の照合の語（どれか1つ）',
  coefficients: '係数', // J5（No.304）
  allWorkedFactors: '全部と交信したら掛ける数', // K1（No.331）
  foreignPartners: '海外局との交信', // No.344
  message: '電文の決まり（規約_電文）', // No.345
  ranked: '順位を付ける', unrankedOrder: '順位を付けないときの並べ方', minQsosToSubmit: 'ログを出せる交信局数', prizes: '賞', commentWishes: '意見欄の希望', // L1〜L5（No.337）
  bonusMultiByCls: 'ボーナスマルチ（局区分ごと）' // No.327
};
const SETTINGS_DIFF_NAMES = {
  name: '名前', bands: '対象バンド', labels: 'ログ上の表記', mhz: '周波数の範囲', group: 'まとまり', code: '種目コード', cls: '局区分', pref: '県',
  op: 'シングルオペ／マルチオペ', bandGroup: '対象バンド（まとまり）', home: '管内のナンバー', other: '管外のナンバー',
  applyKeyword: '申告の語', opOnly: 'シングルオペ／マルチオペ', clsOnly: '局区分', applyMode: '対象', includeOtherBands: 'ほかのバンドの交信も含める',
  rankBy: '順位の単位', modeClass: 'モード', tag: 'サマリーシートの項目', homeClubsOnly: '管内の登録クラブだけ', top: '局長賞',
  show: '参考に載せる局数', rule: '表彰の基準', areaFirstCls: 'エリア別1位も表彰する局区分', needBirthDate: '生年月日の確認', bornOnOrAfter: '生年月日の区切り',
  mode: 'モード', section: '開催部門', entrySlot: 'エントリーの枠', entriesPerStation: '1局が出せる種目の数', swl: 'SWL', noSingleBandReclass: 'シングルバンドへの読み替え', maxPowerW: '電力の上限（W）', portablePoints: '移動得点', ajd: 'AJD', onePeriodOnly: '開催期間のどれか1つだけ', spanTo: 'またがったときに読み替える種目', nameWords: '名前の欄で見分ける語', noLogPartnerNoPoints: '相手局のログがない交信', fallbackCategories: '種目表にないコードのときの種目', portableIsOtherStation: '移動の表示が違えば別の局', start: '開始の時刻', end: '終了の時刻', periodLabel: '開催期間', prefFirstPrefs: '都府県別1位を表彰する都府県', prefFirstCls: '都府県別1位を表彰する局区分', firstWithinPercent: 'エリア別・都府県別1位の条件（上位○%以内）', firstExcludeAwarded: 'エリア別・都府県別1位から表彰の基準の局を除く', swlSendersHome: '管内の SWL が受信してよい送信局', swlSendersOutside: '管外の SWL が受信してよい送信局', periodLabels: '開催期間', order: '並び順', codePrefix: '種目コードに付ける頭', band: 'バンド', points: '得点', selfCls: '自局の局区分', otherCls: '相手局の局区分', multiplier: '倍率', otherMark: '相手の印', selfCategories: '自局の種目', numberMarks: 'ナンバーの後ろの印', callMarks: '呼出符号の後ろの印', rounding: '表彰の端数',
  markCountAdd: '印を送った交信の数を足す', otherMarks: '管外のナンバーを数える相手の印', bandRules: '使うバンドの行', notInList: '一覧にない値のとき', // J2・J8・J7・J12（No.304）
  numberPartMissing: 'ナンバーの一部がない交信', partnerMark: '相手の印', scoreBy: 'クラブ対抗の数え方', rankPointTable: '順位の点の表', factor: '倍率',
  autoWords: '自局のナンバーにこの語があれば入れる', from: '名前', to: 'ナンバー' // No.320
};
// 「基本設定」「開催期間」から読むので比べないもの
const SETTINGS_DIFF_SKIP = ['contestName', 'contestNumber', 'periods', 'entryDivisions.bornOnOrAfter', 'sections.periods'];

/**
 * 2つの設定を項目ごとに比べ、違う所を返す。[{item: 項目（日本語）, actual: 読んだ値, expected: 比べる値}]
 * 値の形が違うとき（数の 1 と文字の "1" など）は、形も書く。「基本設定」「開催期間」から読む項目は比べない
 */
function diffConfigs(actual, expected) {
  const out = [];
  const topNames = {};
  SETTINGS_BASIC_ITEMS.forEach(function (it) { topNames[it.key] = it.label; });
  Object.keys(SETTINGS_DIFF_TOP_NAMES).forEach(function (k) { topNames[k] = SETTINGS_DIFF_TOP_NAMES[k]; });
  const typeName = function (v) {
    if (v === undefined) return 'なし';
    if (v === null) return '空（null）';
    if (Array.isArray(v)) return '一覧';
    return { number: '数', string: '文字', boolean: 'true/false', object: 'まとまり' }[typeof v] || typeof v;
  };
  const show = function (v, other) {
    if (v === undefined) return '（なし）';
    if (v === null) return '空（null）';
    return typeName(v) !== typeName(other) && other !== undefined ? typeName(v) + 'の ' + JSON.stringify(v) : JSON.stringify(v);
  };
  const isObj = function (v) { return v && typeof v === 'object' && !Array.isArray(v); };
  const idOf = function (v) { return isObj(v) ? (v.code != null ? v.code : v.name) : undefined; };
  const add = function (item, a, e) { out.push({ item: item, actual: show(a, e), expected: show(e, a) }); };
  const walk = function (a, e, label, keyPath) {
    if (SETTINGS_DIFF_SKIP.indexOf(keyPath) >= 0) return;
    if (Array.isArray(a) && Array.isArray(e) && e.some(function (x) { return idOf(x) != null; })) {
      // 名前・コードで対応を付けて比べる
      const ids = function (list) { return list.map(idOf); };
      const ia = ids(a), ie = ids(e);
      e.forEach(function (x, i) {
        const j = ia.indexOf(ie[i]);
        const name = label + '「' + ie[i] + '」';
        if (j < 0) out.push({ item: name, actual: '（ありません）', expected: '（あります）' }); else walk(a[j], x, name, keyPath);
      });
      a.forEach(function (x, j) { if (ie.indexOf(ia[j]) < 0) out.push({ item: label + '「' + ia[j] + '」', actual: '（あります）', expected: '（ありません）' }); });
      const common = ia.filter(function (x) { return ie.indexOf(x) >= 0; });
      if (common.join('\n') !== ie.filter(function (x) { return ia.indexOf(x) >= 0; }).join('\n')) {
        out.push({ item: label + 'の並び順', actual: common.join('、'), expected: ie.filter(function (x) { return ia.indexOf(x) >= 0; }).join('、') });
      }
      return;
    }
    if (isObj(a) && isObj(e)) {
      const keys = Object.keys(e).concat(Object.keys(a).filter(function (k) { return !(k in e); }));
      keys.forEach(function (k) {
        const sub = keyPath ? keyPath + '.' + k : k;
        const name = (keyPath ? SETTINGS_DIFF_NAMES[k] : topNames[k]) || k;
        walk(a[k], e[k], label ? label + 'の' + name : name, sub);
      });
      return;
    }
    if (JSON.stringify(a) !== JSON.stringify(e) || typeName(a) !== typeName(e)) add(label, a, e);
  };
  walk(actual, expected, '', '');
  return out;
}

/** 表の中で、文字でない形（数・true/false・日付）で入っているマスの一覧（例：「規約_バンド」の C2：数の 50） */
function settingsNonTextCells(tables) {
  const out = [];
  const col = function (n) { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
  Object.keys(tables).forEach(function (name) {
    (tables[name] || []).forEach(function (r, i) {
      r.forEach(function (v, j) {
        if (v == null || v === '' || typeof v === 'string') return;
        const kind = typeof v === 'number' ? '数' : typeof v === 'boolean' ? 'true/false' :
          Object.prototype.toString.call(v) === '[object Date]' ? '日付' : typeof v;
        out.push('「' + name + '」の ' + col(j) + (i + 1) + '：' + kind + 'の ' + settingsCellText(v));
      });
    });
  });
  return out;
}

const SETTINGS_PERIOD_MAX_DAYS = 2; // 開催期間がこれより長ければ注意（設定 cfg には入れない）

/**
 * 開催期間（cfg.periods の形 [{start, end}]）の気になる所を、注意の文の一覧で返す（メニュー「設定の読み込みを確かめる」で使う）。
 *   ・開催期間の年が今年（todayYear）と違う … 前の年の設定のままかもしれない
 *   ・1行の期間が SETTINGS_PERIOD_MAX_DAYS 日より長い
 */
function periodNotes(periods, todayYear) {
  const out = [];
  const years = [];
  (periods || []).forEach(function (p) {
    [p.start, p.end].forEach(function (t) {
      const y = /^(\d{4})/.exec(String(t || '').trim());
      if (y && +y[1] !== +todayYear && years.indexOf(y[1]) < 0) years.push(y[1]);
    });
    const s = jstStringToMinutes(p.start), e = jstStringToMinutes(p.end);
    if (s != null && e != null && e - s > SETTINGS_PERIOD_MAX_DAYS * 24 * 60) {
      out.push('開催期間（' + p.start + '〜' + p.end + '）が' + SETTINGS_PERIOD_MAX_DAYS + '日より長くなっています。日付を確かめてください');
    }
  });
  if (years.length) {
    out.unshift('開催期間の年（' + years.join('・') + '年）が、今年（' + todayYear + '年）と違います。前の年の設定のままではありませんか');
  }
  return out;
}

// ------------------------------------------------------------------ 開催期間（「基本設定」の「開催期間1」「開催期間2」…）

/**
 * 日時の書き方をそろえる（'YYYY-MM-DD hh:mm'）。全角の数字・全角のスペース・「/」区切り・秒つきも読む。読めなければ null。
 * 例：「２０２６/5/9　21:00」→「2026-05-09 21:00」
 */
function settingsDateTimeText(s) {
  const t = toHankaku(settingsCellText(s)).replace(/\s+/g, ' ').trim();
  const m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2}) (\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5];
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d || h > 23 || mi > 59) return null; // 13月・2月30日・25時など
  const z = function (n) { return (n < 10 ? '0' : '') + n; };
  return m[1] + '-' + z(mo) + '-' + z(d) + ' ' + z(h) + ':' + z(mi);
}

/**
 * 「基本設定」の表（1行目は見出し。A 項目｜B 値（開始）｜C 終了日時）から、開催期間を読む。
 * 項目が「開催期間」で始まる行を、上から順に全部読む（「開催期間4」などを手で足してもよい）。B・C が両方空の行は使わない。
 * 戻り値 {periods: [{start, end}], errors: [読めない行の日本語の文], byLabel: {開催期間1: {start, end}}}。periods の形は cfg.periods と同じ
 */
function periodsFromBasicRows(rows) {
  const periods = [], errors = [], byLabel = {}; // byLabel：{開催期間1: {start, end}}（開催部門が名前で指す）
  let first = '';
  (rows || []).slice(1).forEach(function (r) {
    const label = toHankaku(settingsCellText(r[0])).replace(/\s+/g, '');
    if (!/^開催期間/.test(label)) return;
    first = first || label;
    const b = settingsCellText(r[1]), c = settingsCellText(r[2]);
    if (!b && !c) return;
    const where = '「基本設定」の「' + label + '」';
    if (!b || !c) { errors.push(where + 'は、開始日時（B列）と終了日時（C列）の両方を入れてください'); return; }
    const start = settingsDateTimeText(b), end = settingsDateTimeText(c);
    if (!start) errors.push(where + 'の開始日時「' + b + '」が読み取れません。日付と時刻の間は半角スペースで書いてください（例：2026-05-09 21:00）');
    if (!end) errors.push(where + 'の終了日時「' + c + '」が読み取れません。日付と時刻の間は半角スペースで書いてください（例：2026-05-10 12:00）');
    if (!start || !end) return;
    if (jstStringToMinutes(start) >= jstStringToMinutes(end)) { errors.push(where + 'は、終了日時が開始日時より前になっています'); return; }
    periods.push({ start: start, end: end });
    byLabel[label] = { start: start, end: end };
  });
  if (!periods.length && !errors.length) {
    errors.push('「基本設定」の「' + (first || '開催期間1') + '」に、開始日時（B列）と終了日時（C列）を入れてください（例：2026-05-09 21:00）');
  }
  return { periods: periods, errors: errors, byLabel: byLabel };
}


// ------------------------------------------------------------------ 規約のテキストファイル（指示書_規約のテキストファイル。申し送り No.171）
//
// 規約のシート8枚を、1つのテキストファイル（UTF-8・タブ区切り）にする・テキストファイルから読む。形はこのとおり（README の「規約のテキストファイル」）：
//   1行目            SETTINGS_TEXT_MAGIC（形の版。違えば読まない）
//   「#」で始まる行   説明（読み飛ばす）。どこに書いてもよい。空の行も読み飛ばす
//   [規約_基本]       まとまりの見出し。次の見出しまでの行が、そのシートの行（最初の行はシートの見出しの行）
//   行               マスをタブで区切る。マスの中の改行は \n、タブは \t、「\」は \\ と書く。行の右の端の空のマスは書かなくてよい
// マルチ一覧・登録クラブ一覧は入れない（今までどおり取り込みで入れる）

// ---- 電文を交換する形（JA0-OSO）のログのテキスト（指示書_JA0-OSO の P2。申し送り No.345）
// 受付ページのフォームで入れたログも、Excel で届いたログも、この1つの形にして「提出ログ」フォルダに置く。審査はこの形だけを読む。
// 受付（P3）・Web（P7）は settingsOsoLogText で作り、審査（P4〜）は settingsParseOsoLog で読む
const SETTINGS_OSO_LOG_TYPE = 'GAS_CLR_OSO';
// 交信の列（タブで区切る。1行目は見出し。時刻は日本時間）と、交信の値の名前
const SETTINGS_OSO_COLUMNS = [['DATE', 'date'], ['TIME', 'time'], ['BAND', 'band'], ['MODE', 'mode'], ['CALLS', 'call'],
  ['SENTRST', 'sentRst'], ['RCVDRST', 'rcvdRst'], ['SENTMSG', 'sentMsg'], ['RCVDMSG', 'rcvdMsg'], ['REPEATER', 'repeater'], ['POWER', 'power']];

/**
 * 電文の形のログのテキストを作る。
 * summary：サマリーのタグと値（JARL 形式のサマリーと同じタグの名前。例 {CONTESTNAME: '…', CALLSIGN: 'JA0RL', NAME: '…', EMAIL: '…'}）。書いた順に並べる
 * qsos：交信の一覧 [{date:'2026-04-01', time:'21:05', band:'144', mode:'FM', call:'JR0ZAX', sentRst:'59', rcvdRst:'59', sentMsg:'…', rcvdMsg:'…', repeater:'', power:'20'}]
 * 交信の値の中のタブ・改行は空白にする。電文は書かれたままの字で残す（そろえるのは審査のとき）
 */
function settingsOsoLogText(summary, qsos) {
  const one = function (v) { return v == null ? '' : String(v).replace(/[\t\r\n]+/g, ' ').trim(); };
  const tagValue = function (v) { return v == null ? '' : String(v).replace(/\r\n?/g, '\n').replace(/</g, '＜').replace(/>/g, '＞').trim(); };
  const out = ['<SUMMARYSHEET VERSION=R2.0>'];
  Object.keys(summary || {}).forEach(function (k) {
    const tag = String(k).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (tag) out.push('<' + tag + '>' + tagValue(summary[k]) + '</' + tag + '>');
  });
  out.push('</SUMMARYSHEET>', '<LOGSHEET TYPE=' + SETTINGS_OSO_LOG_TYPE + '>', SETTINGS_OSO_COLUMNS.map(function (c) { return c[0]; }).join('\t'));
  (qsos || []).forEach(function (q) { out.push(SETTINGS_OSO_COLUMNS.map(function (c) { return one(q[c[1]]); }).join('\t')); });
  out.push('</LOGSHEET>');
  return out.join('\n') + '\n';
}

/**
 * 電文の形のログのテキストを読む。電文の形でない（LOGSHEET の TYPE が GAS_CLR_OSO でない）なら null。
 * 返す値：{summary: {タグ: 値}, qsos: [{date, time, band, mode, call, sentRst, rcvdRst, sentMsg, rcvdMsg, repeater, power, line}], errors: [文]}
 * 列は見出しの字で探す（並びが違っても読む）。line は、テキストの何行目か
 */
function settingsParseOsoLog(text) {
  const t = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = /<LOGSHEET\s+TYPE\s*=\s*"?([A-Z0-9_]+)"?\s*>/i.exec(t);
  if (!m || m[1].toUpperCase() !== SETTINGS_OSO_LOG_TYPE) return null;
  const summary = {}, errors = [], qsos = [];
  const sm = /<SUMMARYSHEET[^>]*>([\s\S]*?)<\/SUMMARYSHEET>/i.exec(t);
  if (sm) {
    const re = /<([A-Z0-9]+)>([\s\S]*?)<\/\1>/gi;
    let x;
    while ((x = re.exec(sm[1]))) summary[x[1].toUpperCase()] = x[2].trim();
  } else errors.push('サマリー（SUMMARYSHEET）がありません');
  const startLine = t.slice(0, m.index).split('\n').length; // LOGSHEET の行の番号（1から）
  const body = t.slice(m.index + m[0].length).split(/<\/LOGSHEET>/i)[0].split('\n');
  let head = null;
  body.forEach(function (l, i) {
    const line = startLine + i;
    if (!l.trim()) return;
    const cells = l.split('\t').map(function (c) { return c.trim(); });
    if (!head) {
      head = cells.map(function (c) { return c.toUpperCase(); });
      SETTINGS_OSO_COLUMNS.forEach(function (c) { if (head.indexOf(c[0]) < 0) errors.push('交信の見出しに「' + c[0] + '」がありません'); });
      return;
    }
    const q = { line: line };
    SETTINGS_OSO_COLUMNS.forEach(function (c) { const k = head.indexOf(c[0]); q[c[1]] = k >= 0 && k < cells.length ? cells[k] : ''; });
    qsos.push(q);
  });
  if (!head) errors.push('交信の見出しの行がありません');
  return { summary: summary, qsos: qsos, errors: errors };
}

const SETTINGS_TEXT_MAGIC = '# コンテスト審査システム 規約のファイル 形式1';
// テキストファイルに入れるシート（この順に書く）
const SETTINGS_TEXT_SHEETS = ['規約_基本', '規約_種目', '規約_部門と表彰', '規約_開催部門', '規約_得点', '規約_時間帯', '規約_条件', '規約_係数', '規約_全部と交信', '規約_賞', '規約_意見欄の希望', '規約_電文', '規約_マルチ', '規約_バンド', '規約_チェック']; // 規約のファイルのシートの並びと同じ（よく変える順）
// 前の版のテキストファイルにはないまとまり（なければ空として読む）
const SETTINGS_TEXT_OPTIONAL_SHEETS = ['規約_時間帯', '規約_条件', '規約_係数', '規約_全部と交信', '規約_賞', '規約_意見欄の希望', '規約_電文'];

/** マスの文字を、テキストファイルの1つのマスの書き方にする（改行・タブ・「\」を書き換える） */
function settingsTextCell_(v) {
  return settingsCellText(v).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/\t/g, '\\t');
}

/**
 * 表（{シート名: 2次元の配列}）を、テキストファイルの中身にする。
 * notes：最初に「#」で書く説明の行（文字の一覧）。commentFor(sheet, row)：その行の前に「#」で書く説明（なければ ''）。どちらも省いてよい
 */
function settingsTablesToText(tables, notes, commentFor) {
  const out = [SETTINGS_TEXT_MAGIC];
  (notes || []).forEach(function (n) { String(n).split(/\r?\n/).forEach(function (l) { out.push('# ' + l); }); });
  SETTINGS_TEXT_SHEETS.forEach(function (name) {
    if (!(tables[name] || []).length && SETTINGS_TEXT_OPTIONAL_SHEETS.indexOf(name) >= 0) return; // 表にないまとまり（前の版の表）は書かない
    if (name === SETTINGS_SHEETS.conditions && tables[name].length <= 1) return; // 参加の条件がないなら書かない（前の版のテキストと同じ。No.275）
    if (name === SETTINGS_SHEETS.coefficients && tables[name].length <= 1) return; // 係数がないなら書かない（J5。No.304）
    if (name === SETTINGS_SHEETS.allWorked && tables[name].length <= 1) return; // 全部と交信の行がないなら書かない（K1。No.331）
    if (name === SETTINGS_SHEETS.message && !(tables[name] || []).slice(1).some(function (r) { return settingsCellText((r || [])[1]) !== ''; })) return; // 電文の値がない（「審査の形」がナンバー）なら書かない（P1。No.345）
    if ((name === SETTINGS_SHEETS.prizes || name === SETTINGS_SHEETS.commentWishes) && tables[name].length <= 1) return; // 賞・意見欄の希望がないなら書かない（L2・L3。No.337）
    out.push('', '[' + name + ']');
    (tables[name] || []).forEach(function (row, i) {
      const cells = (row || []).map(settingsTextCell_);
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      if (i > 0 && !cells.length) return; // 空の行は書かない
      const c = commentFor && i > 0 ? commentFor(name, row) : '';
      if (c) String(c).split(/\r?\n/).forEach(function (l) { out.push('# ' + l); });
      out.push(cells.join('\t'));
    });
  });
  return out.join('\n') + '\n';
}

/**
 * テキストファイルの中身から、表（{シート名: 2次元の配列}）を作る。値の確かめはしない（configFromSettingsTables で行う）。
 * 戻り値 {tables, errors}。errors は形の誤り（1行目が違う・知らないまとまり・まとまりが足りない・2回ある）の日本語の文
 */
function settingsTablesFromText(text) {
  const errors = [];
  const tables = {};
  const lines = String(text || '').replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const first = lines.findIndex(function (l) { return l.trim() !== ''; });
  if (first < 0 || lines[first].trim() !== SETTINGS_TEXT_MAGIC) {
    errors.push('1行目が「' + SETTINGS_TEXT_MAGIC + '」ではありません。このシステムの規約のテキストファイルではないか、形の版が違います' +
      (first >= 0 ? '（1行目：「' + lines[first].trim().slice(0, 60) + '」）' : '（ファイルが空です）'));
    return { tables: tables, errors: errors };
  }
  const unescape = function (s) {
    return s.replace(/\\(\\|n|t)/g, function (m, c) { return c === 'n' ? '\n' : c === 't' ? '\t' : '\\'; });
  };
  let cur = null;
  for (let i = first + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '' || /^\s*#/.test(line)) continue;
    const m = /^\s*\[(.+)\]\s*$/.exec(line);
    if (m) {
      const name = m[1].trim();
      if (SETTINGS_TEXT_SHEETS.indexOf(name) < 0) { errors.push((i + 1) + '行目：まとまり「[' + name + ']」は知りません。' + SETTINGS_TEXT_SHEETS.map(function (n) { return '[' + n + ']'; }).join('・') + 'のどれかにしてください'); cur = null; continue; }
      if (tables[name]) { errors.push((i + 1) + '行目：まとまり「[' + name + ']」が2回あります'); cur = null; continue; }
      tables[name] = [];
      cur = name;
      continue;
    }
    if (!cur) { errors.push((i + 1) + '行目：まとまりの見出し（[規約_基本] など）より前に行があります'); continue; }
    tables[cur].push(line.split('\t').map(function (c) { return unescape(c.trim()); }));
  }
  SETTINGS_TEXT_SHEETS.forEach(function (name) {
    if (!tables[name] && SETTINGS_TEXT_OPTIONAL_SHEETS.indexOf(name) >= 0) { tables[name] = [SETTINGS_HEADERS[name].map(function (h) { return h[0]; })]; return; } // 前の版のテキストにはないまとまり（見出しだけの空のシートとして読む）
    if (!tables[name]) errors.push('まとまり「[' + name + ']」がありません');
    else if (!tables[name].length) errors.push('まとまり「[' + name + ']」に、見出しの行がありません');
  });
  // 行の長さをそろえる（右の端の空のマスを書かなくてよいように）
  Object.keys(tables).forEach(function (name) {
    const t = tables[name];
    const w = Math.max.apply(null, t.map(function (r) { return r.length; }).concat([1]));
    t.forEach(function (r) { while (r.length < w) r.push(''); });
  });
  return { tables: tables, errors: errors };
}

/**
 * テキストファイルの中身を読んで、設定（cfg）を作る（configFromSettingsTables と同じ確かめ）。誤りがあればエラー。
 * 戻り値 {tables, cfg}。エラーの文の「○行目」は、そのまとまりの中の行（見出しの行を1行目とし、「#」の行と空の行は数えない）
 */
function settingsConfigFromText(text) {
  const r = settingsTablesFromText(text);
  if (r.errors.length) throw new Error('規約のテキストファイルの形に、直すところがあります。\n' + r.errors.join('\n'));
  let cfg;
  try { cfg = configFromSettingsTables(r.tables); } catch (e) {
    throw new Error(String(e.message).replace(/^規約のファイルに、直すところがあります。/, '規約のテキストファイルの中身に、直すところがあります。')
      .replace(/規約のファイルの「(規約_[^」]+)」シート/g, 'テキストファイルの [$1] のまとまり') +
      '\n（行目は、まとまりの中で数えた行です。見出しの行を1行目とし、「#」の行と空の行は数えません）');
  }
  return { tables: r.tables, cfg: cfg };
}

// ------------------------------------------------------------------ 空のテンプレート（指示書_テンプレートを空から始める の 2.2。申し送り No.178）

/**
 * テンプレートの規約のファイル（「1. 初期設定」で新しく作るもの）の設定。コンテストごとに違う所は空。規約は「規約をテキストから読み込む」で入れる。
 * どのコンテストでもほぼ同じ値の行（許容誤差・モード・チェックログの種目コード・1交信の得点・チェックコード など）は JA0 VHF の値のまま。
 * 選ぶ行のうち「行がないとき」の値（ifMissing）がある行は、その値。テストと見本の作り直しは configJa0Vhf2026() を使う
 */
function settingsTemplateConfig() {
  const c = configJa0Vhf2026();
  c.contestName = ''; c.contestNumber = ''; c.periods = [];
  c.contestNameKeywords = []; c.contestNameAnyOf = [];
  c.homePrefs = []; c.homeArea = ''; c.homeName = '';
  c.insideNumberKinds = []; c.outsideNumberKinds = [];
  c.bands = []; c.categories = []; c.sections = []; c.pointRules = []; c.multiRules = {};
  c.divisions = []; c.entryDivisions = []; c.clubCompetition = null;
  c.awards = { rule: '', top: null, areaFirstCls: '', rounding: 'ceil', prefFirstPrefs: [], firstWithinPercent: 0, firstExcludeAwarded: false };
  c.commentGuide = ''; c.bandTimes = []; c.entryConditions = [];
  SETTINGS_BASIC_ITEMS.forEach(function (it) { if ('ifMissing' in it) c[it.key] = Array.isArray(it.ifMissing) ? it.ifMissing.slice() : it.ifMissing; });
  c.zlogDatUrl = ''; // 「規約_基本」の「マルチ一覧（zLogのDAT）」も空（登録クラブ一覧のURLは JARL の一覧のまま）
  return c;
}

/** 規約がまだ入っていないか（「規約_種目」と「規約_バンド」に、見出しのほかの行がない）。表は readSettingsTables_ の形 */
function settingsTablesEmpty(tables) {
  const has = function (name) {
    return (tables[name] || []).slice(1).some(function (r) { return (r || []).some(function (v) { return settingsCellText(v) !== ''; }); });
  };
  return !has(SETTINGS_SHEETS.categories) && !has(SETTINGS_SHEETS.bands);
}

// 規約がまだ入っていないときの知らせ（「設定の読み込みを確かめる」「1. 初期設定」）
const SETTINGS_EMPTY_MESSAGE = '規約がまだ入っていません。「規約をテキストから読み込む」で、コンテストの規約のテキストファイルを読み込んでください' +
  '（見本：JA0 VHF・新潟・ギガヘルツ。リポジトリの「規約の見本」）。';

// ------------------------------------------------------------------ 交信ログの公開（指示書_交信ログの公開 の 4.。申し送り No.185）

const SETTINGS_LOG_PUBLICATION_LABEL = '交信ログの公開'; // 「基本設定」の「その年の情報」の行（91_gas_books.js の BASIC_ROWS）
// [表の言葉, 値]。'none'＝公開しない、'qso'＝交信だけ公開、'marks'＝審査の印も公開
const SETTINGS_LOG_PUBLICATION_CHOICES = [['公開しない', 'none'], ['交信だけ公開', 'qso'], ['審査の印も公開', 'marks']];

/** 「交信ログの公開」の文字を 'none'・'qso'・'marks' にする。空・知らない値は 'none'（公開しない）。全角・空白の違いは問わない */
function settingsLogPublicationOf(text) {
  const norm = function (v) { return toHankaku(settingsCellText(v)).replace(/\s+/g, ''); };
  const c = SETTINGS_LOG_PUBLICATION_CHOICES.filter(function (x) { return norm(x[0]) === norm(text); })[0];
  return c ? c[1] : 'none';
}
// ===== 92_gas_settings.js =====
/**
 * 規約のファイル（規約_ で始まるシートを入れた、審査のファイルとは別のスプレッドシート。規約_XXX）を読む・規約のシートを作る
 * （GAS専用。Node.jsのテストでは使わない）
 *
 * 審査のファイルの「基本設定」の「規約のファイル」に、そのファイルのURLを書いておく。
 * ファイルを作る・シートを並べるのは 91_gas_books.js（「1. 初期設定」の setupBooks_）。表と設定の変換は 11_settings.js。
 *   setupSettingsSheets_(sss) … 規約_ の6枚を JA0 VHF 2026 の値（configJa0Vhf2026()）で作る。あれば、足りない行だけ足す
 *   loadConfigFor_(ss) … 審査のファイル ss の規約のファイルと「基本設定」（開催期間1〜3も）から設定（cfg）を作る。
 *                        loadConfig_（90_gas_main.js）と、公開ページのログ入力フォーム（Web担当）が使う。
 *                        公開ページには 90_gas_main.js が入らないので、ここから先は basicValue_ などを使わない
 *   loadSettingsConfig_() … このファイルの規約のファイルを読んで、規約の分だけの設定を作る
 *   menuOpenSettingsFile() … メニュー「規約のファイルを開く」
 *   menuCheckSettings() … メニュー「設定の読み込みを確かめる」（読めるか・開催期間・開催部門を出す）
 */

const SETTINGS_FILE_LABEL = '規約のファイル'; // 「基本設定」の行の名前（91_gas_books.js の BOOK_FILES.settings.label と同じ）
const SETTINGS_BASIC_SHEET = '基本設定';      // 90_gas_main.js の SHEET_BASIC と同じシート（公開ページでは 90 が使えないので別に持つ）

// 1回の実行の中では、開いたファイルを使い回す（{審査のファイルのID: 規約のファイル, 'mail:'＋ID: メールのファイル}。null なら空）
let settingsSpreadsheetCache_ = null;

/** 審査用スプレッドシート ss の「基本設定」の値（basicValue_ と同じ読み方） */
function settingsBasicValue_(ss, label) {
  const sh = ss.getSheetByName(SETTINGS_BASIC_SHEET);
  if (!sh) return '';
  const v = sh.getDataRange().getDisplayValues();
  for (let i = 1; i < v.length; i++) if (v[i][0] === label) return String(v[i][1]).trim();
  return '';
}

/** 審査用スプレッドシート ss の規約のファイルを開く。URLが空・開けないときはエラー */
function settingsSpreadsheetFor_(ss) {
  settingsSpreadsheetCache_ = settingsSpreadsheetCache_ || {};
  const key = ss.getId();
  if (settingsSpreadsheetCache_[key]) return settingsSpreadsheetCache_[key];
  const url = settingsBasicValue_(ss, SETTINGS_FILE_LABEL);
  if (!url) throw new Error('「基本設定」の「' + SETTINGS_FILE_LABEL + '」にURLがありません。「1. 初期設定」を実行すると作られます');
  const id = /[-\w]{25,}/.exec(url);
  try {
    if (!id) throw new Error('URLにファイルのIDがない');
    settingsSpreadsheetCache_[key] = SpreadsheetApp.openById(id[0]);
  } catch (e) {
    throw new Error('規約のファイルを開けません。URLと、ファイルを見る権限を確かめてください：' + url);
  }
  return settingsSpreadsheetCache_[key];
}

/** このファイル（審査のファイル）の規約のファイルを開く */
function settingsSpreadsheet_() {
  return settingsSpreadsheetFor_(SpreadsheetApp.getActiveSpreadsheet());
}

/**
 * 審査のファイル ss から設定（cfg）を作る。形は configJa0Vhf2026() と同じ。
 * 規約は ss の「基本設定」の「規約のファイル」から読む。コンテスト名・開催回・ジュニア部門の生年月日の区切り・
 * 開催期間（開催期間1〜3）は ss の「基本設定」から読む。読めない値はエラー（審査・受付などを始めない）
 */
function loadConfigFor_(ss) {
  return settingsConfigWithBasic_(ss, configFromSettingsTables(readSettingsTables_(settingsSpreadsheetFor_(ss))));
}

/** 審査のファイル ss の「基本設定」の表（1行目は見出し。表示のとおりの文字）。シートがなければ [] */
function settingsBasicRows_(ss) {
  const sh = ss.getSheetByName(SETTINGS_BASIC_SHEET);
  return sh ? sh.getDataRange().getDisplayValues() : [];
}

/** 審査のファイル ss の開催期間（「基本設定」の「開催期間1」…）。{periods, errors}（11_settings.js の periodsFromBasicRows） */
function settingsPeriodsFor_(ss) {
  return periodsFromBasicRows(settingsBasicRows_(ss));
}

/**
 * 審査のファイル ss の「基本設定」の開催期間の行（「開催期間1」…）に、periods（[{start, end}]）を上から書く。
 * 余った行は空にする。行が足りないときは書けない分を返す（行は「1. 初期設定」が作る）。新年度の準備が使う
 */
function settingsWritePeriods_(ss, periods) {
  const sh = ss.getSheetByName(SETTINGS_BASIC_SHEET);
  if (!sh) return periods.length;
  const v = sh.getDataRange().getDisplayValues();
  let k = 0;
  for (let i = 1; i < v.length; i++) {
    if (!/^開催期間/.test(toHankaku(String(v[i][0])).replace(/\s+/g, ''))) continue;
    const p = periods[k++];
    sh.getRange(i + 1, 2, 1, 2).setValues([[p ? p.start : '', p ? p.end : '']]);
  }
  return Math.max(0, periods.length - k);
}

/** 規約から作った設定（cfg）に、審査のファイル ss の「基本設定」の値を入れる（loadConfigFor_・loadConfig_ が使う） */
function settingsConfigWithBasic_(ss, cfg) {
  const rows = settingsBasicRows_(ss);
  const basic = function (label) {
    for (let i = 1; i < rows.length; i++) if (rows[i][0] === label) return String(rows[i][1]).trim();
    return '';
  };
  const name = basic('コンテスト名');
  if (!name) throw new Error('「基本設定」シートに、コンテスト名を入れてください');
  cfg.contestName = name;
  cfg.contestNumber = basic('開催回');
  (cfg.entryDivisions || []).forEach(function (dv) {
    if (dv.needBirthDate) dv.bornOnOrAfter = basic(dv.name + 'の生年月日の区切り');
  });
  const per = periodsFromBasicRows(rows);
  if (per.errors.length) throw new Error(per.errors.join('\n'));
  cfg.periods = per.periods;
  // 開催部門の開催期間：「規約_開催部門」が名前で指す「基本設定」の開催期間の行（docs/決定_新潟・ギガヘルツ対応.md の 1.）
  (cfg.sections || []).forEach(function (sec) {
    sec.periods = sec.periodLabels.map(function (label) {
      if (!per.byLabel[label]) throw new Error('規約のファイルの「規約_開催部門」の「' + sec.name + '」が指す「' + label + '」に、「基本設定」で開始日時と終了日時を入れてください');
      return per.byLabel[label];
    });
  });
  // 「規約_時間帯」の時刻を、その開催期間の開始の日の日時にする（F2。申し送り No.224）
  (cfg.bandTimes || []).forEach(function (bt) {
    const p = settingsBandTimePeriod(bt, per.byLabel);
    if (!p) throw new Error('規約のファイルの「規約_時間帯」が指す「' + bt.periodLabel + '」に、「基本設定」で開始日時と終了日時を入れてください');
    bt.periods = [p];
  });
  return cfg;
}

/**
 * このファイルの規約のファイルの「規約_基本」の、設定（cfg）に入れない行の値（マルチ一覧（zLogのDAT）・登録クラブ一覧のURL）。
 * 取り込みのメニューが使う。行がない・空なら ''
 */
function settingsRegulationValue_(label) {
  const rows = readSettingsTables_(settingsSpreadsheet_())[SETTINGS_SHEETS.basic] || [];
  const head = (rows[0] || []).map(settingsCellText);
  const a = head.indexOf('項目'), b = head.indexOf('値');
  for (let i = 1; i < rows.length; i++) if (settingsCellText(rows[i][a]) === label) return settingsCellText(rows[i][b]);
  return '';
}

/** 規約のファイル（ss）に、ないシートを作る。あるシートは、委員が入れた値を変えない（「規約_基本」「規約_部門と表彰」は足りない行だけ足す） */
function setupSettingsSheets_(ss) {
  const terms = settingsOpTermsOfBook_(ss); // 「シングルオペ・マルチオペの呼び方」。この呼び方の言葉で作る・書き換える
  const third = settingsBasicValueOfBook_(ss, '3つ目の局区分の名前'); // 局区分のプルダウンに足す（No.268）
  const cfg = settingsTemplateIsJa0_() ? configJa0Vhf2026() : settingsTemplateConfig(); // ふだんは空のテンプレート（91_gas_books.js・11_settings.js）
  cfg.opTerms = terms;
  const tables = settingsTablesFromConfig(cfg);
  Object.keys(tables).forEach(function (name) {
    try {
      setupSettingsSheet_(ss, name, tables[name], terms, third);
    } catch (e) { // どのシートで何が起きたかが分かる知らせにする（入力規則の説明の文だけが出ないように。申し送り No.192）
      throw new Error('規約のファイルの「' + name + '」シートを整えられませんでした（' + String(e && e.message || e).replace(/^Exception:\s*/, '') + '）。' +
        'シートの中身（とくに値の列）が、選べる値になっているかを確かめてから、もう一度「1. 初期設定」を実行してください');
    }
  });
}

/**
 * 規約のファイルの1枚のシートを整える（setupSettingsSheets_ から）。ないシートは作る。あるシートは、まず全部のマスのプルダウン（入力規則）を外してから、
 * 言葉の書き換え・足りない行や列の足し込みをし、最後にプルダウンを付け直す。
 * プルダウンが付いたままだと、前の呼び方の一覧（例：「個人・社団」）にない値（「シングルオペ」）を書けずに止まるため（申し送り No.192）
 */
function setupSettingsSheet_(ss, name, rows, terms, third) {
  let sh = ss.getSheetByName(name);
  if (sh) {
    settingsClearAllValidations_(sh);
    migrateSettingsWords_(sh, name, terms); // もう一つの呼び方の言葉を、選んだ呼び方の言葉にする。足りない行を足す前に行う
  }
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, rows.length, rows[0].length).setNumberFormat('@').setValues(rows);
    sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
    sh.setFrozenRows(1);
    SETTINGS_HEADERS[name].forEach(function (h, i) { sh.getRange(1, i + 1).setNote(h[1]); });
  } else if (name === SETTINGS_SHEETS.basic || name === SETTINGS_SHEETS.divisions || name === SETTINGS_SHEETS.message) { // 規約_電文も行で足す（No.345）
    addMissingSettingsRows_(sh, rows, name === SETTINGS_SHEETS.divisions ? ['部門', '項目'] : ['項目']);
  } else if (SETTINGS_OPTIONAL_COLUMNS[name]) {
    renameOldSettingsHeaders_(sh, name);  // 前の版の見出しの名前を今の名前にする（「規約_得点」の「相手の局区分」。No.240）
    addMissingSettingsColumns_(sh, name); // 前の版の「規約_種目」に「モード」「開催部門」の列を足す（11_settings.js）
  }
  setupSettingsDropdowns_(sh, name, terms, third);
}

/** シートの全部のマス（中身のない所も）のプルダウン（入力規則）を外す */
function settingsClearAllValidations_(sh) {
  bookTry_(function () { sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations(); });
}

/** 規約のファイル（ss）の「規約_基本」の1行（label）の値（表示のとおり、前後の空白を外す）。シート・行がなければ ''（No.268） */
function settingsBasicValueOfBook_(ss, label) {
  const sh = ss.getSheetByName(SETTINGS_SHEETS.basic);
  if (!sh || sh.getLastRow() < 2) return '';
  const v = sh.getDataRange().getDisplayValues();
  const head = v[0].map(function (h) { return String(h).trim(); });
  const a = head.indexOf('項目'), b = head.indexOf('値');
  if (a < 0 || b < 0) return '';
  for (let i = 1; i < v.length; i++) if (String(v[i][a]).trim() === label) return String(v[i][b]).trim();
  return '';
}

/** 規約のファイル（ss）の「規約_基本」の「シングルオペ・マルチオペの呼び方」（'individualClub'・'singleMulti'）。行がない・空・読めないなら「個人／社団」 */
function settingsOpTermsOfBook_(ss) {
  const sh = ss.getSheetByName(SETTINGS_SHEETS.basic);
  if (!sh || sh.getLastRow() < 2) return SETTINGS_OP_TERMS_DEFAULT;
  const v = sh.getDataRange().getDisplayValues();
  const head = v[0].map(function (h) { return String(h).trim(); });
  const a = head.indexOf('項目'), b = head.indexOf('値');
  if (a < 0 || b < 0) return SETTINGS_OP_TERMS_DEFAULT;
  const norm = function (x) { return toHankaku(String(x)).replace(/\s+/g, ''); };
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][a]).trim() !== 'シングルオペ・マルチオペの呼び方') continue;
    const c = SETTINGS_CHOICES.opTerms.filter(function (x) { return norm(x[0]) === norm(v[i][b]); })[0];
    return c ? c[1] : SETTINGS_OP_TERMS_DEFAULT;
  }
  return SETTINGS_OP_TERMS_DEFAULT;
}

/**
 * 「個人／社団」と「シングルオペ／マルチオペ」の言葉を、選んだ呼び方 terms の言葉に書き換える（どちらの向きでも。中身は消さない。
 * 指示書_準本番で見つけた点の直し_1 の 1. の 3.・その2 の 1.）
 *   「規約_種目」：見出し（「個人／社団」・「シングルオペ／マルチオペ」）と、その列の値（個人・社団・シングルオペ・マルチオペ）
 *   「規約_部門と表彰」：項目の名前（label・altLabel）と、その行の値
 */
function migrateSettingsWords_(sh, name, terms) {
  if (sh.getLastRow() < 1) return;
  terms = SETTINGS_OP_TERMS[terms] ? terms : SETTINGS_OP_TERMS_DEFAULT;
  const v = sh.getDataRange().getDisplayValues();
  const head = v[0].map(function (h) { return String(h).trim(); });
  const allWords = {}; // どちらの呼び方の言葉も → 中の値
  Object.keys(SETTINGS_OP_TERMS).forEach(function (t) {
    const w = SETTINGS_OP_TERMS[t].words;
    Object.keys(w).forEach(function (op) { allWords[w[op]] = op; });
  });
  const word = function (x) { // 値を選んだ呼び方の言葉にする。変えなくてよい・知らない値なら null
    const t = String(x).trim();
    if (!(t in allWords)) return null;
    const w = SETTINGS_OP_TERMS[terms].words[allWords[t]];
    return w === t ? null : w;
  };
  const names = Object.keys(SETTINGS_OP_TERMS).map(function (t) { return SETTINGS_OP_TERMS[t].name; });
  const want = SETTINGS_OP_TERMS[terms].name;
  if (name === SETTINGS_SHEETS.categories) {
    const c = head.findIndex(function (h) { return names.indexOf(h) >= 0; });
    if (c < 0) return;
    if (head[c] !== want) sh.getRange(1, c + 1).setValue(want);
    for (let i = 1; i < v.length; i++) { const w = word(v[i][c]); if (w) sh.getRange(i + 1, c + 1).setValue(w); }
  } else if (name === SETTINGS_SHEETS.divisions) {
    const cb = head.indexOf('部門'), ci = head.indexOf('項目'), cv = head.indexOf('値');
    if (cb < 0 || ci < 0 || cv < 0) return;
    for (let i = 1; i < v.length; i++) {
      const b = SETTINGS_DIVISION_BLOCKS.filter(function (x) { return x.block === String(v[i][cb]).trim(); })[0];
      const label = String(v[i][ci]).trim();
      const it = b && b.items.filter(function (x) { return x.altLabel && (x.label === label || x.altLabel === label); })[0];
      if (!it) continue;
      const to = settingsOpText(it.label, terms);
      if (label !== to) {
        if (v.some(function (r) { return String(r[cb]).trim() === b.block && String(r[ci]).trim() === to; })) continue; // 選んだ呼び方の名前の行もある
        sh.getRange(i + 1, ci + 1).setValue(to);
      }
      const w = word(v[i][cv]);
      if (w) sh.getRange(i + 1, cv + 1).setValue(w);
    }
  }
}

/** 前の版の見出しの名前（SETTINGS_HEADER_ALIASES）を今の名前に書き換える。「規約_得点」だけ（「規約_種目」の呼び方は migrateSettingsWords_ が書き換える） */
function renameOldSettingsHeaders_(sh, name) {
  if (name !== SETTINGS_SHEETS.points) return;
  const aliases = SETTINGS_HEADER_ALIASES[name] || {};
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  Object.keys(aliases).forEach(function (now) {
    const old = head.indexOf(aliases[now]);
    if (head.indexOf(now) >= 0 || old < 0) return;
    const help = (SETTINGS_HEADERS[name].filter(function (x) { return x[0] === now; })[0] || [now, ''])[1];
    sh.getRange(1, old + 1).setValue(now).setNote(help);
  });
}

/** 後から足した列（SETTINGS_OPTIONAL_COLUMNS）が見出しになければ、右の端に足す。委員が入れた中身は変えない */
function addMissingSettingsColumns_(sh, name) {
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  let col = sh.getLastColumn();
  SETTINGS_OPTIONAL_COLUMNS[name].forEach(function (h) {
    if (head.indexOf(h) >= 0) return;
    col++;
    const help = (SETTINGS_HEADERS[name].filter(function (x) { return x[0] === h; })[0] || [h, ''])[1];
    sh.getRange(1, col).setValue(h).setFontWeight('bold').setNote(help);
  });
}

/** 項目の行が足りなければ、シートの最後に足す（見出しの並びに合わせる） */
function addMissingSettingsRows_(sh, rows, keyHeaders) {
  const v = sh.getDataRange().getDisplayValues();
  const head = v[0].map(function (h) { return String(h).trim(); });
  const keyOf = function (r, hd) { return keyHeaders.map(function (h) { return String(r[hd.indexOf(h)] || '').trim(); }).join('|'); };
  if (keyHeaders.some(function (h) { return head.indexOf(h) < 0; })) return; // 見出しが変えられている（読み込みでエラーになる）
  const have = v.slice(1).map(function (r) { return keyOf(r, head); });
  rows.slice(1).forEach(function (r) {
    if (have.indexOf(keyOf(r, rows[0])) >= 0) return;
    const row = head.map(function (h) { const i = rows[0].indexOf(h); return i >= 0 ? r[i] : ''; });
    sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  });
}

/** 選ぶ値のマスにプルダウンを付ける */
function setupSettingsDropdowns_(sh, name, terms, third) {
  if (sh.getMaxRows() < 2) return;
  terms = SETTINGS_OP_TERMS[terms] ? terms : SETTINGS_OP_TERMS_DEFAULT;
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  const rule = function (choices, help) {
    const list = choices === 'op' ? [SETTINGS_OP_TERMS[terms].words['個人'], SETTINGS_OP_TERMS[terms].words['社団']] // 選んだ呼び方の言葉
      : SETTINGS_CHOICES[choices].map(function (x) { return x[0]; })
        .concat(third && SETTINGS_CLS_CHOICES.indexOf(choices) >= 0 ? [third] : []); // 3つ目の局区分の名前（No.268）
    return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).setHelpText(help).build();
  };
  const column = function (header, choices, help) {
    const c = head.indexOf(header);
    if (c >= 0) sh.getRange(2, c + 1, sh.getMaxRows() - 1, 1).setDataValidation(rule(choices, help));
  };
  // 1行ずつ項目を見て、その行の「値」のマスに付ける
  const perRow = function (findItem) {
    const cv = head.indexOf('値');
    if (cv < 0 || sh.getLastRow() < 2) return;
    sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getDisplayValues().forEach(function (r, i) {
      const it = findItem(r);
      if (it && it.type === 'choice') sh.getRange(i + 2, cv + 1).setDataValidation(rule(it.choices, it.help));
    });
  };
  if (name === SETTINGS_SHEETS.basic) {
    const ci = head.indexOf('項目');
    perRow(function (r) { return SETTINGS_BASIC_ITEMS.filter(function (it) { return it.label === String(r[ci]).trim(); })[0]; });
  } else if (name === SETTINGS_SHEETS.message) { // P1（No.345）
    const ci = head.indexOf('項目');
    perRow(function (r) { return SETTINGS_MESSAGE_ITEMS.filter(function (it) { return it.label === String(r[ci]).trim(); })[0]; });
  } else if (name === SETTINGS_SHEETS.divisions) {
    const cb = head.indexOf('部門'), ci = head.indexOf('項目');
    perRow(function (r) {
      const b = SETTINGS_DIVISION_BLOCKS.filter(function (x) { return x.block === String(r[cb]).trim(); })[0];
      if (!b) return null;
      const label = String(r[ci]).trim();
      if (label === '使う') return { type: 'choice', choices: 'yesNo', help: '「しない」なら、この部門は使わない' };
      return b.items.filter(function (it) { return it.label === label || it.altLabel === label; })[0];
    });
  } else if (name === SETTINGS_SHEETS.categories) {
    column('局区分', 'cls', '管内局・管外局' + (third ? '・' + third : '') + 'から選ぶ');
    column(SETTINGS_OP_TERMS[terms].name, 'op', SETTINGS_OP_TERMS[terms].name.replace('／', '・') + 'から選ぶ（呼び方は「規約_基本」の「シングルオペ・マルチオペの呼び方」）');
    column('モード', 'catModeList', '電話・電信・電信・電話・デジタルから選ぶ。「電信・電話」か空なら電信と電話の両方。デジタルは「規約_基本」の「デジタルのモード」。「電話、デジタル」のように2つも選べる（No.258）');
    column('SWL', 'catSwl', '「SWL」＝SWL（受信だけの参加）の種目。空＝ふつうの種目'); // No.216
    column('AJD', 'catAjd', '「AJD」＝AJD 部門（10エリアと交信し終えた時刻で順位を決める）の種目。空＝ふつうの種目'); // No.234
    column('開催期間のどれか1つだけ', 'catOnePeriod', '「する」＝開催期間のどれか1つだけで運用した局の種目（ハーフの種目）。空＝ふつうの種目'); // I1（No.293）
    column('シングルバンドへの読み替え', 'catReclass', '「しない」＝この種目は、1つのバンドだけのログでもシングルバンドの種目に読み替えない。空＝読み替える'); // No.224
    const c = head.indexOf('県');
    if (c >= 0) {
      // 北海道の振興局（申し送り No.200）も選べるようにする。03_master.js がない組み立てでは都府県だけ
      const areas = typeof HOKKAIDO_AREA_TABLE === 'object' ? Object.keys(HOKKAIDO_AREA_TABLE).map(function (k) { return HOKKAIDO_AREA_TABLE[k]; }) : [];
      const prefs = Object.keys(PREF_TABLE).map(function (k) { return PREF_TABLE[k]; }).concat(areas, [SETTINGS_OUTSIDE_PREF]);
      sh.getRange(2, c + 1, sh.getMaxRows() - 1, 1).setDataValidation(SpreadsheetApp.newDataValidation()
        .requireValueInList(prefs, true).setAllowInvalid(false).setHelpText('管内局の種目は県を選ぶ（北海道の一部なら振興局。空なら管内のどの県でもよい）。管外局は「県外」か空').build());
    }
  } else if (name === SETTINGS_SHEETS.points) { // No.240
    column('モード', 'timeMode', '電信・電話・デジタルから選ぶ。空なら全部のモード');
    column('自局の局区分', 'cls', '管内局・管外局' + (third ? '・' + third : '') + 'から選ぶ。空なら全部');
    column('相手局の局区分', 'pointCls', '管内局・管外局・同じ都府県の管内局・違う都府県の管内局' + (third ? '・' + third : '') + 'から選ぶ。空なら全部');
    column('相手の市町村の種類', 'townKind', '市・町・村から選ぶ。空なら種類で点を変えない'); // H2（No.275）
    column('ナンバーの一部がない交信', 'partMissing', '「一部がない」＝ナンバーの一部を交換しなかった交信の点。空ならそろった交信と同じ'); // J4（No.304）
  } else if (name === SETTINGS_SHEETS.bandTimes) {
    column('モード', 'timeMode', '電信・電話・デジタルから選ぶ。空なら全部のモード'); // No.224
  } else if (name === SETTINGS_SHEETS.multi) {
    column('局区分', 'multiCls', '管内局・管外局' + (third ? '・' + third : '') + '・SWL から選ぶ（SWL の行は、SWL の種目だけの数え方。なくてもよい）');
    column('大陸', 'continentMulti', '「数える」＝日本以外の局の大陸をバンドごとにマルチに数える。空なら数えない'); // H1（No.275）
    column('第2のマルチ', 'secondMulti', '「管内局と交信したバンドの数」を総得点に掛ける。空なら掛けない'); // H3（No.275）
    column('一覧にない値のとき', 'notInList', 'ナンバーの誤り・得点にしてマルチにしないから選ぶ。空ならナンバーの誤り'); // J12（No.304）
  } else if (name === SETTINGS_SHEETS.conditions) { // H7（No.275）
    column('局区分', 'cls', '管内局・管外局' + (third ? '・' + third : '') + 'から選ぶ。空なら全部');
    column('満たさないとき', 'conditionFail', 'チェックログ・順位の対象外から選ぶ');
  } else if (name === SETTINGS_SHEETS.prizes) { // L2（No.337）
    column('参加証を送る', 'yesNo', '「する」＝この賞に当たった局に参加証を送る。空なら送らない');
  } else if (name === SETTINGS_SHEETS.commentWishes) { // L3（No.337）
    column('意味', 'commentWish', '希望する・希望しない・台紙も希望から選ぶ');
  } else if (name === SETTINGS_SHEETS.allWorked) { // K1（No.331）
    column('ナンバーの種類', 'allWorkedKind', '市・郡・区から選ぶ');
  } else if (name === SETTINGS_SHEETS.coefficients) { // J5（No.304）
    column('端数', 'rounding', '切り捨て・切り上げ・四捨五入から選ぶ。空なら切り上げ');
  } else if (name === SETTINGS_SHEETS.checks) {
    column('使う', 'yesNo', '「する」＝このチェックをする');
  }
}

/**
 * 規約のファイルのシートを読む。{シート名: 2次元の配列}（シートがなければ null）。
 * 表示の形（小数点の桁・3けた区切り・日付の書き方）に左右されないように、入っている値そのもの（getValues）を読む。
 * 数・true/false・日付は、11_settings.js の settingsCellText で文字に直してから使う
 */
function readSettingsTables_(ss) {
  const tables = {};
  Object.keys(SETTINGS_SHEETS).forEach(function (k) {
    const sh = ss.getSheetByName(SETTINGS_SHEETS[k]);
    tables[SETTINGS_SHEETS[k]] = sh ? sh.getDataRange().getValues() : null;
  });
  return tables;
}

/** 規約のファイルのシートを読んで、設定（cfg）を作る。おかしい値があればエラー（11_settings.js） */
function loadSettingsConfig_() {
  return configFromSettingsTables(readSettingsTables_(settingsSpreadsheet_()));
}

/** 今日の年（日本時間） */
function settingsTodayYear_() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCFullYear();
}

/**
 * メニュー「設定の読み込みを確かめる」：loadConfig_() で規約のファイルを読めるかを確かめる（読めなければエラーの文を出す）。
 * JA0 VHF 2026 の値との比較は出さない（2026-11-01、ユーザーが決めた。比べるのはテストだけ）。
 * あわせて、今の開催期間と、その気になる所（年が今年と違う・2日より長い。periodNotes）、
 * 規約のシートで文字でない形（数・true/false・日付）で入っているマスも出す
 */
function menuCheckSettings() {
  let body;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const basicNotes = [];
  if (!settingsBasicValue_(ss, 'コンテスト名')) basicNotes.push('「基本設定」の「コンテスト名」が空です');
  if (!(settingsBasicRows_(ss).filter(function (r) { return String(r[0]).trim() === '開催期間1'; })[0] || [])[1]) basicNotes.push('「基本設定」の「開催期間1」が空です（B 列に開始、C 列に終了）');
  let empty = false;
  try { empty = settingsTablesEmpty(readSettingsTables_(settingsSpreadsheet_())); } catch (e) { /* 開けないときは、下の読み込みのエラーに出る */ }
  if (empty) { // 規約がまだ入っていない（空のテンプレート）：エラーの一覧ではなく、読み込むことを知らせる
    SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput('<div style="font-family:sans-serif;font-size:14px;line-height:1.8">' +
      '<p><b>' + escapeHtml_(SETTINGS_EMPTY_MESSAGE) + '</b></p>' +
      (basicNotes.length ? '<ul>' + basicNotes.map(function (n) { return '<li>' + escapeHtml_(n) + '</li>'; }).join('') + '</ul>' : '') +
      '</div>').setWidth(560).setHeight(260), '設定の読み込みを確かめる');
    return;
  }
  try {
    const cfg = loadConfig_();
    const notes = periodNotes(cfg.periods, settingsTodayYear_());
    body = '<p><b>開催期間（「基本設定」の「開催期間1」〜）</b><br>' +
      cfg.periods.map(function (p) { return escapeHtml_(p.start + ' 〜 ' + p.end); }).join('<br>') + '</p>' +
      (notes.length ? '<ul class="w">' + notes.map(function (n) { return '<li>' + escapeHtml_(n) + '</li>'; }).join('') + '</ul>'
        : '<p class="n">開催期間に気になる所はありません。</p>');
    if ((cfg.sections || []).length) { // 開催部門（「規約_開催部門」）と、それぞれの開催期間
      body += '<p><b>開催部門（「規約_開催部門」）</b><br>' + cfg.sections.map(function (sec) {
        const cats = cfg.categories.filter(function (c) { return c.section === sec.name; }).map(function (c) { return c.code; })
          .filter(function (x, i, all) { return all.indexOf(x) === i; }); // 管内局・管外局で同じコード（No.204）は1つにまとめる
        return escapeHtml_(sec.name + '：' + sec.periods.map(function (p) { return p.start + ' 〜 ' + p.end; }).join('、') +
          '（種目 ' + (cats.length ? cats.join('・') : 'なし') + '）');
      }).join('<br>') + '</p>';
    }
    // JA0 VHF 2026 の値との比較は出さない（ユーザーが決めた。2026-11-01。比べるのはテストだけ）
    body += '<p><b>規約のファイルを読めました。</b>（種目 ' + cfg.categories.length + '・バンド ' + cfg.bands.length + '）</p>';
  } catch (e) {
    body = '<p><b style="color:#c00">設定の読み込みでエラーになりました。</b></p><pre>' + escapeHtml_(e.message) + '</pre>';
  }
  if (basicNotes.length) body = '<ul class="w">' + basicNotes.map(function (n) { return '<li>' + escapeHtml_(n) + '</li>'; }).join('') + '</ul>' + body;
  let cells = [];
  try { cells = settingsNonTextCells(readSettingsTables_(settingsSpreadsheet_())); } catch (e) { /* 開けないときは、上のエラーに出ている */ }
  if (cells.length) {
    body += '<p><b>文字でない形で入っているマス（' + cells.length + ' か所）</b><br>' +
      '<span class="n">読み込みでは文字に直して使います。値が思ったものと違っていないか確かめてください。</span></p><ul>' +
      cells.slice(0, 200).map(function (c) { return '<li>' + escapeHtml_(c) + '</li>'; }).join('') +
      (cells.length > 200 ? '<li>…ほか ' + (cells.length - 200) + ' か所</li>' : '') + '</ul>';
  }
  const html = HtmlService.createHtmlOutput('<div style="font-family:sans-serif;font-size:13px;line-height:1.6">' +
    '<style>table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 6px;vertical-align:top;text-align:left}' +
    'th{background:#eee}.n{color:#555;font-size:12px}.w{color:#b45309;font-weight:bold}pre{white-space:pre-wrap}</style>' + body + '</div>') // escapeHtml_ は 95_gas_newyear.js
    .setWidth(760).setHeight(560);
  SpreadsheetApp.getUi().showModalDialog(html, '設定の読み込みを確かめる');
}

/** メニュー「規約のファイルを開く」：規約のファイルへのリンクを出す */
function menuOpenSettingsFile() {
  const ui = SpreadsheetApp.getUi();
  const url = basicValue_(SETTINGS_FILE_LABEL);
  if (!url) {
    ui.alert('「基本設定」の「' + SETTINGS_FILE_LABEL + '」にURLがありません。「1. 初期設定」を実行すると作られます。');
    return;
  }
  const html = HtmlService.createHtmlOutput('<div style="font-family:sans-serif;font-size:14px;line-height:1.8">' +
    '規約（バンド・種目・マルチなど）は、別のスプレッドシートに書いてあります。<br>' +
    '<a href="' + escapeHtml_(url) + '" target="_blank">規約のファイルを開く</a></div>').setWidth(400).setHeight(120); // escapeHtml_ は 95_gas_newyear.js
  ui.showModalDialog(html, '規約のファイル');
}


// ------------------------------------------------------------------ 規約のテキストファイル（指示書_規約のテキストファイル。申し送り No.171）
// 形・読み方は 11_settings.js の settingsTablesToText・settingsConfigFromText。README の「規約のテキストファイル」

/**
 * URL の中身（文字）を読む。GitHub のファイル（https://github.com/…/blob/…、raw.githubusercontent.com）、
 * ドライブに置いたファイル（…/d/ファイルのID/…、?id=…）、ほかの http・https の URL を読む
 */
function settingsFetchText_(url) {
  url = String(url || '').trim();
  if (!url) throw new Error('URL が空です');
  const gh = /^https?:\/\/github\.com\/([^\/]+)\/([^\/]+)\/(?:blob|raw)\/(.+)$/.exec(url.split(/[?#]/)[0]);
  if (gh) url = 'https://raw.githubusercontent.com/' + gh[1] + '/' + gh[2] + '/' + gh[3];
  if (/^https?:\/\/(drive|docs)\.google\.com\//.test(url)) {
    const id = /\/d\/([-\w]{25,})/.exec(url) || /[?&]id=([-\w]{25,})/.exec(url);
    if (!id) throw new Error('ドライブの URL から、ファイルの番号が読み取れません：' + url);
    return DriveApp.getFileById(id[1]).getBlob().getDataAsString('UTF-8');
  }
  if (!/^https?:\/\//.test(url)) throw new Error('URL は https:// で始めてください：' + url);
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (res.getResponseCode() !== 200) throw new Error('読めませんでした（' + res.getResponseCode() + '）：' + url + '\nURL と、ファイルが公開されているかを確かめてください');
  return res.getContentText('UTF-8');
}

/** 「規約_基本」の「マルチ一覧（zLogのDAT）」の値（表から。なければ ''） */
function settingsZlogUrlOf_(tables) {
  const t = tables[SETTINGS_SHEETS.basic] || [];
  const head = (t[0] || []).map(settingsCellText);
  const a = head.indexOf('項目'), b = head.indexOf('値');
  for (let i = 1; i < t.length; i++) if (settingsCellText(t[i][a]) === 'マルチ一覧（zLogのDAT）') return settingsCellText(t[i][b]);
  return '';
}

/**
 * 規約のファイル sss の規約のシート8枚を、表 tables の中身で置き換える。シートの並び・色・プルダウン・守り・言葉（呼び方）は
 * 「1. 初期設定」と同じにする（setupSettingsSheets_・bookArrange_・bookProtect_）。戻り値：うまくいかなかったことの文の一覧
 */
function settingsWriteTables_(ss, sss, tables) {
  SETTINGS_TEXT_SHEETS.forEach(function (name) {
    const rows = tables[name];
    let sh = sss.getSheetByName(name) || sss.insertSheet(name);
    settingsClearAllValidations_(sh); // 中身のない所に残ったプルダウンにも当たらないように（No.192）
    sh.clear();
    const w = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    const vals = rows.map(function (r) { const x = r.map(settingsCellText); while (x.length < w) x.push(''); return x; });
    sh.getRange(1, 1, vals.length, w).setNumberFormat('@').setValues(vals);
    sh.getRange(1, 1, 1, w).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  settingsSpreadsheetCache_ = null;
  setupSettingsSheets_(sss); // 足りない行・列、言葉（呼び方）、プルダウン
  const warnings = [];
  bookArrange_(sss, BOOK_SETTINGS, warnings); // 並び・色（91_gas_books.js）
  bookProtect_(ss, sss, BOOK_SETTINGS, warnings); // 守り
  return warnings;
}

/** メニュー「規約をテキストから読み込む」（管理用アカウントだけ） */
function menuImportSettingsText() {
  requireMailAccount_('規約をテキストから読み込む'); // 96_gas_intake.js
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sss = settingsSpreadsheet_();
  const ask = ui.prompt('規約をテキストから読み込む',
    '規約のテキストファイルの URL を入れてください。\n（GitHub のファイルの URL、またはドライブに置いたテキストファイルの URL）', ui.ButtonSet.OK_CANCEL);
  if (ask.getSelectedButton() !== ui.Button.OK) return;
  const url = String(ask.getResponseText() || '').trim();
  let read;
  try {
    read = settingsConfigFromText(settingsFetchText_(url)); // 11_settings.js。誤りがあれば、ここで止まる（何も書き換えない）
  } catch (e) {
    ui.alert('規約をテキストから読み込む', '読み込めませんでした。規約のファイルは書き換えていません。\n\n' + e.message, ui.ButtonSet.OK);
    return;
  }
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  const backupName = sss.getName() + '_読み込み前_' + stamp;
  const ok = ui.alert('規約をテキストから読み込む',
    '規約のファイル（' + sss.getName() + '）の規約のシート' + SETTINGS_TEXT_SHEETS.length + '枚を、読み込んだ中身で置き換えます。' +
    '今の中身は「' + backupName + '」として同じフォルダに残します。よろしいですか？', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  const before = settingsZlogUrlOf_(readSettingsTables_(sss));
  const file = DriveApp.getFileById(sss.getId());
  const parents = file.getParents();
  const backup = parents.hasNext() ? file.makeCopy(backupName, parents.next()) : file.makeCopy(backupName);
  const warnings = settingsWriteTables_(ss, sss, read.tables);
  try { logHistory_('規約をテキストから読み込みました（' + url + '。前の中身は「' + backupName + '」）'); } catch (e) { /* 履歴に書けなくても続ける */ }
  const next = [];
  if (settingsZlogUrlOf_(read.tables) !== before) next.push('「マルチ一覧（zLogのDAT）」の URL が変わりました。「2. マルチ一覧（zLogのDAT）を取り込む」を実行してください');
  if (read.cfg.clubCompetition) next.push('登録クラブ対抗を使います。「登録クラブ一覧を取り込む（JARLのWebページから）」を実行してください');
  next.push('「設定の読み込みを確かめる」で、開催期間（「基本設定」）と開催部門を確かめてください');
  let basicNote = '';
  try { settingsConfigWithBasic_(ss, JSON.parse(JSON.stringify(read.cfg))); } catch (e) { basicNote = '\n\n※「基本設定」に直す所があります：' + e.message; }
  ui.alert('規約をテキストから読み込む', '読み込みました（規約のシート ' + SETTINGS_TEXT_SHEETS.length + '枚・種目 ' + read.cfg.categories.length + '）。' +
    '前の中身は「' + backup.getName() + '」に残しました。\n\n続けてすること：\n・' + next.join('\n・') +
    (warnings.length ? '\n\n※' + warnings.join('\n※') : '') + basicNote, ui.ButtonSet.OK);
}

/** メニュー「規約をテキストに書き出す」（管理用アカウントだけ）：規約のシート8枚を、規約のファイルと同じフォルダにテキストファイルで書き出す */
function menuExportSettingsText() {
  requireMailAccount_('規約をテキストに書き出す'); // 96_gas_intake.js
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sss = settingsSpreadsheet_();
  const tables = readSettingsTables_(sss);
  SETTINGS_TEXT_SHEETS.forEach(function (name) { tables[name] = (tables[name] || [[]]).map(function (r) { return r.map(settingsCellText); }); });
  const contest = settingsBasicValue_(ss, 'コンテスト名') || 'コンテスト';
  const per = settingsPeriodsFor_(ss).periods[0];
  const year = per ? per.start.slice(0, 4) : Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy');
  const today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  const text = settingsTablesToText(tables, ['コンテスト名：' + contest + '（' + year + '年）', '書き出した日：' + today + '（規約のファイル「' + sss.getName() + '」から）',
    '「#」で始まる行は説明で、読み込みでは読み飛ばします。値のわけなどを「#」の行で書いておけます。マスはタブで区切ります（形は README の「規約のテキストファイル」）。']);
  const name = '規約_' + contest.replace(/[\s\/\\:*?"<>|]+/g, '') + '_' + year + '.txt';
  const parents = DriveApp.getFileById(sss.getId()).getParents();
  const folder = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  const out = folder.createFile(name, text, MimeType.PLAIN_TEXT);
  try { logHistory_('規約をテキストに書き出しました（' + name + '）'); } catch (e) { /* 履歴に書けなくても続ける */ }
  const html = HtmlService.createHtmlOutput('<div style="font-family:sans-serif;font-size:14px;line-height:1.8">' +
    '規約のシート' + SETTINGS_TEXT_SHEETS.length + '枚を書き出しました（規約のファイルと同じフォルダ）。<br>' +
    '<a href="' + escapeHtml_(out.getUrl()) + '" target="_blank">' + escapeHtml_(name) + '</a></div>').setWidth(460).setHeight(140);
  SpreadsheetApp.getUi().showModalDialog(html, '規約をテキストに書き出す');
}

/**
 * 審査のファイル ss の「基本設定」の「交信ログの公開」（指示書_交信ログの公開 の 4.）。'none'＝公開しない、'qso'＝交信だけ公開、
 * 'marks'＝審査の印も公開。行がない・空・知らない値は 'none'。Webページからも、ほかの年の審査のファイルを渡して使える
 */
function settingsLogPublicationFor_(ss) {
  return settingsLogPublicationOf(settingsBasicValue_(ss, SETTINGS_LOG_PUBLICATION_LABEL));
}
// ===== 60_public_page.js =====
/**
 * 受付ページの中身（GASとNodeの両方で動く部分）
 *   ・「登録」の表から年の一覧を作り、表示する年を選ぶ
 *   ・審査用スプレッドシートの「受付履歴」から、載せる局（採用するログ）を選んで並べる
 *   ・ページのHTMLを作る
 * スプレッドシートを開く・ウェブアプリとして返す部分は 61_gas_public_page.js にある。
 *
 * 載せるのは、受付履歴の「採用」が ◯ で、状態が 受付済み・不備あり の行だけ（1局1行）。
 * 受付不可・締切後のログは、委員会が採用にしていても載せない（2026-10-20 ユーザーと決めた）。
 * 呼出符号・受付日時・種目・申告総得点のほかの項目（メールアドレス・不備の内容・委員会の扱いなど）は出さない。
 */

// 「登録」の表の見出し（審査ツールの 98_gas_public_register.js の PUBLIC_REGISTRY_HEADER と同じにする）
const PUBLIC_REGISTRY_COLUMNS = ['年', '開催回', 'コンテスト名', '審査用スプレッドシートのURL'];
const PUBLIC_SHEET_REGISTRY = '登録'; // 受付ページのスプレッドシートの「登録」シート（結果のページも、ここから年の一覧を読む）
// 受付ページのスプレッドシートの「設定」シート（テンプレートのURLと、結果ページのメニューが書く結果のページのURLを覚えておく）
const PUBLIC_SETTINGS_SHEET = '設定';
const PUBLIC_TEMPLATE_LABEL = 'テンプレートのURL';
// 審査用スプレッドシートの「基本設定」の「結果のページのURL」（案内メールで使う。申し送り No.56）。受付ページの「設定」シートでも同じ名前
const RESULT_PAGE_URL_LABEL = '結果のページのURL';
const RESULT_PAGE_URL_HELP = '結果のページのURL（案内メールの本文に入れる。結果ページのメニュー「1. 受付ページの登録表をつなぐ」で書かれる）';
// 審査用スプレッドシートの「基本設定」の「レコードのページのURL」（案内メールで使う。シートの整理 追記2）。受付ページの「設定」シートでも同じ名前
const RECORD_PAGE_URL_LABEL = 'レコードのページのURL';
const RECORD_PAGE_URL_HELP = 'コンテストレコードのページのURL（レコードのページのメニュー「2. 受付ページの登録表をつなぐ」で書かれる）';
// 結果ページ・レコードの「設定」シートの、受付ページのスプレッドシートの行（前の名前は「公開ページのスプレッドシート」。メニュー・ページで自動で付け替える）
const PUBLIC_BOOK_LABEL = '受付ページのスプレッドシート';
const PUBLIC_BOOK_LABEL_OLD = '公開ページのスプレッドシート';

// 審査用スプレッドシートのシート名と、受付履歴の読む列（受付担当の 96_gas_intake.js と同じ名前）
const PUBLIC_SRC_BASIC = '基本設定';
const PUBLIC_SRC_INTAKE = '受付履歴';
const PUBLIC_INTAKE_COLUMNS = ['受付日時', '呼出符号', '種目', '申告総得点', '状態', '採用'];
const PUBLIC_OK_STATUS = ['受付済み', '不備あり'];

const PUBLIC_NOTE_OPEN = '受付の状況です。ログを出し直した局は、採用するログの受付日時を出しています。<br>' +
  'メールを送信してから、このリストに載るまでに30分程度かかります。<br>' +
  '載っていない場合や、種目が違う場合は、委員会にお問い合わせください。';
// 「基本設定」の「メールでの受付」が「使わない」のとき（受付ページの提出だけ。シートの整理の追加 17.）は、メールの文を出さない
const PUBLIC_NOTE_OPEN_NO_MAIL = '受付の状況です。ログを出し直した局は、採用するログの受付日時を出しています。<br>' +
  'ログを提出してから、このリストに載るまでに30分程度かかります。<br>' +
  '載っていない場合や、種目が違う場合は、委員会にお問い合わせください。';
// 規約がまだ入っていないとき（空のテンプレートから作った年で、規約を読み込む前。申し送り No.182）
const PUBLIC_NOT_READY = '受付の準備中です。ログの入力・提出は、準備ができてから、このページでできるようになります。';
// 「基本設定」の「交信ログの公開」が「公開しない」でないときに、受付ページに出す知らせ（指示書_交信ログの公開 の 6.2。申し送り No.187）
const PUBLIC_LOG_NOTICE = 'このコンテストでは、結果の確定後、提出された交信ログ（交信の部分だけ。名前・住所などは出しません）を結果ページで公開します。';
// 1局が出せる種目の数（規約の「1局が出せる種目の数」。cfg.entriesPerStation）が2以上のとき、ログ入力フォーム・アップロードに出す案内（No.212）
function publicEntryNotice(n) {
  return n >= 2 ? (n === 2 ? '2つの種目' : '2つ以上の種目（' + n + '種目まで）') + 'に出す方は、種目ごとに1回ずつ提出してください。' : '';
}
const PUBLIC_NOTE_CLOSED = 'Rawスコアは、参加者がサマリーシートに書いた申告総得点のままです。審査で変わることがあります。';

/** 「項目・値」の表のシートから、項目の値を読む（なければ空） */
function publicSheetValue(sh, label) {
  return publicBasicMap(sh.getDataRange().getDisplayValues())[label] || '';
}

/** 「項目・値・説明」の表のシートに値を書く（行がなければ足す） */
function publicSetBasic_(sh, label, value, help) {
  const v = sh.getDataRange().getDisplayValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]).trim() === label) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  // 審査のファイルの「基本設定」は4列（項目・値・終了日時・説明。シートの整理 段階1）。説明は4列目に入れる
  sh.appendRow(String((v[0] || [])[3] || '').trim() === '説明' ? [label, value, '', help] : [label, value, help]);
}

/**
 * 「項目・値」の表のシートで、前の名前の行を新しい名前に付け替える（シートの整理：「公開ページ」→「受付ページ」）。
 * 新しい名前の行がなければ、前の行の項目の名前を書き換える。あれば、新しい行の値が空のときだけ値を写し、前の行を消す。
 * 何かしたら true を返す
 */
function publicRenameRow(sh, oldLabel, newLabel) {
  const v = sh.getDataRange().getDisplayValues();
  let oi = -1, ni = -1;
  for (let i = 1; i < v.length; i++) {
    const k = String(v[i][0]).trim();
    if (k === oldLabel) oi = i; else if (k === newLabel) ni = i;
  }
  if (oi < 0) return false;
  if (ni < 0) { sh.getRange(oi + 1, 1).setValue(newLabel); return true; }
  if (!String(v[ni][1]).trim() && String(v[oi][1]).trim()) sh.getRange(ni + 1, 2).setValue(v[oi][1]);
  sh.deleteRow(oi + 1);
  return true;
}

/**
 * 「基本設定」などのシートの label の行にURLを書く（行がなければ作る）。url が空・同じURLが入っているときは何もしない。
 * ほかのURLが入っていれば書き換えない（委員が手で入れたものを残すため）。結果の文を返す（何もしなければ空）
 */
function publicWriteUrlIfEmpty(sh, label, url, help, what) {
  if (!url) return '';
  const cur = publicSheetValue(sh, label).trim();
  if (cur === url) return '';
  if (cur) return '\n（「' + label + '」には別のURLが入っているので、書き換えていません）';
  publicSetBasic_(sh, label, url, help);
  return '\n「' + label + '」に、' + what + 'を書きました。';
}

/**
 * 結果のページ・レコードのページのURLを書き込む（案内メールで使う。申し送り No.56・シートの整理 追記2）。
 * 結果ページ・レコードのページのメニュー「受付ページの登録表をつなぐ」から呼ぶ。
 *   ・受付ページのスプレッドシート pub の「設定」シート（受付ページで、あとから登録した年・テンプレートにも書かれるように）
 *   ・pub の「登録」にある各年の審査のファイルと、テンプレート（pub の「設定」の「テンプレートのURL」）の「基本設定」
 * どれも、行がなければ作り、ほかのURLが入っていれば書き換えない。url が空（ウェブアプリとしてまだ公開していない）なら書かない。
 * open(id) でスプレッドシートを開く（SpreadsheetApp.openById）。結果の文を返す
 */
function publicWriteUrlEverywhere(pub, url, label, help, what, open) {
  if (!url) return what + 'は、まだ書いていません。ウェブアプリとして公開（デプロイ）してから、もう一度このメニューを実行してください。';
  let ps = pub.getSheetByName(PUBLIC_SETTINGS_SHEET);
  if (!ps) {
    ps = pub.insertSheet(PUBLIC_SETTINGS_SHEET);
    ps.getRange(1, 1, 1, 3).setValues([['項目', '値', '説明']]).setFontWeight('bold');
  }
  publicSetBasic_(ps, label, url, what + '（メニューで書かれる。受付ページで登録するときに「基本設定」に書く）');
  const targets = parsePublicRegistry(pub.getSheetByName(PUBLIC_SHEET_REGISTRY).getDataRange().getDisplayValues())
    .map(function (e) { return { name: e.year + ' 年', url: e.url }; });
  const tmpl = publicSheetValue(ps, PUBLIC_TEMPLATE_LABEL);
  if (tmpl) targets.push({ name: 'テンプレート', url: tmpl });
  const lines = targets.map(function (t) {
    try {
      const m = /[-\w]{25,}/.exec(String(t.url || ''));
      if (!m) return t.name + '：URLが読み取れません';
      const bs = open(m[0]).getSheetByName(PUBLIC_SRC_BASIC);
      if (!bs) return t.name + '：「' + PUBLIC_SRC_BASIC + '」シートがありません';
      const msg = publicWriteUrlIfEmpty(bs, label, url, help, what).replace(/^\n/, '');
      return t.name + '：' + (msg || '入っています');
    } catch (err) {
      return t.name + '：書けませんでした（' + (err && err.message || err) + '。「ファイルの場所など」の行は、管理用アカウントだけが書けます）';
    }
  });
  return '「基本設定」の「' + label + '」（' + url + '）\n' + lines.join('\n') +
    (tmpl ? '' : '\n※テンプレートのURLが分かりません。受付ページのメニュー「2. 審査用スプレッドシートを登録する」でテンプレートを登録すると、テンプレートにも書かれます');
}

/**
 * 受付ページ・結果ページ・コンテストレコードのメニューを、そのスプレッドシートの持ち主だけが使えるようにする
 * （シートの整理の追加 3.。管理用アカウント＝持ち主の決まりのため。この3つは別のスクリプトで requireMailAccount_ が使えない）。
 * 持ち主のときは true。違うとき・分からないときは、画面に知らせて false を返す（何もしない）
 */
function publicOwnerOnly_(what) {
  const msg = publicOwnerProblem_(what);
  if (!msg) return true;
  SpreadsheetApp.getUi().alert(msg);
  return false;
}

/** 実行した人がこのスプレッドシートの持ち主なら空、違う・分からないときは知らせる文（画面から呼ぶ所は、この文を返す） */
function publicOwnerProblem_(what) {
  let owner = '', me = '';
  try { const o = SpreadsheetApp.getActiveSpreadsheet().getOwner(); owner = o ? String(o.getEmail() || '') : ''; } catch (err) { owner = ''; }
  try { me = String(Session.getActiveUser().getEmail() || ''); } catch (err) { me = ''; }
  if (owner && me && owner.toLowerCase() === me.toLowerCase()) return '';
  return '「' + what + '」は、このスプレッドシートの持ち主（管理用アカウント' + (owner ? '：' + owner : '') + '）だけが使えます。\n' +
    (me ? '今のアカウントは ' + me + ' です。' : '今のアカウントが分かりませんでした。') + '持ち主のアカウントで開いて、もう一度実行してください。';
}

/**
 * スプレッドシートを作ったときにできる、何も入っていない「シート1」（英語の画面で作ったときは「Sheet1」）を消す
 * （シートの整理の追加 11.。審査のファイルの 91_gas_books.js の bookArrange_ と同じ考え方）。
 * 必要なシートを作ってから呼ぶ（シートが0枚にならないよう、ほかのシートがあるときだけ消す）。何か書いてあれば残す
 */
function publicRemoveBlankSheet1_(ss) {
  ss.getSheets().forEach(function (sh) {
    if (/^(シート|Sheet)1$/.test(sh.getName()) && sh.getLastRow() === 0 && sh.getLastColumn() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
}

// 自動で受け取ったアドレスを使うときの知らせ（申し送り No.133）
const PUBLIC_URL_CHECK_NOTE = 'このアドレスは自動で受け取ったものです。Apps Script の画面の「デプロイ」→「デプロイを管理」に出ているウェブアプリのURLと同じか確かめてください。';

/**
 * このページ（ウェブアプリ）のアドレス（申し送り No.133）。
 * スプレッドシートのメニューから ScriptApp.getService().getUrl() を呼ぶと、実際に表示できるアドレスと違うものが返ることがある
 * （「/macros/s/」と「/exec」の間が違う。Apps Script の V8 で知られている動き。ページを表示しているときではなく、メニューから呼ぶため）。
 * そこで、審査のファイルの「基本設定」に書いてあるそのページのURL（ユーザーが開けることを確かめたもの）を先に使う。
 *   pub：受付ページのスプレッドシート（「登録」の表と「設定」がある）。label：「基本設定」の行の名前（受付ページのURL など）
 *   auto：ScriptApp.getService().getUrl() の値。open(id)：スプレッドシートを開く
 * 「登録」の新しい年から順に「基本設定」を見て、ウェブアプリのURLの形のものがあれば使う。なければテンプレートの「基本設定」。
 * どこにもなければ auto を使う（auto: true。画面に PUBLIC_URL_CHECK_NOTE を出す）。戻り値 {url, auto, from（どこから読んだか）}
 */
function publicPageUrl_(pub, label, auto, open) {
  const ok = function (v) { return /^https:\/\/script\.google\.com\/\S+\/exec$/.test(String(v || '').trim()); };
  const read = function (url) {
    const m = /[-\w]{25,}/.exec(String(url || ''));
    if (!m) return '';
    try {
      const bs = open(m[0]).getSheetByName(PUBLIC_SRC_BASIC);
      return bs ? String(publicSheetValue(bs, label) || '').trim() : '';
    } catch (err) { return ''; }
  };
  try {
    const reg = pub && pub.getSheetByName(PUBLIC_SHEET_REGISTRY);
    const list = reg ? parsePublicRegistry(reg.getDataRange().getDisplayValues()) : [];
    for (let i = 0; i < list.length; i++) {
      const v = read(list[i].url);
      if (ok(v)) return { url: v, auto: false, from: list[i].year + ' 年の「基本設定」の「' + label + '」' };
    }
    const ps = pub && pub.getSheetByName(PUBLIC_SETTINGS_SHEET);
    const v = read(ps ? publicSheetValue(ps, PUBLIC_TEMPLATE_LABEL) : '');
    if (ok(v)) return { url: v, auto: false, from: 'テンプレートの「基本設定」の「' + label + '」' };
  } catch (err) { /* 読めなければ、自動で受け取ったものを使う */ }
  return { url: auto || '', auto: true, from: '' };
}

/**
 * 埋め込み用のHTML（ほかのページに枠で入れる1行。申し送り No.123）。url：ウェブアプリのURL（?page=form などを付けてもよい）
 * 委員がそのままコピーして貼るので、短く、むずかしくない形にする。高さは数字を変えて合わせられる
 */
function publicEmbedTag(url, height) {
  return '<iframe src="' + String(url || '').replace(/"/g, '%22') + '" width="100%" height="' + (height || 1500) + '" style="border:0"></iframe>';
}

/**
 * 「埋め込み用のHTMLを出す」の画面（受付ページ・結果ページ・コンテストレコードで使う）。
 * items：[{name（何のページか）, url}]。行ごとに、コピーして貼る1行と「コピーする」のボタンを出す
 */
function publicEmbedDialogHtml(items, note) {
  const e = publicEscape;
  return '<!DOCTYPE html><html><head><base target="_top"><style>body{font-family:sans-serif;font-size:14px;margin:0 4px;line-height:1.6}' +
    'h3{font-size:15px;margin:14px 0 4px}textarea{width:100%;box-sizing:border-box;font-family:monospace;font-size:13px;height:58px}' +
    'button{margin-top:4px;padding:4px 14px;font-size:14px}.ok{color:#245c24;margin-left:8px}ul{padding-left:20px;margin:6px 0}</style></head><body>' +
    '<p>下の1行をコピーして、委員会のホームページなどに貼ると、このページがその中に出ます（上に出る警告の帯は出ません）。</p>' +
    '<ul><li>Googleサイト：「挿入」→「埋め込む」→「埋め込みコード」に貼る</li>' +
    '<li>ブログ：記事を「HTMLの編集」にして貼る（アメーバブログ・note など、貼れないブログもあります）</li>' +
    '<li>高さ（height="1500" の数字）は、ページに合わせて変えてかまいません</li></ul>' +
    (note ? '<p style="background:#fff8e1;border-left:4px solid #e0b000;padding:6px 10px">' + e(note) + '</p>' : '') +
    items.map(function (x, i) {
      return '<h3>' + e(x.name) + '</h3><textarea id="t' + i + '" readonly onclick="this.select()">' + e(publicEmbedTag(x.url)) + '</textarea>' +
        '<button onclick="cp(' + i + ')">コピーする</button><span class="ok" id="m' + i + '"></span>';
    }).join('') +
    '<script>function cp(i){var t=document.getElementById("t"+i),m=document.getElementById("m"+i);t.focus();t.select();var ok=false;' +
    'try{ok=document.execCommand("copy");}catch(e){ok=false;}' +
    'm.textContent=ok?"コピーしました":"選んだ状態にしました。Ctrl＋C（スマートフォンは長押し）でコピーしてください";}</script></body></html>';
}

/** HTMLの特殊文字を置き換える */
function publicEscape(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/**
 * 「登録」の表（見出しの行を含む2次元の配列）から、年の一覧を作る。新しい年が先。
 * 年が4桁の数字でない行・URLのない行は使わない。同じ年が2行あれば、下の行を使う
 * 戻り値: [{year, num, name, url}]
 */
function parsePublicRegistry(values) {
  const byYear = {};
  (values || []).slice(1).forEach(function (r) {
    const year = String(r[0] == null ? '' : r[0]).trim();
    const url = String(r[3] == null ? '' : r[3]).trim();
    if (!/^\d{4}$/.test(year) || !url) return;
    byYear[year] = { year: year, num: String(r[1] == null ? '' : r[1]).trim().replace(/^第|回$/g, ''),
      name: String(r[2] == null ? '' : r[2]).trim(), url: url };
  });
  return Object.keys(byYear).sort().reverse().map(function (y) { return byYear[y]; });
}

/** 表示する年を選ぶ。year の指定がなければ（または登録にない年なら null）いちばん新しい年 */
function pickPublicYear(list, year) {
  const y = String(year == null ? '' : year).trim();
  if (!y) return list[0] || null;
  return list.filter(function (e) { return e.year === y; })[0] || null;
}

/**
 * 日時の文字を、JSTとしてミリ秒にする。読めなければ null
 * 読める形：2026-06-10 23:59、2026/6/10 23:59:00、2026-06-10 2359、2026年6月10日 23時59分、日付だけ（0:00）。
 * 全角の数字・記号・空白も読む（「基本設定」に手で入れた値のため。受付の jstStringToMinutes が読む形はすべて読む）
 * 後ろの「JST」「、JST」「（JST）」は読み飛ばす（説明の例「2026-06-10 23:59、JST」を、そのまま写したときのため）
 */
function publicJstToMs(s) {
  const t = String(s == null ? '' : s)
    .replace(/[０-９：／－]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
    .replace(/[\s、,，]*[（(]?\s*JST\s*[)）]?\s*$/i, '').replace(/[年月]/g, '-').replace(/日/g, ' ').replace(/時/g, ':').replace(/分/g, '').replace(/\s+/g, ' ').trim();
  const m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ T](\d{1,2}):?(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31 || +(m[4] || 0) > 24 || +(m[5] || 0) > 59) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - 9 * 3600000;
}

/** ミリ秒を JST の「YYYY-MM-DD hh:mm」にする */
function publicMsToJst(ms) {
  const d = new Date(ms + 9 * 3600000);
  const z = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()) + ' ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes());
}

/** 「基本設定」の表（項目・値）を {項目: 値} にする */
function publicBasicMap(values) {
  const o = {};
  (values || []).slice(1).forEach(function (r) { if (r[0]) o[String(r[0]).trim()] = String(r[1] == null ? '' : r[1]).trim(); });
  return o;
}

/** 受付日時を「YYYY-MM-DD hh:mm」にそろえる（秒は出さない） */
function publicMinute(s) {
  const t = String(s == null ? '' : s).trim();
  const m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})[ T]+(\d{1,2}):(\d{2})/.exec(t);
  if (!m) return t;
  const z = function (n) { return (String(n).length < 2 ? '0' : '') + n; };
  return m[1] + '-' + z(+m[2]) + '-' + z(+m[3]) + ' ' + z(+m[4]) + ':' + m[5];
}

/**
 * 受付履歴（見出しの行を含む2次元の配列）から、載せる局を選ぶ。
 * 列は見出しの名前で探す。足りない列があればエラー
 * 戻り値: {stations: [{call, received, category, score}]（呼出符号の順）, lastReceived: 最後にログが届いた受付日時}
 */
function selectPublicStations(values, entries) {
  const head = (values && values[0] || []).map(function (h) { return String(h).trim(); });
  const col = {};
  PUBLIC_INTAKE_COLUMNS.forEach(function (h) {
    col[h] = head.indexOf(h);
    if (col[h] < 0) throw new Error('「' + PUBLIC_SRC_INTAKE + '」シートに「' + h + '」の列がありません');
  });
  const cell = function (r, h) { return String(r[col[h]] == null ? '' : r[col[h]]).trim(); };
  // 「開催部門」の列（受付担当の No.152。開催部門のあるコンテストは、採用を「局と開催部門」ごとに決めるので、同じ局に ◯ が2つ以上付く）
  const secCol = head.indexOf('開催部門');
  const secOf = function (r) { return secCol >= 0 ? String(r[secCol] == null ? '' : r[secCol]).trim() : ''; };
  let last = '';
  const seen = {}, stations = [];
  values.slice(1).forEach(function (r) {
    const received = cell(r, '受付日時');
    if (received && publicMinute(received) > last) last = publicMinute(received);
    const call = cell(r, '呼出符号').toUpperCase();
    if (!call || !/^(◯|○|〇)$/.test(cell(r, '採用'))) return;
    if (PUBLIC_OK_STATUS.indexOf(cell(r, '状態')) < 0) return;
    // 1局1行（開催部門のあるコンテストは、1局・1開催部門で1行。受付局リストを作り直す前の、古い ◯ が残っていたときのため）。
    // 1局が2つ以上の種目に出せるコンテスト（entries が2以上。和歌山など。No.212）は、エントリー（種目）ごとに1行
    const key = call + '|' + secOf(r) + (entries >= 2 ? '|' + cell(r, '種目').toUpperCase() : '');
    if (seen[key]) return;
    seen[key] = true;
    stations.push({ call: call, section: secOf(r), received: publicMinute(received), category: cell(r, '種目'), score: cell(r, '申告総得点') });
  });
  stations.sort(function (a, b) {
    return a.call < b.call ? -1 : a.call > b.call ? 1 : a.section < b.section ? -1 : a.section > b.section ? 1 : a.category < b.category ? -1 : a.category > b.category ? 1 : 0;
  });
  return { stations: stations, lastReceived: last, hasSection: stations.some(function (x) { return x.section; }) };
}

/** 受付局数（同じ局が開催部門ごとに2行以上あっても1局と数える） */
function publicStationCount(stations) {
  const seen = {};
  (stations || []).forEach(function (s) { seen[s.call] = true; });
  return Object.keys(seen).length;
}

/** 申告総得点を表示用にする（数字だけなら3桁ごとにカンマを入れる。ほかは書かれたまま） */
function publicScore(s) {
  const t = String(s == null ? '' : s).trim();
  return /^\d+$/.test(t) ? t.replace(/\B(?=(\d{3})+$)/g, ',') : t;
}

/**
 * ページに出すものをまとめる
 * a: {list（年の一覧）, entry（表示する年）, basic（基本設定の表）, intake（受付履歴の表）, now（ミリ秒）, entries（1局が出せる種目の数。2以上ならエントリーごとの行）}
 * 戻り値: buildPublicPageHtml に渡すもの
 */
function buildPublicData(a) {
  const basic = publicBasicMap(a.basic);
  const sel = selectPublicStations(a.intake, a.entries || 1);
  const deadline = basic['受付締切'] || '';
  const dms = publicJstToMs(deadline);
  if (deadline && dms == null) throw new Error('「基本設定」の「受付締切」が読み取れません：「' + deadline + '」（例：2026-06-10 23:59）');
  const num = a.entry.num || String(basic['開催回'] || '').replace(/^第|回$/g, '');
  const name = a.entry.name || basic['コンテスト名'] || '';
  return {
    years: a.list.map(function (e) { return e.year; }), year: a.entry.year,
    title: ((num ? '第' + num + '回 ' : '') + name).trim(), name: name, // コンテスト名が空でも後ろに空白を残さない（No.182）
    // ページの下に出す主催者。「基本設定」の「主催者」（審査担当が足す。申し送り No.30）。空なら「コンテスト名＋委員会」
    organizer: basic['主催者'] || (name ? name + '委員会' : ''),
    closed: dms != null && a.now > dms, deadline: dms != null ? publicMsToJst(dms) : '',
    // 「メールでの受付」（受付担当の INTAKE_MAIL_USE_LABEL）：「使わない」「しない」なら false。空・行がないときは使う
    mailUse: !/^(使わない|しない)$/.test(String(basic['メールでの受付'] || '').trim()),
    lastReceived: sel.lastReceived, stations: sel.stations, hasSection: !!sel.hasSection
  };
}

/** ページのタイトル（ブラウザのタブに出る） */
function publicPageTitle(d) {
  return (d && d.title ? d.title + ' ' : '') + '受付局リスト';
}

/**
 * ページのHTML（<body> の中身と <style>）を作る
 * d: buildPublicData の戻り値。baseUrl: 受付ページのURL（年のリンクに使う）
 */
function buildPublicPageHtml(d, baseUrl) {
  const e = publicEscape;
  const H = [publicStyle_()]; // ほかの年へのリンクは出さない（いちばん新しい年だけを出す。シートの整理の追加 16.）
  H.push('<h1>' + e(publicPageTitle(d)) + '</h1>');
  H.push('<div class="meta"><span class="state' + (d.closed ? ' end">受付終了' : '">受付中') + '</span>' +
    (d.deadline ? '　受付締切：' + e(d.deadline) : '') + '</div>');
  H.push('<div class="meta">最終更新：' + (d.lastReceived ? e(d.lastReceived) : '（まだ受付がありません）') +
    '　／　受付局数：' + publicStationCount(d.stations) + ' 局' + (publicStationCount(d.stations) !== d.stations.length ? '（のべ ' + d.stations.length + ' 件）' : '') + '</div>');
  if (d.logPublic) H.push('<div class="note">' + publicEscape(PUBLIC_LOG_NOTICE) + '</div>'); // 交信ログの公開（No.187）
  H.push('<div class="note">' + (d.notReady ? publicEscape(PUBLIC_NOT_READY) : d.closed ? PUBLIC_NOTE_CLOSED : d.mailUse === false ? PUBLIC_NOTE_OPEN_NO_MAIL : PUBLIC_NOTE_OPEN) + '</div>');
  // 電子ログのアップロードとログ入力フォームへの切り替え（受付期間中だけ。formReady はフォームが使えるときに 61_gas_public_page.js が入れる）。
  // ページは移らずに、同じページの中の見える中身を入れ替える（buildPublicTabsHtml。申し送り No.129）
  if (publicShowForms(d)) {
    // 電文の形（JA0-OSO。d.noUpload）は、ログ入力フォームだけ（1交信ずつ入れるか、Excel を添付。No.348）
    if (!d.noUpload) H.push('<div class="form-link"><a class="tablink" data-tab="upload" role="button" tabindex="0">電子ログのファイルを提出する</a>' +
      '<span class="hint">（パソコンでロギングした方）</span></div>');
    H.push('<div class="form-link"><a class="tablink" data-tab="form" role="button" tabindex="0">ログを入力して提出する</a>' +
      '<span class="hint">' + (d.noUpload ? '（このコンテストのログは、ここから出します）' : '（紙でロギングした方）') + '</span></div>');
  }
  if (!d.stations.length) {
    H.push('<p>受け付けた局は、まだありません。</p>');
  } else {
    // 開催部門のあるコンテスト（新潟など）は、呼出符号の右に「部門」（同じ局が開催部門ごとの行に出る。申し送り No.148 の 2b・No.152）
    const sh = d.hasSection ? '<th>部門</th>' : '';
    H.push('<table><thead><tr>' + (d.closed ? '<th>呼出符号</th>' + sh + '<th>種目</th><th class="n">Rawスコア</th>'
      : '<th>呼出符号</th>' + sh + '<th>受付日時</th><th>種目</th>') + '</tr></thead><tbody>');
    d.stations.forEach(function (s) {
      H.push('<tr><td>' + e(s.call) + '</td>' + (d.hasSection ? '<td>' + e(s.section) + '</td>' : '') + (d.closed
        ? '<td>' + e(s.category) + '</td><td class="n">' + e(publicScore(s.score)) + '</td>'
        : '<td>' + e(s.received) + '</td><td>' + e(s.category) + '</td>') + '</tr>');
    });
    H.push('</tbody></table>');
  }
  if (d.organizer) H.push('<div class="foot">' + e(d.organizer) + '</div>');
  return '<div class="page">' + H.join('\n') + '</div>';
}

/** ログ入力フォーム・アップロードのボタンを出すか（受付締切の前で、フォームが使えるとき。締め切りの後などは出さない） */
function publicShowForms(d) {
  return !!(d && d.formReady && !d.closed && !d.notReady);
}

/**
 * 受付ページ（1つのページ）。受付局リスト・ログ入力フォーム・電子ログのファイルの提出を、上のボタン（タブ）で切り替える。
 * ページは移らずに、見える中身を入れ替える（埋め込んだ枠の外に出ない・警告の帯が出ない。申し送り No.129）
 * a: {list（受付局リストのページ。buildPublicPageHtml）, form（ログ入力フォームのページ）, upload（アップロードのページ）,
 *     showForms（フォーム・アップロードのボタンを出すか）, initial（はじめに見せるもの：'list'・'form'・'upload'）}
 * showForms が false でも、initial に選んだもの（?page=form などで開いたとき）のボタンは出す（委員が締め切りの後に紙ログを入れるため）
 */
function buildPublicTabsHtml(a) {
  const initial = a.initial === 'form' || a.initial === 'upload' ? a.initial : 'list';
  // 電文の形（JA0-OSO。a.noUpload）は「電子ログのファイルを提出する」を出さない（No.348）
  const tabs = [['list', '受付局リスト', a.list], ['form', 'ログを入力して提出する', a.form]].concat(a.noUpload ? [] : [['upload', '電子ログのファイルを提出する', a.upload]]);
  const shown = function (k) { return k === 'list' || k === initial || a.showForms; };
  return publicStyle_() + publicTabsStyle_() +
    '<div class="tabs" role="tablist">' + tabs.map(function (t) {
      return '<button type="button" role="tab" data-tab="' + t[0] + '"' + (t[0] === initial ? ' class="on"' : '') + (shown(t[0]) ? '' : ' hidden') + '>' +
        publicEscape(t[1]) + '</button>';
    }).join('') + '</div>' +
    tabs.map(function (t) { return '<div class="tabp" id="tab-' + t[0] + '"' + (t[0] === initial ? '' : ' hidden') + '>' + t[2] + '</div>'; }).join('') +
    '<script>(' + publicTabsClient_.toString() + ')(' + JSON.stringify(initial) + ');</script>';
}

/** タブの切り替え（ブラウザで動く）。data-tab を持つもの（上のボタン・中身の中のリンク）を押すと、その中身を見せる */
function publicTabsClient_(initial) {
  function show(t) {
    ['list', 'form', 'upload'].forEach(function (x) {
      var p = document.getElementById('tab-' + x), b = document.querySelector('.tabs [data-tab="' + x + '"]');
      if (p) p.hidden = x !== t;
      if (b) { if (x === t) { b.className = 'on'; b.hidden = false; } else b.className = ''; }
    });
  }
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-tab]') : null;
    if (!el) return;
    ev.preventDefault();
    show(el.getAttribute('data-tab'));
    window.scrollTo(0, 0);
  });
  document.addEventListener('keydown', function (ev) { // リンクの形のものも、Enter で押せるように
    if (ev.key === 'Enter' && ev.target && ev.target.getAttribute && ev.target.getAttribute('data-tab') && ev.target.tagName === 'A') ev.target.click();
  });
  show(initial);
}

function publicTabsStyle_() {
  return '<style>' +
    '.tabs{display:flex;flex-wrap:wrap;gap:4px;max-width:1100px;margin:8px auto 0;padding:0 16px;box-sizing:border-box;border-bottom:2px solid #1d4f91}' +
    '.tabs button{flex:0 1 auto;padding:8px 14px;font-size:14px;border:1px solid #c5d3e8;border-bottom:0;border-radius:6px 6px 0 0;background:#f4f7fb;color:#1d4f91;cursor:pointer;margin:0}' +
    '.tabs button.on{background:#1d4f91;color:#fff;font-weight:bold;border-color:#1d4f91}' +
    '.tabs button[hidden],.tabp[hidden]{display:none}' +
    '@media (max-width:600px){.tabs{padding:0 8px}.tabs button{flex:1 1 30%;padding:8px 4px;font-size:13px}}' +
    '</style>';
}

/** 表示できないときのページ（くわしい理由は出さない）。heading：ページの見出し（空なら「受付局リスト」） */
function buildPublicErrorHtml(message, years, year, baseUrl, heading) {
  return '<div class="page">' + publicStyle_() + publicYearLinks_(years || [], year, baseUrl) +
    '<h1>' + publicEscape(heading || '受付局リスト') + '</h1><p>' + publicEscape(message) + '</p></div>';
}

/**
 * ページの上の、年のリンク（結果のページで使う）。見出しは「年ごとの記録」、今見ている年は太字でリンクにしない（シートの整理の追加 16.）。
 * リンクはページを移らずに、同じページの中でその年の結果に入れ替える（data-year。結果ページの resultYearClient_。2026-10-28 から。
 * 埋め込んだ枠の外に出ない・警告の帯が出ない）。受付ページは、ほかの年へのリンクを出さない
 */
function publicYearLinks_(years, year, baseUrl) {
  if (!years.length) return '';
  return '<div class="years">年ごとの記録：' + years.map(function (y) {
    if (y === year) return '<b>' + publicEscape(y) + '</b>';
    return '<a class="yearlink" data-year="' + publicEscape(y) + '" role="button" tabindex="0">' + publicEscape(y) + '</a>';
  }).join('') + '</div>';
}

function publicStyle_() {
  return '<style>' +
    'body{margin:0;background:#fff;color:#222;font-family:sans-serif}' +
    // パソコンの幅では広く使う（埋め込んだ枠は横幅100%のため。申し送り No.129）。スマートフォンでは画面の幅に合わせる
    '.page{max-width:1100px;margin:0 auto;padding:12px 16px 24px;box-sizing:border-box}' +
    '.years{font-size:14px;margin-bottom:8px}.years a{color:#1d4f91;margin-right:12px;text-decoration:underline;cursor:pointer}.years b{margin-right:12px}' +
    'h1{font-size:20px;margin:6px 0;line-height:1.4}' +
    '.meta{font-size:14px;color:#555;margin:4px 0}' +
    '.state{display:inline-block;font-size:13px;padding:2px 8px;border-radius:10px;background:#e3f1e3;color:#245c24}' +
    '.state.end{background:#f3e7d6;color:#7a4a10}' +
    '.note{font-size:13px;background:#f8f8f8;border-left:4px solid #bbb;padding:6px 10px;margin:10px 0;line-height:1.6}' +
    'table{border-collapse:collapse;width:100%;font-size:15px}' +
    'th,td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left;white-space:nowrap}' +
    'th{background:#f2f5f9}.n{text-align:right}' +
    '.foot{font-size:12px;color:#666;margin-top:12px}' +
    '.form-link{margin:10px 0;font-size:15px}.form-link a{color:#1d4f91;font-weight:bold}.form-link .hint{font-size:12px;color:#666;margin-left:6px}' +
    'a.tablink{color:#1d4f91;text-decoration:underline;cursor:pointer}' +
    '</style>';
}
// ===== 70_result_page.js =====
/**
 * 結果のページの中身（GASとNodeの両方で動く部分。Web担当。申し送り No.48）
 *
 * 審査用スプレッドシートの「確定結果」シート（審査担当がメニュー「審査結果を確定する」で作る）を読んで、結果のページに出す。
 * 結果のページは、受付ページとは別のスクリプト・別のURL（71_gas_result_page.js。2026-10-21 ユーザーが決めた）。
 * 「確定結果」シートの形（受け渡しの決まり。docs/指示書_結果の公開ページ.md の「2.」）
 *   1行目：「確定日時」と、その日時（JST、yyyy-MM-dd HH:mm）。空なら確定していない（「審査中です」と出す）
 *   2行目から：A列「行の種類」（見出し・列名・局・クラブ など）、B列「表彰の種類」（空・順位・賞）、C列「賞の名前」、
 *              D列から「審査結果」の表と同じ列
 * 出さない列は、列名で決める（PUBLIC_RESULT_HIDDEN）。表彰は文字で出さず、行の色付けと色の見方の注釈だけにする。
 */

const PUBLIC_SRC_RESULT = '確定結果';
// 出さない列（列名がこれと同じか、これに「（」が続くもの。例：「参加局（審査後総得点）」「NIL（参考）」）
// 差・無得点の交信・NIL・種目、登録クラブ対抗の参加局数は、2026-10-21 ユーザーの希望で出さないことにした
const PUBLIC_RESULT_HIDDEN = ['要確認', '参加局', '参加局数', '表彰', '差', '無得点の交信', 'NIL', '種目'];
// 見出しにこの語がある表だけで出さない列（電信部門の申告総得点は、電信だけの得点ではないため。2026-10-21 ユーザーの希望）
const PUBLIC_RESULT_HIDDEN_IN = [{ title: '電信部門', columns: ['申告総得点'] }];
const PUBLIC_RESULT_COLORS = { rank: '#fff2cc', prize: '#d9ead3' }; // 順位による表彰・名前の付いた賞の行の色
// 「■ チェックログ」の表（申し送り No.130・No.131）：審査担当が右の端に足した2列の名前
const PUBLIC_CHECKLOG_CHANGE_COL = '局の一覧の種目の変更';
const PUBLIC_CHECKLOG_REASON_COL = '公開する理由';

// 交信ログの公開（指示書_交信ログの公開 の 6.1。申し送り No.187）。審査担当が確定のときに作る「公開ログ」シート（No.186・No.190）を読む
const PUBLIC_LOG_SHEET = '公開ログ';
// 出す列（「公開ログ」の見出しの名前）。審査の印と得点は「審査の印も公開」のときだけ（「交信だけ公開」ではサーバーからも送らない）
const PUBLIC_LOG_QSO_COLS = ['日時', 'バンド', 'モード', '相手局', '送ったRST', '送ったナンバー', '受けたRST', '受けたナンバー'];
const PUBLIC_LOG_MARK_COLS = ['審査の印', '得点'];
// SWL の局の交信ログの列（No.219）：[見せる名前, 「公開ログ」シートの列]。送信局＝相手局の列、相手局＝SWLの相手局の列、RST・ナンバー＝受けた方
const PUBLIC_LOG_SWL_COLS = [['日時', '日時'], ['バンド', 'バンド'], ['モード', 'モード'], ['送信局', '相手局'], ['相手局', 'SWLの相手局'],
  ['RST', '受けたRST'], ['送信局のナンバー', '受けたナンバー']];
// 参加者に見せるときの列の名前（「公開ログ」の列「審査の印」は、結果ページでは「減点理由」と出す。2026-11-18 ユーザーが決めた）
const PUBLIC_LOG_COL_LABELS = { '審査の印': '減点理由' };
// 審査の印の説明（印の頭の言葉で探す。審査担当の 30_lcr.js の PUBLIC_LOG_MARKS と同じ言葉）
const PUBLIC_LOG_MARK_HELP = [
  ['重複', '同じ局との2回目からの交信です（得点になりません）'],
  ['呼出符号の誤り', '相手局の呼出符号の書き違いです（正しい呼出符号を「正：」の後ろに出しています。得点になりません）'],
  ['無効な呼出符号', '呼出符号として正しくない、またはこのコンテストの相手にならない局です（得点になりません）'],
  ['ナンバーの誤り', '受けたナンバーが、相手局の送ったナンバーと合わないか、ないナンバーです（得点になりません）'],
  ['バンドの記載の誤り', '相手局のログとバンドが合いません（得点になりません）'],
  ['参加種目外', '参加種目の対象でないバンドやモードの交信です（得点になりません）'],
  ['対象外のバンド', 'このコンテストの対象でないバンドの交信です（得点になりません）'],
  ['時間外', '開催期間の外の交信です（得点になりません）'],
  ['10分間ルール違反', '10分間ルールに合わない交信です（得点になりません）'],
  ['相手局のログになし', '相手局のログに、この交信が見つかりません（得点にはなります）'],
  ['チェックログ', 'チェックログの局の交信です（順位には入りません）'],
  ['確かめられない受信', '送信局・相手局のログで確かめられない受信です（得点になりません）']
];

/**
 * 「公開ログ」シートの中身（2次元の配列。1行目は見出し）から、その局（呼出符号と開催部門）の交信を取り出す。列は見出しの名前で探す。
 * withMarks が false なら、審査の印と得点は取り出さない（「交信だけ公開」。サーバーから送らない）。
 * category を渡し、シートに「種目」の列があれば、その種目の行だけ（1局が2つの種目に出るコンテスト。審査担当の No.214。No.212）。
 * 戻り値 {head:[列名], rows:[[…]]}。シートの形が違う（列がない）ときは null
 */
function publicLogRows(values, call, section, withMarks, category) {
  const head = ((values || [])[0] || []).map(function (h) { return String(h == null ? '' : h).trim(); });
  const cols = PUBLIC_LOG_QSO_COLS.concat(withMarks ? PUBLIC_LOG_MARK_COLS : []);
  const ci = head.indexOf('呼出符号'), si = head.indexOf('開催部門'), ki = head.indexOf('種目'), pi = head.indexOf('SWLの相手局');
  const t = function (v) { return String(v == null ? '' : v).trim(); };
  const mine = (values || []).slice(1).filter(function (r) {
    return t(r[ci]) === String(call || '').trim() && (si < 0 ? '' : t(r[si])) === String(section || '').trim() &&
      (!category || ki < 0 || t(r[ki]) === String(category).trim());
  });
  // SWL の局（どの行にも「SWLの相手局」がある）は、SWL の列の並びで出す（No.219）
  const swl = pi >= 0 && mine.length > 0 && mine.every(function (r) { return t(r[pi]); });
  const show = swl ? PUBLIC_LOG_SWL_COLS.map(function (x) { return x[0]; }).concat(withMarks ? PUBLIC_LOG_MARK_COLS : []) : cols;
  const src = swl ? PUBLIC_LOG_SWL_COLS.map(function (x) { return x[1]; }).concat(withMarks ? PUBLIC_LOG_MARK_COLS : []) : cols;
  const idx = src.map(function (c) { return head.indexOf(c); });
  if (ci < 0 || idx.some(function (i) { return i < 0; })) return null;
  return { head: show, rows: mine.map(function (r) { return idx.map(function (i) { return t(r[i]); }); }), swl: swl };
}

/**
 * 「公開ログ」シートで、交信ログのある局の一覧（{'呼出符号|開催部門': true}。「種目」の列があれば {'呼出符号|開催部門|種目': true} も）。
 * シートの形が違う・行がなければ null（リンクを付けない）
 */
function publicLogKeys(values) {
  const head = ((values || [])[0] || []).map(function (h) { return String(h == null ? '' : h).trim(); });
  const ci = head.indexOf('呼出符号'), si = head.indexOf('開催部門'), ki = head.indexOf('種目');
  if (ci < 0 || (values || []).length < 2) return null;
  const keys = {};
  values.slice(1).forEach(function (r) {
    const c = String(r[ci] == null ? '' : r[ci]).trim();
    if (!c) return;
    const k = c + '|' + (si < 0 ? '' : String(r[si] == null ? '' : r[si]).trim());
    keys[k] = true;
    if (ki >= 0 && String(r[ki] == null ? '' : r[ki]).trim()) keys[k + '|' + String(r[ki]).trim()] = true;
  });
  return keys;
}

/**
 * 1局の交信ログ（結果のページの中で、結果の表のかわりに出す）。d: {title（コンテスト）, year, call, section, category（種目。エントリーごとのとき）, log（publicLogRows）, withMarks}
 * 上に呼出符号・開催部門・交信数、下に交信の表。審査の印も公開なら、表に出てくる印の説明を表の下に出す
 */
function buildPublicLogHtml(d) {
  const e = publicEscape;
  const H = ['<div class="page logview">', '<p><button type="button" class="logback" data-logback="1">← 結果に戻る</button></p>'];
  H.push('<h1>' + e(d.call) + (d.log.swl ? ' の受信ログ' : ' の交信ログ') + '</h1>');
  H.push('<div class="meta">' + e(publicResultTitle(d.title)) + (d.section ? '　' + e(d.section) : '') + (d.category ? '　種目：' + e(d.category) : '') +
    (d.log.swl ? '　受信数：' : '　交信数：') + d.log.rows.length + '</div>');
  if (!d.log.rows.length) {
    H.push('<p class="none">交信の行がありません。</p>');
  } else {
    H.push('<div class="scroll"><table><thead><tr>' + d.log.head.map(function (h) { return '<th>' + e(PUBLIC_LOG_COL_LABELS[h] || h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      d.log.rows.map(function (r) {
        const bad = d.withMarks && r[d.log.head.indexOf('審査の印')] && r[d.log.head.indexOf('審査の印')] !== '相手局のログになし';
        return '<tr' + (bad ? ' class="logbad"' : '') + '>' + r.map(function (c) { return '<td>' + e(c) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>');
    if (d.withMarks) {
      const mi = d.log.head.indexOf('審査の印');
      const used = PUBLIC_LOG_MARK_HELP.filter(function (m) { return d.log.rows.some(function (r) { return String(r[mi]).indexOf(m[0]) === 0; }); });
      H.push('<div class="loghelp"><b>' + e(PUBLIC_LOG_COL_LABELS['審査の印']) + '</b>：空なら得点になった交信です。' + (used.length ? '<ul>' + used.map(function (m) {
        return '<li><b>' + e(m[0]) + '</b>：' + e(m[1]) + '</li>';
      }).join('') + '</ul>' : '') + '</div>');
    }
  }
  H.push('<p><button type="button" class="logback" data-logback="1">← 結果に戻る</button></p></div>');
  return publicStyle_() + publicResultStyle_() + H.join('\n');
}

/** 「確定結果」の1行目から確定日時を読む（確定していなければ空） */
function publicResultConfirmedAt(values) {
  const r = (values || [])[0] || [];
  return String(r[0] || '').trim() === '確定日時' ? String(r[1] == null ? '' : r[1]).trim() : '';
}

/** 出さない列か（title：その表の見出し） */
function publicResultHidden(name, title) {
  const n = String(name || '').trim();
  const match = function (h) { return n === h || n.indexOf(h + '（') === 0 || n.indexOf(h + '(') === 0; };
  if (PUBLIC_RESULT_HIDDEN.some(match)) return true;
  return PUBLIC_RESULT_HIDDEN_IN.some(function (x) { return String(title || '').indexOf(x.title) >= 0 && x.columns.some(match); });
}

/**
 * 「確定結果」シート（2次元の配列）を、表のまとまりに分ける
 * 戻り値: {confirmedAt, sections:[{title, head:[列名], rows:[{cells:[…], award:'rank'|'prize'|'', note:文}]}], prizeNames:[賞の名前]}
 *   head・cells は、出す列だけ。note は「参加なし」のような1つだけの文の行
 * 「■ チェックログ」の表は、局の一覧の「種目の変更」が CHECKLOG の局（委員会がチェックログにした局）だけを、
 * 「番号・呼出符号・理由」（理由は局の一覧の「公開する理由」の文だけ。空なら空）で出す（申し送り No.130。2026-10-28 ユーザーが決めた）。
 * サマリーに「チェックログ」と書いた局・一部チェックログの局は出さない。番号は出した局で1から付け直し、見出しの局数も出した数にする
 * 開催部門のあるコンテスト（新潟など）：確定結果の、中に表のない見出しの行（「■ 7MHz部門」）を開催部門の区切りにして、
 * groups:[{name（開催部門名）, sections:[…]}] も返す（申し送り No.148 の 2b・No.151）。最後の登録クラブ対抗と「開催部門の分からない局」は、
 * 開催部門をまたぐ表としてまとめ、最後の group にする（common: true）。開催部門のないコンテストは groups を返さない（今までどおり）
 */
function parsePublicResult(values) {
  const out = { confirmedAt: publicResultConfirmedAt(values), sections: [], prizeNames: [] };
  if (!out.confirmedAt) return out;
  let sec = null, cols = null;
  const text = function (v) { return String(v == null ? '' : v).trim(); };
  const newSection = function (title) { sec = { title: title, head: [], rows: [] }; cols = null; out.sections.push(sec); return sec; };
  let ck = null; // 「■ チェックログ」の表の列の場所（{no, call, change, reason}）
  (values || []).slice(1).forEach(function (r) {
    const kind = text(r[0]), award = text(r[1]), prize = text(r[2]);
    const cells = (r || []).slice(3).map(text);
    const filled = cells.filter(function (c) { return c !== ''; });
    if (kind === '見出し') { newSection(filled[0] || ''); ck = null; sec.checklog = /^■\s*チェックログ/.test(filled[0] || ''); return; }
    if (!filled.length) return; // 空の行
    if (!sec) newSection('');
    if (kind === '列名' && sec.checklog) {
      ck = { no: cells.indexOf('番号'), call: cells.indexOf('呼出符号'), change: cells.indexOf(PUBLIC_CHECKLOG_CHANGE_COL),
        reason: cells.indexOf(PUBLIC_CHECKLOG_REASON_COL), old: cells.indexOf('チェックログとした理由'), cat: cells.indexOf('申告の種目') };
      sec.head = ['番号', '呼出符号', '理由'];
      cols = [];
      return;
    }
    if (ck && (kind === '局' || kind === 'クラブ')) {
      let reason = null;
      // 参加の条件を満たさずチェックログにした局（H7。No.279）も、委員会の判断と同じに出す（審査担当が「参加の条件」と書く。申し送り No.286）
      if (ck.change >= 0) { if (cells[ck.change] === 'CHECKLOG' || cells[ck.change] === '参加の条件') reason = ck.reason >= 0 ? cells[ck.reason] || '' : ''; }
      else if (ck.old >= 0 && /^委員会の判断/.test(cells[ck.old] || '')) {
        // 2列を足す前（2026-10-28 より前）に確定した結果：「委員会の判断：（公開する理由）」から理由の文を取り出す
        reason = String(cells[ck.old]).replace(/^委員会の判断[：:]?/, '').trim();
      }
      if (reason == null) return; // 委員会がチェックログにした局でなければ出さない
      sec.rows.push({ cells: [String(sec.rows.filter(function (x) { return !x.note; }).length + 1), ck.call >= 0 ? cells[ck.call] : '', reason], award: '', note: '',
        category: ck.cat >= 0 ? cells[ck.cat] : '' });
      return;
    }
    if (kind === '列名') {
      cols = [];
      // 順位を付けないコンテスト（QSO パーティー。L1・L2。No.341）の参加局の一覧：列名が「番号」で始まり「順位」がない。
      // 「表彰」の列は当たった賞の名前（「電子参加証、10局賞」）なので「賞」として出す。意見欄の希望（ステッカーなど）は出さない。行に色は付けない
      sec.unranked = cells[0] === '番号' && cells.indexOf('順位') < 0 && cells.indexOf('交信局数') >= 0;
      if (sec.unranked) out.unranked = true;
      cells.forEach(function (c, i) {
        if (c === '' || c === '意見欄の希望') return;
        if ((sec.unranked && c === '表彰') || !publicResultHidden(c, sec.title)) cols.push(i);
      });
      sec.head = cols.map(function (i) { return sec.unranked && cells[i] === '表彰' ? '賞' : cells[i]; });
      sec.catCol = cells.indexOf('種目'); // 出さない列だが、行の種目（交信ログのリンクに使う。1局が2つの種目に出るとき。No.212）として覚える
      return;
    }
    const row = { cells: [], award: sec.unranked ? '' : award === '順位' ? 'rank' : award === '賞' ? 'prize' : '', note: '' };
    if (!cols || (filled.length === 1 && kind !== '局' && kind !== 'クラブ')) row.note = filled.join(' ');
    else row.cells = cols.map(function (i) { return cells[i] == null ? '' : cells[i]; });
    if (sec.catCol >= 0 && !row.note) row.category = cells[sec.catCol] || '';
    if (row.award === 'prize' && prize && out.prizeNames.indexOf(prize) < 0) out.prizeNames.push(prize);
    sec.rows.push(row);
  });
  out.sections.forEach(function (s) {
    if (!s.checklog) return;
    const n = s.rows.filter(function (x) { return !x.note; }).length;
    s.title = s.title.replace(/（\d+局）\s*$/, '（' + n + '局）');
    if (!n) { s.head = []; s.rows = [{ cells: [], award: '', note: 'なし' }]; }
    delete s.checklog;
  });
  publicResultGroups_(out);
  return out;
}

/** 開催部門ごとのまとまりを作る（parsePublicResult から呼ぶ）。中に表のない見出し（列名の行も、ほかの行もない）を開催部門の区切りにする */
function publicResultGroups_(out) {
  const isDivider = function (s) { return s.title && !s.head.length && !s.rows.length; };
  if (!out.sections.some(isDivider)) return;
  const isCommon = function (s) {
    return s.head.indexOf('登録番号') >= 0 || /（\d+クラブ/.test(s.title) || /^■\s*開催部門の分からない局/.test(s.title);
  };
  const groups = [];
  let g = null, common = null;
  out.sections.forEach(function (s) {
    if (isDivider(s)) { if (!common) { g = { name: s.title.replace(/^■\s*/, ''), sections: [] }; groups.push(g); } return; }
    if (common || isCommon(s)) { // 登録クラブ対抗から後は、開催部門をまたぐ表
      if (!common) common = { name: '', sections: [], common: true };
      common.sections.push(s);
      return;
    }
    if (!g) { g = { name: '', sections: [] }; groups.push(g); }
    g.sections.push(s);
  });
  if (common) {
    const club = common.sections.some(function (s) { return !/^■\s*開催部門の分からない局/.test(s.title); });
    const unknown = common.sections.some(function (s) { return /^■\s*開催部門の分からない局/.test(s.title); });
    common.name = club ? '登録クラブ対抗' + (unknown ? 'ほか' : '') : '開催部門の分からない局';
    groups.push(common);
  }
  out.sections = out.sections.filter(function (s) { return !isDivider(s); });
  out.groups = groups;
}

/** 結果のページのタイトル（「審査結果」ではなく「結果」。2026-10-21 ユーザーの希望） */
function publicResultTitle(title) {
  return (title ? title + ' ' : '') + '結果';
}

/**
 * 結果のページ（<body> の中身）を作る
 * d: {years, year, title, result（parsePublicResult の戻り値）, organizer, logKeys（交信ログのある局。publicLogKeys。null ならリンクを付けない）}。baseUrl: 結果のページのURL（年のリンクに使う）
 */
/** 規約から、結果の表の出し方（buildPublicResultHtml の d に足す。No.308） */
function publicResultShowOptions(cfg) {
  if (!cfg) return {};
  const cc = cfg.clubCompetition;
  // 電文の形（JA0-OSO）は「総得点の計算」が得点の合計でも、交信した日数をマルチとして掛けるので「マルチ」の列を出す（No.348）
  return { noMulti: typeof settingsNoMulti === 'function' && settingsNoMulti(cfg) && cfg.judgeType !== 'message',
    coefficients: (cfg.coefficients || []).map(function (c) { return c.name + ' ×' + c.factor; }),
    clubRankPoints: !!(cc && cc.scoreBy === 'rankPoints'),
    message: cfg.judgeType === 'message', // 電文の形（JA0-OSO。P7。No.348）：順位・コールサイン・有効QSO数・マルチ・総得点
    // 全部と交信したら掛ける数（奈良 2m SSB の B マルチ。K1。No.335）：['奈良県の市の全部と交信 ×2', …]
    allWorked: (cfg.allWorkedFactors || []).map(function (x) {
      return (typeof prefDisplayName === 'function' ? prefDisplayName(x.pref) : x.pref) + 'の' + x.kind + 'の全部と交信 ×' + x.factor; }) };
}

/**
 * 全部と交信したら掛ける数（K1。No.335）を、確定結果の行の「得点」「マルチ」「総得点」から出す（総得点 ÷（得点×マルチ））。
 * 割り切れない・数でないときは ''。1 なら '-'
 */
function publicResultAllWorkedCell(head, cells) {
  const num = function (h) { const j = head.indexOf(h); return j < 0 ? NaN : Number(String(cells[j] == null ? '' : cells[j]).replace(/,/g, '')); };
  const p = num('得点'), m = num('マルチ'), t = num('総得点');
  if (!(p > 0 && m > 0) || !isFinite(t) || String(cells[head.indexOf('総得点')]) === '') return '';
  const f = t / (p * m);
  if (f !== Math.round(f) || f < 1) return '';
  return f === 1 ? '-' : '×' + f;
}

function buildPublicResultHtml(d, baseUrl) {
  const e = publicEscape, res = d.result;
  const H = [publicStyle_() + publicResultStyle_()];
  H.push(publicYearLinks_(d.years, d.year, baseUrl));
  H.push('<h1>' + e(publicResultTitle(d.title)) + '</h1>');
  if (!res.confirmedAt) {
    H.push('<div class="note">審査中です。結果が決まったら、このページでお知らせします。</div>');
  } else {
    H.push('<div class="meta">確定日時：' + e(res.confirmedAt) + '</div>');
    // 順位を付けないコンテスト（QSO パーティー。No.341）：色の見方の代わりに、順位がないことと「賞」の列の説明
    const colored = res.sections.some(function (s) { return !s.unranked && s.head.indexOf('順位') >= 0; }) || res.prizeNames.length;
    if (res.unranked) H.push('<div class="legend">' + (colored ? '「番号」の表は' : 'このコンテストは') + '順位を付けません。参加局の一覧と、「賞」の列に当たった賞を出しています。</div>');
    if (!res.unranked || colored) H.push('<div class="legend"><span class="sw" style="background:' + PUBLIC_RESULT_COLORS.rank + '"></span>色の行：入賞' +
      (res.prizeNames.length ? '　<span class="sw" style="background:' + PUBLIC_RESULT_COLORS.prize + '"></span>色の行：' + e(res.prizeNames.join('・')) : '') + '</div>');
    // 係数を掛けるコンテスト（京都・フィールドデー。J5）・順位の点のクラブ対抗（大都市・ふるさと。J15）の説明（No.308）
    if (d.coefficients && d.coefficients.length) H.push('<div class="legend">総得点は、局ごとの係数（' + e(d.coefficients.join('・')) + '）を掛けたあとの点です。</div>');
    if (d.allWorked && d.allWorked.length) H.push('<div class="legend">総得点は、' + e(d.allWorked.join('、')) + ' を掛けたあとの点です（どちらも満たせば両方を掛けます）。' +
      '「全部と交信」の列が、その局に掛けた数です。</div>'); // K1（奈良 2m SSB。No.335）
    if (d.clubRankPoints) H.push('<div class="legend">クラブ対抗の「順位の点の合計」は、参加局の種目ごとの順位で付けた点（規約の順位の点）の合計です。</div>');
    const idOf = function (s) { return 'r' + res.sections.indexOf(s); }; // 目次のリンクの行き先（ページ全体で1つずつ）
    const toc = function (list) {
      if (list.filter(function (s) { return s.title; }).length < 2) return '';
      return '<details class="toc"><summary>目次</summary><ul>' + list.map(function (s) {
        return s.title ? '<li><a href="#' + idOf(s) + '">' + e(s.title) + '</a></li>' : '';
      }).join('') + '</ul></details>';
    };
    // 交信ログの公開（「公開しない」でなく、「公開ログ」シートにその局の行があるとき）：呼出符号をリンクにする（No.187）
    // 「公開ログ」に種目の列があり、その行の種目の交信があれば、種目で分けたリンクにする（1局が2つの種目に出るコンテスト。No.212）
    const logCell = function (s, r, c, j, section) {
      const k = c + '|' + (section || '');
      if (!d.logKeys || s.head[j] !== '呼出符号' || !d.logKeys[k]) return '<td>' + e(c) + '</td>';
      const cat = r.category && d.logKeys[k + '|' + r.category] ? r.category : '';
      return '<td><a class="loglink" role="button" tabindex="0" data-logyear="' + e(d.year) + '" data-logcall="' + e(c) + '" data-logsec="' + e(section || '') + '"' +
        (cat ? ' data-logcat="' + e(cat) + '"' : '') + '>' + e(c) + '</a></td>';
    };
    // マルチのないコンテスト（JLRS。総得点＝得点の和。J13）は「マルチ」の列を出さない。順位の点のクラブ対抗（J15）は「総得点」を「順位の点の合計」と出す（No.308）
    const shown = function (s) {
      const club = s.head.indexOf('登録番号') >= 0;
      // 電文の形（JA0-OSO。No.348）の順位の表は「順位・コールサイン・有効QSO数・マルチ・総得点」（得点・最終交信・申告総得点は出さない）
      const oso = d.message && !club && s.head.indexOf('順位') >= 0;
      const keep = s.head.map(function (h) { return !(d.noMulti && !club && h === 'マルチ') && !(oso && (h === '得点' || h === '最終交信（JST）' || h === '申告総得点')); });
      const osoName = { '呼出符号': 'コールサイン', '交信局数': '有効QSO数' };
      const name = function (h) { return d.clubRankPoints && club && h === '総得点' ? '順位の点の合計' : oso && osoName[h] ? osoName[h] : h; };
      const v = { head: s.head.map(name).filter(function (x, j) { return keep[j]; }), idx: keep.map(function (k, j) { return k ? j : -1; }).filter(function (j) { return j >= 0; }) };
      // 全部と交信したら掛ける数（K1。No.335）：「総得点」の右に「全部と交信」の列を足す（idx は -1。中身は publicResultAllWorkedCell）
      const ti = v.head.indexOf('総得点');
      if (d.allWorked && d.allWorked.length && !club && ti >= 0 && s.head.indexOf('得点') >= 0 && s.head.indexOf('マルチ') >= 0) {
        v.head.splice(ti + 1, 0, '全部と交信'); v.idx.splice(ti + 1, 0, -1);
      }
      return v;
    };
    const tables = function (list, section) {
      list.forEach(function (s) {
        if (s.title) H.push('<h2 id="' + idOf(s) + '">' + e(s.title) + '</h2>');
        const data = s.rows.filter(function (r) { return !r.note; });
        if (data.length && s.head.length) {
          const v = shown(s);
          H.push('<div class="scroll"><table><thead><tr>' + v.head.map(function (h) { return '<th>' + e(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            s.rows.map(function (r) {
              if (r.note) return '<tr><td colspan="' + v.head.length + '">' + e(r.note) + '</td></tr>';
              return '<tr' + (r.award ? ' class="aw-' + r.award + '"' : '') + '>' + v.idx.map(function (j) {
                return j < 0 ? '<td>' + e(publicResultAllWorkedCell(s.head, r.cells)) + '</td>' : logCell(s, r, r.cells[j], j, section); }).join('') + '</tr>';
            }).join('') + '</tbody></table></div>');
        } else {
          s.rows.forEach(function (r) { H.push('<p class="none">' + e(r.note || r.cells.join(' ')) + '</p>'); });
        }
      });
    };
    if (res.groups) {
      // 開催部門のあるコンテスト：上のボタンで開催部門を切り替える（ページは移らない。目次も開催部門ごと。申し送り No.148 の 2b）
      H.push('<div class="rtabs">' + res.groups.map(function (g, i) {
        return '<button type="button" data-rtab="' + i + '"' + (i ? '' : ' class="on"') + '>' + e(g.name || '（開催部門なし）') + '</button>';
      }).join('') + '</div>');
      res.groups.forEach(function (g, i) {
        H.push('<div class="rpanel" data-rpanel="' + i + '"' + (i ? ' hidden' : '') + '>');
        H.push('<div class="rsec">' + e(g.name) + (g.common ? '<span class="hint">（開催部門をまたぐ表）</span>' : '') + '</div>');
        H.push(toc(g.sections));
        tables(g.sections, g.common ? '' : g.name);
        H.push('</div>');
      });
    } else {
      H.push(toc(res.sections));
      tables(res.sections);
    }
  }
  if (d.organizer) H.push('<div class="foot">' + e(d.organizer) + '</div>');
  return '<div class="page">' + H.join('\n') + '</div>';
}

function publicResultStyle_() {
  return '<style>' +
    '.rtabs{display:flex;flex-wrap:wrap;gap:4px;margin:12px 0 0;border-bottom:2px solid #1d4f91}' +
    '.rtabs button{padding:8px 14px;font-size:14px;border:1px solid #c5d3e8;border-bottom:0;border-radius:6px 6px 0 0;background:#f4f7fb;color:#1d4f91;cursor:pointer;margin:0}' +
    '.rtabs button.on{background:#1d4f91;color:#fff;font-weight:bold;border-color:#1d4f91}.rpanel[hidden]{display:none}' +
    'a.loglink{color:#1d4f91;text-decoration:underline;cursor:pointer}' +
    'button.logback{padding:6px 14px;font-size:14px;border:1px solid #1d4f91;border-radius:4px;background:#fff;color:#1d4f91;cursor:pointer}' +
    'tr.logbad td{color:#999}.loghelp{font-size:13px;margin:10px 0;line-height:1.6}.loghelp ul{margin:4px 0;padding-left:20px}' +
    '.rsec{font-size:18px;font-weight:bold;margin:12px 0 4px}.rsec .hint{font-size:12px;font-weight:normal;color:#666;margin-left:6px}' +
    '@media (max-width:600px){.rtabs button{flex:1 1 30%;padding:8px 4px;font-size:13px}}' +
    'h2{font-size:16px;margin:18px 0 6px;padding:4px 8px;background:#dde7f3;border-radius:4px;line-height:1.4}' +
    '.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}' +
    '.scroll table{font-size:14px}.scroll td,.scroll th{padding:5px 7px}' +
    'tr.aw-rank td{background:' + PUBLIC_RESULT_COLORS.rank + '}tr.aw-prize td{background:' + PUBLIC_RESULT_COLORS.prize + '}' +
    '.legend{font-size:13px;margin:8px 0}.sw{display:inline-block;width:14px;height:14px;border:1px solid #bbb;vertical-align:-2px;margin-right:4px}' +
    '.toc{font-size:14px;margin:8px 0}.toc ul{margin:6px 0;padding-left:20px;line-height:1.7}.toc a{color:#1d4f91}' +
    '.none{font-size:14px;color:#666;margin:4px 8px}' +
    '</style>';
}
// ===== 71_gas_result_page.js =====
/**
 * コンテストの結果のページ（GAS専用。Web担当）
 *
 * 結果ページ専用のスプレッドシート（「結果ページ」）のスクリプト。受付ページとは別に、ウェブアプリとして一度だけ公開する
 * （受付局リストとは別のURL。2026-10-21 ユーザーが決めた）。プログラムを直したときは「デプロイを管理」で新しいバージョンにする。
 *
 *   結果ページのスプレッドシート
 *     設定  ← 「受付ページのスプレッドシート」の行に、受付ページのスプレッドシートのURL
 *
 * メニュー「1. 受付ページの登録表をつなぐ」で、この結果のページのURLを、各年の審査用スプレッドシートとテンプレートの
 * 「基本設定」の「結果のページのURL」に書く（案内メールで使う。申し送り No.56。resultWriteUrls_）。
 *
 * 年の一覧は、受付ページのスプレッドシートの「登録」の表を読む（登録の表は1つだけ。新年度の準備で自動で足される）。
 * ページを開くと（doGet）、年を選び（?year=2027。指定がなければ、確定しているうちでいちばん新しい年）、その年の審査用スプレッドシートの
 * 「確定結果」シートを読んで出す（中身は 70_result_page.js）。確定していなければ「審査中です」。読んだ結果は5分だけ覚えておく。
 * メニューは、このスプレッドシートの持ち主（管理用アカウント）だけが使える（シートの整理の追加 3.。publicOwnerOnly_）。
 */

const RESULT_SHEET_SETTINGS = '設定';
const RESULT_PUBLIC_LABEL = PUBLIC_BOOK_LABEL; // 前の名前「公開ページのスプレッドシート」の行は、自動で付け替える（resultSettingsSheet_）
const RESULT_CACHE_SECONDS = 300;

function onOpen() {
  SpreadsheetApp.getUi().createMenu('結果ページ')
    .addItem('1. 受付ページの登録表をつなぐ（URLを入れる・結果のページのURLを書き込む）', 'menuResultConnect')
    .addItem('表示を確かめる（開いたときに出る年）', 'menuResultPreview')
    .addItem('すぐに新しい内容にする（覚えた表示を消す）', 'menuResultClearCache')
    .addItem('埋め込み用のHTMLを出す', 'menuResultEmbed')
    .addToUi();
}

/** ウェブアプリとして開かれたとき */
function doGet(e) {
  const p = resultPage_(e && e.parameter ? e.parameter.year : '');
  // ほかのページ（委員会のホームページなど）に枠（iframe）で埋め込めるようにする（警告の帯を出さないため。申し送り No.97・No.123）。
  // 「年ごとの記録」のリンクは、ページを移らずに中身を入れ替える（resultYearWrap_）
  return HtmlService.createHtmlOutput(resultYearWrap_(p.html)).setTitle(p.title).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * ページの中身を入れ物（id="result-root"）に入れ、「年ごとの記録」のリンクの動きを付ける。
 * リンクを押すと、ページを移らずに、その年の結果（resultYearHtml）に入れ替える（埋め込んだ枠の外に出ない。2026-10-28 ユーザーの希望）
 */
function resultYearWrap_(html) {
  return '<div id="result-root">' + html + '</div><script>(' + resultYearClient_.toString() + ')();</script>';
}

/** 「年ごとの記録」のリンクの動き（ブラウザで動く。サーバーは google.script.run で resultYearHtml を呼ぶ） */
function resultYearClient_() {
  var root = document.getElementById('result-root');
  function go(y) {
    if (!window.google || !google.script) return;
    var bar = root.querySelector('.years');
    if (bar && !bar.querySelector('.loading')) bar.insertAdjacentHTML('beforeend', '<span class="loading">（' + y + ' 年を読み込んでいます…）</span>');
    google.script.run.withSuccessHandler(function (r) {
      root.innerHTML = r.html; document.title = r.title; window.scrollTo(0, 0);
    }).withFailureHandler(function () {
      var l = root.querySelector('.loading'); if (l) l.textContent = '（読み込めませんでした。しばらくしてから、もう一度お試しください）';
    }).resultYearHtml(y);
  }
  // 交信ログ（No.187）：呼出符号を押すと、結果の表を隠して、その局の交信ログを同じページの中に出す。「結果に戻る」で元の位置に戻る
  var backY = 0;
  function showLog(el) {
    if (!window.google || !google.script) return;
    var page = root.querySelector('.page');
    backY = window.scrollY || 0;
    var v = root.querySelector('#logview') || document.createElement('div');
    v.id = 'logview'; v.innerHTML = '<div class="page"><p>（' + el.textContent + ' の交信ログを読み込んでいます…）</p></div>';
    if (!v.parentNode) root.insertBefore(v, root.firstChild);
    if (page) page.hidden = true;
    window.scrollTo(0, 0);
    google.script.run.withSuccessHandler(function (r) { v.innerHTML = r.html; })
      .withFailureHandler(function () { v.innerHTML = '<div class="page"><p>読み込めませんでした。しばらくしてから、もう一度お試しください。</p><p><button type="button" class="logback" data-logback="1">← 結果に戻る</button></p></div>'; })
      .resultLogHtml({ year: el.getAttribute('data-logyear'), call: el.getAttribute('data-logcall'), section: el.getAttribute('data-logsec'),
        category: el.getAttribute('data-logcat') || '' });
  }
  function hideLog() {
    var v = root.querySelector('#logview'), page = root.querySelector('.page[hidden]');
    if (v) v.parentNode.removeChild(v);
    if (page) page.hidden = false;
    window.scrollTo(0, backY);
  }
  root.addEventListener('click', function (ev) {
    var lk = ev.target && ev.target.closest ? ev.target.closest('[data-logcall]') : null;
    if (lk) { ev.preventDefault(); showLog(lk); return; }
    if (ev.target && ev.target.closest && ev.target.closest('[data-logback]')) { hideLog(); return; }
    // 開催部門の切り替えのボタン（新潟など。70_result_page.js の buildPublicResultHtml）。ページは移らない
    var tb = ev.target && ev.target.closest ? ev.target.closest('[data-rtab]') : null;
    if (tb) {
      var n = tb.getAttribute('data-rtab');
      Array.prototype.forEach.call(root.querySelectorAll('[data-rpanel]'), function (p) { p.hidden = p.getAttribute('data-rpanel') !== n; });
      Array.prototype.forEach.call(root.querySelectorAll('[data-rtab]'), function (b) { b.className = b === tb ? 'on' : ''; });
      return;
    }
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-year]') : null;
    if (!el) return;
    ev.preventDefault();
    go(el.getAttribute('data-year'));
  });
  root.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && ev.target && ev.target.getAttribute && (ev.target.getAttribute('data-year') || ev.target.getAttribute('data-logcall'))) ev.target.click();
  });
}

/** ページから呼ぶ：ある年の結果（ページの中身とタイトル）。見るだけのもので、どの年も出してよい */
function resultYearHtml(year) {
  const p = resultPage_(String(year || '').replace(/[^0-9]/g, '').substring(0, 4));
  return { html: p.html, title: p.title };
}

function resultServiceUrl_() {
  try { return ScriptApp.getService().getUrl() || ''; } catch (err) { return ''; }
}

function resultFileId_(url) {
  const m = /[-\w]{25,}/.exec(String(url || ''));
  if (!m) throw new Error('スプレッドシートのURLが読み取れません：' + url);
  return m[0];
}

/** 「設定」シート（なければ作る） */
function resultSettingsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(RESULT_SHEET_SETTINGS);
  if (!sh) {
    sh = ss.insertSheet(RESULT_SHEET_SETTINGS);
    sh.getRange(1, 1, 2, 3).setValues([['項目', '値', '説明'],
      [RESULT_PUBLIC_LABEL, '', '受付ページのスプレッドシート（「登録」の表があるもの）のURL。年の一覧をここから読む']]);
    sh.getRange(1, 1, 1, 3).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  publicRenameRow(sh, PUBLIC_BOOK_LABEL_OLD, RESULT_PUBLIC_LABEL); // シートの整理：「公開ページ」→「受付ページ」
  return sh;
}

/** 年の一覧（受付ページのスプレッドシートの「登録」の表） */
function resultRegistry_() {
  const basic = publicBasicMap(resultSettingsSheet_().getDataRange().getDisplayValues());
  const url = basic[RESULT_PUBLIC_LABEL];
  if (!url) throw new Error('「' + RESULT_SHEET_SETTINGS + '」シートの「' + RESULT_PUBLIC_LABEL + '」にURLがありません');
  const reg = SpreadsheetApp.openById(resultFileId_(url)).getSheetByName(PUBLIC_SHEET_REGISTRY);
  if (!reg) throw new Error('受付ページのスプレッドシートに「' + PUBLIC_SHEET_REGISTRY + '」シートがありません：' + url);
  return parsePublicRegistry(reg.getDataRange().getDisplayValues());
}

/** 結果のページ。戻り値 {html, title} */
function resultPage_(year) {
  const baseUrl = resultServiceUrl_();
  let list = [];
  try {
    list = resultRegistry_();
    const years = list.map(function (x) { return x.year; });
    const entry = year ? pickPublicYear(list, year) : resultDefaultEntry_(list);
    if (!entry) {
      return { title: '結果', html: buildPublicErrorHtml(list.length ? year + ' 年の結果はありません。' : '結果は、まだありません。', years, '', baseUrl, '結果') };
    }
    const cache = CacheService.getScriptCache();
    const key = 'result:' + entry.year;
    const hit = cache.get(key);
    if (hit) return JSON.parse(hit);
    const ss = SpreadsheetApp.openById(resultFileId_(entry.url));
    const bs = ss.getSheetByName(PUBLIC_SRC_BASIC), rs = ss.getSheetByName(PUBLIC_SRC_RESULT);
    const basic = bs ? publicBasicMap(bs.getDataRange().getDisplayValues()) : {};
    const num = entry.num || String(basic['開催回'] || '').replace(/^第|回$/g, '');
    const title = ((num ? '第' + num + '回 ' : '') + (entry.name || basic['コンテスト名'] || '')).trim(); // コンテスト名が空でも後ろに空白を残さない（No.182）
    const result = parsePublicResult(rs && rs.getLastRow() > 0 ? rs.getDataRange().getDisplayValues() : []);
    // 交信ログの公開（No.187）：「公開しない」でなく、確定していて、「公開ログ」シートに行があれば、その局の呼出符号をリンクにする
    const logKeys = result.confirmedAt && resultLogPublication_(ss) !== 'none' ? resultLogKeys_(ss) : null;
    const out = { title: publicResultTitle(title), html: buildPublicResultHtml(Object.assign({ years: years, year: entry.year,
      title: title, result: result, organizer: basic['主催者'] || '', logKeys: logKeys }, result.confirmedAt ? resultShowOptions_(ss) : {}), baseUrl) };
    try { cache.put(key, JSON.stringify(out), RESULT_CACHE_SECONDS); } catch (err) { /* 大きすぎて覚えられないときは、毎回作る */ }
    return out;
  } catch (err) {
    console.error(err && err.stack || err); // くわしい理由は、Apps Script の「実行数」で見る（ページには出さない）
    return { title: '結果', html: buildPublicErrorHtml('ただいま表示できません。しばらくしてから、もう一度開いてください。',
      list.map(function (x) { return x.year; }), '', baseUrl, '結果'), error: String(err && err.message || err) };
  }
}

/**
 * その年の規約から、結果の表の出し方（△の20件。No.308）：{noMulti（マルチのないコンテスト。JLRS）, coefficients（係数の名前と倍率。京都・フィールドデー）,
 * clubRankPoints（クラブ対抗を順位の点の合計で決める。大都市・ふるさと。J15）}。規約が読めなければ {}（今までどおり出す）
 */
function resultShowOptions_(ss) {
  try { return publicResultShowOptions(loadConfigFor_(ss)); } catch (err) { return {}; }
}

/** その年の「基本設定」の「交信ログの公開」（設定担当の settingsLogPublicationFor_。'none'・'qso'・'marks'）。読めなければ 'none' */
function resultLogPublication_(ss) {
  try { return settingsLogPublicationFor_(ss); } catch (err) { return 'none'; }
}

/** その年の「公開ログ」シートで、交信ログのある局（publicLogKeys）。シートがない・見出しだけなら null（リンクを付けない） */
function resultLogKeys_(ss) {
  const sh = ss.getSheetByName(PUBLIC_LOG_SHEET);
  if (!sh || sh.getLastRow() < 2) return null;
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  const ci = head.indexOf('呼出符号'), si = head.indexOf('開催部門'), ki = head.indexOf('種目');
  if (ci < 0) return null;
  const n = sh.getLastRow() - 1;
  const col = function (i) { return i >= 0 ? sh.getRange(2, i + 1, n, 1).getDisplayValues() : null; };
  const a = col(ci), b = col(si), k = col(ki); // 種目の列は、1局が2つの種目に出るときの見分けに使う（No.212・No.214）
  return publicLogKeys([['呼出符号', '開催部門', '種目']].concat(a.map(function (r, i) { return [r[0], b ? b[i][0] : '', k ? k[i][0] : '']; })));
}

/**
 * ページから呼ぶ：1局の交信ログ（{html, title}）。押したときに、その年の「交信ログの公開」をサーバーの側で見て、
 * 「公開しない」なら出さない（URLやページを作って呼んでも出さない）。「交信だけ公開」なら審査の印と得点は送らない。その局の行だけを送る
 */
function resultLogHtml(arg) {
  arg = arg || {};
  const year = String(arg.year || '').replace(/[^0-9]/g, '').substring(0, 4);
  const call = String(arg.call || '').trim().substring(0, 20), section = String(arg.section || '').trim().substring(0, 40);
  const category = String(arg.category || '').trim().substring(0, 20); // 1局が2つの種目に出るとき、その種目の交信だけ（No.212）
  const stop = function (m) { return { ok: false, html: '<div class="page"><p>' + publicEscape(m) + '</p><p><button type="button" class="logback" data-logback="1">← 結果に戻る</button></p></div>' }; };
  const entry = pickPublicYear(resultRegistry_(), year);
  if (!entry || !call) return stop('交信ログが見つかりません。');
  const ss = SpreadsheetApp.openById(resultFileId_(entry.url));
  const pub = resultLogPublication_(ss);
  if (pub === 'none') return stop('この年の交信ログは公開していません。');
  const rs = ss.getSheetByName(PUBLIC_SRC_RESULT);
  if (!rs || rs.getLastRow() < 1 || !publicResultConfirmedAt(rs.getRange(1, 1, 1, 2).getDisplayValues())) return stop('この年の結果は、まだ確定していません。');
  const sh = ss.getSheetByName(PUBLIC_LOG_SHEET);
  const log = sh && sh.getLastRow() > 1 ? publicLogRows(sh.getDataRange().getDisplayValues(), call, section, pub === 'marks', category) : null;
  if (!log || !log.rows.length) return stop('この局の交信ログはありません。');
  const bs = ss.getSheetByName(PUBLIC_SRC_BASIC);
  const basic = bs ? publicBasicMap(bs.getDataRange().getDisplayValues()) : {};
  const num = entry.num || String(basic['開催回'] || '').replace(/^第|回$/g, '');
  const title = ((num ? '第' + num + '回 ' : '') + (entry.name || basic['コンテスト名'] || '')).trim();
  return { ok: true, title: call + ' の交信ログ', html: buildPublicLogHtml({ title: title, year: entry.year, call: call, section: section, category: category, log: log, withMarks: pub === 'marks' }) };
}

/**
 * 年の指定がないときに出す年：確定しているうちで、いちばん新しい年（2026-10-21 ユーザーが決めた）。
 * どの年も確定していなければ、いちばん新しい年（「審査中です」）。選んだ年は5分だけ覚えておく
 */
function resultDefaultEntry_(list) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('result:default');
  const pick = function (y) { return list.filter(function (e) { return e.year === y; })[0]; };
  if (hit && pick(hit)) return pick(hit);
  let entry = list[0] || null;
  for (let i = 0; i < list.length; i++) {
    try {
      const rs = SpreadsheetApp.openById(resultFileId_(list[i].url)).getSheetByName(PUBLIC_SRC_RESULT);
      if (rs && rs.getLastRow() > 0 && publicResultConfirmedAt(rs.getRange(1, 1, 1, 2).getDisplayValues())) { entry = list[i]; break; }
    } catch (err) { /* 開けない年は飛ばす */ }
  }
  if (entry) cache.put('result:default', entry.year, RESULT_CACHE_SECONDS);
  return entry;
}

/** メニュー：受付ページのスプレッドシートのURLを入れる */
function menuResultConnect() {
  if (!publicOwnerOnly_('1. 受付ページの登録表をつなぐ')) return;
  const ui = SpreadsheetApp.getUi();
  const sh = resultSettingsSheet_();
  publicRemoveBlankSheet1_(SpreadsheetApp.getActiveSpreadsheet()); // 何も入っていない「シート1」を消す（シートの整理の追加 11.）
  const res = ui.prompt('受付ページの登録表をつなぐ', '受付ページのスプレッドシート（「登録」の表があるもの）のURLを入れてください', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const url = String(res.getResponseText() || '').trim();
  try {
    const reg = SpreadsheetApp.openById(resultFileId_(url)).getSheetByName(PUBLIC_SHEET_REGISTRY);
    if (!reg) throw new Error('「' + PUBLIC_SHEET_REGISTRY + '」シートがありません。受付ページのスプレッドシートのURLか確かめてください');
    const v = sh.getDataRange().getDisplayValues();
    let row = -1;
    for (let i = 1; i < v.length; i++) if (String(v[i][0]).trim() === RESULT_PUBLIC_LABEL) row = i + 1;
    if (row < 0) { sh.appendRow([RESULT_PUBLIC_LABEL, url, '']); } else sh.getRange(row, 2).setValue(url);
    menuResultClearCache_();
    ui.alert('つなぎました。登録されている年：' + (parsePublicRegistry(reg.getDataRange().getDisplayValues()).map(function (x) { return x.year; }).join('、') || 'なし') +
      '\n\n' + resultWriteUrls_(SpreadsheetApp.openById(resultFileId_(url))));
  } catch (err) {
    ui.alert('つなげませんでした：' + (err && err.message || err));
  }
}

/**
 * 結果のページのURLを書き込む（案内メールで使う。申し送り No.56）。メニュー「1. 受付ページの登録表をつなぐ」から呼ぶ。
 *   ・受付ページのスプレッドシートの「設定」シート（受付ページで、あとから登録した年・テンプレートにも書かれるように）
 *   ・登録されている各年の審査用スプレッドシートと、テンプレート（受付ページの「設定」の「テンプレートのURL」）の「基本設定」
 * どれも、行がなければ作り、ほかのURLが入っていれば書き換えない。ウェブアプリとしてまだ公開していなければ書かない。結果の文を返す
 */
function resultWriteUrls_(pub) {
  // アドレスは、どこかの年の「基本設定」に正しいURLがあればそれを使う（メニューから自動で受け取るアドレスは違うことがある。No.133）
  const u = resultKnownUrl_(pub);
  return publicWriteUrlEverywhere(pub, u.url, RESULT_PAGE_URL_LABEL, RESULT_PAGE_URL_HELP, '結果のページのURL',
    function (id) { return SpreadsheetApp.openById(id); }) + (u.auto && u.url ? '\n\n' + PUBLIC_URL_CHECK_NOTE : '');
}

/** この結果のページのアドレス（審査のファイルの「基本設定」の「結果のページのURL」を先に使う。No.133）。pub：受付ページのスプレッドシート（なければ「設定」から開く） */
function resultKnownUrl_(pub) {
  if (!pub) {
    try { pub = SpreadsheetApp.openById(resultFileId_(publicBasicMap(resultSettingsSheet_().getDataRange().getDisplayValues())[RESULT_PUBLIC_LABEL])); } catch (err) { pub = null; }
  }
  return publicPageUrl_(pub, RESULT_PAGE_URL_LABEL, resultServiceUrl_(), function (id) { return SpreadsheetApp.openById(id); });
}

function menuResultPreview() {
  if (!publicOwnerOnly_('表示を確かめる')) return;
  const ui = SpreadsheetApp.getUi();
  menuResultClearCache_();
  const p = resultPage_('');
  if (p.error) { ui.alert('表示できませんでした：' + p.error); return; }
  const url = resultKnownUrl_(null).url;
  ui.showModalDialog(HtmlService.createHtmlOutput(resultYearWrap_(p.html) + '<p style="font-size:12px;color:#666;padding:0 16px">' +
    (url ? '結果のページのURL：' + publicEscape(url) : 'まだウェブアプリとして公開していません') + '</p>').setWidth(760).setHeight(560), p.title);
}

/** メニュー「埋め込み用のHTMLを出す」（持ち主だけ。申し送り No.123） */
function menuResultEmbed() {
  if (!publicOwnerOnly_('埋め込み用のHTMLを出す')) return;
  const ui = SpreadsheetApp.getUi(), u = resultKnownUrl_(null); // 「基本設定」の「結果のページのURL」を先に使う（No.133）
  if (!u.url) { ui.alert('まだウェブアプリとして公開（デプロイ）していません。Apps Script の画面で「デプロイ」→「新しいデプロイ」で公開してから、もう一度実行してください。'); return; }
  ui.showModalDialog(HtmlService.createHtmlOutput(publicEmbedDialogHtml([{ name: '結果のページ', url: u.url }], u.auto ? PUBLIC_URL_CHECK_NOTE : ''))
    .setWidth(640).setHeight(400), '埋め込み用のHTML');
}

function menuResultClearCache() {
  if (!publicOwnerOnly_('すぐに新しい内容にする')) return;
  menuResultClearCache_();
  SpreadsheetApp.getUi().alert('覚えていた表示を消しました。次に開いたときから、新しい内容になります。');
}

function menuResultClearCache_() {
  let keys = [];
  try { keys = resultRegistry_().map(function (e) { return 'result:' + e.year; }); } catch (err) { keys = []; }
  keys.push('result:default');
  if (keys.length) CacheService.getScriptCache().removeAll(keys);
}
