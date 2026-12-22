// コンテストログ集計・審査ツール（GAS用・1ファイルにまとめたもの。メール受付・LCRのメール送信を含む）
// 元のファイル: src/ フォルダ。編集は src/ で行い、build_gas.sh でこの1ファイルを作り直す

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

// ===== 04_parser.js =====
/**
 * JARL形式電子ログ（R1.0・R2.0・R2.1）の読み取り
 *
 * 版による違い（見本ログで確認したもの）
 *   R1.0 : CATEGORYNAME・LICENSECLASS・POWERTYPE・EQUIPMENT などのタグがある。
 *          <SCORE BAND=144MHz>交信数,得点,マルチ</SCORE> のように属性付きのタグがある。
 *          住所や宣誓文が1行に書かれている。文字コードはShift_JISが多い。
 *   R2.0 : R2.1とほぼ同じ。ログ部の見出しの下に「-----」の区切り線がある場合がある
 *          （HLTSTなど）。見出しの列名も RCVNo・Multi・PT などソフトによって違う。
 *   共通 : ログ部の1行の書き方（JARL形式）は同じ。属性付きのタグは「タグ名 属性」の名前で保存する。
 *
 * 戻り値:
 * {
 *   version, summary: {タグ名: 値}, logType,
 *   qsos: [{lineNo, line, date, time, band, mode, call, sentRst, sentNo, sentPower,
 *           rcvdRst, rcvdNo, rcvdPower, mlt, pts, sentMissing?, rcvdMissing?, swl?, swlPartner?}],
 *   SWL の行（相手局のすぐ次も呼出符号の形。指示書_SWL部門 の 2.）：call＝送信局（ナンバーを送った局）、swlPartner＝相手局、
 *   rcvdRst・rcvdNo・rcvdPower＝聞いた送信局の RST とナンバー、sentRst・sentNo は空、swl: true。ふつうのログかどうかは見ない（種目で決めるのは審査）
 *   problems: [{level:'不備'|'注意', message}],
 *   columns: 見出しの行から読んだ列の位置 {sent, rcvd, mlt}（文字の位置。見出しがなければ null）,
 *   missingSent: [送ったナンバーの欄が空の交信の行番号], missingRcvd: [受けたナンバーの欄が空の交信の行番号]
 * }
 * 列の位置がそろった形のログ（CTESTWIN など）で、見出しの行（DATE … SENTNo … RCVDNo …）の「送ったナンバー」「受けたナンバー」の
 * 列の範囲が交信の行で全部空白なら、その欄を空として読む（ほかの欄がずれない。申し送り No.98）。そのときだけ、欄が空の交信に
 * sentMissing・rcvdMissing を付け、行番号を missingSent・missingRcvd に入れる（受付が不備の返事に使う）
 */
const SUPPORTED_VERSIONS = ['R1.0', 'R2.0', 'R2.1'];
const REQUIRED_TAGS = ['CONTESTNAME', 'CATEGORYCODE', 'CALLSIGN', 'TOTALSCORE', 'ADDRESS',
  'NAME', 'EMAIL', 'POWER', 'OATH', 'DATE', 'SIGNATURE'];

const TAG_LABELS = {
  CONTESTNAME: 'コンテスト名', CATEGORYCODE: '参加種目コード', CALLSIGN: '呼出符号',
  TOTALSCORE: '総得点', ADDRESS: '住所', NAME: '氏名', EMAIL: 'メールアドレス', POWER: '空中線電力',
  OATH: '宣誓文', DATE: '宣誓の日付', SIGNATURE: '署名'
};

function parseJarlLog(text) {
  const src = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  // Cabrillo 形式（「START-OF-LOG:」で始まる行がある）は、JARL 形式を読んだときと同じ形にする（G。No.269）
  if (/^\s*START-OF-LOG\s*:/im.test(src) && !/<SUMMARYSHEET/i.test(src)) return parseCabrilloLog(src);
  // 電文を交換する形（JA0-OSO）のログ（LOGSHEET の TYPE が GAS_CLR_OSO。settingsParseOsoLog。指示書_JA0-OSO の P2・P4。No.347）も同じ形にする
  if (typeof settingsParseOsoLog === 'function') {
    const oso = settingsParseOsoLog(src);
    if (oso) return osoParsedLog(oso);
  }
  const res = { version: null, summary: {}, logType: null, qsos: [], problems: [], columns: null, missingSent: [], missingRcvd: [] };

  // ---- サマリー部 ----
  const sm = /<SUMMARYSHEET\s+VERSION\s*=\s*"?([^>"\s]+)"?\s*>([\s\S]*?)<\/SUMMARYSHEET>/i.exec(src);
  if (!sm) {
    res.problems.push({ level: '不備', message: 'サマリーシート（<SUMMARYSHEET VERSION=R2.1> 〜 </SUMMARYSHEET>）が見つかりません' });
  } else {
    res.version = sm[1].toUpperCase();
    if (SUPPORTED_VERSIONS.indexOf(res.version) < 0) {
      res.problems.push({ level: '注意', message: 'VERSION=' + res.version + ' のログです。対応している版は ' + SUPPORTED_VERSIONS.join('・') + ' です。読み取り結果を確かめてください' });
    }
    // タグ。属性付きのタグ（R1.0の <SCORE BAND=144MHz>）は「SCORE BAND=144MHz」の名前で保存する
    const tagRe = /<([A-Z][A-Z0-9]*)(\s+[^>]*)?>([\s\S]*?)<\/\1>/gi;
    let t;
    while ((t = tagRe.exec(sm[2])) !== null) {
      const key = t[1].toUpperCase() + (t[2] ? ' ' + t[2].trim().replace(/\s+/g, ' ').toUpperCase() : '');
      res.summary[key] = t[3].replace(/^\n+|\n+$/g, '').trim();
    }
    REQUIRED_TAGS.forEach(function (tag) {
      if (!res.summary[tag]) {
        res.problems.push({ level: '不備', message: (TAG_LABELS[tag] || tag) + '（' + tag + '）が記入されていません' });
      }
    });
  }

  // ---- ログ部 ----
  const lm = /<LOGSHEET(?:\s+TYPE\s*=\s*"?([^>"]*)"?)?\s*>([\s\S]*?)<\/LOGSHEET>/i.exec(src);
  if (!lm) {
    res.problems.push({ level: '不備', message: 'ログシート（<LOGSHEET> 〜 </LOGSHEET>）が見つかりません' });
    return res;
  }
  res.logType = lm[1] || '';
  const startLine = src.substring(0, lm.index).split('\n').length; // <LOGSHEET> の行番号
  // 年のない日付（「M DD」）や2桁の年（YY/MM/DD）に使う年：宣誓の日付（DATE）の年。なければ今の年
  const oathDate = parseDateText(res.summary.DATE || '');
  const defaultYear = oathDate ? +oathDate.substring(0, 4) : new Date().getFullYear();
  // 1件の交信が2行に分かれている書き方（例：得点だけが次の行）があるので、日付で始まる行から次の日付の行の前までを1件にまとめる。
  // 日付で始まらない行（見出し・区切り線・ソフト名など）は、前の交信の続きの数字の行でなければ読み飛ばす
  const records = [];
  let cur = null, cols = null;
  lm[2].split('\n').forEach(function (line, i) {
    const lineNo = startLine + i;
    const s = toHankaku(line).trim();
    if (!s) return;
    const toks = splitLogTokens(s);
    if (!records.length && !cols) cols = logColumns(toHankaku(line)); // 最初の交信より前の見出しの行
    if (startsWithDate(toks)) {
      cur = { lineNo: lineNo, lines: [line.replace(/\s+$/, '')], toks: toks };
      records.push(cur);
      return;
    }
    // 前の交信の続き（数字や「-」だけの行。例：「1」「,,,,,,,,1」）
    if (cur && toks.length && toks.every(function (t) { return /^(\d+[A-Z]?|-|DUP)$/i.test(t); })) {
      cur.lines.push(line.replace(/\s+$/, ''));
      cur.toks = cur.toks.concat(toks);
      return;
    }
    cur = null;
    // 見出しやソフト名などは読み飛ばす。ただし、時刻と呼出符号がある行は交信の書き間違いとして知らせる
    const up = toks.map(function (t) { return t.toUpperCase(); });
    if (up.some(function (t) { return TIME_TOKEN_RE.test(t); }) && up.some(function (t) { return LOG_CALL_RE.test(t) && LOG_MODES.indexOf(t) < 0; }) &&
        up.some(function (t) { return LOG_MODES.indexOf(t) >= 0; })) {
      res.problems.push({ level: '不備', message: lineNo + '行目：年月日がYYYY-MM-DD（またはYYYY/MM/DD、YY/MM/DD、M DD）の形ではありません「' + line.trim() + '」' });
    }
  });
  res.columns = cols;
  records.forEach(function (r) {
    const fields = cols && r.lines.length === 1 ? blankFields(toHankaku(r.lines[0]), cols) : null;
    const q = parseJarlQsoTokens(r.toks, defaultYear, fields);
    const shown = r.lines.map(function (l) { return l.trim(); }).join(' ');
    if (q.error) {
      res.problems.push({ level: '不備', message: r.lineNo + '行目：' + q.error + '「' + shown + '」' });
      return;
    }
    if (q.badBand) {
      res.problems.push({ level: '不備', badBand: true, message: r.lineNo + '行目：バンド「' + q.band + '」が周波数として正しくありません。この交信は対象バンド外（得点対象外）として審査します「' + shown + '」' });
    }
    q.lineNo = r.lineNo;
    q.line = r.lines.length === 1 ? r.lines[0] : r.lines.map(function (l) { return l.trim(); }).join('  ');
    if (fields && !q.swl && !q.sentNo) { q.sentMissing = true; res.missingSent.push(r.lineNo); } // SWL の行は欄の並びが違うので見ない（No.218）
    if (fields && !q.swl && !q.rcvdNo) { q.rcvdMissing = true; res.missingRcvd.push(r.lineNo); }
    res.qsos.push(q);
  });
  if (res.qsos.length === 0) {
    res.problems.push({ level: '不備', message: '交信データが1件もありません' });
  }
  return res;
}

/**
 * Cabrillo 形式のログ（G。docs/指示書_局区分を3つにする_Cabrillo形式.md の 2.・4.。申し送り No.269）を、parseJarlLog と同じ形に読む。
 *   format: 'cabrillo'、version: 'CABRILLO 3.0' など
 *   ヘッダー → summary：CALLSIGN → CALLSIGN、CATEGORY: → CATEGORYCODE（書いたまま。種目コードかどうか・SOAPBOX から探すのは審査の cabrilloCategoryCode）、
 *     CONTEST → CONTESTNAME、CLAIMED-SCORE → TOTALSCORE、NAME → NAME、ADDRESS（と ADDRESS-CITY など。何行でもつなぐ）→ ADDRESS、
 *     EMAIL → EMAIL、OPERATORS → MULTIOPLIST、SOAPBOX（何行でもつなぐ）→ COMMENTS。CATEGORY-POWER → POWER。ほかの行は「CABRILLO 名前」で残す
 *   QSO: の行：周波数（kHz。50MHz 以上は「50」「144」「432」「1.2G」などのバンドでもよい）・モード（CW・PH・FM・RY・DG）・日付・時刻（UTC）・
 *     送った呼出符号・RST・ナンバー・相手の呼出符号・RST・ナンバー（・送信機の番号）。時刻は UTC として読み、日本時間に直す（cabrilloUtc: true）。
 *     band は「7012KHZ」「144」など（審査の bandOfLabel で「規約_バンド」の周波数の範囲に当てる）。mode：CW → CW、PH → SSB（電話）、FM → FM、
 *     RY → RTTY、DG → DG。ナンバーが2語以上なら、つないで1つのナンバーにする
 *   宣誓欄はない（Cabrillo を受け付けるコンテストは、宣誓欄がなくても受け付ける。受付担当）
 */
function parseCabrilloLog(src) {
  const res = { version: null, format: 'cabrillo', summary: {}, logType: 'CABRILLO', qsos: [], problems: [], columns: null, missingSent: [], missingRcvd: [] };
  const lines = String(src || '').split('\n');
  const multi = { ADDRESS: [], SOAPBOX: [] };
  lines.forEach(function (raw, i) {
    const lineNo = i + 1;
    const line = toHankaku(raw).replace(/\s+$/, '');
    const m = /^\s*([A-Z][A-Z0-9-]*)\s*:\s?(.*)$/i.exec(line);
    if (!m) return;
    const key = m[1].toUpperCase(), val = m[2].trim();
    if (key === 'START-OF-LOG') { res.version = 'CABRILLO ' + val; return; }
    if (key === 'END-OF-LOG') return;
    if (key === 'QSO' || key === 'X-QSO') {
      if (key === 'X-QSO') return; // 得点にしない交信（Cabrillo の決まり）
      const q = cabrilloQso(val);
      if (q.error) { res.problems.push({ level: '不備', message: lineNo + '行目：' + q.error + '「' + raw.trim() + '」' }); return; }
      q.lineNo = lineNo;
      q.line = raw.replace(/\s+$/, '');
      res.qsos.push(q);
      return;
    }
    if (/^ADDRESS(-|$)/.test(key)) { if (val) multi.ADDRESS.push(val); return; }
    if (key === 'SOAPBOX') { if (val) multi.SOAPBOX.push(val); return; }
    const to = { CALLSIGN: 'CALLSIGN', CATEGORY: 'CATEGORYCODE', CONTEST: 'CONTESTNAME', 'CLAIMED-SCORE': 'TOTALSCORE', NAME: 'NAME',
      EMAIL: 'EMAIL', OPERATORS: 'MULTIOPLIST', 'CATEGORY-POWER': 'POWER' }[key];
    if (to) { if (val && !res.summary[to]) res.summary[to] = val; }
    else res.summary['CABRILLO ' + key] = val;
  });
  if (multi.ADDRESS.length) res.summary.ADDRESS = multi.ADDRESS.join(' ');
  if (multi.SOAPBOX.length) res.summary.COMMENTS = multi.SOAPBOX.join('\n');
  if (!res.summary.CALLSIGN) res.problems.push({ level: '不備', message: '呼出符号（CALLSIGN:）が記入されていません' });
  if (res.qsos.length === 0) res.problems.push({ level: '不備', message: '交信データ（QSO: の行）が1件もありません' });
  return res;
}

/** Cabrillo の「QSO:」の行の、「QSO:」より後ろを読む（parseCabrilloLog の中身）。日本時間に直した parseJarlQsoTokens と同じ形か {error} */
function cabrilloQso(val) {
  const t = String(val).trim().split(/\s+/).map(function (x) { return x.toUpperCase(); });
  if (t.length < 7) return { error: '項目が足りません（周波数・モード・日付・時刻・呼出符号・ナンバー）' };
  const freq = t[0], modeIn = t[1];
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t[2]), tm = /^(\d{2}):?(\d{2})$/.exec(t[3]);
  if (!dm) return { error: '日付が YYYY-MM-DD の形ではありません' };
  if (!tm) return { error: '時刻が HHMM の形ではありません' };
  // 周波数：数字だけで 1000 以上なら kHz、1000 より小さければ MHz のバンド（50・144・432）、G が付けば GHz
  let band;
  if (/^\d+(\.\d+)?G$/.test(freq)) band = freq;
  else if (/^\d+$/.test(freq)) band = +freq >= 1000 ? freq + 'KHZ' : freq;
  else return { error: '周波数「' + freq + '」が読めません' };
  const mode = { CW: 'CW', PH: 'SSB', SSB: 'SSB', FM: 'FM', AM: 'AM', RY: 'RTTY', RTTY: 'RTTY', DG: 'DG', DV: 'DV' }[modeIn] || modeIn;
  // 日本時間に直す（UTC ＋ 9時間）
  const d = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]) + 9 * 3600000);
  const z = function (n) { return ('0' + n).slice(-2); };
  const date = d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()), time = z(d.getUTCHours()) + ':' + z(d.getUTCMinutes());
  // 送った側と受けた側：送った呼出符号のあとを半分ずつ（数が奇数なら、最後の語は送信機の番号）
  let rest = t.slice(4);
  if (rest.length % 2 === 1) rest = rest.slice(0, rest.length - 1);
  const n = rest.length / 2, sentPart = rest.slice(1, n), rcvdPart = rest.slice(n + 1);
  const call = rest[n];
  if (!call) return { error: '相手局の呼出符号が見つかりません' };
  const exch = function (part) {
    if (part.length && LOG_RST_RE.test(part[0])) return { rst: part[0], no: part.slice(1).join('') };
    return { rst: '', no: part.join('') };
  };
  const sx = exch(sentPart), rx = exch(rcvdPart);
  const sent = splitNumber(sx.no), rcvd = splitNumber(rx.no);
  return { date: date, time: time, band: band, mode: mode, call: call,
    sentRst: sx.rst, sentNo: sent.no, sentPower: sent.power, rcvdRst: rx.rst, rcvdNo: rcvd.no, rcvdPower: rcvd.power,
    mlt: '', pts: '', cabrilloUtc: true, cabrilloSentCall: rest[0] };
}

/**
 * 見出しの行から、列の位置を読む。DATE・TIME・BAND・MODE・CALL（CALLSIGN）・送ったナンバー（SENTNO・SENT・SNTNO など）・
 * 受けたナンバー（RCVDNO・RCVNO・RCVD など）がこの順にある、タブを使っていない行のときだけ {sent, rcvd, mlt}（文字の位置。
 * マルチの列がなければ mlt は -1）を返す。そうでなければ null。マルチ・得点の見出しは次の行に分かれていてもよい（その列は欄を順に読む）
 */
function logColumns(line) {
  if (/\t/.test(line)) return null;
  const up = String(line).toUpperCase();
  const at = function (re) { const m = re.exec(up); return m ? m.index + m[0].length - m[0].replace(/^\s+/, '').length : -1; };
  const date = at(/(^|\s)DATE\b/), time = at(/\sTIME\b/), band = at(/\sBAND\b/), mode = at(/\sMODE\b/),
    call = at(/\sCALL(SIGN)?\b/), sent = at(/\sS(E)?NT(-?NO|-?NR)?\b/), rcvd = at(/\sRC(V|VD)(-?NO|-?NR)?\b/), mlt = at(/\sMULTI?\b|\sMLT\b/);
  if ([date, time, band, mode, call, sent, rcvd].some(function (x) { return x < 0; })) return null;
  if (!(date < time && time < band && band < mode && mode < call && call < sent && sent < rcvd)) return null;
  return { sent: sent, rcvd: rcvd, mlt: mlt > rcvd ? mlt : -1 };
}

/**
 * 交信の行（1行）で、見出しの「送ったナンバー」「受けたナンバー」の列の範囲が全部空白か（その欄が空か）。{sent, rcvd}。
 * どちらも空でなければ null（欄を順に読む）。値が見出しの位置からはみ出して書かれたログも多いので、
 * 列の範囲が全部空白のときだけ「欄が空」とみなす（はみ出しているときは空白にならないので、今までどおり順に読む）
 */
function blankFields(line, cols) {
  const s = String(line).replace(/\s+$/, '');
  if (s.length <= cols.rcvd) return null;
  const blank = function (a, b) { return a < b && !/\S/.test(s.substring(a, b)); };
  const sent = blank(cols.sent, cols.rcvd);
  const rcvd = cols.mlt > cols.rcvd && s.length > cols.mlt && blank(cols.rcvd, cols.mlt);
  return sent || rcvd ? { sent: sent, rcvd: rcvd } : null;
}

/** 1行を項目に分ける：タブ区切り・カンマ区切り・空白区切り（空の項目は捨てる） */
function splitLogTokens(s) {
  let t;
  if (s.indexOf('\t') >= 0) t = s.split('\t');
  else if (s.indexOf(',') >= 0 && s.split(/\s+/).length < 9) t = s.split(',');
  else t = s.split(/\s+/);
  // タブ・カンマ区切りでも、1つの欄に「59 13」「2024-05-12 08:50」のように数字が空白で並んでいるときは分ける
  const out = [];
  t.forEach(function (x) {
    x = x.trim();
    if (/^[\d\-\/:.]+J?(\s+[\d\-\/:.]+J?)+$/i.test(x)) x.split(/\s+/).forEach(function (y) { out.push(y); });
    else if (x !== '') out.push(x);
  });
  return out;
}

const DATE_TOKEN_RE = /^(\d{4}|\d{2})[-\/](\d{1,2})[-\/](\d{1,2})$/;
const TIME_TOKEN_RE = /^(\d{1,2}):?(\d{2})(?::\d{2})?J?$/i;

/** 交信の行（日付で始まる行）か。「M DD 時刻」も日付とみなす */
function startsWithDate(toks) {
  if (DATE_TOKEN_RE.test(toks[0] || '')) return true;
  return /^\d{1,2}$/.test(toks[0] || '') && /^\d{1,2}$/.test(toks[1] || '') && TIME_TOKEN_RE.test(toks[2] || '');
}

/** モードとして読む語 */
const LOG_MODES = ['CW', 'SSB', 'LSB', 'USB', 'FM', 'AM', 'DV', 'RTTY', 'FSK', 'PSK', 'PSK31', 'FT8', 'FT4', 'JT65', 'DATA', 'DIG',
  'SSTV', 'ATV', 'PH', 'PHONE', 'C4FM', 'DMR', 'DSTAR', 'D-STAR', 'MIX', 'FAX', 'TV'];
/** 呼出符号らしい語（英字と数字がまじり、数字の後に英字がある） */
const LOG_CALL_RE = /^([A-Z0-9]{1,4}\/)?[A-Z0-9]*[A-Z][A-Z0-9]*\d+[A-Z]+[A-Z0-9]*(\/[A-Z0-9]{1,4})?$|^\d[A-Z]\d[A-Z]+(\/[A-Z0-9]{1,4})?$/i;
/** バンドらしい語（周波数の数字。単位が付いてもよい。0で始まる数字はナンバーなので除く） */
const LOG_BAND_RE = /^([1-9]\d*(\.\d+)?|0\.\d+)(K|KHZ|M|MHZ|G|GHZ)?$/i;
/** アマチュアバンドの周波数（MHz）の範囲 */
const HAM_BAND_RANGES_MHZ = [[1.8, 2], [3.5, 3.8], [4.6, 4.7], [7, 7.3], [10, 10.2], [14, 14.4], [18, 18.2], [21, 21.5], [24, 25], [28, 29.7],
  [50, 54], [144, 146], [430, 440], [1200, 1300], [2300, 2450], [5600, 5900], [10000, 10500], [24000, 24250], [47000, 47200], [75000, 81000]];
/** バンドの語を周波数（MHz）にする（例：144→144、1.2G→1200、10G→10000、7MHz→7）。数字でなければ null */
function bandTokenMHz(t) {
  const m = /^([0-9]+(?:\.[0-9]+)?)(K|KHZ|M|MHZ|G|GHZ)?$/i.exec(String(t).trim());
  if (!m || /^0\d/.test(m[1])) return null;
  let v = +m[1];
  const u = (m[2] || '').toUpperCase();
  if (u === 'K' || u === 'KHZ') v = v / 1000;
  else if (u === 'G' || u === 'GHZ') v = v * 1000;
  return v;
}

/** バンドとして読める語か（例：50、144、432、1295、1.2G、10G、7MHz、2400） */
function isBandToken(t) {
  const v = bandTokenMHz(t);
  return v != null && HAM_BAND_RANGES_MHZ.some(function (r) { return v >= r[0] && v <= r[1]; });
}

/** RSTだけの語（電話 59 など2桁、電信 599 など3桁） */
const LOG_RST_RE = /^[1-5][1-9][1-9]?$/;

/**
 * 交信1件を読む。項目の並び順は書き方（ソフト）によって違うので、項目の中身から決める。
 *   JARL形式 : 年月日 時分 バンド モード 相手局 送信RST 送信No 受信RST 受信No [マルチ] [得点]
 *   ハムログ : YY/MM/DD 時分 バンド モード 相手局 送信RST+No 受信RST+No [マルチ] [得点] [運用者]
 *   zLog     : 月 日 時分 相手局 送信RST+No 受信RST+No [マルチ] バンド モード [得点] [メモ]
 *   手入力など: 年月日 時分 相手局 RST No RST No [マルチ] バンド モード [得点（次の行でもよい）]
 * 決め方
 *   ・最初の2つ（または「月 日 時分」の3つ）が日付と時刻
 *   ・相手局：最初の呼出符号らしい語（あとの呼出符号らしい語は運用者などとして無視）
 *   ・モード：モードの語。バンド：モードのすぐ前（なければすぐ後）の周波数の数字
 *   ・残りの数字を順に、送信（RST＋No）、受信（RST＋No）、マルチ、得点とする。
 *     RSTとNoが別の項目ならそのまま、つながっていれば（590813 など）電信は3桁・それ以外は2桁でRSTを分ける
 *   ・マルチと得点の片方しかないとき、1桁の数字か「DUP」なら得点、それ以外はマルチ
 * 読んだあと、年月日は YYYY-MM-DD、時分は hh:mm にそろえる（元の行はそのまま）。
 * 年のない日付・2桁の年は defaultYear（宣誓の日付の年など）を使い、年のない日付には yearGuessed を付ける（審査で開催期間の年に合わせ直す）
 * fields（blankFields の戻り値）で、送ったナンバー・受けたナンバーの欄が空と分かっていれば、その欄は空にして残りを順に読む
 */
function parseJarlQsoTokens(tokIn, defaultYear, fields, opts) {
  // opts.rstOnly：ナンバーを送らないコンテスト（ナンバーの形「なし」。JLRS。No.310・J13）。送信・受信は「RS(T)」か「RS(T)＋印」（59・599YL）
  const tok = tokIn.slice();
  const z2 = function (n) { return (+n < 10 ? '0' : '') + (+n); };
  let date, yearGuessed = false, i;
  const dm = DATE_TOKEN_RE.exec(tok[0]);
  if (dm) {
    let y = dm[1];
    if (y.length === 2) y = String(Math.floor((defaultYear || new Date().getFullYear()) / 100) * 100 + +y);
    if (+dm[2] < 1 || +dm[2] > 12 || +dm[3] < 1 || +dm[3] > 31) return { error: '年月日「' + tok[0] + '」が正しくありません' };
    date = y + '-' + z2(dm[2]) + '-' + z2(dm[3]); i = 1;
  } else if (/^\d{1,2}$/.test(tok[0]) && /^\d{1,2}$/.test(tok[1] || '')) {
    if (+tok[0] < 1 || +tok[0] > 12 || +tok[1] < 1 || +tok[1] > 31) return { error: '月日「' + tok[0] + ' ' + tok[1] + '」が正しくありません' };
    date = (defaultYear || new Date().getFullYear()) + '-' + z2(tok[0]) + '-' + z2(tok[1]); yearGuessed = true; i = 2;
  } else return { error: '年月日がYYYY-MM-DD（またはYYYY/MM/DD、YY/MM/DD、M DD）の形ではありません' };
  const tm = TIME_TOKEN_RE.exec(tok[i] || '');
  if (!tm) return { error: '時分がhh:mm（またはhhmm、hh:mmJ）の形ではありません' };
  const time = z2(tm[1]) + ':' + tm[2];
  const rest = tok.slice(i + 1).map(function (t) { return t.toUpperCase(); });
  // 都府県ナンバーと町村名のあいだに空白があるナンバー（ふるさとの「59 10 HINODE」。No.259）：RS(T) のすぐあとの2〜3桁の数字と、
  // そのすぐあとの英字だけの語（3字以上。モード・DUP は除く）を1つにつなぐ（「10HINODE」）
  for (let k = 1; k + 1 < rest.length; k++) {
    if (/^\d{2,3}$/.test(rest[k]) && LOG_RST_RE.test(rest[k - 1]) && /^[A-Z]{3,}$/.test(rest[k + 1]) && rest[k + 1] !== 'DUP' && LOG_MODES.indexOf(rest[k + 1]) < 0) {
      rest.splice(k, 2, rest[k] + rest[k + 1]);
    }
  }
  // 町村名を漢字・かなで書いたナンバー（ふるさとの「59 13 日の出町」。No.264）：RS(T) のすぐあとの2〜3桁の数字と、すぐあとの漢字・かなの語をつなぐ
  for (let k = 1; k + 1 < rest.length; k++) {
    if (/^\d{2,3}$/.test(rest[k]) && LOG_RST_RE.test(rest[k - 1]) && /^[^\x00-\x7F]/.test(rest[k + 1])) rest.splice(k, 2, rest[k] + rest[k + 1]);
  }
  // 相手局
  let callIdx = -1;
  for (let k = 0; k < rest.length; k++) if (LOG_MODES.indexOf(rest[k]) < 0 && LOG_CALL_RE.test(rest[k])) { callIdx = k; break; }
  // モード（知っている語。なければ、英字だけの語）
  let modeIdx = -1;
  for (let k = 0; k < rest.length; k++) if (k !== callIdx && LOG_MODES.indexOf(rest[k]) >= 0) { modeIdx = k; break; }
  if (modeIdx < 0) for (let k = 0; k < rest.length; k++) if (k !== callIdx && /^[A-Z][A-Z0-9\-]{1,5}$/.test(rest[k]) && !/\d[A-Z]/.test(rest[k])) { modeIdx = k; break; }
  if (callIdx < 0) {
    // 呼出符号の形をしていない（誤記など）：英字を含む語のうち、モード以外の最初の語
    for (let k = 0; k < rest.length; k++) if (k !== modeIdx && /[A-Z]/.test(rest[k]) && /\d/.test(rest[k]) && !LOG_BAND_RE.test(rest[k])) { callIdx = k; break; }
    // 数字のない呼出符号（数字の0が英字のOになっている JROAZO など）。審査で無効な呼出符号（B）にする
    if (callIdx < 0) for (let k = 0; k < rest.length; k++) if (k !== modeIdx && LOG_MODES.indexOf(rest[k]) < 0 && /^[A-Z][A-Z0-9\/]{3,}$/.test(rest[k]) && rest[k] !== 'DUP') { callIdx = k; break; }
  }
  if (callIdx < 0) return { error: '相手局の呼出符号が見つかりません' };
  if (modeIdx < 0) return { error: 'モード（FM・SSB・CW など）が見つかりません' };
  // バンド：モードのすぐ前、なければすぐ後の、アマチュアバンドの周波数の数字（得点の「1」やRSTの「599」はバンドにしない）
  let bandIdx = -1;
  [modeIdx - 1, modeIdx + 1].forEach(function (k) {
    if (bandIdx < 0 && k >= 0 && k < rest.length && k !== callIdx && isBandToken(rest[k])) bandIdx = k;
  });
  // アマチュアバンドの周波数でない数字（例：「200」）がモードの隣にあるときは、バンドの書き間違いとして読み、審査で対象バンド外（O）にする
  let badBand = false;
  if (bandIdx < 0) {
    [modeIdx - 1, modeIdx + 1].forEach(function (k) {
      if (bandIdx < 0 && k >= 0 && k < rest.length && k !== callIdx && bandTokenMHz(rest[k]) != null) { bandIdx = k; badBand = true; }
    });
  }
  if (bandIdx < 0) return { error: 'バンド（周波数）が見つかりません' };
  const mode = rest[modeIdx], cw = mode === 'CW';
  // SWL の行：送信局のすぐ次が、もう1つの呼出符号（相手局）。そのあとは RST と送信局のナンバー（RST を消した書き方も読む）、マルチ、得点（No.218）
  const pk = callIdx + 1;
  if (pk < rest.length && pk !== modeIdx && pk !== bandIdx && LOG_MODES.indexOf(rest[pk]) < 0 && LOG_CALL_RE.test(rest[pk])) {
    const sx = rest.filter(function (t, k) { return k !== callIdx && k !== pk && k !== modeIdx && k !== bandIdx && (/^(\d+[A-Z]*|-|\*|DUP)$/.test(t) || LOG_FUSED_NAME_RE.test(t) || abbrevNumberToken(rest, k) || LOG_TOWN_RE.test(t)); });
    let j = 0, got = { rst: '', no: '' };
    if (sx[0] != null) {
      if (LOG_RST_RE.test(sx[0]) && sx[1] != null && (LOG_NUMBER_RE.test(sx[1]) || LOG_TOWN_RE.test(sx[1]))) { got = { rst: sx[0], no: sx[1] }; j = 2; }
      else {
        j = 1;
        const n = cw ? 3 : 2, m = /^(\d+)([A-Z]*)$/.exec(sx[0]);
        got = m && m[1].length > n && LOG_RST_RE.test(m[1].substring(0, n)) ? { rst: m[1].substring(0, n), no: m[1].substring(n) + m[2] } : { rst: '', no: sx[0] };
      }
    }
    const sl = sx.slice(j), heard = splitNumber(got.no);
    let smlt = '', spts = '';
    if (sl.length >= 2) { smlt = sl[0]; spts = sl[1]; } else if (sl.length === 1) { if (/^(\d|DUP)$/.test(sl[0])) spts = sl[0]; else smlt = sl[0]; }
    const sq = { date: date, time: time, band: rest[bandIdx], mode: mode, call: rest[callIdx], swl: true, swlPartner: rest[pk],
      sentRst: '', sentNo: '', sentPower: '', rcvdRst: got.rst, rcvdNo: heard.no, rcvdPower: heard.power, mlt: smlt, pts: spts };
    if (yearGuessed) sq.yearGuessed = true;
    if (badBand) sq.badBand = true;
    return sq;
  }
  // 残り（ナンバー・マルチ・得点）。2つ目からの呼出符号らしい語（運用者）や文字の語（メモ）は除く
  const ex = rest.filter(function (t, k) {
    if (k === callIdx || k === modeIdx || k === bandIdx) return false;
    return /^(\d+[A-Z]*|-|\*|DUP)$/.test(t) || LOG_FUSED_NAME_RE.test(t) || abbrevNumberToken(rest, k) || LOG_TOWN_RE.test(t) || (k > callIdx && LOG_GRID_RE.test(t));
  });
  let e = 0;
  const rstOnly = !!(opts && opts.rstOnly);
  // opts.grid：ナンバーがグリッドロケーターで、グリッドを交換しなくてもよいコンテスト（ACC ロケーター。No.310・J4）。「59 PM95RP」「59」「59 -」「PM95RP」
  const gridOnly = !!(opts && opts.grid);
  const foreign = !/^(J[A-S]|7[J-N]|8[J-N])\d/.test(String(rest[callIdx] || '').split('/').sort(function (a, b) { return b.length - a.length; })[0] || '');
  const takeNumber = function () {
    const t = ex[e];
    if (t == null) return null;
    if (gridOnly) {
      e += 1;
      if (t === '-') return { rst: '', no: '' };
      if (LOG_RST_RE.test(t)) {
        if (ex[e] != null && LOG_GRID_RE.test(ex[e])) { e += 1; return { rst: t, no: ex[e - 1] }; }
        if (ex[e] === '-') e += 1;
        return { rst: t, no: '' };
      }
      return { rst: '', no: t };
    }
    if (rstOnly) {
      const rm = /^([1-5][1-9][1-9]?)([A-Z]*)$/.exec(t);
      e += 1;
      if (rm && !rm[2] && ex[e] != null && /^[A-Z]{1,3}$/.test(ex[e])) { e += 1; return { rst: rm[1], no: ex[e - 1] }; } // 「59 YL」と空けた書き方
      return rm ? { rst: rm[1], no: rm[2] } : { rst: '', no: t };
    }
    // 海外局との交信（RS(T) だけを交換。宮崎の大陸のマルチ。H1。No.276）：送ったナンバーのあとの RS(T) は、受けた RS(T) だけ（ナンバーは空）。
    // そのあとが数字で始まらない語（マルチの欄の「AS」など）なら、それはマルチの欄（No.286）
    if (foreign && e > 0 && LOG_RST_RE.test(t) && !(ex[e + 1] != null && /^\d/.test(ex[e + 1]))) { e += 1; return { rst: t, no: '' }; }
    if (LOG_RST_RE.test(t) && ex[e + 1] != null && (LOG_NUMBER_RE.test(ex[e + 1]) || LOG_TOWN_RE.test(ex[e + 1]) || LOG_GRID_RE.test(ex[e + 1]) || /^[A-Z]{1,3}\d+[A-Z0-9]*$/.test(ex[e + 1]) ||
      (/^[A-Z]{4,6}$/.test(ex[e + 1]) && ex[e + 1] !== 'DUP' && LOG_MODES.indexOf(ex[e + 1]) < 0))) { e += 2; return { rst: t, no: ex[e - 1] }; } // 英字だけの4〜6字（TKAB・OTGM。No.317）
    e += 1;
    const n = cw ? 3 : 2;
    const m = /^(\d+)([A-Z]*)$/.exec(t);
    if (m && m[1].length > n && LOG_RST_RE.test(m[1].substring(0, n))) return { rst: m[1].substring(0, n), no: m[1].substring(n) + m[2] };
    // RS(T) と番号と、記号やかな・漢字の入った名前がくっついた語（6mAM の「5910FT-991AM」「5920TS600改」。No.321）：頭の RS(T) を分ける
    const mx = /^(\d+)(.*[^0-9A-Z].*)$/.exec(t);
    if (mx && mx[1].length > n && LOG_RST_RE.test(mx[1].substring(0, n))) return { rst: mx[1].substring(0, n), no: mx[1].substring(n) + mx[2] };
    return { rst: '', no: t };
  };
  // 見出しの列で、送ったナンバー・受けたナンバーの欄が空と分かっているときは、その欄を空にして残りを順に読む
  const none = { rst: '', no: '' };
  const sentX = fields && fields.sent ? none : takeNumber();
  const rcvdX = fields && fields.rcvd ? none : takeNumber();
  if (!sentX || !rcvdX || (!sentX.no && !rcvdX.no && !rstOnly && !gridOnly)) return { error: '項目が足りません（送信・受信のナンバーが見つかりません）' };
  const left = ex.slice(e);
  let mlt = '', pts = '';
  if (left.length >= 2) { mlt = left[0]; pts = left[1]; }
  else if (left.length === 1) { if (/^(\d|DUP)$/.test(left[0])) pts = left[0]; else mlt = left[0]; }
  const sent = splitNumber(sentX.no), rcvd = splitNumber(rcvdX.no);
  const q = {
    date: date, time: time, band: rest[bandIdx], mode: mode, call: rest[callIdx],
    sentRst: sentX.rst, sentNo: sent.no, sentPower: sent.power,
    rcvdRst: rcvdX.rst, rcvdNo: rcvd.no, rcvdPower: rcvd.power,
    mlt: mlt, pts: pts
  };
  if (yearGuessed) q.yearGuessed = true;
  if (badBand) q.badBand = true;
  return q;
}

/**
 * 電文の形のログ（settingsParseOsoLog の戻り値）を、parseJarlLog の戻り値と同じ形にする（No.347）。
 * 交信の行は、ナンバーの欄を空にし、電文（sentMsg・rcvdMsg）・レピータ（repeater）・電力（power）を足す。line は空（ナンバーの読み直しをしない）
 */
function osoParsedLog(oso) {
  const res = { version: 'R2.0', summary: oso.summary || {}, logType: SETTINGS_OSO_LOG_TYPE, qsos: [], problems: [], columns: null, missingSent: [], missingRcvd: [], oso: true };
  (oso.errors || []).forEach(function (m) { res.problems.push({ level: '不備', message: m }); });
  (oso.qsos || []).forEach(function (q) {
    const d = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/.exec(toHankaku(String(q.date || '')).trim());
    const t = /^(\d{1,2}):?(\d{2})$/.exec(toHankaku(String(q.time || '')).trim());
    const pad = function (n) { return (+n < 10 ? '0' : '') + (+n); };
    res.qsos.push({ lineNo: q.line, line: '', date: d ? d[1] + '-' + pad(d[2]) + '-' + pad(d[3]) : String(q.date || ''), time: t ? pad(t[1]) + ':' + t[2] : String(q.time || ''),
      band: String(q.band || ''), mode: String(q.mode || '').toUpperCase(), call: String(q.call || ''),
      sentRst: String(q.sentRst || ''), sentNo: '', sentPower: '', rcvdRst: String(q.rcvdRst || ''), rcvdNo: '', rcvdPower: '', mlt: '', pts: '',
      sentMsg: String(q.sentMsg || ''), rcvdMsg: String(q.rcvdMsg || ''), repeater: String(q.repeater || ''), power: String(q.power || '') });
  });
  return res;
}

/** ナンバーの語：数字（後ろに英字が付いてもよい。「09M」「02C」）か、英字だけの略符号（1〜3字。秋田の「AK」、鶴見川の「X」。No.241） */
const LOG_NUMBER_RE = /^(\d+[A-Z]*|[A-Z]{1,3})$/;

/** グリッドロケーターのナンバーの語（4桁 PM95・6桁 PM95RP。前に印が付いてもよい：ACC のメンバー局の「MPM95RP」。No.310・J4） */
const LOG_GRID_RE = /^[A-Z]{0,2}[A-R]{2}\d{2}(?:[A-X]{2})?$/;

/** 町村名を漢字・かなで書いたナンバーの語：2〜3桁の数字のあとに漢字・かな（ふるさとの「13日の出町」。No.264）。数字のあとの最初の字が英数字でないものだけ */
const LOG_TOWN_RE = /^\d{2,3}[^\x00-\x7F]\S*$/;

/**
 * rest[k] が、英字だけの略符号のナンバー（秋田の「AK」、静岡の「FE」、鶴見川の「X」。No.241）として読める語か。
 * 英字だけの語はメモや電力記号のこともあるので、すぐ前が RS(T)（「59 AK」）か、すぐ前が略符号で、その前が RS(T)（「59 NS NS」のマルチの欄）のときだけ。
 * モードの語・DUP・バンドの語は除く
 */
/** RS(T)＋番号＋送信機の名前がくっついた語（6mAM の「5910FT-991AM」「5920TS600改」。No.321）。記号か、かな・漢字が入る */
const LOG_FUSED_NAME_RE = /^[1-5][1-9][1-9]?\d+[A-Z0-9]*[^0-9A-Z:\/.][^\s]*$/;

function abbrevNumberToken(rest, k) {
  const t = rest[k];
  // 英字で始まり数字の入った略符号（京都の「W10603」「C02AB」「G03A」。No.305・J6）：すぐ前が RS(T) のときだけ
  if (/^[A-Z]{1,3}\d+[A-Z0-9]*$/.test(t) && k >= 1 && LOG_RST_RE.test(rest[k - 1]) && !LOG_BAND_RE.test(t) && !LOG_GRID_RE.test(t)) return true;
  // 英字だけの略符号：すぐ前が RS(T) なら 6字まで（京都の府外局「TKAB」・十勝の「OTGM」。No.317）、そうでなければ 3字まで
  if (!/^[A-Z]{1,6}$/.test(t) || t === 'DUP' || LOG_MODES.indexOf(t) >= 0 || LOG_BAND_RE.test(t)) return false;
  if (k >= 1 && LOG_RST_RE.test(rest[k - 1])) return true;
  if (t.length > 3) return false;
  return k >= 2 && /^[A-Z]{1,3}$/.test(rest[k - 1]) && LOG_RST_RE.test(rest[k - 2]) && LOG_MODES.indexOf(rest[k - 1]) < 0;
}

/** 1行（文字列）を読む（前の版との互換。テストなどで使う） */
function parseJarlQsoLine(s, defaultYear) {
  return parseJarlQsoTokens(splitLogTokens(toHankaku(s).trim()), defaultYear);
}

/** '09M' → {no:'09', power:'M'} */
function splitNumber(s) {
  const m = /^(\d+)([A-Z]*)$/i.exec(String(s || ''));
  return m ? { no: m[1], power: m[2].toUpperCase() } : { no: String(s || '').toUpperCase(), power: '' };
}

// ===== 05_intake.js =====
/**
 * メール受付の中身（GASとNodeの両方で動く部分）
 *   ・メール本文からログを取り出す
 *   ・件名の呼出符号を調べる
 *   ・1つの提出ログを評価して、状態（受付済み・不備あり・受付不可・締切後）と不備の内容を決める
 *   ・同じ局の提出が複数あるとき、どれを採用するかを決める
 * Gmail・ドライブ・スプレッドシートを使う部分は 96_gas_intake.js にある。
 */

const INTAKE_STATUS = {
  OK: '受付済み',          // 不備なし
  PROBLEM: '不備あり',     // 不備はあるが審査はできる（仮に採用し、再提出を頼む）
  REJECT: '受付不可',      // 件名に呼出符号がない・呼出符号が読めない・交信がない・ログが見つからない（採用しない）
  LATE: '締切後'           // 締切より後に届いた（委員会が「採用」にしない限り採用しない）
};

/**
 * 半角で書くべきサマリーシートの項目（タグ → 返信に出す名前）。参加種目コードは別に調べる。
 * 住所・氏名・署名・宣誓文・意見欄・コンテスト名などは日本語で書くので対象外。
 * SCORE は R1.0 の <SCORE BAND=…>（バンドごとの得点）。
 */
const HANKAKU_TAGS = {
  CALLSIGN: '呼出符号', OPCALLSIGN: 'ゲストオペの呼出符号', TOTALSCORE: '総得点', EMAIL: 'メールアドレス',
  POWER: '空中線電力', DATE: '宣誓の日付', TEL: '電話番号', REGCLUBNUMBER: '登録クラブ番号',
  LICENSEDATE: '局免許年月日', AGE: '年齢', FDCOEFF: '局種係数', MULTIOPLIST: 'マルチオペの運用者', SCORE: 'バンドごとの得点'
};

/**
 * 半角で書くべき文字が全角で入っているか：全角の数字・英字、＠．－／：，＋＿＃、全角の空白。
 * 日本語の文で普通に使う全角のかっこ（）や読点などは見ない（電話番号の「（自宅）」などで不備にしないため）。
 */
function hasZenkaku(s) {
  return /[０-９Ａ-Ｚａ-ｚ＠．－／：，＋＿＃\u3000]/.test(String(s || ''));
}

/** 文中から日本の呼出符号らしいものを取り出す（大文字・半角にして、移動表示つきのまま返す） */
function findCallsInText(text) {
  const s = toHankaku(text).toUpperCase();
  const re = /(?:^|[^A-Z0-9])((?:J[A-S]|7[J-N]|8[J-N])[0-9][A-Z]{1,4}(?:\/[0-9A-Z]{1,4})?)(?![A-Z0-9])/g;
  const out = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
    re.lastIndex = m.index + m[0].length;
  }
  return out;
}

/**
 * 本文などの文字列から <SUMMARYSHEET> 〜 </LOGSHEET> を取り出す。なければ null。
 * Cabrillo 形式（No.270）は START-OF-LOG: 〜 END-OF-LOG: を取り出す（JARL 形式があればそちら）
 */
function extractLogFromText(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const start = src.search(/<SUMMARYSHEET\b/i);
  if (start < 0) {
    const cs = src.search(/^[ \t]*START-OF-LOG[ \t]*:/im);
    if (cs < 0) return null;
    const crest = src.substring(cs);
    const cend = /^[ \t]*END-OF-LOG[ \t]*:?[^\n]*$/im.exec(crest);
    return cend ? crest.substring(0, cend.index + cend[0].length) : crest;
  }
  const rest = src.substring(start);
  const end = /<\/LOGSHEET\s*>/i.exec(rest);
  return end ? rest.substring(0, end.index + end[0].length) : rest;
}

/**
 * 海外局（日本の呼出符号でない局）との交信か。審査の q.foreign（20_judge.js）と同じ決め方：
 * 呼出符号の形で、日本の呼出符号でなく、「規約_マルチ」に大陸を数える局区分があるコンテスト（宮崎。H1）だけ
 */
function intakeIsForeign_(call, cfg) {
  const full = normalizeCall(call).full;
  return /^[A-Z0-9]{1,3}\d[A-Z]{1,4}(\/[A-Z0-9]+)?$/.test(full) && !settingsIsJapaneseCall(full) &&
    Object.keys(cfg.multiRules || {}).some(function (k) { return cfg.multiRules[k] && cfg.multiRules[k].continents; });
}

/** 文字列にログ（サマリーシート、または Cabrillo 形式の START-OF-LOG:）が入っているか */
function looksLikeLog(text) {
  const t = String(text || '');
  return /<SUMMARYSHEET\b/i.test(t) || /^[ \t]*START-OF-LOG[ \t]*:/im.test(t);
}

/**
 * 種目コードの後ろ（前）に種目の名前を続けて書いたコードから、種目を決める（エスカルゴの「3 移動局」。No.306）。
 * そろえたコード（settingsNormalizeCategoryCode。空白を除く）が「種目コード＋名前の一部」か「名前＋種目コード」で、
 * 名前の部分に日本語が入っていて、当たる種目が1つだけのとき、その種目（{code, name}）。なければ null。
 * 審査（resolveDeclaredCategory）も同じ読み方にするときは、この関数を使う
 */
function categoryCodeWithName(cfg, raw) {
  const k = settingsNormalizeCategoryCode(raw);
  if (!k) return null;
  const hits = (cfg.categories || []).filter(function (c) {
    const cc = settingsNormalizeCategoryCode(c.code), nn = settingsNormalizeCategoryCode(c.name);
    if (!cc || !nn || k.length <= cc.length) return false;
    let rest = '';
    if (k.indexOf(cc) === 0) rest = k.slice(cc.length);
    else if (k.slice(-cc.length) === cc) rest = k.slice(0, k.length - cc.length);
    else return false;
    rest = rest.replace(/^[:：()（）\[\]「」]+|[:：()（）\[\]「」]+$/g, '');
    return /[^\x00-\x7f]/.test(rest) && nn.indexOf(rest) >= 0;
  });
  const codes = hits.map(function (c) { return c.code; }).filter(function (c, i, a) { return a.indexOf(c) === i; });
  return codes.length === 1 ? { code: codes[0], name: hits[0].name } : null;
}

/**
 * 1つの提出ログを評価する。
 *   parsed      : parseJarlLog の戻り値
 *   info        : {subject, receivedMinutes, deadlineMinutes(null可)}
 *   cfg         : コンテスト設定（configJa0Vhf2026 の形）
 * 戻り値: {call(正規化), callText, callRaw（サマリーに書かれたままの呼出符号）, category, section（開催部門。開催部門のないコンテストは ''）, qsoCount, declaredTotal, status,
 *          problems:[{level,message}], judgeable}
 */
function evaluateSubmission(parsed, info, cfg) {
  const problems = parsed.problems.slice();
  const s = parsed.summary;
  // Cabrillo 形式のログ（No.269・No.270）：種目コードは審査と同じ決め方（20_judge.js の cabrilloCategoryCode。「CATEGORY:」の行、なければ「SOAPBOX:」）
  const cab = parsed.format === 'cabrillo';
  const cabCat = cab ? cabrilloCategoryCode(s, cfg) : null;
  const codeRaw = String(cab ? cabCat.code : s.CATEGORYCODE || '').trim();
  // 種目コードを審査と同じ順で決める（20_judge.js の resolveDeclaredCategory。No.288・No.295）。読み替えたら、不備・注意にはせず「情報」で残す
  //   1. 日本語・全角・空白の入ったコードをそろえて種目表の書き方にする（オール千葉の「Ｘ－ＱＲＰ　ＣＷ」→「X-QRP CW」。I5）
  //   2. 同じ種目コードを開催部門で読み替える（JA9 HF の S19 → PS19。No.287）
  //   3. コードの欄が「管内」「管外」などのとき、種目名の欄（CATEGORYNAME）の語で決める（胆振日高。I4）
  const dc = resolveDeclaredCategory(cfg, { CATEGORYCODE: codeRaw, CATEGORYNAME: s.CATEGORYNAME || '' }, parsed.qsos);
  let code = String(dc.code || '').trim();
  // 種目コードの後ろに種目の名前を続けて書いたもの（エスカルゴの「3 移動局」。categoryCodeWithName。No.306）
  // 審査の resolveDeclaredCategory が先に読み替えたとき（No.316）は dc.withName に入る（No.318）
  let withName = dc.withName || null;
  if (code && !categoriesOfCode(cfg, code).length && cfg.checklogCodes.indexOf(code) < 0) {
    withName = categoryCodeWithName(cfg, codeRaw);
    if (withName) code = withName.code;
  }
  // 種目表にないコード（「規約_基本」の「種目表にないコードのときの種目」。オール岐阜。settingsFallbackCategory。No.301・No.302）：不備にせず読み替える。
  // 審査は局区分（送ったナンバーなど）で G-SM・X-SM のどちらかに決めるが、受付では局区分が分からないので、局区分ごとの種目が1つにまとまればそれ、
  // 分かれれば種目コードは書かれたまま（審査で決める）にして、「情報」で読み替え先を知らせる
  let fallbackNote = '';
  const fbs = code && !categoriesOfCode(cfg, code).length && cfg.checklogCodes.indexOf(code) < 0 ?
    (cfg.fallbackCategories || []).map(function (x) { return settingsFallbackCategory(cfg, x.cls, code); }).filter(function (c) { return c; }) : [];
  if (fbs.length) {
    const fcodes = fbs.map(function (c) { return c.code; }).filter(function (c, i, a) { return a.indexOf(c) === i; });
    if (fcodes.length === 1) {
      fallbackNote = '種目コード「' + codeRaw + '」は種目表にないので、規約により ' + fcodes[0] + ' として受け付けました';
      code = fcodes[0];
    } else {
      fallbackNote = '種目コード「' + codeRaw + '」は種目表にないので、規約により局区分に合う種目（' +
        fbs.map(function (c) { return c.cls + 'は ' + c.code; }).join('、') + '）として受け付けました（どちらになるかは審査で決めます）';
    }
  }
  const codeOriginal = code && code !== codeRaw.toUpperCase() ? codeRaw : '';
  const codeNote = fallbackNote ? fallbackNote : !codeOriginal ? '' : dc.resolution ? '種目コード「' + codeRaw + '」は、' + dc.resolution.section + 'の ' + codeRaw + '（' + code + '）として受け付けました'
    : withName ? '種目コード「' + codeRaw + '」は、' + code + '（' + withName.name + '）として受け付けました'
    : dc.byName ? '種目コードの欄「' + codeRaw + '」と種目名の欄「' + String(s.CATEGORYNAME || '').trim() + '」から、種目 ' + code + ' として受け付けました'
    : '種目コード「' + codeRaw + '」は、' + code + ' として受け付けました';
  // AJD の種目（規約_種目の「AJD」。11_settings.js の categoryIsAjd）：サマリーの得点欄には完成時刻（「10:35」など）を書く。時刻でも不備にしない。
  // 完成しなかった局も参加はしたので、空なら注意にする（受付担当の案。指示書_島根のAJD部門 の 3. の 4.・6.。申し送り No.235）
  const ajd = categoriesOfCode(cfg, code).some(categoryIsAjd);
  if (ajd) {
    for (let i = problems.length - 1; i >= 0; i--) {
      if (problems[i].level === '不備' && /（TOTALSCORE）が記入されていません$/.test(problems[i].message)) {
        problems[i] = { level: '注意', message: 'AJD 部門の得点欄に、完成時刻（TOTALSCORE）が書かれていません。完成しなかったときは空でかまいません（完成時刻は審査で求めます）' };
      }
    }
  }
  // SWL の種目（規約_種目の「SWL」。11_settings.js の categoryIsSwl）：サマリーの呼出符号の欄は、SWL番号（例 JA0-12345）・呼出符号・氏名のどれでもよい。
  // 呼出符号の形を確かめず、書かれたまま使う（指示書_SWL部門 の 3. の 2.・4.2。申し送り No.217）
  const swl = categoriesOfCode(cfg, code).some(categoryIsSwl);
  // 呼出符号の後ろの「-2」などは、2つ目の種目の目印（兵庫の規約）。プログラムでは無視する（指示書_1局が2つの種目に出る の 3. の 4.）
  // 呼出符号の後ろの印（静岡の /QRP・/Q・/2Q。「規約_基本」の「呼出符号の後ろの印」cfg.callMarks）も外して読む（審査と同じ。申し送り No.254）
  const call = swl ? swlCall_(s.CALLSIGN) : normalizeCall(stripCallMarks_(s.CALLSIGN || '', cfg));
  const add = function (lv, m) { problems.push({ level: lv, message: m }); };

  if (s.CALLSIGN && !call.valid) add('不備', '呼出符号「' + s.CALLSIGN + '」の形式が正しくありません');
  // 半角で書くべき項目に全角の英数字・記号が入っていないか（参加種目コードは下で別に調べる）
  Object.keys(s).forEach(function (key) {
    const tag = key.split(' ')[0];
    if (!HANKAKU_TAGS[tag] || !hasZenkaku(s[key])) return;
    if (swl && tag === 'CALLSIGN') return; // SWL は氏名（日本語）でもよい
    const label = ajd && tag === 'TOTALSCORE' ? '完成時刻（得点欄）' : HANKAKU_TAGS[tag]; // AJD の得点欄は完成時刻
    const han = String(s[key]).replace(/[０-９Ａ-Ｚａ-ｚ＠．－／：，＋＿＃]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    }).replace(/\u3000/g, ' ');
    add('不備', label + '「' + s[key] + '」に全角の文字が入っています。' +
      label + 'が全角文字になっていませんか？（半角の「' + han + '」で書いてください）');
  });
  // ログ部（交信データ）の全角
  // 漢字・かなの町村名（ふるさとなど）を書いた行は、日本語入力で入りやすい全角の空白を見ない（ログの読み取りは全角の空白も区切りとして読む）
  const KANA_KANJI = /[\u3041-\u3096\u30A1-\u30FA\u30FC\u4E00-\u9FFF々]/;
  // ナンバーの後ろに「どんな文字でも」の自由な部分を付けるコンテスト（6mAM の送信機の名前「ＦＴ９９１ＡＭ」「TS600改」。K4。No.322）は、
  // 全角・半角どちらでもよいので、呼出符号より後ろ（ナンバー）は全角を見ない
  const anyTail = ((cfg && cfg.numberTailShapes) || []).indexOf(SETTINGS_ANY_TAIL) >= 0;
  const zLines = parsed.qsos.filter(function (q) {
    let line = String(q.line || '');
    if (anyTail && q.call) {
      const at = line.toUpperCase().indexOf(String(q.call).toUpperCase());
      if (at >= 0) line = line.slice(0, at + String(q.call).length);
    }
    return hasZenkaku(KANA_KANJI.test(line) ? line.replace(/\u3000/g, ' ') : line);
  }).map(function (q) { return q.lineNo + '行目'; });
  // 町村名を漢字・かなで書いた交信（受け付ける。照合が「要確認」になりやすいことを知らせる）
  const kanjiNoLines = parsed.qsos.filter(function (q) {
    return KANA_KANJI.test(String(q.sentNo || '') + String(q.rcvdNo || ''));
  }).map(function (q) { return q.lineNo; });
  // 送信機の名前（「TS600改」「自作」。anyTail）や、ナンバーの読み替え・数字でないナンバーのコンテスト（香川の「高松市」。nonNumericReview）では、
  // 漢字・かなは決まった書き方なので知らせない（No.322）
  if (kanjiNoLines.length && !anyTail && !cfg.nonNumericReview) {
    add('注意', 'ナンバーを漢字・かなで書いた交信が ' + kanjiNoLines.length + ' 行あります（' + lineRangesText(kanjiNoLines) +
      '）。このまま受け付けますが、相手局がローマ字で書いていると、照合で委員の確認が要ることがあります。町村名はローマ字で書くと照合が確かになります');
  }
  if (zLines.length) {
    add('不備', 'ログシートの交信データ ' + zLines.length + ' 行に全角の文字が入っています（' +
      zLines.slice(0, 5).join('、') + (zLines.length > 5 ? ' ほか' : '') + '）。交信データが全角文字になっていませんか？（日付・時刻・呼出符号・ナンバーなどは半角で書いてください）');
  }
  if (cab) {
    // 受け付けないコンテストに届いた Cabrillo（「規約_基本」の「Cabrillo 形式のログも受け付ける」が「しない」・空）
    if (!cfg.acceptCabrillo) {
      add('不備', 'このコンテストは Cabrillo 形式のログを受け付けていません。JARL 形式（サマリーシートとログシート）で出し直してください');
    }
    if (!code) add('不備', '種目コードが書かれていません。種目コードを CATEGORY: に書いてください');
    else if (cabCat.from === 'SOAPBOX') {
      add('注意', '種目コード（' + code + '）が CATEGORY: の行になかったので、SOAPBOX: から読みました。次からは、種目コードを CATEGORY: に書いてください');
    }
  }
  if (code && !fallbackNote && cfg.checklogCodes.indexOf(code) < 0 &&
      !cfg.categories.some(function (c) { return c.code === code; })) {
    let msg = '参加種目コード「' + code + '」は、このコンテストの種目にありません。' + (cab ? '種目コードを CATEGORY: に書いてください。' : '');
    // 全角の英数字が入っているときは、全角になっていないか尋ねる
    const han = toHankaku(code).toUpperCase().replace(/\s+/g, '');
    if (han !== code.replace(/\s+/g, '')) {
      const ok = cfg.checklogCodes.indexOf(han) >= 0 || cfg.categories.some(function (c) { return c.code === han; });
      msg += '参加種目コードが全角文字になっていませんか？' + (ok ? '（半角の「' + han + '」で書いてください）' : '（半角の英数字で書いてください）');
    }
    add('不備', msg);
  }
  // 開催部門（開催部門のあるコンテストだけ。審査の judgeContestSections と同じ決め方：intakeSection）
  const sec = intakeSection(parsed, cfg, code);
  if (codeNote) problems.push({ level: '情報', message: codeNote });
  const knownCode = !code || !!fallbackNote || cfg.checklogCodes.indexOf(code) >= 0 || cfg.categories.some(function (c) { return c.code === code; });
  if (sec.unknown && knownCode) {
    add('不備', '参加種目コード「' + (code || '（空欄）') + '」は、どの開催部門（' + cfg.sections.map(function (x) { return x.name; }).join('・') +
      '）の種目にも当たりません。参加した開催部門の種目コードで書いてください');
  }
  // 種目にモードがあれば（電信の種目など）、ほかのモードの交信を知らせる（審査で得点に入れないので、不備にはしない。No.146 の 2a）。
  // 同じ種目コードが管内局と管外局の2つの種目にあるとき（No.204）は、受付では局区分が分からないので、2つのモードが同じときだけ確かめる
  const cats = categoriesOfCode(cfg, code); // 11_settings.js
  const cat = cats.length && cats.every(function (c) { return c.mode === cats[0].mode; }) ? cats[0] : null;
  if (cat && cat.mode) {
    const other = parsed.qsos.filter(function (q) {
      if (settingsIsIgnoredMode(cfg, q.mode)) return false; // 数えないモード（FT8 など。H4）は下で別に知らせる
      const m = intakeModeClass(q, cfg); return m && m !== cat.mode;
    }).map(function (q) { return q.lineNo; });
    if (other.length) {
      add('注意', '参加種目「' + code + '」は' + cat.mode + 'の種目ですが、' + cat.mode + 'でない交信が ' + other.length + ' 行あります（' +
        lineRangesText(other) + '）。この交信は得点に入りません');
    }
  }

  // 交信の行の形：SWL の行（6つ目が呼出符号の形：送信局・相手局・RST・送信局のナンバー）と、ふつうの行（6つ目が RST）がまじっていないか
  const swlLines = [], normalLines = [];
  parsed.qsos.forEach(function (q) { (isSwlLine(q.line) ? swlLines : normalLines).push(q.lineNo); });
  if (swl && normalLines.length) {
    add('不備', 'SWL の種目（' + code + '）ですが、ふつうの交信の形の行が ' + normalLines.length + ' 行あります（' + lineRangesText(normalLines) + '）。' +
      'SWL のログは、1行に「日付・時刻・バンド・モード・送信局（ナンバーを送った局）・相手局・RST・送信局のナンバー」の順に書いてください');
  } else if (!swl && code && swlLines.length && parsed.qsos.length) {
    add('不備', 'SWL（受信）の形の行が ' + swlLines.length + ' 行あります（' + lineRangesText(swlLines) + '）。' +
      'SWL として参加するときは SWL の種目コードで、アマチュア局として参加するときは、相手局・送ったRSTとナンバー・受けたRSTとナンバーの順で書いてください');
  }

  // 件名の呼出符号（必須。なければ受付不可）。SWL は件名に呼出符号がなくてもよい（SWL番号・氏名で出すことがあるため）
  const ignore = contestNameCallLikes(cfg);
  const subjCalls = findCallsInText(info.subject || '').filter(function (c) { return ignore.indexOf(contestNameKey(c)) < 0; });
  const noSubjectCall = subjCalls.length === 0 && !swl;
  if (noSubjectCall) {
    add('不備', '件名に呼出符号が書かれていないため、受け付けられません（件名に貴局の呼出符号を入れて、もう一度送ってください）');
  } else if (call.valid && subjCalls.length && !subjCalls.some(function (c) { return normalizeCall(c).base === call.base; })) {
    add('注意', '件名の呼出符号（' + subjCalls.join('、') + '）と、ログの呼出符号（' + call.full + '）が違います');
  }

  // コンテスト名（審査と同じ照合：20_judge.js の contestNameMatches。「ＪＡφ－ＶＨＦ」も「JA0VHF」として比べ、
  // contestNameKeywords は全部、contestNameAnyOf はまとまりごとにどれか1つが入っていればよい。申し送り No.144）
  if (s.CONTESTNAME && !contestNameMatches(s.CONTESTNAME, cfg)) {
    add('注意', 'コンテスト名「' + s.CONTESTNAME + '」が、このコンテストと違う可能性があります');
  }

  // 送ったナンバー・受けたナンバーの欄が空の交信（列の位置がそろった形のログだけ分かる。04_parser.js の missingSent・missingRcvd）。
  // 書類の不備として出し直しを頼む（申し送り No.99。文はユーザーが決めた）。得点の欄が空・マルチが「-」は、注意も出さない
  // 海外局との交信（H1。審査の q.foreign と同じ決め方：intakeIsForeign_）は RS(T) だけを交換するので、受けたナンバーが空でも不備にしない（No.277）
  const foreignLines = parsed.qsos.filter(function (q) { return intakeIsForeign_(q.call, cfg); }).map(function (q) { return q.lineNo; });
  [['送信', parsed.missingSent], ['受信', (parsed.missingRcvd || []).filter(function (n) { return foreignLines.indexOf(n) < 0; })]].forEach(function (m) {
    if (swl || !m[1] || !m[1].length) return; // SWL の行は欄の並びが違う（審査で読む）
    add('不備', m[0] + 'ナンバーに不備があります（' + lineRangesText(m[1]) + '）。直したログを出し直してください。' +
      '出し直しがない場合は、委員会の判断で失格になることがあります');
  });

  // 数えないモード（「規約_基本」の「数えないモード」。FT8 など。H4）の交信：不備にせず、得点に入らないことを知らせる（審査で参加種目外にする。No.277）
  const ignoredLines = parsed.qsos.filter(function (q) { return settingsIsIgnoredMode(cfg, q.mode); });
  if (ignoredLines.length) {
    const ms = ignoredLines.map(function (q) { return toHankaku(String(q.mode || '')).toUpperCase(); })
      .filter(function (m, i, a) { return a.indexOf(m) === i; });
    add('注意', 'このコンテストで数えないモード（' + ms.join('・') + '）の交信が ' + ignoredLines.length + ' 行あります（' +
      lineRangesText(ignoredLines.map(function (q) { return q.lineNo; })) + '）。この交信は得点に入りません');
  }

  // 交信の日時がすべて開催期間外（別の年のログなど）。開催部門が分かれば、その開催部門の開催期間で。時報まで（endExclusive）なら終了の分ちょうどは外
  const periods = sec.section ? cfg.sections.filter(function (x) { return x.name === sec.section; })[0].periods : cfg.periods;
  // バンド（とモード）ごとの時間帯（「規約_時間帯」。cfg.bandTimes。F2）があれば、その時間帯も見る（審査の inBandTime と同じ）
  if (parsed.qsos.length && periods && periods.length) {
    const bt = intakeBandTimes_(cfg);
    const outBand = [];
    const inside = parsed.qsos.some(function (q) {
      const m = jstToMinutes(q.date, q.time);
      return m != null && inPeriods(periods, m, cfg.endExclusive);
    });
    if (!inside) add('注意', '交信の日時がすべて開催期間の外です（別の年や別のコンテストのログではありませんか）');
    else if (bt) {
      parsed.qsos.forEach(function (q) {
        const m = jstToMinutes(q.date, q.time);
        if (m == null || !inPeriods(periods, m, cfg.endExclusive)) return;
        const list = bt.windows(q);
        if (list && !inPeriods(list, m, cfg.endExclusive)) outBand.push(q.lineNo);
      });
      if (outBand.length) {
        add('注意', 'バンド' + (cfg.bandTimes.some(function (x) { return x.mode; }) ? '・モード' : '') + 'ごとの時間帯の外の交信が ' + outBand.length + ' 行あります（' +
          lineRangesText(outBand) + '）。この交信は得点に入りません');
      }
    }
  }

  // 空中線電力の上限（種目の maxPowerW。F6）：サマリーの空中線電力が読めなければ不備（数で書き直してもらう）、上限を超えていれば注意（失格にするかは委員会が決める）
  const maxW = cats.length && cats.every(function (c) { return c.maxPowerW === cats[0].maxPowerW; }) ? cats[0].maxPowerW : null;
  if (maxW != null && maxW !== '') {
    const w = summaryPowerWatts(s.POWER); // 11_settings.js（審査と同じ読み方）
    if (w == null && String(s.POWER || '').trim()) { // 空のときは、ログの読み取りの「空中線電力（POWER）が記入されていません」の不備だけ
      add('不備', '参加種目「' + code + '」は空中線電力の上限（' + maxW + 'W）がある種目ですが、空中線電力「' + s.POWER + '」が読めません。' +
        '<POWER> に、使った空中線電力を「5W」のように数で書いてください');
    } else if (w > +maxW) {
      add('注意', '空中線電力（' + w + 'W）が、参加種目「' + code + '」の上限（' + maxW + 'W）を超えています。規約により失格になることがあります（扱いは委員会が決めます）');
    }
  }

  const judgeable = call.valid && parsed.qsos.length > 0; // SWL は呼出符号の欄が空でなければ valid（swlCall_）
  let status;
  if (noSubjectCall) status = INTAKE_STATUS.REJECT;
  else if (info.deadlineMinutes != null && info.receivedMinutes > info.deadlineMinutes) status = INTAKE_STATUS.LATE;
  else if (!judgeable) status = INTAKE_STATUS.REJECT;
  else if (problems.some(function (p) { return p.level === '不備'; })) status = INTAKE_STATUS.PROBLEM;
  else status = INTAKE_STATUS.OK;

  const tot = String(s.TOTALSCORE || '').trim();
  return {
    call: call, callText: call.full || '', callRaw: String(s.CALLSIGN || '').trim(), category: code, categoryOriginal: codeOriginal, section: sec.section, qsoCount: parsed.qsos.length,
    declaredTotal: /^\d+$/.test(tot) ? +tot : (tot || ''),
    status: status, problems: sortProblems(problems), judgeable: judgeable
  };
}

/** 不備を先、注意を後に並べる */
function sortProblems(list) {
  const order = { '不備': 0, '要確認': 1, '注意': 2, '情報': 3 };
  return list.map(function (p, i) { return { p: p, i: i }; }).sort(function (a, b) {
    return ((order[a.p.level] == null ? 3 : order[a.p.level]) - (order[b.p.level] == null ? 3 : order[b.p.level])) || a.i - b.i;
  }).map(function (x) { return x.p; });
}

/** 不備の内容を「・〜」の行にする */
function problemsText(problems) {
  return problems.map(function (p) { return '・【' + p.level + '】' + p.message; }).join('\n');
}

/**
 * 局ごとに採用する提出を決める。
 * rows: [{key, base(移動表示を除いた呼出符号), receivedAt('YYYY-MM-DD hh:mm:ss'), status, decision('採用'|'不採用'|'')}]
 * 決まり：
 *   decision は adoptDecision()（局の一覧の「採用する受付番号」から）で「採用」「不採用」「」にしたもの
 *   1. 「採用」のものがあれば、そのうち一番新しいもの
 *   2. なければ、「不採用」以外で状態が 受付済み・不備あり のもののうち一番新しいもの（後の提出を採用）
 *   受付不可・締切後は、委員会が「採用」にしない限り採用しない
 * 戻り値: {base: key}
 */
function chooseAdopted(rows) {
  const byBase = {};
  rows.forEach(function (r) { if (r.base) (byBase[r.base] = byBase[r.base] || []).push(r); });
  const out = {};
  Object.keys(byBase).forEach(function (b) {
    const list = byBase[b].slice().sort(function (x, y) { return x.receivedAt < y.receivedAt ? 1 : x.receivedAt > y.receivedAt ? -1 : 0; });
    const forced = list.filter(function (r) { return r.decision === '採用'; })[0];
    const auto = list.filter(function (r) {
      return r.decision !== '不採用' && (r.status === INTAKE_STATUS.OK || r.status === INTAKE_STATUS.PROBLEM);
    })[0];
    const pick = forced || auto;
    if (pick) out[b] = pick.key;
  });
  return out;
}

/**
 * 局の一覧の「採用する受付番号」（adoptNo）から、受付番号 intakeNo の提出の扱いを決める。
 *   「採用」：adoptNo がこの受付番号（全角・小文字・空白は問わない。「12」「012」のように数字だけでも、通し番号が同じならよい）
 *   「不採用」：adoptNo が「なし」（その局は1つも採用しない。「無し」「☓」「×」「不採用」も同じ）
 *   「」：adoptNo が空（自動の決まり）、または別の受付番号
 */
function adoptDecision(adoptNo, intakeNo) {
  const a = adoptNoKey_(adoptNo), b = adoptNoKey_(intakeNo);
  if (!a) return '';
  if (adoptNoIsNone(adoptNo)) return '不採用';
  if (!b) return '';
  if (a === b) return '採用';
  const m = /(\d+)$/.exec(b);
  if (/^\d+$/.test(a) && m && +a === +m[1]) return '採用';
  return '';
}

/** 「採用する受付番号」が「なし」（その局は採用しない）か */
function adoptNoIsNone(adoptNo) {
  return /^(なし|無し|☓|×|✕|✖|X|不採用)$/.test(adoptNoKey_(adoptNo));
}

function adoptNoKey_(v) {
  return toHankaku(String(v == null ? '' : v)).replace(/\s+/g, '').toUpperCase();
}

/** 返信文面の {差し込み} を置き換える */
function fillTemplate(tpl, vars) {
  return String(tpl || '').replace(/\{([^{}]+)\}/g, function (all, k) {
    return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : all;
  });
}

/** ミリ秒（Dateの値）をJSTの 'YYYY-MM-DD hh:mm:ss' にする */
function msToJstSeconds(ms) {
  const dt = new Date(ms + 9 * 3600000);
  const z = function (n) { return (n < 10 ? '0' : '') + n; };
  return dt.getUTCFullYear() + '-' + z(dt.getUTCMonth() + 1) + '-' + z(dt.getUTCDate()) + ' ' +
    z(dt.getUTCHours()) + ':' + z(dt.getUTCMinutes()) + ':' + z(dt.getUTCSeconds());
}

/** 自動返信してはいけないメールか（エラー通知・自動応答・メーリングリストなど） */
function isAutoMail(from, headers) {
  const f = String(from || '').toLowerCase();
  if (/mailer-daemon|postmaster|no-?reply|do-?not-?reply/.test(f)) return true;
  const h = function (k) { return String((headers && headers[k]) || '').toLowerCase().trim(); };
  if (h('Auto-Submitted') && h('Auto-Submitted') !== 'no') return true;
  if (/^(bulk|list|junk|auto_reply)$/.test(h('Precedence'))) return true;
  if (h('X-Autoreply') || h('X-Autorespond') || h('List-Id')) return true;
  return false;
}


// ------------------------------------------------------------------ Webの提出（「提出ログ/Web受付」の箱）
/**
 * 「Web受付」のファイルの説明欄（JSON）を読む。箱の決まりの形でなければ null。
 * 決まり：{"web":1, "submittedAt":"2026-05-12 21:34:05", "email":"…", "paper":false, "arrivedDate":"", "id":"W20260512213405-xxxx"}
 */
function parseWebIntakeMeta(desc) {
  let m;
  try { m = JSON.parse(String(desc || '')); } catch (e) { return null; }
  if (!m || typeof m !== 'object' || +m.web !== 1 || !m.id) return null;
  if (jstStringToMinutes(String(m.submittedAt || '')) == null) return null;
  return { submittedAt: String(m.submittedAt).trim(), email: String(m.email || '').trim(), paper: m.paper === true || m.paper === 'true',
    arrivedDate: String(m.arrivedDate || '').trim(), id: String(m.id).trim() };
}

/**
 * Webの提出の受付日時・送信元・件名の列・返信の列を決める（parseWebIntakeMeta の戻り値から）
 *   受付日時：submittedAt。紙ログで届いた日（YYYY-MM-DD）があれば、その日の 00:00:00（締切の判定もこれ。ログ入力フォームの判定と同じ）
 *   送信元：email。紙ログでメールアドレスが空なら「紙ログ（郵送）」
 *   返信：メールアドレスがあれば「未送信」（そのアドレスに受付のメールを送る）。なければ送らない
 * 戻り値 {received, receivedMinutes, from, subject, reply}
 */
function webIntakeInfo(meta) {
  const ad = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(meta.arrivedDate);
  const z = function (n) { return ('0' + n).slice(-2); };
  const arrived = meta.paper && ad ? ad[1] + '-' + z(ad[2]) + '-' + z(ad[3]) : '';
  const received = arrived ? arrived + ' 00:00:00' : meta.submittedAt;
  const sec = /:(\d{2}):(\d{2})$/.exec(received);
  const receivedMinutes = jstStringToMinutes(received) + (sec ? +sec[2] / 60 : 0);
  const from = meta.email || (meta.paper ? '紙ログ（郵送）' : '（メールアドレスなし）');
  const subject = meta.paper ? '紙ログ（届いた日 ' + (arrived || '記入なし') + '、委員がフォームで入力 ' + meta.submittedAt + '）'
    : 'Webで提出（' + meta.submittedAt + '）';
  const reply = meta.email ? '未送信' : meta.paper ? '送らない（紙ログ）' : '送らない（メールアドレスなし）';
  return { received: received, receivedMinutes: receivedMinutes, from: from, subject: subject, reply: reply };
}

/**
 * 受付で受信トレイを探す Gmail の検索の文。to（受け付けるメールの宛先）が空なら、受信トレイの全部（自分が送ったものを除く）。
 * 書いてあれば、その宛先に届いたメールだけ。宛先は Delivered-To（実際に届いた宛先）・To・Cc のどれかに入っていればよい
 * （Gmail の { } は「どれか」の意味）
 */
function intakeMailQuery(to) {
  const t = String(to || '').trim().replace(/[\s"{}()]/g, '');
  return 'in:inbox -from:me' + (t ? ' {deliveredto:' + t + ' to:' + t + ' cc:' + t + '}' : '');
}

/** 行番号の配列を「29〜45行目、50行目」のように、続いている所をまとめた文にする（6つ目のまとまりから先は「ほか」） */
function lineRangesText(lines) {
  const ns = (lines || []).map(Number).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; });
  const parts = [];
  for (let i = 0; i < ns.length; i++) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    parts.push(j > i ? ns[i] + '〜' + ns[j] + '行目' : ns[i] + '行目');
    i = j;
  }
  return parts.slice(0, 5).join('、') + (parts.length > 5 ? ' ほか' : '');
}

/**
 * 件名で呼出符号のように見えても、コンテスト名の語なので呼出符号として扱わないもの（例：「JA0」「VHF」→「JA0VHF」）。
 * contestNameKeywords（全部入る語）をつなげたものと、contestNameAnyOf（まとまりごとにどれか1つ）の語を1つずつ選んでつなげたもの。
 * どれも contestNameKey（20_judge.js）の形（全角は半角、大文字、空白・ハイフンなし）で返す
 */
function contestNameCallLikes(cfg) {
  let list = [(cfg.contestNameKeywords || []).join('')];
  (cfg.contestNameAnyOf || []).forEach(function (g) {
    if (!g || !g.length) return;
    const next = [];
    list.forEach(function (head) { g.forEach(function (w) { next.push(head + w); }); });
    if (next.length <= 50) list = next; // 組み合わせが多すぎるときは足さない
  });
  return list.map(function (x) { return contestNameKey(x); }).filter(function (x) { return x; });
}

/** 分 min が開催期間 periods（[{start, end}]）のどれかに入るか。exclusive（時報まで）なら終了の分ちょうどは入らない */
function inPeriods(periods, min, exclusive) {
  return (periods || []).some(function (p) {
    const st = jstStringToMinutes(p.start), en = jstStringToMinutes(p.end);
    return st != null && en != null && min >= st && (exclusive ? min < en : min <= en);
  });
}

/**
 * 交信のモードの分け方（'デジタル'・'電信'・'電話'・null）。審査（20_judge.js）と同じ：digitalModes（RSTが3桁でも電信にしない。No.204）、
 * cwModes、RSTが3桁なら電信（cwIfRst3）、phoneModes
 */
function intakeModeClass(q, cfg) {
  const mode = String(q.mode || '').toUpperCase();
  if ((cfg.digitalModes || []).some(function (m) { return String(m).toUpperCase() === mode; })) return 'デジタル';
  if ((cfg.cwModes || []).indexOf(mode) >= 0 || (cfg.cwIfRst3 && /^\d{3}$/.test(String(q.rcvdRst || '')))) return '電信';
  return (cfg.phoneModes || []).indexOf(mode) >= 0 ? '電話' : null;
}

/**
 * ログの開催部門（審査の judgeContestSections と同じ決め方）。{section（開催部門名。分からなければ ''）, unknown（開催部門があるのに当たらない）}
 *   開催部門のないコンテスト（cfg.sections が空）は {section: '', unknown: false}
 *   申告の種目コードの開催部門（cfg.categories[].section）。チェックログの種目コードは、交信の日時がいちばん多く入る開催部門
 */
function intakeSection(parsed, cfg, codeArg) {
  const secs = cfg.sections || [];
  if (!secs.length) return { section: '', unknown: false };
  // codeArg：決めた種目コード（Cabrillo は CATEGORY:・SOAPBOX: から決めたもの）。ないときはサマリーの種目コード
  const code = String(codeArg != null ? codeArg : parsed.summary.CATEGORYCODE || '').toUpperCase().trim();
  const cat = cfg.categories.filter(function (c) { return c.code === code; })[0];
  let sec = cat && cat.section ? cat.section : '';
  if (!sec && cfg.checklogCodes.indexOf(code) >= 0) {
    const count = {};
    parsed.qsos.forEach(function (q) {
      const m = jstToMinutes(q.date, q.time);
      if (m == null) return;
      secs.forEach(function (x) { if (inPeriods(x.periods, m, cfg.endExclusive)) count[x.name] = (count[x.name] || 0) + 1; });
    });
    sec = secs.map(function (x) { return x.name; }).filter(function (n) { return count[n]; }).sort(function (a, b) { return count[b] - count[a]; })[0] || '';
  }
  return { section: sec, unknown: !sec };
}

/**
 * 呼出符号の後ろの「-数字」を外す（2つ目の種目の目印。「JA0RL-2」→「JA0RL」、「JA0RL-2/3」→「JA0RL/3」、「JA0RL/3-2」→「JA0RL/3」）。
 * 移動表示の「/」の前でも、呼出符号の最後でも外す。全角の「－２」も外す。外したあとが呼出符号の形でなければ外さない（SWL番号「JA0-12345」はそのまま）
 */
function stripEntrySuffix(text) {
  const t = String(text == null ? '' : text).trim();
  const out = t.replace(/[-－‐−][0-9０-９]+(?=[\/／]|$)/, '');
  if (out === t) return t;
  // 「-数字」の前が呼出符号の形のときだけ外す（SWL番号「JA0-12345」を「JA0」にしない。申し送り No.217）
  return normalizeCall(out).valid ? out : t;
}

// ------------------------------------------------------------------ 1局が2つ以上の種目に出る（エントリー。指示書_1局が2つの種目に出る の 4.2。申し送り No.210）
/**
 * 局（＋開催部門）ごとに、提出をエントリー（1つの種目への参加）に分け、エントリーごとに採用する提出を決める。
 *   rows：[{key, base（局の鍵：stationKey_ の本体＋開催部門）, receivedAt, status, decision（adoptDecision の値）, code（申告の種目コード）}]
 *   cfg.entriesPerStation（1局が出せる種目の数）が 1 以下なら、今までどおり chooseAdopted と同じ（局ごとに1つ）
 * 決まり（受付の時刻の順に見る）：
 *   ・採用できる提出（受付済み・不備あり。委員会が「採用」にしたものも）が、今あるエントリーのどれかと種目が重なれば「出し直し」：
 *     そのエントリーを後の提出に置き換える（categoriesOverlap。同じ種目コードも重なる）
 *   ・どれとも重ならず、エントリーの数が entriesPerStation より少なければ、新しいエントリー（前のエントリーも採用のまま）
 *   ・どれとも重ならないが、数が entriesPerStation に達していれば「数を超える」：採用しない（受付担当の案：先に受け付けたエントリーを残す）
 * 戻り値：{entries: {局の鍵: [{no（1から）, key（採用する提出）, code}]}, notes: {提出の key: {kind, no, code, others, replaced, limit}}}
 *   kind：'first'（1つ目）・'new'（2つ目以降の新しいエントリー）・'replace'（出し直し）・'over'（数を超える）
 */
function chooseEntries(rows, cfg) {
  const limit = Math.max(1, +cfg.entriesPerStation || 1);
  const eligible = function (r) {
    return r.decision === '採用' || (r.decision !== '不採用' && (r.status === INTAKE_STATUS.OK || r.status === INTAKE_STATUS.PROBLEM));
  };
  const overlaps = function (codeA, codeB) {
    if (codeA === codeB) return true;
    const a = categoriesOfCode(cfg, codeA), b = categoriesOfCode(cfg, codeB); // 11_settings.js
    if (!a.length || !b.length) return false; // 規約にない種目コードは、同じコードのときだけ重なる
    return a.some(function (x) { return b.some(function (y) { return categoriesOverlap(cfg, x, y); }); });
  };
  const byBase = {};
  rows.forEach(function (r) { if (r.base) (byBase[r.base] = byBase[r.base] || []).push(r); });
  const out = { entries: {}, notes: {} };
  const isAjd = function (code) { return categoriesOfCode(cfg, code).some(categoryIsAjd); }; // AJD 部門の種目（返事の文に使う。No.235）
  Object.keys(byBase).forEach(function (b) {
    const list = byBase[b].slice().sort(function (x, y) { return x.receivedAt < y.receivedAt ? -1 : x.receivedAt > y.receivedAt ? 1 : 0; });
    const entries = [];
    list.forEach(function (r) {
      if (!eligible(r)) return;
      const code = String(r.code || '').toUpperCase();
      const hit = limit > 1 ? entries.filter(function (e) { return overlaps(e.code, code); })[0] : entries[0];
      const others = function (skip) { return entries.filter(function (e) { return e !== skip; }).map(function (e) { return e.code; }); };
      if (hit) {
        out.notes[r.key] = { kind: 'replace', no: hit.no, code: code, replaced: hit.code, others: others(hit), limit: limit, ajd: isAjd(code) };
        hit.key = r.key; hit.code = code;
      } else if (entries.length < limit) {
        const e = { no: entries.length + 1, key: r.key, code: code };
        out.notes[r.key] = { kind: entries.length ? 'new' : 'first', no: e.no, code: code, others: others(null), limit: limit, ajd: isAjd(code) };
        entries.push(e);
      } else {
        out.notes[r.key] = { kind: 'over', no: 0, code: code, others: others(null), limit: limit, ajd: isAjd(code) };
      }
    });
    out.entries[b] = entries;
  });
  return out;
}

/**
 * 受付の返事に足す、エントリーの扱いの1行（受付担当の案）。1局が出せる種目の数が 1 のコンテスト、1つ目のエントリーは ''
 *   note：chooseEntries の notes の値
 */
function entryNoteText(note) {
  if (!note) return '';
  // AJD 部門（島根）：別のエントリーとして受け付けたことを書く（No.235）
  if (note.ajd && (note.kind === 'first' || note.kind === 'new')) {
    return 'AJD 部門（' + note.code + '）として受け付けました。' + (note.others && note.others.length ? 'ほかの部門の提出（' + note.others.join('、') + '）もそのまま採用しています。' : '') +
      '完成時刻は審査で求めます。';
  }
  if (note.limit <= 1) return '';
  if (note.kind === 'new') {
    return note.no + 'つ目の種目（' + note.code + '）として受け付けました。前の提出（' + note.others.join('、') + '）もそのまま採用しています。';
  }
  if (note.kind === 'replace') {
    return note.replaced === note.code ? '' : '前の提出（' + note.replaced + '）と種目が重なるため、出し直しとして、前の提出をこの提出に置き換えました。';
  }
  if (note.kind === 'over') {
    return '1局が出せる種目の数（' + note.limit + 'つ）を超えるため、この提出（' + note.code + '）は採用していません。採用している種目：' + note.others.join('、') +
      '。採用している種目のログを直すときは、その種目と重なる種目で出し直してください（前の提出が置き換わります）。';
  }
  return '';
}

/**
 * エントリーを決め（chooseEntries）、委員会の判断（局の一覧の「採用する受付番号」。エントリーの行ごと）を当てる。受付の採用の決め方の本体
 *   rows：[{key, base（局の鍵：本体＋開催部門。エントリーの番号は入れない）, receivedAt, status, code（申告の種目コード）, no（受付番号）}]
 *   adoptOf(base, n)：局の一覧の、その局のエントリー n の行の「採用する受付番号」（なければ ''）。adoptNs(base)：「採用する受付番号」が書かれた行のエントリーの番号の一覧
 * 戻り値：{entries: {base: [{no, key（採用する提出。なければ null）, code, forced（委員会が採用）, none（委員会が「なし」）, notFound（見つからない番号）}]},
 *          rowEntry: {提出の key: エントリーの番号（どれにも入らない提出は 0）}, notes（chooseEntries の notes）}
 * 1局が出せる種目の数が 1 なら、前の chooseAdopted と同じ結果（エントリー1つ。委員会の番号が最優先、「なし」なら採用しない）
 */
function intakeEntries(rows, cfg, adoptOf, adoptNs) {
  const limit = Math.max(1, +cfg.entriesPerStation || 1);
  const ce = chooseEntries(rows.map(function (r) { return Object.assign({}, r, { decision: '' }); }), cfg);
  const out = { entries: {}, rowEntry: {}, notes: ce.notes };
  const byBase = {};
  rows.forEach(function (r) { if (r.base) (byBase[r.base] = byBase[r.base] || []).push(r); });
  const sameOrOverlap = function (codeA, codeB) {
    if (codeA === codeB) return true;
    const a = categoriesOfCode(cfg, codeA), b = categoriesOfCode(cfg, codeB);
    return a.some(function (x) { return b.some(function (y) { return categoriesOverlap(cfg, x, y); }); });
  };
  Object.keys(byBase).forEach(function (b) {
    const list = byBase[b];
    const entries = (ce.entries[b] || []).map(function (e) { return { no: e.no, key: e.key, code: e.code, forced: false, none: false, notFound: '' }; });
    // どの提出が、どのエントリーのものか（受付不可・締切後・数を超えた提出も、種目が重なるエントリーに数える）
    list.forEach(function (r) {
      const note = ce.notes[r.key];
      let n = note && note.no ? note.no : 0;
      if (!n) {
        const code = String(r.code || '').toUpperCase();
        const hit = limit > 1 ? entries.filter(function (e) { return sameOrOverlap(e.code, code); })[0] : null;
        n = hit ? hit.no : (limit === 1 || !entries.length ? 1 : 0);
      }
      out.rowEntry[r.key] = n;
    });
    // 委員会の判断（エントリーの行ごと）
    const ns = (adoptNs ? adoptNs(b) : []).concat(entries.map(function (e) { return e.no; }));
    const maxN = ns.reduce(function (m, x) { return Math.max(m, +x || 0); }, 0);
    for (let n = 1; n <= maxN; n++) {
      let e = entries[n - 1];
      const want = adoptOf ? adoptOf(b, n) : '';
      if (!e) {
        if (!want) continue;
        e = entries[n - 1] = { no: n, key: null, code: '', forced: false, none: false, notFound: '' };
      }
      if (!want) continue;
      if (adoptNoIsNone(want)) { e.key = null; e.none = true; continue; }
      const hit = list.filter(function (r) { return adoptDecision(want, r.no) === '採用'; })[0];
      if (hit) { e.key = hit.key; e.code = String(hit.code || '').toUpperCase(); e.forced = true; out.rowEntry[hit.key] = n; } else e.notFound = want;
    }
    out.entries[b] = entries.filter(function (e) { return e; });
  });
  return out;
}

/**
 * SWL の呼出符号の欄（SWL番号・呼出符号・氏名のどれでもよい）を、受付で使う形にする。normalizeCall と同じ形で返す。
 *   呼出符号の形ならその読み方（移動表示・「-2」も今までどおり）。そうでなければ、書かれたまま（前後の空白を除く。大文字にする）を本体にし、空でなければ valid
 */
function swlCall_(text) {
  const t = String(text == null ? '' : text).trim();
  const c = normalizeCall(stripEntrySuffix(t));
  if (c.valid) return c;
  const u = t.toUpperCase();
  return { full: u, base: u, suffix: '', area: '', opArea: '', valid: !!u };
}

/**
 * 交信の行が SWL の形か（指示書_SWL部門 の 2.）。はじめに出てくる呼出符号の形の欄（送信局）の、すぐ次の欄も呼出符号の形（相手局）なら SWL の行。
 * ふつうのログは、相手局の次が RST。例「2026-12-10 09:34 7 SSB JA0AAA JA0AAB 59 09M 09 1」。
 * 日付が「5 09」のように2つに分かれていても、呼出符号の位置で見るので取り違えない
 */
function isSwlLine(line) {
  const isCall = function (x) { return /[A-Z]/i.test(x) && /\d/.test(x) && normalizeCall(x).valid; };
  const t = String(line || '').trim().split(/\s+/);
  for (let i = 0; i < t.length - 1; i++) if (isCall(t[i])) return isCall(t[i + 1]);
  return false;
}

/**
 * 受付で使う、バンド（とモード）ごとの時間帯（「規約_時間帯」。F2）。表が空なら null。
 * windows(q)：交信 q のバンド・モードに当てはまる時間帯 [{start, end}]（当てはまる行がなければ null＝開催期間だけで見る）。
 * バンドの読み方は審査の bandOfLabel、時間帯は bandTimesWithPeriods・bandTimesFor（20_judge.js・11_settings.js）と同じ
 */
function intakeBandTimes_(cfg) {
  if (!cfg.bandTimes || !cfg.bandTimes.length) return null;
  const bandByLabel = {};
  (cfg.bands || []).forEach(function (b) { (b.labels || []).concat([b.name]).forEach(function (l) { bandByLabel[String(l).toUpperCase()] = b; }); });
  const ctx = { bandByLabel: bandByLabel, config: cfg };
  const bt = { bands: cfg.bands, bandTimes: bandTimesWithPeriods(cfg) };
  return {
    windows: function (q) {
      const band = bandOfLabel(q.band, ctx), mode = intakeModeClass(q, cfg);
      return band && mode ? bandTimesFor(bt, band.name, mode) : null;
    }
  };
}

/** サマリーの呼出符号から、「-数字」（2つ目の種目の目印）と、規約の「呼出符号の後ろの印」（cfg.callMarks）を外す（11_settings.js の settingsSplitCallMark） */
function stripCallMarks_(text, cfg) {
  let t = stripEntrySuffix(text);
  if (cfg && (cfg.callMarks || []).length) t = stripEntrySuffix(settingsSplitCallMark(cfg, t).call);
  return t;
}

// ---------------------------------------------------------------- JA0-OSO：Excel のログの読み取り（P3。申し送り No.346・No.353）
/**
 * 電文の形のログ（JA0-OSO）の Excel の見出しの字（列は位置でなく見出しの字で探す。自作の「同じ形」で列がずれても読む）。
 * 見本の書式（tools/sample/ja0oso_samplelog_2026.xls）は見出しが2段：上の段「月」「日」「通信時刻（開始）」「相手局コールサイン」「送信文」「RST」
 * 「使用電波」「備考（電文）」、下の段「相手局」「自局」（RST）「型式」「周波数」「空中線電力」（使用電波）。上下の段の字をつないで探す。
 * 上から順に、まだ使っていない列のうち、左から見て最初に当たる列を使う。exact は字が全部同じときだけ当たる（「月」「日」）
 */
const OSO_EXCEL_HEADS = [
  { key: 'sentMark', words: ['送信文', '送信電文'] },
  { key: 'date', words: ['月日', '日付', 'DATE'] },
  { key: 'month', words: ['月'], exact: true },
  { key: 'day', words: ['日'], exact: true },
  { key: 'time', words: ['時刻', '時間', 'TIME'] },
  { key: 'call', words: ['相手局コールサイン', '相手局呼出符号', 'コールサイン', '呼出符号', 'CALL', '相手局'] },
  { key: 'sentRst', words: ['RST|相手局', 'RS|相手局', '送ったRST', '送信RST'] },
  { key: 'rcvdRst', words: ['|自局', 'RST|自局', '受けたRST', '受信RST'] },
  { key: 'rst', words: ['RST', 'RS'] },
  { key: 'mode', words: ['型式', '形式', 'モード', 'MODE'] },
  { key: 'band', words: ['周波数', 'バンド', 'BAND', 'MHZ'] },
  { key: 'power', words: ['空中線電力', '出力', '電力', 'POWER'] },
  { key: 'repeater', words: ['レピータ', 'レピーター'] },
  { key: 'msg', words: ['電文', '通信文', '通報', '交信事項', 'メッセージ', '備考'] }
];
const OSO_EXCEL_NEEDS = ['sentMark', 'call', 'msg'];

/** 見出しの字をそろえる（全角→半角、空白・改行・かっこを除く、大文字） */
function osoHeadText_(v) { return toHankaku(String(v == null ? '' : v)).replace(/[\s()（）]/g, '').toUpperCase(); }

/**
 * 見出しの行と列を探す（上から20行まで）。見つからなければ null。
 * 戻り値 {row（見出しの最後の段。0から）, cols: {名前: 列（0から）}}。下の段（「相手局」「自局」「型式」…）があれば2段として読む
 */
function osoExcelHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const top = (rows[r] || []).map(osoHeadText_);
    const sub = (rows[r + 1] || []).map(osoHeadText_);
    // 下の段：数字や時刻・呼出符号らしい値がなく、見出しの語があれば見出しの2段目
    const subIsHead = sub.some(function (x) { return /^(相手局|自局|型式|周波数|空中線電力|出力)$/.test(x); });
    const width = Math.max(top.length, subIsHead ? sub.length : 0);
    let lastTop = '';
    const labels = [];
    for (let c = 0; c < width; c++) {
      if (top[c]) lastTop = top[c]; // 横に結合した見出し（「RST」が2列）の右の列は、左の見出しを引き継ぐ
      labels.push(subIsHead && sub[c] ? (top[c] || lastTop) + '|' + sub[c] : (top[c] || ''));
    }
    const cols = {}, used = {};
    OSO_EXCEL_HEADS.forEach(function (h) {
      for (let c = 0; c < labels.length; c++) {
        if (used[c] || !labels[c]) continue;
        const L = labels[c], T = L.split('|')[0];
        const hit = h.exact ? h.words.some(function (w) { return T === w; })
          : h.words.some(function (w) { return w.indexOf('|') >= 0 ? (w.charAt(0) === '|' ? L.slice(-w.length) === w : L === w) : L.indexOf(w) >= 0; });
        if (hit) { cols[h.key] = c; used[c] = true; return; }
      }
    });
    if (OSO_EXCEL_NEEDS.every(function (k) { return cols[k] != null; })) return { row: subIsHead ? r + 1 : r, cols: cols };
  }
  return null;
}

/** 日付の値か（シートの値の Date。別の場所で作った Date も見分ける） */
function osoIsDate_(v) { return !!v && typeof v === 'object' && typeof v.getFullYear === 'function' && typeof v.getHours === 'function'; }

/** 2桁にする */
function osoPad2_(n) { return ('0' + n).slice(-2); }

/** 月日の値を「2026-04-01」にする。year：年が書いていないときの年。読めなければ '' */
function osoExcelDate(v, year) {
  if (osoIsDate_(v)) return v.getFullYear() + '-' + osoPad2_(v.getMonth() + 1) + '-' + osoPad2_(v.getDate());
  const t = toHankaku(String(v == null ? '' : v)).trim();
  let m = /^(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(t);
  if (m) return m[1] + '-' + osoPad2_(+m[2]) + '-' + osoPad2_(+m[3]);
  m = /^(\d{1,2})\D+(\d{1,2})/.exec(t);
  if (m && year) return year + '-' + osoPad2_(+m[1]) + '-' + osoPad2_(+m[2]);
  return '';
}

/** 時刻の値を「21:05」にする（Date・日の割合の数・「2105」「21:05」「２１：１４」「21時05分」）。読めなければ '' */
function osoExcelTime(v) {
  if (osoIsDate_(v)) return osoPad2_(v.getHours()) + ':' + osoPad2_(v.getMinutes());
  if (typeof v === 'number' && v >= 0 && v < 1) { const mins = Math.round(v * 1440); return osoPad2_(Math.floor(mins / 60)) + ':' + osoPad2_(mins % 60); }
  const t = toHankaku(String(v == null ? '' : v)).trim();
  let m = /^(\d{1,2})\D+(\d{1,2})/.exec(t);
  if (!m) m = /^(\d{1,2})(\d{2})$/.exec(t);
  return m && +m[1] < 24 && +m[2] < 60 ? osoPad2_(+m[1]) + ':' + osoPad2_(+m[2]) : '';
}

/**
 * 周波数の欄をバンドとレピータに分ける（見本：「439.22」と改行して「JR0WA」、「妙高430」、D-STAR の「ターミナルモード」）。
 * 欄の中のアマチュアバンドの周波数の数をバンドにし（145.00 → 144、439.22 → 430、3.5MHz → 3.5）、残りの字をレピータの名前にする。
 * 戻り値 {band, repeater}。周波数がなければ band は ''（D-STAR のターミナルモードなど）
 */
function osoExcelBand(v) {
  const t = toHankaku(String(v == null ? '' : v)).replace(/[\r\n]+/g, ' ').trim();
  const nums = t.match(/\d+(?:\.\d+)?(?:\s*(?:KHZ|MHZ|GHZ|K|M|G)(?![A-Z]))?/gi) || [];
  let band = '', used = '';
  for (let i = 0; i < nums.length && !band; i++) {
    const f = bandTokenMHz(nums[i].replace(/\s+/g, ''));
    const r = f == null ? null : HAM_BAND_RANGES_MHZ.filter(function (x) { return f >= x[0] && f <= x[1]; })[0];
    if (r) { band = r[0] === 1.8 ? '1.9' : String(r[0]); used = nums[i]; }
  }
  const rest = (used ? t.replace(used, ' ') : t).replace(/\s+/g, '').replace(/^(MHZ)$/i, '');
  return { band: band, repeater: rest };
}

/** 交信の値の行か（見出しで見つけた欄のどれかに値がある。番号（No.）だけの行・「：」だけの空の欄の行・見出しのない列の注記は飛ばす） */
function osoIsQsoRow_(row, h) {
  return Object.keys(h.cols).some(function (k) {
    const v = row[h.cols[k]];
    return osoIsDate_(v) || !/^[\s:：]*$/.test(String(v == null ? '' : v));
  });
}

/** 見出しより上の行に書いた年（見本：1行目の「２０２６」「年」）。なければ '' */
function osoSheetYear_(rows, h) {
  for (let r = 0; r < h.row; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const t = toHankaku(String(row[c] == null ? '' : row[c])).trim();
      const m = /^(20\d{2})(年)?$/.exec(t);
      if (m) return m[1];
    }
  }
  return '';
}

/** 見出しより上の行に書いた自局の呼出符号（見本：「コールサイン　ＪＡ０ＲＬ」）。なければ '' */
function osoSheetCall_(rows, h) {
  for (let r = 0; r < h.row; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const t = toHankaku(String(row[c] == null ? '' : row[c])).replace(/\s+/g, ' ').trim();
      const m = /^(?:コールサイン|呼出符号)\s*[:：]?\s*([A-Z0-9\/]+)$/i.exec(t);
      if (m) return m[1].toUpperCase();
      if (/^(コールサイン|呼出符号)$/.test(t)) {
        const nx = toHankaku(String(row[c + 1] == null ? '' : row[c + 1])).trim();
        if (/^[A-Z0-9\/]+$/i.test(nx)) return nx.toUpperCase();
      }
    }
  }
  return '';
}

/**
 * 1枚のシートを読む（決まりの確かめはしない）。戻り値 {qsos, problems, sentAt（送った電文の行の名前。qsos と同じ順）, year, call, found}
 * 1交信が2行：「送信文」の欄に○のある行の電文が送った電文、もう1行が受けた電文。上の行の値を使う欄（結合したセル）は上の行から。
 * 月日が空の交信は、前の交信の月日（見本は日の初めの交信にだけ月日を書く）
 */
function osoReadSheet_(rows, opt, label) {
  const out = { qsos: [], problems: [], sentAt: [], year: '', call: '', found: false };
  const h = osoExcelHeader(rows || []);
  if (!h) return out;
  out.found = true;
  out.year = osoSheetYear_(rows, h);
  out.call = osoSheetCall_(rows, h);
  const year = out.year || opt.year;
  const cell = function (row, k) { const c = h.cols[k]; return c == null ? '' : row[c]; };
  const text = function (v) { return osoIsDate_(v) ? v : toHankaku(String(v == null ? '' : v)).replace(/\s+/g, ' ').trim(); };
  const filled = function (v) { return osoIsDate_(v) || String(v == null ? '' : v).trim() !== ''; };
  const isMark = function (v) { return /^[○〇◯OＯ◎●✓✔レ]$/.test(String(v == null ? '' : v).trim()); };
  // 2行ずつ、相手局が変わるか2行たまったら次の交信
  const groups = [];
  let cur = null;
  for (let r = h.row + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (!osoIsQsoRow_(row, h)) continue;
    const call = String(text(cell(row, 'call')) || '').toUpperCase();
    if (!cur || cur.rows.length >= 2 || (call && cur.call && call !== cur.call)) { cur = { rows: [], call: call }; groups.push(cur); }
    if (!cur.call) cur.call = call;
    cur.rows.push({ n: r + 1, row: row });
  }
  let lastDate = '';
  groups.forEach(function (g) {
    const at = label + g.rows.map(function (x) { return x.n + '行目'; }).join('・');
    if (g.rows.length !== 2) { out.problems.push(at + '：1交信が2行（送った電文の行と受けた電文の行）になっていません'); return; }
    const pick = function (k) { const a = cell(g.rows[0].row, k); return filled(a) ? a : cell(g.rows[1].row, k); }; // 上の行の値（結合したセル）→ 下の行の値
    const marks = g.rows.map(function (x) { return isMark(cell(x.row, 'sentMark')); });
    if (marks[0] === marks[1]) {
      out.problems.push(at + '：' + (marks[0] ? '2行とも「送信文」に○があります' : 'どちらの行にも「送信文」の○がありません') + '（送った電文の行に○を付けてください）');
      return;
    }
    const s = marks[0] ? g.rows[0] : g.rows[1], rv = marks[0] ? g.rows[1] : g.rows[0];
    const sentMsg = text(cell(s.row, 'msg')), rcvdMsg = text(cell(rv.row, 'msg'));
    const call = String(text(pick('call')) || '').replace(/\s+/g, '').toUpperCase();
    let date = '';
    if (h.cols.date != null) date = osoExcelDate(pick('date'), year);
    else if (h.cols.month != null && h.cols.day != null && filled(pick('month')) && filled(pick('day'))) {
      date = osoExcelDate(text(pick('month')) + '/' + text(pick('day')), year);
    }
    const hasDateCol = h.cols.date != null || h.cols.month != null;
    if (!date && hasDateCol && !filled(pick('date')) && !filled(pick('month')) && !filled(pick('day'))) date = lastDate; // 月日が空：前の交信と同じ日
    const time = osoExcelTime(pick('time'));
    const miss = [];
    if (!call) miss.push('相手局');
    if (hasDateCol && !date) miss.push('月日');
    if (h.cols.time != null && !time) miss.push('時刻');
    if (!sentMsg) miss.push('送った電文');
    if (!rcvdMsg) miss.push('受けた電文');
    if (miss.length) { out.problems.push(at + '：' + miss.join('・') + 'がありません（読めません）'); return; }
    lastDate = date;
    const fb = osoExcelBand(pick('band'));
    const rst = function (k, row) { return String(text(h.cols[k] != null ? pick(k) : cell(row, 'rst')) || '').replace(/\s+/g, '').toUpperCase(); };
    const power = String(text(pick('power')) || '');
    out.qsos.push({ date: date, time: time, band: fb.band, mode: String(text(pick('mode')) || '').replace(/\s+/g, '').toUpperCase(), call: call,
      sentRst: rst('sentRst', s.row), rcvdRst: rst('rcvdRst', rv.row), sentMsg: sentMsg, rcvdMsg: rcvdMsg,
      repeater: String(text(pick('repeater')) || '') || fb.repeater, power: /^[-－―ー‐ｰ]+$/.test(power) ? '' : power });
    out.sentAt.push(label + s.n + '行目');
  });
  return out;
}

/** 例のシートか（見本の「記入例」「同一局との交信の処理」。名前に「例」「処理」「説明」が入るシート） */
function osoIsExampleSheet_(name) { return /例|処理|説明/.test(String(name || '')); }

/**
 * Excel のログ（シートごとの値の2次元の表）を、電文の形の交信の一覧にする（JA0-OSO。P3）。
 * sheets：[{name, rows}]（1枚なら名前は '' でよい）。見出しのあるシートを全部、順に読む（見本の書式は1枚に10交信なので、シートを写して足していく）。
 * 例のシート（osoIsExampleSheet_）は、ほかのシートに交信があれば読まない（なければ、交信のある最初の例のシートだけ）。送った電文の決まり（審査の messageRuleProblems）はログ全体で確かめる。
 * opt：{year: シートに年がないときの年}。戻り値 {qsos: [settingsOsoLogText の形], problems: [文], call: シートに書いた自局の呼出符号}（problems が空なら読めた）
 */
function osoLogFromSheets(cfg, sheets, opt) {
  opt = opt || {};
  const many = (sheets || []).length > 1;
  let year = opt.year || '';
  const read = (sheets || []).map(function (sh) {
    const r = osoReadSheet_(sh.rows || [], { year: year }, many ? '「' + sh.name + '」の' : '');
    if (r.year && !osoIsExampleSheet_(sh.name)) year = r.year; // 写したシートで年を書いていなければ、前のシートの年
    return { name: sh.name, ex: osoIsExampleSheet_(sh.name), r: r };
  }).filter(function (x) { return x.r.found; });
  const real = read.filter(function (x) { return !x.ex && (x.r.qsos.length || x.r.problems.length); });
  // 書いたシートがなければ（「記入例」に上書きした）、交信のある最初の例のシートだけを読む
  const use = real.length ? real : read.filter(function (x) { return x.r.qsos.length || x.r.problems.length; }).slice(0, 1);
  const res = { qsos: [], problems: [], call: '' };
  if (!read.length) {
    res.problems.push('ログの見出しの行が見つかりません（「相手局コールサイン」「送信文」「備考（電文）」などの見出しがある、指定の書式のログを使ってください）');
    return res;
  }
  const sentAt = [];
  use.forEach(function (x) {
    res.qsos = res.qsos.concat(x.r.qsos);
    res.problems = res.problems.concat(x.r.problems);
    Array.prototype.push.apply(sentAt, x.r.sentAt);
    if (!res.call && x.r.call) res.call = x.r.call;
  });
  if (!res.qsos.length && !res.problems.length) res.problems.push('交信の行がありません');
  // 送った電文の決まり（審査担当の messageRuleProblems。20_judge.js）
  if (typeof messageRuleProblems === 'function') {
    messageRuleProblems(cfg, res.qsos.map(function (q) { return q.sentMsg; })).forEach(function (p) {
      res.problems.push((p.index >= 0 && sentAt[p.index] ? sentAt[p.index] + '：' : '') + p.message);
    });
  }
  return res;
}

/** 1枚の表を読む（osoLogFromSheets の1枚の形） */
function osoLogFromRows(cfg, rows, opt) { return osoLogFromSheets(cfg, [{ name: '', rows: rows }], opt); }

/**
 * 添付の Excel（.xls・.xlsx）を読む（受付ページから呼ぶ。Web担当の P7）。
 * Drive の上級サービス（appsscript.json の enabledAdvancedServices に Drive）で Google スプレッドシートにして読み、読んだら消す（ゴミ箱に入れる）。
 * シートを全部読む（osoLogFromSheets）。戻り値は osoLogFromSheets と同じ {qsos, problems, call}。
 * 上級サービスが使えないときは、problems に「1交信ずつ入れてください」の文を返す（止めない）
 */
function readOsoExcel_(blob, cfg, opt) {
  if (typeof Drive === 'undefined' || !Drive.Files) {
    return { qsos: [], call: '', problems: ['Excel のログを読む準備ができていません（委員会へ：Apps Script の「サービス」に「Drive API」を足してください）。お手数ですが、ログを1交信ずつ入れて出してください'] };
  }
  let id = '';
  try {
    const name = 'OSO読み取り_' + (blob.getName() || 'log');
    const meta = { mimeType: 'application/vnd.google-apps.spreadsheet' };
    if (Drive.Files.create) { meta.name = name; id = Drive.Files.create(meta, blob).id; } // Drive API v3
    else { meta.title = name; id = Drive.Files.insert(meta, blob, { convert: true }).id; } // Drive API v2
    const sheets = SpreadsheetApp.openById(id).getSheets().map(function (sh) { return { name: sh.getName(), rows: sh.getDataRange().getValues() }; });
    return osoLogFromSheets(cfg, sheets, opt);
  } catch (e) {
    return { qsos: [], call: '', problems: ['Excel のファイルを読めませんでした（' + (e && e.message || e) + '）。指定の書式の .xls・.xlsx か確かめてください'] };
  } finally {
    if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* 消せなくても受付は続ける */ } }
  }
}

/** 「審査の形」が「電文」（JA0-OSO）のとき、メールで届いた提出に返す文（受付ページから出し直してもらう。P3） */
function osoMailOnlyFormMessage(url) {
  return 'このコンテストのログは、メールでは受け付けていません。お手数ですが、受付ページ' + (url ? '（' + url + '）' : '') +
    'から出してください（ログは1交信ずつ入れるか、指定の書式の Excel を添付できます）';
}
// ===== 10_config_ja0vhf2026.js =====
/**
 * 設定例：JA0 VHFコンテスト2026
 *
 * 本番では設定ブック（スプレッドシート）の日本語の表から、この形のデータを作る。
 * 規約：https://www.jarl.com/zerocontest/rule2026/ja0vhf2026.pdf
 */
function configJa0Vhf2026() {
  return {
    contestName: 'JA0 VHFコンテスト',           // 年は入れない（開催期間から自動で付く）
    contestNumber: '',                          // 開催回（例 73）。空なら表示しない
    contestNameKeywords: ['JA0', 'VHF'],         // CONTESTNAMEにこの語が全部含まれていなければ注意
    contestNameAnyOf: [],                       // どれか1つが入っていればよい語のまとまり（例：[['ギガヘルツ', 'GHZ']]）。規約_基本で「ギガヘルツ／GHZ」と書く
    periods: [{ start: '2026-05-09 21:00', end: '2026-05-10 12:00' }], // JST
    timeToleranceMin: 5,                        // クロスチェックの時刻の許容誤差（前後の分）

    // バンド：ログ上の表記 → バンド名。mhz は周波数の範囲（ログに 145・432 などの周波数で書かれていても、この範囲ならそのバンド）。group は部門のまとまり
    bands: [
      { name: '50MHz', labels: ['50', '50M', '50MHZ'], mhz: [50, 54] },
      { name: '144MHz', labels: ['144', '144M', '144MHZ'], mhz: [144, 146] },
      { name: '430MHz', labels: ['430', '430M', '430MHZ', '433'], mhz: [430, 440] },
      { name: '1200MHz', labels: ['1200', '1.2G', '1.2GHZ', '1295'], mhz: [1200, 1300], group: '1200MHz以上' },
      { name: '2400MHz', labels: ['2400', '2.4G', '2.4GHZ'], mhz: [2300, 2450], group: '1200MHz以上' },
      { name: '5600MHz', labels: ['5600', '5.6G', '5.6GHZ'], mhz: [5600, 5900], group: '1200MHz以上' },
      { name: '10GHz以上', labels: ['10G', '10GHZ', '10.1G', '10.4G', '24G', '47G', '75G', '77G', '10000', '10100', '10400', '24000', '47000', '75000', '77000'], mhz: [10000, 300000], group: '1200MHz以上' }
    ],

    // モード：電信／電話の区分
    cwModes: ['CW'],
    phoneModes: ['SSB', 'AM', 'FM', 'DV'],
    digitalModes: [],                           // デジタルのモード（RTTY など。岡山など。No.204）。JA0 VHF は使わない
    cwIfRst3: true,                             // RSTが3桁なら電信とみなす

    // 局区分
    homePrefs: ['08', '09'],                    // 信越（新潟県・長野県）
    homeArea: '0',
    homeName: '信越',
    homeStationBy: 'addressAndOperation',      // 管内局の決め方：'operation'＝管内で運用した局、'addressAndOperation'＝管内に住所があり、管内で運用した局（JA0 VHF）
    opTerms: 'individualClub',                 // シングルオペ・マルチオペの呼び方：'individualClub'＝個人／社団（JA0 VHF の規約）、'singleMulti'＝シングルオペ／マルチオペ

    // 送るナンバーの種類：管内から＝市郡区、管外から＝都府県支庁
    insideNumberKinds: ['市', '郡', '区'],
    outsideNumberKinds: ['都府県支庁'],
    sendPower: false,                           // 電力記号を送らない

    // 種目
    categories: [
      { code: 'NNSM', name: '長野県内局 個人 マルチバンド', cls: '管内局', pref: '09', op: '個人', bands: null, mode: '', section: '' },
      { code: 'NNS50', name: '長野県内局 個人 50MHz', cls: '管内局', pref: '09', op: '個人', bands: ['50MHz'], mode: '', section: '' },
      { code: 'NNS144', name: '長野県内局 個人 144MHz', cls: '管内局', pref: '09', op: '個人', bands: ['144MHz'], mode: '', section: '' },
      { code: 'NNS430', name: '長野県内局 個人 430MHz', cls: '管内局', pref: '09', op: '個人', bands: ['430MHz'], mode: '', section: '' },
      { code: 'NNS1200', name: '長野県内局 個人 1200MHz以上', cls: '管内局', pref: '09', op: '個人', bandGroup: '1200MHz以上', mode: '', section: '' },
      { code: 'NNCM', name: '長野県内局 社団 マルチバンド', cls: '管内局', pref: '09', op: '社団', bands: null, mode: '', section: '' },
      { code: 'NISM', name: '新潟県内局 個人 マルチバンド', cls: '管内局', pref: '08', op: '個人', bands: null, mode: '', section: '' },
      { code: 'NIS50', name: '新潟県内局 個人 50MHz', cls: '管内局', pref: '08', op: '個人', bands: ['50MHz'], mode: '', section: '' },
      { code: 'NIS144', name: '新潟県内局 個人 144MHz', cls: '管内局', pref: '08', op: '個人', bands: ['144MHz'], mode: '', section: '' },
      { code: 'NIS430', name: '新潟県内局 個人 430MHz', cls: '管内局', pref: '08', op: '個人', bands: ['430MHz'], mode: '', section: '' },
      { code: 'NIS1200', name: '新潟県内局 個人 1200MHz以上', cls: '管内局', pref: '08', op: '個人', bandGroup: '1200MHz以上', mode: '', section: '' },
      { code: 'NICM', name: '新潟県内局 社団 マルチバンド', cls: '管内局', pref: '08', op: '社団', bands: null, mode: '', section: '' },
      { code: 'SGSM', name: '管外局 個人 マルチバンド', cls: '管外局', pref: null, op: '個人', bands: null, mode: '', section: '' },
      { code: 'SGCM', name: '管外局 社団 マルチバンド', cls: '管外局', pref: null, op: '社団', bands: null, mode: '', section: '' }
    ],
    // 種目の mode：'電話'・'電信'、空なら両方（MIX）。section：開催部門名（「規約_開催部門」。新潟の「7MHz部門」など）。JA0 VHF は使わない
    checklogCodes: ['CHECKLOG', 'CHECK', 'CL'],
    memorialPrefixes: [],                       // 記念局の頭（空なら 8J・8N。No.224 の F5）
    memorialHandling: '',                       // 記念局の扱い（''＝局の一覧の「要確認」に出す・'normal'・'checklog'）

    // 開催部門：[{ name: '7MHz部門', periodLabels: ['開催期間1'], order: 1 }]。periods は「基本設定」から loadConfigFor_ が入れる。JA0 VHF は使わない
    sections: [],

    // 交信相手：信越の外から参加した局は、信越の市郡区ナンバーを送る局とだけ交信できる
    outsideMayWorkOnlyHome: true,

    // マルチ：局区分ごとに数えるナンバー（バンドごと）
    multiRules: {
      '管内局': { home: ['市', '郡', '区'], other: ['都府県支庁'] },
      '管外局': { home: ['市', '郡', '区'], other: [] }
    },

    pointsPerQso: 1,
    numberMarks: [], callMarks: [],             // ナンバー・呼出符号の後ろの印（「規約_基本」。No.252）。JA0 VHF は使わない
    insideNumberShape: '', outsideNumberShape: '', // ナンバーの形（「規約_基本」。No.258）。'' は JARL のナンバー
    dupModeGroups: [],                          // 重複のモードの分け方（「規約_基本」。No.258）。空なら電信・電話・デジタル
    thirdClsName: '', thirdClsMayWork: 'all', markCls: [], // 3つ目の局区分・その局が交信できる相手・印と局区分（「規約_基本」。No.268）。JA0 VHF は使わない
    acceptCabrillo: false,                     // Cabrillo 形式のログも受け付ける（「規約_基本」。No.268）。JA0 VHF は JARL 形式だけ
    opDaysMulti: false, opDaysMax: 0,           // 運用日数をマルチに掛ける・その上限（「規約_基本」。No.258）。JA0 VHF は使わない
    abbrevNumbers: false, outsideAbbrevs: [],   // 略符号のナンバー（「規約_基本」の「ナンバーに略符号を使う」「管外局の略符号」。No.240）。JA0 VHF は数字のナンバー
    dupUnit: 'band',                            // 'band'・'bandmode'（電信・電話・デジタル）・'bandrawmode'（ログのモード欄ごと）
    dupPreferCw: true,                          // 重複のときは電信を優先する（規約_基本。審査担当が使う。申し送り No.102）
    endExclusive: false,                        // true＝終了の分ちょうどの交信は時間外（時報まで）
    entriesPerStation: 1,                       // 1局が出せる種目の数（エントリー）。1＝後の提出が前の提出を置き換える（No.209）
    swlSendersHome: 'all',                      // 管内の SWL が受信してよい送信局（'all'・'eitherHome'・'senderHome'。No.216）。JA0 VHF に SWL の種目はない
    swlSendersOutside: 'all',                   // 管外の SWL が受信してよい送信局
    singleBandReclass: false,                   // true＝1つのバンドだけのログをシングルバンドの種目に読み替える（No.224 の F4）
    checkSentChange: false,                     // true＝1通のログの中で送ったナンバーが変わっていたら要確認
    entryConditions: [],                        // 参加の条件（「規約_条件」。No.275 の H7）。JA0 VHF は使わない
    fallbackCategories: [], // 種目表にないコードのときの種目（No.300）。JA0 VHF は使わない
    // J2〜J15（指示書_△から対応する20件。No.304）。JA0 VHF は使わない
    bandNumberKinds: [], numberTailShapes: [], tailMultiShapes: [], numberAliases: [], nonNumericReview: false, numberPrefixMarks: [], numberPartOptional: false,
    noSignalReport: false, unmarkedPairInvalid: false, thirdClsPrefs: [], dailyDupCalls: [], bonusMulti: 0, bonusMultiByCls: {}, coefficients: [], allWorkedFactors: [],
    foreignPartners: false, // 海外局との交信（No.344）
    judgeType: 'number',      // 審査の形：'number'＝ナンバーを交換する（今まで）・'message'＝電文を交換する（JA0-OSO。No.345）
    message: null,            // 電文の点と決まり（「規約_電文」。judgeType が 'message' のときだけ）：{sendPoint, rcvPoint, unmatchedMinus, errorMinus, invalidErrors, minLen, maxLen, mustWord, minKinds, noRepeat, repeaterPerDay（0＝上限なし）}
    clubPartnersInvalid: false, // 社団局（サフィックスの頭が Y・Z）との交信：true＝無効にする（JA0-OSO。No.345）・'review'＝有効のまま要確認を出す（KCWA。No.356）・false＝今までどおり
    ranked: true, unrankedOrder: 'call', minQsosToSubmit: 0, prizes: [], commentWishes: [], // L1〜L5（No.337）
    noLogPartnerNoPoints: false, portableIsOtherStation: false, // 相手局のログがない交信・移動の表示が違えば別の局（No.293 の I2・I3）。JA0 VHF は使わない
    ignoredModes: [], confirmedBonus: 0, dupKeepHighest: false, // 数えないモード・照合できた交信に足す点・同じバンドは点の高い1つだけ（No.275 の H4・H5）。JA0 VHF は使わない
    bandTimes: [],                              // バンド（とモード）ごとの時間帯（「規約_時間帯」。No.224 の F2）。JA0 VHF は使わない
    pointRules: [],                             // バンドごとの得点 [{ band: '2400MHz', points: 2 }]（「規約_得点」）。書いていないバンドは pointsPerQso
    scoreFormula: 'sumPointsTimesSumMulti',     // 各バンドの得点の合計 × 各バンドのマルチの合計
    tieBreak: 'earlierLastQso',                 // 同点は最終交信時刻が早い局が上位。'sameRank'＝同じ順位、'earlierFirstQso'＝交信を早く始めた局が上位（同時なら遅く終わった局。オール熊本）

    // 別枠部門：電信部門（各種目の参加局の電信の交信だけを抜き出して集計。マルチバンドのみ）
    divisions: [
      { name: '電信部門', modeClass: '電信', applyKeyword: '電信部門', opOnly: '個人',
        applyMode: 'declaredOrLog', // 'declared'＝意見欄の申告がある局だけ、'declaredOrLog'＝申告がなくても電信の交信があれば対象
        includeOtherBands: true,    // シングルバンド種目の局の、他バンド（参加種目外）の電信交信も含める
        rankBy: '都府県と管外' }    // 順位の単位：'全体'、'局区分'（管内局・管外局）、'都府県と管外'（長野県・新潟県・管外局）
    ],

    // 申告で入る部門：ジュニア部門（本来の種目の審査後総得点で、県ごとに種目をまぜて順位を付ける）
    entryDivisions: [
      { name: 'ジュニア部門', applyKeyword: 'ジュニア部門', // 意見欄にこの語がある局だけが対象（申告が必要）
        opOnly: '個人', clsOnly: '管内局',
        rankBy: '都府県',            // 順位の単位：'全体' または '都府県'（種目の県＝長野県・新潟県ごと）
        needBirthDate: false,        // true＝意見欄の生年月日を確かめる、false＝申告を信用する（規約のファイルの「規約_部門と表彰」の「生年月日の確認」）
        bornOnOrAfter: '' }          // この日以降に生まれた方（'YYYY-MM-DD'）。生年月日を確かめるときだけ使う。「基本設定」の値で上書きする
    ],

    // 登録クラブ対抗：サマリーシートの登録クラブ番号（REGCLUBNUMBER）が同じ局の、審査後総得点を合計する
    clubCompetition: {
      name: '登録クラブ対抗',
      tag: 'REGCLUBNUMBER',
      clsOnly: '管内局',              // この局区分の局だけを数える（チェックログは数えない）
      homeClubsOnly: true,            // 信越（homePrefs）の登録クラブだけが対象
      rankBy: '都府県'                // 順位の単位：'全体' または '都府県'（登録番号の頭の県＝長野県・新潟県ごと）
    },

    // 表彰：順位表で、表彰する局（クラブ）に色を付ける
    awards: {
      rule: '5局まで1位、10局まで2位、それ以上3位', // 参加局数（順位に入った局・クラブの数）と表彰する順位（規約のファイルの「規約_部門と表彰」の「表彰の基準」）
      top: { name: '信越総合通信局長賞', cls: '管内局', op: '個人', show: 5 }, // 両県を通じて最高得点の個人局（1局）。show＝参考に載せる局数
      rounding: 'ceil',               // 「参加10局につき1局」の書き方の端数：'floor'・'ceil'・'round'（JA0 VHF はこの書き方を使わない）
      areaFirstCls: '',               // この局区分の種目は、上位局のほかにエリア別1位も表彰する（例：'管外局'）。JA0 VHFは管外局全体の順位だけなので使わない
      prefFirstPrefs: [],             // 都府県別1位を表彰する都府県（No.224 の F3）
      firstWithinPercent: 0,          // エリア別・都府県別1位の条件：上位この%以内（0＝条件なし）
      firstExcludeAwarded: false      // true＝エリア別・都府県別1位から、表彰の基準で表彰する局を除く
    },

    // 意見欄の案内：ログ入力フォームの意見欄の上に出す文（規約のファイルの「規約_部門と表彰」の「意見欄の案内」。空なら出さない）
    commentGuide: '電信部門・ジュニア部門に申し込む方は、ここに「電信部門」「ジュニア部門」と書いてください。ジュニア部門は生年月日も書いてください（例：ジュニア部門 生年月日 2010年4月5日）',

    // 使うチェックコード
    checks: { D: true, X: true, B: true, N: true, I: true, A: true, O: true, T: true, Q: false, U: true, C: true },

    // 呼出符号の移動表示だけが違う場合（例：相手ログに JA0RL、自局ログに JA0RL/0）の扱い
    portableMismatch: 'X'                       // 'X'＝呼出符号の誤り、'OK'＝一致とみなす
  };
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
// ===== 20_judge.js =====
/**
 * 審査エンジン
 *   judgeContest(parsedLogs, config, master, options) → 審査結果
 *
 * parsedLogs : [{id, parsed（parseJarlLogの戻り値）, receivedAt}]
 * options    : {exceptions: [{call, cls:'管内局'|'管外局', memo}],
 *               categoryOverrides: {呼出符号: 種目コード}}
 */

const CODE_INFO = {
  D: { label: '重複交信', kind: '無得点' },
  X: { label: 'コールサインエラー', kind: '無得点' },
  B: { label: '無効なコールサイン', kind: '無得点' },
  N: { label: 'ナンバーエラー', kind: '無得点' },
  I: { label: 'バンド記載間違い', kind: '無得点' },
  A: { label: '参加種目外交信', kind: '得点対象外' },
  O: { label: 'コンテスト対象バンド外交信', kind: '得点対象外' },
  T: { label: 'コンテスト時間外交信', kind: '無得点' },
  Q: { label: '10分間ルール違反', kind: '無得点' },
  U: { label: 'ユニークコールサイン', kind: '減点なし' },
  C: { label: 'チェックログ', kind: '得点対象外' },
  R: { label: 'レピータの交信数の超過', kind: '無得点' }, // 同じレピータとの交信が1日の上限を超えた（JA0-OSO。No.347）
  V: { label: '確かめられない受信（SWL）', kind: '無得点' } // SWL：送信局・相手局のログで確かめられない受信、呼出符号が1つしかない行（No.218）
};

// ------------------------------------------------------------------ 電文を交換する形（JA0-OSO。指示書_JA0-OSO の P4・P5。No.347）
/**
 * 電文をそろえる（比べる前・字数を数える前に、両方の電文に同じことをする）：
 *   半角カナは全角に、全角の英数字は半角に（toHankaku のあと、半角カナを全角に）。ひらがなはカタカナに。
 *   濁点・半濁点を外す（ガ→カ、パ→ハ、ヴ→ウ）。小さい字は大きい字に（ャ→ヤ、ッ→ツ）。空白・「、」「。」「・」を外す。「ー」は1字として残す
 * 受付（P3）・ログ入力フォーム（P7）も、この関数と messageRuleProblems を使う
 */
const MESSAGE_HALF_KANA = 'ｦｧｨｩｪｫｬｭｮｯｰｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ';
const MESSAGE_FULL_KANA = 'ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン';
const MESSAGE_SMALL = { 'ァ': 'ア', 'ィ': 'イ', 'ゥ': 'ウ', 'ェ': 'エ', 'ォ': 'オ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ', 'ッ': 'ツ', 'ヮ': 'ワ', 'ヵ': 'カ', 'ヶ': 'ケ' };
function messageNormalize(text) {
  let t = toHankaku(String(text == null ? '' : text));
  t = t.replace(/[ｦ-ﾝ]/g, function (c) { return MESSAGE_FULL_KANA.charAt(MESSAGE_HALF_KANA.indexOf(c)); }).replace(/[ﾞﾟ]/g, '');
  t = t.replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }); // ひらがな → カタカナ
  t = t.normalize ? t.normalize('NFD').replace(/[\u3099\u309A]/g, '').normalize('NFC') : t; // 濁点・半濁点を外す
  t = t.replace(/[ァィゥェォャュョッヮヵヶ]/g, function (c) { return MESSAGE_SMALL[c]; });
  return t.replace(/[\s、。・,.\u3000]/g, '').toUpperCase();
}

/** 2つの電文（そろえたもの）の誤りの数（抜けた字・余計な字・違う字をそれぞれ1字。編集距離） */
function messageErrors(a, b) {
  a = String(a || ''); b = String(b || '');
  let prev = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1)));
    prev = cur;
  }
  return prev[b.length];
}

/**
 * 送った電文の決まりの確かめ（cfg.message。受けた電文は確かめない）。sentMsgs：送った電文の一覧（交信の順。書かれたまま）。
 * 戻り値：[{index（0から。ログ全体のことなら -1）, message（文）}]。決まりに合えば []
 *   ・そろえた後の字数が minLen～maxLen　・カタカナ・数字・「ー」だけ　・mustWord（クンレン）が入っている
 *   ・送った電文の種類が minKinds 以上（ログ全体）　・noRepeat なら、すぐ前の交信と同じ電文でない
 */
function messageRuleProblems(cfg, sentMsgs) {
  const m = cfg && cfg.message;
  const out = [];
  if (!m) return out;
  const list = (sentMsgs || []).map(messageNormalize);
  const must = m.mustWord ? messageNormalize(m.mustWord) : '';
  list.forEach(function (t, i) {
    const raw = String(sentMsgs[i] == null ? '' : sentMsgs[i]).trim();
    if (!t) { out.push({ index: i, message: '送った電文がありません' }); return; }
    if (t.length < m.minLen || t.length > m.maxLen) out.push({ index: i, message: '送った電文「' + raw + '」が ' + t.length + ' 字です（' + m.minLen + '～' + m.maxLen + ' 字。濁点・半濁点・空白は数えません）' });
    if (!/^[ア-ンー0-9]+$/.test(t)) out.push({ index: i, message: '送った電文「' + raw + '」に、カタカナ・数字・「ー」でない字があります' });
    if (must && t.indexOf(must) < 0) out.push({ index: i, message: '送った電文「' + raw + '」に「' + m.mustWord + '」が入っていません' });
    if (m.noRepeat && i > 0 && list[i - 1] && t === list[i - 1]) out.push({ index: i, message: '送った電文「' + raw + '」が、すぐ前の交信と同じです' });
  });
  const kinds = {};
  list.forEach(function (t) { if (t) kinds[t] = true; });
  if (list.length && Object.keys(kinds).length < m.minKinds) out.push({ index: -1, message: '送った電文が ' + Object.keys(kinds).length + ' 種類です（' + m.minKinds + ' 種類以上）' });
  return out;
}

/** 社団局（呼出符号のエリアの数字の後ろが Y・Z で始まる局）か（「社団局との交信」が「無効にする」。JA0-OSO。No.347） */
function isClubCall(call) {
  const m = JA_CALL_RE.exec((call && call.base) || '');
  return !!m && m[3].length === 3 && /^[YZ]/.test(m[3]); // 局の種目の確かめ（callsignKindAlerts）と同じ：サフィックスが3文字で、頭が Y・Z
}

/**
 * 電文の照合と得点（P5）。照合（crossCheck）のあと、得点の前に動かす。交信ごとに：
 *   ・今の審査で無効の交信（時間外・バンド外・デジタル・社団局・呼出符号の誤りなど）はそのまま
 *   ・同じレピータとの交信が1日（日本時間）に repeaterPerDay を超えたら、超えた分を無効（R）
 *   ・相手局のログにその交信が見つかれば、e1（自局の送った電文と相手の受けた電文の誤り）・e2（相手の送った電文と自局の受けた電文の誤り）を数え、
 *     どちらかが invalidErrors 以上なら交信全体を無効（N）、ほかは sendPoint＋rcvPoint－(e1＋e2)×errorMinus 点（0点より下にしない）。
 *     見つからなければ sendPoint＋rcvPoint－unmatchedMinus 点
 *   ・同じ局：いちばん早い有効な交信だけ得点にし、ほかは0点（有効のまま。交信した日には数える。q.sameStation）
 *   q.sentErrors（e1）・q.rcvdErrors（e2）・q.matched・q.msgPoints（得点。pointsOf が使う）を入れる
 */
function messageScore(logs, ctx) {
  const m = ctx.config.message || {};
  logs.forEach(function (log) {
    if (log.isSwl) return;
    const sorted = log.qsos.slice().sort(function (a, b) { return (a.minutes || 0) - (b.minutes || 0) || a.raw.lineNo - b.raw.lineNo; });
    if (m.repeaterPerDay) {
      const n = {};
      sorted.forEach(function (q) {
        const rp = toHankaku(String(q.raw.repeater || '')).toUpperCase().replace(/\s+/g, '');
        if (!rp || q.code || q.minutes == null) return;
        const k = minutesToJst(q.minutes).slice(0, 10) + '|' + rp;
        n[k] = (n[k] || 0) + 1;
        if (n[k] > m.repeaterPerDay) setCode(q, 'R', '同じレピータ（' + q.raw.repeater + '）との交信が、1日 ' + m.repeaterPerDay + ' 交信を超えました'); // R は「規約_チェック」にないので、いつも付ける
      });
    }
    sorted.forEach(function (q) {
      q.msgPoints = 0;
      if (q.code) return;
      const c = q.match && !q.nil ? q.match.qso : null;
      if (!c) { q.matched = false; q.msgPoints = Math.max(0, m.sendPoint + m.rcvPoint - m.unmatchedMinus); return; }
      q.matched = true;
      q.sentErrors = messageErrors(messageNormalize(q.raw.sentMsg), messageNormalize(c.raw.rcvdMsg));
      q.rcvdErrors = messageErrors(messageNormalize(c.raw.sentMsg), messageNormalize(q.raw.rcvdMsg));
      if (Math.max(q.sentErrors, q.rcvdErrors) >= m.invalidErrors) {
        setCode(q, 'N', '電文の誤りが ' + Math.max(q.sentErrors, q.rcvdErrors) + ' 字あり（送った電文 ' + q.sentErrors + ' 字・受けた電文 ' + q.rcvdErrors + ' 字）、' +
          m.invalidErrors + ' 字以上なので交信全体を無効にしました', ctx);
        return;
      }
      q.msgPoints = Math.max(0, m.sendPoint + m.rcvPoint - (q.sentErrors + q.rcvdErrors) * m.errorMinus);
    });
    const first = {};
    sorted.forEach(function (q) {
      if (q.code) return;
      const k = q.call.full;
      if (!first[k]) { first[k] = q; return; }
      q.sameStation = true;
      q.msgPoints = 0;
      q.note = '同じ局の2回目（初回 ' + first[k].raw.date + ' ' + first[k].raw.time + '）。得点にしません（交信した日には数えます）';
    });
    // 参加できる局（0エリアの局と、/0 を付けた局。電文の形ではナンバーがないので呼出符号で見る。審査担当が決めた。No.347）
    if (!log.isChecklog && !callInHomeArea(log.call, ctx.config)) {
      log.alerts.push({ level: '要確認', message: '呼出符号 ' + log.call.full + ' は ' + ctx.config.homeArea + 'エリアの局でも、/' + ctx.config.homeArea + ' を付けた局でもありません。参加できる局か確かめてください' });
    }
    // 送った電文の決まり（受付で不備にするので、審査では「要確認」に出すだけ）
    const probs = messageRuleProblems(ctx.config, log.qsos.map(function (q) { return q.raw.sentMsg; }));
    if (probs.length) {
      log.alerts.push({ level: '要確認', message: '送った電文が規約の決まりに合いません：' + probs.slice(0, 5).map(function (p) {
        return (p.index >= 0 ? log.qsos[p.index].raw.lineNo + '行目 ' : '') + p.message; }).join('／') + (probs.length > 5 ? ' ほか ' + (probs.length - 5) + ' 件' : '') });
    }
  });
}

function judgeContest(parsedLogs, config, master, options) {
  parsedLogs = assignEntries(parsedLogs, config); // 呼出符号の「-2」を外し、1局が2つ以上の種目に出るコンテストはエントリーに分ける（No.211）
  // 開催部門のあるコンテスト（新潟）は、開催部門ごとに審査してまとめる（申し送り No.145）。ないコンテストは今までどおり
  if (config.sections && config.sections.length) return judgeContestSections(parsedLogs, config, master, options || {});
  return judgeContestOne(parsedLogs, config, master, options);
}

// ------------------------------------------------------------------ エントリー（1局が2つ以上の種目に出る。指示書_1局が2つの種目に出る の 4.3。No.211・No.213）
/** 提出ログのファイル名に付くエントリーの番号（受付担当が2つ目から付ける。例：「JA0RL_エントリー2.txt」「JA0RL_3_7MHz部門_エントリー2.txt」） */
const ENTRY_FILE_RE = /_エントリー([0-9０-９]+)(?:\.[^.]*)?$/;

/**
 * 局の一覧の行の鍵（90_gas_main.js の stationKey_ と同じ形）。エントリーの番号が2以上のときだけ「本体|開催部門|番号」
 * （開催部門がなければ「本体||2」）。1・なしなら今までどおり（本体、開催部門があれば「本体|開催部門」）
 */
function entryKey(base, section, no) {
  if (+no > 1) return base + '|' + (section || '') + '|' + (+no);
  return section ? base + '|' + section : base;
}

/** 局の中の、ほかのエントリーと見分ける印（エントリーに分けたログは「局の鍵」、ほかはログごとの番号。照合で同じ局を見分ける） */
function logStationId(l) { return l.entryGroup ? 'g:' + l.entryGroup : l.key; }

/** 局の一覧・要確認で、同じ局のエントリーを見分ける表示（エントリーが2つ以上の局だけ「JA0RL（NCVU）」。ほかは呼出符号だけ） */
function entryCallLabel(l) {
  return l.entryCount > 1 ? l.call.full + '（' + (l.categoryCode || l.declaredCategory || '種目なし') + '）' : l.call.full;
}

/**
 * 審査の前に、提出ログをエントリーに分ける（No.211）。
 *   ・どのコンテストでも、サマリーの呼出符号の後ろの「-数字」を外して読む（受付の stripEntrySuffix と同じ。05_intake.js。指示書の 3. の 4.）
 *   ・「1局が出せる種目の数」（cfg.entriesPerStation）が2以上のときだけ、局（＋申告の種目の開催部門）ごとに、受け付けた時刻の順に見て
 *     （受付の chooseEntries と同じ決まり）、種目が重なるログは出し直し（後のログを使い、前のログは審査に入れない。「情報」）、
 *     重ならなければ別のエントリー、数を超えたログは審査に入れない（「要確認」）
 *   ・エントリーの番号は、ファイル名の「_エントリー2」があればその番号、なければ空いている番号を小さい順に（局の一覧の行と合わせるため）
 * 戻り値：審査に入れるログ（pl に entryNo・entryGroup・entryCount・entryNotes・callRaw を足す）
 */
/**
 * Cabrillo 形式のログの種目コード（No.269。指示書の 4. の(2)）：「CATEGORY:」の行が種目コード（規約の種目・チェックログのコード）ならそれ、
 * その行の語のどれかが種目コードならその語、なければ「SOAPBOX:」（summary.COMMENTS）の語のどれか。{code, from: 'CATEGORY'|'SOAPBOX'|''}。
 * 見つからなければ code は「CATEGORY:」に書いたまま（種目表にない種目コードとして審査・受付が不備にする）
 */
function cabrilloCategoryCode(summary, cfg) {
  const known = function (c) { return categoriesOfCode(cfg, c).length > 0 || cfg.checklogCodes.indexOf(c) >= 0; };
  const written = String(summary.CATEGORYCODE || '').toUpperCase().trim();
  if (written && known(written)) return { code: written, from: 'CATEGORY' };
  const words = function (t) { return toHankaku(String(t || '')).toUpperCase().split(/[\s,、，;:：]+/).filter(String); };
  const a = words(written).filter(known)[0];
  if (a) return { code: a, from: 'CATEGORY' };
  const b = words(summary.COMMENTS).filter(known)[0];
  if (b) return { code: b, from: 'SOAPBOX' };
  return { code: written, from: '' };
}

function assignEntries(parsedLogs, cfg) {
  const limit = Math.max(1, +cfg.entriesPerStation || 1);
  // 渡されたログの形は変えない（写しに番号などを足す。同じログでもう一度審査しても、前の番号が残らない）
  parsedLogs = parsedLogs.map(function (pl) { return Object.assign({}, pl, { entryNo: 0, entryGroup: '', entryCount: 0, callRaw: '' }); });
  parsedLogs.forEach(function (pl) {
    const s = pl.parsed.summary, raw = String(s.CALLSIGN || '').trim();
    // 受付の stripEntrySuffix（05_intake.js）。05_intake.js を読み込まないテスト（規約の設定）でも動くように、ないときは同じ式で外す
    const cut0 = raw.replace(/[-－‐−][0-9０-９]+(?=[\/／]|$)/, '');
    const st = typeof stripEntrySuffix === 'function' ? stripEntrySuffix(raw) : (normalizeCall(cut0).valid ? cut0 : raw); // SWL番号「JA0-12345」は外さない
    pl.entryNotes = [];
    if (st !== raw) {
      pl.parsed = Object.assign({}, pl.parsed, { summary: Object.assign({}, s, { CALLSIGN: st }) }); pl.callRaw = raw;
      const cut = (/[-－‐−][0-9０-９]+/.exec(raw) || [''])[0];
      pl.entryNotes.push({ level: '情報', message: 'サマリーの呼出符号「' + raw + '」の「' + cut + '」を外して、' + st + ' として読んでいます' });
    }
    // 呼出符号の後ろの印（静岡の /QRP。「規約_基本」の「呼出符号の後ろの印」。11_settings.js の settingsSplitCallMark）：印を外した呼出符号で審査・照合する。
    // 印は pl.callMark に残す（No.253）
    pl.callMark = '';
    if ((cfg.callMarks || []).length) {
      const cm = settingsSplitCallMark(cfg, pl.parsed.summary.CALLSIGN || '');
      if (cm.mark) {
        pl.parsed = Object.assign({}, pl.parsed, { summary: Object.assign({}, pl.parsed.summary, { CALLSIGN: cm.call }) });
        pl.callMark = cm.mark;
      }
    }
    // Cabrillo 形式のログ（No.269）：「CATEGORY:」の中の種目コード、なければ「SOAPBOX:」（意見欄）の中の種目コードを種目コードにする
    if (pl.parsed.format === 'cabrillo') {
      const cc = cabrilloCategoryCode(pl.parsed.summary, cfg);
      pl.cabrilloCategory = { written: pl.parsed.summary.CATEGORYCODE || '', code: cc.code, from: cc.from };
      if (cc.code !== (pl.parsed.summary.CATEGORYCODE || '')) {
        pl.parsed = Object.assign({}, pl.parsed, { summary: Object.assign({}, pl.parsed.summary, { CATEGORYCODE: cc.code }) });
      }
    }
  });
  if (limit <= 1) return parsedLogs;
  const catSection = {};
  cfg.categories.forEach(function (c) { if (catSection[c.code] == null) catSection[c.code] = c.section || ''; });
  const overlaps = function (a, b) {
    if (a === b) return true;
    const x = categoriesOfCode(cfg, a), y = categoriesOfCode(cfg, b); // 11_settings.js
    if (!x.length || !y.length) return false; // 規約にない種目コード（チェックログなど）は、同じコードのときだけ重なる
    return x.some(function (c) { return y.some(function (d) { return categoriesOverlap(cfg, c, d); }); });
  };
  const time = function (pl) { const t = pl.receivedAt ? new Date(pl.receivedAt).getTime() : 0; return isNaN(t) ? 0 : t; };
  const groups = {}, order = [];
  parsedLogs.forEach(function (pl, i) {
    const s = pl.parsed.summary, code = resolveDeclaredCategory(cfg, s, pl.parsed.qsos).code; // 種目表の書き方にそろえる（No.294）
    const g = normalizeCall(s.CALLSIGN || '').base + '|' + (catSection[code] || '');
    if (!groups[g]) { groups[g] = []; order.push(g); }
    groups[g].push({ pl: pl, i: i, code: code });
  });
  const keep = {};
  order.forEach(function (g) {
    const list = groups[g].slice().sort(function (a, b) { return time(a.pl) - time(b.pl) || a.i - b.i; });
    const entries = [], over = [];
    list.forEach(function (it) {
      const hit = entries.filter(function (e) { return overlaps(e.code, it.code); })[0];
      if (hit) {
        it.pl.entryNotes.push({ level: '情報', message: '同じ局の前のログ「' + hit.pl.id + '」（' + (hit.code || '種目コードなし') + '）と種目が重なるため、出し直しとして、' +
          'このログ（' + (it.code || '種目コードなし') + '）で審査しています。前のログは審査に入れていません' });
        hit.pl = it.pl; hit.code = it.code; hit.i = it.i;
      } else if (entries.length < limit) entries.push(it);
      else over.push(it);
    });
    over.forEach(function (it) {
      entries[0].pl.entryNotes.push({ level: '要確認', message: '1局が出せる種目の数（' + limit + 'つ）を超えるログ「' + it.pl.id + '」（' + (it.code || '種目コードなし') +
        '）があります。審査に入れていません（採用している種目：' + entries.map(function (e) { return e.code; }).join('、') + '）' });
    });
    // 番号：ファイル名の番号を先に使い、残りは空いている番号を小さい順に
    const used = {};
    entries.forEach(function (e) {
      const m = ENTRY_FILE_RE.exec(String(e.pl.id || ''));
      const n = m ? +toHankaku(m[1]) : 0;
      if (n >= 1 && !used[n]) { e.no = n; used[n] = true; }
    });
    let next = 1;
    entries.forEach(function (e) {
      if (e.no) return;
      while (used[next]) next++;
      e.no = next; used[next] = true;
    });
    entries.forEach(function (e) {
      e.pl.entryNo = e.no; e.pl.entryGroup = g; e.pl.entryCount = entries.length;
      keep[e.i] = true;
    });
  });
  return parsedLogs.filter(function (pl, i) { return keep[i]; });
}

/**
 * 同じ局の2つのエントリーに、同じ交信（同じ相手・同じバンド・時刻の差が許す範囲）が書いてあれば、両方のログに「要確認」（No.211）
 */
function sameQsoInEntriesAlerts(logs, ctx) {
  const tol = ctx.config.timeToleranceMin, byStation = {};
  logs.forEach(function (l) { if (l.entryGroup) (byStation[l.entryGroup] = byStation[l.entryGroup] || []).push(l); });
  Object.keys(byStation).forEach(function (g) {
    const list = byStation[g];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const A = list[i], B = list[j], idx = {};
        if (A.isAjd || B.isAjd) continue; // AJD のエントリーは、ほかの部門と同じ交信を使ってよい（F8。No.236）
        B.qsos.forEach(function (q) {
          if (q.minutes == null) return;
          const k = q.call.full + '|' + q.bandName;
          (idx[k] = idx[k] || []).push(q);
        });
        const hits = A.qsos.filter(function (q) {
          return q.minutes != null && (idx[q.call.full + '|' + q.bandName] || []).some(function (c) { return Math.abs(c.minutes - q.minutes) <= tol; });
        });
        if (!hits.length) continue;
        const ex = hits[0].raw;
        const text = function (other) {
          return '同じ交信が、この局のもう1つのエントリー（' + (other.categoryCode || '種目なし') + '）のログにもあります（' + hits.length + '件。例：' +
            [ex.date, ex.time, hits[0].bandName, hits[0].call.full].join(' ') + '）。どちらのエントリーの交信か確かめてください';
        };
        A.alerts.push({ level: '要確認', message: text(B) });
        B.alerts.push({ level: '要確認', message: text(A) });
      }
    }
  });
}

/** 1つのまとまり（開催部門のないコンテスト全体、または1つの開催部門）の審査。options.section：開催部門名（log.section に入れる） */
function judgeContestOne(parsedLogs, config, master, options) {
  options = options || {};
  const ctx = buildContext(config, master, options);
  const logs = parsedLogs.map(function (pl) { return prepareLog(pl, ctx); });
  logs.forEach(function (l, i) { l.key = (options.section ? options.section + ':' : '') + 'k' + i; l.section = options.section || ''; }); // ファイル名が重なっても区別できる内部の番号
  // SWL のログ（No.218）は、ほかの局の照合・NIL・ユニーク・種類の違うナンバーの見分けに使わない。電信部門・申告で入る部門・登録クラブ対抗にも入れない
  const stations = logs.filter(function (l) { return !l.isSwl; }), swls = logs.filter(function (l) { return l.isSwl; });
  logs.forEach(function (log) { singleChecks(log, ctx); });
  sameQsoInEntriesAlerts(stations, ctx); // 同じ局の2つのエントリーに同じ交信（No.211）
  crossCheck(stations, ctx);
  if (config.judgeType === 'message') messageScore(stations, ctx); // 電文の照合と得点（JA0-OSO。No.347）
  swlCrossCheck(swls, stations, ctx);
  ctx.kindAlerts = judgeKindErrors(stations, ctx);
  if (config.dupPreferCw) logs.forEach(function (log) { markDuplicatesPreferCw(log, ctx); }); // 無効でない交信の中で電信を優先（申し送り No.102）
  logs.forEach(function (log) { entryConditionChecks(log, ctx); }); // 参加の条件（H7。No.276）
  logs.forEach(function (log) {
    scoreLog(log, ctx);
    if (log.isAjd) ajdScore(log);
    if (log.isSwl || log.isAjd) { log.divisions = []; log.entryDivisions = []; return; } // AJD は電信部門などの別枠部門に入れない（No.236）
    scoreDivisions(log, ctx); scoreEntryDivisions(log, ctx);
  });
  logs.forEach(function (log) { if (log.isSwl || log.isAjd) log.club = null; else clubOf(log, ctx); }); // AJD は登録クラブ対抗に入れない（No.236）
  const globalAlerts = collectAlerts(logs, ctx);
  periodAlerts(logs, ctx).reverse().forEach(function (a) { globalAlerts.unshift(a); }); // 「要確認」シートのいちばん上に出す
  importDateAlerts(options.importDates, config).forEach(function (a) { globalAlerts.push(a); });
  hokkaidoMasterAlerts(master, config).forEach(function (a) { globalAlerts.push(a); });
  const rankings = rankLogs(logs, ctx), clubRankings = rankClubs(logs, ctx);
  const awards = markAwards(rankings, clubRankings, config);
  if (awards.error) globalAlerts.push({ level: '要確認', message: awards.error });
  return { config: config, logs: logs, rankings: rankings, clubRankings: clubRankings, awardGroups: awards.groups, alerts: globalAlerts,
    specialAwards: specialAwardNames(logs), // 特別賞の名前（局の一覧の「特別賞」。No.139）
    suggestions: suggestSheetEntries(logs, ctx) };
}

/**
 * 開催部門のあるコンテスト（新潟）の審査（申し送り No.145。設計の案の 1.3）。
 *   ・ログの開催部門は、種目コード（局の一覧の「種目の変更」があればその種目）の「規約_種目」の開催部門。
 *     チェックログの種目コード（CHECKLOG など）は、交信の日時がいちばん多く入る開催部門にする
 *   ・どの開催部門にも当たらないログは、どの開催部門にも入れない（順位・照合・クラブ対抗に使わない）。「要確認」に出す
 *   ・開催部門ごとに、その開催部門の開催期間・種目だけの設定で judgeContestOne を動かす。照合は同じ開催部門のログの中だけ
 *   ・局の一覧の委員の判断（options の categoryOverrides・publicReasons・specialAwards）は「呼出符号の本体|開催部門」の鍵で読む
 *     （90_gas_main.js の stationKey_。行は「局と開催部門」ごと）。局区分（options.exceptions）は全部の開催部門に使う
 *   ・クラブ対抗は、全部の開催部門のログで数える（同じ局は1局。得点は開催部門ごとの審査後総得点の合計）
 * 戻り値：judgeContest と同じ形に、sections:[{name, order, periods, result（その開催部門の judgeContestOne の戻り値）}] を足したもの
 */
function judgeContestSections(parsedLogs, config, master, options) {
  const catSection = {};
  config.categories.forEach(function (c) { catSection[c.code] = c.section || ''; });
  const sectionNames = config.sections.map(function (x) { return x.name; });
  const from = function (map, base, sec, no) { map = map || {}; const k = entryKey(base, sec, no); return map[k] != null ? map[k] : null; }; // エントリーの番号（No.211）
  const inSection = function (sec, min) {
    return sec.periods.some(function (p) {
      const st = jstStringToMinutes(p.start), en = jstStringToMinutes(p.end);
      return min >= st && (config.endExclusive ? min < en : min <= en);
    });
  };
  // ログごとに開催部門を決める
  const assigned = {}, unknown = [];
  config.sections.forEach(function (x) { assigned[x.name] = []; });
  parsedLogs.forEach(function (pl) {
    const s = pl.parsed.summary;
    const call = normalizeCall(s.CALLSIGN || '');
    // 種目コードのそろえ方・読み替え（JA9 HF の S19 → 電話の部の PS19、名前の欄、日本語のコード。resolveDeclaredCategory。No.289・No.294）：
    // 読み替えたコードで開催部門を決め、prepareLog も同じ読み替えを使う（pl.categoryDecl）
    pl.categoryDecl = resolveDeclaredCategory(config, s, pl.parsed.qsos);
    const declared = pl.categoryDecl.code;
    let declSec = catSection[declared];
    let how = '';
    if (declSec == null && config.checklogCodes.indexOf(declared) >= 0) {
      // チェックログ：交信の日時から開催部門を決める
      const count = {};
      pl.parsed.qsos.forEach(function (q) {
        const m = jstToMinutes(q.date, q.time);
        if (m == null) return;
        config.sections.forEach(function (x) { if (inSection(x, m)) count[x.name] = (count[x.name] || 0) + 1; });
      });
      const best = sectionNames.filter(function (n) { return count[n]; }).sort(function (a, b) { return count[b] - count[a]; })[0];
      if (best) { declSec = best; how = 'checklog'; }
    }
    const override = from(options.categoryOverrides, call.base, declSec || '', pl.entryNo);
    let sec = declSec;
    if (override && catSection[override] != null && catSection[override] !== '') sec = catSection[override];
    const item = { pl: pl, call: call, declared: declared, declSec: declSec, override: override, how: how,
      publicReason: from(options.publicReasons, call.base, declSec || '', pl.entryNo), specialAward: from(options.specialAwards, call.base, declSec || '', pl.entryNo),
      clubCount: from(options.clubCount, call.base, declSec || '', pl.entryNo) };
    if (sec && assigned[sec]) { item.sec = sec; assigned[sec].push(item); } else unknown.push(item);
  });
  // 開催部門ごとに審査する
  const sections = [], logs = [], rankings = [], alerts = [];
  const suggestions = { categoryChanges: [], exceptions: [], checklogs: [] };
  const runOptions = function (items, sec) {
    const o = Object.assign({}, options, { section: sec, importDates: null, categoryOverrides: {}, publicReasons: {}, specialAwards: {}, clubCount: {} });
    items.forEach(function (it) {
      const k = entryKey(it.call.base, '', it.pl.entryNo);
      if (it.override) o.categoryOverrides[k] = it.override;
      if (it.publicReason) o.publicReasons[k] = it.publicReason;
      if (it.specialAward) o.specialAwards[k] = it.specialAward;
      if (it.clubCount) o.clubCount[k] = it.clubCount;
    });
    return o;
  };
  const addSuggestions = function (r, sec) {
    ['categoryChanges', 'exceptions', 'checklogs'].forEach(function (k) {
      (r.suggestions[k] || []).forEach(function (x) { x.section = sec; suggestions[k].push(x); });
    });
  };
  config.sections.forEach(function (x) {
    const items = assigned[x.name];
    const cfg = Object.assign({}, config, { periods: x.periods, sections: [],
      categories: config.categories.filter(function (c) { return c.section === x.name; }) });
    const r = judgeContestOne(items.map(function (it) { return it.pl; }), cfg, master, runOptions(items, x.name));
    r.logs.forEach(function (l, i) {
      const it = items[i];
      if (it.how === 'checklog') l.alerts.push({ level: '情報', message: 'チェックログの種目コードなので、交信の日時から「' + x.name + '」のログとして扱っています' });
      if (it.override && it.declSec != null && it.declSec !== x.name) {
        l.alerts.push({ level: '要確認', message: '「種目の変更」で、別の開催部門の種目にしています（申告 ' + (it.declared || '（空欄）') + '＝' + (it.declSec || '開催部門なし') +
          ' → ' + it.override + '＝' + x.name + '）。「' + x.name + '」として審査しています' });
      }
    });
    r.rankings.forEach(function (rk) { rk.section = x.name; });
    r.alerts.forEach(function (a) { alerts.push({ level: a.level, message: a.message, section: x.name }); });
    addSuggestions(r, x.name);
    sections.push({ name: x.name, order: x.order, periods: x.periods, result: r });
    Array.prototype.push.apply(logs, r.logs);
    Array.prototype.push.apply(rankings, r.rankings);
  });
  // どの開催部門にも当たらないログ：全部の開催期間で読み、順位・クラブ対抗には入れない
  if (unknown.length) {
    const cfg = Object.assign({}, config, { sections: [], categories: [] });
    const r = judgeContestOne(unknown.map(function (it) { return it.pl; }), cfg, master, runOptions(unknown, ''));
    r.logs.forEach(function (l, i) {
      const it = unknown[i];
      l.sectionUnknown = true;
      l.alerts.unshift({ level: '要確認', message: '種目コード「' + (it.override || it.declared || '（空欄）') + '」が、どの開催部門（' + sectionNames.join('・') +
        '）の種目にも当たりません。どの開催部門の審査にも入れていません。局の一覧の「種目の変更」で、正しい種目コードを入れてください' });
      if (l.club) { l.club.counted = false; l.club.note = '開催部門が分からないため数えません'; }
      suggestions.categoryChanges.push({ call: l.call.full, reason: '種目コードがどの開催部門にも当たりません', section: '' });
    });
    Array.prototype.push.apply(logs, r.logs);
  }
  importDateAlerts(options.importDates, config).forEach(function (a) { alerts.push(a); });
  hokkaidoMasterAlerts(master, config).forEach(function (a) { alerts.push(a); });
  // クラブ対抗は全部の開催部門をまたいで数える
  const ctx = buildContext(config, master, options);
  const clubRankings = rankClubs(logs, ctx);
  const awards = markAwards([], clubRankings, config);
  if (awards.error && !alerts.some(function (a) { return a.message === awards.error; })) alerts.push({ level: '要確認', message: awards.error });
  return { config: config, logs: logs, rankings: rankings, clubRankings: clubRankings, awardGroups: awards.groups, alerts: alerts,
    specialAwards: [], suggestions: suggestions, sections: sections };
}

/**
 * 委員会が「種目の変更」「局区分の例外リスト」で扱いを決める必要がある局を選ぶ（シートに呼出符号を自動で入れるため）。
 * 戻り値：{categoryChanges: [{call, reason}], exceptions: [{call, reason}], checklogs: [{call, certain, code}]}
 *   categoryChanges … 種目コードが種目表にない・チェックログの扱いがはっきりしない・種目の県と送信ナンバーの県が違う など
 *   exceptions      … 管内局の種目だが、0エリア以外の呼出符号、または住所欄が管内の外（JARLへの照会が必要）
 *   checklogs       … サマリーシートに「チェックログ」とあるログ（種目コードが CHECKLOG のものも）。全部、局の一覧に足す（申し送り No.125）。
 *                     certain は、ログ全体がチェックログと確かに読めたもの（種目コードが CHECKLOG、または「チェックログ」とあって
 *                     申告総得点が0か空）。局の一覧に新しく足すときだけ、「種目の変更」に code（CHECKLOG）を入れる。
 *                     一部チェックログ・申告総得点があるのに「チェックログ」とあるものなど、はっきりしないものは空のまま足す
 */
function suggestSheetEntries(logs, ctx) {
  const cfg = ctx.config, out = { categoryChanges: [], exceptions: [], checklogs: [] };
  logs.forEach(function (log) {
    const call = log.call.full;
    if (!call) return;
    const cat = [];
    if (!log.category && !log.isChecklog && !log.sharedCode) cat.push('参加種目コード「' + log.categoryCode + '」が種目表にありません');
    if (log.checklogDoubt) cat.push('申告総得点がありますが、' + log.checklogBy.join('・') + 'に「チェックログ」とあるため、全体をチェックログとして扱っています');
    if (log.partialChecklog && !log.partialChecklog.evidence) cat.push('「チェックログ」の記載が、参加種目外のバンドのことか、ログ全体のことか、はっきりしません');
    if (log.cls === '管内局' && log.situation === '管外から') cat.push('管内局の種目ですが、送信ナンバーが' + cfg.homeName + 'の外のものです');
    if (log.category && log.category.pref && log.sentPref && log.category.pref !== log.sentPref && cfg.homePrefs.indexOf(log.sentPref) >= 0) {
      cat.push('種目は' + PREF_TABLE[log.category.pref] + '内局ですが、送信ナンバーは' + PREF_TABLE[log.sentPref] + 'のものです');
    }
    if (log.sentMissing && !log.overridden) cat.push('送ったナンバーの欄が空の交信があります（順位に入れるか、チェックログにするかを決める）');
    // 記念局（8J・8N）：いったん局の一覧で保留にし、委員会が JARL の開設か調べて決める（「種目の変更」は空のまま足す。No.170）
    if (isMemorialCall(log.call, cfg) && !log.overridden && !cfg.memorialHandling) cat.push('記念局：JARL の開設か調べて、開設ならチェックログ（種目の変更に ' + cfg.checklogCodes[0] + '）');
    if (cat.length) out.categoryChanges.push({ call: call, entry: log.entryNo > 1 ? log.entryNo : 0, reason: cat.join('。') });
    if (!log.overridden && (log.declaredChecklog || log.checklogMentioned.length)) {
      const certain = log.declaredChecklog || (log.isChecklog && !log.checklogDoubt && !log.declaredTotal);
      out.checklogs.push({ call: call, entry: log.entryNo > 1 ? log.entryNo : 0, certain: !!certain, code: cfg.checklogCodes[0] });
    }
    // 管内局と管外局で同じ種目コードで、局区分が決まらない局は、局の一覧の「局区分」で選んでもらう（No.205）
    if (!log.exception && !log.isChecklog && log.sharedCode && !log.category) {
      out.exceptions.push({ call: call, entry: log.entryNo > 1 ? log.entryNo : 0, reason: '種目コード「' + log.categoryCode + '」は管内局と管外局の両方の種目にあります。送ったナンバーから決まらないので、局区分を選んでください' });
    }
    // 「管内局の決め方」が「管内で運用した局」（cfg.homeStationBy 'operation'）なら、住所・呼出符号のエリアでは確かめない（JARLへの照会は要らない。No.154）。
    // 「送るナンバーの形」（'shape'。ふるさと：全国の町村の局が管内局）も確かめない（No.259）
    if (!log.exception && log.cls === '管内局' && cfg.homeStationBy !== 'operation' && cfg.homeStationBy !== 'shape' && !log.isSwl) { // SWL は住所・エリアで確かめない（No.218）
      const ap = log.addressPref;
      if (!settingsIsHomeArea(cfg, log.call.area)) out.exceptions.push({ call: call, entry: log.entryNo > 1 ? log.entryNo : 0, reason: cfg.homeArea + 'エリア以外の呼出符号で、管内局の種目です（JARLへの照会が必要）' });
      else if (ap.home === false) out.exceptions.push({ call: call, entry: log.entryNo > 1 ? log.entryNo : 0, reason: '住所欄が' + cfg.homeName + 'の外（' + (ap.pref ? PREF_TABLE[ap.pref] : ap.how + 'で判定') + '）です（JARLへの照会が必要）' });
    }
  });
  return out;
}

const MEMORIAL_CHECKLOG_REASON = '記念局（規約によりチェックログ）';

// ------------------------------------------------------------------ 準備
function buildContext(config, master, options) {
  const bandByLabel = {};
  config.bands.forEach(function (b) {
    b.labels.concat([b.name.toUpperCase()]).forEach(function (l) { bandByLabel[l.toUpperCase()] = b; });
  });
  const exceptions = {}, previous = {};
  const clsList = settingsClsList(config); // 局の一覧の「局区分」は、管内局・管外局と3つ目の局区分（三重の県人局。No.269）だけを使う
  (options.exceptions || []).forEach(function (e) { if (clsList.indexOf(e.cls) >= 0) exceptions[normalizeCall(e.call).base] = e; });
  (options.previousExceptions || []).forEach(function (e) { if (clsList.indexOf(e.cls) >= 0) previous[normalizeCall(e.call).base] = e; });
  return {
    config: config, master: master, bandByLabel: bandByLabel, exceptions: exceptions, previous: previous,
    abbrev: settingsUsesAbbrev(config), // 略符号のナンバーを使うコンテスト（No.241）
    categoryOverrides: options.categoryOverrides || {},
    publicReasons: options.publicReasons || {}, // 委員会がチェックログにした理由（局の一覧の「公開する理由」。呼出符号の本体 → 文。No.100）
    numberAliases: Object.assign(numberAliasMap(config.numberAliases), numberAliasMap(options.numberAliases)), // 規約の「ナンバーの読み替え」（香川の17市町）に、審査のファイルのシートの行を上書き（No.321） // 審査のファイルの「ナンバーの読み替え」（都市名 → 区・市のナンバー。大都市。J14）
    clubCount: options.clubCount || {}, // 局の一覧の「登録クラブ対抗に数える」（鍵は局の一覧の行の鍵 → '数える'|'数えない'。No.211）
    coefficients: options.coefficients || {}, // 局の一覧の「係数」（鍵は局の一覧の行の鍵 → 係数の名前。J5。No.305）
    bonus: options.bonus || {}, // 局の一覧の「加点」（鍵は局の一覧の行の鍵 → 書いた文。委員会が総得点に足す点。F7。No.225）
    specialAwards: options.specialAwards || {}, // 委員が局を選んで付ける賞（局の一覧の「特別賞」。呼出符号の本体 → 文。「、」で2つ以上。No.139）
    clubs: options.clubs || null, // 登録クラブ一覧 {登録番号: {no, name, pref}}。取り込んでいなければ null
    periods: config.periods.map(function (p) {
      return { start: jstStringToMinutes(p.start), end: jstStringToMinutes(p.end) };
    }),
    bandTimes: bandTimesWithPeriods(config)
  };
}

/**
 * 「規約_時間帯」（バンド・モードごとの時間帯。F2。No.225）の行に、時間帯の日時（periods）を付けたもの。
 * 規約のファイルを読む所（settingsConfigWithBasic_）が付けた periods があればそれを、なければ「基本設定」の開催期間（config.periods）から作る
 */
function bandTimesWithPeriods(config) {
  const byLabel = {};
  (config.periods || []).forEach(function (p, i) { byLabel['開催期間' + (i + 1)] = p; });
  return (config.bandTimes || []).map(function (bt) {
    if (bt.periods && bt.periods.length) return bt;
    const p = settingsBandTimePeriod(bt, byLabel);
    return Object.assign({}, bt, { periods: p ? [p] : [] });
  });
}

/** 交信のバンド・モードの時間帯（「規約_時間帯」。F2）に入っているか。当てはまる行がなければ null（開催期間だけで見る） */
function inBandTime(q, ctx, log) {
  if (!ctx.bandTimes.length || !q.band || !q.modeClass || q.minutes == null) return null;
  // 種目ごとの時間（「規約_時間帯」の「種目」。フィールドデーのオールバンドモーニング・電信電話記念日のジュニア。J11）：自局の種目コードを渡す
  const list = bandTimesFor({ bands: ctx.config.bands, bandTimes: ctx.bandTimes }, q.band.name, q.modeClass, log ? log.categoryCode : '');
  if (!list) return null;
  const exclusive = !!ctx.config.endExclusive;
  const hit = list.some(function (p) {
    const s = jstStringToMinutes(p.start), e = jstStringToMinutes(p.end);
    return q.minutes >= s && (exclusive ? q.minutes < e : q.minutes <= e);
  });
  return { ok: hit, text: list.map(function (p) { return String(p.start).slice(11) + '〜' + String(p.end).slice(11); }).join('、') };
}

/**
 * 種目コードを種目表の書き方にそろえる（日本語・空白・全角の入った種目コード。オール千葉の「X-QRP CW」。settingsNormalizeCategoryCode。I5。No.294）。
 * 種目表（とチェックログのコード）にあれば、その書き方を返す。なければ今までどおり大文字にしたもの
 */
function canonicalCategoryCode(cfg, code) {
  const n = settingsNormalizeCategoryCode(code);
  const hit = (cfg.categories || []).filter(function (c) { return settingsNormalizeCategoryCode(c.code) === n; })[0];
  if (n && hit) return hit.code;
  const k = (cfg.checklogCodes || []).filter(function (x) { return settingsNormalizeCategoryCode(x) === n; })[0];
  if (n && k) return k;
  return String(code == null ? '' : code).toUpperCase().trim();
}
/**
 * サマリーの種目コードから、審査で使う種目コードを決める（受付と同じ順。No.289・No.294）：
 *   1. 種目表の書き方にそろえて、種目表（チェックログのコード）にあればそれ
 *   2. 同じ種目コードを開催部門で読み替える（JA9 HF。settingsResolveCategoryCode）→ resolution
 *   3. 種目の名前の欄の語で決める（胆振日高の「管内」＋「個人局 HF 電信マルチバンド部門」。settingsCategoryFromName。I4）→ byName（種目）
 *   どれでもなければ、もとのコード（「種目コードが規約にない」）
 */
function resolveDeclaredCategory(cfg, summary, qsos) {
  const raw = String(summary.CATEGORYCODE || '').trim();
  const code = canonicalCategoryCode(cfg, raw);
  if (!raw || categoriesOfCode(cfg, code).length || (cfg.checklogCodes || []).indexOf(code) >= 0) return { code: code };
  const rs = settingsResolveCategoryCode(cfg, raw, qsos);
  if (rs.resolved) return { code: canonicalCategoryCode(cfg, rs.code), resolution: rs };
  const byName = settingsCategoryFromName(cfg, raw, summary.CATEGORYNAME || '', '');
  if (byName) return { code: byName.code, byName: byName };
  // 種目コードの前後に種目の名前を続けて書いたコード（エスカルゴの「3 移動局」。受付の categoryCodeWithName と同じ。No.316）
  const withName = typeof categoryCodeWithName === 'function' ? categoryCodeWithName(cfg, raw) : null;
  if (withName) return { code: canonicalCategoryCode(cfg, withName.code), withName: withName };
  return { code: code };
}

function prepareLog(pl, ctx) {
  const cfg = ctx.config, s = pl.parsed.summary;
  const call = normalizeCall(s.CALLSIGN || '');
  let code = String(s.CATEGORYCODE || '').toUpperCase().trim();
  // 局の一覧の委員の判断：2つ目からのエントリーは「本体||2」の行（entryKey）だけを見る（1つ目は今までどおり。No.211）
  const ek = pl.entryNo > 1 ? entryKey(call.base, '', pl.entryNo) : null;
  const pick = function (map) { return ek ? map[ek] : (map[call.full] || map[call.base]); };
  const overridden = pick(ctx.categoryOverrides);
  const log = {
    id: pl.id, parsed: pl.parsed, receivedAt: pl.receivedAt || null,
    call: call, callMark: pl.callMark || '', declaredCategory: code, alerts: (pl.entryNotes || []).slice(), qsos: [], // callMark：サマリーの呼出符号の後ろの印（静岡の /QRP。No.253）
    entryNo: pl.entryNo || 0, entryGroup: pl.entryGroup || '', entryCount: pl.entryCount || 0, callRaw: pl.callRaw || ''
  };
  log.declaredChecklog = cfg.checklogCodes.indexOf(code) >= 0; // 申告の種目コードが CHECKLOG
  log.checklogMentioned = checklogMentions(s); // サマリーシートで「チェックログ」とある場所（局の一覧に足すため。No.125）
  log.listChange = overridden || ''; // 局の一覧の「種目の変更」（確定結果に入れる。No.125）
  log.publicReason = String(pick(ctx.publicReasons) || '').trim();
  log.clubChoice = String(pick(ctx.clubCount) || '').trim(); // 局の一覧の「登録クラブ対抗に数える」（空・数える・数えない。No.211） // 局の一覧の「公開する理由」
  // 局の一覧の「加点」（委員会が総得点に足す点。島根の移動得点など。F7。No.225）。数でなければ足さずに「要確認」。
  // 空なら、移動得点の種目の移動局に移動得点を足す（portablePoints。No.232）
  // 局の一覧の「係数」（「規約_係数」の名前。京都の N25・フィールドデーの FD-A。J5。No.305）。規約にない名前なら掛けずに「要確認」
  log.coefficientName = String(pick(ctx.coefficients) || '').trim();
  log.coefficientNone = log.coefficientName === 'なし'; // 「なし」＝係数を掛けない（自動で入れる係数も入れない。6mAM。No.321）
  if (log.coefficientNone) log.coefficientName = '';
  if (log.coefficientName && !settingsCoefficient(cfg, log.coefficientName)) {
    log.alerts.push({ level: '要確認', message: '局の一覧の「係数」の「' + log.coefficientName + '」は規約の係数（' + ((cfg.coefficients || []).map(function (c) { return c.name; }).join('・') || 'なし') + '）にありません。掛けていません' });
    log.coefficientName = '';
  }
  // 係数を書いていない局で、サマリーに係数の名前（FD-A など）が書いてあれば「要確認」（委員が局の一覧の「係数」に書く）
  if (!log.coefficientName && !log.coefficientNone && (cfg.coefficients || []).length && !cfg.coefficients.some(function (c) { return (c.autoWords || []).length; })) {
    const st = toHankaku(Object.keys(s).filter(function (k) { return k !== 'OATH'; }).map(function (k) { return s[k] || ''; }).join(' ')).toUpperCase();
    const hit = cfg.coefficients.filter(function (c) { return st.indexOf(String(c.name).toUpperCase()) >= 0; })[0];
    if (hit) log.alerts.push({ level: '要確認', message: 'サマリーシートに「' + hit.name + '」と書いてあります。係数 ×' + hit.factor + ' を掛けるときは、局の一覧の「係数」に ' + hit.name + ' と書いてください' });
  }
  const bonusText = String(pick(ctx.bonus) || '').trim();
  log.bonus = 0;
  if (bonusText) {
    const bt = toHankaku(bonusText).replace(/[,\s点]/g, '').replace(/^＋|^\+/, '').replace(/^[－−ー]/, '-');
    if (/^-?\d+$/.test(bt)) log.bonus = +bt;
    else log.alerts.push({ level: '要確認', message: '局の一覧の「加点」の「' + bonusText + '」が数として読めません。総得点に足していません（例：1000）' });
  }
  log.specialAwards = String(pick(ctx.specialAwards) || '').split(/[、,，;；\n]/)
    .map(function (x) { return x.trim(); }).filter(function (x, i, all) { return x && all.indexOf(x) === i; }); // 局の一覧の「特別賞」（No.139）
  // 種目コードのそろえ方・読み替え（resolveDeclaredCategory。JA9 HF・胆振日高・オール千葉。No.289・No.294）：
  // 委員会が「種目の変更」で決めていれば、そちらを使う
  const rd = pl.categoryDecl || resolveDeclaredCategory(cfg, s, pl.parsed.qsos);
  if (!overridden) code = rd.code;
  const rs = rd.resolution;
  if (rs && !overridden) {
    log.categoryResolution = rs;
    log.alerts.push({ level: '情報', message: '種目コード ' + rs.original + ' を、交信の日付から' + rs.section + 'の ' + code + ' として審査しました' });
  }
  if (rd.byName && !overridden) {
    log.categoryByName = rd.byName;
    log.alerts.push({ level: '情報', message: '種目コードの欄「' + (s.CATEGORYCODE || '') + '」と種目名の欄「' + (s.CATEGORYNAME || '') + '」から、種目 ' + code + '（' + rd.byName.cls + '）として審査しました' });
  }
  if (rd.withName && !overridden) {
    log.categoryWithName = rd.withName;
    log.alerts.push({ level: '情報', message: '種目コードの欄「' + (s.CATEGORYCODE || '') + '」を、種目 ' + code + '（' + rd.withName.name + '）として審査しました（種目コードの後ろに種目の名前が続いていました）' });
  }
  if (overridden) {
    log.overridden = true;
    // 申告と同じ種目コード（CHECKLOG を自動で入れた局など）なら、変更の知らせは出さない
    if (overridden !== code) log.alerts.push({ level: '情報', message: '参加種目を ' + code + ' から ' + overridden + ' に変更しています（委員会の変更）' });
    code = canonicalCategoryCode(cfg, overridden);
  }
  log.categoryCode = code;
  log.isChecklog = cfg.checklogCodes.indexOf(code) >= 0;
  // SWL の種目（「規約_種目」の「SWL」。11_settings.js の categoryIsSwl。No.218）：交信の行は「送信局・相手局・聞いたナンバー」
  log.isSwl = !log.isChecklog && categoriesOfCode(cfg, code).some(categoryIsSwl);
  // 記念局（「規約_基本」の「記念局の頭」）で、「記念局の扱い」が「チェックログ」（QRP・岡山）：委員会の変更がなければチェックログにする。
  // 公開する理由は、局の一覧の「公開する理由」がなければ「記念局（規約によりチェックログ）」（F5。No.225）
  if (!overridden && !log.isChecklog && cfg.memorialHandling === 'checklog' && isMemorialCall(call, cfg)) {
    log.isChecklog = true;
    log.memorialChecklog = true;
    log.committeeChecklog = { publicReason: log.publicReason || MEMORIAL_CHECKLOG_REASON };
  }
  // 委員会が「種目の変更」でチェックログにした局：公開する理由（審査結果・確定結果・結果のページの「チェックログとした理由」に出す。No.100）
  if (overridden && log.isChecklog) log.committeeChecklog = { publicReason: log.publicReason };
  // 「チェックログ」の記載の場所（全体か一部かは、交信を読んだあとで決める）
  const checklogWhere = overridden || log.isChecklog ? [] : log.checklogMentioned;
  // 種目コードが管内局と管外局の両方の種目に書かれているとき（石狩後志。No.205）は、局区分が決まってから種目を決める（下）
  log.sharedCode = log.categoryByName ? false : categoryCodeIsShared(cfg, code); // 名前の欄で決めた種目（I4）は局区分も決まっている
  log.category = log.categoryByName || (log.sharedCode ? null : categoryFor(cfg, code, null));
  log.cls = log.category ? log.category.cls : null;
  const ex = ctx.exceptions[call.base];
  if (ex) { log.exception = ex; log.cls = ex.cls; }

  const doubled = [];
  // ナンバーを送らないコンテスト（管内局・管外局ともナンバーの形「なし」。JLRS。No.310・J13）：送信・受信を「RS(T)＋印」（59・599YL）として読み直す
  const rstOnly = cfg.insideNumberShape === 'なし' && cfg.outsideNumberShape === 'なし';
  // グリッドを交換しなくてもよいコンテスト（「ナンバーの一部がなくてもよい」で、ナンバーの形がグリッド。ACC ロケーター。No.310・J4）も読み直す
  const gridOnly = !!cfg.numberPartOptional && /^グリッド/.test(cfg.insideNumberShape || cfg.outsideNumberShape || '');
  pl.parsed.qsos.forEach(function (raw) {
    if ((rstOnly || gridOnly) && raw.line) raw = rereadRstOnly(raw, gridOnly ? { grid: true } : { rstOnly: true });
    if ((cfg.nonNumericReview || Object.keys(ctx.numberAliases || {}).length) && raw.line) raw = rereadNonNumeric(raw); // 数字でないナンバー（都市名。大都市。J14・香川の市町名）を読み直す
    if ((cfg.numberTailShapes || []).indexOf(SETTINGS_ANY_TAIL) >= 0 && raw.line) raw = rereadAnyTail(raw, cfg); // 送信機の名前の付いたナンバー（6mAM。K4）を読み直す
    if (raw.yearGuessed) fitYearToPeriods(raw, ctx);
    const band = bandOfLabel(raw.band, ctx);
    const min = jstToMinutes(raw.date, raw.time);
    // デジタルのモード（「規約_基本」の「デジタルのモード」。例：RTTY。空なら今までどおり。No.205）は、モードの欄を先に見る（RST が3桁でも電信にしない）
    const isDigital = (cfg.digitalModes || []).indexOf(raw.mode) >= 0;
    const isCw = !isDigital && (cfg.cwModes.indexOf(raw.mode) >= 0 || (cfg.cwIfRst3 && /^\d{3}$/.test(raw.rcvdRst)));
    const isPhone = !isDigital && !isCw && cfg.phoneModes.indexOf(raw.mode) >= 0;
    log.qsos.push({
      raw: raw, band: band, bandName: band ? band.name : raw.band, minutes: min,
      modeClass: isDigital ? 'デジタル' : isCw ? '電信' : (isPhone ? '電話' : null),
      call: normalizeCall(callMarkOf(raw.call, cfg).call), callMark: callMarkOf(raw.call, cfg).mark, // 呼出符号の後ろの印（静岡の /QRP）は外して照合し、印は callMark に残す（No.253）
      sent: numberInfo(qsoNumber(raw.sentRst, raw.sentNo, raw.sentPower, ctx, doubled), min, ctx),
      rcvd: numberInfo(qsoNumber(raw.rcvdRst, raw.rcvdNo, raw.rcvdPower, ctx, doubled), min, ctx),
      code: null, reason: '', unique: false, nil: false, match: null,
      sentMissing: !!raw.sentMissing, // 送ったナンバーの欄が空（04_parser.js が見出しの列で分かったとき。申し送り No.98）
      // SWL のログ（No.218）：call＝送信局、partner＝相手局（呼出符号が1つしかない行は null）、rcvd＝聞いた送信局のナンバー
      swl: log.isSwl, partner: log.isSwl && raw.swl ? normalizeCall(callMarkOf(raw.swlPartner, cfg).call) : null
    });
    const q = log.qsos[log.qsos.length - 1];
    // 海外局（日本の呼出符号でない局。宮崎の大陸のマルチ。H1。No.276）：RS(T) だけを交換するので、受けたナンバーが空でも不備にしない
    // （「規約_マルチ」に大陸を数える局区分があるコンテストだけ）
    // KCJ・KCWA の国外局（CQ ゾーンなど「管外局の略符号」を送る局。No.309）も海外局として、呼出符号の形の誤りにしない
    // 相手は全世界の局（「規約_基本」の「海外局との交信」。cfg.foreignPartners。FCWA。No.343）でも海外局として有効にする（ナンバーなしでもよい）
    q.foreign = !log.isSwl && isForeignCallShape(q.call.full) && (!!cfg.foreignPartners ||
      Object.keys(cfg.multiRules || {}).some(function (k) { return cfg.multiRules[k] && cfg.multiRules[k].continents; }) || settingsIsOutsideAbbrev(cfg, q.rcvd.no));
  });

  // 数字でないナンバー（都市名。J14）：交信は有効にしてマルチに数えず、受けた値・送った値ごとに「要確認」に出す
  const nn = {};
  log.qsos.forEach(function (q) {
    [['受けた', q.rcvd], ['送った', q.sent]].forEach(function (x) {
      if (!x[1].nonNumeric || nn[x[0] + x[1].no]) return;
      nn[x[0] + x[1].no] = true;
      log.alerts.push({ level: '要確認', message: x[0] + 'ナンバー「' + x[1].no + '」は都市名のようです。審査のファイルの「' + SHEET_NUMBER_ALIASES +
        '」のシートに、読み替えるナンバー（区・市のナンバー）を足して審査し直してください（それまでは有効な交信にして、マルチには数えません）' });
    });
  });
  // 自局の送ったナンバーに「規約_係数」の語（6mAM の「自作」「改」）があれば、その係数を自動で入れて「要確認」（No.321。局の一覧の「係数」が先。「なし」なら入れない）
  if (!log.coefficientName && !log.coefficientNone && (cfg.coefficients || []).some(function (c) { return (c.autoWords || []).length; })) {
    const sentNos = log.qsos.map(function (q) { return q.raw.sentNo || ''; }).concat(log.qsos.map(function (q) { return q.sent.no || ''; }));
    const ac = settingsAutoCoefficient(cfg, sentNos);
    if (ac) {
      log.coefficientName = ac.name; log.coefficientAuto = true;
      log.alerts.push({ level: '要確認', message: '送ったナンバーに「' + ac.autoWords.join('」「') + '」のどれかがあるので、係数 ' + ac.name + '（×' + ac.factor +
        '）を掛けています。違うときは、局の一覧の「係数」に「なし」と書いて審査し直してください' });
    }
  }
  // 送信機の名前（後ろの自由な部分「どんな文字でも」。6mAM。K4）：そろえたあとも似ている名前（1字違い・片方がもう片方を含む）は「要確認」
  if ((cfg.numberTailShapes || []).indexOf(SETTINGS_ANY_TAIL) >= 0) {
    const names = [];
    log.qsos.forEach(function (q) { if (q.rcvd.tail && !q.rcvd.nameOnly && names.indexOf(q.rcvd.tail) < 0) names.push(q.rcvd.tail); }); // 名前だけのナンバー（運用者の名前。No.338・No.343）は比べない
    const pairs = [];
    names.forEach(function (a, i) { names.slice(i + 1).forEach(function (b) { if (similarName(a, b)) pairs.push(a + '・' + b); }); });
    if (pairs.length) log.alerts.push({ level: '要確認', message: '受けた送信機の名前に、似ているものがあります（' + pairs.join('、') +
      '）。同じ送信機なら、審査のファイルの「' + SHEET_NUMBER_ALIASES + '」で読み替えて審査し直してください（別々のマルチに数えています）' });
  }
  log.sentMissing = log.qsos.filter(function (q) { return q.sentMissing; }).length;
  if (pl.parsed.format === 'cabrillo') cabrilloAlerts(log, pl, ctx);
  if (doubled.length) {
    log.alerts.push({ level: '注意', message: 'ナンバーの前に、RSTがもう一度書かれている交信が ' + doubled.length +
      ' 件あります（例：「' + doubled[0].from + '」）。RSTを除いたナンバー（例：「' + doubled[0].to + '」）として審査しました' });
  }

  // 「印と局区分」（三重の ME＝管内局・MEJ＝県人局・印なし＝管外局。No.269）：送った・受けたナンバーの印で局区分を決める（x.cls）。
  // 管内局なら管内（home true）、管外局・3つ目の局区分なら管外（home false）
  if ((cfg.markCls || []).length) {
    log.qsos.forEach(function (q) {
      [q.sent, q.rcvd].forEach(function (x) {
        if (!x || !x.kind) return;
        const c = settingsClsOfMark(cfg, x.mark || '');
        if (c) { x.cls = c; x.home = c === '管内局'; }
      });
    });
  }

  // 3つ目の局区分にナンバーの印がないとき（おいでませ山口の中国地方局。No.280）：管内の都府県でない、管内のエリアの都府県の
  // 市郡区のナンバーなら3つ目の局区分とする（例：山口なら 31・32・34・35 の市郡区）。都府県支庁のナンバーは管外局のまま
  const third = settingsThirdCls(cfg);
  // 「3つ目の局区分にする都府県」（HRTC 旭川の道内局＝北海道。settingsIsThirdClsPref。J3）：管内でない、その都府県のナンバー
  if (third && (cfg.thirdClsPrefs || []).length) {
    log.qsos.forEach(function (q) {
      [q.sent, q.rcvd].forEach(function (x) { if (x && x.kind && !x.home && !x.cls && settingsIsThirdClsPref(cfg, x.pref)) x.cls = third; });
    });
  } else if (third && !(cfg.markCls || []).length && cfg.homeArea && cfg.homeArea !== SETTINGS_ALL_AREAS && typeof AREA_PREFS !== 'undefined' && AREA_PREFS[cfg.homeArea]) {
    const areaPrefs = AREA_PREFS[cfg.homeArea];
    log.qsos.forEach(function (q) {
      [q.sent, q.rcvd].forEach(function (x) {
        if (!x || !x.kind || x.home || !x.pref) return;
        if ((x.kind === '市' || x.kind === '郡' || x.kind === '区') && areaPrefs.indexOf(x.pref) >= 0) x.cls = third;
      });
    });
  }

  // 送信ナンバーから、どこから参加したかを判断する（多数決）
  let inside = 0, outside = 0;
  log.qsos.forEach(function (q) {
    if (q.sent.home == null) return; // 管内局と管外局が同じ形のナンバー（東海の連番）は数えない（下で種目から決める）
    const inK = (cfg.bandNumberKinds || []).length ? settingsNumberKindsFor(cfg, '管内局', q.bandName) : cfg.insideNumberKinds;
    const outK = (cfg.bandNumberKinds || []).length ? settingsNumberKindsFor(cfg, '管外局', q.bandName) : cfg.outsideNumberKinds;
    if (q.sent.home && (q.sent.shaped || inK.indexOf(q.sent.kind) >= 0)) inside++;
    else if (!q.sent.home && (q.sent.shaped || outK.indexOf(q.sent.kind) >= 0)) outside++;
  });
  log.situation = inside === 0 && outside === 0 ? '不明' : (inside >= outside ? '管内から' : '管外から');
  // 送ったナンバーで管内か分からないコンテスト（東海の連番。No.259）：種目の局区分（局の一覧の判断があればそれ）で決める。
  // 受けたナンバーで分からない相手局は、相手の呼出符号のエリア（移動の表示があればそのエリア）が管内のエリアなら管内局とする
  const ambiguous = log.qsos.some(function (q) { return q.sent.shaped && q.sent.home == null; });
  if (ambiguous && log.situation === '不明' && log.cls) log.situation = log.cls === '管内局' ? '管内から' : '管外から';
  log.qsos.forEach(function (q) {
    if (q.rcvd.shaped && q.rcvd.home == null) q.rcvd.home = callInHomeArea(q.call, cfg);
  });
  // 種目コードが管内局と管外局で同じで、送ったナンバーから分からないとき（ALL JA0 の連番。No.282）：自局の呼出符号のエリアで決める
  if (ambiguous && log.situation === '不明' && !log.cls && log.call.valid) log.situation = callInHomeArea(log.call, cfg) ? '管内から' : '管外から';
  // 管内局と管外局で同じ種目コード（No.205）：局の一覧の「局区分」があればそれ、なければ送ったナンバー（運用した所）で局区分を決め、
  // その局区分の種目にする。決まらない（送ったナンバーから分からない）ときは種目なし（「要確認」に出し、委員が局の一覧の「局区分」で選ぶ）
  if (log.sharedCode) {
    const cls = log.exception ? log.exception.cls : (sentMarkCls(log) || (log.situation === '管内から' ? '管内局' : log.situation === '管外から' ? '管外局' : null));
    log.category = categoryFor(cfg, code, cls);
    log.cls = cls;
  }
  // 種目表にないコード（「規約_基本」の「種目表にないコードのときの種目」。オール岐阜。settingsFallbackCategory。No.300・No.301）：
  // 局区分（局の一覧の「局区分」、なければ送ったナンバー）で決まる種目にする。局区分が決まらなければ読み替えない（「要確認」のまま）。
  // 委員会が「種目の変更」で決めていれば読み替えない
  if (!log.overridden && !log.category && !log.isChecklog && !log.sharedCode && code) {
    const fcls = log.exception ? log.exception.cls : (sentMarkCls(log) || (log.situation === '管内から' ? '管内局' : log.situation === '管外から' ? '管外局' : null));
    const fb = fcls ? settingsFallbackCategory(cfg, fcls, code) : null;
    if (fb) {
      log.alerts.push({ level: '情報', message: '種目コード「' + code + '」は種目表にないので、規約により ' + fb.code + ' として審査しました' });
      log.fallbackFrom = code;
      log.category = fb; log.categoryCode = fb.code; log.cls = fb.cls;
    }
  }
  // 前半だけ・後半だけの種目（オール岐阜のハーフ。settingsSpanCategory。I1。No.294）：2つ以上の開催期間にまたがれば、
  // 「またがったときに読み替える種目」にする（委員会が「種目の変更」で決めていればそのまま）
  if (!log.overridden && log.category) {
    const span = settingsSpanCategory(cfg, log.category, log.qsos.filter(function (q) { return q.minutes != null && q.band; }).map(function (q) { return q.minutes; }));
    if (span) {
      log.alerts.push({ level: '情報', message: '種目 ' + log.categoryCode + ' は開催期間のどれか1つだけの種目ですが、2つ以上の開催期間に交信があるので、' + span.code + ' として審査しました' });
      log.spanFrom = log.categoryCode;
      log.category = span; log.categoryCode = span.code;
    }
  }
  singleBandReclass(log, cfg);
  if (checklogWhere.length) decideChecklog(log, checklogWhere, s, cfg);
  const prefCount = {};
  log.qsos.forEach(function (q) { if (q.sent.pref) prefCount[q.sent.pref] = (prefCount[q.sent.pref] || 0) + 1; });
  log.sentPref = Object.keys(prefCount).sort(function (a, b) { return prefCount[b] - prefCount[a]; })[0] || null;
  log.addressPref = addressPref(s.ADDRESS || '', cfg);
  portablePoints(log, bonusText);
  // AJD 部門の種目（「規約_種目」の「AJD」。島根の 1D・1H。F8。No.236）：完成時刻で順位を決める（ajdScore）。得点欄には完成時刻を書く
  log.isAjd = !log.isChecklog && !log.isSwl && categoryIsAjd(log.category);
  if (log.isAjd) {
    const m = /^(\d{1,2})[:：時](\d{2})分?$/.exec(toHankaku(String(s.TOTALSCORE || '')).replace(/\s/g, ''));
    log.declaredAjdTime = m ? ('0' + (+m[1])).slice(-2) + ':' + m[2] : '';
  }
  return log;
}

/**
 * Cabrillo 形式のログの知らせ（No.269）：受け付けない設定のコンテスト（「Cabrillo 形式のログも受け付ける」が「しない」）なら「要確認」、
 * 種目コードを「SOAPBOX:」から読んだら「情報」、時刻（UTC として日本時間に直した）が開催期間から9時間ずれていそうなら「要確認」
 * （日本時間のまま書いた。開催期間に入る交信が、9時間戻したほうが多く、半分以上になるとき）
 */
function cabrilloAlerts(log, pl, ctx) {
  const cfg = ctx.config;
  log.isCabrillo = true;
  if (!cfg.acceptCabrillo) log.alerts.push({ level: '要確認', message: 'Cabrillo 形式のログです。このコンテストは Cabrillo 形式のログを受け付けない設定です（「規約_基本」の「Cabrillo 形式のログも受け付ける」）。JARL 形式で出し直してもらうか確かめてください' });
  const cc = pl.cabrilloCategory || {};
  if (cc.from === 'SOAPBOX') log.alerts.push({ level: '情報', message: 'Cabrillo 形式のログで、「CATEGORY:」に種目コードがないため、「SOAPBOX:」に書いた種目コード「' + cc.code + '」で審査しました' });
  else if (cc.from === 'CATEGORY' && cc.written.toUpperCase().trim() !== cc.code) log.alerts.push({ level: '情報', message: 'Cabrillo 形式のログの「CATEGORY: ' + cc.written + '」から、種目コード「' + cc.code + '」を読みました' });
  const ms = log.qsos.map(function (q) { return q.minutes; }).filter(function (m) { return m != null; });
  if (ms.length && (ctx.periods || []).length) {
    const now = ms.filter(function (m) { return inPeriod(m, ctx); }).length;
    const back = ms.filter(function (m) { return inPeriod(m - 540, ctx); }).length;
    if (back > now && back * 2 >= ms.length) {
      log.alerts.push({ level: '要確認', message: 'Cabrillo 形式のログの時刻は UTC として読み、日本時間に直しています。直した時刻が開催期間から9時間ずれているようです（' +
        ms.length + ' 交信のうち、開催期間に入るのは ' + now + ' 件、9時間戻すと ' + back + ' 件）。日本時間のまま書いたログか確かめてください' });
    }
  }
}

/** 送ったナンバーの印で決まる局区分（「印と局区分」。いちばん多いもの。印で決まらなければ ''。No.269） */
function sentMarkCls(log) {
  const n = {};
  log.qsos.forEach(function (q) { if (q.sent && q.sent.cls) n[q.sent.cls] = (n[q.sent.cls] || 0) + 1; });
  return Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || '';
}

/**
 * 交信の相手局の局区分（No.269）：局の一覧で委員会が決めていればそれ、「印と局区分」があれば受けたナンバーの印、
 * なければ受けたナンバーが管内か（管内局／管外局）。分からなければ ''
 */
function partnerClsOf(q, ctx) {
  const ex = ctx.exceptions && q.call && ctx.exceptions[q.call.base];
  if (ex && ex.cls) return ex.cls;
  if (q.rcvd && q.rcvd.cls) return q.rcvd.cls;
  return q.rcvd && q.rcvd.kind ? (q.rcvd.home ? '管内局' : '管外局') : '';
}

/** 自局が参加した局区分（交信できる相手を決める。No.269）：3つ目の局区分の局はその名前、ほかは送ったナンバーで決めた所（管内から・管外から） */
function selfWorkCls(log, cfg) {
  const t = settingsThirdCls(cfg);
  if (t && log.cls === t) return t;
  return log.situation === '管内から' ? '管内局' : log.situation === '管外から' ? '管外局' : '';
}

const AJD_AREAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

/**
 * AJD 部門（F8。docs/指示書_島根のAJD部門.md の 2.・3.。申し送り No.236）の完成時刻。照合は今までどおりで、有効な交信（得点になる交信）だけを使う。
 * 交信のエリアは、相手局が送ったナンバー（受けたナンバー）で決める（11_settings.js の settingsAreaOfNumber。島根の市郡ナンバーは 4 エリア）。
 * 0〜9 の各エリアで、いちばん早い有効な交信を選ぶ。10エリアそろえば、その中でいちばん遅い時刻が完成時刻。ログの交信は全部見る。
 * log.ajd = {complete, minutes（完成時刻。未完成なら null）, time（'HH:MM'）, areas: [{area, minutes, time, call, no, band}]（エリアの順 1〜9・0。
 *   そのエリアの交信がなければ入れない）, missing: ['3', '7']（足りないエリア）}
 */
function ajdScore(log) {
  const best = {};
  log.qsos.forEach(function (q) {
    if (!q.valid || q.minutes == null) return;
    const a = settingsAreaOfNumber((q.rcvd && q.rcvd.no) || q.raw.rcvdNo);
    if (a == null) return;
    if (!best[a] || q.minutes < best[a].minutes || (q.minutes === best[a].minutes && q.raw.lineNo < best[a].raw.lineNo)) best[a] = q;
  });
  const areas = AJD_AREAS.filter(function (a) { return best[a]; }).map(function (a) {
    const q = best[a];
    return { area: a, minutes: q.minutes, time: minutesToJst(q.minutes).slice(11), call: q.call.full, no: (q.rcvd && q.rcvd.no) || q.raw.rcvdNo, band: q.bandName };
  });
  const missing = AJD_AREAS.filter(function (a) { return !best[a]; });
  const complete = !missing.length;
  const minutes = complete ? Math.max.apply(null, areas.map(function (x) { return x.minutes; })) : null;
  log.ajd = { complete: complete, minutes: minutes, time: complete ? minutesToJst(minutes).slice(11) : '', areas: areas, missing: missing };
}

/** AJD の未完成の文（「未完成（3・7エリアがない）」） */
function ajdIncompleteText(log) {
  return '未完成（' + log.ajd.missing.join('・') + 'エリアがない）';
}

/**
 * 移動得点（「規約_種目」の「移動得点」。島根の HF 部門の県内局 1,000点。F7。申し送り No.232）。
 * その種目の局で、呼出符号に移動の表示（JA4RL/4 など）があり、局の一覧の「加点」が空なら、移動得点を加点にして「要確認」を出す
 * （移動の条件は規約の文だけでは決められないので、委員会が確かめる）。局の一覧には書かない（空のままなら、審査のたびに足す）。
 * 委員が「加点」に数（0 も）を書いた局は、その数を使う（知らせは scoreLog の「情報」）。チェックログ・SWL には足さない。
 * 移動の表示のない移動局（付け忘れ）は、委員が「加点」に手で入れる
 */
function portablePoints(log, bonusText) {
  const c = log.category, pts = c && +c.portablePoints;
  if (!pts || log.isChecklog || log.isSwl || !log.call.valid || !log.call.suffix) return;
  if (bonusText) { // 委員が決めた局（0 なら足さない。0 でない数は scoreLog が「情報」に出す）
    if (log.bonus === 0 && /^[-0０\s点]*$/.test(bonusText) && /[0０]/.test(bonusText)) {
      log.alerts.push({ level: '情報', message: '移動得点：委員会が局の一覧の「加点」を 0 にしているので、移動得点は足していません' });
    }
    return;
  }
  log.bonus = pts;
  log.bonusAuto = true;
  const t = pts.toLocaleString('ja-JP');
  log.alerts.push({ level: '要確認', message: '移動得点 ' + t + '点を足しました（呼出符号に移動の表示があり、種目 ' + log.categoryCode + ' は移動得点のある種目です）。' +
    '条件（自局の設置場所以外の市郡で、既設の設備・電源を使わない）に当たるか確かめてください。当たらなければ局の一覧の「加点」に 0 を入れてください' });
}

/**
 * 1つのバンドだけのログを、そのバンドのシングルバンドの種目とみなす（「規約_基本」の「1つのバンドだけのログはシングルバンドの種目とみなす」。XPO。F4。No.225）。
 * 読み替え先は 11_settings.js の singleBandCategoryFor。読み替えたら「情報」、読み替え先がなければ変えずに「要確認」。
 * 委員会が局の一覧の「種目の変更」で種目を決めた局・チェックログ・SWL は読み替えない。バンドは、対象バンドとして読めた交信のバンド
 */
function singleBandReclass(log, cfg) {
  const c = log.category;
  if (!cfg.singleBandReclass || !c || log.overridden || log.isChecklog || log.isSwl || c.noSingleBandReclass || c.swl) return;
  const bands = {};
  log.qsos.forEach(function (q) { if (q.band) bands[q.band.name] = true; });
  const names = Object.keys(bands);
  if (names.length !== 1) return;
  const only = !c.bandGroup && c.bands && c.bands.length === 1 && c.bands[0] === names[0];
  if (only) return;
  const to = singleBandCategoryFor(cfg, c, names[0]);
  if (!to) {
    log.alerts.push({ level: '要確認', message: '交信が ' + names[0] + ' だけですが、読み替え先の ' + names[0] + ' のシングルバンドの種目が種目表にありません。' +
      '種目 ' + c.code + ' のままにしています（局の一覧の「種目の変更」で決めてください）' });
    return;
  }
  log.alerts.push({ level: '情報', message: '交信が ' + names[0] + ' だけなので、規約により種目を ' + c.code + ' から ' + to.code + ' に読み替えています' +
    '（局の一覧の「種目の変更」で直せます）' });
  log.singleBandFrom = c.code;
  log.category = to;
  log.categoryCode = to.code;
  log.cls = log.exception ? log.cls : to.cls;
}

/** 交信の相手の呼出符号の後ろの印を外す（settingsSplitCallMark。印のないコンテストでは何もしない。No.253） */
function callMarkOf(raw, cfg) {
  if (!(cfg.callMarks || []).length) return { call: raw, mark: '' };
  return settingsSplitCallMark(cfg, raw);
}

/**
 * ログのナンバー（RS(T) を除いた所。04_parser.js は後ろの英字を電力記号 power に分けている）を、審査で比べる形にする。
 * 略符号を使うコンテスト（11_settings.js の settingsUsesAbbrev。宮城・秋田・静岡・鶴見川・東京UHF。No.241）：
 *   英字を外さずに、全角を半角・英字を大文字にした形（settingsNormalizeNumber）。宮城の「02C」「01GM」、秋田の「AK」。
 *   マルチ一覧になく、英字を外した数字ならある（管外局の「10H」のような都府県支庁＋電力記号）ときだけ、英字を外す
 * そのほか：今までどおり（RST の重なりを外し、郡の町村のナンバーを付け直す）
 */
function qsoNumber(rst, no, power, ctx, doubled) {
  // 送るナンバーの形（郵便番号・連番・都府県ナンバー＋町村名。No.259）に合うときは、そのまま（04_parser.js が分けた英字を付け直す。
  // RS(T) の重なりは外さない：郵便番号「2310023」の頭の「23」を RS と読まないように）
  const cfg = ctx.config;
  if (cfg.insideNumberShape || cfg.outsideNumberShape) {
    const whole = settingsNormalizeNumber(String(no || '') + String(power || ''));
    if ((cfg.insideNumberShape && settingsNumberShapeMatches(cfg.insideNumberShape, whole)) ||
        (cfg.outsideNumberShape && settingsNumberShapeMatches(cfg.outsideNumberShape, whole))) return whole;
  }
  // ナンバーの後ろの印（大阪の Y・X、ALL JA8 の A〜J・M・X、KANHAM の Y・N。No.253）を使うコンテスト：
  // 04_parser.js が電力記号として分けた英字を付け直し、印も含めた形にする（印は numberInfo が外して読む）
  if ((cfg.numberMarks || []).length) {
    const n = ctx.abbrev ? String(no || '') : undoubleRst(rst, no, ctx, doubled);
    return settingsNormalizeNumber(n + String(power || ''));
  }
  if (!ctx.abbrev) return townNumber(undoubleRst(rst, no, ctx, doubled), power, ctx);
  const whole = settingsNormalizeNumber(String(no || '') + String(power || ''));
  if (!power || ctx.master.exists(whole)) return whole;
  const n = settingsNormalizeNumber(no);
  return ctx.master.exists(n) ? n : whole;
}

/**
 * 郡の町村のナンバー（例：「39001F」。高知県マラソンコンテスト。申し送り No.198）。
 * ログを読むところ（04_parser.js の splitNumber）は、ナンバーの後ろの英字を電力記号として分ける（「39001」と「F」）。
 * 5桁の数字に英字1字を付けたナンバーがマルチ一覧にあれば、町村のナンバーとして付け直す（電力記号を送るコンテストの「08005H」のような
 * 郡＋電力記号は、マルチ一覧に「08005H」がないので、今までどおり「08005」）
 */
function townNumber(no, power, ctx) {
  no = String(no || '');
  if (!/^\d{5}$/.test(no) || !power) return no;
  const t = no + String(power).charAt(0).toUpperCase();
  return ctx.master.exists(t) ? t : no;
}

/**
 * ナンバー欄にRSTが重ねて書かれているとき（例：RST「59」、ナンバー「590809」や「5928」）、RSTを除いたナンバーを返す。
 * そのままでは都府県の番号として読めず（「59」で始まる都府県はない）、RSTを除くと読めるときだけ読み替える
 */
function undoubleRst(rst, no, ctx, doubled) {
  no = String(no || '');
  if (!rst || !/^\d+$/.test(no)) return no;
  const readable = function (n) { return !!(numberKind(n) && PREF_TABLE[numberPref(n)]); };
  if (readable(no)) return no;
  const len = rst.length, head = no.substring(0, len), rest = no.substring(len);
  if (!/^[1-5][1-9][1-9]?$/.test(head) || !readable(rest)) return no;
  doubled.push({ from: rst + ' ' + no, to: rest });
  return rest;
}

/**
 * 年のない日付（「M DD」）の年を、開催期間に合わせる。開催期間の開始・終了の年のうち、
 * その日時が開催期間に入る年があればその年、なければ最初の開催期間の開始の年にする
 */
function fitYearToPeriods(raw, ctx) {
  const md = raw.date.substring(4);
  const years = [];
  ctx.config.periods.forEach(function (p) {
    [p.start, p.end].forEach(function (x) { const y = String(x).substring(0, 4); if (/^\d{4}$/.test(y) && years.indexOf(y) < 0) years.push(y); });
  });
  if (!years.length) return;
  const hit = years.filter(function (y) { return inPeriod(jstToMinutes(y + md, raw.time), ctx); })[0];
  raw.date = (hit || years[0]) + md;
}

/** ログのバンドの表記からバンドを決める。表記の一覧になければ、周波数の範囲（mhz）で決める（例：145→144MHz、432→430MHz） */
function bandOfLabel(label, ctx) {
  const L = String(label || '').toUpperCase();
  if (ctx.bandByLabel[L]) return ctx.bandByLabel[L];
  const v = bandTokenMHz(L.replace(/MHZ$/, ''));
  if (v == null) return null;
  return ctx.config.bands.filter(function (b) { return b.mhz && v >= b.mhz[0] && v <= b.mhz[1]; })[0] || null;
}

/** 種目の対象バンドか */
function bandInCategory(cat, band) {
  if (!cat || !band) return true;
  return cat.bandGroup ? band.group === cat.bandGroup : (!cat.bands || cat.bands.indexOf(band.name) >= 0);
}

/**
 * サマリーシートに「チェックログ」とあるとき、ログ全体をチェックログにするか、
 * 参加種目外のバンドの交信だけをチェックログの意味で書いたもの（一部チェックログ）とみなすかを決める。
 *
 * 一部チェックログとみなす条件（すべて満たす）
 *   ・種目コードが種目表にある種目（シングルバンド種目など、対象外のバンドがある種目）
 *   ・参加種目外のバンドの交信がある
 *   ・申告総得点が0より大きい
 * そのうえで、次のどちらかがあれば根拠ありとして「情報」、なければ「要確認」を出す
 *   ・「チェックログ」と書かれた欄に、参加種目外のバンド名（例：50MHz、50M、50）が書かれている
 *   ・参加種目外のバンドの交信の得点欄がすべて0で、種目内の交信には1以上がある
 * 一部チェックログのログは、種目の順位に入る。参加種目外のバンドの交信はもともと得点対象外（A）で、照合には使う。
 * 委員会は「種目の変更」シートで、どちらの扱いにも直せる。
 */
function decideChecklog(log, where, s, cfg) {
  const cat = log.category;
  const outside = cat ? log.qsos.filter(function (q) { return q.band && !bandInCategory(cat, q.band); }) : [];
  const ts = toHankaku(s.TOTALSCORE || '').replace(/[,\s]/g, '');
  const declared = /^\d+$/.test(ts) ? +ts : 0;
  if (cat && outside.length && declared > 0) {
    const bandsOut = [];
    outside.forEach(function (q) { if (bandsOut.indexOf(q.band) < 0) bandsOut.push(q.band); });
    // バンド名を探すのは「チェックログ」と書かれた欄だけ（住所の番地などを拾わないように）
    const text = Object.keys(s).filter(function (k) {
      return k !== 'OATH' && /チェックログ|CHECK\s*LOG/i.test(toHankaku(s[k] || ''));
    }).map(function (k) { return toHankaku(s[k]).toUpperCase(); }).join(' ');
    const named = bandsOut.some(function (b) {
      return [b.name].concat(b.labels).some(function (l) {
        const L = String(l).toUpperCase().replace(/MHZ$/, '');
        return new RegExp('(^|[^0-9.])' + L.replace(/\./g, '\\.') + '(\\s*(MHZ|M|G|GHZ))?([^0-9]|$)').test(text);
      });
    });
    const inside = log.qsos.filter(function (q) { return q.band && bandInCategory(cat, q.band); });
    const zeroOut = outside.every(function (q) { return q.raw.pts === '0'; }) &&
      inside.some(function (q) { return /^[1-9]\d*$/.test(q.raw.pts); });
    log.partialChecklog = {
      where: where, bands: bandsOut.map(function (b) { return b.name; }), count: outside.length,
      evidence: named ? '記載にバンド名あり' : (zeroOut ? '参加種目外のバンドの得点欄が0' : '')
    };
    return;
  }
  log.isChecklog = true;
  log.checklogBy = where;
  if (!log.categoryCode) log.categoryCode = 'CHECKLOG';
  if (cat && declared > 0) log.checklogDoubt = true; // 申告総得点があるのに全体がチェックログ扱い
}

const SUMMARY_TAG_NAMES = { COMMENTS: '意見欄', CATEGORYCODE: '種目コード', CATEGORYNAME: '種目名', NAME: '氏名欄', ADDRESS: '住所欄' };

/** サマリーシートで「チェックログ」と書かれている場所（タグの日本語名）を返す。宣誓文は見ない */
function checklogMentions(summary) {
  const out = [];
  Object.keys(summary).forEach(function (k) {
    if (k === 'OATH') return;
    if (/チェックログ|CHECK\s*LOG/i.test(toHankaku(summary[k] || ''))) out.push(SUMMARY_TAG_NAMES[k] || k);
  });
  return out;
}

/**
 * ナンバーの情報 {no, kind, pref, home, entry, exists}。
 * ナンバーの後ろの印（「規約_基本」の「ナンバーの後ろの印」。11_settings.js の settingsSplitNumberMark。No.253）があれば、
 * 印を外した残り（base）で種類・都府県・管内か・マルチ一覧を決め、印は mark に残す。no は印も含めた形（照合では印も含めて比べる。印が違えばナンバーの誤り）。
 * マルチは base で数える（multiNo）
 */
function numberInfo(no, minutes, ctx, noTail) {
  // 数字でないナンバー（都市名。大都市。J14）：「ナンバーの読み替え」にあれば読み替える（aliasFrom にもとの値）。なければ、
  // 「数字でないナンバーを要確認にする」が「する」のとき nonNumeric の印を付ける（ナンバーの誤りにせず、マルチにしない）
  if (!noTail && no && /[^0-9\-]/.test(no)) {
    const alias = (ctx.numberAliases || {})[numberAliasKey(no)];
    if (alias) { const ai = numberInfo(alias, minutes, ctx); ai.aliasFrom = no; return ai; }
    if (ctx.config.nonNumericReview && isNonNumericNumber(no)) return { no: no, kind: null, pref: null, home: false, entry: null, exists: false, nonNumeric: true };
  }
  // ナンバーの後ろの自由な部分（「規約_基本」の「ナンバーの後ろの自由な部分」。京都の3桁の番号・イニシャル、KCWA の連番。settingsSplitNumberTail。J6）：
  // 前の部分で種類・マルチを決め、no は後ろの部分も含めた形（照合では後ろの部分も比べる。違えば受信ナンバーの誤り）。tail・tailShape に後ろの部分
  if (!noTail && (ctx.config.numberTailShapes || []).length) {
    const tp = settingsSplitNumberTail(ctx.config, no);
    // 名前だけのナンバー（ナンバーの形が管内局・管外局とも「なし」で、後ろの部分が「どんな文字でも」。ニューイヤー・秋田の RS(T)＋名前。No.338）：
    // 前の部分は空（ナンバーなし）、名前は後ろの部分。名前は漢字・ローマ字の書き方がゆれるので照合では比べない（cmp は前の部分だけ）
    if (!tp.tail && no && ctx.config.insideNumberShape === 'なし' && ctx.config.outsideNumberShape === 'なし' &&
        ctx.config.numberTailShapes.indexOf(SETTINGS_ANY_TAIL) >= 0 && settingsNormalizeAnyTail(no)) {
      const ni = numberInfo('', minutes, ctx, true);
      ni.base = ni.no;
      ni.cmp = numberKey(ni);
      ni.tail = settingsNormalizeAnyTail(no);
      ni.no = ni.no + ni.tail;
      ni.tailShape = SETTINGS_ANY_TAIL;
      ni.nameOnly = true;
      return ni;
    }
    if (tp.tail) {
      const info = numberInfo(tp.head, minutes, ctx, true);
      if (!info.base) info.base = info.no;
      info.no = info.no + tp.tail;
      info.tail = tp.tail;
      info.tailShape = tp.shape;
      return info;
    }
  }
  // ナンバーの前の印（「規約_基本」の「ナンバーの前の印」。ACC のメンバー局の M。settingsSplitNumberPrefixMark。J4）：後ろの印と同じに、印を外した残りで読む
  if ((ctx.config.numberPrefixMarks || []).length) {
    const pp = settingsSplitNumberPrefixMark(ctx.config, no);
    if (pp.mark) {
      const info = numberInfoOf(pp.no, minutes, ctx);
      info.no = pp.mark + pp.no;
      info.base = pp.no;
      info.mark = pp.mark;
      info.prefixMark = true;
      return info;
    }
  }
  if ((ctx.config.numberMarks || []).length) {
    const sp = settingsSplitNumberMark(ctx.config, no);
    if (sp.mark) {
      const info = numberInfoOf(sp.no, minutes, ctx);
      info.no = sp.no + sp.mark;
      info.base = sp.no;
      info.mark = sp.mark;
      return info;
    }
  }
  return numberInfoOf(no, minutes, ctx);
}

/** 印を外したナンバーの情報（numberInfo の中身） */
function numberInfoOf(no, minutes, ctx) {
  const shaped = shapedNumberInfo(no, ctx);
  if (shaped) {
    // マルチ一覧があり「一覧にない値のとき」を決めたコンテスト（エスカルゴの年。J12）：一覧にない受けた値に印を付ける（マルチにしない。ナンバーの誤りにはしない）
    if (ctx.master && ctx.master.map && Object.keys(ctx.master.map).length && Object.keys(ctx.config.multiRules || {}).some(function (k) { return (ctx.config.multiRules[k] || {}).notInList === 'pointsNoMulti'; })) {
      shaped.notInList = !ctx.master.exists(no);
    }
    return shaped;
  }
  if (ctx.abbrev) return abbrevNumberInfo(no, minutes, ctx);
  const kind = numberKind(no);
  const pref = kind ? numberPref(no) : null;
  // 「管内の都府県」に市の番号（HRTC 旭川の 0102）があれば、その市（と市の区）のナンバーも管内（settingsHomeCityCodes。J3）
  const cities = settingsHomeCityCodes(ctx.config);
  const cityHome = cities.length > 0 && kind !== '都府県支庁' && cities.some(function (c) { return String(no).indexOf(c) === 0; });
  return {
    no: no, kind: kind, pref: pref,
    home: cityHome || isHomeNumber(no, kind, pref, ctx.config, ctx.master), // 管内に北海道の振興局があるときは振興局で見る（03_master.js。No.195）
    entry: kind && minutes != null ? ctx.master.lookup(no, minutes) : null,
    exists: kind ? ctx.master.exists(no) : false
  };
}

/**
 * 送るナンバーの形（「規約_基本」の「管内局が送るナンバーの形」「管外局が送るナンバーの形」。11_settings.js の settingsNumberShapeMatches。No.259）に
 * 合うナンバーの情報（numberInfo と同じ形）。どちらの形にも合わなければ null（今までどおり JARL のナンバーとして読む）。
 *   ・kind は '受けた値'、shaped は true。マルチ一覧とは照らさない（exists は true）
 *   ・home：管内局の形だけに合えば管内、管外局の形だけに合えば管外、両方に合えば（東海の連番）null（相手の呼出符号のエリアで決める。prepareLog）
 *   ・「都府県ナンバー＋文字」（ふるさとの町村）：pref は都府県ナンバー、town は町村名をそろえた形（townNameKey）。照合とマルチは cmp（都府県ナンバー＋そろえた町村名）で比べる
 */
function shapedNumberInfo(no, ctx) {
  const cfg = ctx.config, inS = cfg.insideNumberShape || '', outS = cfg.outsideNumberShape || '';
  if (!inS && !outS) return null;
  const inOk = !!inS && settingsNumberShapeMatches(inS, no), outOk = !!outS && settingsNumberShapeMatches(outS, no);
  if (!inOk && !outOk) return null;
  const shape = inOk ? inS : outS;
  const info = { no: no, kind: '受けた値', pref: null, home: inOk && outOk ? null : inOk, entry: { no: no }, exists: true, shaped: true, shape: shape };
  if (shape === '都府県ナンバー＋文字') {
    const parts = settingsShapedNumberParts(no);
    info.pref = parts.pref.length === 3 ? '01' : parts.pref;
    info.town = townNameKey(parts.text);
    info.cmp = parts.pref + info.town;
  }
  return info;
}

/**
 * 町村名をそろえる（ふるさと。指示書_受けた値のマルチと運用日数 の 3.1。No.259）：大文字にし、空白を外し、
 * 末尾の町・村の書き方（MACHI・CHO・MURA・SON・T・V・町・村）を外す（「HINODEMACHI」「HINODET」「HINODE」はどれも HINODE）
 */
function townNameKey(text) {
  return toHankaku(String(text == null ? '' : text)).replace(/[\s・]/g, '').toUpperCase().replace(/(MACHI|CHO|MURA|SON|町|村|T|V)$/, '') || String(text);
}

/** ナンバーを比べるときの形（照合・受信の誤りの見分け）。ふるさとの町村は都府県ナンバー＋そろえた町村名、ほかは no（印も含めた形） */
function numberKey(info) {
  return info ? (info.cmp != null ? info.cmp : info.no) : ''; // 名前だけのナンバー（No.338）は cmp が ''（比べない）
}

/**
 * 略符号を使うコンテストのナンバーの情報（numberInfo と同じ形）。No.241・No.250
 *   ・マルチ一覧にあるナンバー：種類と都府県は一覧の行（settingsParseAbbrevDat が決めたもの）で決める（桁数では決めない。東京UHF の「101」は千代田区）。
 *     都府県支庁の行（管外局が送るもの。鶴見川の X＝流域外も）は、管外の略符号なら管外、数字なら今までどおり都府県で管内かを決める。ほかの行（略符号・市区町村）は管内
 *   ・一覧にない数字：今までどおり桁数で読む（管外局の都府県支庁が一覧にないとき）
 *   ・一覧にない略符号：形の誤り（kind が null。ナンバーの誤り）
 */
function abbrevNumberInfo(no, minutes, ctx) {
  const cfg = ctx.config, list = ctx.master.map[no];
  if (!list) {
    const kind = /^\d+$/.test(no) ? numberKind(no) : null;
    const pref = kind ? numberPref(no) : null;
    return { no: no, kind: kind, pref: pref, home: kind ? isHomeNumber(no, kind, pref, cfg, ctx.master) : false, entry: null, exists: false };
  }
  const entry = minutes != null ? ctx.master.lookup(no, minutes) : null;
  const e = entry || list[0];
  const kind = e.kind || null, pref = e.pref || null;
  let home = true;
  if (kind === '都府県支庁') home = !settingsIsOutsideAbbrev(cfg, no) && /^\d+$/.test(no) && isHomeNumber(no, kind, pref, cfg, ctx.master);
  return { no: no, kind: kind, pref: pref, home: home, entry: entry, exists: true };
}

/** 住所欄から都府県を推定する。{pref, home, how} */
function addressPref(addr, cfg) {
  const a = toHankaku(addr);
  const names = Object.keys(PREF_TABLE);
  for (let i = 0; i < names.length; i++) {
    const nm = PREF_TABLE[names[i]];
    if (nm !== '小笠原' && a.indexOf(nm) >= 0) {
      return { pref: names[i], home: isHomePref(names[i], cfg), how: '県名' };
    }
  }
  const pm = /〒?\s*(\d{3})-?\d{4}/.exec(a);
  if (pm) {
    const p3 = +pm[1];
    if (p3 >= 940 && p3 <= 959) return { pref: '08', home: true, how: '郵便番号' };
    if (p3 >= 380 && p3 <= 399) return { pref: '09', home: true, how: '郵便番号' };
    return { pref: null, home: false, how: '郵便番号' };
  }
  return { pref: null, home: null, how: '判定できず' };
}

// ------------------------------------------------------------------ 単独チェック
/** 判定コードを付ける。最初に付いたものが主なコード。ほかの問題も q.codes に残す */
function setCode(q, code, reason, ctx) {
  if (ctx && !ctx.config.checks[code]) return;
  q.codes = q.codes || [];
  if (q.codes.indexOf(code) < 0) q.codes.push(code);
  if (q.code) return;
  q.code = code; q.reason = reason;
}

function inPeriod(min, ctx) {
  if (min == null) return false;
  // 「終了の分の交信」が「時間外（時報まで）」なら、終了の分ちょうどの交信は時間外（新潟・ギガヘルツ。申し送り No.139）
  const exclusive = !!ctx.config.endExclusive;
  return ctx.periods.some(function (p) { return min >= p.start && (exclusive ? min < p.end : min <= p.end); });
}

function singleChecks(log, ctx) {
  const cfg = ctx.config, cat = log.category;
  log.qsos.forEach(function (q) {
    // SWL の行で呼出符号が1つしかない（相手局がない）行は、ほかの理由より先に V（ほかの欄の読み方がずれるため。No.218）
    if (q.swl && !q.partner) setCode(q, 'V', SWL_ONE_CALL_REASON);
    if (!inPeriod(q.minutes, ctx)) setCode(q, 'T', q.minutes == null ? '日時が読み取れません' : 'コンテスト時間外です', ctx);
    else {
      // バンド（とモード）ごとの時間帯（「規約_時間帯」。オール神奈川のステージ1・2。F2。No.225）
      const bt = inBandTime(q, ctx, log);
      if (bt && !bt.ok) setCode(q, 'T', 'このバンド' + (ctx.config.bandTimes.some(function (x) { return x.mode; }) ? '・モード' : '') + 'の時間帯（' + bt.text + '）の外です', ctx);
    }
    // コンテストの対象バンドでない周波数（「200」のようにアマチュアバンドでない数字も含む）は、対象バンド外（O）
    if (!q.band) setCode(q, 'O', 'バンド「' + q.raw.band + '」はこのコンテストの対象外です', ctx);
    if (q.band && cat) {
      const okBand = cat.bandGroup ? q.band.group === cat.bandGroup
        : (!cat.bands || cat.bands.indexOf(q.band.name) >= 0);
      if (!okBand) { setCode(q, 'A', '参加種目（' + cat.code + '）の対象外のバンドです', ctx); q.aBand = true; }
    }
    // 種目のモードの制限（「規約_種目」の「モード」。電話・電信。空なら両方＝MIX。新潟。申し送り No.139）
    // 2つ以上のモードの種目（東海の「電話、デジタル」。categoryModeClasses。No.259）も
    if (cat && cat.mode && q.modeClass && categoryModeClasses(cat).indexOf(q.modeClass) < 0) setCode(q, 'A', '参加種目（' + cat.code + '）の対象外のモードです', ctx);
    // モードが空の種目（電信・電話）は、デジタルの交信を数えない（デジタルは「デジタル」の種目だけ。岡山の RTTY。No.205）
    else if (cat && !cat.mode && q.modeClass === 'デジタル') setCode(q, 'A', '参加種目（' + cat.code + '）の対象外のモードです（デジタルのモードは、デジタルの種目だけ）', ctx);
    // 数えないモード（「規約_基本」の「数えないモード」。JA9 VU の FT8。H4。No.276）：得点対象外（対象バンド外と同じ O）
    if (settingsIsIgnoredMode(cfg, q.raw.mode)) setCode(q, 'A', 'モード「' + q.raw.mode + '」の交信は、このコンテストでは数えません', ctx);
    else if (!q.modeClass) setCode(q, 'A', 'モード「' + q.raw.mode + '」は対象外です', ctx);
    if (!q.call.valid && !q.foreign) setCode(q, 'B', (q.swl ? '送信局の' : '') + '呼出符号の形式が正しくありません' + zeroHint(q.call.full), ctx);
    else if (q.call.base === log.call.base) setCode(q, 'B', '自局との交信です', ctx);

    // 送信ナンバー（送った側の誤り）。欄が空の交信は確かめない（受けたナンバーで審査し、送ったナンバーは相手局のログから読む）
    // ナンバーの一部がなくてもよいコンテスト（ACC のグリッドの交換なし。J4）：グリッドの欄が空の交信は誤りにせず、numberPartMissing の点（マルチにしない）
    // 社団局との交信（「規約_基本」の「社団局との交信」が「無効にする」。JA0-OSO。No.347）
    // 「要確認にする」（'review'。KCWA の「クラブ局との交信は失格」。主催者が判断する。No.355）なら、交信は有効のまま q.clubPartner の印だけ（collectAlerts が要確認に出す）
    if (cfg.clubPartnersInvalid && q.call.valid && isClubCall(q.call)) {
      q.clubPartner = true; // 社団局との交信（Web の参考の得点・公開ログが「社団局との交信」と出す。No.352）
      if (cfg.clubPartnersInvalid !== 'review') setCode(q, 'B', '社団局との交信は無効です', ctx);
    }
    if (cfg.judgeType === 'message') return; // 電文の形（No.347）：ナンバーと交信できる相手の確かめはしない（電文は messageScore で比べる）
    if (cfg.numberPartOptional && (!q.rcvd.no || !q.sent.no)) q.numberPartMissing = true;
    const sentErr = q.sentMissing || q.swl || (q.numberPartMissing && !q.sent.no) ? null : numberProblem(q.sent, q.minutes, ctx, '送信', q.bandName); // SWL は送らない
    if (sentErr) setCode(q, 'N', sentErr, ctx);
    // 受信ナンバー
    const rcvdErr = (q.foreign || q.numberPartMissing) && !q.rcvd.no ? null : numberProblem(q.rcvd, q.minutes, ctx, '受信', q.bandName); // 海外局（H1）はナンバーなし
    if (rcvdErr) { setCode(q, 'N', rcvdErr, ctx); q.kindError = /種類/.test(rcvdErr); q.rcvdErr = rcvdErr; }
    // 交信相手の条件
    // 交信できる相手（settingsMayWork。管外局どうし・3つ目の局区分の局。No.269）
    const selfCls = selfWorkCls(log, cfg), otherCls = partnerClsOf(q, ctx);
    if (!settingsIsNationwide(cfg) && q.rcvd.kind && selfCls && otherCls && !settingsMayWork(cfg, selfCls, otherCls)) {
      if (selfCls === '管外局' && otherCls === '管外局') {
        setCode(q, 'B', '交信対象外の局です（' + cfg.homeName + 'の外から参加した局は、' +
          cfg.homeName + 'の' + numberKindsText(cfg.insideNumberKinds) + 'ナンバーを送る局とだけ交信できます）', ctx);
      } else {
        setCode(q, 'B', '交信対象外の局です（' + selfCls + 'と' + otherCls + 'の交信は認められていません。' + settingsThirdCls(cfg) + 'は管内局とだけ交信できます）', ctx);
      }
    }
    // 印のない局どうしの交信は無効（「規約_基本」の「印のない局どうしの交信は無効」。JLRS パーティーの OM 局どうし。J13）
    if (!q.code && settingsUnmarkedPairInvalid(cfg, (q.sent && q.sent.mark) || '', (q.rcvd && q.rcvd.mark) || '')) {
      setCode(q, 'B', '交信対象外の局です（印のない局どうしの交信は認められていません）', ctx);
    }
  });

  // 重複（時間外・対象バンド外・種目外の交信は数えない）。電信を優先する決まりのときは、クロスチェックのあとで決める（markDuplicatesPreferCw）
  if (cfg.dupPreferCw) return;
  if (cfg.judgeType === 'message') return; // 電文の形（JA0-OSO）：同じ局の2回目は有効のまま0点（messageScore。日数には数える。No.347）
  // 同じバンドは点の高い1つだけ（「重複のモードの分け方」の「同じバンドは点の高い1つだけ」。JA9 VU。H4。No.276）：
  // 同じ局・同じバンドの交信のうち、点がいちばん高いものを残す（点が同じなら早いもの）。ほかは重複（D。無得点）
  if (cfg.dupKeepHighest) {
    const groups = {};
    log.qsos.forEach(function (q) {
      if (q.code === 'T' || q.code === 'O' || q.code === 'A') return;
      const key = dupKey(q, cfg);
      (groups[key] = groups[key] || []).push(q);
    });
    Object.keys(groups).forEach(function (k) {
      const g = groups[k];
      if (g.length < 2) return;
      const pts = function (q) { return pointsOf(q, ctx, log); };
      const keep = g.slice().sort(function (a, b) { return pts(b) - pts(a) || (a.minutes || 0) - (b.minutes || 0) || a.raw.lineNo - b.raw.lineNo; })[0];
      g.forEach(function (q) {
        if (q !== keep) setCode(q, 'D', '重複交信です（同じバンドで点の高い交信（' + keep.raw.date + ' ' + keep.raw.time + ' ' + keep.raw.mode + '）を有効にしました）', ctx);
      });
    });
    return;
  }
  const seen = {};
  log.qsos.slice().sort(function (a, b) {
    return (a.minutes || 0) - (b.minutes || 0) || a.raw.lineNo - b.raw.lineNo;
  }).forEach(function (q) {
    if (q.code === 'T' || q.code === 'O' || q.code === 'A') return;
    const key = dupKey(q, cfg);
    if (seen[key]) setCode(q, 'D', '重複交信です（初回 ' + q.raw.date + ' ' + seen[key].raw.time + '）', ctx);
    else seen[key] = q;
  });
}

/**
 * 重複を見るときの鍵。「重複交信の単位」が「バンドごと」ならバンドと相手、「バンドとモードごと」なら電信／電話も、
 * 「バンドとモード欄ごと」ならログのモード欄（CW・SSB・FM など）も使う（ギガヘルツ。申し送り No.139）
 */
function dupKey(q, cfg) {
  if (cfg.dupUnit === 'contest') return q.call.full; // 「期間中1回」（日付・バンド・モードが違っても同じ局は1回。No.345・No.347）
  // 「重複のモードの分け方」（電通大VUS の CW／AM、SSB／FM。settingsDupModeKey。No.259）があれば、その組で分ける
  const mode = cfg.dupUnit === 'bandmode' ? settingsDupModeKey(cfg, q.raw.mode, q.modeClass) + '|' : cfg.dupUnit === 'bandrawmode' ? String(q.raw.mode || '').toUpperCase() + '|' : '';
  // 日ごとに重複を数える相手（「規約_基本」の「日ごとに重複を数える相手の呼出符号」。ACC のクラブ局。J4）：日が違えば重複でない
  // 「重複交信の単位」が「バンドと日付ごと」（ニューカマー・山形マラソン。settingsDupDay。L4。No.338）：日が違えば重複でない（UTC の日付の規約もある）
  const dd = settingsDupDay(cfg, q.raw.date, q.raw.time);
  const day = dd ? dd + '|' : settingsIsDailyDupCall(cfg, q.call.full) ? (q.raw.date || '') + '|' : '';
  return q.bandName + '|' + mode + day + q.call.full;
}

/**
 * 重複（規約の「重複のときは電信を優先する」が「する」のとき。申し送り No.102）。クロスチェックのあとで呼ぶ。
 * 同じ局・同じバンド（重複交信の単位が「バンドとモードごと」ならモードも）の交信のうち、時間外・対象バンド外・種目外を除き、
 * ほかの理由で無効になっていない交信の中から、いちばん先の電信を残す（電信がなければ、いちばん先の交信）。
 * 残すはずの電信がほかの理由（ナンバーの不一致など）で無効なら、無効でない電話の交信を残す。
 * 全部が無効なら、いちばん先の交信を残す（重複の印は付けない）。残さない交信は重複（D）。
 * 理由の文は、残した交信が電信なら「重複交信です（電信の交信（5/11 23:50）を残しました）」、そうでなければ今までどおり「（初回 …）」
 */
function markDuplicatesPreferCw(log, ctx) {
  const cfg = ctx.config, groups = {}, order = [];
  log.qsos.slice().sort(function (a, b) {
    return (a.minutes || 0) - (b.minutes || 0) || a.raw.lineNo - b.raw.lineNo;
  }).forEach(function (q) {
    if (q.code === 'T' || q.code === 'O' || q.code === 'A') return;
    const key = dupKey(q, cfg);
    if (!groups[key]) { groups[key] = []; order.push(key); }
    groups[key].push(q);
  });
  order.forEach(function (key) {
    const list = groups[key];
    if (list.length < 2) return;
    const valid = list.filter(function (q) { return !q.code; });
    const keep = valid.filter(function (q) { return q.modeClass === '電信'; })[0] || valid[0] || list[0];
    const why = keep.modeClass === '電信' && list.some(function (q) { return q !== keep && q.minutes != null && keep.minutes != null && q.minutes < keep.minutes; })
      ? '重複交信です（電信の交信（' + (+keep.raw.date.substring(5, 7)) + '/' + (+keep.raw.date.substring(8, 10)) + ' ' + keep.raw.time + '）を残しました）'
      : '重複交信です（初回 ' + keep.raw.date + ' ' + keep.raw.time + '）';
    list.forEach(function (q) { if (q !== keep) setCode(q, 'D', why, ctx); });
  });
}

/** 英字のO（オー）を数字の0（ゼロ）にすると正しい呼出符号になるとき、その説明（例：「（数字の0が英字のOになっていませんか：JR0ZAX）」） */
function zeroHint(full) {
  const f = String(full || '');
  if (f.indexOf('O') < 0) return '';
  for (let i = 0; i < f.length; i++) {
    if (f[i] !== 'O') continue;
    const t = f.substring(0, i) + '0' + f.substring(i + 1);
    if (normalizeCall(t).valid) return '（数字の0が英字のOになっていませんか：' + t + '）';
  }
  return '';
}

/** ナンバーの問題点を返す（問題なければ null） */
/** 送るナンバーの種類の呼び方（['市', '郡', '区'] → 「市郡区」、['都府県支庁'] → 「都府県支庁」）。ギガヘルツは管外局も市郡区（No.139） */
function numberKindsText(kinds) {
  return (kinds || []).join('') || '市郡区';
}

function numberProblem(info, minutes, ctx, side, bandName) {
  const cfg = ctx.config;
  if (info.nonNumeric) return null; // 数字でないナンバー（J14）は「要確認」に出す（prepareLog）
  if (!info.kind) return side + 'ナンバー「' + info.no + '」の形が正しくありません';
  if (info.shaped) return null; // 送るナンバーの形に合うナンバー（郵便番号・連番・町村。No.259）は、形のほかは確かめない
  // バンドで変わるナンバー（「規約_基本」の「バンドで変わるナンバー」。6m AND DOWN・フィールドデーの 2400MHz 以上は市郡区。settingsNumberKindsFor。J7）
  const allowed = bandName && (cfg.bandNumberKinds || []).length ? settingsNumberKindsFor(cfg, info.home ? '管内局' : '管外局', bandName)
    : (info.home ? cfg.insideNumberKinds : cfg.outsideNumberKinds);
  if (allowed.indexOf(info.kind) < 0) {
    return side + 'ナンバー「' + info.no + '」は送るべき種類のナンバーではありません（' +
      (info.home ? cfg.homeName + 'の局は' : cfg.homeName + 'の外の局は') + numberKindsText(allowed) + 'ナンバーを送ります）';
  }
  if (!info.exists) return side + 'ナンバー「' + info.no + '」はナンバー一覧にありません（存在しない、または消滅した市郡区）';
  if (minutes != null && !info.entry) return side + 'ナンバー「' + info.no + '」はコンテスト時点で有効なナンバーではありません';
  return null;
}

// ------------------------------------------------------------------ クロスチェック
function crossCheck(logs, ctx) {
  const cfg = ctx.config, tol = cfg.timeToleranceMin;
  const byFull = {}, byBase = {};
  logs.forEach(function (l) {
    (byFull[l.call.full] = byFull[l.call.full] || []).push(l);
    (byBase[l.call.base] = byBase[l.call.base] || []).push(l);
  });
  // 相手局のログ：エントリーに分けた局（No.211）は、その局のエントリーを全部。ほかは今までどおり1つ（同じ呼出符号なら最後、本体で探すなら最初）
  const station = function (list, one) {
    return one.entryGroup ? list.filter(function (x) { return logStationId(x) === logStationId(one); }) : [one];
  };
  // ユニーク判定用：バンドごとに、どのログに現れたか
  const appear = {};
  logs.forEach(function (l) {
    l.qsos.forEach(function (q) {
      const k = q.bandName + '|' + q.call.full;
      (appear[k] = appear[k] || {})[logStationId(l)] = true; // 同じ局のエントリーは1局と数える（No.211）
    });
  });
  const sameCall = function (a, b) {
    return a.full === b.full || (cfg.portableMismatch === 'OK' && a.base === b.base);
  };
  const near = function (a, b) { return a.minutes != null && b.minutes != null && Math.abs(a.minutes - b.minutes) <= tol; };

  // 索引：交信相手の呼出符号 → その局と交信した記録（どのログのどの交信か）。
  // 全ログを毎回見直さずに済むようにして、提出局が多くても処理時間が延びすぎないようにする
  const workedFull = {}, workedBase = {};
  logs.forEach(function (L) {
    L.qsos.forEach(function (c) {
      if (!c.band || c.minutes == null) return;
      const e = { log: L, qso: c };
      (workedFull[c.call.full] = workedFull[c.call.full] || []).push(e);
      (workedBase[c.call.base] = workedBase[c.call.base] || []).push(e);
    });
  });
  /** 自局 A と交信した記録（呼出符号の照合は sameCall と同じ） */
  const workedWith = function (A) {
    return cfg.portableMismatch === 'OK' ? (workedBase[A.call.base] || []) : (workedFull[A.call.full] || []);
  };

  logs.forEach(function (A) {
    const toA = workedWith(A);
    const toAByLog = {};
    toA.forEach(function (e) { (toAByLog[e.log.key] = toAByLog[e.log.key] || []).push(e); });
    A.qsos.forEach(function (q) {
      if (!q.band || q.minutes == null) return;
      let Bs = null;
      if (byFull[q.call.full]) Bs = station(byFull[q.call.full], byFull[q.call.full][byFull[q.call.full].length - 1]);
      else if (cfg.portableMismatch === 'OK' && byBase[q.call.base]) Bs = station(byBase[q.call.base], byBase[q.call.base][0]);
      const others = (Bs || []).filter(function (B) { return logStationId(B) !== logStationId(A); });
      if (others.length) {
        const found = [];
        others.forEach(function (B) {
          (toAByLog[B.key] || []).forEach(function (e) { if (sameCall(e.qso.call, A.call) && near(e.qso, q)) found.push(e); });
        });
        const cands = found.map(function (e) { return e.qso; });
        const same = found.filter(function (e) { return e.qso.band === q.band; })
          .sort(function (a, b) { return Math.abs(a.qso.minutes - q.minutes) - Math.abs(b.qso.minutes - q.minutes); });
        if (same.length) {
          const c = same[0].qso;
          q.match = { log: same[0].log, qso: c };
          if (c.sentMissing) {
            // 相手局（B）のログに送ったナンバーがない：この局（A）が受けたナンバーを、B が送ったナンバーとして扱う（A に迷惑をかけない。No.98）
            if (!c.sentFromPartner) c.sentFromPartner = q.rcvd.no;
          } else if (q.rcvd.nonNumeric || c.sent.nonNumeric) {
            if (numberKey(q.rcvd) !== numberKey(c.sent)) q.nonNumericDiffer = c.sent.no; // 都市名（J14）は読み替えるまで比べない（「要確認」に出している）
          } else if (numberKey(q.rcvd) !== numberKey(c.sent)) {
            // ふるさとの町村名（No.259）：書き方がゆれるので、初めの年はナンバーの誤りにせず「要確認」（scoreLog のあとの townAlerts）
            if (q.rcvd.town != null && c.sent.town != null && q.rcvd.pref === c.sent.pref) q.townDiffer = c.sent.no;
            else setCode(q, 'N', '受信ナンバー「' + q.rcvd.no + '」が、相手局の送信ナンバー「' + c.sent.no + '」と違います', ctx);
          }
        } else if (cands.length) {
          setCode(q, 'I', 'バンドが相手局のログ（' + cands[0].bandName + '）と違います', ctx);
        } else {
          q.nil = true; // 相手のログに記録なし（暫定で有効）
        }
        return;
      }
      if (Bs) return; // 自局（同じ局のエントリーを含む）
      q.noLog = true; // 相手局がログ（チェックログを含む）を出していない（I2。No.294）
      // 呼出符号の誤り：提出局のうち、似た呼出符号の局が同じ時刻・バンドに自局と交信している
      let L = null;
      for (let i = 0; i < toA.length && !L; i++) {
        const e = toA[i];
        if (logStationId(e.log) === logStationId(A) || e.log.call.full === q.call.full) continue;
        if (e.qso.band !== q.band || !near(e.qso, q) || !sameCall(e.qso.call, A.call)) continue;
        if (e.log.call.base === q.call.base || editDistance(e.log.call.base, q.call.base) <= 1) L = e.log;
      }
      if (L) {
        const why = L.call.base === q.call.base ? '移動表示の誤りです' : '呼出符号の誤りです';
        setCode(q, 'X', why + '（相手局のログとの照合では ' + L.call.full + '）', ctx);
        if (q.code === 'X') q.correctCall = L.call.full; // 正しい呼出符号（LCRの「>」の後に出す。30_lcr.js）
        return;
      }
      // ユニークコールサイン
      const ap = appear[q.bandName + '|' + q.call.full] || {};
      const seen = Object.keys(ap).filter(function (id) { return id !== logStationId(A); });
      if (seen.length === 0) q.unique = true;
    });
  });
}

// ------------------------------------------------------------------ SWL の受信の照合（指示書_SWL部門 の 3.・4.3。申し送り No.218）
/**
 * SWL のログの行（送信局・相手局・聞いた送信局のナンバー）を、アマチュア局のログで確かめる。
 *   1. 送信局のログに、同じバンド・時刻（許容誤差の中）の相手局との交信があれば、送信局が送ったナンバーと比べる
 *   2. なければ、相手局のログの、送信局との交信の「受けたナンバー」と比べる
 *   ナンバーが違えば N。どちらのログでも見つからず、似た呼出符号の局との交信が見つかれば X（呼出符号の誤り）
 *   どちらのログもない・どちらのログにもこの交信がない・呼出符号が1つしかない行は V（確かめられない受信。得点にしない）
 *   そのあと、規約の「受信してよい送信局」（swlSendersFor。'senderHome'・'eitherHome'）に合わない行は A（参加種目外）
 * V は「規約_チェック」の行がなくても付ける（SWL の決まり。setCode に ctx を渡さない）
 */
const SWL_ONE_CALL_REASON = '相手局の呼出符号がありません（SWL は、送信局と相手局の両方の呼出符号と、送信局のナンバーが必要です）';

function swlCrossCheck(swls, logs, ctx) {
  if (!swls.length) return;
  const cfg = ctx.config, tol = cfg.timeToleranceMin;
  const byFull = {}, byBase = {};
  logs.forEach(function (l) {
    (byFull[l.call.full] = byFull[l.call.full] || []).push(l);
    (byBase[l.call.base] = byBase[l.call.base] || []).push(l);
  });
  const ok = cfg.portableMismatch === 'OK';
  const sameCall = function (a, b) { return a.full === b.full || (ok && a.base === b.base); };
  const logsOf = function (c) { return (ok ? byBase[c.base] : byFull[c.full]) || []; };
  const near = function (a, b) { return a.minutes != null && b.minutes != null && Math.abs(a.minutes - b.minutes) <= tol; };
  const dt = function (a, q) { return Math.abs(a.minutes - q.minutes); };
  const findIn = function (list, q, test) {
    let best = null;
    list.forEach(function (L) {
      L.qsos.forEach(function (c) {
        if (c.band !== q.band || !near(c, q) || !test(c)) return;
        if (!best || dt(c, q) < dt(best.qso, q)) best = { log: L, qso: c };
      });
    });
    return best;
  };
  const like = function (a, b) { return a.base === b.base || editDistance(a.base, b.base) <= 1; };
  swls.forEach(function (S) {
    S.qsos.forEach(function (q) {
      if (!q.partner) { setCode(q, 'V', SWL_ONE_CALL_REASON); return; }
      if (!q.partner.valid) { setCode(q, 'B', '相手局の呼出符号の形式が正しくありません' + zeroHint(q.partner.full), ctx); return; }
      if (q.code || !q.band || q.minutes == null) return;
      const sendLogs = logsOf(q.call), partLogs = logsOf(q.partner);
      let hit = findIn(sendLogs, q, function (c) { return sameCall(c.call, q.partner); }), by = '送信局';
      let heard = hit && !hit.qso.sentMissing ? hit.qso.sent.no : null;
      if (!hit) {
        hit = findIn(partLogs, q, function (c) { return sameCall(c.call, q.call); }); by = '相手局';
        heard = hit ? hit.qso.rcvd.no : null;
      }
      if (hit) {
        q.match = { log: hit.log, qso: hit.qso, by: by };
        // 相手局が管内局か（受信してよい送信局の 'eitherHome' に使う）：送信局のログなら、送信局が受けた相手局のナンバー。相手局のログなら、その局の局区分
        q.partnerHome = by === '送信局' ? !!hit.qso.rcvd.home : hit.log.cls === '管内局';
        if (heard && q.rcvd.no !== heard && !q.rcvd.nonNumeric && !isNonNumericNumber(heard)) setCode(q, 'N', '送信局のナンバー「' + q.rcvd.no + '」が、' + by + 'のログ（「' + heard + '」）と違います', ctx);
      } else {
        // 呼出符号の誤り：相手局のログに、似た呼出符号の送信局との交信／送信局のログに、似た呼出符号の相手局との交信
        const xs = findIn(partLogs, q, function (c) { return c.call.full !== q.call.full && like(c.call, q.call); });
        const xp = !xs && findIn(sendLogs, q, function (c) { return c.call.full !== q.partner.full && like(c.call, q.partner); });
        if (xs) { setCode(q, 'X', '送信局の呼出符号の誤りです（相手局のログとの照合では ' + xs.qso.call.full + '）', ctx); if (q.code === 'X') q.correctCall = xs.qso.call.full; }
        else if (xp) { setCode(q, 'X', '相手局の呼出符号の誤りです（送信局のログとの照合では ' + xp.qso.call.full + '）', ctx); if (q.code === 'X') q.correctPartner = xp.qso.call.full; }
        else if (sendLogs.length || partLogs.length) setCode(q, 'V', (sendLogs.length ? '送信局' : '相手局') + 'のログに、この交信がありません（確かめられません）');
        else setCode(q, 'V', '送信局・相手局のログがなく、確かめられません');
      }
      // 受信してよい送信局
      const rule = swlSendersFor(cfg, S.cls); // 11_settings.js
      const senderHome = !!q.rcvd.home;
      if (rule === 'senderHome' && !senderHome) setCode(q, 'A', '受信してよい送信局ではありません（' + cfg.homeName + 'の管内局が送信した交信だけ）', ctx);
      else if (rule === 'eitherHome' && !senderHome && q.partnerHome === false) setCode(q, 'A', '受信してよい交信ではありません（送信局か相手局が' + cfg.homeName + 'の管内局の交信だけ）', ctx);
    });
  });
}

// ------------------------------------------------------------------ 種類の違うナンバー
/**
 * 受け取ったナンバーが送るべき種類と違う交信について、送った側の誤りか、受け取った側の誤りかを見分ける。
 *  1. 相手局のログに、その交信の正しい送信ナンバーがある → 受け取った側の誤り（受け取った側の交信だけ無効）
 *  2. 相手局のログで、受け取ったとおりのナンバーを送っている → 送った側の誤り（委員会の判断に任せる）
 *  3. 相手局のログで照らし合わせられない → ほかの局がその局から受け取ったナンバーで判断する
 *     （正しいナンバーを受け取った局のほうが多ければ、受け取った側の誤り）
 *  4. どれでも分からない → 送るべき種類と違うナンバーを受け取ったので、受信の誤りとする（受け取った側の交信だけ無効）
 * 戻り値：{ sender: {呼出符号: [交信の説明]} }
 */
function judgeKindErrors(logs, ctx) {
  const out = { sender: {} };
  const targets = [];
  logs.forEach(function (log) { log.qsos.forEach(function (q) { if (q.kindError) targets.push({ log: log, q: q }); }); });
  if (!targets.length) return out;
  // ほかの局が、その局から受け取ったナンバー（呼出符号ごと）
  const got = {};
  logs.forEach(function (log) {
    log.qsos.forEach(function (q) {
      (got[q.call.full] = got[q.call.full] || []).push({ log: log, no: q.rcvd.no, ok: !numberProblem(q.rcvd, q.minutes, ctx, '受信') });
    });
  });
  const note = function (q, text) { if (q.code === 'N' && q.reason === q.rcvdErr) q.reason = q.rcvdErr + '。' + text; };
  targets.forEach(function (t) {
    const q = t.q, desc = t.log.call.full + '：' + q.raw.date + ' ' + q.raw.time + ' ' + q.bandName + ' 「' + q.rcvd.no + '」';
    const c = q.match && !q.match.qso.sentMissing ? q.match.qso : null; // 相手局の送ったナンバーの欄が空なら、相手局のログでは確かめられない
    if (c && c.sent.no !== q.rcvd.no && !numberProblem(c.sent, c.minutes, ctx, '送信')) {
      q.receiveError = true;
      note(q, '相手局のログでは「' + c.sent.no + '」を送っています（受信の誤り）');
      return;
    }
    if (c && c.sent.no === q.rcvd.no) { (out.sender[q.call.full] = out.sender[q.call.full] || []).push(desc); return; }
    const count = {}; let same = 0;
    (got[q.call.full] || []).forEach(function (g) {
      if (logStationId(g.log) === logStationId(t.log)) return;
      if (g.no === q.rcvd.no) same++;
      else if (g.ok) count[g.no] = (count[g.no] || 0) + 1;
    });
    const best = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; })[0];
    if (best && count[best] > same) {
      q.receiveError = true;
      note(q, 'ほかの局は「' + best + '」と受け取っています（' + count[best] + '局。受信の誤り）');
      return;
    }
    // 照らし合わせられなくても、送るべき種類と違うナンバーを受け取ったのは受信の誤りとする（委員会の確認には出さない）
    q.receiveError = true;
    note(q, '相手局のログやほかの局の記録では確かめられませんが、受信の誤りとして無効にしています');
  });
  return out;
}

// ------------------------------------------------------------------ 得点計算
/**
 * 1交信の得点。「規約_得点」（cfg.pointRules）のバンド・モード・自局の局区分・相手局の局区分・倍率で決める
 * （11_settings.js の pointsForQso。指示書_得点の表と文字のナンバー の 1.2。No.241）。当てはまる行がなければ「規約_基本」の「1交信の得点」。
 * log は交信の書かれたログ（自局の局区分に使う）
 */
function pointsOf(q, ctx, log) {
  if (ctx.config.judgeType === 'message') return q.msgPoints || 0; // 電文の形（messageScore。No.347）
  return pointsForQso(ctx.config, qsoPointInfo(q, ctx, log));
}

/**
 * pointsForQso に渡す交信の形 {band, modeClass, selfCls, otherCls, selfPref, otherPref}。No.241
 *   ・自局の局区分：ログの局区分（局の一覧の判断があればそれ。prepareLog が log.cls に入れる）
 *   ・相手局の局区分：局の一覧で委員会が相手局の局区分を決めていればそれ、なければ相手局が送ったナンバー（受けたナンバー）が管内か
 *   ・都府県：自局が送ったナンバーと受けたナンバーの都府県番号（北海道の振興局・市郡区は '01'。津軽海峡の「同じ／違う都府県の管内局」）
 *   ・SWL のログ（No.218）：自局＝送信局（聞いたナンバー）、相手局＝送信局の交信相手（照合したログで分かったとき）
 */
function qsoPointInfo(q, ctx, log) {
  const clsOf = function (home) { return home == null ? '' : (home ? '管内局' : '管外局'); };
  const info = { band: q.band || { name: q.bandName }, modeClass: q.modeClass || '' };
  if (q.swl) {
    const m = q.match;
    info.selfCls = clsOf(q.rcvd.kind ? !!q.rcvd.home : null);
    info.selfPref = q.rcvd.pref || '';
    info.otherCls = clsOf(q.partnerHome == null ? null : q.partnerHome);
    info.otherPref = m ? ((m.by === '送信局' ? m.qso.rcvd.pref : m.qso.sent.pref) || '') : '';
    return info;
  }
  // 相手の印（No.253）：受けたナンバーの印・ログに書いた相手の呼出符号の印・相手が記念局（「記念局の頭」）なら '記念局'。自局の種目コード
  info.otherMarks = [q.rcvd.mark || '', q.callMark || '', q.call.valid && isMemorialCall(q.call, ctx.config) ? '記念局' : ''].filter(function (x) { return x; });
  info.selfCategory = log ? log.categoryCode || '' : '';
  info.selfCls = log ? log.cls || '' : '';
  info.selfPref = q.sent.pref || '';
  info.otherCls = partnerClsOf(q, ctx); // 局の一覧の判断・印（No.269）・受けたナンバー
  // 相手の市・町・村（マルチ一覧の名前の終わり。オール青森。H2）・相手の呼出符号（ALL 滋賀の主催者の局。H8）。No.276
  info.otherTownKind = q.rcvd && q.rcvd.entry && q.rcvd.entry.name ? settingsTownKindOf(q.rcvd.entry.name) : '';
  info.otherCall = q.call ? q.call.full : '';
  info.otherPref = q.rcvd.pref || '';
  if (q.numberPartMissing) info.numberPartMissing = true; // ナンバーの一部がない交信（ACC。J4）
  return info;
}

/** バンド（cfg.bands の1つ。{name, group}）の1交信の得点（pointsOf の中身。ログ入力フォームなど、交信がないときにも使える） */
function pointsForBand(band, cfg) {
  const rules = cfg.pointRules || [];
  for (let i = 0; i < rules.length; i++) {
    const b = rules[i].band;
    if (!b || (band && (band.name === b || band.group === b))) return rules[i].points;
  }
  return cfg.pointsPerQso;
}

/**
 * 交信のマルチの鍵（バンドごとに数える）。マルチにならなければ ''。「規約_マルチ」の数え方（11_settings.js の settingsMultiCounting。No.259）：
 *   ・マルチ一覧の種類（市・郡・区・都府県支庁）：受けたナンバー（印を外した形。No.253）
 *   ・「受けた値」：送るナンバーの形に合う受けた値そのもの（神奈川の郵便番号。ふるさとの町村は都府県ナンバー＋そろえた町村名）
 *   ・「サフィックスの最後の文字」：相手の呼出符号のサフィックスの最後の英字（東海。移動の表示は外す）
 */
/**
 * 呼出符号から、管内のエリア（「規約_基本」の管内のエリア）で運用する局か（連番のナンバーで管内か分からないとき。東海・ALL JA0。No.259・No.282）。
 * ふつうは運用エリア（移動の表示があればそのエリア）。相手の呼出符号でマルチを数えるコンテスト（ALL JA0）は、
 * 規約の「0エリアの局、および 0エリアに移動の局」のとおり、呼出符号のエリアか運用エリアのどちらかが管内のエリアなら管内
 */
/** 交信の行を、送信・受信が「RS(T)＋印」の形として読み直す（04_parser.js の parseJarlQsoTokens の rstOnly。No.310）。読めなければそのまま */
/** 似ている名前か：1字だけ違う（足す・消す・置き換える）か、4字以上で片方がもう片方を含む（送信機の名前。K4） */
function similarName(a, b) {
  if (a === b) return false;
  if (Math.min(a.length, b.length) >= 4 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}

/**
 * 送信機の名前の付いたナンバー（6mAM。「59 13 FT-991AM」「5913FT991AM」「59 13 TS600改」。K4）の行を読み直す。
 * 呼出符号の後ろを、RS(T) で始まる2つの組（送った・受けた）に分け、組の語を空白でつないでナンバーにする（settingsSplitNumberTail が分ける）。
 * RS(T) と番号がくっついた語（5913FT991AM）は、頭の2字（電信は3字）を RS(T) にする。受けた組は「-」か、短い数字だけの語（得点の欄）の前まで
 */
function rereadAnyTail(raw, cfg) {
  const tok = splitLogTokens(toHankaku(raw.line).trim());
  const ci = tok.map(function (t) { return t.toUpperCase(); }).indexOf(String(raw.call || '').toUpperCase());
  if (ci < 0) return raw;
  const rest = tok.slice(ci + 1);
  const n = /^\d{3}$/.test(raw.rcvdRst || raw.sentRst || '') || (cfg.cwModes || []).indexOf(raw.mode) >= 0 ? 3 : 2;
  const rstRe = n === 3 ? /^[1-5][1-9][1-9]/ : /^[1-5][1-9]/;
  const start = function (t) { return t.length === n && rstRe.test(t) || (t.length > n + 1 && rstRe.test(t) && /^\d/.test(t.slice(n))); };
  const groups = [];
  let k = 0;
  while (k < rest.length && groups.length < 2) {
    const t = rest[k];
    if (!start(t)) { if (!groups.length) return raw; break; }
    const g = { rst: t.slice(0, n), words: t.length > n ? [t.slice(n)] : [] };
    k++;
    while (k < rest.length && (!g.words.length || !start(rest[k])) && rest[k] !== '-') { // RS(T) のすぐ後ろの語は番号（「59 25」の 25 を RS と読まない）
      if (groups.length === 1 && g.words.length && /^\d{1,3}$/.test(rest[k])) break; // 受けた組の後ろの得点の欄
      g.words.push(rest[k]); k++;
    }
    if (groups.length === 0 && g.words.length === 0) return raw;
    groups.push(g);
  }
  if (groups.length < 2 || !groups[1].words.length) return raw;
  const out = {};
  Object.keys(raw).forEach(function (x) { out[x] = raw[x]; });
  out.sentRst = groups[0].rst; out.sentNo = groups[0].words.join(' '); out.sentPower = '';
  out.rcvdRst = groups[1].rst; out.rcvdNo = groups[1].words.join(' '); out.rcvdPower = '';
  return out;
}

/** 審査のファイルの「ナンバーの読み替え」のシートの名前（J14） */
const SHEET_NUMBER_ALIASES = 'ナンバーの読み替え';

/** 読み替えの鍵：全角を半角に、大文字に、空白を1つに */
function numberAliasKey(no) {
  return toHankaku(String(no || '')).toUpperCase().replace(/\s+/g, ' ').trim();
}

/** [{from, to}] または {from: to} を、鍵 → 読み替えるナンバー の表にする */
function numberAliasMap(list) {
  const out = {};
  if (!list) return out;
  const add = function (f, t) { const k = numberAliasKey(f), v = toHankaku(String(t || '')).replace(/\s+/g, '').toUpperCase(); if (k && v) out[k] = v; };
  if (Array.isArray(list)) list.forEach(function (x) { add(x.from, x.to); });
  else Object.keys(list).forEach(function (k) { add(k, list[k]); });
  return out;
}

/** 数字でないナンバー（都市名など）か：数字を含まず、英字2字以上か、かな・漢字を含む（「-」・印1字は違う） */
function isNonNumericNumber(no) {
  const t = toHankaku(String(no || '')).trim();
  if (!t || /\d/.test(t)) return false;
  return /[^\x00-\x7f]/.test(t) || /^[A-Z][A-Z .']+$/i.test(t) && t.replace(/[^A-Z]/gi, '').length >= 2;
}

/**
 * 数字でないナンバー（都市名。大都市。J14）の行を読み直す。04_parser.js は、RS(T) の後ろの都市名を読み飛ばすので、
 * 行の語を並べ直して、RS(T) のすぐ後ろの都市名の語（「SAPPORO CHUO」のように2語以上も）を送った・受けたナンバーにする。都市名のない行は変えない
 */
function rereadNonNumeric(raw) {
  const tok = splitLogTokens(toHankaku(raw.line).trim());
  const ci = tok.map(function (t) { return t.toUpperCase(); }).indexOf(String(raw.call || '').toUpperCase());
  if (ci < 0) return raw;
  const rest = tok.slice(ci + 1);
  const isRst = function (t) { return /^[1-5][1-9][1-9]?$/.test(t); };
  const word = function (t) { return isNonNumericNumber(t) && !/^[A-Z]$/i.test(t); };
  const out = {};
  Object.keys(raw).forEach(function (k) { out[k] = raw[k]; });
  let changed = false;
  const plain = [];
  let i = 0, side = 0;
  while (i < rest.length && side < 2) {
    if (!isRst(rest[i])) { i++; continue; }
    let j = i + 1;
    const ws = [];
    while (j < rest.length && word(rest[j])) ws.push(rest[j++]);
    if (ws.length) { out[side === 0 ? 'sentNo' : 'rcvdNo'] = ws.join(' ').toUpperCase(); out[side === 0 ? 'sentRst' : 'rcvdRst'] = rest[i]; changed = true; }
    else if (rest[j] != null && /^\d+[A-Z]*$/.test(rest[j])) { // 都市名でない側も、RS(T) のすぐ後ろの番号を読み直す（「59 丸亀市 59 3601」の 3601 を RS と番号に分けない）
      plain[side] = { rst: rest[i], no: rest[j] }; j++;
    }
    side++;
    i = Math.max(j, i + 1);
  }
  if (!changed) return raw;
  plain.forEach(function (p, k) { if (p) { out[k === 0 ? 'sentRst' : 'rcvdRst'] = p.rst; out[k === 0 ? 'sentNo' : 'rcvdNo'] = p.no; out[k === 0 ? 'sentPower' : 'rcvdPower'] = ''; } });
  return out;
}

function rereadRstOnly(raw, opts) {
  const r = parseJarlQsoTokens(splitLogTokens(toHankaku(raw.line).trim()), +String(raw.date || '').substring(0, 4) || null, null, opts || { rstOnly: true });
  if (!r || r.error) return raw;
  const out = {};
  Object.keys(raw).forEach(function (k) { out[k] = raw[k]; });
  ['sentRst', 'sentNo', 'sentPower', 'rcvdRst', 'rcvdNo', 'rcvdPower', 'mlt', 'pts'].forEach(function (k) { out[k] = r[k]; });
  return out;
}
function isForeignCallShape(full) {
  return /^[A-Z0-9]{1,3}\d[A-Z]{1,4}(\/[A-Z0-9]+)?$/.test(full || '') && !settingsIsJapaneseCall(full);
}
/** 国外局が出られるコンテスト（「管外局の略符号」を使う KCJ・KCWA。No.309）の国外局のログか（呼出符号の形の「要確認」を出さない） */
function isForeignEntrant(log, cfg) {
  return !!(cfg.outsideAbbrevs || []).length && log.cls !== '管内局' && isForeignCallShape(log.call.full);
}
function callInHomeArea(call, cfg) {
  if (!cfg.homeArea || !call) return false;
  const byCall = Object.keys(cfg.multiRules || {}).some(function (k) {
    const r = cfg.multiRules[k] || {};
    return (r.home || []).concat(r.other || []).some(function (x) { return /^相手の(プリフィックス|呼出符号)/.test(x); });
  });
  if (byCall && settingsIsHomeArea(cfg, call.area)) return true;
  return settingsIsHomeArea(cfg, call.opArea || call.area); // 「全部」（KCJ・KCWA）なら 0～9 のどれでも（No.309）
}
/**
 * 参加の条件（「規約_条件」。栃木・上川宗谷・鶴見川・Awa9。settingsEntryConditionsFor。H7。No.276）：
 * 照合のあとの有効な交信（得点にならない理由のない交信）の、条件に合う相手局（局区分または都府県）の数が足りない局は、
 * 条件の「満たさないとき」のとおりチェックログ（log.isChecklog）か順位の対象外（log.unranked）にし、「要確認」に出す。
 * 委員会が局の一覧の「種目の変更」で種目を決めている局は、そのままにして「情報」に出す（委員が戻すときは「種目の変更」に種目コードを書く）
 */
function entryConditionChecks(log, ctx) {
  const cfg = ctx.config;
  if (log.isChecklog || log.isSwl || log.isAjd || !log.category) return;
  log.entryConditionFailures = [];
  // 種目を書いた条件があれば、種目を書いていない（すべての種目の）条件より先に使う（栃木の XSHF はエリア局と1局以上で足りる）
  const all = settingsEntryConditionsFor(cfg, log.cls, log.categoryCode);
  const specific = all.filter(function (c) { return (c.categories || []).length; });
  (specific.length ? specific : all).forEach(function (c) {
    const seen = {};
    log.qsos.forEach(function (q) {
      if (q.code || !q.call.valid) return;
      if (c.partnerCls && partnerClsOf(q, ctx) !== c.partnerCls) return;
      if ((c.partnerPrefs || []).length && c.partnerPrefs.indexOf(q.rcvd.pref || '') < 0) return;
      if (c.partnerMark && (q.rcvd.mark || '') !== c.partnerMark) return; // 「印：YL」（JLRS 3・3雛。J13）：その印を送った局
      seen[q.call.base] = true;
    });
    const n = Object.keys(seen).length;
    if (n >= c.count) return;
    const who = c.partnerMark ? '印 ' + c.partnerMark + ' を送った局' : c.partnerCls ? c.partnerCls : '';
    const prefs = (c.partnerPrefs || []).length ? '都府県のナンバー ' + c.partnerPrefs.join('・') + ' の局' : '';
    const text = '参加の条件（' + [who, prefs].filter(String).join('の') + 'と ' + c.count + ' 局以上）を満たしていません（' + n + ' 局）';
    const fail = c.fail === 'unranked' ? 'unranked' : 'checklog';
    // publicText：結果の公開ページ・確定結果の「公開する理由」に出す文（No.286）
    log.entryConditionFailures.push({ text: text, fail: fail, count: n, need: c.count,
      publicText: '参加の条件（' + [who, prefs].filter(String).join('の') + 'と ' + c.count + ' 局以上の交信）を満たしていないため' });
    if (log.overridden) {
      log.alerts.push({ level: '情報', message: text + '。委員会が局の一覧の「種目の変更」で種目を決めているので、そのまま審査しています' });
    } else if (fail === 'checklog') {
      log.isChecklog = true;
      log.checklogByCondition = true; // 参加の条件でチェックログ（checklogBy はサマリーシートの欄の名前なので使わない）
      log.alerts.push({ level: '要確認', message: text + '。チェックログにしました。戻すときは、局の一覧の「種目の変更」に種目コード（' + log.categoryCode + '）を書いてください' });
    } else {
      log.unranked = true;
      log.alerts.push({ level: '要確認', message: text + '。順位の対象外にしました（得点は出します）。戻すときは、局の一覧の「種目の変更」に種目コード（' + log.categoryCode + '）を書いてください' });
    }
  });
}
function multiKey(q, log, cfg, ctx) {
  return multiKeys(q, log, cfg, ctx)[0] || '';
}
/**
 * 交信のマルチの鍵の一覧（ふつうは1つか空。ALL JA0 の SWL は、送信局と相手局の2つになることがある。H6。No.276）。
 * scoreLog はこれを使う（multiKey は1つ目。ログ入力フォームなど）
 */
function multiKeys(q, log, cfg, ctx) {
  // ALL JA0 の SWL（「規約_マルチ」の SWL の行の「相手の呼出符号」）：受信できた、管内のエリアで運用する局（送信局・相手局）の数
  if (log.isSwl && cfg.multiRules.SWL) {
    const sm = settingsMultiCounting(cfg, log.cls, '管内局', true);
    if (sm.call) return [q.call, q.partner].filter(function (c) { return c && c.valid && callInHomeArea(c, cfg); })
      .map(function (c) { return '呼出符号:' + c.base; });
  }
  if (!cfg.multiRules[log.cls]) return [];
  const one = multiKeyOne(q, log, cfg, ctx);
  return one ? [one] : [];
}
function multiKeyOne(q, log, cfg, ctx) {
  if (q.rcvd.nonNumeric) return ''; // 数字でないナンバー（都市名。J14）はマルチにしない
  const pc = ctx ? partnerClsOf(q, ctx) || (q.rcvd.home ? '管内局' : '管外局') : (q.rcvd.home ? '管内局' : '管外局');
  // バンドで変わるマルチ（「規約_マルチ」の「使うバンド」。6m AND DOWN・フィールドデーの 2400MHz 以上は市郡区。settingsMultiRuleFor。J7）
  const rule = settingsMultiRuleFor(cfg, log.cls, q.bandName) || {};
  const mcCfg = rule === cfg.multiRules[log.cls] ? cfg : Object.assign({}, cfg, { multiRules: (function () { const m = Object.assign({}, cfg.multiRules); m[log.cls] = rule; return m; })() });
  const mc = settingsMultiCounting(mcCfg, log.cls, pc);
  const outside = pc === '管外局' || (pc && pc === settingsThirdCls(cfg));
  // 印のある局と交信したときだけ数える管外のナンバー（「規約_マルチ」の「管外のナンバーを数える相手の印」。十勝の M・GM。J8）
  if (outside && (rule.otherMarks || []).length && rule.otherMarks.indexOf(q.rcvd.mark || '') < 0) return '';
  // マルチ一覧にない受けた値は、得点にしてマルチにしない（「規約_マルチ」の「一覧にない値のとき」。エスカルゴ。J12）
  if (rule.notInList === 'pointsNoMulti' && q.rcvd.notInList) return '';
  // 大陸のマルチ（宮崎の県内局。H1）：海外局の大陸（呼出符号の頭から。分からなければマルチにせず「要確認」。scoreLog）
  if (q.foreign && mc.continents) { const ct = settingsContinentOf(q.call.full); return ct ? '大陸:' + ct : ''; }
  // 相手の呼出符号からのマルチ（ALL JA0。H6）：プリフィックス（JA0・JA5）、管内のエリアで運用する局の2文字目＋ラストレター（AL）
  if (mc.prefix) { const pf = settingsCallPrefix(q.call.full); return pf ? 'プリフィックス:' + pf : ''; }
  if (mc.secondLast) { const sl = callInHomeArea(q.call, cfg) ? settingsSecondAndLastLetter(q.call.full) : ''; return sl ? '2文字目とラストレター:' + sl : ''; }
  if (mc.suffix) { const l = settingsSuffixLastLetter(q.call.full); if (l) return 'サフィックス:' + l; }
  if (mc.receivedValue && q.rcvd.shaped) return '受けた値:' + numberKey(q.rcvd);
  if (mc.kinds.indexOf(q.rcvd.kind) >= 0) return q.rcvd.base || q.rcvd.no; // 印（No.253）を外したナンバーで数える
  // 管内局から受けたナンバーのマルチが都府県支庁だけのとき、管内局の市郡区のナンバーは頭の都府県のマルチとして数える
  // （オール JA5 の「3601 は 36」。No.280）
  if (pc === '管内局' && q.rcvd.home && mc.kinds.length === 1 && mc.kinds[0] === '都府県支庁' && /^[市郡区]$/.test(q.rcvd.kind || '') && q.rcvd.pref) return q.rcvd.pref;
  return '';
}

/** 有効な交信のある日（日本時間の日付）の数（運用日数。No.259） */
function opDaysOf(qsos) {
  const days = {};
  qsos.forEach(function (q) { if (q.minutes != null) days[minutesToJst(q.minutes).slice(0, 10)] = true; });
  return Object.keys(days).length;
}

function scoreLog(log, ctx) {
  const cfg = ctx.config;
  const bands = {};
  const row = function (name) {
    return bands[name] = bands[name] || {
      band: name,
      pre: { qsos: 0, points: 0, multi: 0, cw: 0, phone: 0, digital: 0 },
      post: { qsos: 0, points: 0, multi: 0, cw: 0, phone: 0, digital: 0, multiSet: {} }
    };
  };
  let lastValid = null, firstValid = null;
  // 富山マラソン（No.282）：「規約_マルチ」が空で「運用日数をマルチに掛ける」なら、マルチは「バンドごとの、得点のある日数」の和
  // （バンドごとに運用日数の上限まで）。運用日数をさらに掛けることはしない
  const rule = cfg.multiRules[log.cls] || {};
  const dayMulti = !!cfg.opDaysMulti && !(rule.home || []).length && !(rule.other || []).length && !log.isSwl;
  const unknownContinent = [];
  log.qsos.forEach(function (q) {
    const r = row(q.bandName);
    // 審査前（申告どおり）
    r.pre.qsos++;
    r.pre.points += /^\d+$/.test(q.raw.pts) ? +q.raw.pts : (q.raw.pts ? 0 : pointsOf(q, ctx, log)); // 「DUP」などは0点、空なら1交信の点数
    if (q.raw.mlt && q.raw.mlt !== '-' && q.raw.mlt !== '0') r.pre.multi++;
    if (q.modeClass === '電信') r.pre.cw++; else if (q.modeClass === '電話') r.pre.phone++; else if (q.modeClass === 'デジタル') r.pre.digital++;
    // 審査後
    q.valid = !log.isChecklog && !q.code;
    q.points = q.valid ? pointsOf(q, ctx, log) : 0; // 交信の点（公開ログ・LCR が使う。No.241）
    // 照合できた交信に足す点（「規約_基本」の「照合できた交信に足す点」。オール JA4。H5。No.276）：相手局のログと照合できた交信
    // （SWL は送信局のログと照合できた交信）に足す。q.confirmedBonus に足した点
    if (q.valid && cfg.confirmedBonus && q.match && !q.nil && (!q.swl || q.match.by === '送信局')) {
      q.confirmedBonus = cfg.confirmedBonus;
      q.points += cfg.confirmedBonus;
    }
    // 相手局のログがない交信（「規約_基本」の「相手局のログがない交信」が「得点にしない」。オール横浜・ALL JA0。I2。No.294）：
    // 有効のまま得点にしない（マルチにもしない）。チェックログを出した局との交信は得点にする
    if (q.valid && cfg.noLogPartnerNoPoints && q.noLog && !q.foreign) { q.points = 0; q.noLogNoPoints = true; }
    if (!q.valid) return;
    r.post.qsos++;
    r.post.points += q.points;
    if (q.modeClass === '電信') r.post.cw++; else if (q.modeClass === 'デジタル') r.post.digital++; else r.post.phone++; // デジタルは別に数える（LCR の表に出すかは送信担当。No.205）
    (q.noLogNoPoints ? [] : dayMulti ? ['日:' + minutesToJst(q.minutes).slice(0, 10)] : multiKeys(q, log, cfg, ctx)).forEach(function (mk) { r.post.multiSet[mk] = true; });
    // 後ろの部分をマルチに数える形（「規約_基本」の「後ろの部分をマルチに数える形」。京都の3桁の番号。J6）：その値の種類をマルチに足す
    if (!q.noLogNoPoints && q.rcvd.tail && settingsTailIsMulti(cfg, q.rcvd.tailShape)) r.post.multiSet['後ろの部分:' + q.rcvd.tail] = true;
    // 印を送った交信の数をマルチに足す（「規約_マルチ」の「印を送った交信の数を足す」。高校の HS マルチ。J2）：有効な交信1つごとに1
    // 第2のマルチ（「規約_マルチ」の「第2のマルチ」が「受けた値の種類」か「相手のサフィックスの最後の文字」。奈良 V・UHF。K2）：バンドごとに数える
    const sm = settingsMultiCounting(cfg, log.cls, '', log.isSwl).secondMulti;
    if (!q.noLogNoPoints && (sm === 'receivedValue' || sm === 'suffix')) {
      const v = sm === 'suffix' ? settingsSuffixLastLetter(q.call.full) : (q.rcvd.base || q.rcvd.no);
      if (v) (r.post.secondSet = r.post.secondSet || {})[v] = true;
    }
    if (!q.noLogNoPoints && rule.markCountAdd && q.rcvd.mark === rule.markCountAdd) r.post.multiSet['印の交信:' + rule.markCountAdd + ':' + q.raw.lineNo + ':' + q.minutes] = true;
    if (q.foreign && !multiKey(q, log, cfg, ctx) && settingsMultiCounting(cfg, log.cls, '', false).continents) unknownContinent.push(q.call.full);
    if (lastValid == null || q.minutes > lastValid) lastValid = q.minutes;
    if (firstValid == null || q.minutes < firstValid) firstValid = q.minutes;
  });
  const order = cfg.bands.map(function (b) { return b.name; });
  log.bandRows = Object.keys(bands).sort(function (a, b) {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  }).map(function (k) {
    const r = bands[k];
    r.post.multi = Object.keys(r.post.multiSet).length;
    if (r.post.secondSet) { r.post.secondMulti = Object.keys(r.post.secondSet).length; delete r.post.secondSet; }
    if (dayMulti) {
      const cap = function (n) { return cfg.opDaysMax ? Math.min(n, cfg.opDaysMax) : n; };
      r.post.multi = cap(r.post.multi);
      r.pre.multi = cap(opDaysOf(log.qsos.filter(function (q) { return q.bandName === r.band; })));
    }
    return r;
  });
  const sum = function (side, f) { return log.bandRows.reduce(function (a, r) { return a + r[side][f]; }, 0); };
  log.pre = { qsos: sum('pre', 'qsos'), points: sum('pre', 'points'), multi: sum('pre', 'multi'), cw: sum('pre', 'cw'), phone: sum('pre', 'phone'), digital: sum('pre', 'digital') };
  // マルチのないコンテスト（「総得点の計算」が「各バンドの得点の合計（マルチなし）」。JLRS。settingsNoMulti。J13）：総得点＝得点の和
  const noMulti = settingsNoMulti(cfg);
  log.pre.total = noMulti ? log.pre.points : log.pre.points * log.pre.multi;
  const ts = toHankaku(log.parsed.summary.TOTALSCORE || '').replace(/[,\s]/g, '');
  log.declaredTotal = /^\d+$/.test(ts) ? +ts : null;
  log.post = { qsos: sum('post', 'qsos'), points: sum('post', 'points'), multi: sum('post', 'multi'), cw: sum('post', 'cw'), phone: sum('post', 'phone'), digital: sum('post', 'digital') };
  // ボーナスマルチ（「規約_基本」の「ボーナスマルチ」。十勝。マルチが1つ以上なら全体で1回足す。settingsMultiWithBonus。J9）
  // 局区分ごとに書いたとき（十勝の「管外局＝1」）は、自局の局区分の数だけ足す（settingsBonusMultiFor。No.328）。SWL は局区分「SWL」
  const bcls = log.isSwl ? 'SWL' : log.cls;
  if (!noMulti && cfg.bonusMulti && settingsBonusMultiFor(cfg, bcls) > 0) {
    log.post.bonusMulti = settingsMultiWithBonus(cfg, log.post.multi, bcls) - log.post.multi;
    log.post.multi += log.post.bonusMulti;
    log.pre.multi = settingsMultiWithBonus(cfg, log.pre.multi, bcls);
    log.pre.total = log.pre.points * log.pre.multi;
  }
  log.post.total = noMulti ? log.post.points : log.post.points * log.post.multi;
  // 各バンドの総得点の合計（「総得点の計算」が「各バンドの総得点の合計」。6mAM のマルチバンドの部。settingsSumBandTotals。No.321）
  if (!noMulti && settingsSumBandTotals(cfg)) {
    log.post.total = log.bandRows.reduce(function (a, r) { return a + r.post.points * r.post.multi; }, 0);
    log.pre.total = log.bandRows.reduce(function (a, r) { return a + r.pre.points * r.pre.multi; }, 0);
    log.post.sumBandTotals = true;
  }
  // 電文の形（JA0-OSO。No.347）：マルチは交信した日数（得点のある交信か、同じ局の2回目でもそれ自体は有効な交信のある日本時間の日付の数。
  // 「運用日数をマルチに掛ける」の上限まで）。総得点＝得点の合計×日数。バンドごとには数えない
  if (cfg.judgeType === 'message') {
    const cap = function (n) { return cfg.opDaysMax ? Math.min(n, cfg.opDaysMax) : n; };
    log.post.multi = cap(opDaysOf(log.qsos.filter(function (q) { return q.valid; })));
    log.post.total = log.post.points * log.post.multi;
    log.post.messageDays = true;
    log.post.scoredQsos = log.qsos.filter(function (q) { return q.valid && q.points > 0; }).length; // 有効QSO数（得点のある交信の数。審査結果の表の「交信局数」。No.352）
    log.pre.multi = cap(opDaysOf(log.qsos));
    log.pre.total = log.pre.points * log.pre.multi;
  }
  // 照合で足した点（H5。No.276）：照合できた交信の数と足した点
  if (cfg.confirmedBonus) {
    const cq = log.qsos.filter(function (q) { return q.confirmedBonus; });
    log.post.confirmed = cq.length;
    log.post.confirmedPoints = cq.reduce(function (a, q) { return a + q.confirmedBonus; }, 0);
  }
  // 第2のマルチ（「規約_マルチ」の「第2のマルチ」が「管内局と交信したバンドの数」。ALL 滋賀の県外局。H3。No.276）：
  // 管内局と有効な交信のあったバンドの数を、総得点にさらに掛ける。log.post.secondMulti（審査前は、管内局のナンバーを受けた交信のバンドの数）
  // 第2のマルチ（受けた値の種類・サフィックスの最後の文字。奈良 V・UHF。K2）：バンドごとの種類の数の和を、総得点にさらに掛ける。log.post.secondMulti
  const sm2 = settingsMultiCounting(cfg, log.cls, '', log.isSwl).secondMulti;
  if (sm2 === 'receivedValue' || sm2 === 'suffix') {
    log.post.secondMulti = log.bandRows.reduce(function (a, r) { return a + (r.post.secondMulti || 0); }, 0);
    log.post.secondMultiKind = sm2;
    log.post.total *= log.post.secondMulti;
    log.pre.secondMulti = log.post.secondMulti; // 審査前（申告どおり）は第2のマルチを書く欄がないので、審査後と同じ数で掛ける
    log.pre.total *= log.pre.secondMulti;
  }
  if (settingsMultiCounting(cfg, log.cls, '', log.isSwl).secondMulti === 'homeBands') {
    const bandsWith = function (list) { const b = {}; list.forEach(function (q) { if (partnerClsOf(q, ctx) === '管内局') b[q.bandName] = true; }); return Object.keys(b).length; };
    log.post.secondMulti = bandsWith(log.qsos.filter(function (q) { return q.valid; }));
    log.post.total *= log.post.secondMulti;
    log.pre.secondMulti = bandsWith(log.qsos);
    log.pre.total *= log.pre.secondMulti;
  }
  // 運用日数をマルチに掛ける（「規約_基本」の「運用日数をマルチに掛ける」と上限。Awa9・東海。settingsOpDaysFactor。No.259）：
  // 運用日数＝有効な交信のある日（日本時間の日付）の数。総得点＝得点×マルチ×運用日数（上限まで）。審査前（申告どおり）も同じに掛ける
  if (unknownContinent.length) {
    log.alerts.push({ level: '要確認', message: '海外局の大陸が呼出符号から分からないので、大陸のマルチにしていません（' +
      unknownContinent.filter(function (c, i, a) { return a.indexOf(c) === i; }).join('・') + '）。大陸を確かめて、マルチを委員会で直してください' });
  }
  if (cfg.opDaysMulti && dayMulti) log.post.dayMulti = true;
  if (cfg.opDaysMulti && !dayMulti) {
    log.post.opDays = opDaysOf(log.qsos.filter(function (q) { return q.valid; }));
    log.post.opDaysFactor = settingsOpDaysFactor(cfg, log.post.opDays);
    log.post.total *= log.post.opDaysFactor;
    log.pre.opDays = opDaysOf(log.qsos);
    log.pre.opDaysFactor = settingsOpDaysFactor(cfg, log.pre.opDays);
    log.pre.total *= log.pre.opDaysFactor;
    // 日数を足す（「運用日数をマルチに掛ける」が「足す」。香川。settingsOpDaysAddend。K3）：総得点＝得点の和×マルチの和＋交信した日数（上限まで）
    if (cfg.opDaysMulti === 'add') {
      log.post.opDaysAdded = settingsOpDaysAddend(cfg, log.post.opDays);
      log.post.total += log.post.opDaysAdded;
      log.pre.opDaysAdded = settingsOpDaysAddend(cfg, log.pre.opDays);
      log.pre.total += log.pre.opDaysAdded;
    }
    if (cfg.opDaysMax && log.post.opDays >= cfg.opDaysMax && !log.isChecklog) {
      log.alerts.push({ level: '情報', message: '運用日数が上限の ' + cfg.opDaysMax + ' 日です（すべての日に有効な交信があります。完走賞などの対象か確かめてください）' });
    }
  }
  // 全部と交信したら掛ける数（「規約_全部と交信」。奈良 2m SSB の B マルチ。settingsAllWorkedFactor。K1。No.332）：
  // マルチ一覧にあるその都府県・種類のナンバー（いまも有効なもの）を、有効な交信で全部受けたら、その行の数を掛ける。満たした行はすべて掛ける
  if ((cfg.allWorkedFactors || []).length && !log.isChecklog) {
    if (!ctx.allWorkedEntries) {
      ctx.allWorkedEntries = [];
      Object.keys((ctx.master && ctx.master.map) || {}).forEach(function (k) {
        ctx.master.map[k].forEach(function (e) { if (e.validTo == null) ctx.allWorkedEntries.push(e); });
      });
    }
    const nosOf = function (list) { return list.map(function (q) { return q.rcvd.base || q.rcvd.no; }); };
    const aw = settingsAllWorkedFactor(cfg, ctx.allWorkedEntries, nosOf(log.qsos.filter(function (q) { return q.valid; })));
    log.post.allWorked = aw; // { factor, rows: [{ pref, kind, factor, need, got, done }] }
    log.post.total *= aw.factor;
    const awPre = settingsAllWorkedFactor(cfg, ctx.allWorkedEntries, nosOf(log.qsos));
    log.pre.allWorkedFactor = awPre.factor;
    log.pre.total *= awPre.factor;
    if (aw.factor > 1) {
      log.alerts.push({ level: '情報', message: '全部と交信したので ×' + aw.factor + ' を掛けています（' + aw.rows.filter(function (r) { return r.done; }).map(function (r) {
        return prefDisplayName(r.pref) + 'の' + r.kind + 'の全部（' + r.need + '）で ×' + r.factor; }).join('、') + '）' });
    }
  }
  // 係数（局の一覧の「係数」。J5。No.305）：得点×マルチ（第2のマルチ・運用日数のあと）に掛け、端数は「規約_係数」のとおり。加点の前
  if (log.coefficientName && !log.isChecklog) {
    const c = settingsCoefficient(cfg, log.coefficientName);
    const before = log.post.total;
    log.post.total = settingsApplyCoefficient(cfg, log.coefficientName, before);
    log.post.coefficient = { name: c.name, factor: c.factor, before: before };
    log.alerts.push({ level: '情報', message: '係数 ' + c.name + '（×' + c.factor + '）を掛けています（' + before.toLocaleString('ja-JP') + ' 点 → ' + log.post.total.toLocaleString('ja-JP') + ' 点。局の一覧の「係数」）' });
  }
  // 委員会の加点（局の一覧の「加点」。F7。No.225）：得点×マルチに足す。チェックログの局には足さない
  log.post.bonus = log.isChecklog ? 0 : (log.bonus || 0);
  if (log.post.bonus) {
    log.post.baseTotal = log.post.total;
    log.post.total += log.post.bonus;
    if (!log.bonusAuto) log.alerts.push({ level: '情報', message: '委員会の加点 ' + log.post.bonus.toLocaleString('ja-JP') + ' 点を総得点に足しています（得点×マルチ ' +
      log.post.baseTotal.toLocaleString('ja-JP') + ' 点 → 総得点 ' + log.post.total.toLocaleString('ja-JP') + ' 点。局の一覧の「加点」）' });
  }
  // 順位を付けないコンテスト（QSO パーティー。「規約_基本」の「順位を付ける」が「しない」。settingsRanked。L1・L2。No.338）：
  // 有効な交信局数（得点のある有効な交信の数。SWL は受信局数。同じ局でも重複の単位（バンド・日付）が違えば別に数える。0点の交信は数えない）、
  // 運用日数（有効な交信のある日本時間の日付の数）、当たった賞（「規約_賞」。settingsPrizesFor）。ログを出せる交信局数より少なければ「要確認」
  if (!settingsRanked(cfg) && !log.isChecklog) {
    const vq = log.qsos.filter(function (q) { return q.valid && q.points > 0; });
    log.post.qsoCount = vq.length;
    log.post.opDays = opDaysOf(vq);
    log.prizes = settingsPrizesFor(cfg, vq.length, vq.map(function (q) {
      return { cls: partnerClsOf(q, ctx), pref: (q.rcvd && q.rcvd.pref) || '', marks: q.rcvd && q.rcvd.mark ? [q.rcvd.mark] : [] };
    }));
    if (cfg.minQsosToSubmit && vq.length < cfg.minQsosToSubmit) {
      log.alerts.push({ level: '要確認', message: '有効な交信局数が ' + vq.length + ' 局で、規約の「ログを出せる交信局数」（' + cfg.minQsosToSubmit + ' 局以上）に足りません。扱いを委員会で決めてください' });
    }
  }
  // 意見欄の希望（「規約_意見欄の希望」。JAG の「ステッカー希望」など。settingsCommentWish。L3。No.338）：'yes'・'no'・'mount'・''
  if ((cfg.commentWishes || []).length) log.commentWish = settingsCommentWish(cfg, log.parsed.summary.COMMENTS || '');
  log.lastValidMinutes = lastValid;
  log.firstValidMinutes = firstValid; // 最初の有効な交信の時刻（同点のとき 'earlierFirstQso' で使う。申し送り No.195）
  // チェックコード別の件数
  log.counts = {};
  Object.keys(CODE_INFO).forEach(function (k) { log.counts[k] = 0; });
  log.qsos.forEach(function (q) {
    if (q.code) log.counts[q.code]++;
    if (q.unique && !q.code) log.counts.U++; // 重複など得点にならない交信は数えない（LCR の「ユニークコールサイン」の一覧と同じ数。No.154・No.155）
  });
  if (log.isChecklog) log.counts.C = log.qsos.length;
  log.nilCount = log.qsos.filter(function (q) { return q.nil && !q.code; }).length;
  log.invalidCount = log.qsos.filter(function (q) { return !q.valid; }).length;
}

// ------------------------------------------------------------------ 別枠部門（電信部門など）
/**
 * ログの中の電信の交信だけを有効として、得点を数え直す（マルチバンドのみ）。電話の交信はないものとして扱う。
 * includeOtherBands のときは、シングルバンド種目の対象外バンド（コードA）の交信も含める。
 */
function scoreDivisions(log, ctx) {
  const cfg = ctx.config;
  log.divisions = [];
  (cfg.divisions || []).forEach(function (dv) {
    const declared = !dv.applyKeyword || commentHasKeyword(log.parsed.summary.COMMENTS, dv.applyKeyword);
    const hasMode = log.qsos.some(function (q) { return q.modeClass === dv.modeClass; });
    if (!declared && !(dv.applyMode === 'declaredOrLog' && hasMode)) return;
    const d = { name: dv.name, rankBy: dv.rankBy || '全体', declared: declared, eligible: true, note: '', bandRows: [], points: 0, multi: 0, total: 0, qsos: 0, dupes: 0 };
    if (log.isChecklog) { d.eligible = false; d.note = 'チェックログのため対象外です'; }
    else if (dv.opOnly && (!log.category || log.category.op !== dv.opOnly)) {
      d.eligible = false; d.note = settingsOpLabel(dv.opOnly, cfg) + '局だけが参加できる部門です（種目 ' + log.categoryCode + '）'; // 言葉は規約の呼び方（個人／社団、シングルオペ／マルチオペ。No.165）
    }
    if (!declared && !d.eligible) return; // 申告のない対象外の局は載せない
    const used = []; // 数えた交信（運用日数。No.259）
    // 電信の交信だけを有効として数え直す。電話の交信はないものとして扱うので、
    // 同じ局・同じバンドで先に電話で交信していても、電信の交信は重複にならない（重複は電信の交信どうしで判定）。
    // 本来の審査で付いた D（重複）は数え直すので無視する。A（参加種目外のバンド）は includeOtherBands のとき無視する。
    const ignorable = function (c) { return c === 'D' || (c === 'A' && dv.includeOtherBands); };
    const included = function (q) {
      if (q.modeClass !== dv.modeClass) return false;
      if (q.codes && q.codes.some(function (c) { return !ignorable(c); })) return false;
      if (q.codes && q.codes.indexOf('A') >= 0 && !q.aBand) return false; // モードによるAは含めない
      return true;
    };
    const rows = {}, seen = {};
    let last = null, first = null;
    d.dupes = 0;
    log.qsos.filter(included).sort(function (a, b) {
      return (a.minutes || 0) - (b.minutes || 0) || a.raw.lineNo - b.raw.lineNo;
    }).forEach(function (q) {
      const key = q.bandName + '|' + q.call.full;
      if (seen[key]) { d.dupes++; return; }
      seen[key] = true;
      const r = rows[q.bandName] = rows[q.bandName] || { band: q.bandName, qsos: 0, points: 0, multiSet: {} };
      r.qsos++; r.points += pointsOf(q, ctx, log); used.push(q);
      const mk = multiKey(q, log, cfg, ctx);
      if (mk) r.multiSet[mk] = true;
      if (last == null || q.minutes > last) last = q.minutes;
      if (first == null || q.minutes < first) first = q.minutes;
    });
    const order = cfg.bands.map(function (b) { return b.name; });
    d.bandRows = Object.keys(rows).sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); }).map(function (k) {
      const r = rows[k]; r.multi = Object.keys(r.multiSet).length; return r;
    });
    d.qsos = d.bandRows.reduce(function (a, r) { return a + r.qsos; }, 0);
    d.logQsos = log.qsos.filter(function (q) { return q.modeClass === dv.modeClass; }).length; // ログに書かれた、その部門のモードの交信の数（審査結果シートの「交信局数（ログ）」。No.132）
    d.points = d.bandRows.reduce(function (a, r) { return a + r.points; }, 0);
    d.multi = d.bandRows.reduce(function (a, r) { return a + r.multi; }, 0);
    d.opDays = opDaysOf(used); // 運用日数をマルチに掛けるコンテスト（No.259）は、部門の交信の日数も掛ける
    d.total = d.eligible ? (settingsNoMulti(cfg) ? d.points : d.points * d.multi * settingsOpDaysFactor(cfg, d.opDays) + settingsOpDaysAddend(cfg, d.opDays)) : 0;
    d.lastMinutes = last; d.firstMinutes = first;
    log.divisions.push(d);
  });
}

// ------------------------------------------------------------------ 申告で入る部門（ジュニア部門など）
/**
 * 意見欄に申告がある局を、本来の種目の審査後総得点のまま、別の順位に入れる（得点は数え直さない）。
 * log.entryDivisions に {name, eligible, note, birthDate, birthProblem, prefName, qsos, points, multi, total, lastMinutes} を入れる。
 *   eligible=false … 順位に入れない（チェックログ・社団局・管外局・生年月日が区切りより前）
 *   birthProblem   … 順位には入れるが、委員会が確かめること（生年月日が見つからない・区切りの日が設定されていない）
 * 生年月日は needBirthDate のときだけ確かめる（「基本設定」の「ジュニア部門の生年月日の確認」が「する」のとき）。
 * 確かめないときは、意見欄の申告を信用して順位に入れる
 */
function scoreEntryDivisions(log, ctx) {
  const cfg = ctx.config;
  log.entryDivisions = [];
  (cfg.entryDivisions || []).forEach(function (dv) {
    const comments = toHankaku(log.parsed.summary.COMMENTS || '');
    if (dv.applyKeyword && !commentHasKeyword(log.parsed.summary.COMMENTS, dv.applyKeyword)) return;
    const pref = (log.category && log.category.pref) || log.sentPref || null;
    const d = { name: dv.name, eligible: true, note: '', birthDate: null, birthProblem: '',
      pref: pref, prefName: pref ? PREF_TABLE[pref] : '',
      qsos: log.post.qsos, points: log.post.points, multi: log.post.multi, total: log.post.total, lastMinutes: log.lastValidMinutes, firstMinutes: log.firstValidMinutes };
    // 対象外の局（チェックログ・社団局・管外局など）は、もともと参加できない部門なので「要確認」にしない（noteだけ残す）
    if (log.isChecklog) { d.eligible = false; d.note = 'チェックログのため対象外です'; }
    else if (!log.category) { d.eligible = false; d.note = '種目コードが種目表にないため対象外です'; }
    else if (dv.opOnly && log.category.op !== dv.opOnly) { d.eligible = false; d.note = settingsOpLabel(dv.opOnly, ctx.config) + '局だけが参加できる部門です（種目 ' + log.categoryCode + '）'; }
    else if (dv.clsOnly && log.cls !== dv.clsOnly) { d.eligible = false; d.note = dv.clsOnly + 'だけが参加できる部門です（' + (log.cls || '局区分不明') + '）'; }
    if (dv.needBirthDate) {
      d.birthDate = birthDateFromText(comments, cfg);
      const limit = dv.bornOnOrAfter ? parseDateText(dv.bornOnOrAfter) : null;
      if (!d.birthDate) d.birthProblem = '意見欄に生年月日が見つかりません';
      else if (!limit) d.birthProblem = '「基本設定」に' + dv.name + 'の生年月日の区切りが入っていないため、年齢を確かめていません（生年月日 ' + d.birthDate + '）';
      else if (d.birthDate < limit && d.eligible) {
        d.eligible = false; d.note = '生年月日 ' + d.birthDate + ' は、' + limit + ' より前です（' + limit + ' 以降に生まれた方が対象）';
        d.birthOut = true; // 生年月日で対象外にしたもの（これだけは「要確認」）
      }
    }
    if (!d.eligible) d.total = 0;
    log.entryDivisions.push(d);
  });
}

/**
 * 意見欄に部門の申し込みの語（例：「電信部門」）があるか。全角・半角（半角カナも）と、間の空白の違いは気にしない
 * （「電信 部門」「ｼﾞｭﾆｱ部門」「ＪＵＮＩＯＲ」なども読む）
 */
function commentHasKeyword(comments, keyword) {
  const norm = function (s) { return String(s || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase(); };
  return norm(comments).indexOf(norm(keyword)) >= 0;
}

/**
 * 意見欄から生年月日を取り出す。「生年月日」「生まれ」「誕生」の近くの日付を優先し、
 * なければ、開催年より5年以上前の日付のうち最初のもの（コンテストの日付などを拾わないため）
 */
function birthDateFromText(text, cfg) {
  const s = toHankaku(text);
  const dates = findDatesInText(s);
  if (!dates.length) return null;
  const kw = /生年月日|生まれ|誕生|birth/gi;
  let m;
  const kws = [];
  while ((m = kw.exec(s)) !== null) kws.push(m.index);
  const near = dates.filter(function (d) { return kws.some(function (k) { return Math.abs(d.index - k) <= 15; }); });
  if (near.length) return near[0].date;
  const y = +(/^(\d{4})/.exec(String((cfg.periods[0] || {}).start || '')) || [0, 9999])[1];
  const old = dates.filter(function (d) { return +d.date.substring(0, 4) <= y - 5; });
  return old.length ? old[0].date : null;
}

// ------------------------------------------------------------------ 登録クラブ対抗
/**
 * サマリーシートの登録クラブ番号を読み、log.club に入れる（記入がなければ null）。
 *   {raw, no（そろえた番号。読めなければ null）, name, pref, prefName, counted, note, problem}
 *   counted=false … クラブの得点に入れない（note に理由。管外局・チェックログ・信越の外のクラブなど）
 *   problem       … 委員会が確かめること（番号が読めない・一覧にない）
 */
function clubOf(log, ctx) {
  const cc = ctx.config.clubCompetition;
  log.club = null;
  if (!cc) return;
  const raw = String(log.parsed.summary[cc.tag] || '').trim();
  // 「無」「なし」「-」などは、記入なしと同じに扱う
  if (!raw || /^(無|無し|なし|ナシ|NONE|NO|NIL|N\/A|-+|ー+|－+|―+)$/i.test(toHankaku(raw).replace(/[\s　]/g, ''))) return;
  const no = normalizeClubNumber(raw);
  const c = { raw: raw, no: no, name: '', pref: no ? clubPref(no) : null, prefName: '', counted: true, note: '', problem: '' };
  c.prefName = c.pref ? (PREF_TABLE[c.pref] || '') : '';
  const listed = no && ctx.clubs ? ctx.clubs[no] : null;
  if (listed) c.name = listed.name;
  if (!no) { c.counted = false; c.problem = '登録クラブ番号「' + raw + '」が読めません（例：09-1-3）'; }
  else if (cc.homeClubsOnly && !settingsIsNationwide(ctx.config) && !isHomePref(c.pref, ctx.config)) { c.counted = false; c.note = ctx.config.homeName + 'の外の登録クラブ（' + no + '）です'; }
  else if (log.isChecklog) { c.counted = false; c.note = 'チェックログのため数えません'; }
  else if (cc.clsOnly && log.cls !== cc.clsOnly) { c.counted = false; c.note = cc.clsOnly + 'だけを数えます（' + (log.cls || '局区分不明') + '）'; }
  else if (ctx.clubs && !listed) c.problem = '登録クラブ番号「' + no + '」が「登録クラブ一覧」にありません（番号の書き間違い、または一覧が古い）。クラブ名なしで数えています';
  // 局の一覧の「登録クラブ対抗に数える」（委員会が決める。No.211）：「数えない」なら数えない、「数える」なら規約の設定の決まりより優先して数える
  // （登録番号が読めないとき・チェックログは数えない）
  if (log.clubChoice === '数えない') { c.counted = false; c.committee = true; c.note = '局の一覧の「登録クラブ対抗に数える」で「数えない」にしています'; }
  else if (log.clubChoice === '数える' && no && !log.isChecklog && !c.counted) { c.counted = true; c.note = '局の一覧の「登録クラブ対抗に数える」で「数える」にしています'; }
  log.club = c;
}

/**
 * クラブ対抗の順位のまとまり。[{key, name, has(クラブ)}]（審査結果の表 buildRankingTable も使う）
 *   「都府県」＝管内の都府県ごと、「管内と管外」＝登録番号の頭が管内の都府県かどうかで2つ（ギガヘルツ。No.139）、「全体」＝1つ
 */
function clubRankGroups(cfg) {
  const cc = cfg.clubCompetition;
  const home = function (c) { return isHomePref(c.pref, cfg); };
  if (settingsIsNationwide(cfg)) return [{ key: null, name: cc.name, has: function () { return true; } }]; // 全国型は管内・管外で分けない（F1。No.225）
  if (cc.rankBy === '都府県') {
    return cfg.homePrefs.map(function (p) { return { key: p, name: cc.name + '（' + prefDisplayName(p) + '）', has: function (c) { return c.pref === p; } }; });
  }
  if (cc.rankBy === '管内と管外') {
    return [{ key: 'home', name: cc.name + '（' + cfg.homeName + '管内）', has: home },
      { key: 'other', name: cc.name + '（' + cfg.homeName + '管外）', has: function (c) { return !home(c); } }];
  }
  return [{ key: null, name: cc.name, has: function () { return true; } }];
}

/**
 * クラブごとに、数える局の審査後総得点を合計して順位を付ける。同点は同順位。
 * 戻り値: [{group, groupName, rank, no, name, count, total, members:[{call, total, categoryCode}]}]
 */
function rankClubs(logs, ctx) {
  const cc = ctx.config.clubCompetition;
  if (!cc) return [];
  const byNo = {};
  // 同じ局（呼出符号の本体）は1局と数え、開催部門ごとの審査後総得点を合計する（新潟。members[].totals に開催部門ごとの得点。No.145）
  // 1局が2つ以上の種目に出るコンテスト（No.211）も同じ：同じ局のエントリーの総得点を合計する。
  // 局の一覧で「数えない」にしたエントリーは合計に入れず、参加局に「（数えない）」で出す（excluded。局の数にも入れない）
  // 「クラブ対抗の数え方」が「順位の点」（J15。大都市・ふるさと）：種目ごとの順位（総得点の順。同点は同順位）に点を付け、その点を合計する。
  // 点は「順位の点の表」の、種目の参加局数に当たる行で決める（settingsClubRankPoints）。members[].rankPoints・members[].categoryRank に入れる
  const rankPt = {};
  if (cc.scoreBy === 'rankPoints') {
    const byCat = {};
    logs.forEach(function (l) {
      if (l.isChecklog || l.unranked || l.isSwl || l.isAjd || !l.category) return;
      (byCat[l.categoryCode] = byCat[l.categoryCode] || []).push(l);
    });
    Object.keys(byCat).forEach(function (code) {
      const g = byCat[code].sort(function (a, b) { return b.post.total - a.post.total; });
      g.forEach(function (l, i) {
        const rank = i > 0 && g[i - 1].post.total === l.post.total ? rankPt[g[i - 1].key].rank : i + 1;
        rankPt[l.key] = { rank: rank, points: settingsClubRankPoints(ctx.config, rank, g.length) || 0 };
      });
    });
  }
  const scoreOf = function (l) { return cc.scoreBy === 'rankPoints' ? (rankPt[l.key] ? rankPt[l.key].points : 0) : l.post.total; };
  const add = function (l) {
    const k = l.club.no;
    return byNo[k] = byNo[k] || { no: k, name: l.club.name, pref: l.club.pref, count: 0, total: 0, members: [], byCall: {} };
  };
  logs.forEach(function (l) {
    if (!l.club || !l.club.counted) return;
    const c = add(l);
    c.total += scoreOf(l);
    let m = c.byCall[l.call.base];
    if (!m) { m = c.byCall[l.call.base] = { call: l.call.full, total: 0, totals: [], categoryCode: l.categoryCode }; c.members.push(m); c.count++; }
    m.total += l.post.total; m.totals.push(l.post.total);
    if (rankPt[l.key]) { m.rankPoints = (m.rankPoints || 0) + rankPt[l.key].points; m.categoryRank = rankPt[l.key].rank; }
  });
  logs.forEach(function (l) {
    if (!l.club || l.club.counted || !l.club.committee || !l.club.no || !byNo[l.club.no]) return; // 数える局のいないクラブには出さない
    byNo[l.club.no].members.push({ call: l.call.full, total: 0, totals: [], categoryCode: l.categoryCode, excluded: true });
  });
  const clubs = Object.keys(byNo).map(function (k) {
    const c = byNo[k];
    delete c.byCall;
    c.members.sort(function (a, b) { return (a.excluded ? 1 : 0) - (b.excluded ? 1 : 0) || b.total - a.total || a.call.localeCompare(b.call); });
    return c;
  });
  const groups = clubRankGroups(ctx.config);
  const out = [];
  groups.forEach(function (g) {
    const list = clubs.filter(g.has)
      .sort(function (a, b) { return b.total - a.total || a.no.localeCompare(b.no); });
    let rank = 0, prev = null;
    list.forEach(function (c, i) {
      if (prev === null || c.total !== prev) rank = i + 1;
      prev = c.total;
      out.push({ group: g.key, groupName: g.name, rank: rank, no: c.no, name: c.name, count: c.count, total: c.total, members: c.members });
    });
  });
  return out;
}

/**
 * コンテスト名を比べやすい形にする：全角を半角にし、大文字にし、空白・ハイフン類を除き、
 * 「0」の代わりに使われる文字（ギリシャ文字のφ・Φ、Ø・ø、∅）を数字の0にする。例：「ＪＡφ－ＶＨＦ」→「JA0VHF」
 */
function contestNameKey(s) {
  return toHankaku(s || '').toUpperCase().replace(/[φΦϕØø∅]/g, '0').replace(/[\s\-ー－‐−―‑]/g, '');
}

/**
 * サマリーシートのコンテスト名が、このコンテストのものらしいか。
 * 「コンテスト名の照合の語」（cfg.contestNameKeywords）は全部、「／」で書いたまとまり（cfg.contestNameAnyOf。例：[['ギガヘルツ', 'GHZ']]）は
 * どれか1つが入っていればよい（申し送り No.139）。受付の確かめでも使える
 */
function contestNameMatches(name, cfg) {
  const cn = contestNameKey(name);
  const has = function (k) { return cn.indexOf(contestNameKey(k)) >= 0; };
  return (cfg.contestNameKeywords || []).every(has) && (cfg.contestNameAnyOf || []).every(function (g) { return !g.length || g.some(has); });
}

/**
 * 呼出符号から分かる局の種類の「要確認」（申し送り No.165。指示書_準本番で見つけた点の直し_2 の 2.2・2.3）。移動表示は除いて見る（call.base）
 *   ・記念局（8J・8N で始まる）：呼び方にかかわらず知らせる。JARL が開設した局ならチェックログ（委員が決める。自動では変えない）。
 *     委員が局の一覧の「種目の変更」を入れた局（委員が決めた）は、「要確認」ではなく「情報」で知らせる（No.170 の案。ユーザーが決めた）
 *   ・社団局かどうか：「シングルオペ・マルチオペの呼び方」が「個人／社団」（cfg.opTerms が 'singleMulti' でない）ときだけ。
 *     エリア番号の後ろの3文字の頭が Y・Z なら社団局。個人の種目で社団局の呼出符号、社団の種目で社団局でない呼出符号なら知らせる
 *     （失格・種目の変更は委員が決める）。2文字・4文字のサフィックス、チェックログ、種目表にない種目は確かめない
 * 戻り値：[{level（'要確認'・'情報'）, message}]
 */
/**
 * 委員が決める知らせ（社団局・運用場所の変更・送ったナンバーが空）。局の一覧のその行の「種目の変更」に何か入っていれば（委員が決めた）、
 * 「要確認」ではなく「情報」にし、文の終わりに「委員会が種目を ○○ にしています」を付ける（申し送り No.176。記念局と同じ考え方）。
 * 申告どおりでよいと決めたときは、「種目の変更」に申告と同じ種目コードを入れれば「情報」になる
 */
function decidedAlert(log, text, shortText) {
  if (log.overridden) return { level: '情報', message: (shortText || text) + '。委員会が種目を ' + log.categoryCode + ' にしています' };
  return { level: '要確認', message: text };
}

/** 記念局（8J・8N で始まる呼出符号。移動表示は除いて見る）か */
/** 記念局か。頭は「規約_基本」の「記念局の頭」（空なら 8J・8N。11_settings.js の settingsMemorialPrefixes。F5。No.225） */
function isMemorialCall(call, cfg) {
  const base = (call && call.base) || '';
  if (!base) return false;
  return settingsMemorialPrefixes(cfg).some(function (p) { return base.indexOf(String(p).toUpperCase()) === 0; });
}

function callsignKindAlerts(log, cfg) {
  const m = JA_CALL_RE.exec(log.call.base);
  if (!m) return [];
  if (isMemorialCall(log.call, cfg) && cfg.memorialHandling !== 'normal') { // 「一般の局と同じ」なら知らせない（F5）
    if (log.memorialChecklog) return [{ level: '情報', message: '記念局のため、規約の「記念局の扱い」によりチェックログにしています（局の一覧の「種目の変更」で直せます）' }];
    if (log.overridden) return [{ level: '情報', message: '記念局：委員会が種目を ' + log.categoryCode + ' にしています' }];
    return [{ level: '要確認', message: '記念局です。JARL が開設した局ならチェックログにしてください（局の一覧の「種目の変更」に ' + cfg.checklogCodes[0] + '）' }];
  }
  if (cfg.opTerms === 'singleMulti' || m[3].length !== 3 || log.isChecklog || !log.category) return [];
  const club = /^[YZ]/.test(m[3]);
  const text = club && log.category.op === '個人' ? '社団局の呼出符号（サフィックスが Y・Z で始まる）ですが、個人の種目（' + log.categoryCode + '）で参加しています'
    : !club && log.category.op === '社団' ? '社団局の呼出符号（サフィックスが Y・Z で始まる）ではありませんが、社団の種目（' + log.categoryCode + '）で参加しています' : '';
  return text ? [decidedAlert(log, text)] : [];
}

// ------------------------------------------------------------------ 要確認のアラート
function collectAlerts(logs, ctx) {
  const cfg = ctx.config, global = [];
  logs.forEach(function (log) {
    const s = log.parsed.summary, add = function (lv, m) { log.alerts.push({ level: lv, message: m }); };
    log.parsed.problems.forEach(function (p) {
      if (log.checklogBy && /CATEGORYCODE/.test(p.message)) return;
      // 対象バンドでない周波数の交信は、対象バンド外（O）として減点するだけで、要確認シートには出さない（LCRには載る）
      if (p.badBand) return;
      // AJD の得点欄には完成時刻を書く（完成しなかったときは空でよい）。得点欄が空の不備は出さない（No.236。受付は注意にしている。No.235）
      if (log.isAjd && /（TOTALSCORE）が記入されていません$/.test(p.message)) return;
      add(p.level, p.message);
    });
    // 社団局との交信（「社団局との交信」が「要確認にする」。KCWA の「クラブ局との交信は失格」。主催者が判断する。交信の点は変えない。No.355）
    if (cfg.clubPartnersInvalid === 'review' && !log.isChecklog) {
      const cq = log.qsos.filter(function (q) { return q.clubPartner && !q.code; });
      if (cq.length) {
        add('要確認', '社団局 ' + cq.map(function (q) { return q.call.full; }).filter(function (c, i, a) { return a.indexOf(c) === i; }).join('・') +
          ' と交信しています（' + cq.length + ' 件。規約で失格の決まりがあります。扱いは委員会で判断してください。今は有効として数えています）');
      }
    }
    // ふるさとの町村名が相手局のログと違う交信（そろえても違う。No.259）：初めの年はナンバーの誤りにせず「要確認」。有効のまま数えている
    const towns = log.qsos.filter(function (q) { return q.townDiffer && !q.code; });
    if (towns.length) {
      add('要確認', '町村名が相手局のログと違う交信が ' + towns.length + ' 件あります（例：' + towns[0].raw.time + ' ' + towns[0].call.full + ' 受信「' + towns[0].rcvd.no +
        '」・相手局の送信「' + towns[0].townDiffer + '」）。書き方の違いか、受信の誤りかを確かめてください（今は有効として数えています。受信の誤りなら、委員が手で直してください）');
    }
    // 公開する理由が空でも知らせない（空なら結果のページの理由も空。No.125 で No.100 の決まりを変えた）
    // 送ったナンバーの欄が空の交信（申し送り No.98）：受けたナンバーで審査し、送ったナンバーは相手局のログから読んだ
    if (log.sentMissing) {
      const miss = log.qsos.filter(function (q) { return q.sentMissing; });
      const got = miss.filter(function (q) { return q.sentFromPartner; }).length;
      const head = '送ったナンバーの欄が空の交信が ' + miss.length + ' 件あります（例：' + miss[0].raw.lineNo + '行目）。送ったナンバーがないログとして、' +
        '受けたナンバーで審査し、送ったナンバーは相手局のログから読みました（読めたもの ' + got + ' 件）';
      const a = decidedAlert(log, head + '。相手局の交信は不一致にしていません。' +
        '順位に入れるか、チェックログにするかは委員会で決めてください（局の一覧の「種目の変更」で ' + cfg.checklogCodes[0] + ' にできます。決まっていなければ順位に入れます）', head);
      add(a.level, a.message);
    }
    // 空中線電力の上限（「規約_種目」の「電力の上限（W）」。QRP・愛・地球博・神奈川。F6。No.225）：サマリーの空中線電力が上限を超える、
    // または書いていない（読めない）なら「要確認」。失格（チェックログ）にするかは委員が決める（局の一覧の「種目の変更」）
    if (log.category && log.category.maxPowerW && !log.isChecklog && !log.isSwl) {
      const w = summaryPowerWatts(s.POWER), max = log.category.maxPowerW, pw = String(s.POWER || '').trim();
      const text = w == null ? '空中線電力（POWER）が' + (pw ? '「' + pw + '」で、ワットの数として読めません' : '書かれていません') + '。種目 ' + log.categoryCode + ' の電力の上限は ' + max + 'W です'
        : w > max ? '空中線電力（POWER）が ' + w + 'W で、種目 ' + log.categoryCode + ' の電力の上限 ' + max + 'W を超えています' : '';
      if (text) {
        const a = decidedAlert(log, text + '。規約の扱い（失格・チェックログ・種目の変更など）を委員会で決めてください（局の一覧の「種目の変更」）', text);
        add(a.level, a.message);
      }
    }
    // 運用場所の変更（「規約_基本」の「運用場所の変更を確かめる」。1通のログの中で、送ったナンバーが変わっていないか。申し送り No.139）
    if (cfg.checkSentChange) {
      const runs = [];
      log.qsos.slice().sort(function (a, b) { return (a.minutes || 0) - (b.minutes || 0) || a.raw.lineNo - b.raw.lineNo; }).forEach(function (q) {
        const no = q.sentMissing || !q.sent ? '' : String((q.sent.tail ? q.sent.base : q.sent.no) || '').trim(); // 後ろの自由な部分（J6）は比べない
        if (!no) return;
        const last = runs[runs.length - 1];
        if (last && last.no === no) last.to = q; else runs.push({ no: no, from: q, to: q });
      });
      if (runs.length > 1) {
        const list = runs.slice(0, 5).map(function (r) { return r.no + '（' + r.from.raw.time + '〜' + r.to.raw.time + '）'; }).join('、') + (runs.length > 5 ? ' ほか' : '');
        const a = decidedAlert(log, '送ったナンバーが途中で変わっています（運用場所を変えていないか確かめてください）：' + list, '送ったナンバーが途中で変わっています：' + list);
        add(a.level, a.message);
      }
    }
    if (log.partialChecklog) {
      const pc = log.partialChecklog;
      add(pc.evidence ? '情報' : '要確認', pc.where.join('・') + 'の「チェックログ」は、参加種目外のバンド（' + pc.bands.join('・') + '、' + pc.count +
        '交信）の交信のことと判断しました。種目 ' + log.categoryCode + ' として順位に入れ、' + pc.bands.join('・') + 'の交信は照合だけに使います' +
        (pc.evidence ? '（根拠：' + pc.evidence + '）' : '（根拠がはっきりしないので確かめてください。ログ全体をチェックログにする場合は、局の一覧の「種目の変更」に CHECKLOG を入れます）'));
    }
    if (log.checklogDoubt) {
      add('要確認', '申告総得点がありますが、' + log.checklogBy.join('・') + 'に「チェックログ」とあるため、ログ全体をチェックログとして扱っています。' +
        '参加として扱う場合は、局の一覧の「種目の変更」に種目コードを入れてください');
    }
    if (log.checklogBy) {
      add('情報', (log.declaredCategory && log.declaredCategory !== 'CHECKLOG' ? '種目 ' + log.declaredCategory + ' の申告ですが、' : '') +
        log.checklogBy.join('・') + 'に「チェックログ」とあるため、チェックログとして扱っています（照合には使い、順位には入れません）');
    }
    if (!contestNameMatches(s.CONTESTNAME, cfg)) {
      add('注意', 'コンテスト名「' + (s.CONTESTNAME || '') + '」が、このコンテストと違う可能性があります');
    }
    if (!log.category && !log.isChecklog && log.sharedCode) {
      add('要確認', '種目コード「' + log.categoryCode + '」は管内局の種目と管外局の種目の両方にあります。送ったナンバーから管内局か管外局か決まらないので、' +
        '局の一覧の「局区分（管内局／管外局）」で選んでください（選んだ局区分の種目になります）');
    } else if (!log.category && !log.isChecklog) add('要確認', '参加種目コード「' + log.categoryCode + '」が種目表にありません');
    // SWL（No.218）：呼出符号の欄は SWL番号・呼出符号・氏名のどれでもよい。管内・管外は種目の局区分（局の一覧の「局区分」で直す）なので、住所・エリアは確かめない
    if (!log.call.valid && !log.isSwl && !isForeignEntrant(log, cfg)) add('要確認', '呼出符号「' + log.call.full + '」の形式が正しくありません');
    if (!log.isSwl) callsignKindAlerts(log, cfg).forEach(function (a) { add(a.level, a.message); });
    const ap = log.addressPref;
    const byAddress = cfg.homeStationBy !== 'operation' && cfg.homeStationBy !== 'shape' && !log.isSwl; // 「管内に住所があり、管内で運用した局」（JA0 VHF）なら住所・エリアも確かめる（No.154）。送るナンバーの形で決めるとき（ふるさと）は確かめない（No.259）
    if (log.exception) {
      add('情報', '局の一覧の「局区分」により' + log.exception.cls + 'として扱っています' + (log.exception.memo ? '（' + log.exception.memo + '）' : ''));
    } else if (log.cls === '管内局' && byAddress) {
      if (!settingsIsHomeArea(cfg, log.call.area)) {
        add('要確認', cfg.homeArea + 'エリア以外の呼出符号で、管内局の種目です。JARLへの照会結果を、局の一覧の「局区分（管内局／管外局）」で選んでください');
      } else if (ap.home === false) {
        add('要確認', '住所欄が' + cfg.homeName + 'の外（' + (ap.pref ? PREF_TABLE[ap.pref] : ap.how + 'で判定') + '）です。管内局かどうかJARLへの照会が必要です（照会の結果は、局の一覧の「局区分（管内局／管外局）」で選んでください）');
      }
      const prev = ctx.previous[log.call.base];
      if (prev && log.alerts.some(function (a) { return a.level === '要確認' && /JARLへの照会/.test(a.message); })) {
        add('参考', '前年の確認結果では' + prev.cls + 'でした' + (prev.memo ? '（' + prev.memo + '）' : '') + '。今年の照会結果を、局の一覧の「局区分（管内局／管外局）」で選んでください');
      }
    } else if (log.cls === '管外局' && byAddress && settingsIsHomeArea(cfg, log.call.area) && ap.home === true) {
      add('参考', '住所欄が' + cfg.homeName + 'の' + cfg.homeArea + 'エリア局が、管外局の種目で提出しています');
    }
    if (ap.home === null && byAddress) add('注意', '住所欄から都府県を判定できません');
    if (log.cls === '管内局' && log.situation === '管外から') {
      add('要確認', '管内局の種目ですが、送信ナンバーが' + cfg.homeName + 'の外のものです');
    }
    if (log.category && log.category.pref && log.sentPref && log.category.pref !== log.sentPref && cfg.homePrefs.indexOf(log.sentPref) >= 0) {
      add('要確認', '種目は' + PREF_TABLE[log.category.pref] + '内局ですが、送信ナンバーは' + PREF_TABLE[log.sentPref] + 'のものです');
    }
    (log.divisions || []).forEach(function (d) {
      // 対象外（チェックログ・社団局）は、もともと参加できない部門なので「要確認」にせず、理由だけ「情報」に出す
      if (!d.eligible) add('情報', d.name + 'の申告がありますが、' + d.note + '（順位には入れません）');
      else if (d.qsos === 0) add('注意', d.name + 'の申告がありますが、有効な電信の交信がありません');
      else if (!d.declared) add('情報', d.name + 'の申告はありませんが、電信の交信があるため' + d.name + 'として集計しています');
    });
    (log.entryDivisions || []).forEach(function (d) {
      if (!d.eligible) add(d.birthOut ? '要確認' : '情報', d.name + 'の申告がありますが、' + d.note + (d.birthOut ? '' : '（順位には入れません）'));
      else if (d.birthProblem) add('要確認', d.name + 'の申告があります。' + d.birthProblem + '（順位には入れています。対象外にする場合は意見欄の扱いを委員会で決めてください）');
      else add('情報', d.name + 'として集計しています（' + (d.birthDate ? '生年月日 ' + d.birthDate + '、' : '意見欄の申告による、') + d.prefName + '）');
    });
    if (log.club) {
      const c = log.club;
      if (c.problem) add('要確認', c.problem);
      else if (!c.counted) add('情報', '登録クラブ番号 ' + (c.no || c.raw) + ' の記入がありますが、' + c.note + '（クラブ対抗には入れません）');
    }
    // AJD（No.236）：完成時刻と、申告の完成時刻（得点欄）との違い
    if (log.isAjd && log.ajd) {
      const aj = log.ajd;
      if (aj.complete) add('情報', 'AJD の完成時刻は ' + aj.time + ' です（' + aj.areas.map(function (x) { return x.area + 'エリア ' + x.time + ' ' + x.call; }).join('、') + '）');
      else add('情報', 'AJD は' + ajdIncompleteText(log) + 'です。順位は付けません（チェックログにはしません）');
      const decl = String(log.parsed.summary.TOTALSCORE || '').trim();
      if (decl && (log.declaredAjdTime || decl) !== (aj.complete ? aj.time : '')) {
        add('情報', '申告の完成時刻（得点欄）' + decl + ' → 審査後 ' + (aj.complete ? aj.time : ajdIncompleteText(log)));
      }
    }
    if (!log.isAjd && log.declaredTotal != null && log.declaredTotal !== log.post.total) {
      add('情報', '申告総得点 ' + log.declaredTotal + ' 点 → 審査後 ' + log.post.total + ' 点（無得点の交信 ' + log.invalidCount + ' 件）');
    }
  });
  // 種類の違うナンバー（受け取った側の誤りと分かったものは、受け取った側の交信を無効にするだけで、ここには出さない）
  const kindAlerts = ctx.kindAlerts || { sender: {} };
  // 登録クラブ一覧を取り込んでいないとき
  if (cfg.clubCompetition && !ctx.clubs && logs.some(function (l) { return l.club; })) {
    global.push({ level: '注意', message: '「登録クラブ一覧」が取り込まれていないので、クラブ対抗にクラブ名が出ません（メニューの「登録クラブ一覧を取り込む」を実行してください）' });
  }
  // 生年月日の区切りの日が、開催年に合っているか（前年の設定のままになっていないか）
  (cfg.entryDivisions || []).forEach(function (dv) {
    if (!dv.needBirthDate) return; // 生年月日を確かめないときは、区切りの日も見ない
    const limit = dv.bornOnOrAfter ? parseDateText(dv.bornOnOrAfter) : null;
    const y = /^(\d{4})/.exec(String((cfg.periods[0] || {}).start || ''));
    if (dv.bornOnOrAfter && !limit) global.push({ level: '要確認', message: '「基本設定」の' + dv.name + 'の生年月日の区切り「' + dv.bornOnOrAfter + '」が日付として読めません（例：2008-04-02）' });
    else if (limit && y && +limit.substring(0, 4) !== +y[1] - 18) {
      global.push({ level: '注意', message: dv.name + 'の生年月日の区切りが ' + limit + ' になっています。開催年（' + y[1] + '年）の規約の日付か確かめてください（前年の設定のままではありませんか）' });
    }
  });
  // 区や中核市の局が都府県のナンバーを送った交信（大都市。「数字でないナンバーを要確認にする」が「する」のコンテストだけ。No.319）：
  // 同じ局（呼出符号）から、ほかの局は区・市のナンバーを受けているのに、都府県のナンバーを受けた交信があれば「要確認」に出す。交信の扱いは変えない
  if (cfg.nonNumericReview) {
    const heard = {};
    logs.forEach(function (l) {
      if (l.isSwl || l.isChecklog) return;
      l.qsos.forEach(function (q) {
        if (q.code === 'B' || q.code === 'D' || !q.rcvd.kind) return;
        const h = heard[q.call.full] = heard[q.call.full] || { city: [], pref: [] };
        if (q.rcvd.kind === '区' || q.rcvd.kind === '市') { if (h.city.indexOf(q.rcvd.base || q.rcvd.no) < 0) h.city.push(q.rcvd.base || q.rcvd.no); }
        else if (q.rcvd.kind === '都府県支庁') h.pref.push({ log: l, q: q });
      });
    });
    Object.keys(heard).sort().forEach(function (call) {
      const h = heard[call];
      if (!h.city.length || !h.pref.length) return;
      const nos = h.pref.map(function (x) { return x.q.rcvd.base || x.q.rcvd.no; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
      const msg = call + ' から都府県のナンバー「' + nos.join('」「') + '」を受けた交信があります（' +
        h.pref.map(function (x) { return x.log.call.full + '：' + x.q.raw.date + ' ' + x.q.raw.time + ' ' + x.q.bandName; }).join('、') +
        '）。ほかの局はこの局から区・市のナンバー（' + h.city.slice(0, 3).join('・') + (h.city.length > 3 ? ' など' : '') +
        '）を受けています。区や中核市の局が都府県のナンバーを送った交信の扱いは、主催者が決めてください';
      global.push({ level: '要確認', message: msg });
      const told = [];
      h.pref.forEach(function (x) { if (told.indexOf(x.log) < 0) { told.push(x.log); x.log.alerts.push({ level: '要確認', message: msg }); } });
      logs.forEach(function (l) { if (l.call.full === call && told.indexOf(l) < 0) l.alerts.push({ level: '要確認', message: msg }); });
    });
  }
  Object.keys(kindAlerts.sender).forEach(function (call) {
    const msg = call + ' が、送るべき種類と違うナンバーを送っています（' + kindAlerts.sender[call].join('、') +
      '。この局のログでも、そのナンバーを送っています）。この局の扱いは委員会で判断してください';
    global.push({ level: '要確認', message: msg });
    logs.forEach(function (l) { if (l.call.full === call) l.alerts.push({ level: '要確認', message: msg }); });
  });
  return global;
}

/**
 * 管内が北海道の振興局のとき（isHomeNumber。03_master.js）、マルチ一覧の道内の市郡区は「管内の市郡区」として使う。
 * 全道の市郡区が入ったマルチ一覧（JARL の一覧の取り込みなど）だと、道内の局がみな管内局になるので、多ければ「要確認」に出す（No.195）。
 * 北海道の市郡区は区・市・郡あわせて 110 ほど。振興局2つ分なら多くても 50 ほど
 */
function hokkaidoMasterAlerts(master, cfg) {
  if (!master || !master.map || !homeHasHokkaidoAreas(cfg)) return [];
  const n = Object.keys(master.map).filter(function (no) { const k = numberKind(no); return k && k !== '都府県支庁' && numberPref(no) === '01'; }).length;
  if (n < 60) return [];
  return [{ level: '要確認', message: '管内が北海道の振興局（' + cfg.homePrefs.map(prefDisplayName).join('・') + '）ですが、マルチ一覧に北海道の市郡区が ' + n +
    ' 件あります。道内の市郡区はマルチ一覧にあれば管内として審査するので、管内の振興局の市郡区だけのマルチ一覧（zLog の DAT）を取り込んでください' }];
}

// ------------------------------------------------------------------ マルチ一覧・登録クラブ一覧を取り込んだ日
/**
 * マルチ一覧・登録クラブ一覧を取り込んだ日が、開催の年より前なら、全体の「注意」を出す（シートの整理 E。市町村の合併・クラブの増減の見落としを防ぐ）。
 *   dates：{シートの名前: 取り込んだ日（'YYYY-MM-DD' など）}（options.importDates）。開催の年は開催期間の最初の開始日時の年
 */
function importDateAlerts(dates, cfg) {
  const y = /^(\d{4})/.exec(String(((cfg && cfg.periods) || [])[0] ? cfg.periods[0].start : ''));
  if (!y) return [];
  return Object.keys(dates || {}).map(function (name) {
    const d = parseDateText(dates[name]);
    if (!d || +d.substring(0, 4) >= +y[1]) return null;
    const p = d.split('-');
    return { level: '注意', message: name + 'は ' + p[0] + '年' + (+p[1]) + '月' + (+p[2]) + '日に取り込んだものです。新しくしなくてよいか確かめてください' +
      '（取り込み直すと、この注意は出なくなります）' };
  }).filter(function (a) { return a; });
}

// ------------------------------------------------------------------ 開催期間の設定まちがいの見張り
const PERIOD_ALERT_RATIO = 0.9;    // 開催期間の外の交信がこの割合以上なら知らせる
const PERIOD_ALERT_MIN_QSOS = 20;  // 全体の見張りは、交信がこの件数以上あるときだけ

/**
 * 「開催期間」シートの入力まちがい・書き換え忘れに気づけるようにする。
 * 全部のログの交信の9割以上が開催期間の外なら、全体の「要確認」を返す（戻り値）。
 * それが出ないときは、交信の9割以上が開催期間の外のログに「注意」を付ける。
 * 交信の日時が読み取れないものは数えない（日時の読み取りの不備として、別に出る）。チェックログも数える
 */
function periodAlerts(logs, ctx) {
  const stats = logs.map(function (log) {
    const st = { log: log, total: 0, out: 0, dates: {} };
    log.qsos.forEach(function (q) {
      if (q.minutes == null) return;
      st.total++;
      if (inPeriod(q.minutes, ctx)) return;
      st.out++;
      st.dates[q.raw.date] = (st.dates[q.raw.date] || 0) + 1;
    });
    return st;
  }).filter(function (st) { return st.total > 0; });
  const topDates = function (list) {
    const count = {};
    list.forEach(function (st) { Object.keys(st.dates).forEach(function (d) { count[d] = (count[d] || 0) + st.dates[d]; }); });
    return Object.keys(count).sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); }).slice(0, 3).join('、');
  };
  const pct = function (out, total) { return Math.floor(out * 100 / total) + '%'; };
  const comma = function (n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ','); };
  const total = stats.reduce(function (n, st) { return n + st.total; }, 0);
  const out = stats.reduce(function (n, st) { return n + st.out; }, 0);
  if (total >= PERIOD_ALERT_MIN_QSOS && out >= total * PERIOD_ALERT_RATIO) {
    const periods = ctx.config.periods.map(function (p) { return p.start + '〜' + p.end; }).join('、');
    return [{ level: '要確認', message: '開催期間の外の交信が全体の ' + pct(out, total) + '（' + comma(total) + '件中 ' + comma(out) + '件）あります。' +
      '「基本設定」の「開催期間1〜」を確かめてください（設定：' + periods + '。ログの交信日で多いもの：' + topDates(stats) + '）' }];
  }
  stats.forEach(function (st) {
    if (st.out < st.total * PERIOD_ALERT_RATIO) return;
    st.log.alerts.push({ level: '注意', message: '交信の ' + pct(st.out, st.total) + ' が開催期間の外です。' +
      '別の年や別のコンテストのログではありませんか（ログの交信日：' + topDates([st]) + '）' });
  });
  return [];
}

// ------------------------------------------------------------------ 順位
/** 別枠部門の順位のまとまり。[{key, cls, pref}] */
function divisionGroups(dv, cfg) {
  const t = settingsThirdCls(cfg); // 3つ目の局区分（三重の県人局）のまとまりも作る（No.269）
  const third = t ? [{ key: dv.name + '（' + t + '）', cls: t }] : [];
  if (dv.rankBy === '局区分') return [{ key: dv.name + '（管内局）', cls: '管内局' }, { key: dv.name + '（管外局）', cls: '管外局' }].concat(third);
  if (dv.rankBy === '都府県と管外') {
    return cfg.homePrefs.map(function (p) { return { key: dv.name + '（' + prefDisplayName(p) + '）', cls: '管内局', pref: p }; })
      .concat([{ key: dv.name + '（管外局）', cls: '管外局' }]).concat(third);
  }
  return [{ key: dv.name }];
}

/**
 * エリア別・都府県別1位の候補の局（F3。No.225）。g は種目の局、rows はその種目の順位（rankLogs の out）。
 *   aw.firstWithinPercent：種目の中で上位この%以内の局だけ（順位×100 ≦ 参加局数×%。0 なら条件なし。XPO の30%）
 *   aw.firstExcludeAwarded：種目の「表彰の基準」で表彰される局を除く（XPO）
 */
function firstCandidates(g, rows, aw) {
  const pct = +aw.firstWithinPercent || 0, excl = !!aw.firstExcludeAwarded;
  if (!pct && !excl) return g;
  const n = rows.length;
  const places = excl ? awardPlaces(n, parseAwardRule(aw.rule, aw.rounding)) : 0;
  const rankOf = {};
  rows.forEach(function (r) { rankOf[r.log.key + '|' + (r.log.entryNo || 0)] = r.rank; });
  return g.filter(function (l) {
    const rank = rankOf[l.key + '|' + (l.entryNo || 0)];
    if (rank == null) return false;
    if (pct && rank * 100 > n * pct) return false;
    if (excl && places > 0 && rank <= places) return false;
    return l.post && l.post.total > 0;
  });
}

/** エリア別・都府県別の表の名前に付ける条件の文（F3）。条件がなければ '' */
function firstConditionText(aw) {
  const t = [];
  if (+aw.firstWithinPercent) t.push('上位' + (+aw.firstWithinPercent) + '%以内');
  if (aw.firstExcludeAwarded) t.push('種目の入賞局を除く');
  return t.length ? '（' + t.join('・') + '）' : '';
}

/** 局のエリア（送信ナンバーの都府県から。分からなければ呼出符号の運用エリア。それも分からなければ '?'） */
function stationArea(log) {
  const p = log.sentPref;
  if (p) for (const a of Object.keys(AREA_PREFS)) if (AREA_PREFS[a].indexOf(p) >= 0) return a;
  return log.call.opArea || '?';
}
function areaOrder(a) { return a === '?' ? 99 : (a === '0' ? 10 : +a); }

/**
 * 「表彰の基準」（規約のファイルの「規約_部門と表彰」の表彰の行）の文を読む。書き方は2つ
 *   段階：「5局まで1位、10局まで2位、それ以上3位」「3位まで」
 *   割合：「参加10局につき1局、最大6位」（新潟・ギガヘルツ。最大はなくてもよい。端数は rounding。申し送り No.139）
 * 空なら表彰の印を付けない（エラーにもしない。ギガヘルツは委員会が決める）。
 * 戻り値: {steps:[{upTo(局数。null＝それ以上), places}], per:{stations, places, max}|null, rounding, error}
 *   rounding：端数（'floor' 切り捨て・'ceil' 切り上げ・'round' 四捨五入。なければ 'ceil'）
 */
function parseAwardRule(text, rounding) {
  const s = toHankaku(text || '').replace(/\s+/g, '');
  const out = { steps: [], per: null, rounding: rounding || 'ceil', error: '' };
  if (!s) return out;
  const where = '規約のファイルの「規約_部門と表彰」の「表彰の基準」';
  let bad = '', max = null;
  s.split(/[、,;；／\/。]/).filter(String).forEach(function (part) {
    let m = /^参加(\d+)局(?:に|ごとに)?(?:つき)?(\d+)局(?:\(.*\))?$/.exec(part);
    if (m && +m[1] > 0) { out.per = { stations: +m[1], places: +m[2], max: null }; return; }
    m = /^(?:最大|最高|上限)(\d+)位(?:まで)?$/.exec(part);
    if (m) { max = +m[1]; return; }
    m = /^(\d+)局(?:まで|以下)(?:は)?(\d+)位(?:まで)?$/.exec(part);
    if (m) { out.steps.push({ upTo: +m[1], places: +m[2] }); return; }
    m = /^(?:それ以上|以上|それより多い|その他|ほか|\d+局以上)(?:は)?(\d+)位(?:まで)?$/.exec(part) || /^(\d+)位まで$/.exec(part);
    if (m) { out.steps.push({ upTo: null, places: +m[1] }); return; }
    bad = bad || part;
  });
  if (out.per) out.per.max = max;
  if (bad || (!out.steps.length && !out.per) || (out.per && out.steps.length) || (max != null && !out.per)) {
    return { steps: [], per: null, rounding: out.rounding, error: where + 'の「' + (bad || s) + '」が読めません（例：5局まで1位、10局まで2位、それ以上3位／参加10局につき1局、最大6位）。表彰の色は付けていません' };
  }
  out.steps.sort(function (a, b) { return (a.upTo == null ? 1e9 : a.upTo) - (b.upTo == null ? 1e9 : b.upTo); });
  return out;
}

/** 参加局数 n のとき、何位まで表彰するか。rule は parseAwardRule の戻り値（前の形の steps の配列でもよい） */
function awardPlaces(n, rule) {
  const r = Array.isArray(rule) ? { steps: rule, per: null } : rule;
  if (!n) return 0;
  if (r.per) {
    const x = n * r.per.places / r.per.stations;
    const k = r.rounding === 'floor' ? Math.floor(x) : r.rounding === 'round' ? Math.round(x) : Math.ceil(x);
    return r.per.max != null ? Math.min(k, r.per.max) : k;
  }
  const steps = r.steps || [];
  if (!steps.length) return 0;
  for (let i = 0; i < steps.length; i++) if (steps[i].upTo == null || n <= steps[i].upTo) return steps[i].places;
  return steps[steps.length - 1].places; // 「それ以上」がないときは、最後の段の順位
}

/**
 * 順位に表彰の印を付ける（r.award = true）。順位が同じなら、どちらも表彰する。
 *   awardKind 'rank'  … 「表彰の基準」の順位まで（参加局数は、その順位に入った局・クラブの数）
 *   awardKind 'first' … 1位だけ（局長賞・エリア別1位）
 *   awardKind 'all'   … 載っている局の全部（特別賞。委員が局の一覧に書いた局。No.139）
 * 戻り値: {groups: {順位のまとまりの名前: {count, places, kind}}, error}
 */
function markAwards(rankings, clubRankings, cfg) {
  const rule = parseAwardRule((cfg.awards || {}).rule, (cfg.awards || {}).rounding);
  const groups = {};
  const mark = function (list, keyOf, kindOf, countOf) {
    list.forEach(function (r) {
      const k = keyOf(r);
      if (!groups[k]) {
        const kind = kindOf(r), n = countOf(r);
        groups[k] = { count: n, kind: kind, places: kind === 'none' ? 0 : kind === 'first' ? (n ? 1 : 0) : kind === 'all' ? n : awardPlaces(n, rule) }; // 'none'：順位を付けない（L1）
      }
      r.award = !r.unranked && groups[k].places > 0 && r.rank <= groups[k].places; // 順位を付けないコンテストの行（L1）は表彰の色を付けない
    });
  };
  mark(rankings, function (r) { return r.category; }, function (r) { return r.awardKind; }, function (r) { return r.count; });
  const clubCount = {};
  (clubRankings || []).forEach(function (c) { clubCount[c.groupName] = (clubCount[c.groupName] || 0) + 1; });
  mark(clubRankings || [], function (c) { return c.groupName; }, function () { return 'rank'; }, function (c) { return clubCount[c.groupName]; });
  return { groups: groups, error: rule.error };
}

/** 特別賞の名前（局の一覧に書かれた順。同じ名前は1つ） */
function specialAwardNames(logs) {
  const out = [];
  logs.forEach(function (l) { (l.specialAwards || []).forEach(function (n) { if (out.indexOf(n) < 0) out.push(n); }); });
  return out;
}

/**
 * 種目の順位の表のまとまりの名前（rankings の category）。ふつうは種目コード。管内局と管外局で同じコードの種目（No.205）は
 * 「XM（管内局）」「XM（管外局）」のように局区分を付けて分ける（審査結果の表 buildRankingTable も使う）
 */
function categoryRankKey(c, cfg) {
  return categoryCodeIsShared(cfg, c.code) && !categoryRankMixed(cfg) ? c.code + '（' + c.cls + '）' : c.code;
}

/**
 * 管内局と管外局で同じコードの種目を、分けずに1つの順位にするか。「管内局の決め方」が「送るナンバーの形」のコンテスト
 * （ふるさと：町村の局とほかの局をまぜて順位を付ける。No.259）。局区分はマルチと点を決めるためだけに使う
 */
function categoryRankMixed(cfg) {
  return cfg.homeStationBy === 'shape';
}

/** 順位の表の種目の名前。まぜる種目（categoryRankMixed）は、名前の後ろの「（町村の局）」などを外す（No.259） */
function categoryRankName(c, cfg) {
  return categoryCodeIsShared(cfg, c.code) && categoryRankMixed(cfg) ? c.name.replace(/（[^（）]*）$/, '') : c.name;
}

function rankLogs(logs, ctx) {
  const out = [];
  // 総得点の高い順。同点は「同点のとき」（cfg.tieBreak）で決める。決め方の時刻まで同じなら同順位
  //   'earlierLastQso'（初めの値）：最終交信時刻の早い局が上位
  //   'earlierFirstQso'：最初の有効な交信の時刻が早い局が上位。同じなら最終交信時刻の遅い局が上位（オール熊本。申し送り No.195）
  //   'sameRank'：総得点が同じ局は同じ順位（並びは呼出符号の順。申し送り No.139）
  // 'sameRank' でないのに、決め方の時刻まで同じで同じ順位になった局は「要確認」に出す（委員が決める。オール岡山の「出力の小さい局」など。No.195）
  // opt.award：表彰の付け方。'rank'＝「表彰の基準」の順位まで、'first'＝1位だけ。opt.parent：表を並べるときに続ける種目
  const tb = ctx.config.tieBreak, sameRank = tb === 'sameRank';
  const tieCmp = function (sa, sb) {
    if (sameRank) return 0;
    if (tb === 'earlierFirstQso') return ((sa.first || 0) - (sb.first || 0)) || ((sb.last || 0) - (sa.last || 0));
    return (sa.last || 0) - (sb.last || 0);
  };
  const tieWarned = {};
  const assign = function (list, key, name, statsOf, opt) {
    opt = opt || {};
    list.sort(function (a, b) {
      const sa = statsOf(a), sb = statsOf(b);
      return sb.total - sa.total || tieCmp(sa, sb) || (sameRank ? a.call.full.localeCompare(b.call.full) : 0);
    });
    let prev = null, rank = 0;
    list.forEach(function (l, i) {
      const st = statsOf(l);
      if (!prev || prev.total !== st.total || tieCmp(prev, st) !== 0) rank = i + 1;
      prev = st;
      if (opt.show && rank > opt.show) return;
      const tied = list.some(function (o) { return o !== l && statsOf(o).total === st.total; });
      if (!sameRank && !opt.special && st.total > 0) {
        const same = list.filter(function (o) { const so = statsOf(o); return o !== l && so.total === st.total && tieCmp(so, st) === 0; });
        const wk = key + '|' + l.key;
        if (same.length && !tieWarned[wk]) {
          tieWarned[wk] = true;
          l.alerts.push({ level: '要確認', message: name + 'で、' + same.map(function (o) { return o.call.full; }).join('・') + ' と総得点' +
            (tb === 'earlierFirstQso' ? '・最初と最後の交信の時刻' : '・最終交信時刻') + 'まで同じで、同じ順位（' + rank + '位）にしています。規約の決め方で順位を決めてください' });
        }
      }
      out.push({ category: key, categoryName: name, rank: rank, call: l.call.full, total: st.total, stats: st, tied: tied, log: l,
        awardKind: opt.award || 'rank', awardName: opt.awardName || '', parent: opt.parent || null, count: list.length, special: !!opt.special });
    });
  };
  const postStats = function (l) {
    // 電文の形（JA0-OSO）は、交信局数を「得点のある交信の数」にする（同じ局の2回目の0点の交信を入れない。No.352）
    return { qsos: l.post.scoredQsos != null ? l.post.scoredQsos : l.post.qsos, points: l.post.points, multi: l.post.multi, total: l.post.total, last: l.lastValidMinutes, first: l.firstValidMinutes };
  };
  /**
   * AJD 部門（No.236）の順位：完成した局だけを、完成時刻の早い順に。同じ時刻は同じ順位にして「要確認」。未完成の局は順位を付けない
   * （審査結果の表には、表の下に「未完成（○エリアがない）」として出す。30_lcr.js）。表彰の局数（count）は提出した局の全部（未完成も）
   */
  const rankAjd = function (g, key, name) {
    const done = g.filter(function (l) { return l.ajd && l.ajd.complete; }).sort(function (a, b) {
      return a.ajd.minutes - b.ajd.minutes || a.call.full.localeCompare(b.call.full);
    });
    let rank = 0;
    done.forEach(function (l, i) {
      if (i === 0 || done[i - 1].ajd.minutes !== l.ajd.minutes) rank = i + 1;
      const same = done.filter(function (o) { return o !== l && o.ajd.minutes === l.ajd.minutes; });
      if (same.length) {
        l.alerts.push({ level: '要確認', message: name + 'で、' + same.map(function (o) { return o.call.full; }).join('・') + ' と完成時刻（' + l.ajd.time +
          '）が同じで、同じ順位（' + rank + '位）にしています。規約の決め方で順位を決めてください' });
      }
      const st = postStats(l); st.ajdTime = l.ajd.time; st.ajdMinutes = l.ajd.minutes;
      out.push({ category: key, categoryName: name, rank: rank, call: l.call.full, total: st.total, stats: st, tied: same.length > 0, log: l,
        awardKind: 'rank', awardName: '', parent: null, count: g.length, special: false, ajd: true });
    });
  };
  // 順位を付けないコンテスト（QSO パーティー。settingsRanked。L1・L5。No.338）：種目ごとに参加局の一覧。順位・総得点・表彰はない。
  // 並びは「順位を付けないときの並べ方」（cfg.unrankedOrder）：'daysThenQsos'＝運用日数の多い順、同じなら交信局数の多い順、同じなら呼出符号の順。
  // ほかは呼出符号の順。行は rank: null・unranked: true・no（表の番号。1から）・prizes（当たった賞）。特別賞（局の一覧）は今までどおり
  if (!settingsRanked(ctx.config)) {
    const byDays = ctx.config.unrankedOrder === 'daysThenQsos';
    specialAwardNames(logs).forEach(function (name) {
      const g = logs.filter(function (l) { return l.specialAwards.indexOf(name) >= 0; });
      assign(g, name, name, function (l) { const st = postStats(l); st.categoryCode = l.categoryCode; return st; },
        { award: 'all', awardName: name, special: true });
    });
    const seen = {};
    ctx.config.categories.forEach(function (c) {
      const ck = categoryRankKey(c, ctx.config);
      if (seen[ck]) return;
      seen[ck] = true;
      const mixed = categoryCodeIsShared(ctx.config, c.code) && categoryRankMixed(ctx.config);
      const g = logs.filter(function (l) { return !l.isChecklog && !l.unranked && l.category && (mixed ? l.category.code === c.code : l.category === c); });
      g.sort(function (a, b) {
        return (byDays ? (b.post.opDays || 0) - (a.post.opDays || 0) || (b.post.qsoCount || 0) - (a.post.qsoCount || 0) : 0) || a.call.full.localeCompare(b.call.full);
      });
      g.forEach(function (l, i) {
        const st = postStats(l); st.qsoCount = l.post.qsoCount || 0; st.opDays = l.post.opDays || 0;
        out.push({ category: ck, categoryName: categoryRankName(c, ctx.config), rank: null, no: i + 1, call: l.call.full, total: null, stats: st, tied: false, log: l,
          awardKind: 'none', awardName: '', parent: null, count: g.length, special: false, unranked: true, prizes: l.prizes || [] });
      });
    });
    return out;
  }
  const aw = ctx.config.awards || {};
  // 両県を通じて最高得点の個人局（局長賞）。種目をまたいで、審査後総得点の順
  if (aw.top) {
    const t = aw.top;
    const g = logs.filter(function (l) { return !l.isChecklog && !l.unranked && !l.isSwl && !l.isAjd && l.category && (!t.cls || l.cls === t.cls) && (!t.op || l.category.op === t.op); }); // SWL・AJD は入れない（No.218・No.236）
    assign(g, t.name, t.name, function (l) { const st = postStats(l); st.categoryCode = l.categoryCode; return st; },
      { award: 'first', awardName: t.name, show: t.show || 0 });
  }
  // 特別賞（局の一覧の「特別賞」。委員が書いた局の全部。チェックログの局にも付ける。賞の名前ごとの表。並びは審査後総得点の順。No.139）
  specialAwardNames(logs).forEach(function (name) {
    const g = logs.filter(function (l) { return l.specialAwards.indexOf(name) >= 0; });
    assign(g, name, name, function (l) { const st = postStats(l); st.categoryCode = l.categoryCode; return st; },
      { award: 'all', awardName: name, special: true });
  });
  const mixedDone = {};
  ctx.config.categories.forEach(function (c) {
    // 管内局と管外局で同じコードの種目もあるので、種目そのもので比べる（No.205）。まぜて1つの順位にするコンテスト（ふるさと）はコードで比べる（No.259）
    const mixed = categoryCodeIsShared(ctx.config, c.code) && categoryRankMixed(ctx.config);
    if (mixed && mixedDone[c.code]) return;
    if (mixed) mixedDone[c.code] = true;
    const g = logs.filter(function (l) { return !l.isChecklog && !l.unranked && l.category && (mixed ? l.category.code === c.code : l.category === c); }); // 参加の条件を満たさない局（H7）は入れない
    const ck = categoryRankKey(c, ctx.config);
    const cname = categoryRankName(c, ctx.config);
    if (categoryIsAjd(c)) { rankAjd(g, ck, cname); return; } // AJD は完成時刻の順。エリア別・都府県別にしない（No.236）
    assign(g, ck, cname, postStats);
    if (categoryIsSwl(c)) return; // SWL の種目はエリア別・都府県別にしない（No.218）
    // エリア別1位（「エリア別1位も表彰する局区分」。'all'＝全部の種目。全国型の XPO・愛・地球博。F3。No.225）
    const areaFirst = aw.areaFirstCls && (aw.areaFirstCls === 'all' || c.cls === aw.areaFirstCls);
    // 都府県別1位（「都府県別1位を表彰する都府県」。愛・地球博の東海4県。F3）：
    //   「都府県別1位を表彰する局区分」（prefFirstCls）があればその局区分の種目だけ（関西V・U・S は管内局は府県別1位、管外局はエリア別1位。No.246）。
    //   なければ今までどおり、エリア別1位の局区分が決まっていればその種目、なければ全部の種目
    const prefFirst = (aw.prefFirstPrefs || []).length && (aw.prefFirstCls ? c.cls === aw.prefFirstCls : (!aw.areaFirstCls || areaFirst));
    if (!areaFirst && !prefFirst) return;
    const cand = firstCandidates(g, out.filter(function (r) { return r.category === ck; }), aw);
    const note = firstConditionText(aw);
    if (areaFirst) {
      const byArea = {};
      cand.forEach(function (l) { const a = stationArea(l); (byArea[a] = byArea[a] || []).push(l); });
      Object.keys(byArea).sort(function (a, b) { return areaOrder(a) - areaOrder(b); }).forEach(function (a) {
        const key = ck + '（' + (a === '?' ? 'エリア不明' : a + 'エリア') + '）';
        assign(byArea[a], key, cname + '　エリア別' + note, postStats, { award: 'first', awardName: 'エリア別1位', parent: ck });
      });
    }
    if (prefFirst) {
      aw.prefFirstPrefs.forEach(function (p) {
        const list = cand.filter(function (l) { return l.sentPref === p; });
        if (!list.length) return;
        assign(list, ck + '（' + prefDisplayName(p) + '）', cname + '　都府県別' + note, postStats, { award: 'first', awardName: '都府県別1位', parent: ck });
      });
    }
  });
  // 別枠部門（全体、局区分ごと、または都府県と管外）
  (ctx.config.divisions || []).forEach(function (dv) {
    const prefOf = function (l) { return (l.category && l.category.pref) || l.sentPref || null; };
    const groups = divisionGroups(dv, ctx.config);
    const third = settingsThirdCls(ctx.config) || '(なし)';
    const of = function (l) { return (l.divisions || []).filter(function (x) { return x.name === dv.name; })[0]; };
    const el = logs.filter(function (l) { const d = of(l); return d && d.eligible; });
    if (dv.rankBy === '都府県と管外') {
      // 管内局なのに県が分からない局（種目表にない種目など）
      el.forEach(function (l) {
        if (l.cls !== '管外局' && l.cls !== third && ctx.config.homePrefs.indexOf(prefOf(l)) < 0 && !groups.some(function (g) { return g.pref === '?'; })) {
          groups.push({ key: dv.name + '（県不明）', cls: '管内局', pref: '?' });
        }
      });
    }
    groups.forEach(function (g) {
      const list = el.filter(function (l) {
        // 管外局・3つ目の局区分のまとまりはその局区分の局だけ、管内局のまとまりはそれ以外の局（No.269）
        if (g.cls && (g.cls === '管外局' || g.cls === third ? l.cls !== g.cls : (l.cls === '管外局' || l.cls === third))) return false;
        if (g.pref === '?') return ctx.config.homePrefs.indexOf(prefOf(l)) < 0;
        return !g.pref || prefOf(l) === g.pref;
      });
      assign(list, g.key, g.key, function (l) {
        const d = of(l);
        return { qsos: d.qsos, logQsos: d.logQsos, points: d.points, multi: d.multi, total: d.total, last: d.lastMinutes, first: d.firstMinutes, division: true };
      });
    });
  });
  // 申告で入る部門（都府県ごと、または全体）。得点は本来の種目の審査後総得点
  (ctx.config.entryDivisions || []).forEach(function (dv) {
    const of = function (l) { return (l.entryDivisions || []).filter(function (x) { return x.name === dv.name; })[0]; };
    const el = logs.filter(function (l) { const d = of(l); return d && d.eligible; });
    const groups = [];
    if (dv.rankBy === '都府県') {
      ctx.config.homePrefs.forEach(function (p) { groups.push({ key: p, name: dv.name + '（' + prefDisplayName(p) + '）' }); });
      el.forEach(function (l) { const p = of(l).pref; if (!groups.some(function (g) { return g.key === p; })) groups.push({ key: p, name: dv.name + '（' + (PREF_TABLE[p] || '県不明') + '）' }); });
    } else groups.push({ key: null, name: dv.name });
    groups.forEach(function (g) {
      const list = el.filter(function (l) { return dv.rankBy !== '都府県' || of(l).pref === g.key; });
      assign(list, g.name, g.name, function (l) {
        const d = of(l);
        return { qsos: d.qsos, points: d.points, multi: d.multi, total: d.total, last: d.lastMinutes, first: d.firstMinutes, entry: true, categoryCode: l.categoryCode };
      });
    });
  });
  return out;
}

// ===== 30_lcr.js =====
/**
 * LCR（ログチェックレポート）の文面を作る。構成はJARLコンテストのLCRに合わせている。
 */
function padLeft(v, n) { v = String(v); while (v.length < n) v = ' ' + v; return v; }
function padRight(v, n) { v = String(v); while (strWidth(v) < n) v = v + ' '; return v; }
/** 全角を2文字分として数える */
function strWidth(s) { let w = 0; for (const ch of String(s)) w += /[ -~]/.test(ch) ? 1 : 2; return w; }

/** '2023-05-13 21:00' → '2023/5/13 21:00'（JARLのLCRと同じ書き方） */
function lcrDate(s) {
  const m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})\s+(\d{1,2}:\d{2})/.exec(String(s).trim());
  return m ? m[1] + '/' + (+m[2]) + '/' + (+m[3]) + ' ' + m[4] : String(s);
}

/**
 * 開催期間の文：「2026/5/17 13:00～2026/5/17 16:00」。2つ以上は「、」でつなぐ。
 * 終了の分の交信が時間外（cfg.endExclusive。「時報まで」）なら、終わりの時刻に「（時報まで）」を付ける（新潟・ギガヘルツの決まったことの 9.）
 */
function lcrPeriodText(periods, endExclusive) {
  return (periods || []).map(function (p) { return lcrDate(p.start) + '～' + lcrDate(p.end) + (endExclusive ? '（時報まで）' : ''); }).join('、');
}

/** その開催部門の開催期間（cfg.sections）。開催部門がない・見つからなければ、コンテスト全体の開催期間（cfg.periods） */
function lcrSectionPeriods(cfg, section) {
  const s = section ? (cfg.sections || []).filter(function (x) { return x.name === section; })[0] : null;
  return s && s.periods && s.periods.length ? s.periods : cfg.periods;
}

/**
 * コンテストの表示名。「第N回 」＋コンテスト名。開催年はLCRでは開催期間の日付で示す。
 * コンテスト名に開催期間と違う年（例：前年の設定の残り）が入っていたら、開催期間の年に直す。
 */
function contestTitle(cfg) {
  const num = String(cfg.contestNumber || '').trim().replace(/^第|回$/g, '');
  const y = /^(\d{4})/.exec(String((cfg.periods[0] || {}).start || ''));
  let name = String(cfg.contestName || '').trim();
  if (y) name = name.replace(/(19|20)\d{2}/, y[1]);
  return (num ? '第' + num + '回 ' : '') + name;
}

function buildLcr(log, result, opts) {
  opts = opts || {};
  const cfg = result.config, L = [];
  // LCR の見出しの「参加部門種目」の下に出す、種目を決めた理由（申し送り No.303）。委員会が局の一覧で変えたときだけ「委員会が変更しました」。
  // 審査が規約で読み替えたとき（開催部門の読み替え No.289・名前の欄 I4・種目表にないコード No.301・ハーフ I1・シングルバンド）は、その理由を書く。
  // 全角・空白の書き方の違いだけ（「Ｃ－７　電話」→「C-7 電話」。I5）なら何も出さない
  const categoryNotes = function () {
    const out = [];
    const decl = String(log.declaredCategory || '');
    if (log.overridden) {
      if (canonicalCategoryCode(cfg, decl) !== log.categoryCode) out.push('申告の種目 ' + decl + ' から委員会が変更しました');
      return out;
    }
    if (log.categoryResolution) out.push('種目コード ' + log.categoryResolution.original + ' を、交信の日付から' + log.categoryResolution.section + 'の種目として審査しました');
    if (log.categoryByName) out.push('種目コードの欄「' + decl + '」と種目名の欄から、種目を決めて審査しました');
    if (log.fallbackFrom) out.push('種目コード「' + log.fallbackFrom + '」は種目表にないので、規約により ' + (log.spanFrom || log.singleBandFrom || log.categoryCode) + ' として審査しました');
    if (log.spanFrom) out.push('種目 ' + log.spanFrom + ' は開催期間のどれか1つだけの種目ですが、2つ以上の開催期間に交信があるので、' + (log.singleBandFrom || log.categoryCode) + ' として審査しました');
    if (log.singleBandFrom) out.push('交信が1つのバンドだけなので、規約により種目を ' + log.singleBandFrom + ' から ' + log.categoryCode + ' に読み替えました');
    if (!out.length && log.categoryCode && canonicalCategoryCode(cfg, decl) !== log.categoryCode) out.push('申告の種目 ' + decl + ' を ' + log.categoryCode + ' として審査しました');
    return out;
  };

  // 開催部門のあるコンテスト（新潟）は、LCR を開催部門ごとに作る。見出しに開催部門名と、その開催部門の開催期間（申し送り No.147）
  const periodText = lcrPeriodText(lcrSectionPeriods(cfg, log.section), cfg.endExclusive) + '(JST)';
  L.push('<START-OF-REPORT>');
  L.push('********************** ログチェックレポート ********************');
  L.push('コンテスト: ' + contestTitle(cfg) + (log.section ? ' ' + log.section : '') + ' ' + periodText);
  L.push('コールサイン: ' + log.call.full + (log.callMark || '')); // 呼出符号の印（静岡の /QRP）を使うコンテストは印も付ける（申し送り No.255・No.257）
  L.push('参加部門種目: ' + log.categoryCode); // JARLのLCRと同じく種目コードだけ（申し送り No.12）
  if (log.partialChecklog) L.push('  ※' + log.partialChecklog.bands.join('・') + 'の交信は、チェックログ（参加種目外）として照合だけに使いました');
  if (log.checklogBy) L.push('  ※サマリーシートの' + log.checklogBy.join('・') + 'に「チェックログ」とあるため、チェックログとして扱いました');
  else categoryNotes().forEach(function (t) { L.push('  ※' + t); });
  // 参加の条件（栃木・上川宗谷・鶴見川・Awa9。H7。No.278・No.284）を満たさなかった局：チェックログにしたか、順位の対象外にしたか
  if (log.checklogByCondition || log.unranked) (log.entryConditionFailures || []).forEach(function (f) {
    L.push('  ※' + f.text + '。' + (f.fail === 'unranked' ? '順位の対象外としました（得点は出します）' : 'チェックログとして扱いました'));
  });
  L.push('');
  // 集計の表の列：[見出し, 幅]。数字も見出しも右の端をそろえる（全角は半角2文字分。申し送り No.127）
  // 「デジタルのモード」（岡山の RTTY など）があるコンテストだけ、電話の右に「デジタル」の列を足す。
  // デジタルの交信は電信・電話のどちらにも数えない。ないコンテストは今までどおり JARL と同じ形（申し送り No.206・No.208）
  const digital = (cfg.digitalModes || []).length > 0;
  const cols = [['バンド', 9], ['交信局数', 10], ['得点', 6], ['マルチ', 8], ['電信', 7], ['電話', 6]].concat(digital ? [['デジタル', 10]] : []);
  const padW = function (v, n) { v = String(v); while (strWidth(v) < n) v = ' ' + v; return v; };
  const tableRow = function (head, cells, widths) {
    return head + cells.map(function (c, i) { return padW(c, widths[i][1]); }).join('');
  };
  L.push('*********************** バンド毎の集計結果 *********************');
  L.push(tableRow('         ', cols.map(function (c) { return c[0]; }), cols));
  // 「審査後」の交信局数・電信・電話は、「審査前」と同じ（ログに書かれた交信の数。JARL本部のLCRと同じ）。審査で変わるのは得点・マルチ・総得点
  const counts = function (pre, post) { return [pre.qsos, post.points, post.multi, pre.cw, pre.phone].concat(digital ? [pre.digital || 0] : []); };
  log.bandRows.forEach(function (r) {
    L.push(tableRow('   審査前', [r.band].concat(counts(r.pre, r.pre)), cols));
    L.push(tableRow('   審査後', [r.band].concat(counts(r.pre, r.post)), cols));
  });
  L.push('');
  const decl = log.declaredTotal != null ? log.declaredTotal : log.pre.total; // 審査前の総得点は申告総得点
  L.push(tableRow('   審査前', ['合計'].concat(counts(log.pre, log.pre)), cols) + '   総得点 ' + decl);
  L.push(tableRow('   審査後', ['合計'].concat(counts(log.pre, log.post)), cols) + '   総得点 ' + log.post.total);
  // 総得点の内訳：第2のマルチを掛けたとき（ALL 滋賀の県外局。H3、No.278・No.283）、運用日数を掛けたとき（Awa9・東海。No.259・No.261）、
  // 係数を掛けたとき（京都・フィールドデー。J5、No.307・No.312）、加点を足したとき（島根の移動得点など。F7、No.226・No.228・No.233）。
  // 2つのマルチ（奈良 V・UHF。K2）・日数を足したとき（香川。K3）・各バンドの総得点の合計（6mAM。No.323）。
  // 全部と交信したら掛ける数（奈良 2m SSB の B マルチ。K1。No.334）。
  // 審査の順は、得点×マルチ（マルチのないコンテストは得点の和、6mAM は各バンドの得点×マルチの合計） → ×第2のマルチ → ×運用日数（上限まで）か＋日数 → ×全部と交信 → ×係数 → ＋加点
  const comma = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  const noMulti = settingsNoMulti(cfg);
  const opDays = log.post.opDays != null && log.post.opDaysFactor != null && !log.isChecklog; // 順位を付けないコンテスト（No.340）の運用日数は掛けないので内訳に出さない
  const second = log.post.secondMulti != null && !log.isChecklog;
  const coef = log.post.coefficient && !log.isChecklog ? log.post.coefficient : null;
  // マルチのないコンテスト（JLRS 3・3雛・パーティー。J13、No.307・No.311）：「得点×マルチ」とは書かない
  if (noMulti && !log.isChecklog && settingsRanked(cfg) && !log.post.messageDays) L.push('   ※このコンテストにはマルチがありません。総得点は得点の合計です');
  const sumBands = log.post.sumBandTotals && !noMulti;
  const allWorked = log.post.allWorked && !log.isChecklog ? log.post.allWorked : null;
  const allDone = allWorked ? allWorked.rows.filter(function (r) { return r.done; }) : [];
  const allName = function (r) { return prefDisplayName(r.pref) + 'の' + r.kind + 'の全部（' + r.need + '）'; };
  if (second || opDays || coef || log.post.bonus || sumBands || allDone.length) {
    const parts = [];
    // 第2のマルチの数え方：ALL 滋賀は管内局と交信したバンドの数、奈良は受けた値（免許年）の種類か相手局のサフィックスの最後の文字の種類（バンドごと）
    const secondKind = { receivedValue: '受けた値の種類。バンドごとの和', suffix: '相手局のサフィックスの最後の文字の種類。バンドごとの和' }[log.post.secondMultiKind] || '管内局と交信したバンドの数';
    if (second) parts.push('第2のマルチ（' + secondKind + '） ' + log.post.secondMulti + ' を掛け');
    if (opDays && log.post.opDaysAdded != null) {
      const a = log.post.opDaysAdded;
      parts.push('交信した日数 ' + log.post.opDays + ' 日' + (a !== log.post.opDays ? '（上限までの ' + a + '）' : '') + 'を足し');
    } else if (opDays) {
      const f = log.post.opDaysFactor;
      parts.push('運用日数 ' + log.post.opDays + ' 日' + (f !== log.post.opDays ? '（上限までの ' + f + '）' : '') + 'を掛け');
    }
    // 係数は端数を規約のとおりに丸めるので、掛ける前の点と掛けたあとの点も書く
    if (allDone.length) parts.push(allDone.map(function (r) { return allName(r) + 'と交信したので ×' + r.factor; }).join('、') + (allDone.length > 1 ? '（合わせて ×' + allWorked.factor + '）を掛け' : ' を掛け'));
    const autoWords = log.coefficientAuto ? ((settingsCoefficient(cfg, coef.name) || {}).autoWords || []) : [];
    if (coef) parts.push('係数 ' + coef.name + '（×' + coef.factor + (autoWords.length ? '。送ったナンバーに「' + autoWords.join('」か「') + '」があるので自動で入れました' : '') + '）を掛け（' + comma(coef.before) + ' 点 → ' + comma(log.post.total - (log.post.bonus || 0)) + ' 点）');
    // 審査が自動で足した移動得点（log.bonusAuto。島根の移動局）は「移動得点」、委員会が局の一覧に入れたものは「加点」（No.233）
    if (log.post.bonus) parts.push((log.bonusAuto ? '移動得点 ' : '加点 ') + comma(log.post.bonus) + ' を足し');
    // 各バンドの総得点の合計（6mAM のマルチバンドの部）：得点の和×マルチの和ではなく、バンドごとの得点×マルチを足す
    const bandSum = sumBands ? log.bandRows.reduce(function (a, r) { return a + r.post.points * r.post.multi; }, 0) : 0;
    const base = noMulti ? '得点の合計 ' + comma(log.post.points)
      : sumBands ? '各バンドの得点×マルチの合計 ' + comma(bandSum) + '（' + log.bandRows.filter(function (r) { return r.post.points; }).map(function (r) {
        return r.band + ' ' + comma(r.post.points) + '×' + r.post.multi; }).join('、') + '）'
      : '得点 ' + comma(log.post.points) + '×マルチ ' + comma(log.post.multi) + '＝' + comma(log.post.points * log.post.multi);
    L.push('   ※審査後の総得点は、' + base + (parts.length ? ' に、' + parts.join('、') + 'た点です' : 'です'));
  }
  // まだ全部と交信していない行も、あと何局で掛ける数が付くかを知らせる（参加者が来年の目安にできる）
  if (allWorked) allWorked.rows.filter(function (r) { return !r.done; }).forEach(function (r) {
    L.push('   ※' + allName(r) + 'と交信すると ×' + r.factor + ' を掛けます（交信したのは ' + r.got + '）');
  });
  if (!log.isChecklog) {
    // マルチの内訳（H1・富山マラソン。No.278・No.284）：海外局との交信の大陸のマルチ（バンドごと）と、バンドごとの日数のマルチ
    const conts = log.bandRows.map(function (r) {
      const ks = Object.keys((r.post && r.post.multiSet) || {}).filter(function (k) { return /^大陸:/.test(k); }).map(function (k) { return k.slice(3); });
      return ks.length ? r.band + ' ' + ks.join('・') : '';
    }).filter(String);
    if (conts.length) {
      const n = conts.reduce(function (a, t) { return a + t.split(' ')[1].split('・').length; }, 0);
      L.push('   ※審査後のマルチ ' + log.post.multi + ' のうち ' + n + ' は、海外局との交信の大陸のマルチです（' + conts.join('、') + '）');
    }
    // ボーナスマルチ（十勝。J9）・印を送った局との交信の数（高校の HS マルチ。J2）・ナンバーの後ろの部分の種類（京都の3桁の番号。J6）（No.307・No.312）
    const keysOf = function (re) { return log.bandRows.reduce(function (a, r) { return a + Object.keys((r.post && r.post.multiSet) || {}).filter(function (k) { return re.test(k); }).length; }, 0); };
    const marks = keysOf(/^印の交信:/), tails = keysOf(/^後ろの部分:/);
    if (marks) {
      const mk = (Object.keys(log.bandRows.reduce(function (a, r) { Object.keys((r.post && r.post.multiSet) || {}).forEach(function (k) { const m = /^印の交信:([^:]+):/.exec(k); if (m) a[m[1]] = true; }); return a; }, {})) || []).join('・');
      L.push('   ※審査後のマルチ ' + log.post.multi + ' のうち ' + marks + ' は、' + mk + ' を送った局との交信の数です（バンドごと）');
    }
    // 6mAM（後ろの部分が「どんな文字でも」。K4）は送信機の名前。全角半角・大文字小文字・「-」と空白はそろえて数える
    const anyTail = (cfg.numberTailShapes || []).indexOf(SETTINGS_ANY_TAIL) >= 0;
    if (tails) L.push('   ※審査後のマルチ ' + log.post.multi + ' のうち ' + tails + ' は、受けたナンバーの後ろの部分（' + (anyTail ? '送信機の名前' : '番号など') + '）の種類です（バンドごと' +
      (anyTail ? '。全角と半角、大文字と小文字、「-」と空白の違いはそろえて数えます' : '') + '）');
    if (log.post.bonusMulti) L.push('   ※審査後のマルチ ' + log.post.multi + ' のうち ' + log.post.bonusMulti + ' は、ボーナスマルチです');
    // 電文の形（JA0-OSO。P8。No.349）：マルチは交信した日数（バンドごとには数えない）。有効QSO数・得点・日数・総得点の集計
    if (log.post.messageDays) {
      const scored = log.qsos.filter(function (q) { return q.valid && q.points > 0; }).length;
      L.push('   ※マルチは、有効な交信のあった日の数です（' + (cfg.opDaysMax ? cfg.opDaysMax + ' 日まで。' : '') + 'バンドごとには数えません。同じ局の2回目の交信の日も数えます）');
      L.push('   ※有効QSO数（得点のある交信） ' + scored + '、得点 ' + comma(log.post.points) + '、日数 ' + log.post.multi + '、総得点 ' + comma(log.post.points) + '×' + log.post.multi + '＝' + comma(log.post.total));
    } else if (log.post.dayMulti) L.push('   ※マルチは、バンドごとの有効な交信のあった日の数の和です' + (cfg.opDaysMax ? '（バンドごとに ' + cfg.opDaysMax + ' 日まで）' : '') + '。運用日数は掛けていません');
    // 照合できた交信に足した点（オール JA4。H5。No.278・No.283）：点は「審査後」の得点にもう入っている
    if (log.post.confirmed != null) L.push('   ※照合できた交信 ' + log.post.confirmed + ' 局（＋' + comma(log.post.confirmedPoints || 0) + ' 点）。「審査後」の得点に入っています');
  }
  // 順位を付けないコンテスト（QSO パーティー形式。L1〜L3。No.340）：有効な交信局数・運用日数、当たった賞、まだの賞の条件、意見欄の希望。順位は出さない
  if (!settingsRanked(cfg) && !log.isChecklog) {
    L.push('   ※このコンテストは順位を付けません。' + (log.isSwl ? '受信局数' : '有効な交信局数') + ' ' + (log.post.qsoCount || 0) + ' 局' +
      (log.post.opDays != null ? '、運用日数 ' + log.post.opDays + ' 日' : '') + 'です');
    if ((cfg.prizes || []).length) {
      const got = (log.prizes || []).map(function (x) { return x.name; });
      L.push('   ※当たった賞：' + (got.length ? got.join('、') : 'なし'));
      const cond = function (x) {
        const who = (x.partnerMarks || []).length ? '印 ' + x.partnerMarks.join('・') + ' の局' : x.partnerCls ? x.partnerCls : (x.partnerPrefs || []).length ? x.partnerPrefs.map(prefDisplayName).join('・') + 'の局' : '';
        return x.minQsos + ' 局以上' + (who ? '。' + who + 'と ' + (x.partnerCount || 1) + ' 局以上を含む' : '');
      };
      const rest = cfg.prizes.filter(function (x) { return got.indexOf(x.name) < 0; });
      if (rest.length) L.push('   ※まだ当たっていない賞：' + rest.map(function (x) { return x.name + '（' + cond(x) + '）'; }).join('、'));
    }
    if ((cfg.commentWishes || []).length) L.push('   ※意見欄の希望：' + (COMMENT_WISH_TEXT[log.commentWish || ''] || '意見欄に希望の語がありません'));
  }
  // 移動の表示が違えば別の局（胆振日高。「規約_基本」の「移動の表示が違えば別の局」。I3、申し送り No.296）：同じバンドで別の局として数えた組を知らせる
  if (cfg.portableIsOtherStation && !log.isChecklog) {
    const byBase = {};
    log.qsos.forEach(function (q) {
      if (!q.valid || !q.call || !q.call.base) return;
      const k = (q.bandName || '') + '|' + q.call.base;
      const g = byBase[k] = byBase[k] || { band: q.bandName || '', calls: [] };
      if (g.calls.indexOf(q.call.full) < 0) g.calls.push(q.call.full);
    });
    Object.keys(byBase).forEach(function (k) {
      const g = byBase[k];
      if (g.calls.length > 1) L.push('   ※' + g.calls.join(' と ') + ' は、移動の表示が違うので別の局として数えています（' + g.band + '。マルチは二重に数えません）');
    });
  }
  if (log.isChecklog) L.push('   ※チェックログのため得点は計算しません');
  L.push('');
  // AJD 部門（島根の 1D・1H）：エリアごとに使った交信（各エリアのいちばん早い有効な交信）と完成時刻。未完成なら足りないエリア（申し送り No.237・No.239）
  if (log.isAjd && log.ajd) {
    L.push('*********************** AJD（全エリアとの交信） ***********************');
    L.push('エリア 時刻  ' + padRight('相手局', 10) + ' ' + padRight('ナンバー', 8) + ' バンド');
    const byArea = {};
    (log.ajd.areas || []).forEach(function (x) { byArea[x.area] = x; });
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].forEach(function (a) {
      const x = byArea[a];
      L.push('  ' + a + '    ' + (x ? x.time + ' ' + padRight(x.call || '', 10) + ' ' + padRight(x.no || '', 8) + ' ' + (x.band || '') : '（このエリアの有効な交信がありません）'));
    });
    L.push('');
    L.push('完成時刻: ' + (log.ajd.complete ? log.ajd.time : ajdIncompleteText(log)) + (log.declaredAjdTime ? '（申告 ' + log.declaredAjdTime + '）' : ''));
    L.push('   ※完成時刻は、各エリアのいちばん早い有効な交信のうち、いちばん遅い時刻です。順位は完成時刻の早い順で決めます');
    L.push('   ※上の集計の表の総得点は、順位には使いません');
    L.push('');
  }
  L.push('********************* ログチェック結果まとめ *******************');
  const summaryOrder = [
    ['D', '重複交信 (無得点)'], ['A', '参加種目外交信 (得点対象外)'], ['O', 'コンテスト対象バンド外交信 (得点対象外)'],
    ['X', 'コールサインエラー (無得点)', 'B'], ['N', 'ナンバーエラー (無得点)'], ['I', 'バンド記載間違い (無得点)'],
    ['T', 'コンテスト時間外ログ (無得点)'], ['Q', '10分間ルール違反 (無得点)'], ['V', '確かめられない受信 (無得点)'],
    ['U', 'このログだけに記載されているコールサイン (減点なし)'], ['C', 'チェックログ (得点対象外)']
  ];
  // V（確かめられない受信）は SWL のログだけ。「規約_チェック」にないので cfg.checks では決めない（申し送り No.219・No.221）
  const swl = !!log.isSwl;
  const shown = function (k) { return k === 'V' ? swl : !!cfg.checks[k]; };
  summaryOrder.forEach(function (s) {
    if (!shown(s[0])) return;
    const n = log.counts[s[0]] + (s[2] ? log.counts[s[2]] : 0);
    L.push(padLeft(n, 5) + ' ' + s[1]);
  });
  // 相手局のログがない交信を得点にしないコンテスト（オール横浜・ALL JA0。「規約_基本」の「相手局のログがない交信」。I2、申し送り No.296・No.299）
  const noLogList = cfg.noLogPartnerNoPoints ? log.qsos.filter(function (q) { return q.noLogNoPoints; }) : [];
  if (cfg.noLogPartnerNoPoints) L.push(padLeft(noLogList.length, 5) + ' 相手局のログがない交信 (無得点)');
  // 電文の形（JA0-OSO。No.349）：同じレピータとの交信の上限を超えた交信（R）、相手局のログで照合できない交信、同じ局の2回目の交信
  const msgType = cfg.judgeType === 'message';
  const msgRule = cfg.message || {};
  if (msgType) {
    if (msgRule.repeaterPerDay) L.push(padLeft(log.qsos.filter(function (q) { return q.code === 'R'; }).length, 5) + ' レピータの交信数の超過 (無得点)');
    L.push(padLeft(log.qsos.filter(function (q) { return !q.code && q.matched === false; }).length, 5) + ' 相手局のログで照合できない交信 (' + Math.max(0, (msgRule.sendPoint || 0) + (msgRule.rcvPoint || 0) - (msgRule.unmatchedMinus || 0)) + '点)');
    L.push(padLeft(log.qsos.filter(function (q) { return q.sameStation; }).length, 5) + ' 同じ局の2回目からの交信 (0点。日数には数える)');
  }
  L.push(' (注)頭の数字は各チェック項目のカウント数です。');
  L.push('     無得点および得点対象外に該当する交信がスコア集計から除外されます。');
  L.push('');
  L.push('********************* チェックコードの説明 *********************');
  const desc = {
    X: ['コールサインの誤り（無得点）', '相手局ログとのクロスチェックにより、誤りと判定されたコールサイン。'],
    B: ['無効なコールサイン（無得点）', 'コールサイン文字列の冗長・不足・不完全、交信対象外または存在しない局のコールサインなど、有効と認定されなかったコールサイン。'],
    N: ['ナンバーの不一致または無効なナンバー（無得点）'],
    I: ['バンド記載間違い（無得点）'],
    A: ['参加種目外交信（得点対象外）'],
    O: ['コンテスト対象バンド外交信（得点対象外）'],
    D: ['重複交信（無得点）'],
    T: ['コンテスト時間外交信（無得点）'],
    Q: ['10分間ルール違反（無得点）'],
    V: ['確かめられない受信（無得点）', 'SWL の受信のうち、送信局・相手局のどちらのログでも確かめられないもの。相手局の呼出符号がない（呼出符号が1つしかない）受信も含む。'],
    U: ['ユニークコールサイン（減点なし）', 'ユニークコールサインは、当該バンドにおいて貴局のログだけに記載されており他のログ提出局のログには現れないコールサインのこと。ユニークコールサインは有効な交信として得点計上される。']
  };
  ['X', 'B', 'N', 'I', 'A', 'O', 'D', 'T', 'Q', 'V', 'U'].forEach(function (k) {
    if (!shown(k)) return;
    L.push(k + ' ' + desc[k][0]);
    if (desc[k][1]) L.push('  ' + desc[k][1]);
  });
  if (msgType) {
    if (msgRule.repeaterPerDay) L.push('R レピータの交信数の超過（無得点）', '  同じレピータとの交信が、1日 ' + msgRule.repeaterPerDay + ' 交信を超えた交信。');
    L.push('  このコンテストでは、送った電文と相手局が受けた電文、相手局が送った電文と貴局が受けた電文の誤りが、どちらか ' + (msgRule.invalidErrors || 5) + ' 字以上の交信は N（交信全体を無効）です。');
    L.push('  得点は、照合できた交信が ' + ((msgRule.sendPoint || 0) + (msgRule.rcvPoint || 0)) + ' 点から誤り1字につき ' + (msgRule.errorMinus || 1) + ' 点を引いた点（両局とも同じ）、照合できない交信が ' +
      Math.max(0, (msgRule.sendPoint || 0) + (msgRule.rcvPoint || 0) - (msgRule.unmatchedMinus || 0)) + ' 点です。誤りの数は、抜けた字・余計な字・違う字をそれぞれ1字と数えます。');
    L.push('  下の「交信の一覧（電文）」の電文は、比べる形にそろえて出します（濁点・半濁点・小さい字・空白の違いは誤りにしません）。違う字の下に「＾」、抜けた字は「＿」です。');
  }
  if (cfg.noLogPartnerNoPoints) {
    L.push('  このコンテストでは、相手局のログ（チェックログを含む）がない交信は、確かめられないので得点にしません（マルチにも数えません。減点はしません）。');
    L.push('  その交信は下の「相手局のログがない交信」に出します。');
  }
  L.push('');
  // コールサインエラー・ユニークコールサインの欄は、JARLのLCRと同じく
  // 「X  144   FM 2026-05-09 2120 JA0BBX/0 > JA0BBB/0」のように、バンド・モード・日時・呼出符号を列にそろえる
  const bandLabel = function (q) {
    const n = q.band ? q.band.name : '';
    return /^[\d.]+MHz$/.test(n) ? n.replace(/MHz$/, '') : String(q.raw.band || '');
  };
  // 呼出符号の印（/QRP など）があれば、ログに書いたままの呼出符号（印つき）を出す（申し送り No.255・No.257）
  const callOf = function (q) { return q.callMark && q.raw.call ? String(q.raw.call) : (q.call.full || String(q.raw.call || '')); };
  // SWL の行は、送信局（ナンバーを送った局）と相手局の2つの呼出符号の欄（申し送り No.219）
  const partnerOf = function (q) { return q.partner && q.partner.full || String(q.raw.swlPartner || ''); };
  const columns = function (q, w, mark) {
    return (mark || q.code || 'U') + ' ' + padLeft(bandLabel(q), 4) + ' ' + padLeft(q.raw.mode || '', 4) + ' ' +
      q.raw.date + ' ' + String(q.raw.time || '').replace(':', '') + ' ' + padRight(callOf(q), w) + (swl ? ' ' + padRight(partnerOf(q), w) : '');
  };
  // 正しい呼出符号。審査の結果に correctCall がなければ、理由の文の「（相手局のログとの照合では JA0RL/0）」から読む
  const correctCallOf = function (q) {
    if (q.correctCall) return q.correctCall;
    const m = /照合では ([^\s）]+)）/.exec(q.reason || '');
    return m ? m[1] : '';
  };
  const section = function (title, filter, write) {
    L.push('************************** ' + title + ' **************************');
    const list = log.qsos.filter(filter);
    if (!list.length) L.push('なし');
    const w = list.reduce(function (a, q) { return Math.max(a, strWidth(callOf(q)), swl ? strWidth(partnerOf(q)) : 0); }, 8);
    write(list, w);
    L.push('');
  };
  const withReason = function (list, w) {
    list.forEach(function (q) {
      // 電文の形（JA0-OSO）のログは、ログの行のままの文がないので、バンド・モード・日時・呼出符号の列にする
      L.push(String(q.raw.line || '').trim() ? (q.code || 'U') + ' ' + q.raw.line.trim() : columns(q, w));
      if (q.reason) L.push('    → ' + q.reason);
    });
  };
  // 電文の形（JA0-OSO。P8。No.349）：交信ごとに、送った電文と相手局が受けた電文（誤り e1）、相手局が送った電文と貴局が受けた電文（誤り e2）、得点。
  // 電文はそろえた形（全角のカタカナ。濁点・小さい字・空白を外す）。違う字の下に「＾」、抜けた字は「＿」
  if (msgType) {
    const align = function (a, b) {
      // 編集距離の表から、2つの電文の字の対応をたどる（違う字・抜けた字・余計な字）
      const d = [];
      for (let i = 0; i <= a.length; i++) { d.push([i]); for (let j = 1; j <= b.length; j++) d[i].push(i ? 0 : j); }
      for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      let i = a.length, j = b.length, top = '', bottom = '', mark = '';
      while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1)) {
          const same = a.charAt(i - 1) === b.charAt(j - 1);
          top = a.charAt(i - 1) + top; bottom = b.charAt(j - 1) + bottom; mark = (same ? '　' : '＾') + mark; i--; j--;
        } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) { top = a.charAt(i - 1) + top; bottom = '＿' + bottom; mark = '＾' + mark; i--; }
        else { top = '＿' + top; bottom = b.charAt(j - 1) + bottom; mark = '＾' + mark; j--; }
      }
      return { top: top, bottom: bottom, mark: mark.replace(/[　]+$/, '') };
    };
    const pair = function (label1, sent, label2, got, errors) {
      const al = align(messageNormalize(sent), messageNormalize(got));
      L.push('    ' + padRight(label1, 18) + '：' + al.top);
      L.push('    ' + padRight(label2, 18) + '：' + al.bottom + '（誤り ' + errors + ' 字）');
      if (al.mark) L.push('    ' + ' '.repeat(18) + '　' + al.mark);
    };
    section('交信の一覧（電文）', function () { return true; }, function (list, w) {
      list.forEach(function (q) {
        L.push(columns(q, w, q.code || '○') + '  ' + (q.points || 0) + ' 点');
        const c = q.matched && q.match ? q.match.qso : null;
        if (c) {
          pair('貴局が送った電文', q.raw.sentMsg, '相手局が受けた電文', c.raw.rcvdMsg, q.sentErrors);
          pair('相手局が送った電文', c.raw.sentMsg, '貴局が受けた電文', q.raw.rcvdMsg, q.rcvdErrors);
        } else {
          L.push('    ' + padRight('貴局が送った電文', 18) + '：' + messageNormalize(q.raw.sentMsg));
          L.push('    ' + padRight('貴局が受けた電文', 18) + '：' + messageNormalize(q.raw.rcvdMsg));
        }
        if (q.code) L.push('    → ' + (q.reason || (CODE_INFO[q.code] ? CODE_INFO[q.code].label : q.code)));
        else if (q.matched === false) L.push('    → 相手局のログで照合できない（' + (q.points || 0) + ' 点）');
        else if (q.sameStation) L.push('    → ' + (q.note || '同じ局の2回目'));
      });
    });
  }
  // SWL：受信の行ごとの照合の結果（すべての行。「送信局」「相手局」は、どちらの局のログで確かめたか）
  if (swl) section('受信の照合結果（SWL）', function () { return true; }, function (list, w) {
    // 見出しは、送信局の欄から（左の印・バンド・モード・日時の28文字分は空ける）
    if (list.length) L.push(' '.repeat(28) + padRight('送信局', w) + ' ' + padRight('相手局', w) + ' ' + padRight('ナンバー', 8) + ' 結果');
    list.forEach(function (q) {
      const res = q.code ? (CODE_INFO[q.code] ? CODE_INFO[q.code].label : q.code) : q.match ? q.match.by + 'のログで確認' : '有効';
      // 呼出符号が1つしかない行は、SWL の行として読めないので、ナンバーの欄は空（ログの行のままは「その他の注意交信」に出る）
      const no = q.raw.swl ? (q.rcvd && q.rcvd.no || String(q.raw.rcvdNo || '')) : '';
      L.push(columns(q, w, q.code || '○') + ' ' + padRight(no, 8) + ' ' + res);
    });
  });
  section('コールサインエラー', function (q) { return q.code === 'X' || q.code === 'B'; }, function (list, w) {
    if (list.length) L.push(swl ? 'ログデータ（送信局 相手局） > 正' : 'ログデータ > 正');
    list.forEach(function (q) {
      // SWL は送信局・相手局のどちらかが誤り。正しい方を入れて2つ並べる
      const ok = q.code !== 'X' ? '' : swl ? ((q.correctCall || q.correctPartner) ? (q.correctCall || callOf(q)) + ' ' + (q.correctPartner || partnerOf(q)) : '') : correctCallOf(q);
      L.push(ok ? columns(q, w) + ' > ' + ok : columns(q, w).replace(/\s+$/, ''));
      // 正しい呼出符号が分からないもの（無効な呼出符号 B など）は、理由を添える
      if (!ok && q.reason) L.push('    → ' + q.reason);
    });
  });
  section('ナンバーエラー', function (q) { return q.code === 'N'; }, withReason);
  section('その他の注意交信', function (q) { return q.code && 'XBNU'.indexOf(q.code) < 0; }, withReason);
  // 得点にしてマルチにしなかった交信（No.307）：マルチの一覧にない受けた値（エスカルゴ。J12）、数字でないナンバー（都市名。大都市。J14）、
  // グリッドを交換していない交信（ACC。J4）。委員会が都市名を読み替えた交信（J14）も知らせる。1つもなければ欄を出さない
  const noMultiReason = function (q) {
    if (q.code) return '';
    if (q.rcvd && q.rcvd.notInList && Object.keys(cfg.multiRules || {}).some(function (k) { return (cfg.multiRules[k] || {}).notInList === 'pointsNoMulti'; })) return 'マルチの一覧にない値なので、得点にしてマルチにしていません';
    if (q.rcvd && q.rcvd.nonNumeric) return '数字でないナンバーなので、委員会が読み替えるまでマルチにしていません';
    if (q.numberPartMissing) return 'ナンバーの一部（グリッドなど）がないので、得点にしてマルチにしていません';
    if (q.rcvd && q.rcvd.aliasFrom) return 'ナンバー「' + q.rcvd.aliasFrom + '」を、委員会が「' + q.rcvd.no + '」に読み替えました';
    return '';
  };
  if (!log.isChecklog && log.qsos.some(noMultiReason)) section('マルチにしなかった交信・読み替えた交信', noMultiReason, function (list, w) {
    list.forEach(function (q) { L.push(columns(q, w, ' ') + ' ' + padRight(q.rcvd.aliasFrom || q.rcvd.no || '', 8) + ' ' + noMultiReason(q)); });
  });
  if (cfg.noLogPartnerNoPoints) section('相手局のログがない交信', function (q) { return q.noLogNoPoints; }, function (list, w) {
    list.forEach(function (q) { L.push(columns(q, w, 'U') + ' ' + (q.rcvd.no || '') + '  相手局のログがないため得点にしていません'); });
  });
  section('ユニークコールサイン', function (q) { return !q.code && q.unique && !q.noLogNoPoints; }, function (list, w) {
    list.forEach(function (q) { L.push(columns(q, w) + ' ' + (q.rcvd.no || '')); });
  });
  (log.divisions || []).forEach(function (d) {
    L.push('************************** ' + d.name + 'の集計 **************************');
    if (!d.eligible) { L.push('対象外：' + d.note); L.push(''); return; }
    if (!d.declared) L.push('（サマリーシートに申告はありませんが、ログに電信の交信があるため集計しました）');
    const dcols = cols.slice(0, 4);
    L.push(tableRow('         ', dcols.map(function (c) { return c[0]; }), dcols));
    d.bandRows.forEach(function (r) {
      L.push(tableRow('         ', [r.band, r.qsos, r.points, r.multi], dcols));
    });
    L.push(tableRow('         ', ['合計', d.qsos, d.points, d.multi], dcols) + '   総得点 ' + d.total);
    L.push('   ※電信の交信だけを有効として数え直した得点です（電話の交信は数えません）');
    // 交信の行の欄はログのままなので、電信部門のマルチと食い違って見えることがある（申し送り No.117）
    L.push('   ※交信の行（上の各欄）は、提出されたログの行のままです（マルチの欄も、ログに書かれたもの）。');
    L.push('     電信部門のマルチは、電信の交信だけで数え直しています');
    if (d.dupes) L.push('   ※同じ局・同じバンドで電信の交信が重複していたため数えなかった交信：' + d.dupes + '件');
    L.push('');
  });
  L.push('<END-OF-REPORT>');
  return L.join('\n');
}

/** 委員会用：局ごとの一覧（申告総得点・審査後総得点・無得点件数・アラート） */
function buildCommitteeTable(result) {
  const divNames = (result.config.divisions || []).map(function (d) { return d.name; });
  const entryNames = (result.config.entryDivisions || []).map(function (d) { return d.name; });
  const clubCol = result.config.clubCompetition ? [result.config.clubCompetition.name] : [];
  const head = ['呼出符号', '種目', '申告総得点', '審査後総得点', '差', '無得点の交信', 'NIL（参考）', '要確認の件数'].concat(divNames, entryNames, clubCol, ['表彰']);
  // 局ごとの表彰（例：「NNSM 1位、電信部門（長野県）1位」）
  const awardsOf = {};
  (result.rankings || []).forEach(function (r) {
    // 順位を付けないコンテスト（L1・L2。No.338）は、当たった賞の名前（「規約_賞」）
    if (r.unranked) { (r.prizes || []).forEach(function (p) { (awardsOf[r.log.key] = awardsOf[r.log.key] || []).push(p.name); }); return; }
    if (!r.award) return;
    (awardsOf[r.log.key] = awardsOf[r.log.key] || []).push(r.awardName && r.awardName !== 'エリア別1位' && r.awardName !== '都府県別1位' ? r.awardName : r.category + ' ' + r.rank + '位');
  });
  const rows = result.logs.map(function (l) {
    const decl = l.declaredTotal != null ? l.declaredTotal : '';
    // AJD 部門（No.236）：申告総得点・審査後総得点の列に、申告の完成時刻（得点欄）と審査の完成時刻（未完成なら「未完成（○エリアがない）」）
    if (l.isAjd && l.ajd) {
      return [l.call.full, l.categoryCode, String(l.parsed.summary.TOTALSCORE || '').trim(), l.ajd.complete ? l.ajd.time : ajdIncompleteText(l), '',
        l.invalidCount, l.nilCount, l.alerts.filter(function (a) { return a.level === '要確認'; }).length].concat(divNames.map(function () { return ''; }),
        entryNames.map(function () { return ''; }), clubCol.map(function () { return ''; }), [(awardsOf[l.key] || []).join('、')]);
    }
    return [l.call.full, l.categoryCode, decl, l.post.total, decl === '' ? '' : l.post.total - decl,
      l.invalidCount, l.nilCount, l.alerts.filter(function (a) { return a.level === '要確認'; }).length].concat(divNames.map(function (n) {
        const d = (l.divisions || []).filter(function (x) { return x.name === n; })[0];
        return !d ? '' : (d.eligible ? d.total : '対象外');
      }), entryNames.map(function (n) {
        const d = (l.entryDivisions || []).filter(function (x) { return x.name === n; })[0];
        return !d ? '' : (d.eligible ? d.prefName || '対象' : '対象外');
      }), clubCol.map(function () {
        const c = l.club;
        return !c ? '' : (c.counted ? c.no + (c.name ? ' ' + c.name : '') : '対象外（' + (c.no || c.raw) + '）');
      }), [(awardsOf[l.key] || []).join('、')]);
  });
  // 開催部門のあるコンテスト（新潟）は、呼出符号の右に列「開催部門」（どの開催部門にも当たらないログは空。No.145）
  if (result.sections && result.sections.length) {
    head.splice(1, 0, '開催部門');
    rows.forEach(function (r, i) { r.splice(1, 0, result.logs[i].section || ''); });
  }
  return [head].concat(rows);
}

/**
 * 部門ごとの順位表（スプレッドシートの「審査結果」に書く。確定結果もこの表から作る）
 *   options.sheet：true なら「審査結果」シート用。順位の表の「交信局数」を「交信局数（ログ）」（ログに書かれた交信の数。LCR と同じ）と
 *     「交信局数（審査後）」（無効の交信を除いた数）の2列にする（申し送り No.132）。確定結果（結果のページ・コンテストレコード・参加証が
 *     列の名前で読む）は、options なしで作り、今までどおり「交信局数」1列（無効の交信を除いた数）
 * 戻り値: {rows: 2次元配列, titleRows: [行番号], headerRows: [行番号], awardRows: [行番号]}（行番号は0から）
 * awardRows は表彰する局・クラブの行（色を付ける）
 */
function buildRankingTable(result, options) {
  options = options || {};
  const split = !!options.sheet;
  const W = split ? 15 : 14;
  // 開催部門のあるコンテスト（新潟）：開催部門ごとに「■ 7MHz部門」の見出しの行を置き、その下にその開催部門の表（種目・チェックログ）。
  // 種目の表の見出しは今と同じく種目コードで始める（参加証が見分けに使う）。最後にクラブ対抗と、開催部門の分からない局（No.145）
  if (result.sections && result.sections.length && !options.part) {
    const out = { rows: [], titleRows: [], headerRows: [], awardRows: [] };
    const add = function (t) {
      const off = out.rows.length;
      t.rows.forEach(function (r) { out.rows.push(r); });
      ['titleRows', 'headerRows', 'awardRows'].forEach(function (k) { t[k].forEach(function (i) { out[k].push(i + off); }); });
    };
    result.sections.forEach(function (sec) {
      const r = []; for (let i = 0; i < W; i++) r.push('');
      r[0] = '■ ' + sec.name;
      out.titleRows.push(out.rows.length); out.rows.push(r);
      add(buildRankingTable(sec.result, Object.assign({}, options, { part: 'section' })));
    });
    add(buildRankingTable(result, Object.assign({}, options, { part: 'clubs' })));
    return out;
  }
  const showMain = options.part !== 'clubs', showClubs = options.part !== 'section';
  const head = ['順位', '呼出符号'].concat(split ? ['交信局数（ログ）', '交信局数（審査後）'] : ['交信局数'],
    ['得点', 'マルチ', '総得点', '最終交信（JST）', '申告総得点', '差', '無得点の交信', 'NIL（参考）', '要確認', '種目', '表彰']);
  const rows = [], titleRows = [], headerRows = [], awardRows = [];
  const ag = result.awardGroups || {};
  // 見出しに付ける「（12局・3位まで表彰）」
  const countText = function (key, n, unit) {
    const g = ag[key];
    if (!n) return '（' + n + unit + '）';
    if (!g || !g.places || g.kind === 'all') return '（' + n + unit + '）'; // 特別賞は載っている局の全部（No.139）
    return '（' + n + unit + '・' + (g.kind === 'first' ? '1位を表彰' : g.places + '位まで表彰') + '）';
  };
  const awardMark = function (r) {
    if (!r.award) return '';
    return r.awardName || '表彰';
  };
  const blank = function () { const r = []; for (let i = 0; i < W; i++) r.push(''); return r; };
  const padRow = function (cells) { const r = blank(); cells.forEach(function (v, i) { r[i] = v; }); return r; };
  const title = function (text) { const r = blank(); r[0] = text; titleRows.push(rows.length); rows.push(r); };
  // AJD 部門の表（No.236）：「総得点」は「完成時刻」、「申告総得点」は「申告の完成時刻」
  const ajdHead = head.map(function (h) { return h === '総得点' ? '完成時刻' : h === '申告総得点' ? '申告の完成時刻' : h; });
  const header = function (ajd) { headerRows.push(rows.length); rows.push((ajd ? ajdHead : head).slice()); };
  const alertsOf = function (l) { return l.alerts.filter(function (a) { return a.level === '要確認'; }).length; };
  const line = function (rank, l, st, isDiv, mark) {
    if (l.isAjd && l.ajd) { // AJD：完成時刻（未完成なら「未完成（○エリアがない）」）と、申告の完成時刻（得点欄の文のまま）。差は空（No.236）
      const qs = split ? [l.pre.qsos, l.post.qsos] : [l.post.qsos];
      return [rank, l.call.full].concat(qs, [l.post.points, l.post.multi, l.ajd.complete ? l.ajd.time : ajdIncompleteText(l),
        l.lastValidMinutes != null ? minutesToJst(l.lastValidMinutes) : '', String(l.parsed.summary.TOTALSCORE || '').trim(), '',
        l.invalidCount, l.nilCount, alertsOf(l) || '', l.categoryCode || '', mark || '']);
    }
    const decl = !isDiv && l.declaredTotal != null ? l.declaredTotal : '';
    const qsos = split ? [st.division ? st.logQsos : l.pre.qsos, st.qsos] : [st.qsos];
    return [rank, l.call.full].concat(qsos, [st.points, st.multi, st.total, st.last != null ? minutesToJst(st.last) : '',
      decl, decl === '' ? '' : st.total - decl, isDiv ? '' : l.invalidCount, isDiv ? '' : l.nilCount, alertsOf(l) || '', l.categoryCode || '', mark || '']);
  };
  const groups = [];
  result.rankings.forEach(function (r) {
    let g = groups.filter(function (x) { return x.key === r.category; })[0];
    if (!g) { g = { key: r.category, name: r.categoryName, parent: r.parent, list: [] }; groups.push(g); }
    g.list.push(r);
  });
  // 参加者のいない種目・部門も見出しだけ出す
  const cfg = result.config;
  const all = [];
  const aw = cfg.awards || {};
  if (aw.top) all.push({ key: aw.top.name, name: aw.top.name + '（両県を通じて最高得点の' + (aw.top.op ? settingsOpLabel(aw.top.op, cfg) : '') + '局。上位' + (aw.top.show || '') + '局を参考に表示）' });
  // 特別賞（局の一覧の「特別賞」）は局長賞の表の後。名前の付いた賞の形（確定結果では表彰の種類「賞」）。No.139
  (result.specialAwards || []).forEach(function (name) { all.push({ key: name, name: name }); });
  const seenKeys = {};
  cfg.categories.forEach(function (c) {
    // 管内局と管外局で同じコードの種目（No.205）は、まとまりの名前が「XM（管内局）」。見出しはコードで始め（参加証が見分けに使う）、
    // 種目の名前に局区分が入っていなければ「（管内局）」を付けて、2つの表が分かるようにする。
    // まぜて1つの順位にするコンテスト（ふるさと。categoryRankMixed）は、コードごとに1つの表（No.259）
    const ck = categoryRankKey(c, cfg);
    if (seenKeys[ck]) return;
    seenKeys[ck] = true;
    const item = ck === c.code ? { key: ck, name: categoryRankName(c, cfg) } : { key: ck, label: c.code, name: c.name + (c.name.indexOf(c.cls) >= 0 ? '' : '（' + c.cls + '）') };
    if (categoryIsAjd(c)) item.ajd = c; // AJD 部門の種目（No.236）
    all.push(item);
    // エリア別（管外局の種目）は、その種目のすぐ後に並べる
    groups.forEach(function (g) { if (g.parent === ck) all.push({ key: g.key, name: g.name }); });
  });
  (cfg.divisions || []).forEach(function (dv) {
    divisionGroups(dv, cfg).forEach(function (g) { all.push({ key: g.key, name: g.key }); });
  });
  (cfg.entryDivisions || []).forEach(function (dv) {
    (dv.rankBy === '都府県' ? cfg.homePrefs.map(function (p) { return '（' + prefDisplayName(p) + '）'; }) : ['']).forEach(function (s) {
      all.push({ key: dv.name + s, name: dv.name + s + (dv.rankBy === '都府県' ? '　種目をまぜた審査後総得点の順' : '') });
    });
  });
  (showMain ? all.concat(groups.filter(function (g) { return !all.some(function (c) { return c.key === g.key; }); })) : [])
    .forEach(function (c) {
      const g = groups.filter(function (x) { return x.key === c.key; })[0];
      // AJD 部門の未完成の局（順位なし。表の下に出す。No.236）
      const inc = c.ajd ? result.logs.filter(function (l) { return l.isAjd && l.ajd && !l.ajd.complete && l.category === c.ajd; }) : [];
      const n = g ? g.list[0].count : inc.length;
      title('■ ' + (c.label ? c.label + '　' + c.name : c.name.indexOf(c.key) === 0 ? c.name : c.key + '　' + c.name) + countText(c.key, n, '局'));
      if (n && g && g.list[0].unranked) {
        // 順位を付けないコンテスト（QSO パーティー。L1・L2・L3・L5。No.338）：参加局の一覧。番号・呼出符号・交信局数（有効な交信局数。SWL は受信局数）・
        // 運用日数・意見欄の希望・要確認・種目・表彰（当たった賞の名前を「、」でつなぐ。確定結果では表彰の種類「賞」）。表彰の色は付けない
        headerRows.push(rows.length);
        rows.push(padRow(['番号', '呼出符号', '交信局数', '運用日数', '意見欄の希望', '要確認', '種目', '表彰']));
        g.list.forEach(function (r) {
          const l = r.log;
          rows.push(padRow([r.no, l.call.full, r.stats.qsoCount, r.stats.opDays, COMMENT_WISH_TEXT[l.commentWish || ''] || '', alertsOf(l) || '', l.categoryCode || '',
            (r.prizes || []).map(function (p) { return p.name; }).join('、')]));
        });
      } else if (n) {
        header(!!c.ajd);
        (g ? g.list : []).forEach(function (r) {
          if (r.award) awardRows.push(rows.length);
          rows.push(line(r.rank, r.log, r.stats, !!r.stats.division, awardMark(r)));
        });
        inc.forEach(function (l) { rows.push(line('', l, null, false, '')); });
      } else {
        const r = blank(); r[0] = '参加なし'; rows.push(r);
      }
      rows.push(blank());
    });
  // 登録クラブ対抗（順位の単位ごと）。参加局は得点の高い順に「呼出符号(得点)」で並べる
  const cc = cfg.clubCompetition;
  if (cc && showClubs) {
    const groupsC = clubRankGroups(cfg); // 都府県ごと・管内と管外・全体（20_judge.js）
    groupsC.forEach(function (g) {
      const list = (result.clubRankings || []).filter(function (c) { return c.group === g.key; });
      title('■ ' + g.name + countText(g.name, list.length, 'クラブ'));
      if (list.length) {
        // 「クラブ対抗の数え方」が「順位の点」（J15。大都市・ふるさと）なら、点の合計と局ごとの順位の点を出す（コンテストレコードが総得点の記録にしないように。No.317）
        const byRank = cc.scoreBy === 'rankPoints';
        const h = blank(); h[0] = '順位'; h[1] = '登録番号'; h[2] = 'クラブ名'; h[3] = '参加局数'; h[4] = byRank ? '順位の点の合計' : '総得点';
        h[5] = byRank ? '参加局（順位の点）' : '参加局（審査後総得点）'; h[W - 1] = '表彰';
        headerRows.push(rows.length); rows.push(h);
        list.forEach(function (c) {
          const r = blank();
          r[0] = c.rank; r[1] = c.no; r[2] = c.name || '（一覧にない番号）'; r[3] = c.count; r[4] = c.total;
          // 開催部門ごと・エントリーごとの得点は「・」でつなぐ（No.145・No.211）。局の一覧で「数えない」にしたエントリーは「JA0RL（数えない）」
          r[5] = c.members.map(function (m) {
            return m.excluded ? m.call + '（数えない）' : m.call + '(' + (byRank ? (m.rankPoints || 0) : (m.totals || [m.total]).join('・')) + ')';
          }).join('、');
          if (c.award) { r[W - 1] = '表彰'; awardRows.push(rows.length); }
          rows.push(r);
        });
      } else {
        const r = blank(); r[0] = '参加なし'; rows.push(r);
      }
      rows.push(blank());
    });
  }
  // チェックログ（順位なし。呼出符号の順）
  // 参加種目外のバンドの交信だけをチェックログとした局（一部チェックログ）も載せる。交信局数はそのバンドの交信数
  const cl = result.logs.filter(function (l) { return l.isChecklog || l.partialChecklog; })
    .sort(function (a, b) { return a.call.full.localeCompare(b.call.full); });
  if (showMain) title('■ チェックログ（' + cl.length + '局）');
  if (!showMain) { /* 開催部門ごとの表に出した */ } else if (cl.length) {
    const h = blank(); h[0] = '番号'; h[1] = '呼出符号'; h[2] = '交信局数'; h[3] = '申告の種目'; h[4] = 'チェックログとした理由';
    headerRows.push(rows.length); rows.push(h);
    cl.forEach(function (l, i) {
      const r = blank();
      const pc = l.isChecklog ? null : l.partialChecklog;
      r[0] = i + 1; r[1] = l.call.full; r[2] = pc ? pc.count : l.qsos.length;
      r[3] = l.declaredCategory || '（空欄）';
      // 委員会が「種目の変更」でチェックログにした局は「委員会の判断：（局の一覧の公開する理由）」（No.100）
      // 規約の「記念局の扱い」でチェックログにした記念局は、その理由だけ（F5。No.225）
      const byCommittee = l.memorialChecklog ? l.committeeChecklog.publicReason : l.committeeChecklog ? '委員会の判断' + (l.committeeChecklog.publicReason ? '：' + l.committeeChecklog.publicReason : '') : '';
      r[4] = pc ? pc.bands.join('・') + 'チェックログ'
        : (byCommittee || (l.checklogByCondition ? conditionReasonText(l, 'checklog') : null) || (l.checklogBy ? l.checklogBy.join('・') + 'に「チェックログ」' : '種目コードがCHECKLOG'));
      rows.push(r);
    });
  } else {
    const r = blank(); r[0] = 'なし'; rows.push(r);
  }
  if (showMain) rows.push(blank());
  // 参加の条件（「規約_条件」。H7）で順位の対象外にした局（No.286）。いなければ表ごと出さない。得点は出す
  const unranked = showMain ? result.logs.filter(function (l) { return l.unranked && !l.isChecklog; })
    .sort(function (a, b) { return a.call.full.localeCompare(b.call.full); }) : [];
  if (unranked.length) {
    title('■ 順位の対象外（' + unranked.length + '局）');
    const h = blank(); h[0] = '番号'; h[1] = '呼出符号'; h[2] = '種目'; h[3] = '総得点'; h[4] = '理由';
    headerRows.push(rows.length); rows.push(h);
    unranked.forEach(function (l, i) {
      const r = blank();
      r[0] = i + 1; r[1] = l.call.full; r[2] = l.categoryCode || ''; r[3] = l.post.total; r[4] = conditionReasonText(l, 'unranked');
      rows.push(r);
    });
    rows.push(blank());
  }
  // 順位の付かない局（開催部門のあるコンテストでは、最後に開催部門の分からない局）
  const others = options.part === 'clubs'
    ? [['■ 開催部門の分からない局（要確認）', result.logs.filter(function (l) { return l.sectionUnknown; })]]
    : [['■ 種目コードが種目表にない局（要確認）', result.logs.filter(function (l) { return !l.isChecklog && !l.category; })]];
  others.forEach(function (o) {
    if (!o[1].length) return;
    title(o[0] + '（' + o[1].length + '局）');
    header();
    o[1].forEach(function (l) {
      const r = line('', l, { qsos: l.post.qsos, points: l.post.points, multi: l.post.multi, total: l.post.total, last: l.lastValidMinutes }, false);
      if (l.isChecklog) { r[5] = ''; }
      r[0] = l.categoryCode;
      rows.push(r);
    });
    rows.push(blank());
  });
  return { rows: rows, titleRows: titleRows, headerRows: headerRows, awardRows: awardRows };
}

/** 参加の条件（H7）を満たさない局の理由の文（fail：'checklog' か 'unranked'）。いくつもあれば「・」でつなぐ（No.286） */
function conditionReasonText(l, fail) {
  return (l.entryConditionFailures || []).filter(function (f) { return f.fail === fail; })
    .map(function (f) { return f.publicText || f.text; }).join('・');
}

/**
 * 「審査結果」シートの表（buildRankingTable の rows。シートから読んだ文字でもよい）から、「確定結果」シートの中身を作る
 * （結果のページ src/result/ が読む。形は docs/指示書_結果の公開ページ.md の「2.」）。
 *   1行目：['確定日時', confirmedAt]
 *   2行目から：[行の種類, 表彰の種類, 賞の名前, …「審査結果」の表と同じ列]
 *     行の種類：見出し（「■」で始まる行）・列名・局・クラブ（列名に「登録番号」がある表の行）・文（「参加なし」など文字が1つだけの行）・空
 *     表彰の種類：「表彰」の列が空なら空、「表彰」なら 順位、ほかの文字（awardName。例：信越総合通信局長賞）なら 賞
 *     賞の名前：賞 のときの「表彰」の列の文字
 *   result（judgeContest の戻り値。なくてもよい）があれば、「■ チェックログ」の表の右の端に2列を足す（申し送り No.125。結果のページが使う）：
 *     「局の一覧の種目の変更」… 局の一覧の「種目の変更」が CHECKLOG ならその文字（ほかは空）
 *     「公開する理由」………… 局の一覧の「公開する理由」の文（そのまま。空なら空）
 *     列名の行に列の名前、局の行に中身。「審査結果」シートには、この2列は出さない
 * 戻り値は、どの行も同じ列の数にした2次元の配列
 */
/** 意見欄の希望（settingsCommentWish の値。L3。No.338）を表に出す文 */
const COMMENT_WISH_TEXT = { yes: '希望する', no: '希望しない', mount: '台紙も希望', '': '' };

const CONFIRMED_CHECKLOG_COLUMNS = ['局の一覧の種目の変更', '公開する理由'];

/**
 * 「公開ログ」シートの中身（交信ログの公開。申し送り No.186。docs/指示書_交信ログの公開.md の 5.）。
 * 結果ページ（Web担当）が、基本設定の「交信ログの公開」が「公開しない」でないときに、この表からその局の行だけを出す。
 * 確定のたびに、設定にかかわらず作る。元のログのファイルは結果ページでは開かない（個人の情報が出ないように）。
 *   入れる局：確定結果に載る局（種目の順位に入る局・チェックログの局。一部チェックログの局も）。種目表にない種目の局・
 *            開催部門の分からない局（どちらも「要確認」の一覧で、結果ではない）は入れない
 *   1行1交信。ログに書いてあった順。交信の行の値は、ログに書かれたまま（バンド・モードなども書かれた文字のまま）
 *   入れないもの：サマリーシートのすべて（名前・住所・メールアドレス・電話・運用地・意見・申告の得点など）、
 *                交信の行の「マルチ」「得点」の欄（参加者が書いたもの）、電力の記号
 *   審査の印：チェックコードを短い日本語に（PUBLIC_LOG_MARKS。呼出符号の誤りは「（正：JA0RL）」も付ける）。
 *            印がなくても相手局のログに見つからない交信は「相手局のログになし」（減点なし）。チェックログの局は「チェックログ」
 *   得点：その交信の審査後の点数（得点にならなければ 0）
 * 戻り値：見出しの行と交信の行の2次元の配列（どの行も文字）
 */
const PUBLIC_LOG_HEADER = ['呼出符号', '開催部門', '日時', 'バンド', 'モード', '相手局', '送ったRST', '送ったナンバー', '受けたRST', '受けたナンバー', '審査の印', '得点', '種目', 'SWLの相手局'];
const PUBLIC_LOG_MARKS = {
  D: '重複', X: '呼出符号の誤り', B: '無効な呼出符号', N: 'ナンバーの誤り', I: 'バンドの記載の誤り', A: '参加種目外',
  O: '対象外のバンド', T: '時間外', Q: '10分間ルール違反', C: 'チェックログ', V: '確かめられない受信', R: 'レピータの交信数の超過'
};

function buildPublicLog(result) {
  const rows = [PUBLIC_LOG_HEADER.slice()];
  const t = function (v) { return v == null ? '' : String(v).trim(); };
  result.logs.forEach(function (l) {
    if (l.sectionUnknown || (!l.isChecklog && !l.category)) return; // 結果に載らない局
    l.qsos.forEach(function (q) {
      const r = q.raw;
      let mark = '';
      if (l.isChecklog) mark = PUBLIC_LOG_MARKS.C;
      else if (q.code) {
        mark = q.code === 'B' && q.clubPartner ? '社団局との交信' : (PUBLIC_LOG_MARKS[q.code] || q.code); // 「社団局との交信」が「無効にする」の B（JA0-OSO。No.352）
        if (q.code === 'X') {
          const m = /照合では ([^\s）]+)）/.exec(q.reason || '');
          const ok = q.correctCall || (m ? m[1] : '');
          if (ok) mark += '（正：' + ok + '）';
        }
      } else if (q.nil) mark = '相手局のログになし';
      const points = q.valid ? (q.points != null ? q.points : pointsForBand(q.band || { name: q.bandName }, result.config)) : 0; // 審査の交信の点（得点の表。No.241）
      rows.push([l.call.full, l.section || '', (t(r.date) + ' ' + t(r.time)).trim(), t(r.band), t(r.mode), t(r.call),
        t(r.sentRst), t(r.sentNo), t(r.rcvdRst), t(r.rcvdNo), mark, String(points), l.categoryCode || '', // 種目：1局が2つ以上の種目に出るとき、エントリーを見分ける（No.211）
        l.isSwl ? t(r.swlPartner) : '']); // SWL の行（No.218）：「相手局」の列は送信局、「受けたRST・受けたナンバー」は聞いた送信局の RST とナンバー、この列は相手局
    });
  });
  return rows;
}

function buildConfirmedResult(values, confirmedAt, result) {
  const out = [];
  const extra = {}; // 呼出符号 → [種目の変更, 公開する理由]
  if (result) {
    result.logs.forEach(function (l) {
      const ch = result.config.checklogCodes.indexOf(l.listChange) >= 0 ? l.listChange : '';
      extra[l.call.full] = [ch, l.publicReason || (l.memorialChecklog ? l.committeeChecklog.publicReason : '')]; // 記念局は規約の理由（F5）
      // 参加の条件（H7）でチェックログにした局は「参加の条件」と条件の文（委員会の「公開する理由」があればそれ。No.286）
      if (l.checklogByCondition && !ch) extra[l.call.full] = ['参加の条件', l.publicReason || conditionReasonText(l, 'checklog')];
    });
  }
  let head = null, checklogTable = false, extraAt = 0;
  (values || []).forEach(function (r) {
    const cells = (r || []).map(function (v) { return v == null ? '' : String(v); });
    const filled = cells.filter(function (c) { return c.trim() !== ''; });
    let kind, award = '', prize = '';
    if (!filled.length) kind = '空';
    else if (/^■/.test(cells[0].trim())) { kind = '見出し'; head = null; checklogTable = /^■\s*チェックログ/.test(cells[0].trim()); }
    else if (cells[0] === '順位' || cells[0] === '番号') { kind = '列名'; head = cells; }
    else if (!head || filled.length === 1) kind = '文';
    else {
      kind = head.indexOf('登録番号') >= 0 ? 'クラブ' : '局';
      const mark = String(cells[head.indexOf('表彰')] || '').trim();
      if (mark === '表彰') award = '順位';
      else if (mark) { award = '賞'; prize = mark; }
    }
    if (result && checklogTable && (kind === '列名' || kind === '局')) {
      // 表の右の端（列名のある最後の列の右）に足す
      if (kind === '列名') { extraAt = head.length; while (extraAt > 0 && head[extraAt - 1].trim() === '') extraAt--; }
      const add = kind === '列名' ? CONFIRMED_CHECKLOG_COLUMNS : (extra[cells[head.indexOf('呼出符号')]] || ['', '']);
      add.forEach(function (v, k) { while (cells.length <= extraAt + k) cells.push(''); cells[extraAt + k] = v; });
    }
    out.push([kind, award, prize].concat(cells));
  });
  const width = Math.max(3, Math.max.apply(null, out.map(function (r) { return r.length; })));
  return [['確定日時', confirmedAt]].concat(out).map(function (r) {
    const x = r.slice(); while (x.length < width) x.push(''); return x;
  });
}

// ===== 31_lcrmail.js =====
/**
 * LCRのメール送信の中身（GASとNodeの両方で動く部分）
 *   ・送り先のメールアドレスを決める（サマリーのEMAIL欄を優先し、だめなら受付メールの送信元）
 *   ・「LCR送信」シートの行を、最新の審査結果（_LCRデータ.json）に合わせて作り直す
 * Gmail・ドライブ・スプレッドシートを使う部分は 97_gas_lcrmail.js にある。
 */

const LCRMAIL_STATUS = {
  PENDING: '未送信',
  SENT: '送信済み',
  SKIP: '送らない',       // 委員が選ぶ
  NOADDR: '送り先なし',   // EMAIL欄も受付メールもない（委員が「送り先の指定」に入れると未送信に戻る）
  PAPER: 'メールアドレスなし（紙ログ）', // 委員がフォームで入れた紙ログで、メールアドレスがない。委員会が郵送などで送る（申し送り No.39）
  FAILED: '送信できず'    // 自動ではやり直さない（委員が「未送信」に戻すと、もう一度送る）
};

const LCRMAIL_HEADER = ['呼出符号', '種目', '送り先', '送り先の根拠', '送り先の指定', '状態', '送信日時', 'メモ', 'LCRファイル名'];
const LC = {}; LCRMAIL_HEADER.forEach(function (h, i) { LC[h] = i; });
// 受付履歴の送信元が、メールアドレスのない紙ログ（受付が「紙ログ（郵送）」と書く。05_intake.js）
const LCRMAIL_PAPER_SENDER_RE = /^紙ログ/;

/** 文字列から最初のメールアドレスを取り出す（全角は半角にする）。なければ '' */
function pickEmail(s) {
  const t = toHankaku(s).replace(/[　\s]+/g, ' ');
  const m = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/.exec(t);
  return m ? m[0] : '';
}

/**
 * 送り先を決める。
 *   item   : {email(サマリーのEMAIL欄), sender(受付メールの送信元。なければ '')}
 *   manual : 「送り先の指定」の欄（入っていれば最優先）
 * 戻り値: {to, how, paper}。paper は、送り先がなく、受付履歴の送信元が紙ログ（メールアドレスなし）のとき true
 * Webで提出されたログは、送信元が入力されたメールアドレスだけなので、そのまま送り先にできる
 */
function chooseLcrAddress(item, manual) {
  const m = pickEmail(manual);
  if (m) return { to: m, how: '委員が指定' };
  if (String(manual || '').trim()) return { to: '', how: '指定のアドレスが読めません' };
  const e = pickEmail(item.email);
  if (e) return { to: e, how: 'EMAIL欄' + (String(item.email).trim() !== e ? '（書き方を直して使用）' : '') };
  const s = pickEmail(item.sender);
  if (s) return { to: s, how: '受付メールの送信元' + (String(item.email || '').trim() ? '（EMAIL欄が読めないため）' : '（EMAIL欄が空のため）') };
  if (LCRMAIL_PAPER_SENDER_RE.test(String(item.sender || '').trim())) {
    return { to: '', how: '紙ログ（メールアドレスがありません。郵送などで送ってください）', paper: true };
  }
  return { to: '', how: 'EMAIL欄も受付メールもありません' };
}

/**
 * 「LCR送信」シートの行を作り直す。
 *   items : _LCRデータ.json の items（{name, call, category, email, sender}）
 *   old   : 今のシートの行（LCRMAIL_HEADER の並び。表示どおりの文字列）
 * 決まり：
 *   ・LCRファイル名で前の行と対応づけ、状態・送信日時・送り先の指定・メモは引き継ぐ
 *   ・「送り先なし」だった行に送り先ができれば「未送信」に戻す。送り先がなくなれば「送り先なし」
 *     （紙ログでメールアドレスがないときは「メールアドレスなし（紙ログ）」。扱いは「送り先なし」と同じ）
 *   ・今の審査結果にない行は、送信済みのものだけ残し、メモに印を付ける（それ以外は消す）
 * 戻り値: 2次元配列（見出しを除く）
 */
function mergeLcrMailRows(items, old) {
  const byName = {};
  (old || []).forEach(function (r) { if (r[LC['LCRファイル名']]) byName[r[LC['LCRファイル名']]] = r; });
  const used = {};
  const GONE = '（今の審査結果にはありません）';
  const rows = items.map(function (it) {
    const prev = byName[it.name];
    used[it.name] = true;
    const manual = prev ? prev[LC['送り先の指定']] : '';
    const a = chooseLcrAddress(it, manual);
    const noAddr = a.paper ? LCRMAIL_STATUS.PAPER : LCRMAIL_STATUS.NOADDR;
    let status = prev ? String(prev[LC['状態']] || '').trim() : '';
    if (!status || status === LCRMAIL_STATUS.NOADDR || status === LCRMAIL_STATUS.PAPER) status = a.to ? LCRMAIL_STATUS.PENDING : noAddr;
    else if (!a.to && status === LCRMAIL_STATUS.PENDING) status = noAddr;
    const memo = prev ? String(prev[LC['メモ']] || '').replace(GONE, '') : '';
    const r = [];
    r[LC['呼出符号']] = it.call; r[LC['種目']] = it.category || ''; r[LC['送り先']] = a.to; r[LC['送り先の根拠']] = a.how;
    r[LC['送り先の指定']] = manual || ''; r[LC['状態']] = status; r[LC['送信日時']] = prev ? prev[LC['送信日時']] : '';
    r[LC['メモ']] = memo; r[LC['LCRファイル名']] = it.name;
    return r;
  });
  (old || []).forEach(function (r) {
    const name = r[LC['LCRファイル名']];
    if (!name || used[name] || String(r[LC['状態']]).indexOf(LCRMAIL_STATUS.SENT) !== 0) return;
    const c = r.slice();
    if (String(c[LC['メモ']] || '').indexOf(GONE) < 0) c[LC['メモ']] = String(c[LC['メモ']] || '') + GONE;
    rows.push(c);
  });
  return rows;
}
// ===== 32_guidemail.js =====
/**
 * 前年の参加者への案内メールの中身（GASとNodeの両方で動く部分）
 *   ・前の年の「受付履歴」から、送る局の一覧（1局1通）を作る
 *   ・「案内メール」シートの行に、足りない局だけ足す（送信済み・「送る／送らない」の選びは消さない）
 * Gmail・スプレッドシートを使う部分は 99_gas_guidemail.js にある。全体の決まりは docs/指示書_案内メール.md
 */

const GUIDE_HEADER = ['呼出符号', '送り先', '送る／送らない', '状態'];
const GC = {}; GUIDE_HEADER.forEach(function (h, i) { GC[h] = i; });
const GUIDE_SEND = '送る';
const GUIDE_SKIP = '送らない';
const GUIDE_STATUS = {
  PENDING: '未送信',
  SENT: '送信済み',     // 「送信済み 2027-04-01 10:00」のように日時を付ける
  FAILED: '送信できず'  // 「送信できず：理由」。自動ではやり直さない（委員が「未送信」に戻すと、もう一度送る）
};

/** 呼出符号を局ごとにまとめるときの印（移動の「/0」などを除く。JA0RL/0 → JA0RL） */
function guideStationKey(call) {
  const c = normalizeCall(call);
  return c.base || c.full;
}

/**
 * 前の年の「受付履歴」の行から、案内を送る局の一覧を作る。
 *   rows : [{call, sender, adopted}]（adopted は「採用」の列が ◯ のとき true）
 * 決まり：採用の局だけ。送信元にメールアドレスがない行（紙ログ（郵送）など）は入れない。
 *         同じ局は1通（後の行のアドレスを使う）。並びは最初に出てきた順
 * 戻り値: [{call, to}]（call は移動の表示を除いた呼出符号）
 */
function guideStationsFromIntake(rows) {
  const byKey = {}, order = [];
  (rows || []).forEach(function (r) {
    if (!r.adopted) return;
    const to = pickEmail(r.sender);
    const key = guideStationKey(r.call);
    if (!to || !key) return;
    if (!byKey[key]) order.push(key);
    byKey[key] = { call: key, to: to };
  });
  return order.map(function (k) { return byKey[k]; });
}

/**
 * 「案内メール」シートの行に、一覧の局のうち、まだない局だけを足す。
 *   stations : guideStationsFromIntake の戻り値
 *   old      : 今のシートの行（GUIDE_HEADER の並び。表示どおりの文字列）。そのまま残す
 *   prevSkip : 前の年の「案内メール」シートで「送らない」にした局の印（guideStationKey）の一覧。足す局の初めの値を「送らない」にする
 * 戻り値: {rows（見出しを除く）, added（足した局の数）}
 */
function mergeGuideRows(stations, old, prevSkip) {
  const rows = (old || []).map(function (r) { return r.slice(); });
  const have = {};
  rows.forEach(function (r) { have[guideStationKey(r[GC['呼出符号']])] = true; });
  const skip = {};
  (prevSkip || []).forEach(function (k) { skip[k] = true; });
  let added = 0;
  (stations || []).forEach(function (s) {
    if (have[s.call]) return;
    have[s.call] = true;
    const r = [];
    r[GC['呼出符号']] = s.call; r[GC['送り先']] = s.to;
    r[GC['送る／送らない']] = skip[s.call] ? GUIDE_SKIP : GUIDE_SEND;
    r[GC['状態']] = GUIDE_STATUS.PENDING;
    rows.push(r);
    added++;
  });
  return { rows: rows, added: added };
}

/** この行に送るか（「送る」で、状態が空か「未送信」、送り先がある） */
function isGuideTarget(r) {
  const st = String(r[GC['状態']] || '').trim();
  return String(r[GC['送る／送らない']] || '').trim() !== GUIDE_SKIP && (st === '' || st === GUIDE_STATUS.PENDING) &&
    !!pickEmail(r[GC['送り先']]);
}

function guideStats(rows) {
  const st = { total: rows.length, sent: 0, pending: 0, skip: 0, failed: 0 };
  rows.forEach(function (r) {
    const s = String(r[GC['状態']] || '').trim();
    if (s.indexOf(GUIDE_STATUS.SENT) === 0) st.sent++;
    else if (String(r[GC['送る／送らない']] || '').trim() === GUIDE_SKIP) st.skip++;
    else if (s.indexOf(GUIDE_STATUS.FAILED) === 0) st.failed++;
    else if (isGuideTarget(r)) st.pending++;
  });
  return st;
}

function guideStatsText(st) {
  return '全 ' + st.total + ' 局：送信済み ' + st.sent + '、未送信 ' + st.pending + '、送らない ' + st.skip + '、送信できず ' + st.failed;
}

/** 文面の中で使っている差し込み（{…}）のうち、値が空のものの名前 */
function emptyTemplateVars(texts, vars) {
  const out = [];
  texts.join('\n').replace(/\{([^{}]+)\}/g, function (m, k) {
    if (Object.prototype.hasOwnProperty.call(vars, k) && !String(vars[k] || '').trim() && out.indexOf(k) < 0) out.push(k);
    return m;
  });
  return out;
}
// ===== 33_certificate.js =====
/**
 * 参加証の中身（GASとNodeの両方で動く部分。メール送信担当）
 *   ・「確定結果」シートの表から、参加証を作る局の一覧と、局ごとの種目・得点・順位を読む
 *   ・見本の差し込み口（{呼出符号} など）に入れる値を作る。{得点|―} のように書くと、空のときに「―」が入る
 *   ・「参加証の見本を作る」で使う、ハガキの大きさの見本のファイル（.pptx）の中身を作る
 *   ・「参加証送信」シートの行を、局の一覧に合わせて作り直す
 * Googleスライド・ドライブ・Gmail を使う部分は 94_gas_certificate.js にある。全体の決まりは docs/指示書_参加証.md
 */

const CERT_STATUS = {
  PENDING: '未送信',
  SENT: '送信済み',     // 「送信済み 2026-06-20 10:00」のように日時を付ける
  SKIP: '送らない',     // 委員が選ぶ
  NOADDR: '送り先なし', // 委員が「送り先の指定」に入れると未送信に戻る
  PAPER: 'メールアドレスなし（紙ログ）', // 送らない。PDFは「参加証」フォルダにあるので、委員会が印刷などで扱う
  FAILED: '送信できず'  // 「送信できず：理由」。自動ではやり直さない（委員が「未送信」に戻すと、もう一度送る）
};
// 開催部門：新潟の「7MHz部門」など。開催部門のあるコンテストは、同じ局が開催部門ごとに1行（参加証も1枚ずつ。申し送り No.147）。なければ空
// 種目：1局が2つ以上の種目に出るコンテスト（「1局が出せる種目の数」が2以上）で、エントリーの種目コード。同じ局がエントリーごとに1行（No.212）。ほかは空
const CERTMAIL_HEADER = ['呼出符号', '送り先', '送り先の根拠', '送り先の指定', '状態', 'メモ', '開催部門', '種目'];
const CC = {}; CERTMAIL_HEADER.forEach(function (h, i) { CC[h] = i; });

/**
 * 参加証のPDFのファイル名：「JA0RL.pdf」、開催部門があれば「JA0RL_7MHz部門.pdf」（ファイル名に使えない文字は「_」）。
 * entry：1局が2つ以上の種目に出るコンテストのエントリーの種目コード。あれば「JA0RL_NCHF.pdf」（No.212）
 */
function certFileName(call, section, entry) {
  const part = function (x) { return String(x).replace(/[\/\\:*?"<>|\s]/g, '_'); };
  return part(call) + (section ? '_' + part(section) : '') + (entry ? '_' + part(entry) : '') + '.pdf';
}

/** 1局が2つ以上の種目に出るコンテスト（「1局が出せる種目の数」が2以上）か。LCR・参加証をエントリー（種目）ごとに分ける（No.212） */
function multiEntryContest(cfg) {
  return Number(cfg && cfg.entriesPerStation || 1) > 1;
}

/**
 * 「確定結果」シートの値（2次元の配列。1行目は ['確定日時', 日時]）から、参加証を作る局の一覧を作る。
 *   cfg : 規約の設定（種目コード・種目名、電信部門などの名前に使う）
 * 決まり：
 *   ・種目ごとの表に出ている局：種目・総得点・順位（「3位（12局中）」）
 *   ・電信部門・ジュニア部門の表に出ている局：そのほかの順位（「電信部門（長野県）2位」）
 *   ・エリア別・都府県別の1位の表で表彰の局：そのほかの順位（「エリア別1位（1エリア）」「都府県別1位（静岡県）」。F3）
 *   ・チェックログの表にだけ出ている局：種目名は「チェックログ」、得点・順位は空（一部チェックログの局は、種目の表のほうを使う）
 *   ・局長賞・特別賞（局の一覧の「特別賞」）などの賞の表・登録クラブ対抗は使わない（参加証は表彰ではないため）
 *   ・開催部門のあるコンテスト（新潟）：「■ 7MHz部門」の見出しの行（中に表はない）から次の開催部門の見出しまでが、その開催部門。
 *     局は「局と開催部門」ごとに1つ（3つの開催部門に出た局は3つ。参加証も3枚）。開催部門の分からない局の表は使わない
 *   ・1局が2つ以上の種目に出るコンテスト（multiEntryContest）：局は、さらにエントリー（種目コード）ごとに1つ。
 *     電信部門などの表の行は、その行の「種目」の列でエントリーを決める（No.212）
 * 戻り値: {confirmedAt, stations: [{call, section, entry, code, catName, checklog, total, qsos, multi, rank, count, others: [文字]}]}。
 *         entry はエントリーの種目コード（1局1種目のコンテストは ''）。
 *         確定していなければ confirmedAt は ''
 */
function certStationsFromConfirmed(values, cfg) {
  const out = { confirmedAt: '', stations: [] };
  if (!values || !values.length || String(values[0][0]).trim() !== '確定日時') return out;
  out.confirmedAt = String(values[0][1] || '').trim();
  if (!out.confirmedAt) return out;
  const catName = {};
  (cfg.categories || []).forEach(function (c) { catName[c.code] = c.name; });
  const sideNames = (cfg.divisions || []).concat(cfg.entryDivisions || []).map(function (d) { return d.name; });
  const sectionNames = (cfg.sections || []).map(function (x) { return x.name; });
  const byKey = {};
  const multiEntry = multiEntryContest(cfg);
  const party = !settingsRanked(cfg); // 順位を付けないコンテスト（QSO パーティー形式。No.340）
  let section = ''; // 今読んでいる開催部門（開催部門のないコンテストは ''）
  const station = function (call, entry) {
    const key = section + '|' + call + '|' + entry;
    if (!byKey[key]) {
      byKey[key] = { call: call, section: section, entry: entry, code: '', catName: '', checklog: false, inCategory: false, total: '', qsos: '', multi: '', rank: '', count: '', others: [] };
      out.stations.push(byKey[key]);
    }
    return byKey[key];
  };
  let sec = null, head = null;
  values.slice(1).forEach(function (r) {
    const kind = String(r[0] || '').trim();
    const cells = r.slice(3).map(function (v) { return v == null ? '' : String(v).trim(); });
    if (kind === '見出し') {
      // 「■ NNSM　長野県内局 個人 マルチバンド（12局・3位まで表彰）」「■ 電信部門（長野県）（1局・…）」「■ チェックログ（2局）」
      const t = cells[0].replace(/^■\s*/, '');
      const m = /^(.*?)（(\d+)局/.exec(t);
      const parts = (m ? m[1] : t).split('　');
      const label = parts[0].trim();
      const headName = parts.slice(1).join('　').trim(); // 見出しの「　」の後ろの種目名
      const count = m ? m[2] : '';
      if (sectionNames.indexOf(t.trim()) >= 0) { section = t.trim(); sec = null; head = null; return; } // 「■ 7MHz部門」（No.150）
      // エリア別・都府県別の1位の表（「■ XA（1エリア）　…　エリア別（…）」「■ XA（静岡県）　…　都府県別（…）」）。表彰の局を「そのほかの順位」に出す（F3。No.226・No.228）
      const fm = /^(.+?)（(.+)）$/.exec(label);
      if (/^チェックログ/.test(label)) sec = { type: 'checklog' };
      else if (fm && catName[fm[1]] !== undefined && /(エリア別|都府県別)/.test(headName)) sec = { type: 'first', code: fm[1], where: fm[2] };
      else if (catName[label] !== undefined) sec = { type: 'category', code: label, name: headName, count: count };
      // 電信部門・ジュニア部門の表は「電信部門（長野県）」のように、名前そのものか「名前（…）」のときだけ。
      // 委員会が付ける特別賞（例「電信部門奨励賞」）の表と取り違えないように（申し送り No.143）
      else if (sideNames.some(function (n) { return label === n || label.indexOf(n + '（') === 0; })) sec = { type: 'side', label: label };
      else if (/種目表にない/.test(t)) sec = { type: 'unknown' };
      else if (/^順位の対象外/.test(label)) sec = { type: 'unranked' }; // 参加の条件を満たさず順位の対象外にした局（上川宗谷など。H7。No.286・No.290）
      else sec = null; // 局長賞などの賞の表・登録クラブ対抗
      head = null;
      return;
    }
    if (kind === '列名') { head = cells; return; }
    if (kind !== '局' || !sec || !head) return;
    const col = function (h) { const i = head.indexOf(h); return i < 0 ? '' : cells[i] || ''; };
    const call = col('呼出符号');
    if (!call) return;
    const s = station(call, multiEntry ? (sec.type === 'category' || sec.type === 'first' ? sec.code : col('種目')) : '');
    if (sec.type === 'category') {
      s.inCategory = true; s.checklog = false;
      s.code = sec.code;
      // 種目名は見出しの名前を使う。同じ種目コードが管内局の種目と管外局の種目の2つにあると、コードだけでは決まらないため（申し送り No.206・No.208）
      s.catName = sec.name || catName[sec.code] || '';
      // AJD 部門（島根の 1D・1H）の表は「総得点」の代わりに「完成時刻」（未完成の局は「未完成（3・7エリアがない）」で順位は空。No.237・No.239）
      s.ajd = head.indexOf('完成時刻') >= 0;
      s.total = s.ajd ? col('完成時刻') : col('総得点'); s.qsos = col('交信局数'); s.multi = col('マルチ');
      s.rank = col('順位'); s.count = sec.count;
      // 順位を付けないコンテスト（QSO パーティー形式。L1〜L3。No.340）の表は「番号・呼出符号・交信局数・運用日数・意見欄の希望・要確認・種目・表彰」。
      // 「表彰」は当たった賞の名前を「、」でつないだもの（「参加証、10局賞」）。順位・総得点はない
      if (party) {
        s.party = true; s.rank = ''; s.count = ''; s.opDays = col('運用日数'); s.wish = col('意見欄の希望');
        s.prizes = col('表彰').split('、').map(function (x) { return x.trim(); }).filter(String);
      }
    } else if (sec.type === 'side') {
      if (col('順位')) s.others.push(sec.label + col('順位') + '位');
    } else if (sec.type === 'first') {
      if (col('表彰')) s.others.push(col('表彰') + '（' + sec.where + '）'); // 「エリア別1位（1エリア）」「都府県別1位（静岡県）」
    } else if (sec.type === 'checklog') {
      if (!s.inCategory) s.checklog = true;
    } else if (sec.type === 'unranked' && !s.inCategory) {
      // 順位なしの参加証（No.290）：種目・総得点は表の値、順位は空（見本では「―」）。種目名は規約の種目名
      s.code = col('種目'); s.catName = catName[s.code] || ''; s.total = col('総得点'); s.rank = ''; s.count = '';
    } else if (sec.type === 'unknown' && !s.inCategory) {
      s.code = col('種目'); s.total = col('総得点'); s.qsos = col('交信局数'); s.multi = col('マルチ');
    }
  });
  out.stations.forEach(function (s) {
    if (s.checklog) { s.code = ''; s.catName = 'チェックログ'; s.total = ''; s.qsos = ''; s.multi = ''; s.rank = ''; s.count = ''; s.prizes = []; }
    delete s.inCategory;
  });
  // 順位を付けないコンテスト（No.340）：「規約_賞」に行があれば、参加証を作って送るのは、参加証を送る賞（参加証・電子のステッカーなど）に当たった局だけ
  // （参加証を送る賞が1つもなければ、どの局にも作らない。JAG の紙のステッカーは委員が手で送る）。
  // 「規約_意見欄の希望」に行があれば、そのうち意見欄で希望した局（「希望する」「台紙も希望」）だけ。外した局は out.skipped に理由と並べる
  out.skipped = [];
  if (party) {
    const sendNames = (cfg.prizes || []).filter(function (x) { return x.sendCertificate; }).map(function (x) { return x.name; });
    const byPrize = (cfg.prizes || []).length > 0;
    const byWish = (cfg.commentWishes || []).length > 0;
    out.stations = out.stations.filter(function (s) {
      const prizes = s.prizes || [];
      let why = '';
      if (byPrize && !sendNames.length) why = '「規約_賞」に参加証を送る賞がない';
      else if (byPrize && !prizes.some(function (n) { return sendNames.indexOf(n) >= 0; })) why = '参加証を送る賞（' + sendNames.join('・') + '）に当たっていない';
      else if (byWish && [COMMENT_WISH_TEXT.yes, COMMENT_WISH_TEXT.mount].indexOf(s.wish || '') < 0) why = '意見欄で希望していない' + (s.wish ? '（' + s.wish + '）' : '');
      if (why) out.skipped.push({ call: s.call, reason: why });
      return !why;
    });
  }
  return out;
}

/** '2026-05-09 21:00' の並び（periods）から「2026年5月9日 21:00 ～ 5月10日 12:00」。endExclusive（時報まで）なら「12:00（時報まで）」 */
function certPeriodText(periods, endExclusive) {
  const j = function (s, withYear) {
    const m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})\s+(\d{1,2}:\d{2})/.exec(String(s).trim());
    return m ? (withYear ? m[1] + '年' : '') + (+m[2]) + '月' + (+m[3]) + '日 ' + m[4] : String(s);
  };
  return (periods || []).map(function (p) {
    const sameYear = String(p.start).substring(0, 4) === String(p.end).substring(0, 4);
    return j(p.start, true) + ' ～ ' + j(p.end, !sameYear) + (endExclusive ? '（時報まで）' : '');
  }).join('、');
}

/** 'yyyy-MM-dd' などから「2026年6月20日」 */
function certDateText(s) {
  const m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(String(s).trim());
  return m ? m[1] + '年' + (+m[2]) + '月' + (+m[3]) + '日' : String(s);
}

/**
 * 1局分の差し込みの値。
 *   s      : certStationsFromConfirmed の stations の1つ
 *   name   : 氏名（サマリーのNAME）
 *   common : {コンテスト名, 開催回, 開催期間, 主催者, 発行日}
 */
function certVars(s, name, common) {
  const v = {
    '呼出符号': s.call, '氏名': name || '', '種目コード': s.code, '種目名': s.catName,
    '種目': (s.code + ' ' + s.catName).trim(),
    '得点': s.total, '交信局数': s.qsos, 'マルチ': s.multi,
    '得点の見出し': s.ajd ? '完成時刻' : '総 得 点', // AJD 部門は {得点} に完成時刻が入る（No.237）
    '順位': s.rank ? s.rank + '位' + (s.count ? '（' + s.count + '局中）' : '') : '',
    '順位の見出し': '順　　位',
    'そのほかの順位': s.others.join('、'),
    '賞': (s.prizes || []).join('、'), '運用日数': s.opDays || ''
  };
  // 順位を付けないコンテスト（QSO パーティー形式。No.340）：得点の欄は交信局数、順位の欄は当たった賞の名前（段階の賞状は「10局賞」など）
  if (s.party) {
    v['得点の見出し'] = '交信局数'; v['得点'] = s.qsos ? s.qsos + ' 局' : '';
    v['順位の見出し'] = '表　　彰'; v['順位'] = v['賞'];
  }
  Object.keys(common || {}).forEach(function (k) { v[k] = common[k]; });
  v['部門'] = s.section || ''; // 開催部門名（新潟の「7MHz部門」など。なければ空。申し送り No.147）
  return v;
}

/** 文の中の差し込み口を置き換える。{名前|空のときの文字} も使える。知らない名前はそのまま残す */
function fillCertText(text, vars) {
  return String(text).replace(/\{([^{}|]+)(?:\|([^{}]*))?\}/g, function (m, k, dflt) {
    if (!Object.prototype.hasOwnProperty.call(vars, k)) return m;
    const v = String(vars[k] == null ? '' : vars[k]);
    return v.trim() === '' && dflt !== undefined ? dflt : v;
  });
}

/** 文の中の差し込み口（{呼出符号}、{得点|―} など）を、書かれたままの形で集める */
function certPlaceholders(text) {
  const out = [];
  String(text).replace(/\{[^{}]+\}/g, function (m) { if (out.indexOf(m) < 0) out.push(m); return m; });
  return out;
}

// ------------------------------------------------------------------ 見本のファイル（.pptx）
// ハガキ（100×148mm）。1mm ＝ 36000（.pptx の長さの単位）
const CERT_MM = 36000;
const CERT_FONT = 'Noto Serif JP';
// 見本の文字の箱：[上からの位置mm, 高さmm, 文字の大きさpt, 太字, 寄せ（ctr・l・r）, 文（行ごと）]。左右は用紙の幅いっぱい（余白あり）
const CERT_SAMPLE_BOXES = {
  縦: { w: 100, h: 148, side: 10, boxes: [
    [10, 16, 28, true, 'ctr', ['参　加　証']],
    [31, 7, 12, false, 'ctr', ['{コンテスト名} {部門}']],
    [38, 6, 8, false, 'ctr', ['{開催期間}']],
    [50, 12, 24, true, 'ctr', ['{呼出符号}']],
    [63, 8, 13, false, 'ctr', ['{氏名} 様']],
    [77, 28, 10, false, 'l', ['参加種目　{種目}', '{得点の見出し}　{得点|―}', '{順位の見出し}　{順位|―}', '　　　　　{そのほかの順位}']],
    [108, 10, 9, false, 'ctr', ['上記のとおり本コンテストに参加されたことを', '証明します。']],
    [122, 6, 10, false, 'r', ['{発行日}']],
    [130, 8, 11, false, 'r', ['{主催者}']]
  ] },
  横: { w: 148, h: 100, side: 14, boxes: [
    [6, 13, 24, true, 'ctr', ['参　加　証']],
    [20, 7, 12, false, 'ctr', ['{コンテスト名} {部門}']],
    [27, 5, 8, false, 'ctr', ['{開催期間}']],
    [34, 11, 22, true, 'ctr', ['{呼出符号}']],
    [45, 7, 12, false, 'ctr', ['{氏名} 様']],
    [55, 22, 10, false, 'l', ['参加種目　{種目}', '{得点の見出し}　{得点|―}', '{順位の見出し}　{順位|―}', '　　　　　{そのほかの順位}']],
    [77, 5, 9, false, 'ctr', ['上記のとおり本コンテストに参加されたことを証明します。']],
    [84, 5, 10, false, 'r', ['{発行日}']],
    [90, 6, 11, false, 'r', ['{主催者}']]
  ] }
};

function certXmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * ハガキの大きさの見本の .pptx の中身（ファイル名と文字の並び）。GASでは Utilities.zip で1つにまとめ、
 * Googleスライドに変えて取り込む（Googleスライドは、プログラムからはページの大きさを決められないため）。
 *   orient : '縦' か '横'
 * 戻り値: [{name, content}]
 */
function certSamplePptxParts(orient) {
  const L = CERT_SAMPLE_BOXES[orient] || CERT_SAMPLE_BOXES['縦'];
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const rels = function (list) {
    return X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      list.map(function (x, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + REL + x[0] + '" Target="' + x[1] + '"/>'; }).join('') + '</Relationships>';
  };
  const grp = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const ct = 'application/vnd.openxmlformats-officedocument.';
  const shapes = L.boxes.map(function (b, i) {
    const runs = b[5].map(function (line) {
      return '<a:p><a:pPr algn="' + b[4] + '"/><a:r><a:rPr lang="ja-JP" sz="' + (b[2] * 100) + '"' + (b[3] ? ' b="1"' : '') + '>' +
        '<a:latin typeface="' + CERT_FONT + '"/><a:ea typeface="' + CERT_FONT + '"/></a:rPr><a:t>' + certXmlEscape(line) + '</a:t></a:r></a:p>';
    }).join('');
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + (i + 2) + '" name="TextBox ' + (i + 1) + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="' + (L.side * CERT_MM) + '" y="' + (b[0] * CERT_MM) + '"/><a:ext cx="' + ((L.w - L.side * 2) * CERT_MM) + '" cy="' + (b[1] * CERT_MM) + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>' + runs + '</p:txBody></p:sp>';
  }).join('');
  const color = function (n, v) { return '<a:' + n + '><a:srgbClr val="' + v + '"/></a:' + n + '>'; };
  const fill3 = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const theme = X + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Certificate"><a:themeElements>' +
    '<a:clrScheme name="Certificate"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
    color('dk2', '1F1F1F') + color('lt2', 'EEEEEE') + color('accent1', '4472C4') + color('accent2', 'ED7D31') + color('accent3', 'A5A5A5') +
    color('accent4', 'FFC000') + color('accent5', '5B9BD5') + color('accent6', '70AD47') + color('hlink', '0563C1') + color('folHlink', '954F72') + '</a:clrScheme>' +
    '<a:fontScheme name="Certificate"><a:majorFont><a:latin typeface="' + CERT_FONT + '"/><a:ea typeface="' + CERT_FONT + '"/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="' + CERT_FONT + '"/><a:ea typeface="' + CERT_FONT + '"/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Certificate"><a:fillStyleLst>' + fill3 + fill3 + fill3 + '</a:fillStyleLst>' +
    '<a:lnStyleLst>' + [6350, 12700, 19050].map(function (w) { return '<a:ln w="' + w + '">' + fill3 + '</a:ln>'; }).join('') + '</a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst>' + fill3 + fill3 + fill3 + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  return [
    { name: '[Content_Types].xml', content: X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="' + ct + 'presentationml.presentation.main+xml"/>' +
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="' + ct + 'presentationml.slideMaster+xml"/>' +
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="' + ct + 'presentationml.slideLayout+xml"/>' +
      '<Override PartName="/ppt/slides/slide1.xml" ContentType="' + ct + 'presentationml.slide+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="' + ct + 'theme+xml"/></Types>' },
    { name: '_rels/.rels', content: rels([['officeDocument', 'ppt/presentation.xml']]) },
    { name: 'ppt/presentation.xml', content: X + '<p:presentation ' + NS + '>' +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>' +
      '<p:sldSz cx="' + (L.w * CERT_MM) + '" cy="' + (L.h * CERT_MM) + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>' },
    { name: 'ppt/_rels/presentation.xml.rels', content: rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ['slide', 'slides/slide1.xml'], ['theme', 'theme/theme1.xml']]) },
    { name: 'ppt/slideMasters/slideMaster1.xml', content: X + '<p:sldMaster ' + NS + '><p:cSld><p:spTree>' + grp + '</p:spTree></p:cSld>' +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>' },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', content: rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']]) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', content: X + '<p:sldLayout ' + NS + ' type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>' + grp +
      '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>' },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', content: rels([['slideMaster', '../slideMasters/slideMaster1.xml']]) },
    { name: 'ppt/slides/slide1.xml', content: X + '<p:sld ' + NS + '><p:cSld><p:spTree>' + grp + shapes +
      '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>' },
    { name: 'ppt/slides/_rels/slide1.xml.rels', content: rels([['slideLayout', '../slideLayouts/slideLayout1.xml']]) },
    { name: 'ppt/theme/theme1.xml', content: theme }
  ];
}

// ------------------------------------------------------------------ 「参加証送信」シート
/**
 * 「参加証送信」シートの行を作り直す。
 *   items : [{call, section(開催部門名。なければ ''), entry(エントリーの種目コード。なければ ''), email(サマリーのEMAIL欄), sender(受付履歴の送信元)}]（確定結果の局の順）
 *   old   : 今のシートの行（CERTMAIL_HEADER の並び）
 * 決まり：呼出符号で前の行と対応づけ、送り先の指定・状態・メモは引き継ぐ。送り先の決め方はLCRと同じ（chooseLcrAddress）。
 *         今の確定結果にない行は、送信済みのものだけ残す
 */
function mergeCertMailRows(items, old) {
  // 行は「呼出符号＋開催部門＋エントリーの種目」で見分ける（開催部門・エントリーのないコンテストは空なので、今までどおり呼出符号だけ）
  const keyOf = function (call, section, entry) { return String(call) + '|' + String(section || '') + '|' + String(entry || ''); };
  const byCall = {};
  (old || []).forEach(function (r) { if (r[CC['呼出符号']]) byCall[keyOf(r[CC['呼出符号']], r[CC['開催部門']], r[CC['種目']])] = r; });
  const used = {};
  const GONE = '（今の確定結果にはありません）';
  const rows = items.map(function (it) {
    const key = keyOf(it.call, it.section, it.entry);
    const prev = byCall[key];
    used[key] = true;
    const manual = prev ? String(prev[CC['送り先の指定']] || '') : '';
    const a = chooseLcrAddress(it, manual);
    const noAddr = a.paper ? CERT_STATUS.PAPER : CERT_STATUS.NOADDR;
    let status = prev ? String(prev[CC['状態']] || '').trim() : '';
    if (!status || status === CERT_STATUS.NOADDR || status === CERT_STATUS.PAPER) status = a.to ? CERT_STATUS.PENDING : noAddr;
    else if (!a.to && status === CERT_STATUS.PENDING) status = noAddr;
    const r = [];
    r[CC['呼出符号']] = it.call; r[CC['送り先']] = a.to; r[CC['送り先の根拠']] = a.how; r[CC['送り先の指定']] = manual;
    r[CC['状態']] = status; r[CC['メモ']] = prev ? String(prev[CC['メモ']] || '').replace(GONE, '') : '';
    r[CC['開催部門']] = it.section || ''; r[CC['種目']] = it.entry || '';
    return r;
  });
  (old || []).forEach(function (r) {
    const call = r[CC['呼出符号']];
    if (!call || used[keyOf(call, r[CC['開催部門']], r[CC['種目']])] || String(r[CC['状態']]).indexOf(CERT_STATUS.SENT) !== 0) return;
    const c = r.slice();
    while (c.length < CERTMAIL_HEADER.length) c.push('');
    if (String(c[CC['メモ']] || '').indexOf(GONE) < 0) c[CC['メモ']] = String(c[CC['メモ']] || '') + GONE;
    rows.push(c);
  });
  return rows;
}

function certMailStats(rows) {
  const st = { total: rows.length, sent: 0, pending: 0, skip: 0, noaddr: 0, paper: 0, failed: 0 };
  rows.forEach(function (r) {
    const s = String(r[CC['状態']] || '').trim();
    if (s.indexOf(CERT_STATUS.SENT) === 0) st.sent++;
    else if (s === CERT_STATUS.PENDING) st.pending++;
    else if (s === CERT_STATUS.SKIP) st.skip++;
    else if (s === CERT_STATUS.NOADDR) st.noaddr++;
    else if (s === CERT_STATUS.PAPER) st.paper++;
    else if (s.indexOf(CERT_STATUS.FAILED) === 0) st.failed++;
  });
  return st;
}

function certMailStatsText(st) {
  return '全 ' + st.total + ' 局：送信済み ' + st.sent + '、未送信 ' + st.pending + '、送らない ' + st.skip +
    '\n送り先なし ' + st.noaddr + '、送信できず ' + st.failed +
    (st.paper ? '\nメールアドレスなし（紙ログ） ' + st.paper + '（メールでは送りません。PDFは「参加証」フォルダにあるので、印刷などで送ってください）' : '');
}
// ===== 90_gas_main.js =====
/**
 * スプレッドシートから使うための入口（GAS専用。Node.jsのテストでは使わない）
 *
 * スプレッドシートを開くと、メニューに「コンテスト審査」が出る。
 *   1. 初期設定（シートを作る）
 *   規約のファイルを開く・設定の読み込みを確かめる … 92_gas_settings.js
 *   2. マルチ一覧（zLogのDAT）を取り込む
 *   3. フォルダのログを審査する
 *   メールでの受付 … 96_gas_intake.js
 *   LCRのメール送信 … 97_gas_lcrmail.js
 *   予備：JARLのナンバー一覧を取り込む
 *   新年度の準備（テンプレートから）… 95_gas_newyear.js
 *
 * ※コンテスト名と開催期間（開催期間1〜3）は「基本設定」から読む。
 *   規約（バンド・種目・マルチなど）は、規約のファイル（別のスプレッドシート）から読む（92_gas_settings.js）。
 *   3つのファイル（審査・規約・メール）とシートの並びは 91_gas_books.js（docs/指示書_シートの整理.md）。
 *   年が変わったら、テンプレートのスプレッドシートから「新年度の準備」を実行して、その年のフォルダを作る。
 */

const SHEET_BASIC = '基本設定';
const SHEET_MASTER = 'マルチ一覧';     // 規約のファイル（シートの整理 G。前は審査のファイルの「ナンバーマスタ」）
const SHEET_STATION_LIST = '局の一覧'; // 審査のファイルの2枚目（シートの整理 G）
const SHEET_RESULT = '審査結果';
const SHEET_ALERTS = '要確認';
const SHEET_HISTORY = '変更履歴';
const SHEET_STATIONS = '局別一覧';
const SHEET_CLUBS = '登録クラブ一覧';                 // 規約のファイル（シートの整理 G）
const SHEET_CONFIRMED = '確定結果'; // 結果のページ（src/result/）が読む。メニュー「審査結果を確定する」で作る
const SHEET_PUBLIC_LOG = '公開ログ'; // 交信ログの公開（結果のページが読む。確定のたびに作り直す。中身は 30_lcr.js の buildPublicLog。No.186）

// マルチ一覧・登録クラブ一覧の見出し（91_gas_books.js のシートの一覧も、これを使う）。「取り込んだ日」は取り込みのたびに書く
const IMPORT_DATE_LABEL = '取り込んだ日';
const MASTER_HEADER = ['ナンバー', '種類', '都府県番号', '名称', '有効開始', '有効終了', IMPORT_DATE_LABEL];
const CLUBS_HEADER = ['登録番号', 'クラブ名', '県', '取り込み元', IMPORT_DATE_LABEL];

// 局の一覧の見出し。左の7列はプログラムが書く（見るだけ）、右の7列は委員が書く（91_gas_books.js のシートの一覧も、これを使う）
// 「開催部門」は、開催部門のあるコンテスト（新潟）で、その行のログの開催部門。行は「局と開催部門」ごと（No.145）。ないコンテストは空
// 「理由」は委員会の中だけのメモ。「公開する理由」は、委員会がチェックログにした局の「チェックログとした理由」として
// 審査結果・確定結果（結果のページ）に出す（申し送り No.100）。「特別賞」は、委員が局を選んで付ける賞の名前（「、」で2つ以上。No.139）
// 「エントリー」（3列め）：1局が2つ以上の種目に出るコンテストで、その局で受け付けた順の番号（1・2・3。受付担当が書く。数が1のコンテストは空。No.211・No.213）
// 「登録クラブ対抗に数える」：空・数える・数えない（委員が決める。No.211）
// 「加点」：委員会が総得点に足す点（島根の移動得点など。数。空なら足さない。F7。No.225）
// 「係数」（いちばん右）：総得点に掛ける係数の名前（「規約_係数」の名前。京都の N25、フィールドデーの FD-A。空なら掛けない。J5。No.305）
const STATION_LIST_HEADER = ['呼出符号', '開催部門', 'エントリー', '提出回数', '採用中の受付番号', '受付の状態', '申告の種目', '前年の局区分（参考）',
  '局区分（管内局／管外局）', '種目の変更', '採用する受付番号', '理由', '決めた委員', '公開する理由', '特別賞', '登録クラブ対抗に数える', '加点', '係数'];
const STATION_LEFT_COLS = 8;

/**
 * 局の一覧の行の鍵：呼出符号の本体、開催部門があれば「呼出符号の本体|開催部門」（審査の judgeContestSections も同じ鍵で読む。No.145）。
 * エントリーの番号（entry）が2以上なら「本体|開催部門|番号」（開催部門がなければ「本体||2」）。1・空なら今までどおり（20_judge.js の entryKey と同じ。No.211・No.213）
 */
function stationKey_(base, section, entry) {
  if (+entry > 1) return base + '|' + (section || '') + '|' + (+entry);
  return section ? base + '|' + section : base;
}
const SC = {}; STATION_LIST_HEADER.forEach(function (h, i) { SC[h] = i; });
const STATION_COLORS = { left: '#cfe2f3', right: '#d9ead3' }; // 見出しの色：青＝プログラムが書く、緑＝委員が書く

const JARL_LIST_URLS = [
  'https://www.jarl.org/Japanese/A_Shiryo/A-2_jcc-jcg/jcc-list.txt',
  'https://www.jarl.org/Japanese/A_Shiryo/A-2_jcc-jcg/jcg-list.txt',
  'https://www.jarl.org/Japanese/A_Shiryo/A-2_jcc-jcg/ku-list.txt'
];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('コンテスト審査')
    .addItem('1. 初期設定（シートを作る）', 'menuSetup')
    .addItem('規約のファイルを開く', 'menuOpenSettingsFile')
    .addItem('設定の読み込みを確かめる', 'menuCheckSettings')
    .addItem('規約をテキストから読み込む', 'menuImportSettingsText')
    .addItem('規約をテキストに書き出す', 'menuExportSettingsText')
    .addItem('委員の共有をそろえる', 'menuShareCommittee')
    .addItem('2. マルチ一覧（zLogのDAT）を取り込む', 'menuImportZlogDat')
    .addItem('登録クラブ一覧を取り込む（JARLのWebページから）', 'menuImportClubs')
    .addItem('3. フォルダのログを審査する', 'menuJudgeFolder')
    .addItem('4. LCRをファイルに書き出す', 'menuWriteLcrFiles')
    .addItem('審査結果を確定する', 'menuConfirmResult')
    .addItem('確定を取り消す', 'menuCancelConfirm')
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('メールでの受付')
      .addItem('受付用のシートを作る', 'menuIntakeSetup')
      .addItem('受付の自動実行を始める（15分ごと）', 'menuIntakeStart')
      .addItem('受付の自動実行を止める', 'menuIntakeStop')
      .addItem('今すぐ受付処理をする', 'menuIntakeNow')
      .addItem('採用するログを決め直す（局の一覧の「採用する受付番号」を反映）', 'menuIntakeRebuild'))
    .addSubMenu(SpreadsheetApp.getUi().createMenu('5. LCRをメールで送る')
      .addItem('送信リストを作る（送り先を確かめる）', 'menuLcrMailList')
      .addItem('試しに1通、自分に送る', 'menuLcrMailTest')
      .addItem('今すぐ送る（1日の上限まで）', 'menuLcrMailNow')
      .addItem('毎日の自動送信を始める', 'menuLcrMailStart')
      .addItem('毎日の自動送信を止める', 'menuLcrMailStop'))
    .addSubMenu(SpreadsheetApp.getUi().createMenu('6. 案内メール（前年の参加者へ）')
      .addItem('案内メールの一覧を作る', 'menuGuideList')
      .addItem('案内メールを試しに自分に送る', 'menuGuideTest')
      .addItem('案内メールを送る', 'menuGuideSend'))
    .addSubMenu(SpreadsheetApp.getUi().createMenu('7. 参加証')
      .addItem('参加証の見本を作る', 'menuCertSample')
      .addItem('参加証を作る（続きから）', 'menuCertMake')
      .addItem('参加証を全部作り直す', 'menuCertRemake')
      .addItem('参加証を試しに自分に送る', 'menuCertTest')
      .addItem('参加証を送る', 'menuCertSend'))
    .addSeparator()
    .addItem('予備：JARLのナンバー一覧を取り込む', 'menuImportMaster')
    .addSeparator()
    .addItem('新年度の準備（テンプレートから）', 'menuNewYear')
    .addToUi();
}

function getOrCreateSheet_(name, header) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (header) { sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold'); sh.setFrozenRows(1); }
  }
  return sh;
}

function menuSetup() {
  requireSetupAccount_('「1. 初期設定」'); // 管理用アカウント（空なら持ち主）だけ（91_gas_books.js。指示書_シートの整理_追加 3.）
  const basic = getOrCreateSheet_(SHEET_BASIC, ['項目', '値', '説明']);
  moveSenderNameToOrganizer_(basic); // 前の版の「返信の差出人名」を「主催者」に移す（基本設定を並べ直す前に）
  // 基本設定（決めた順・4列）、規約のファイルとメールのファイル、3つのファイルの全部のシートの並び・色・守り方（91_gas_books.js）
  const bookWarnings = setupBooks_();
  stationSheet_(); // 局の一覧の見出し（審査担当。シートは setupBooks_ が決まった場所に作る）
  const stationWarning = protectStationLeft_(); // 局の一覧の左側（プログラムが書く列）に「警告だけ」の守り
  if (stationWarning) bookWarnings.push(stationWarning);
  setupIntakeSheets_(); // メールでの受付に使うシート（96_gas_intake.js）
  moveSenderNameToOrganizer_(basic); // 受付の前の版が「返信の差出人名」の行を作ったときは、ここで消す
  const dropdownError = setupJudgeDropdowns_(); // 規約のファイルを作ったあとに付ける（種目コードをそこから読むため）
  let settingsEmpty = false; // 規約がまだ入っていない（空のテンプレート。11_settings.js・92_gas_settings.js）
  try { settingsEmpty = settingsTablesEmpty(readSettingsTables_(settingsSpreadsheet_())); } catch (e) { /* 読めないときは下の注意に出る */ }
  SpreadsheetApp.getUi().alert('シートを作りました。「基本設定」の「その年のコンテストの情報」を確かめてください。' +
    (settingsEmpty ? '\n\n' + SETTINGS_EMPTY_MESSAGE + '\n\n続けてすること：\n1. 「規約をテキストから読み込む」で、規約のテキストファイルを読み込む\n' +
      '2. 「基本設定」の「その年のコンテストの情報」（コンテスト名・開催期間など）を書く\n3. 「2. マルチ一覧（zLogのDAT）を取り込む」を実行する' : '') +
    (bookWarnings.length ? '\n\n※' + bookWarnings.join('\n※') : '') +
    (dropdownError && !settingsEmpty ? '\n\n※規約のファイルの設定が読めなかったので、「種目の変更」の種目コードなどのプルダウンは付けていません。' +
      '設定を直してから、もう一度「1. 初期設定」を実行してください。\n' + dropdownError : ''));
}

const ORGANIZER_LABEL = '主催者';
const OLD_SENDER_NAME_LABEL = '返信の差出人名'; // 2026-10-20 に「主催者」にまとめた（申し送り No.31）

/**
 * 「基本設定」の「返信の差出人名」の行を「主催者」に移して消す（前の版で作ったスプレッドシートのため）。
 * 「主催者」が空（または行がない）なら「返信の差出人名」の値を写す。「主催者」に値があれば、そのままにする。
 * 「返信の差出人名」の行がなければ何もしない
 */
function moveSenderNameToOrganizer_(basic) {
  if (basic.getLastRow() < 2) return;
  const labels = function () { return basic.getRange(2, 1, basic.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); }); };
  const oldRow = labels().indexOf(OLD_SENDER_NAME_LABEL) + 2;
  if (oldRow < 2) return;
  const oldValue = String(basic.getRange(oldRow, 2).getDisplayValues()[0][0]).trim();
  const orgRow = labels().indexOf(ORGANIZER_LABEL) + 2;
  if (orgRow < 2) {
    basic.appendRow([ORGANIZER_LABEL, oldValue, '受付局リストの公開ページ、メールの差出人名・結びに出す主催者の名前']);
    basic.getRange(basic.getLastRow(), 2).setNumberFormat('@');
  } else if (oldValue && !String(basic.getRange(orgRow, 2).getDisplayValues()[0][0]).trim()) {
    basic.getRange(orgRow, 2).setValue(oldValue);
  }
  basic.deleteRow(oldRow);
}

/** zLogのDATファイルを取り込み、規約のファイルの「マルチ一覧」シートに書く（管理用アカウントだけ） */
function menuImportZlogDat() {
  requireMailAccount_('マルチ一覧の取り込み'); // 管理用アカウントだけ（96_gas_intake.js。シートの整理 D）
  const url = settingsRegulationValue_('マルチ一覧（zLogのDAT）'); // 規約のファイルの「規約_基本」（92_gas_settings.js。シートの整理 段階1）
  if (!url) throw new Error('規約のファイルの「規約_基本」の「マルチ一覧（zLogのDAT）」に、URLを入れてください');
  let text;
  const id = /drive\.google\.com/.test(url) ? /[-\w]{25,}/.exec(url) : null;
  if (id) text = DriveApp.getFileById(id[0]).getBlob().getDataAsString('Shift_JIS');
  else text = UrlFetchApp.fetch(url).getContentText('Shift_JIS');
  // 略符号のナンバーを使うコンテスト（宮城・秋田・静岡・鶴見川・東京UHF）は、略符号と名前から種類・都府県を決めて読む（11_settings.js の settingsParseAbbrevDat。No.241）
  const cfg = loadSettingsConfig_(); // 92_gas_settings.js
  const entries = settingsUsesAbbrev(cfg) ? settingsParseAbbrevDat(text, cfg) : parseZlogDat(text);
  if (entries.length === 0) throw new Error('DATファイルからナンバーを読み取れませんでした');
  writeMaster_(entries);
  logHistory_('マルチ一覧（zLogのDAT）を取り込みました（' + entries.length + '件）：' + url);
  SpreadsheetApp.getUi().alert('ナンバーを ' + entries.length + ' 件取り込みました。必要なら、規約のファイルの「' + SHEET_MASTER + '」シートで直してください。');
}

/** 今日の日付（日本時間、YYYY-MM-DD）。マルチ一覧・登録クラブ一覧の「取り込んだ日」に書く */
function importDateToday_() {
  return minutesToJst(Math.floor(Date.now() / 60000)).substring(0, 10);
}

/** 規約のファイルのシート name を、見出し header の形にして中身を空にする（取り込み直すとき） */
function resetImportSheet_(name, header) {
  const sh = bookSheet_(BOOK_SETTINGS, name); // 91_gas_books.js（なければ決まった場所に作る）
  sh.clear();
  sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

function writeMaster_(entries) {
  const sh = resetImportSheet_(SHEET_MASTER, MASTER_HEADER);
  const today = importDateToday_();
  const rows = entries.map(function (e) {
    return [e.no, e.kind, e.pref, e.name, e.validFrom == null ? '' : minutesToJst(e.validFrom), e.validTo == null ? '' : minutesToJst(e.validTo), today];
  });
  sh.getRange(2, 1, rows.length, MASTER_HEADER.length).setNumberFormat('@').setValues(rows);
}

/**
 * 登録クラブ一覧（JARLのWebページ）を取り込み、規約のファイルの「登録クラブ一覧」シートに書く。
 * 登録クラブ対抗の「管内の登録クラブだけ」が「する」なら管内の都府県（homePrefs）のクラブだけ、「しない」なら全国（ギガヘルツ。No.139）。
 * 取り込んだあと、管理用アカウントがシートで直してもよい（次に取り込むと上書きされる）
 */
function menuImportClubs() {
  requireMailAccount_('登録クラブ一覧の取り込み'); // 管理用アカウントだけ（シートの整理 D）
  const url = settingsRegulationValue_('登録クラブ一覧のURL'); // 規約のファイルの「規約_基本」（92_gas_settings.js。シートの整理 段階1）
  if (!url) throw new Error('規約のファイルの「規約_基本」の「登録クラブ一覧のURL」に、URLを入れてください');
  const id = /drive\.google\.com/.test(url) ? /[-\w]{25,}/.exec(url) : null;
  let blob;
  if (id) blob = DriveApp.getFileById(id[0]).getBlob();
  else {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() !== 200) throw new Error('登録クラブ一覧のページを読めませんでした（' + res.getResponseCode() + '）：' + url);
    blob = res.getBlob();
  }
  const cfg = loadConfig_();
  const homeOnly = !cfg.clubCompetition || cfg.clubCompetition.homeClubsOnly !== false;
  // 管内が北海道の振興局（101〜114）のときは、北海道（01）のクラブを取り込む（登録番号では振興局までは分からない。No.195）
  const prefs = [];
  cfg.homePrefs.forEach(function (p) { const q = HOKKAIDO_AREA_TABLE[p] ? '01' : p; if (prefs.indexOf(q) < 0) prefs.push(q); });
  const clubs = parseClubList(decodeLogBlob_(blob), homeOnly ? prefs : null); // decodeLogBlob_ は 96_gas_intake.js（UTF-8で読めなければShift_JIS）
  if (!clubs.length) throw new Error('ページから登録クラブを読み取れませんでした。ページの形が変わった可能性があります：' + url);
  writeClubs_(clubs, url);
  const n = {};
  clubs.forEach(function (c) { n[c.pref] = (n[c.pref] || 0) + 1; });
  const inHome = prefs.reduce(function (a, p) { return a + (n[p] || 0); }, 0);
  const detail = prefs.map(function (p) { return PREF_TABLE[p] + ' ' + (n[p] || 0) + 'クラブ'; }).join('、') +
    (homeOnly ? '' : '、ほかの都道府県 ' + (clubs.length - inHome) + 'クラブ（全国）');
  logHistory_('登録クラブ一覧を取り込みました（' + detail + '）：' + url);
  SpreadsheetApp.getUi().alert('登録クラブを取り込みました（' + detail + '）。\n規約のファイルの「' + SHEET_CLUBS + '」シートで確かめてください。足りないクラブは行を足して入れられます。');
}

function writeClubs_(clubs, url) {
  const sh = resetImportSheet_(SHEET_CLUBS, CLUBS_HEADER);
  const today = importDateToday_();
  const rows = clubs.map(function (c, i) { return [c.no, c.name, PREF_TABLE[c.pref] || '', i === 0 ? url : '', today]; });
  sh.getRange(2, 1, rows.length, CLUBS_HEADER.length).setNumberFormat('@').setValues(rows);
}

/** 規約のファイルのシート name を読む（シートがなければ null。作らない） */
function settingsBookSheet_(name) {
  return book_(BOOK_SETTINGS).getSheetByName(name); // 91_gas_books.js
}

/** 「登録クラブ一覧」シート（規約のファイル）を読む。{登録番号: {no, name, pref}}。シートがない・空なら null */
function loadClubs_() {
  const sh = settingsBookSheet_(SHEET_CLUBS);
  if (!sh || sh.getLastRow() < 2) return null;
  const out = {};
  let n = 0;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues().forEach(function (r) {
    const no = normalizeClubNumber(r[0]);
    if (no && !out[no]) { out[no] = { no: no, name: String(r[1]).trim(), pref: clubPref(no) }; n++; }
  });
  return n ? out : null;
}

/** 予備：JARLの市郡区番号リストを取り込み、規約のファイルの「マルチ一覧」シートに書く（管理用アカウントだけ） */
function menuImportMaster() {
  requireMailAccount_('JARLのナンバー一覧の取り込み'); // 管理用アカウントだけ（シートの整理 D）
  let entries = defaultPrefEntries();
  JARL_LIST_URLS.forEach(function (url) {
    const text = UrlFetchApp.fetch(url).getContentText('Shift_JIS');
    entries = entries.concat(parseJarlNumberList(text));
  });
  writeMaster_(entries);
  logHistory_('JARLのナンバー一覧を取り込みました（' + entries.length + '件）');
  SpreadsheetApp.getUi().alert('ナンバーを ' + entries.length + ' 件取り込みました。');
}

/** 「マルチ一覧」シート（規約のファイル）を読む。A〜F 列（ナンバー｜種類｜都府県番号｜名称｜有効開始｜有効終了） */
function loadMaster_() {
  const sh = settingsBookSheet_(SHEET_MASTER);
  if (!sh || sh.getLastRow() < 2) throw new Error('規約のファイルの「' + SHEET_MASTER + '」が空です。先に「2. マルチ一覧（zLogのDAT）を取り込む」を実行してください');
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getDisplayValues();
  return new NumberMaster(v.map(function (r) {
    return { no: r[0], kind: r[1], pref: r[2], name: r[3],
      validFrom: r[4] ? jstStringToMinutes(r[4]) : null, validTo: r[5] ? jstStringToMinutes(r[5]) : null };
  }));
}

/**
 * マルチ一覧・登録クラブ一覧を取り込んだ日（「取り込んだ日」の列のいちばん新しい日）。{シート名: 'YYYY-MM-DD'}。
 * 中身がない・日が書かれていないシートは入れない。審査で、開催の年より前なら「要確認」の全体の欄に注意を出す（importDateAlerts。20_judge.js）
 */
function loadImportDates_() {
  const out = {};
  [[SHEET_MASTER, MASTER_HEADER], [SHEET_CLUBS, CLUBS_HEADER]].forEach(function (x) {
    const sh = settingsBookSheet_(x[0]);
    if (!sh || sh.getLastRow() < 2) return;
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
    const col = head.indexOf(IMPORT_DATE_LABEL);
    if (col < 0) return;
    let last = '';
    sh.getRange(2, col + 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function (r) {
      const d = parseDateText(r[0]);
      if (d && d > last) last = d;
    });
    if (last) out[x[0]] = last;
  });
  return out;
}

// ------------------------------------------------------------------ 局の一覧（シートの整理 G。審査担当）
/**
 * 「局の一覧」シート（審査のファイルの2枚目。1局1行）。左側はプログラムが書き（見るだけ）、右側は委員が書く。
 * 前の「局区分の例外リスト」「種目の変更」「受付局リスト」「前年の確認結果（参考）」と、受付履歴の「委員会の扱い」をまとめたもの。
 * 行は呼出符号の本体（移動表示を除いたもの。normalizeCall の base）と開催部門で見つける（stationKey_。開催部門のないコンテストは呼出符号の本体だけ）。
 *   stationListWriteLeft_(entries) … 左側を書く（受付担当も使う）。右側は消さない
 *   stationListRead_() … 全部の行を読む（右側の委員の判断を使うとき。受付担当は「採用する受付番号」を読む）
 */
function stationSheet_() {
  const sh = bookSheet_(BOOK_JUDGE, SHEET_STATION_LIST); // 91_gas_books.js
  let head = sh.getLastRow() >= 1 ? sh.getRange(1, 1, 1, STATION_LIST_HEADER.length).getDisplayValues()[0] : [];
  // 前の版の局の一覧（2列めが「開催部門」でない）：呼出符号の右に列を差し込む（中身は右へずれるだけで消えない。No.145）
  if (String(head[0]).trim() === STATION_LIST_HEADER[0] && String(head[1]).trim() !== STATION_LIST_HEADER[1]) {
    sh.insertColumnAfter(1);
    sh.getRange(1, 2).setValue(STATION_LIST_HEADER[1]).setFontWeight('bold');
    bookTry_(function () { sh.getRange(1, 2).setBackground(STATION_COLORS.left); });
    head = sh.getRange(1, 1, 1, STATION_LIST_HEADER.length).getDisplayValues()[0];
  }
  // 前の版の局の一覧（3列めが「エントリー」でない）：開催部門の右に列を差し込む（No.211・No.213）
  if (String(head[0]).trim() === STATION_LIST_HEADER[0] && String(head[2]).trim() !== STATION_LIST_HEADER[2]) {
    sh.insertColumnAfter(2);
    sh.getRange(1, 3).setValue(STATION_LIST_HEADER[2]).setFontWeight('bold');
    bookTry_(function () { sh.getRange(1, 3).setBackground(STATION_COLORS.left); });
    head = sh.getRange(1, 1, 1, STATION_LIST_HEADER.length).getDisplayValues()[0];
  }
  if (String(head[0]).trim() !== STATION_LIST_HEADER[0]) {
    if (sh.getLastRow() > 1) throw new Error('「' + SHEET_STATION_LIST + '」シートの1行目の見出しが違います。1行目に見出し（' + STATION_LIST_HEADER.join('｜') + '）を入れてください');
    sh.clear(); // 何もないか、「1. 初期設定」が入れた案内の1行だけ
    sh.getRange(1, 1, 1, STATION_LIST_HEADER.length).setValues([STATION_LIST_HEADER]).setFontWeight('bold');
    sh.setFrozenRows(1);
    bookTry_(function () {
      sh.getRange(1, 1, 1, STATION_LEFT_COLS).setBackground(STATION_COLORS.left);
      sh.getRange(1, STATION_LEFT_COLS + 1, 1, STATION_LIST_HEADER.length - STATION_LEFT_COLS).setBackground(STATION_COLORS.right);
    });
  } else {
    // 前の版で作ったシートには、あとから足した右側の列（「公開する理由」など）の見出しがない。空いていれば足す
    STATION_LIST_HEADER.forEach(function (h, i) {
      if (i < STATION_LEFT_COLS || String(head[i] == null ? '' : head[i]).trim() !== '') return;
      sh.getRange(1, i + 1).setValue(h).setFontWeight('bold');
      bookTry_(function () { sh.getRange(1, i + 1).setBackground(STATION_COLORS.right); });
    });
  }
  return sh;
}

const STATION_PROTECT_DESC = '局の一覧の左側（プログラムが書く列。90_gas_main.js）';

/**
 * 「局の一覧」の左側（プログラムが書く6列）に「警告だけ」の守りをかける（前にかけたものは外してかけ直す。シートの整理 D）。
 * 右側（委員が書く列）は守らない。かけられないときは止めずに、その文を返す（かけられたら ''）
 */
function protectStationLeft_() {
  const sh = stationSheet_();
  const w = bookTry_(function () {
    sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) { if (p.getDescription() === STATION_PROTECT_DESC) p.remove(); });
    sh.getRange(1, 1, sh.getMaxRows(), STATION_LEFT_COLS).protect().setDescription(STATION_PROTECT_DESC).setWarningOnly(true);
  });
  return w ? '「' + SHEET_STATION_LIST + '」の左側に守り方をかけられませんでした（' + w + '）' : '';
}

/**
 * 「局の一覧」の全部の行。[{row（シートの行番号）, call, base, section（開催部門）, entry（エントリーの番号。空なら 0）, key（stationKey_）,
 *   count, adoptedNo, status, category, prevCls, cls, change, adoptNo, reason, by, publicReason, specialAward, clubCount, bonus（加点の欄の文）, coefficient（係数の名前）}]
 */
function stationListRead_() {
  const sh = stationSheet_();
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const t = function (v) { return String(v == null ? '' : v).trim(); };
  return sh.getRange(2, 1, n, STATION_LIST_HEADER.length).getDisplayValues().map(function (r, i) {
    const c = normalizeCall(r[0]);
    const section = t(r[SC['開催部門']]);
    const entry = +toHankaku(t(r[SC['エントリー']])) || 0;
    return { row: i + 2, call: t(r[0]), base: c.base, section: section, entry: entry, key: stationKey_(c.base, section, entry), count: t(r[SC['提出回数']]), adoptedNo: t(r[SC['採用中の受付番号']]),
      status: t(r[SC['受付の状態']]), category: t(r[SC['申告の種目']]), prevCls: t(r[SC['前年の局区分（参考）']]),
      cls: t(r[SC['局区分（管内局／管外局）']]), change: t(r[SC['種目の変更']]).toUpperCase(), adoptNo: t(r[SC['採用する受付番号']]),
      reason: t(r[SC['理由']]), by: t(r[SC['決めた委員']]), publicReason: t(r[SC['公開する理由']]), specialAward: t(r[SC['特別賞']]),
      clubCount: t(r[SC['登録クラブ対抗に数える']]), bonus: t(r[SC['加点']]), coefficient: t(r[SC['係数']]) };
  }).filter(function (x) { return x.base; });
}

/**
 * 「局の一覧」の左側（プログラムが書く列）を書く。受付担当も使う。
 *   entries：[{call, section, entry, count, adoptedNo, status, category}]。call のほかは書き換える項目だけ渡す（undefined・null の項目は今のまま）
 *     section＝開催部門名（開催部門のあるコンテストだけ。行は「局と開催部門」ごと。空・なしなら呼出符号だけで見つける。No.145）
 *     entry＝エントリーの番号（1局が2つ以上の種目に出るコンテストだけ。1・2・3。行は「局と開催部門とエントリー」ごと。
 *            1・空なら今までどおりの行（番号の列は、渡したときだけ書く）。No.211・No.213）
 *     count＝提出回数、adoptedNo＝採用中の受付番号、status＝受付の状態、category＝申告の種目
 * 呼出符号の本体と開催部門で行を見つけ、なければ最後に足す（足した行の「前年の局区分（参考）」は、前の年の局の一覧から入れる）。
 * 右側（委員が書く列）は書かない。戻り値：{added（足した行の数）, updated（書き換えた行の数）, addedRows（足した行。{stationKey_: シートの行番号}）}
 */
function stationListWriteLeft_(entries) {
  const sh = stationSheet_();
  const L = STATION_LEFT_COLS;
  const n = sh.getLastRow() - 1;
  const left = n > 0 ? sh.getRange(2, 1, n, L).getDisplayValues() : [];
  const index = {};
  left.forEach(function (r, i) {
    const k = stationKey_(normalizeCall(r[0]).base, String(r[SC['開催部門']] || '').trim(), +toHankaku(String(r[SC['エントリー']] || '').trim()) || 0);
    if (normalizeCall(r[0]).base && index[k] == null) index[k] = i;
  });
  let prev = null, added = 0;
  const touched = {}, addedRows = {};
  (entries || []).forEach(function (e) {
    const c = normalizeCall(e && e.call);
    if (!c.base) return;
    const section = String((e && e.section) || '').trim();
    const entry = +(e && e.entry) || 0;
    const key = stationKey_(c.base, section, entry);
    let i = index[key];
    if (i == null) {
      if (!prev) prev = previousStationClasses_();
      const row = []; for (let k = 0; k < L; k++) row.push('');
      row[0] = String(e.call).trim().toUpperCase();
      row[SC['開催部門']] = section;
      row[SC['前年の局区分（参考）']] = prev[c.base] || '';
      i = index[key] = left.length;
      left.push(row);
      added++;
      addedRows[key] = i + 2;
    }
    const row = left[i];
    const set = function (col, v) { if (v !== undefined && v !== null) row[SC[col]] = String(v); };
    if (entry >= 1) set('エントリー', entry);
    set('提出回数', e.count); set('採用中の受付番号', e.adoptedNo); set('受付の状態', e.status); set('申告の種目', e.category);
    touched[i] = true;
  });
  if (left.length) sh.getRange(2, 1, left.length, L).setNumberFormat('@').setValues(left);
  return { added: added, updated: Object.keys(touched).length - added, addedRows: addedRows };
}

/**
 * 前の年の「局の一覧」の局区分（委員が決めたもの）。{呼出符号の本体: '管内局'|'管外局'}。
 * 前の年のファイルは「基本設定」の「前年の審査用スプレッドシート」。空・開けない・局の一覧がないときは {}（参考なので止めない）
 */
function previousStationClasses_() {
  const out = {};
  try {
    const m = /[-\w]{25,}/.exec(basicValue_(GUIDE_PREV_LABEL)); // 99_gas_guidemail.js（「前年の審査用スプレッドシート」）
    if (!m) return out;
    const sh = SpreadsheetApp.openById(m[0]).getSheetByName(SHEET_STATION_LIST);
    if (!sh || sh.getLastRow() < 2) return out;
    const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
    const col = v[0].map(function (h) { return String(h).trim(); }).indexOf('局区分（管内局／管外局）');
    if (col < 0) return out;
    v.slice(1).forEach(function (r) {
      const b = normalizeCall(r[0]).base, cls = String(r[col]).trim();
      if (b && cls) out[b] = cls; // 3つ目の局区分（三重の県人局）もある。使える局区分かは審査（judgeContest）で確かめる（No.269）
    });
  } catch (e) { /* 参考なので、読めなくても止めない */ }
  return out;
}

// 次の load…_(rows) の rows は stationListRead_() の戻り値。審査では1回だけ読んで渡す（なければ読む。申し送り No.106 の案B）
// 種目の変更・公開する理由・特別賞の鍵は stationKey_（開催部門のあるコンテストは「呼出符号の本体|開催部門」。No.145）。
// 局区分（loadExceptions_）は、同じ局のどれか1つの行に書けば全部の開催部門に使う

/** 委員会が決めた局区分（局の一覧の右側の「局区分」）。judgeContest の options.exceptions の形 */
function loadExceptions_(rows) {
  // 3つ目の局区分（三重の県人局）も渡す。規約の局区分にないものは審査（judgeContest）が使わない（No.269）
  return (rows || stationListRead_()).filter(function (x) { return !!x.cls; })
    .map(function (x) { return { call: x.call, cls: x.cls, memo: [x.reason, x.by].filter(String).join(' ') }; });
}

/** 前の年の局区分（局の一覧の左側の「前年の局区分（参考）」）。judgeContest の options.previousExceptions の形（参考のアラートだけに使う） */
function loadPreviousExceptions_(rows) {
  return (rows || stationListRead_()).filter(function (x) { return !!x.prevCls; })
    .map(function (x) { return { call: x.call, cls: x.prevCls, memo: '前の年の局の一覧' }; });
}

/** 委員会による種目の変更（局の一覧の右側の「種目の変更」。呼出符号の本体 → 種目コード）。チェックログへの変更にも使う */
function loadCategoryChanges_(rows) {
  const out = {};
  (rows || stationListRead_()).forEach(function (x) { if (x.change) out[x.key] = x.change; });
  return out;
}

/** 局の一覧の「公開する理由」。{呼出符号の本体: 文}（委員会がチェックログにした局の理由として、結果に出す。申し送り No.100） */
function loadPublicReasons_(rows) {
  const out = {};
  (rows || stationListRead_()).forEach(function (x) { if (x.publicReason) out[x.key] = x.publicReason; });
  return out;
}

/** 局の一覧の「特別賞」。{呼出符号の本体: 書いた文（「、」で2つ以上）}（委員が局を選んで付ける賞。分けるのは審査の buildContext。No.139） */
function loadSpecialAwards_(rows) {
  const out = {};
  (rows || stationListRead_()).forEach(function (x) { if (x.specialAward) out[x.key] = x.specialAward; });
  return out;
}

/** 局の一覧の「登録クラブ対抗に数える」。{局の一覧の行の鍵: '数える'|'数えない'}（空の行は入れない。No.211） */
function loadClubCount_(rows) {
  const out = {};
  (rows || stationListRead_()).forEach(function (x) { if (x.clubCount === '数える' || x.clubCount === '数えない') out[x.key] = x.clubCount; });
  return out;
}

/** 局の一覧の「加点」。{局の一覧の行の鍵: 書いた文}（空の行は入れない。数として読むのは審査の prepareLog。F7。No.225） */
function loadBonus_(rows) {
  const out = {};
  (rows || stationListRead_()).forEach(function (x) { if (x.bonus) out[x.key] = x.bonus; });
  return out;
}

/** 局の一覧の「係数」。{局の一覧の行の鍵: 係数の名前}（空の行は入れない。掛けるのは審査の scoreLog。J5。No.305） */
/** 審査のファイルの「ナンバーの読み替え」（A列：受けた・送った都市名、B列：読み替えるナンバー。1行目は見出し）。シートがなければ空（J14） */
function loadNumberAliases_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NUMBER_ALIASES);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues().map(function (r) { return { from: r[0], to: r[1] }; });
}

function loadCoefficients_(rows) {
  const out = {};
  (rows || stationListRead_()).forEach(function (x) { if (x.coefficient) out[x.key] = x.coefficient; });
  return out;
}

/**
 * コンテストの設定を作る。規約は規約のファイル（別のスプレッドシート。92_gas_settings.js）から読む。
 * コンテスト名・開催回・ジュニア部門の生年月日の区切り・開催期間（開催期間1〜3）は「基本設定」から読む
 */
function loadConfig_() {
  return settingsConfigWithBasic_(SpreadsheetApp.getActiveSpreadsheet(), loadSettingsConfig_()); // 92_gas_settings.js
}

function basicValue_(label) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BASIC);
  if (!sh) return '';
  const v = sh.getDataRange().getDisplayValues();
  for (let i = 1; i < v.length; i++) if (v[i][0] === label) return String(v[i][1]).trim();
  return '';
}

/** 文字コードを判定して読む（UTF-8で読めなければShift_JIS） */
function readLogText_(file) {
  return decodeLogBlob_(file.getBlob()); // 96_gas_intake.js
}

const LCR_FOLDER_NAME = 'LCR';
const LCR_DATA_FILE = '_LCRデータ.json';
const TIME_BUDGET_MS = 4.5 * 60 * 1000; // 1回の実行の上限（6分）より手前で区切る

/**
 * 審査・確定を始めてよいか（ログを読む前に確かめる。申し送り No.179）。始められなければ、委員に見せる文を返す（始めてよければ ''）。
 *   ・規約がまだ入っていない（空のテンプレート。種目もバンドもない。settingsTablesEmpty・SETTINGS_EMPTY_MESSAGE は 11_settings.js）
 *   ・「基本設定」のコンテスト名・開催期間1が空
 * 規約の中身のまちがい（種目の書き方など）は、ここでは見ない（審査の中の loadConfig_ が分かる言葉で止める）
 */
function judgeNotReady_(what) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let empty = false;
  try { empty = settingsTablesEmpty(readSettingsTables_(settingsSpreadsheet_())); } catch (e) { /* 規約のファイルが開けないときは、審査の中で分かる言葉で止まる */ }
  if (empty) return what + 'ができません。' + SETTINGS_EMPTY_MESSAGE + '（「規約をテキストから読み込む」は管理用アカウントで実行します）';
  const notes = [];
  if (!settingsBasicValue_(ss, 'コンテスト名')) notes.push('「基本設定」の「コンテスト名」が空です');
  const p1 = settingsBasicRows_(ss).filter(function (r) { return String(r[0]).trim() === '開催期間1'; })[0] || [];
  if (!String(p1[1] == null ? '' : p1[1]).trim() || !String(p1[2] == null ? '' : p1[2]).trim()) {
    notes.push('「基本設定」の「開催期間1」が空です（B 列に開始日時、C 列に終了日時。例：2026-05-09 21:00）');
  }
  return notes.length ? what + 'ができません。' + notes.join('。') + '。書いてから、もう一度実行してください。' : '';
}

function menuJudgeFolder() {
  const startedAt = Date.now();
  const notReady = judgeNotReady_('審査');
  if (notReady) { SpreadsheetApp.getUi().alert(notReady); return; }
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) {
    SpreadsheetApp.getUi().alert('ほかの委員が審査の処理をしています。終わってから、もう一度実行してください。');
    return;
  }
  try {
    const j = judgeFolderNow_(startedAt, '審査', true);
    writeResult_(j.result);
    const added = addSuggestedCalls_(j.result.suggestions);
    saveLcrData_(j.result, j.folder);
    logHistory_('ログ ' + j.logs.length + ' 件を審査しました（' + judgeTimes_(j, startedAt) + '）');
    if (added) logHistory_('委員会の確認が必要な局を「' + SHEET_STATION_LIST + '」に足しました（' + added + ' 局）');
    SpreadsheetApp.getUi().alert('ログ ' + j.logs.length + ' 件を審査しました。「審査結果」（部門別の順位）、「局別一覧」、「要確認」のシートを見てください。\n\n' +
      (added ? '委員会の確認が必要な局を、「' + SHEET_STATION_LIST + '」に ' + added + ' 局、新しく足しました。確かめることは「要確認」シートにあります。' +
        '右側の「局区分」「種目の変更」をプルダウンで選んでから、もう一度審査してください（空欄のままなら今までどおりの扱いです）。\n\n' : '') +
      'LCRのファイルは、続けて「4. LCRをファイルに書き出す」を実行すると作られます。');
  } finally {
    lock.releaseLock();
  }
}

/**
 * 提出ログのフォルダのログを読んで審査する（シートには書かない）。「3. フォルダのログを審査する」と「審査結果を確定する」で使う。
 *   startedAt：メニューを始めた時刻（確定の確かめの画面を待つ間も、1回の実行の時間に入る）、what：履歴に書く処理の名前
 *   dropdowns：true なら、局の一覧のプルダウンを付け直す（「3.」だけ。確定では付け直さない。申し送り No.106 の案B）
 * 時間が足りなくなりそうなら（TIME_BUDGET_MS）、シートを書き換える前にやめて、履歴に書き、エラーで知らせる（申し送り No.106）。
 * 戻り値：{result, logs, folder, t0, tPrep, t1, t2}（t は時刻。かかった時間を履歴に書くため）
 */
function judgeFolderNow_(startedAt, what, dropdowns) {
  const t0 = Date.now();
  const timeUp = function (where) {
    if (Date.now() - startedAt <= TIME_BUDGET_MS) return;
    const msg = '時間が足りなくなりそうなので、' + what + 'を途中でやめました（' + where + '。始めてから ' +
      Math.round((Date.now() - startedAt) / 1000) + '秒）。シートは書き換えていません';
    logHistory_(msg);
    throw new Error(msg + '。少し待ってから、もう一度実行してください。');
  };
  if (dropdowns) setupJudgeDropdowns_(); // 局の一覧に足した行にもプルダウンを付ける
  const tPrep = Date.now();
  const folder = logFolder_();
  const read = readFolderLogs_(folder, timeUp); // 前に読んだログは、まとめのファイルから使う（No.126）
  const logs = read.logs;
  const t1 = Date.now();
  const stations = stationListRead_(); // 局の一覧は1回だけ読む
  const result = judgeContest(logs, loadConfig_(), loadMaster_(),
    { exceptions: loadExceptions_(stations), previousExceptions: loadPreviousExceptions_(stations),
      categoryOverrides: loadCategoryChanges_(stations), publicReasons: loadPublicReasons_(stations), specialAwards: loadSpecialAwards_(stations),
      clubCount: loadClubCount_(stations), bonus: loadBonus_(stations), coefficients: loadCoefficients_(stations), numberAliases: loadNumberAliases_(), clubs: loadClubs_(), importDates: loadImportDates_() });
  timeUp('ログ ' + logs.length + ' 件を審査したところ');
  return { result: result, logs: logs, folder: folder, read: read, t0: t0, tPrep: tPrep, t1: t1, t2: Date.now() };
}

// 提出ログのフォルダに置く、読んだログのまとめ（申し送り No.126。docs/ドライブのフォルダの作り.md）
const LOG_CACHE_NAME = '_審査で読んだログのまとめ（消さないでください）.json';
const LOG_CACHE_VERSION = 1;

/**
 * 提出ログのフォルダのログを読む。前に読んだログは、まとめのファイル（LOG_CACHE_NAME）に入れておき、
 * ファイルの番号（ID）と更新日時が前と同じなら、ファイルを開かずに、まとめの中身を使う。
 * 増えた・変わったログだけ読み直し、消えたログはまとめから除く。まとめがない・壊れている・番号や更新日時が分からないときは読み直す。
 * timeUp(where) は時間の確かめ（足りなければ例外）。止まる前に、読んだ所までをまとめに書く（もう一度実行すると、その分は速く読める）。
 * 戻り値：{logs: [{id（ファイル名）, parsed, receivedAt}], reread（読み直した件数）, cached（まとめから使った件数）,
 *          readMs（ファイルを開いて読んだ時間）, cacheMs（まとめを読み書きした時間）, cacheError（まとめを書けなかった理由。書けたら ''）}
 */
function readFolderLogs_(folder, timeUp) {
  let t = Date.now();
  const cache = loadLogCache_(folder);
  const out = { logs: [], reread: 0, cached: 0, readMs: 0, cacheMs: Date.now() - t, cacheError: '' };
  const old = cache ? cache.files : {}, next = {};
  let changed = !cache;
  const save = function (files) {
    const t2 = Date.now();
    out.cacheError = saveLogCache_(folder, files);
    out.cacheMs += Date.now() - t2;
  };
  const files = folder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    if (name === LOG_CACHE_NAME) continue;
    if (!/\.(txt|log|tex)$/i.test(name) && f.getMimeType() !== 'text/plain') continue;
    let id = '', updated = null;
    try { id = f.getId(); updated = f.getLastUpdated().getTime(); } catch (e) { /* 見分けられなければ読み直す */ }
    let item = id && updated != null ? old[id] : null;
    if (item && item.updated === updated && typeof item.text === 'string') out.cached++;
    else {
      t = Date.now();
      item = { updated: updated, created: f.getDateCreated().getTime(), text: readLogText_(f) };
      out.readMs += Date.now() - t;
      out.reread++;
      changed = true;
    }
    if (id && updated != null) next[id] = item;
    out.logs.push({ id: name, parsed: parseJarlLog(item.text), receivedAt: new Date(item.created) });
    if (out.logs.length % 20 === 0) {
      try { timeUp('ログを ' + out.logs.length + ' 件まで読んだところ'); } catch (e) {
        if (changed) save(Object.assign({}, old, next)); // まだ見ていないログの分は、前のまとめのまま残す
        throw e;
      }
    }
  }
  if (Object.keys(old).some(function (k) { return !next[k]; })) changed = true; // 消えたログ
  if (changed) save(next);
  return out;
}

/** まとめのファイルを読む。{version, savedAt, files: {ファイルの番号: {updated, created, text}}}。ない・壊れているときは null */
function loadLogCache_(folder) {
  try {
    const it = folder.getFilesByName(LOG_CACHE_NAME);
    if (!it.hasNext()) return null;
    const d = JSON.parse(it.next().getBlob().getDataAsString('UTF-8'));
    return d && d.version === LOG_CACHE_VERSION && d.files && typeof d.files === 'object' ? d : null;
  } catch (e) {
    return null;
  }
}

/** まとめのファイルを書く（新しいファイルを作ってから、前のものをごみ箱に移す）。書けなくても止めずに、その理由を返す（書けたら ''） */
function saveLogCache_(folder, files) {
  try {
    const old = [], it = folder.getFilesByName(LOG_CACHE_NAME);
    while (it.hasNext()) old.push(it.next());
    folder.createFile(LOG_CACHE_NAME, JSON.stringify({ version: LOG_CACHE_VERSION, savedAt: new Date().toISOString(), files: files }), 'application/json');
    old.forEach(function (f) { f.setTrashed(true); });
    return '';
  } catch (e) {
    return e.message;
  }
}

/**
 * 履歴に書く、かかった時間（準備・読み込み・審査・書き込み・全体）。j は judgeFolderNow_ の戻り値。
 * 読み込みには、読み直した件数・まとめから使った件数と、その内訳（ファイルを開いて読んだ・まとめの読み書き・ファイルの確かめ）を付ける（No.126）
 */
function judgeTimes_(j, startedAt) {
  const sec = function (ms) { return Math.round(ms / 100) / 10; };
  const now = Date.now(), r = j.read;
  const check = Math.max(0, (j.t1 - j.tPrep) - r.readMs - r.cacheMs);
  return '準備 ' + sec(j.tPrep - j.t0) + '秒・読み込み ' + sec(j.t1 - j.tPrep) + '秒（読み直した ' + r.reread + '件・まとめから ' + r.cached +
    '件。ファイルを開いて読む ' + sec(r.readMs) + '秒・まとめの読み書き ' + sec(r.cacheMs) + '秒・ファイルの確かめ ' + sec(check) + '秒' +
    (r.cacheError ? '。まとめを書けませんでした：' + r.cacheError : '') + '）・審査 ' + sec(j.t2 - j.t1) +
    '秒・書き込み ' + sec(now - j.t2) + '秒・全体 ' + sec(now - startedAt) + '秒';
}

/**
 * シートの中身を、1回の書き込みで rows に置き換える。前の中身のほうが大きければ、はみ出した所は空の文字で上書きする。
 * 「消してから書く」と、途中で止まったときや、書いている間に結果のページが読んだときに、空や書きかけのシートになるため（申し送り No.106）。
 * 戻り値：{range（書いた範囲）, values（書いた中身。はみ出しの空の行も入る）}。色などを付けるため。rows も前の中身もなければ null
 */
function replaceSheetValues_(sh, rows, numberFormat) {
  const width = Math.max(rows.length ? rows[0].length : 0, sh.getLastColumn());
  const height = Math.max(rows.length, sh.getLastRow());
  if (!width || !height) return null;
  const out = [];
  for (let i = 0; i < height; i++) {
    const r = rows[i] || [], o = [];
    for (let k = 0; k < width; k++) o.push(k < r.length && r[k] != null ? r[k] : '');
    out.push(o);
  }
  const range = sh.getRange(1, 1, height, width);
  if (numberFormat) range.setNumberFormat(numberFormat);
  range.setValues(out);
  return { range: range, values: out };
}

function logFolder_() {
  const url = basicValue_('ログのフォルダ');
  const m = /[-\w]{25,}/.exec(url);
  if (!m) throw new Error('「基本設定」シートに、ログのフォルダのURLを入れてください');
  return DriveApp.getFolderById(m[0]);
}

/** LCR のファイル名に使えない文字（/ \\ : * ? " < > | と空白）を「_」にする（メール送信担当） */
function lcrFilePart_(s) {
  return String(s).replace(/[\/\\:*?"<>|\s]/g, '_');
}

/**
 * 審査のたびに、前のLCRフォルダをごみ箱に移して作り直し、全局分のLCRの文面を1つのファイルにまとめて置く。
 * （局ごとのファイルを作るのは時間がかかるので、「4. LCRをファイルに書き出す」で分けて行う）
 */
function saveLcrData_(result, folder) {
  const it = folder.getFoldersByName(LCR_FOLDER_NAME);
  while (it.hasNext()) it.next().setTrashed(true);
  const out = folder.createFolder(LCR_FOLDER_NAME);
  // どの開催部門の種目にも当たらないログ（委員が「種目の変更」で直すまで、順位にも入れない）の LCR は作らない（申し送り No.150）
  const items = result.logs.filter(function (l) { return !l.sectionUnknown; }).map(function (l) {
    // email・logFile・category はLCRのメール送信（97_gas_lcrmail.js）、opName（サマリーのNAME）は参加証（94_gas_certificate.js）で使う。
    // section：開催部門名（なければ ''）。ファイル名は「LCR_JA0RL_7MHz部門.txt」（開催部門がなければ「LCR_JA0RL.txt」）
    // entry：1局が2つ以上の種目に出るコンテスト（「1局が出せる種目の数」が2以上）は種目コード。ファイル名は「LCR_JA0RL_NCHF.txt」（No.212）
    const section = String(l.section || '');
    const entry = multiEntryContest(result.config) ? String(l.categoryCode || '') : '';
    return { name: 'LCR_' + lcrFilePart_(l.call.full) + (section ? '_' + lcrFilePart_(section) : '') + (entry ? '_' + lcrFilePart_(entry) : '') + '.txt',
      call: l.call.full, text: buildLcr(l, result),
      category: l.categoryCode || '', email: String(l.parsed.summary.EMAIL || ''), logFile: String(l.id || ''),
      opName: String(l.parsed.summary.NAME || '').trim(), section: section, entry: entry };
  });
  // 同じ呼出符号のログが2つ以上あるとファイル名が重なるので、番号を付けて分ける
  const seen = {};
  items.forEach(function (x) {
    if (seen[x.name]) { seen[x.name]++; x.name = x.name.replace(/\.txt$/, '_' + seen[x.name] + '.txt'); }
    else seen[x.name] = 1;
  });
  out.createFile(LCR_DATA_FILE, JSON.stringify({ createdAt: new Date().toISOString(), items: items }), MimeType.PLAIN_TEXT);
}

/**
 * 審査結果・局別一覧・要確認のシートを書く。どのシートも、消さずに1回の書き込みで置き換える（replaceSheetValues_）。
 * 表彰する局の行の色は1回で付ける（1行ずつ付けると、局が多いとき時間がかかる。申し送り No.106）
 */
function writeResult_(result) {
  // 審査結果：部門ごとに順位の順で並べる
  const res = bookSheet_(BOOK_JUDGE, SHEET_RESULT); // 91_gas_books.js（なければ決まった場所に作る）
  res.setFrozenRows(0);
  const rk = buildRankingTable(result, { sheet: true }); // シートだけ交信局数を2列（ログ・審査後）にする（No.132）
  const out = replaceSheetValues_(res, rk.rows);
  const width = rk.rows[0].length;
  const set = function (list) { const o = {}; (list || []).forEach(function (i) { o[i] = true; }); return o; };
  const title = set(rk.titleRows), header = set(rk.headerRows), award = set(rk.awardRows); // 表彰する局・クラブの行にも色
  // 色は全部の行を1回で付ける（前の中身の残りの行は色を消す）。太字・大きさは、いったん全部を戻してから、見出しの行だけに付ける
  out.range.setFontWeight('normal').setFontSize(10).setBackgrounds(out.values.map(function (r, i) {
    const c = award[i] ? '#fff2cc' : header[i] ? '#f1f3f4' : title[i] ? '#dde7f3' : null;
    return r.map(function () { return c; });
  }));
  rk.titleRows.forEach(function (i) { res.getRange(i + 1, 1, 1, width).setFontWeight('bold').setFontSize(12); });
  rk.headerRows.forEach(function (i) { res.getRange(i + 1, 1, 1, width).setFontWeight('bold'); });
  res.autoResizeColumns(1, width);

  // 局ごとの一覧（呼出符号順）は別のシートに残す
  const lst = bookSheet_(BOOK_JUDGE, SHEET_STATIONS);
  const table = buildCommitteeTable(result);
  const body = table.slice(1).sort(function (a, b) { return String(a[0]).localeCompare(String(b[0])); });
  const all = [table[0]].concat(body);
  replaceSheetValues_(lst, all);
  lst.getRange(1, 1, 1, all[0].length).setFontWeight('bold');
  lst.setFrozenRows(1);

  const al = bookSheet_(BOOK_JUDGE, SHEET_ALERTS);
  // 開催部門のあるコンテスト（新潟）は、呼出符号の右に列「開催部門」（No.145）
  const bySection = !!(result.sections && result.sections.length);
  const row = function (call, section, a) { return bySection ? [call, section || '', a.level, a.message] : [call, a.level, a.message]; };
  const rows = [bySection ? ['呼出符号', '開催部門', '区分', '内容'] : ['呼出符号', '区分', '内容']];
  result.alerts.forEach(function (a) { rows.push(row('（全体）', a.section, a)); });
  result.logs.forEach(function (l) {
    l.alerts.forEach(function (a) { rows.push(row(entryCallLabel(l), l.section, a)); }); // 同じ局のエントリーは「JA0RL（NCVU）」（No.211）
  });
  const ar = replaceSheetValues_(al, rows).values;
  const lv = bySection ? 2 : 1; // 区分の列
  al.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  // 区分の色：要確認・不備は赤、注意は黄色、情報は薄い青（前の中身の残りの行は色を消す）
  if (ar.length > 1) {
    al.getRange(2, lv + 1, ar.length - 1, 1).setBackgrounds(ar.slice(1).map(function (r) { return [ALERT_COLORS[r[lv]] || null]; }));
  }
  al.setFrozenRows(1);
}

/**
 * メニュー「審査結果を確定する」（管理用アカウントだけ）：審査をもう一度行い、その結果から「確定結果」シートを作る（結果のページに出る）。
 * 「審査結果」シートの表示は写さない（シートを手で直しても、公開される結果は変わらない。シートの整理 D）。
 * 審査結果・局別一覧・要確認のシートも、この審査の結果で書き直す（LCRのデータは作り直さない）。
 * 何度でもやり直せる（上書き）。形は buildConfirmedResult（30_lcr.js）。
 * 確定結果は、審査が終わってから、いちばん先に1回の書き込みで置き換える。途中で止まっても、前の確定結果が残る（空や書きかけにならない。No.106）
 */
function menuConfirmResult() {
  const startedAt = Date.now();
  requireMailAccount_('審査結果の確定'); // 管理用アカウントだけ（96_gas_intake.js。シートの整理 D）
  const ui = SpreadsheetApp.getUi();
  const notReady = judgeNotReady_('審査結果の確定'); // 規約・基本設定が空なら、確かめの画面を出す前に止める（No.179）
  if (notReady) { ui.alert(notReady); return; }
  const ok = ui.alert('審査結果を確定する', '提出ログのフォルダのログを、もう一度審査して、その結果を結果のページに出します（公開します）。\n' +
    'この結果を公開します。よろしいですか？', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) { ui.alert('ほかの委員が審査の処理をしています。終わってから、もう一度実行してください。'); return; }
  try {
    const j = judgeFolderNow_(startedAt, '審査結果の確定');
    const at = minutesToJst(Math.floor(Date.now() / 60000));
    const table = buildRankingTable(j.result).rows.map(function (r) { return r.map(function (v) { return v == null ? '' : String(v); }); });
    while (table.length && table[table.length - 1].every(function (v) { return v === ''; })) table.pop(); // 最後の空の行は入れない（前の版と同じ形）
    const rows = buildConfirmedResult(table, at, j.result); // チェックログの表に、局の一覧の種目の変更・公開する理由を足す（No.125）
    replaceSheetValues_(bookSheet_(BOOK_JUDGE, SHEET_CONFIRMED), rows, '@');
    // 公開ログ：確定結果に載る局の、採用したログの交信の行だけ（サマリーシートの部分は入れない）。設定にかかわらず作る（No.186）
    const pub = buildPublicLog(j.result);
    replaceSheetValues_(bookSheet_(BOOK_JUDGE, SHEET_PUBLIC_LOG), pub, '@');
    const n = rows.filter(function (r) { return r[0] === '局' || r[0] === 'クラブ'; }).length;
    logHistory_('審査結果を確定しました（ログ ' + j.logs.length + ' 件をもう一度審査。確定日時 ' + at + '、局・クラブの行 ' + n + ' 行。公開ログ ' + (pub.length - 1) + ' 交信。' + judgeTimes_(j, startedAt) + '）');
    writeResult_(j.result);
    ui.alert('ログ ' + j.logs.length + ' 件をもう一度審査して、審査結果を確定しました（確定日時 ' + at + '）。結果のページに出ます（すぐに出すときは、結果のページのメニュー「すぐに新しい内容にする」）。\n' +
      '「審査結果」「局別一覧」「要確認」のシートも、この審査の結果にしました。ログや局の一覧を直したときは、もう一度「審査結果を確定する」を実行してください。');
  } finally {
    lock.releaseLock();
  }
}

/** メニュー「確定を取り消す」（管理用アカウントだけ）：「確定結果」「公開ログ」シートを空にする（結果のページは「審査中です」に戻る） */
function menuCancelConfirm() {
  requireMailAccount_('確定の取り消し'); // 管理用アカウントだけ
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_CONFIRMED);
  if (!sh || sh.getLastRow() < 1) { ui.alert('まだ確定していません（「' + SHEET_CONFIRMED + '」シートは空です）。'); return; }
  const ok = ui.alert('確定を取り消す', '結果のページは「審査中です」に戻ります。よろしいですか？', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  sh.clear();
  const pub = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PUBLIC_LOG); // 公開ログも空にする（No.186）
  if (pub) pub.clear();
  logHistory_('審査結果の確定を取り消しました');
  ui.alert('確定を取り消しました。結果のページは「審査中です」になります。');
}

/** 「要確認」シートの区分の色 */
const ALERT_COLORS = { '要確認': '#f4cccc', '不備': '#f4cccc', '注意': '#fff2cc', '情報': '#cfe2f3' };

/**
 * 審査で使うシートの入力欄をプルダウンにする（打ち間違いを防ぐ）。何度実行してもよい。
 *   「局の一覧」の「局区分（管内局／管外局）」：管内局・管外局、「種目の変更」：種目表の種目コードと CHECKLOG
 *   「基本設定」の「ファイルの種類」：テンプレート・審査用
 * 種目コードは規約のファイルから読む（loadConfig_）。読めないときは、それを使うプルダウンだけ付けずに進み、
 * 読めなかった理由を返す（付けられたときは ''）。「1. 初期設定」が止まらないようにするため
 */
function setupJudgeDropdowns_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let cfg = null, error = '';
  try { cfg = loadConfig_(); } catch (e) { error = e.message; }
  const rule = function (list, help) {
    return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).setHelpText(help).build();
  };
  const st = stationSheet_();
  const column = function (head, list, help) {
    if (st.getMaxRows() < 2) return;
    st.getRange(2, SC[head] + 1, st.getMaxRows() - 1, 1).setDataValidation(rule(list, help));
  };
  const clsList = cfg ? settingsClsList(cfg) : ['管内局', '管外局']; // 3つ目の局区分（三重の県人局）があれば、それも選べる（No.268）
  column('局区分（管内局／管外局）', clsList, 'JARLへの照会結果（' + clsList.join('・') + '）を選ぶ。空なら種目のとおり');
  column('登録クラブ対抗に数える', ['数える', '数えない'], 'このエントリーを登録クラブ対抗に数えるか（委員会が決める）。空なら規約の設定のとおり');
  if (cfg) {
    const codes = cfg.categories.map(function (c) { return c.code; }).filter(function (c, i, a) { return a.indexOf(c) === i; }).concat([cfg.checklogCodes[0]]); // 管内局と管外局で同じコードは1つ（No.205）
    column('種目の変更', codes, '種目表の種目コードから選ぶ。チェックログにするときは ' + cfg.checklogCodes[0] + '。空なら申告のとおり');
  }
  const basic = ss.getSheetByName(SHEET_BASIC);
  if (basic && basic.getLastRow() > 1) {
    const labels = basic.getRange(2, 1, basic.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return r[0]; });
    const i = labels.indexOf('ファイルの種類');
    if (i >= 0) basic.getRange(i + 2, 2).setDataValidation(rule(['テンプレート', '審査用'], 'テンプレートなら「テンプレート」、年ごとの審査用なら「審査用」'));
  }
  return error;
}

/**
 * 審査で見つかった、委員会の確認が必要な局（種目の変更・局区分の候補・サマリーシートに「チェックログ」とある局）を「局の一覧」に足す。
 * すでに行があれば何もしない（委員が入れた値は変えない）。確かめることは「要確認」シートに出ているので、ここには書かない。
 * 戻り値：足した局の数
 */
function addSuggestedCalls_(sg) {
  if (!sg) return 0;
  const checklogs = sg.checklogs || [];
  const entries = (sg.categoryChanges || []).concat(sg.exceptions || [], checklogs).map(function (x) { return { call: x.call, section: x.section || '', entry: x.entry || 0 }; });
  if (!entries.length) return 0;
  const r = stationListWriteLeft_(entries);
  // サマリーシートに「チェックログ」とある局のうち、ログ全体がチェックログと確かに読めた局は、新しく足した行だけ
  // 「種目の変更」に CHECKLOG を入れる（委員が直した後は上書きしない。申し送り No.125）
  const sh = r.added ? stationSheet_() : null;
  checklogs.forEach(function (x) {
    const row = r.addedRows && r.addedRows[stationKey_(normalizeCall(x.call).base, x.section || '', x.entry || 0)];
    if (x.certain && row) sh.getRange(row, SC['種目の変更'] + 1).setValue(x.code);
  });
  if (r.added) setupJudgeDropdowns_(); // 足した行にもプルダウンを付ける
  return r.added;
}

/** LCRを局ごとのファイルに書き出す。時間が足りなければ途中で止め、もう一度実行すると続きから書く */
function menuWriteLcrFiles() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('LCRの書き出し'); } catch (e) { ui.alert(e.message); return; } // 管理用アカウントだけ（シートの整理 D）
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) { ui.alert('ほかの委員が処理をしています。終わってから、もう一度実行してください。'); return; }
  try {
    const t0 = Date.now();
    let folder;
    try { folder = logFolder_(); } catch (e) { ui.alert(e.message); return; } // ログのフォルダが空など（エラーで落とさない。申し送り No.181）
    const it = folder.getFoldersByName(LCR_FOLDER_NAME);
    if (!it.hasNext()) { ui.alert('先に「3. フォルダのログを審査する」を実行してください。'); return; }
    const out = it.next();
    const df = out.getFilesByName(LCR_DATA_FILE);
    if (!df.hasNext()) { ui.alert('先に「3. フォルダのログを審査する」を実行してください。'); return; }
    const data = JSON.parse(df.next().getBlob().getDataAsString('UTF-8'));
    // すでに書いたファイル（前回の続き）は飛ばす
    const done = {};
    const ex = out.getFiles();
    while (ex.hasNext()) done[ex.next().getName()] = true;
    // ファイルを続けて作ると、ドライブが一時的に断ること（「サービス エラー: ドライブ」）がある。
    // そのときは少し待って作り直す（5秒・10秒・20秒）。エラーでもファイルができていることがあるので、作り直す前に確かめる
    const createWithRetry = function (x) {
      const waits = [5000, 10000, 20000];
      for (let k = 0; ; k++) {
        try {
          out.createFile(x.name, x.text, MimeType.PLAIN_TEXT);
          return;
        } catch (e) {
          if (k >= waits.length) throw e;
          Utilities.sleep(waits[k]);
          if (out.getFilesByName(x.name).hasNext()) return;
        }
      }
    };
    let wrote = 0, stopped = false, driveError = '';
    for (let i = 0; i < data.items.length; i++) {
      const x = data.items[i];
      if (done[x.name]) continue;
      if (Date.now() - t0 > TIME_BUDGET_MS) { stopped = true; break; }
      try {
        createWithRetry(x);
      } catch (e) {
        // 作り直しても断られたら、ここで止める（もう一度実行すると続きから書く）
        driveError = String(e && e.message || e);
        break;
      }
      done[x.name] = true;
      wrote++;
    }
    const rest = data.items.filter(function (x) { return !done[x.name]; }).length;
    logHistory_('LCRを ' + wrote + ' 局分書き出しました' + (rest ? '（残り ' + rest + ' 局）' : '（全局完了）') +
      (driveError ? '。ドライブのエラーで止まりました：' + driveError : ''));
    if (driveError) {
      ui.alert('LCRを ' + wrote + ' 局分書き出したところで、ドライブのエラーで止まりました（' + driveError + '）。残りが ' + rest + ' 局あります。\n' +
        'ドライブが一時的に混んでいることが多いので、少し時間をおいて、もう一度「4. LCRをファイルに書き出す」を実行してください。続きから書き出します。');
    } else if (stopped || rest) {
      ui.alert('LCRを ' + wrote + ' 局分書き出しました。残りが ' + rest + ' 局あります。\n' +
        'もう一度「4. LCRをファイルに書き出す」を実行すると、続きから書き出します。');
    } else {
      ui.alert('LCRを書き出しました（全 ' + data.items.length + ' 局）。ログのフォルダの中の「LCR」フォルダにあります。');
    }
  } finally {
    lock.releaseLock();
  }
}

function logHistory_(text) {
  const sh = bookSheet_(BOOK_JUDGE, SHEET_HISTORY); // 91_gas_books.js（なければ決まった場所に、見出しを付けて作る）
  sh.appendRow([new Date(), Session.getActiveUser().getEmail() || '（不明）', text]);
}

// ===== 91_gas_books.js =====
/**
 * 3つのファイル・シートの一覧・「基本設定」の行の一覧（GAS専用。設定担当。シートの整理 段階1：申し送り No.75）
 *
 * 決まりは docs/指示書_シートの整理.md（決まったこと B・C・D・G）と docs/ドライブのフォルダの作り.md。
 *   審査のファイル（このファイル。審査_XXX）：基本設定・局の一覧・要確認・審査結果・局別一覧・確定結果・変更履歴
 *   規約のファイル（規約_XXX）：規約_ の6枚・マルチ一覧・登録クラブ一覧
 *   メールのファイル（メール_XXX）：案内メール・受付履歴・LCR送信・参加証送信・返信文面
 * ほかの2つのファイルは、審査のファイルと同じフォルダに作り、「基本設定」にURLを書いてつなぐ。
 *
 *   book_(kind) / bookFor_(ss, kind) … ファイルを開く（kind：BOOK_JUDGE・BOOK_SETTINGS・BOOK_MAIL）。
 *                                      bookFor_ は「このファイル」がない所（Webページ）で、審査のファイル ss を渡して使う
 *   bookSheet_(kind, name) / bookSheetFor_(ss, kind, name) … シートを取る。なければ、シートの一覧で決めた場所・色で作る。
 *                                      処理がシートを作ったり動かしたりするのは、この関数（と「1. 初期設定」）だけにする
 *   setupBooks_() … 「1. 初期設定」で呼ぶ。基本設定を決めた順で作り、3つのファイルを用意し、全部のシートを並べ、守り方をかける。
 *                   「ログのフォルダ」が空なら「提出ログ」のフォルダを入れ、「編集できる委員」に共有を付ける
 *   requireSetupAccount_(what) … 「1. 初期設定」「新年度の準備」の初めに呼ぶ。管理用アカウント（空なら持ち主）でなければ止める
 *   bookShareCommittee_(ss) … 「編集できる委員」に共有を付ける（審査・規約のファイルは編集者、メールのファイルは閲覧者）。
 *                   メニュー「委員の共有をそろえる」（menuShareCommittee）も
 * このファイルには onOpen・doGet を作らない（Webページの組み立てにも入れられるように）。
 */

const BOOK_JUDGE = 'judge';
const BOOK_SETTINGS = 'settings';
const BOOK_MAIL = 'mail';

// 審査のファイル以外の2つ：「基本設定」の行の名前と、ファイルの名前の頭（「審査_2027」なら「規約_2027」）
const BOOK_FILES = {
  settings: { label: '規約のファイル', prefix: '規約' },
  mail: { label: 'メールのファイル', prefix: 'メール' }
};

// タブの色：緑＝委員が書く、青＝プログラムが書く（見るだけ）、灰＝記録、橙＝メールのファイル
const BOOK_TAB_COLORS = { green: '#6aa84f', blue: '#3d85c6', gray: '#999999', orange: '#e69138' };
const BOOK_PROTECT_DESC = 'シートの整理（91_gas_books.js）';
const BOOK_NOT_JUDGED = 'まだ審査していません';

/**
 * シートの一覧（決まったこと C・D）。ファイルごとに、この順に並べる。
 *   color：タブの色。protect：守り方（none＝守らない、warning＝警告だけ、owner＝持ち主と管理用アカウントだけ、basic＝基本設定の決まり）
 *   header：見出しの行（ないシートを作るときに書く）。今の見出しの定数があればそれを使う（段階2で各担当が書き足す）
 *   empty：ないシートを作るときに、見出しの代わりに入れる1行
 */
const BOOK_SHEETS = {
  judge: [
    { name: '基本設定', color: 'green', protect: 'basic' },
    { name: '局の一覧', color: 'green', protect: 'none', header: function () { return typeof STATION_LIST_HEADER !== 'undefined' ? STATION_LIST_HEADER : null; } }, // 見出しは審査担当（90_gas_main.js）。左側だけの警告は protectStationLeft_（90_gas_main.js）
    { name: '要確認', color: 'blue', protect: 'warning', empty: BOOK_NOT_JUDGED },
    { name: '審査結果', color: 'blue', protect: 'warning', empty: BOOK_NOT_JUDGED },
    { name: '局別一覧', color: 'blue', protect: 'warning', empty: BOOK_NOT_JUDGED },
    { name: '確定結果', color: 'blue', protect: 'owner' },
    { name: '公開ログ', color: 'blue', protect: 'owner', header: function () { return typeof PUBLIC_LOG_HEADER !== 'undefined' ? PUBLIC_LOG_HEADER : null; } }, // 交信ログの公開（審査担当が確定のときに作る。見出しは 30_lcr.js。申し送り No.191）
    { name: '変更履歴', color: 'gray', protect: 'warning', header: function () { return ['日時', '操作した委員', '内容']; } }
  ],
  // 規約のファイル：よく変える順に左から（緑）、ほとんど変えないシートは右に（灰）。2026-11-07、指示書_テンプレートを空から始める の 2.4
  settings: [
    { name: '規約_基本', color: 'green', protect: 'none' },
    { name: '規約_種目', color: 'green', protect: 'none' },
    { name: '規約_部門と表彰', color: 'green', protect: 'none' },
    { name: '規約_開催部門', color: 'green', protect: 'none' }, // 新潟・ギガヘルツ対応（docs/指示書_新潟・ギガヘルツ対応_1.md の 1.）
    { name: '規約_得点', color: 'green', protect: 'none' },
    { name: '規約_時間帯', color: 'green', protect: 'none' }, // バンド（とモード）ごとの時間帯（ほぼ対応の5件の F2。申し送り No.224）
    { name: '規約_条件', color: 'green', protect: 'none' }, // 参加の条件（洗い出しの22件の H7。申し送り No.275）
    { name: '規約_係数', color: 'green', protect: 'none' }, // 局ごとの係数（△から対応する20件の J5。申し送り No.304）
    { name: '規約_全部と交信', color: 'green', protect: 'none' }, // 全部と交信したら掛ける数（奈良 2m SSB。K1。申し送り No.331）
    { name: '規約_賞', color: 'green', protect: 'none' }, // 交信局数で出す賞（QSO パーティー。L2。申し送り No.337）
    { name: '規約_意見欄の希望', color: 'green', protect: 'none' }, // 意見欄の語で読む希望（JAG のステッカー。L3。申し送り No.337）
    { name: '規約_電文', color: 'green', protect: 'none' }, // 電文を交換する形の点と決まり（JA0-OSO。P1。申し送り No.345）
    { name: '規約_マルチ', color: 'gray', protect: 'none' },
    { name: '規約_バンド', color: 'gray', protect: 'none' },
    { name: '規約_チェック', color: 'gray', protect: 'none' },
    { name: 'マルチ一覧', color: 'blue', protect: 'owner', header: function () { return typeof MASTER_HEADER !== 'undefined' ? MASTER_HEADER : null; } }, // 見出しは審査担当（90_gas_main.js）
    { name: '登録クラブ一覧', color: 'blue', protect: 'owner', header: function () { return typeof CLUBS_HEADER !== 'undefined' ? CLUBS_HEADER : null; } } // 見出しは審査担当（90_gas_main.js）
  ],
  mail: [
    { name: '案内メール', color: 'orange', protect: 'owner', header: function () { return typeof GUIDE_HEADER !== 'undefined' ? GUIDE_HEADER : null; } },
    { name: '受付履歴', color: 'orange', protect: 'owner', header: function () { return typeof INTAKE_HEADER !== 'undefined' ? INTAKE_HEADER : null; } },
    { name: 'LCR送信', color: 'orange', protect: 'owner', header: function () { return typeof LCRMAIL_HEADER !== 'undefined' ? LCRMAIL_HEADER : null; } },
    { name: '参加証送信', color: 'orange', protect: 'owner', header: function () { return typeof CERTMAIL_HEADER !== 'undefined' ? CERTMAIL_HEADER : null; } },
    { name: '返信文面', color: 'orange', protect: 'owner', header: function () { return typeof REPLY_HEADER !== 'undefined' ? REPLY_HEADER : null; } } // 見出しは受付担当（96_gas_intake.js）
  ]
};

// ------------------------------------------------------------------ 「基本設定」の行の一覧（決まったこと B）

const BASIC_HEADER = ['項目', '値', '終了日時', '説明'];
const BASIC_GROUP_YEAR = '■ その年のコンテストの情報（毎年書き換える）';
const BASIC_GROUP_FILES = '■ ファイルの場所など（ほとんど自動で入る。管理用アカウントだけが書ける）';
const BASIC_COLORS = { group: '#d9d9d9', auto: '#e8f0fe', unusedC: '#efefef' };
const BASIC_DATETIME_FORMAT = 'yyyy-mm-dd hh:mm';
const COMMITTEE_LABEL = '編集できる委員';
const BOOK_ADMIN_LABEL = '管理用アカウント'; // 受付担当の MAIL_ACCOUNT_LABEL と同じ（このファイルは Webページにも入るので、ここにも持つ）
const BOOK_LOG_LABEL = 'ログのフォルダ';
const BOOK_LOG_FOLDER = '提出ログ'; // docs/ドライブのフォルダの作り.md（新年度の準備の LOG_FOLDER_NAME と同じ）

/**
 * 行の一覧。group：まとまりの見出しの行。label：項目。value：はじめの値（行がないときだけ入れる）。
 * choices：選ぶ行のプルダウンの値（「1. 初期設定」で付ける）。
 * sample・endSample：JA0 VHF の値（テストのときだけ使う。settingsTemplateIsJa0_。コンテストごとに違う行は、テンプレートでは空にする）。
 * auto：自動で入る行（値の列の色を変える）。period：開催期間の行（B 開始・C 終了）。help：説明（D 列）
 * 行の名前は、ほかの担当の定数と同じにする（ORGANIZER_LABEL・MAIL_ACCOUNT_LABEL・CERT_SAMPLE_LABEL・GUIDE_*_LABEL・PUBLIC_REGISTRY_LABEL など）
 */
const BASIC_ROWS = [
  { group: BASIC_GROUP_YEAR },
  { label: 'コンテスト名', value: '', sample: 'JA0 VHFコンテスト', help: 'LCR・メール・Webページに出す名前。年は入れない（開催期間の年が自動で付く）' },
  { label: '開催回', value: '', help: '例：73 と入れると「第73回」と表示する。空なら表示しない。新年度の準備で入る' },
  { label: '開催期間1', value: '', end: '', sample: '2026-05-09 21:00', endSample: '2026-05-10 12:00', period: true,
    help: 'B 列に開始日時、C 列に終了日時（日本時間）。日付と時刻の間は半角スペース（例：2026-05-09 21:00）' },
  { label: '開催期間2', value: '', end: '', period: true, help: '期間が分かれているときだけ入れる（B 開始・C 終了）。空なら使わない' },
  { label: '開催期間3', value: '', end: '', period: true, help: '同上。もっと要るときは「開催期間4」の行を手で足せば読む（「1. 初期設定」で、この行のすぐ下に並ぶ）' },
  { label: '主催者', value: '', sample: 'JA0 VHFコンテスト委員会', help: '受付ページ・メールの差出人名・結びに出す主催者の名前' },
  { label: '受付締切', value: '', help: 'これより後に届いたログは「締切後」として受け付ける（例：2026-06-10 23:59）。空なら締切なし' },
  { label: 'ジュニア部門の生年月日の区切り', value: '', sample: '2008-04-02',
    help: 'この日以降に生まれた方がジュニア部門の対象（例：2026年は 2008-04-02）。生年月日の確認は「規約のファイル」の「規約_部門と表彰」で決める。新年度の準備で1年進む' },
  { label: '問い合わせ先', value: '', help: '受付ページ（ログの提出画面）とメールに出す問い合わせ先。受付用のメールの宛先とは別のものにする。空なら出さない' },
  { label: '委員会URL', value: '', help: '委員会の公式ホームページのURL。メールの文面と参加証の {委員会URL} に入る' },
  { label: '委員の合言葉', value: '', help: '紙で届いたログを委員がフォームで入れるときの合言葉。空ならこの機能は使えない' },
  // 次の2行の名前は受付担当の INTAKE_MAIL_USE_LABEL・INTAKE_MAIL_TO_LABEL（96_gas_intake.js）と同じ。このファイルは Webページにも入るので文字で書く（申し送り No.120）
  { label: 'メールでの受付', value: '使わない', help: '初めは「使わない」（受付ページの提出だけを受け付ける。申し送り No.135）。「使う」なら、管理用アカウントのGmailに届いたメールのログを受け付ける。「使わない」なら受信トレイを読まず、受付ページ（ログ入力フォーム・アップロード）の提出だけを受け付ける' },
  { label: '受け付けるメールの宛先', value: '', help: '空なら、このGmailの受信トレイに届いたメールをすべて受け付ける（このアカウントでほかのコンテストも受け付けていると、そのログも取り込んでしまう）。ほかのコンテストと同じアカウントを使うときは、コンテストごとの宛先（例：ja0rl+ja0vhf@gmail.com）を入れると、その宛先に送られたメールだけを受け付ける' },
  { label: '受付番号の頭', value: '', sample: 'JA0VHF', help: '受付番号の「-」の前に付ける文字（例：JA0VHF とすると JA0VHF-001）。空なら 001 のように数字だけ' },
  // 名前と選ぶ値は 11_settings.js の SETTINGS_LOG_PUBLICATION_LABEL・SETTINGS_LOG_PUBLICATION_CHOICES と同じ（このファイルは 11 なしで読まれることもあるので文字で書く）
  { label: '交信ログの公開', value: '公開しない', choices: ['公開しない', '交信だけ公開', '審査の印も公開'],
    help: '結果の確定後、結果ページで各局の交信ログを公開するか。公開すると、受付ページにもそのことが出ます（「交信だけ公開」は交信の行だけ、「審査の印も公開」は重複などの審査の印と得点も。名前・住所などは出しません）' },
  { group: BASIC_GROUP_FILES },
  { label: 'ファイルの種類', value: 'テンプレート', auto: true, help: 'テンプレートなら「テンプレート」、年ごとの審査用なら「審査用」。新年度の準備で作ったファイルには自動で「審査用」が入る' },
  { label: '管理用アカウント', value: '', auto: true, help: 'メールの処理・確定・初期設定などを動かせるアカウント（Googleアカウントのメールアドレス）。このファイルの持ち主と同じアカウントにする。空なら「1. 初期設定」で持ち主のアドレスが入る' },
  { label: COMMITTEE_LABEL, value: '', help: '審査・規約のファイルを編集できる委員（Googleアカウントのメールアドレス）。読点・カンマ・改行で区切って並べる。メールのファイルは閲覧だけになる。「1. 初期設定」「新年度の準備」「委員の共有をそろえる」で共有が付く。管理用アカウントだけが書ける' },
  { label: BOOK_FILES.settings.label, value: '', auto: true, help: '規約・マルチ一覧・登録クラブ一覧のスプレッドシート（規約_XXX）のURL。空なら「1. 初期設定」で、このファイルと同じフォルダに作られる' },
  { label: BOOK_FILES.mail.label, value: '', auto: true, help: '受付履歴・返信文面・LCR送信などのスプレッドシート（メール_XXX）のURL。空なら「1. 初期設定」で、このファイルと同じフォルダに作られる' },
  { label: 'ログのフォルダ', value: '', auto: true, help: '提出ログのフォルダ（このファイルと同じフォルダの「提出ログ」）のURL。空なら「1. 初期設定」で入る（なければ作る）。新年度の準備でも入る' },
  { label: '年度フォルダの置き場所', value: '', auto: true, help: 'テンプレートで1回だけ入れる：親フォルダ「コンテスト自動審査システム」のURL。新年度の準備で、年度フォルダがここにできる' },
  { label: '前年の審査用スプレッドシート', value: '', auto: true, help: '前の年の審査のファイルのURL。新年度の準備で入る（案内メールの送り先を読む）' },
  { label: '参加証の見本', value: '', auto: true, help: '参加証の見本（Googleスライド）のURL。「参加証の見本を作る」・新年度の準備で入る' },
  { label: '受付ページのスプレッドシート', value: '', auto: true, help: '受付ページのスプレッドシート（「登録」の表がある）のURL。受付ページのメニューで入る' },
  { label: '受付ページのURL', value: '', auto: true, help: '受付ページのURL。受付ページのメニューで入る。メールの {受付ページのURL} に入る' },
  { label: '結果のページのURL', value: '', auto: true, help: '結果のページのURL。結果ページのメニューで入る。メールの {結果のページのURL} に入る' },
  { label: 'レコードのページのURL', value: '', auto: true, help: 'コンテストレコードのページのURL。レコードのページのメニューで入る。メールの {レコードのページのURL} に入る' }
];

/**
 * テンプレート（「1. 初期設定」で新しく作る「基本設定」の行・規約のファイル）を、JA0 VHF の値で作るか。ふだんは false（コンテストごとに
 * 違う所を空にして作る。規約は「規約をテキストから読み込む」で入れる。指示書_テンプレートを空から始める）。
 * テストのときだけ、この関数を true を返すように置きかえて、今までどおり JA0 VHF の値で作る（ほかの担当のテストが JA0 VHF の値を前提にしている）
 */
function settingsTemplateIsJa0_() {
  return false;
}

// ------------------------------------------------------------------ ファイルを開く

/** 審査のファイル ss から、kind のファイルを開く（BOOK_JUDGE なら ss そのもの）。URLが空・開けないときはエラー */
function bookFor_(ss, kind) {
  if (kind === BOOK_JUDGE) return ss;
  if (kind === BOOK_SETTINGS) return settingsSpreadsheetFor_(ss); // 92_gas_settings.js（Webページにも入っている）
  const info = BOOK_FILES[kind];
  if (!info) throw new Error('ファイルの種類「' + kind + '」が分かりません');
  settingsSpreadsheetCache_ = settingsSpreadsheetCache_ || {};
  const key = kind + ':' + ss.getId();
  if (settingsSpreadsheetCache_[key]) return settingsSpreadsheetCache_[key];
  const url = settingsBasicValue_(ss, info.label);
  if (!url) throw new Error('「基本設定」の「' + info.label + '」にURLがありません。「1. 初期設定」を実行すると作られます');
  const id = /[-\w]{25,}/.exec(url);
  try {
    if (!id) throw new Error('URLにファイルのIDがない');
    settingsSpreadsheetCache_[key] = SpreadsheetApp.openById(id[0]);
  } catch (e) {
    throw new Error(info.label + 'を開けません。「基本設定」の「' + info.label + '」のURLと、ファイルを見る権限を確かめてください：' + url);
  }
  return settingsSpreadsheetCache_[key];
}

/** このファイル（審査のファイル）から、kind のファイルを開く */
function book_(kind) {
  return bookFor_(SpreadsheetApp.getActiveSpreadsheet(), kind);
}

/** シートを取る。なければ、シートの一覧で決めた場所・色で作る（一覧にないシートは、いちばん後ろに作る） */
function bookSheetFor_(ss, kind, name) {
  const book = bookFor_(ss, kind);
  const sh = book.getSheetByName(name);
  if (sh) return sh;
  const list = BOOK_SHEETS[kind] || [];
  const def = list.filter(function (d) { return d.name === name; })[0];
  // 決めた順で、前にあるシートの数だけ前に置く（前のシートが消されていても、順は崩れない）
  const index = def ? list.slice(0, list.indexOf(def)).filter(function (d) { return book.getSheetByName(d.name); }).length : book.getSheets().length;
  return bookCreateSheet_(book, def || { name: name }, index);
}

/** このファイルから、kind のファイルのシートを取る */
function bookSheet_(kind, name) {
  return bookSheetFor_(SpreadsheetApp.getActiveSpreadsheet(), kind, name);
}

/** シートを作り、見出し（または空のときの1行）と色を付ける */
function bookCreateSheet_(book, def, index) {
  const sh = book.insertSheet(def.name, index);
  const header = def.header ? def.header() : null;
  if (header) {
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (def.empty) {
    sh.getRange(1, 1).setValue(def.empty);
  }
  if (def.color) bookTry_(function () { sh.setTabColor(BOOK_TAB_COLORS[def.color]); });
  return sh;
}

/**
 * シートの中身を空にする（シートは消さない。並び・色・守り方はそのまま）。新年度の準備が使う。
 * シートの一覧で「空のときの1行」があるシートはその1行に戻し、見出しがあるシートは1行目を残す。どちらもなければ全部消す
 */
function bookClearSheetFor_(ss, kind, name) {
  const book = bookFor_(ss, kind);
  const sh = book.getSheetByName(name);
  if (!sh) return;
  const def = (BOOK_SHEETS[kind] || []).filter(function (d) { return d.name === name; })[0] || {};
  if (def.empty) { sh.clear(); sh.getRange(1, 1).setValue(def.empty); return; }
  const header = def.header ? def.header() : null;
  if (!header) { sh.clear(); return; }
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(sh.getLastColumn(), header.length)).clearContent();
}

/** 見た目・守り方の失敗で、処理を止めない（失敗の文を返す。成功なら ''） */
function bookTry_(fn) {
  try { fn(); return ''; } catch (e) { return e && e.message ? e.message : String(e); }
}

// ------------------------------------------------------------------ 「1. 初期設定」

/**
 * 「1. 初期設定」から呼ぶ。基本設定を決めた順で作り、規約のファイルとメールのファイルを用意し（なければ同じフォルダに作る）、
 * 3つのファイルの全部のシートを決めた順・色で並べ、守り方をかけ、何も入っていない「シート1」を消す。
 * 戻り値：うまくいかなかったこと（守り方をかけられないなど）の文の一覧
 */
function setupBooks_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const warnings = [];
  setupBasicSheet_(ss);
  bookFillAdmin_(ss);
  const logWarn = bookTry_(function () { const m = bookEnsureLogFolder_(ss); if (m) warnings.push(m); });
  if (logWarn) warnings.push('「' + BOOK_LOG_FOLDER + '」のフォルダを用意できませんでした（' + logWarn + '）。「' + BOOK_LOG_LABEL + '」に手でURLを入れてください');
  [BOOK_SETTINGS, BOOK_MAIL].forEach(function (kind) { bookEnsureFile_(ss, kind); });
  setupSettingsSheets_(bookFor_(ss, BOOK_SETTINGS)); // 規約_ の6枚の中身（92_gas_settings.js）
  [BOOK_JUDGE, BOOK_SETTINGS, BOOK_MAIL].forEach(function (kind) {
    const book = bookFor_(ss, kind);
    bookArrange_(book, kind, warnings);
    bookProtect_(ss, book, kind, warnings);
  });
  return warnings.concat(bookShareCommittee_(ss));
}

/**
 * 「1. 初期設定」「新年度の準備」の初めに呼ぶ（指示書_シートの整理_追加 3.）。「管理用アカウント」に値があれば、そのアカウントだけ
 * （受付担当の requireMailAccount_）。空なら（いちばん最初の初期設定）、このファイルの持ち主だけ。持ち主が分からないとき
 * （共有ドライブなど）は止めない
 */
function requireSetupAccount_(what) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (settingsBasicValue_(ss, BOOK_ADMIN_LABEL)) { requireMailAccount_(what); return; } // 96_gas_intake.js
  let owner = '';
  bookTry_(function () { owner = String(DriveApp.getFileById(ss.getId()).getOwner().getEmail() || '').trim().toLowerCase(); });
  if (!owner) return;
  const me = currentMailUser_(); // 96_gas_intake.js
  if (me === owner) return;
  try { logHistory_('止めました：' + what + '（実行したアカウント：' + (me || '不明') + '、持ち主：' + owner + '）'); } catch (e) { /* 履歴に書けなくても止める */ }
  throw new Error(what + 'は、このファイルの持ち主（' + owner + '）で実行してください。「基本設定」の「' + BOOK_ADMIN_LABEL + '」が空のときは、持ち主だけが実行できます。' +
    (me ? '今のアカウント（' + me + '）では実行できません。' : '今のアカウントのアドレスが分からないため、実行できません。'));
}

/**
 * 「ログのフォルダ」が空なら、審査のファイルと同じフォルダの「提出ログ」を入れる（なければ作る。指示書_シートの整理_追加 12.）。
 * 値が入っていれば何もしない。戻り値：知らせの文（何もしなければ ''）
 */
function bookEnsureLogFolder_(ss) {
  if (settingsBasicValue_(ss, BOOK_LOG_LABEL)) return '';
  const parents = DriveApp.getFileById(ss.getId()).getParents();
  if (!parents.hasNext()) return '';
  const parent = parents.next();
  const it = parent.getFoldersByName(BOOK_LOG_FOLDER);
  const found = it.hasNext();
  const folder = found ? it.next() : parent.createFolder(BOOK_LOG_FOLDER);
  bookSetBasicValue_(ss, BOOK_LOG_LABEL, folder.getUrl());
  return '「' + BOOK_LOG_FOLDER + '」のフォルダを' + (found ? '見つけ' : '作り') + '、「' + BOOK_LOG_LABEL + '」に入れました';
}

/** 「編集できる委員」のアドレスの一覧（小文字。読点・カンマ・空白・改行で区切る。同じものは1つ） */
function bookCommitteeList_(ss) {
  return String(settingsBasicValue_(ss, COMMITTEE_LABEL) || '').split(/[、,，;；\s]+/)
    .map(function (x) { return x.trim().toLowerCase(); })
    .filter(function (x, i, a) { return x && a.indexOf(x) === i; });
}

/**
 * 「編集できる委員」に共有を付ける（指示書_シートの整理_追加 2.）。審査のファイル・規約のファイルは編集者、メールのファイルは閲覧者。
 * 権限は足すだけで、消さない。一覧にない人が共有されていれば知らせる（持ち主・管理用アカウントは除く）。メールのファイルの編集者に
 * 委員がいれば知らせる。「編集できる委員」が空なら何もしない。戻り値：知らせの文の一覧
 */
function bookShareCommittee_(ss) {
  const list = bookCommitteeList_(ss);
  if (!list.length) return [];
  const admin = String(settingsBasicValue_(ss, BOOK_ADMIN_LABEL) || '').trim().toLowerCase();
  const msgs = [];
  [[BOOK_JUDGE, '審査のファイル', true], [BOOK_SETTINGS, BOOK_FILES.settings.label, true], [BOOK_MAIL, BOOK_FILES.mail.label, false]].forEach(function (t) {
    const label = t[1], edit = t[2];
    const w = bookTry_(function () {
      const file = DriveApp.getFileById(bookFor_(ss, t[0]).getId());
      const emails = function (users) { return users.map(function (u) { return String(u.getEmail() || '').trim().toLowerCase(); }); };
      const editors = emails(file.getEditors()), viewers = emails(file.getViewers());
      let owner = '';
      bookTry_(function () { owner = String(file.getOwner().getEmail() || '').trim().toLowerCase(); });
      const added = [];
      list.forEach(function (m) {
        if (m === owner) return;
        if (edit) {
          if (editors.indexOf(m) < 0) { file.addEditor(m); added.push(m); }
        } else if (editors.indexOf(m) >= 0) {
          msgs.push(label + 'で、' + m + ' が編集者になっています。メールのファイルは、委員には閲覧だけにします。共有の設定で「閲覧者」に変えてください（親フォルダを編集者で共有していると、ここでは変えられません）');
        } else if (viewers.indexOf(m) < 0) { file.addViewer(m); added.push(m); }
      });
      if (added.length) msgs.push(label + 'を、' + added.join('、') + ' と共有しました（' + (edit ? '編集者' : '閲覧者') + '）');
      const extra = editors.concat(viewers).filter(function (m, i, a) {
        return m && a.indexOf(m) === i && m !== owner && m !== admin && list.indexOf(m) < 0;
      });
      if (extra.length) msgs.push(label + 'は、「' + COMMITTEE_LABEL + '」にいない人とも共有しています：' + extra.join('、') + '。要らなければ、共有の設定で手で外してください');
    });
    if (w) msgs.push(label + 'の共有を付けられませんでした（' + w + '）');
  });
  return msgs;
}

/** メニュー「委員の共有をそろえる」（管理用アカウントだけ）：「編集できる委員」に足りない権限を付け、そろっていない所を知らせる */
function menuShareCommittee() {
  requireMailAccount_('委員の共有をそろえる'); // 96_gas_intake.js
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  if (!bookCommitteeList_(ss).length) {
    ui.alert('「基本設定」の「' + COMMITTEE_LABEL + '」が空です。委員のGoogleアカウントのメールアドレスを、読点・カンマ・改行で区切って入れてから、もう一度実行してください。');
    return;
  }
  const msgs = bookShareCommittee_(ss);
  try { logHistory_('委員の共有をそろえました' + (msgs.length ? '（' + msgs.join('／') + '）' : '（変えた所なし）')); } catch (e) { /* 履歴に書けなくても続ける */ }
  ui.alert(msgs.length ? msgs.join('\n\n') : '委員の共有はそろっています（審査・規約のファイルは編集者、メールのファイルは閲覧者）。');
}

/**
 * 「基本設定」の「管理用アカウント」が空なら、審査のファイルの持ち主のメールアドレスを入れる（決まったこと D：管理用アカウント＝持ち主）。
 * 持ち主が分からないとき（取れないとき）は空のまま
 */
function bookFillAdmin_(ss) {
  if (settingsBasicValue_(ss, '管理用アカウント')) return;
  let owner = '';
  bookTry_(function () { owner = DriveApp.getFileById(ss.getId()).getOwner().getEmail(); });
  if (owner) bookSetBasicValue_(ss, '管理用アカウント', owner);
}

/** 「基本設定」の kind のファイルが空なら、審査のファイルと同じフォルダに作って、URLを書く */
function bookEnsureFile_(ss, kind) {
  const info = BOOK_FILES[kind];
  if (settingsBasicValue_(ss, info.label)) return;
  const m = /^審査_(.+)$/.exec(ss.getName());
  const book = SpreadsheetApp.create(m ? info.prefix + '_' + m[1] : info.prefix);
  const parents = DriveApp.getFileById(ss.getId()).getParents();
  if (parents.hasNext()) DriveApp.getFileById(book.getId()).moveTo(parents.next());
  bookSetBasicValue_(ss, info.label, book.getUrl());
  settingsSpreadsheetCache_ = settingsSpreadsheetCache_ || {};
  settingsSpreadsheetCache_[kind === BOOK_SETTINGS ? ss.getId() : kind + ':' + ss.getId()] = book;
}

/** 「基本設定」の label の行の値（B 列）を書く。行がなければ何もしない（行は setupBasicSheet_ が作る） */
function bookSetBasicValue_(ss, label, value) {
  const sh = ss.getSheetByName(SETTINGS_BASIC_SHEET);
  if (!sh) return;
  const v = sh.getDataRange().getDisplayValues();
  for (let i = 1; i < v.length; i++) if (String(v[i][0]).trim() === label) { sh.getRange(i + 1, 2).setValue(value); return; }
}

/** シートの一覧の順・色で並べ、ないシートを作る。何も入っていない「シート1」を消す */
function bookArrange_(book, kind, warnings) {
  const list = BOOK_SHEETS[kind];
  list.forEach(function (def, i) {
    let sh = book.getSheetByName(def.name);
    if (!sh) sh = bookCreateSheet_(book, def, i);
    const w = bookTry_(function () {
      sh.setTabColor(BOOK_TAB_COLORS[def.color]);
      if (sh.getIndex() !== i + 1) { book.setActiveSheet(sh); book.moveActiveSheet(i + 1); }
    });
    if (w) warnings.push('「' + def.name + '」の並び・色を付けられませんでした（' + w + '）');
  });
  const names = list.map(function (d) { return d.name; });
  book.getSheets().forEach(function (sh) {
    const n = sh.getName();
    if (names.indexOf(n) < 0 && /^(シート|Sheet)\d+$/.test(n) && sh.getLastRow() === 0 && book.getSheets().length > 1) book.deleteSheet(sh);
  });
}

/** 守り方をかける（前にこの関数がかけたものは外してかけ直す）。「持ち主だけ」で書けるのは、持ち主と管理用アカウント */
function bookProtect_(ss, book, kind, warnings) {
  const admin = settingsBasicValue_(ss, '管理用アカウント');
  const owner = function (p) {
    p.removeEditors(p.getEditors()); // 持ち主と、実行している人は外せない（そのまま残る）
    if (admin) p.addEditor(admin);
    if (p.canDomainEdit()) p.setDomainEdit(false);
  };
  BOOK_SHEETS[kind].forEach(function (def) {
    const sh = book.getSheetByName(def.name);
    if (!sh) return;
    const w = bookTry_(function () {
      sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).concat(sh.getProtections(SpreadsheetApp.ProtectionType.RANGE))
        .forEach(function (p) { if (p.getDescription() === BOOK_PROTECT_DESC) p.remove(); });
      if (def.protect === 'warning') sh.protect().setDescription(BOOK_PROTECT_DESC).setWarningOnly(true);
      else if (def.protect === 'owner') owner(sh.protect().setDescription(BOOK_PROTECT_DESC));
      else if (def.protect === 'basic') {
        // 「ファイルの場所など」のまとまりの値の列（B 列）を、持ち主と管理用アカウントだけにする
        const r = basicGroupRows_(sh, BASIC_GROUP_FILES);
        if (r) owner(sh.getRange(r.first, 2, r.last - r.first + 1, 1).protect().setDescription(BOOK_PROTECT_DESC));
      }
    });
    if (w) warnings.push('「' + def.name + '」に守り方をかけられませんでした（' + w + '）');
  });
}

/** 「基本設定」で、まとまりの見出しの次の行から、次の見出しの前（または最後）の行まで。{first, last}（シートの行番号）。なければ null */
function basicGroupRows_(sh, group) {
  const v = sh.getDataRange().getDisplayValues();
  let first = 0, last = 0;
  for (let i = 1; i < v.length; i++) {
    const a = String(v[i][0]).trim();
    if (a === group) { first = i + 2; last = i + 1; continue; }
    if (!first) continue;
    if (/^■/.test(a)) break;
    if (a) last = i + 1;
  }
  return first && last >= first ? { first: first, last: last } : null;
}

/**
 * 「基本設定」を、行の一覧（BASIC_ROWS）の順で作り直す（4列：A 項目｜B 値｜C 終了日時｜D 説明）。
 * 今ある行の値（B・C）は、項目の名前で見つけて残す。一覧にない行も消さずに、いちばん後ろに残す。
 * 見出しの行・自動で入る行・C 列を使わない行に色を付け、開催期間の B・C を日時の書式にする
 */
function setupBasicSheet_(ss) {
  let sh = ss.getSheetByName(SETTINGS_BASIC_SHEET);
  if (!sh) sh = bookCreateSheet_(ss, BOOK_SHEETS.judge[0], 0);
  const old = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(sh.getLastColumn(), 4)).getDisplayValues() : [];
  const have = {};
  const oldHeader = sh.getLastRow() >= 1 ? sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0] : [];
  const fourCols = String(oldHeader[2] || '').trim() === BASIC_HEADER[2]; // 前の版（3列：項目・値・説明）なら C 列は説明
  old.forEach(function (r) {
    const label = String(r[0]).trim();
    if (label && !/^■/.test(label) && !have[label]) have[label] = { b: r[1], c: fourCols ? r[2] : '', d: fourCols ? r[3] : r[2] };
  });
  const known = {};
  const rows = [BASIC_HEADER];
  const isPeriod = function (label) { return /^開催期間\d+$/.test(label); };
  const lastPeriod = BASIC_ROWS.filter(function (d) { return d.period; }).slice(-1)[0].label;
  BASIC_ROWS.forEach(function (def) {
    if (def.group) { rows.push([def.group, '', '', '']); return; }
    known[def.label] = true;
    const h = have[def.label];
    const ja0 = settingsTemplateIsJa0_(); // テストのときだけ JA0 VHF の値（sample）で作る
    const value = ja0 && 'sample' in def ? def.sample : def.value, end = ja0 && 'endSample' in def ? def.endSample : def.end;
    rows.push([def.label, h ? h.b : value, def.period ? (h ? h.c : end) : '', def.help]);
    if (def.label !== lastPeriod) return;
    // 手で足した「開催期間4」などは、開催期間3のすぐ下に、番号の順で残す（開催部門が4つ以上のコンテスト。指示書_新潟・ギガヘルツ対応_1 の 1. の 7.）
    Object.keys(have).filter(function (l) { return isPeriod(l) && !BASIC_ROWS.some(function (d) { return d.label === l; }); })
      .sort(function (a, b) { return Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, '')); })
      .forEach(function (l) { known[l] = true; rows.push([l, have[l].b, have[l].c, have[l].d || '同上（手で足した開催期間の行。B 開始・C 終了）']); });
  });
  Object.keys(have).forEach(function (label) {
    if (!known[label]) rows.push([label, have[label].b, have[label].c, have[label].d]); // 一覧にない行（消さない）
  });
  // 全部のマスのプルダウンを外してから書く。表の外に残ったプルダウンに当たって止まらないように（申し送り No.192）
  bookTry_(function () { sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations(); });
  sh.clear();
  const n = rows.length;
  sh.getRange(1, 1, n, 4).setNumberFormat('@');
  rows.forEach(function (r, i) { if (isPeriod(r[0])) sh.getRange(i + 1, 2, 1, 2).setNumberFormat(BASIC_DATETIME_FORMAT); });
  sh.getRange(1, 1, n, 4).setValues(rows);
  sh.getRange(1, 1, 1, 4).setFontWeight('bold');
  sh.setFrozenRows(1);
  bookTry_(function () {
    rows.forEach(function (r, i) {
      const def = BASIC_ROWS.filter(function (d) { return (d.group || d.label) === r[0]; })[0];
      if (!def) return;
      if (def.group) { sh.getRange(i + 1, 1, 1, 4).setBackground(BASIC_COLORS.group).setFontWeight('bold'); return; }
      if (def.auto) sh.getRange(i + 1, 2).setBackground(BASIC_COLORS.auto);
      if (def.choices) sh.getRange(i + 1, 2).setDataValidation(SpreadsheetApp.newDataValidation() // 選ぶ行のプルダウン（交信ログの公開）
        .requireValueInList(def.choices, true).setAllowInvalid(false).setHelpText(def.choices.join('・') + 'から選ぶ').build());
      if (!def.period) sh.getRange(i + 1, 3).setBackground(BASIC_COLORS.unusedC);
    });
  });
  return sh;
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
// ===== 94_gas_certificate.js =====
/**
 * 参加証のPDFとメール送信（GAS専用。メール送信担当）
 *
 * 審査結果を確定したあと（「確定結果」シート）、参加した局ごとに参加証（ハガキの大きさ）のPDFを作り、
 * LCRとは別のメールで送る。全体の決まりは docs/指示書_参加証.md
 *
 *   見本を作る        : 差し込み口の入ったハガキの大きさのGoogleスライドを作り、「基本設定」の「参加証の見本」につなぐ
 *   参加証を作る      : 局ごとに見本をコピーして差し込み口を置き換え、PDFにして、ログのフォルダの「参加証」フォルダに置く。
 *                       時間が足りなければ途中で止め、もう一度押すと続きから作る。確定し直したあとは全部作り直す
 *   試しに自分に送る  : 1局目の参加証を、実行した人のアドレスに送る（状態は変えない）
 *   参加証を送る      : 「参加証送信」シートの「未送信」の局に、PDFを添付して送る。1日の上限を超える分は、次に押すと続きから送る
 *
 * 中身：種目・得点・順位は「確定結果」シート（公開した結果と同じ値）。氏名・送り先は、審査のときに作るLCRのデータ（_LCRデータ.json）
 * 文面：「返信文面」シートの「参加証の件名」「参加証の本文」「結び」。差出人名は「主催者」、返信先は「問い合わせ先」（案内メールと同じ）
 * シート：「参加証送信」「返信文面」はメールのファイル（91_gas_books.js の BOOK_MAIL）
 * 見本・メールでは {受付ページのURL} {委員会URL} {レコードのページのURL} なども使える（使っていて空なら止める。99_gas_guidemail.js の MAIL_LINK_LABELS）
 * 見本を作る・参加証を作る・送るは、管理用アカウントだけ（シートの整理 D。見本を作るは「基本設定」の守られた行に書くため）
 */

const CERT_SAMPLE_LABEL = '参加証の見本';
const CERT_FOLDER_NAME = '参加証';
const CERT_STATE_FILE = '_参加証の作成.json'; // 「参加証」フォルダの中。どの確定結果から作ったか
const SHEET_CERTMAIL = '参加証送信';
const CERT_TIME_LIMIT_MS = 4.5 * 60 * 1000; // 6分の制限より前に切り上げる

const CERT_TEMPLATE_ROWS = [
  ['参加証の件名', '【{コンテスト名}】参加証（{呼出符号}）', '参加証を送るメールの件名'],
  ['参加証の本文', '{呼出符号} 局\n\n{コンテスト名}にご参加いただき、ありがとうございました。\n参加証をお送りします（PDFファイルを添付しています）。\n',
    '参加証を送るメールの本文。最後に「結び」が付く。差し込めるのは {呼出符号} {氏名} {種目} {得点} {順位} {コンテスト名} {差出人名} など']
];

// ------------------------------------------------------------------ メニューから
/** 見本を作る：縦か横かを聞いて、ハガキの大きさのGoogleスライドを作る */
function menuCertSample() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('参加証の見本を作る'); } catch (e) { ui.alert(e.message); return; } // 「基本設定」の「参加証の見本」は管理用アカウントだけが書ける
  setupCert_();
  const now = basicValue_(CERT_SAMPLE_LABEL);
  if (now) {
    const ok = ui.alert('参加証の見本を作る', '「基本設定」の「' + CERT_SAMPLE_LABEL + '」には、もう見本がつながっています。\n' +
      '新しい見本を作って、つなぎ直しますか？（今の見本のファイルは消しません）', ui.ButtonSet.OK_CANCEL);
    if (ok !== ui.Button.OK) return;
  }
  const res = ui.prompt('参加証の見本を作る', '用紙の向きを「縦」か「横」で入れてください（ハガキの大きさ 100×148mm）。', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const orient = String(res.getResponseText()).trim();
  if (orient !== '縦' && orient !== '横') { ui.alert('「縦」か「横」で入れてください。'); return; }
  let file;
  try { file = createCertSample_(orient); } catch (e) {
    // Googleスライドに変えて取り込めなかった（ドライブの窓口 Drive API が使えない設定のときなど）。
    // ハガキの大きさの .pptx をドライブに置き、委員にGoogleスライドに変えてもらう
    let pptxUrl = '';
    try { pptxUrl = saveCertSamplePptx_(orient).getUrl(); } catch (e2) { /* 置けなければ手で作る案内だけ出す */ }
    logHistory_('参加証の見本をGoogleスライドに取り込めませんでした：' + (e && e.message || e));
    ui.alert(pptxUrl ?
      'Googleスライドに自動で取り込めなかったので、ハガキの大きさの見本を PowerPoint の形のファイル（.pptx）で、「提出ログ/' + CERT_FOLDER_NAME + '」フォルダに置きました。\n' + pptxUrl + '\n\n' +
      '次の手順で、Googleスライドにしてください。\n1. 上のURLを開く（または、ドライブでファイルを開く）\n' +
      '2. 上の「ファイル」→「Google スライドとして保存」を押す\n3. できたGoogleスライドのURLを、「基本設定」の「' + CERT_SAMPLE_LABEL + '」に入れる\n' +
      'Googleスライドとして保存したら、この .pptx は消してかまいません。' :
      '見本を作れませんでした：' + (e && e.message || e) + '\n\n' +
      '手で作るときは、Googleスライドで新しいファイルを作り、「ファイル」→「ページ設定」→「カスタム」で 10 × 14.8 cm（横なら 14.8 × 10 cm）にして、' +
      '{呼出符号} などの差し込み口を書き、そのURLを「基本設定」の「' + CERT_SAMPLE_LABEL + '」に入れてください。');
    return;
  }
  setCertBasicValue_(CERT_SAMPLE_LABEL, file.getUrl());
  logHistory_('参加証の見本を作りました（' + orient + '）：' + file.getUrl());
  ui.alert('参加証の見本（' + orient + '）を作り、「基本設定」の「' + CERT_SAMPLE_LABEL + '」につなぎました。\n' + file.getUrl() + '\n\n' +
    'Googleスライドで開いて、字の大きさ・配置・飾りなどを自由に直せます。{呼出符号} のような差し込み口が、局ごとの値に置き換わります。\n' +
    '{得点|―} のように書くと、空のとき（チェックログの局など）に「―」が入ります。\n' +
    '{得点の見出し} は「総 得 点」、AJD 部門の局は「完成時刻」になります（{得点} にはその局の完成時刻が入ります）。\n' +
    '順位を付けないコンテスト（QSO パーティー）では、{得点の見出し} は「交信局数」、{順位の見出し} は「表　　彰」、{順位} には当たった賞の名前（10局賞など）が入ります。');
}

/** 参加証を作る（続きから）。確定し直していれば、全部作り直す */
function menuCertMake() {
  try { requireMailAccount_('参加証を作る'); } catch (e) { SpreadsheetApp.getUi().alert(e.message); return; } // 管理用アカウントだけ（シートの整理 D）
  certMake_(false);
}

/** 参加証を全部作り直す（見本を直したときなど） */
function menuCertRemake() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('参加証を全部作り直す'); } catch (e) { ui.alert(e.message); return; } // 管理用アカウントだけ（シートの整理 D）
  const ok = ui.alert('参加証を全部作り直す', '「' + CERT_FOLDER_NAME + '」フォルダの参加証のPDFを全部ごみ箱に入れて、はじめから作り直します。よろしいですか？', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  certMake_(true);
}

function menuCertTest() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('参加証を試しに自分に送る'); } catch (e) { ui.alert(e.message); return; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
  const me = Session.getEffectiveUser().getEmail();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { ui.alert('ほかの処理（受付・メール送信）が動いています。少し待ってから、もう一度実行してください。'); return; }
  try {
    let d;
    try { d = loadCertData_(); certMailTpl_(d); } catch (e) { ui.alert(e.message); return; }
    const sync = syncCertMailList_(d);
    const row = sync.rows.filter(function (r) { return r[CC['状態']] === CERT_STATUS.PENDING; })[0] || sync.rows[0];
    if (!row) { ui.alert('参加証を送る局がありません。'); return; }
    const pdf = certPdf_(d, row[CC['呼出符号']], row[CC['開催部門']], row[CC['種目']]);
    if (!pdf) { ui.alert(row[CC['呼出符号']] + ' 局' + [row[CC['開催部門']], row[CC['種目']]].filter(String).map(function (x) { return '（' + x + '）'; }).join('') + 'の参加証のPDFがありません。先に「参加証を作る」を実行してください。'); return; }
    if (MailApp.getRemainingDailyQuota() < 1) { ui.alert('今日の送信の上限に達しています。明日、もう一度試してください。'); return; }
    const mail = buildCertMail_(d, row[CC['呼出符号']], row[CC['開催部門']], row[CC['種目']]);
    GmailApp.sendEmail(me, '【試し】' + mail.subject, '※試しの送信です。本来の送り先：' + (row[CC['送り先']] || '（なし）') + '（' + row[CC['送り先の根拠']] + '）\n\n' + mail.body,
      Object.assign({ attachments: [pdf.getBlob()] }, mail.options));
    logHistory_('参加証を試しに送りました（' + row[CC['呼出符号']] + ' の分を ' + me + ' へ）');
    ui.alert(row[CC['呼出符号']] + ' 局の参加証を、試しに ' + me + ' へ送りました。受信したメールと添付のPDFを確かめてください。\n' +
      '（「' + SHEET_CERTMAIL + '」シートの状態は変わりません）' + (mail.options.replyTo ? '' : '\n\n' + MAIL_NO_REPLY_TO_NOTE));
  } finally { lock.releaseLock(); }
}

function menuCertSend() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('参加証を送る'); } catch (e) { ui.alert(e.message); return; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
  const me = Session.getEffectiveUser().getEmail();
  const ok = ui.alert('参加証を送る', 'このアカウント（' + me + '）から、「' + SHEET_CERTMAIL + '」シートの「未送信」の局へ、参加証のPDFを添付して送ります。\n' +
    '1日の上限を超える分は残ります。そのときは、明日もう一度このメニューを押すと続きから送ります。\n\n' +
    (mailReplyTo_() ? '' : MAIL_NO_REPLY_TO_NOTE + '\n\n') +
    '先に「参加証を試しに自分に送る」で確かめましたか？送りますか？', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  ui.alert(certMailResultText_(runCertMail_()));
}

// ------------------------------------------------------------------ 参加証を作る
function certMake_(remake) {
  const ui = SpreadsheetApp.getUi();
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) { ui.alert('ほかの委員が処理をしています。終わってから、もう一度実行してください。'); return; }
  try {
    const t0 = Date.now();
    let d;
    try { d = loadCertData_(); } catch (e) { ui.alert(e.message); return; }
    const sample = openCertSample_();
    if (sample.error) { ui.alert(sample.error); return; }
    const folder = d.certFolder;
    // 確定し直した・見本を変えた・全部作り直すときは、前のPDFをごみ箱に入れる
    const state = readCertState_(folder);
    const fresh = remake || state.confirmedAt !== d.confirmedAt || state.sampleId !== sample.file.getId();
    if (fresh) {
      const old = folder.getFiles();
      while (old.hasNext()) { const f = old.next(); if (/\.pdf$/i.test(f.getName())) f.setTrashed(true); }
      writeCertState_(folder, { confirmedAt: d.confirmedAt, sampleId: sample.file.getId() });
    }
    const done = {};
    const ex = folder.getFiles();
    while (ex.hasNext()) done[ex.next().getName()] = true;
    const tokens = certSampleTokens_(sample.file.getId());
    // 見本で使っている {委員会URL} などが空なら、作る前に止める（{委員会URL|} のように空のときの文字を書いたものは止めない）
    try { checkMailLinks_('参加証の見本', tokens.filter(function (t) { return t.indexOf('|') < 0; }), d.common); } catch (e) { ui.alert(e.message); return; }
    let made = 0, stopped = false, error = '';
    for (let i = 0; i < d.stations.length; i++) {
      const s = d.stations[i];
      const name = certFileName(s.call, s.section, s.entry);
      if (done[name]) continue;
      if (Date.now() - t0 > CERT_TIME_LIMIT_MS) { stopped = true; break; }
      try {
        makeCertPdf_(sample.file, folder, name, tokens, certStationVars_(d, s));
      } catch (e) {
        error = s.call + '：' + (e && e.message || e);
        break;
      }
      done[name] = true;
      made++;
    }
    const rest = d.stations.filter(function (s) { return !done[certFileName(s.call, s.section, s.entry)]; }).length;
    logHistory_('参加証を ' + made + ' 局分作りました' + (rest ? '（残り ' + rest + ' 局）' : '（全局完了）') + (error ? '。エラーで止まりました：' + error : ''));
    const noName = d.stations.filter(function (s) { return !d.names[s.call]; }).map(function (s) { return s.call; })
      .filter(function (c, i, all) { return all.indexOf(c) === i; }); // 開催部門ごとに同じ局が並ばないように
    let msg = '参加証を ' + made + ' 局分作りました' + (fresh && !remake && state.confirmedAt ? '（確定し直したか見本が変わったので、はじめから作り直しました）' : '') + '。';
    if (error) msg += '\nエラーで止まりました（' + error + '）。少し時間をおいて、もう一度「参加証を作る」を実行すると、続きから作ります。';
    else if (stopped || rest) msg += '\n残りが ' + rest + ' 局あります。もう一度「参加証を作る」を実行すると、続きから作ります。';
    else msg += '\n全 ' + d.stations.length + ' 局の参加証が、ログのフォルダの中の「' + CERT_FOLDER_NAME + '」フォルダにあります。';
    // 順位を付けないコンテスト（QSO パーティー形式。No.340）で外した局（参加証を送る賞に当たっていない・意見欄で希望していない）
    if (d.skipped.length) msg += '\n\n※参加証を作らなかった局が ' + d.skipped.length + ' 局あります（' + d.skipped.slice(0, 10).map(function (x) { return x.call + '：' + x.reason; }).join('、') +
      (d.skipped.length > 10 ? ' ほか' : '') + '）。この局は「' + SHEET_CERTMAIL + '」シートにも入れません。';
    if (noName.length) msg += '\n\n※氏名が分からない局があります（LCRのデータにない局）：' + noName.join('、') + '\n「3. フォルダのログを審査する」を実行し直すと入ります。';
    ui.alert(msg);
  } finally {
    lock.releaseLock();
  }
}

/** 1局分：見本をコピーし、差し込み口を置き換え、PDFにして置く。作業用のコピーはごみ箱に入れる */
function makeCertPdf_(sampleFile, folder, name, tokens, vars) {
  const copy = sampleFile.makeCopy('作業用_' + name.replace(/\.pdf$/, ''), folder);
  try {
    // Apps Script に入っているスライドの機能（SlidesApp）で置き換える。
    // Google Slides API を直接呼ぶやり方は、スクリプトの Google の設定で API を使える状態にしないと動かない（403）ため使わない
    const pres = SlidesApp.openById(copy.getId());
    tokens.forEach(function (t) { pres.replaceAllText(t, fillCertText(t, vars), true); });
    pres.saveAndClose();
    const old = folder.getFilesByName(name);
    while (old.hasNext()) old.next().setTrashed(true);
    folder.createFile(copy.getAs('application/pdf').setName(name));
  } finally {
    copy.setTrashed(true);
  }
}

/** 見本の中の差し込み口を、書かれたままの形で集める（表・グループの中も。文字の飾りで分かれていても、つないだ文字から探す） */
function certSampleTokens_(id) {
  const out = [];
  const add = function (text) { certPlaceholders(text).forEach(function (t) { if (out.indexOf(t) < 0) out.push(t); }); };
  const walk = function (el) {
    const type = el.getPageElementType();
    if (type === SlidesApp.PageElementType.SHAPE) add(el.asShape().getText().asString());
    else if (type === SlidesApp.PageElementType.TABLE) {
      const tb = el.asTable();
      for (let r = 0; r < tb.getNumRows(); r++) for (let c = 0; c < tb.getNumColumns(); c++) add(tb.getCell(r, c).getText().asString());
    } else if (type === SlidesApp.PageElementType.GROUP) el.asGroup().getChildren().forEach(walk);
  };
  SlidesApp.openById(id).getSlides().forEach(function (sl) { sl.getPageElements().forEach(walk); });
  return out;
}

/** ハガキの大きさの見本を作る（.pptx を組み立て、Googleスライドに変えて取り込む）。このスプレッドシートと同じフォルダに置く */
function createCertSample_(orient) {
  const pptx = certSamplePptxBlob_(orient).getBytes();
  const ssFile = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
  const parents = ssFile.getParents();
  const meta = { name: '参加証の見本（' + orient + '）', mimeType: 'application/vnd.google-apps.presentation' };
  if (parents.hasNext()) meta.parents = [parents.next().getId()];
  const boundary = 'certsample' + Date.now();
  const head = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n' +
    '--' + boundary + '\r\nContent-Type: application/vnd.openxmlformats-officedocument.presentationml.presentation\r\n\r\n';
  const body = Utilities.newBlob(head).getBytes().concat(pptx).concat(Utilities.newBlob('\r\n--' + boundary + '--').getBytes());
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true', {
    method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload: body, muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  });
  if (res.getResponseCode() !== 200) throw new Error('ドライブに取り込めません（' + res.getResponseCode() + '）：' + String(res.getContentText()).substring(0, 200));
  return DriveApp.getFileById(JSON.parse(res.getContentText()).id);
}

/** ハガキの大きさの見本の .pptx（Utilities.zip で1つにまとめる） */
function certSamplePptxBlob_(orient) {
  const blobs = certSamplePptxParts(orient).map(function (p) { return Utilities.newBlob(p.content, 'application/xml', p.name); });
  return Utilities.zip(blobs, '参加証の見本（' + orient + '）.pptx').setContentType('application/vnd.openxmlformats-officedocument.presentationml.presentation');
}

/** 見本の .pptx を「提出ログ/参加証」フォルダに置く（Googleスライドに取り込めなかったとき。新年度の準備でコピーされないように：シートの整理 F） */
function saveCertSamplePptx_(orient) {
  return certFolderOf_(logFolder_()).createFile(certSamplePptxBlob_(orient));
}

/** ログのフォルダの中の「参加証」フォルダ（なければ作る） */
function certFolderOf_(logFolder) {
  const cf = logFolder.getFoldersByName(CERT_FOLDER_NAME);
  return cf.hasNext() ? cf.next() : logFolder.createFolder(CERT_FOLDER_NAME);
}

/** 「基本設定」の「参加証の見本」のファイル。{file} か {error} */
function openCertSample_() {
  const url = basicValue_(CERT_SAMPLE_LABEL);
  const m = /[-\w]{25,}/.exec(url);
  if (!m) return { error: '「基本設定」の「' + CERT_SAMPLE_LABEL + '」に、参加証の見本（Googleスライド）のURLを入れてください。\n見本がないときは「参加証の見本を作る」で作れます。' };
  let file;
  try { file = DriveApp.getFileById(m[0]); } catch (e) {
    return { error: '参加証の見本を開けません。「基本設定」の「' + CERT_SAMPLE_LABEL + '」のURLと、ファイルを見る権限を確かめてください：' + url };
  }
  if (file.getMimeType() !== MimeType.GOOGLE_SLIDES) {
    return { error: '「基本設定」の「' + CERT_SAMPLE_LABEL + '」のファイルが、Googleスライドではありません（' + file.getName() + '）。\n' +
      'PowerPoint の形のファイル（.pptx）なら、開いて「ファイル」→「Google スライドとして保存」を押し、できたGoogleスライドのURLを入れてください。' };
  }
  return { file: file };
}

function readCertState_(folder) {
  const it = folder.getFilesByName(CERT_STATE_FILE);
  if (!it.hasNext()) return {};
  try { return JSON.parse(it.next().getBlob().getDataAsString('UTF-8')); } catch (e) { return {}; }
}

function writeCertState_(folder, state) {
  const it = folder.getFilesByName(CERT_STATE_FILE);
  while (it.hasNext()) it.next().setTrashed(true);
  folder.createFile(CERT_STATE_FILE, JSON.stringify(state), MimeType.PLAIN_TEXT);
}

// ------------------------------------------------------------------ 中身のもと
/**
 * 参加証のもとのデータを読む。確定していなければエラー。
 * 戻り値: {confirmedAt, stations, names(呼出符号→氏名), items(呼出符号→LCRのデータ), common, folder(ログのフォルダ), certFolder}
 */
function loadCertData_() {
  setupCert_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_CONFIRMED);
  const values = sh && sh.getLastRow() > 0 ? sh.getDataRange().getDisplayValues() : [];
  const cfg = sendConfig_(); // 規約が空なら分かる言葉で止める（99_gas_guidemail.js）
  const conf = certStationsFromConfirmed(values, cfg);
  if (!conf.confirmedAt) throw new Error('先に「審査結果を確定する」を実行してください。（参加証は、確定した結果から作ります）');
  if (!conf.stations.length) throw new Error('「確定結果」シートに局がありません。' + (conf.skipped.length ?
    '（順位を付けないコンテストで、参加証を送る賞に当たった局・意見欄で希望した局がいません。外した局：' + conf.skipped.length + ' 局）' : ''));
  const lcr = loadLcrData_(); // 97_gas_lcrmail.js
  const names = {}, items = {};
  // LCR のデータは「局と開催部門」ごと（開催部門のないコンテストは局ごと）。送り先は局で同じなので、局だけでも引けるようにする
  // 1局が2つ以上の種目に出るコンテストは「局と開催部門と種目」でも引く（エントリーごとに、そのログのメールアドレス。No.212）
  lcr.items.forEach(function (x) {
    const k = x.call + '|' + (x.section || '');
    items[k + '|' + (x.category || '')] = x; items[k] = items[k] || x; items[x.call] = items[x.call] || x; if (x.opName) names[x.call] = x.opName;
  });
  const title = contestTitle(cfg);
  // 開催部門ごとの開催期間の文（参加証の {開催期間} は、その局の開催部門のもの。申し送り No.147）
  const sectionPeriods = {};
  (cfg.sections || []).forEach(function (x) { sectionPeriods[x.name] = certPeriodText(x.periods, cfg.endExclusive); });
  return {
    confirmedAt: conf.confirmedAt, stations: conf.stations, skipped: conf.skipped, names: names, items: items, folder: lcr.folder, sectionPeriods: sectionPeriods,
    certFolder: certFolderOf_(lcr.folder),
    common: Object.assign({
      'コンテスト名': title, '開催回': String(basicValue_('開催回')).replace(/^第|回$/g, ''),
      '開催期間': certPeriodText(cfg.periods, cfg.endExclusive), '主催者': basicValue_(ORGANIZER_LABEL) || title,
      '発行日': certDateText(msToJstSeconds(Date.now()))
    }, mailLinkVars_()) // {受付ページのURL} {委員会URL} {レコードのページのURL} など（99_gas_guidemail.js）
  };
}

/** その局（と開催部門・エントリーの種目）の参加証のPDF（なければ null） */
function certPdf_(d, call, section, entry) {
  const it = d.certFolder.getFilesByName(certFileName(call, section, entry));
  return it.hasNext() ? it.next() : null;
}

/** 1局（と開催部門）分の差し込みの値。{開催期間} は、その局の開催部門の開催期間 */
function certStationVars_(d, s) {
  const v = certVars(s, d.names[s.call] || '', d.common);
  if (s.section && d.sectionPeriods && d.sectionPeriods[s.section]) v['開催期間'] = d.sectionPeriods[s.section];
  return v;
}

// ------------------------------------------------------------------ メールで送る
/** 「参加証送信」シートを、確定結果の局に合わせて作り直す。戻り値: {rows} */
function syncCertMailList_(d) {
  const sh = certMailSheet_();
  const senders = intakeSenderMap_(d.folder); // 97_gas_lcrmail.js
  const items = d.stations.map(function (s) {
    const k = s.call + '|' + (s.section || '');
    const x = (s.entry && d.items[k + '|' + s.entry]) || d.items[k] || d.items[s.call] || {};
    return { call: s.call, section: s.section || '', entry: s.entry || '', email: x.email || '', sender: senders[x.logFile] || '' };
  });
  const n = sh.getLastRow() - 1;
  const old = n > 0 ? sh.getRange(2, 1, n, CERTMAIL_HEADER.length).getDisplayValues() : [];
  const rows = mergeCertMailRows(items, old);
  sh.getRange(1, 1, 1, CERTMAIL_HEADER.length).setValues([CERTMAIL_HEADER]).setFontWeight('bold'); // 列「開催部門」を足した前の版のシートでも、見出しを今の形に
  if (n > 0) sh.getRange(2, 1, n, CERTMAIL_HEADER.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, CERTMAIL_HEADER.length).setNumberFormat('@').setValues(rows);
  const vr = sh.getMaxRows() - 1;
  if (vr > 0) {
    sh.getRange(2, CC['状態'] + 1, vr, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList([CERT_STATUS.PENDING, CERT_STATUS.SKIP], true).setAllowInvalid(true)
      .setHelpText('未送信＝次に送る、送らない＝送らない。送信済み・送信できず・送り先なし・メールアドレスなし（紙ログ）はツールが入れる（送り直すときは「未送信」に戻す）').build());
  }
  return { rows: rows };
}

/** 参加証のメールの文面（送る前に1回だけ読む）。文面で使っている {委員会URL} などが空なら、エラーで止める */
function certMailTpl_(d) {
  if (!d.tpl) {
    const tpl = readReplyTemplates_();
    CERT_TEMPLATE_ROWS.forEach(function (r) { if (!tpl[r[0]]) tpl[r[0]] = r[1]; });
    checkMailLinks_('参加証のメールの文面', [tpl['参加証の件名'], tpl['参加証の本文'], tpl['結び']], d.common); // 99_gas_guidemail.js
    d.tpl = tpl;
  }
  return d.tpl;
}

/** 1局（と開催部門）分のメール（件名・本文・送るときの指定） */
function buildCertMail_(d, call, section, entry) {
  certMailTpl_(d);
  const s = d.stations.filter(function (x) { return x.call === call && (x.section || '') === (section || '') && (x.entry || '') === (entry || ''); })[0];
  const vars = certStationVars_(d, s);
  vars['差出人名'] = d.common['主催者'];
  const options = { name: d.common['主催者'] };
  const reply = mailReplyTo_(); // 「問い合わせ先」がメールアドレスのとき（99_gas_guidemail.js。LCR・案内メールと同じ）
  if (reply) options.replyTo = reply;
  return {
    // 同じ局に開催部門ごとに届くので、件名の文面に {部門} がなければ後ろに「（7MHz部門）」を付ける（LCR と同じ）
    // 1局が2つ以上の種目に出るコンテストも同じく、件名の文面に {種目コード} がなければ後ろに「（NCHF）」を付ける（No.212）
    subject: fillCertText(fillTemplate(d.tpl['参加証の件名'], vars), vars) + (vars['部門'] && String(d.tpl['参加証の件名']).indexOf('{部門}') < 0 ? '（' + vars['部門'] + '）' : '') +
      (s.entry && String(d.tpl['参加証の件名']).indexOf('{種目コード}') < 0 ? '（' + s.entry + '）' : ''),
    body: fillCertText(fillTemplate(d.tpl['参加証の本文'], vars) + fillTemplate(d.tpl['結び'], vars), vars),
    options: options
  };
}

/**
 * 「未送信」の局に、1日の上限と時間の許す限り送る。
 * 戻り値: {busy, error, sent, failed, quotaOut, timeOut, stats}
 */
function runCertMail_() {
  const res = { busy: false, error: '', sent: 0, failed: 0, quotaOut: false, timeOut: false, stats: null, noReplyTo: !mailReplyTo_() };
  const lock = LockService.getScriptLock(); // 受付・LCR・案内メールと同じロック（送信の枠を取り合わないように）
  if (!lock.tryLock(10000)) { res.busy = true; return res; }
  const t0 = Date.now();
  try {
    try { requireMailAccount_('参加証を送る'); } catch (e) { res.error = e.message; return res; } // 管理用アカウントでなければ止める（96_gas_intake.js。申し送り No.65）
    let d;
    try { d = loadCertData_(); certMailTpl_(d); } catch (e) { res.error = e.message; return res; } // 文面で使うURLが空なら、1通も送らずに止める
    const state = readCertState_(d.certFolder);
    if (state.confirmedAt !== d.confirmedAt) { res.error = '確定結果が、参加証を作ったときと変わっています。先に「参加証を作る」を実行してください。'; return res; }
    const sync = syncCertMailList_(d);
    const missing = sync.rows.filter(function (r) { return r[CC['状態']] === CERT_STATUS.PENDING && !certPdf_(d, r[CC['呼出符号']], r[CC['開催部門']], r[CC['種目']]); });
    if (missing.length) {
      res.error = '参加証のPDFがまだない局があります（' + missing.slice(0, 5).map(function (r) { return r[CC['呼出符号']]; }).join('、') +
        (missing.length > 5 ? ' など ' + missing.length + ' 局' : '') + '）。先に「参加証を作る」を実行してください。';
      return res;
    }
    const sh = certMailSheet_();
    for (let i = 0; i < sync.rows.length; i++) {
      const row = sync.rows[i];
      if (row[CC['状態']] !== CERT_STATUS.PENDING) continue;
      if (Date.now() - t0 > CERT_TIME_LIMIT_MS) { res.timeOut = true; break; }
      if (MailApp.getRemainingDailyQuota() < 1) { res.quotaOut = true; break; }
      const now = msToJstSeconds(Date.now()).substring(0, 16);
      try {
        const mail = buildCertMail_(d, row[CC['呼出符号']], row[CC['開催部門']], row[CC['種目']]);
        GmailApp.sendEmail(row[CC['送り先']], mail.subject, mail.body,
          Object.assign({ attachments: [certPdf_(d, row[CC['呼出符号']], row[CC['開催部門']], row[CC['種目']]).getBlob()] }, mail.options));
        row[CC['状態']] = CERT_STATUS.SENT + ' ' + now;
        res.sent++;
      } catch (e) {
        row[CC['状態']] = CERT_STATUS.FAILED + '：' + (e && e.message ? e.message : e);
        res.failed++;
      }
      // 1局ずつシートに書く（途中で止まっても、送った局に二重に送らないように）
      sh.getRange(i + 2, CC['状態'] + 1).setNumberFormat('@').setValue(row[CC['状態']]);
    }
    res.stats = certMailStats(sync.rows);
    if (res.sent || res.failed) {
      logHistory_('参加証をメールで送りました：' + res.sent + ' 通' + (res.failed ? '（送信できず ' + res.failed + ' 通）' : '') +
        '、残りの未送信 ' + res.stats.pending + ' 局');
    }
    return res;
  } finally {
    lock.releaseLock();
  }
}

function certMailResultText_(r) {
  if (r.busy) return 'ほかの処理（受付・メール送信）が動いています。少し待ってから、もう一度実行してください。';
  if (r.error) return r.error;
  let s = '参加証を ' + r.sent + ' 通送りました。' + (r.failed ? '（送信できず ' + r.failed + ' 通。「' + SHEET_CERTMAIL + '」シートの状態を見てください）' : '');
  if (r.quotaOut) s += '\n今日の送信の上限に達したので、ここで止めました。明日、もう一度「参加証を送る」を押すと続きから送ります。';
  if (r.timeOut) s += '\n時間内に送りきれなかったので、ここで止めました。もう一度「参加証を送る」を押すと続きから送ります。';
  return s + '\n\n' + certMailStatsText(r.stats) + (r.stats.pending ? '\n残り ' + r.stats.pending + ' 局です。' : '') +
    (r.stats.noaddr ? '\n\n※送り先なしの局は、「送り先の指定」にアドレスを入れると、次の送信で送ります。' : '') +
    (r.noReplyTo && (r.sent || r.stats.pending) ? '\n\n' + MAIL_NO_REPLY_TO_NOTE : '');
}

// ------------------------------------------------------------------ シート・新年度
/** 「返信文面」（メールのファイル）に参加証の行がなければ足す（参加証のメニューを使うたびに呼ぶ）。「基本設定」の行は「1. 初期設定」が作る */
function setupCert_() {
  const rp = replySheet_(); // 96_gas_intake.js
  const have = rp.getLastRow() > 1 ? rp.getRange(2, 1, rp.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return r[0]; }) : [];
  CERT_TEMPLATE_ROWS.forEach(function (row) { if (have.indexOf(row[0]) < 0) rp.appendRow(row); });
}

/** 「参加証送信」シート（メールのファイル） */
function certMailSheet_() {
  return bookSheet_(BOOK_MAIL, SHEET_CERTMAIL); // 91_gas_books.js
}

/** 「基本設定」の label の値（B 列）を書く。行がなければ後ろに足す（行はふつう「1. 初期設定」が作る） */
function setCertBasicValue_(label, value) {
  const basic = bookSheet_(BOOK_JUDGE, SHEET_BASIC);
  const v = basic.getDataRange().getDisplayValues();
  for (let i = 1; i < v.length; i++) if (String(v[i][0]).trim() === label) { basic.getRange(i + 1, 2).setValue(value); return; }
  basic.appendRow([label, value, '', '']);
}

/**
 * 新年度の準備（95_gas_newyear.js）から呼ぶ：テンプレートの参加証の見本を、新しい年の見本にする。
 *   copies : テンプレートフォルダのファイルID → 年度フォルダにコピーしたファイル
 * 見本がテンプレートフォルダにあればそのコピーを、外にあれば年度フォルダにコピーして、名前を「参加証の見本_年」にする。
 * 戻り値：新しい年の「参加証の見本」に入れるURL（見本がなければ ''、開けなければテンプレートのURLのまま）
 */
function certSampleForNewYear_(templateUrl, copies, newFolder, year) {
  const m = /[-\w]{25,}/.exec(String(templateUrl || ''));
  if (!m) return '';
  try {
    const copy = copies[m[0]] || DriveApp.getFileById(m[0]).makeCopy('参加証の見本_' + year, newFolder);
    copy.setName('参加証の見本_' + year);
    return copy.getUrl();
  } catch (e) {
    return String(templateUrl);
  }
}
// ===== 95_gas_newyear.js =====
/**
 * 新年度の準備（GAS専用。シートの整理 段階3：申し送り No.76。決まりは docs/指示書_シートの整理.md の E）
 *
 * テンプレートフォルダ（テンプレートのスプレッドシートが入っているフォルダ）から、
 * その年の年度フォルダを作る。テンプレートのスプレッドシートのメニューから実行する。
 *
 *   年度フォルダの置き場所/（親フォルダ「コンテスト自動審査システム」。docs/ドライブのフォルダの作り.md）
 *     2027_第74回/
 *       審査_2027      ← テンプレートの審査のファイルのコピー（スクリプトも一緒にコピーされる）
 *       規約_2027      ← テンプレートの規約のファイルのコピー
 *       メール_2027    ← テンプレートのメールのファイルのコピー
 *       参加証の見本_2027 ← テンプレートの参加証の見本のコピー（94_gas_certificate.js）
 *       提出ログ/      ← テンプレートのサブフォルダは、中身なしで同じ名前で作る
 *         Web受付/処理済み/ ← 受付ページの提出の箱（96_gas_intake.js の setupWebIntakeFolders_）
 *
 * 行うこと
 *   1. 年度フォルダを作り、テンプレートフォルダ直下のファイルをコピーする（サブフォルダは空で作る）。
 *      規約のファイルとメールのファイルは、テンプレートフォルダの外にあっても年度フォルダにコピーする
 *   2. 新しい審査のファイルの「基本設定」を書き換える（画面で入れた「その年の情報」と、「ファイルの場所など」のつながり）。
 *      ほかの「その年の情報」と管理用アカウントは、テンプレートのまま引き継ぐ
 *   3. 決まったこと E のとおり、シートの中身を空にする（シートは消さない。NEW_YEAR_CLEAR）。
 *      引き継ぐもの：基本設定・返信文面・規約_ の6枚・マルチ一覧・登録クラブ一覧
 *   4. 受付ページに登録する（98_gas_public_register.js）
 * 画面には、前の年（年度フォルダの置き場所の中のいちばん新しい「年_第回」）の値をもとにした初めの値を入れておく
 */

const LOG_FOLDER_NAME = '提出ログ';

// 新年度の準備で中身を空にするシート（決まったこと E）。空にし方は 91_gas_books.js の bookClearSheetFor_
const NEW_YEAR_CLEAR = [
  [BOOK_JUDGE, ['局の一覧', '要確認', '審査結果', '局別一覧', '確定結果', '公開ログ', '変更履歴']], // 公開ログは前の年の交信ログを残さない（No.191）
  [BOOK_MAIL, ['案内メール', '受付履歴', 'LCR送信', '参加証送信']]
];
const NEW_YEAR_FOLDER_RE = /^(\d{4})_第(\d+)回$/;

function menuNewYear() {
  requireSetupAccount_('新年度の準備'); // 管理用アカウント（空なら持ち主）だけ（91_gas_books.js。指示書_シートの整理_追加 3.）
  const ui = SpreadsheetApp.getUi();
  if (basicValue_('ファイルの種類') !== 'テンプレート') {
    ui.alert('このメニューは、テンプレートのスプレッドシートから実行してください。\n' +
      '（「基本設定」シートの「ファイルの種類」が「テンプレート」になっているファイルです）');
    return;
  }
  const html = HtmlService.createHtmlOutput(newYearFormHtml_(newYearDefaults_())).setWidth(560).setHeight(680);
  ui.showModalDialog(html, '新年度の準備');
}

/** テンプレートフォルダ（このファイルが入っているフォルダ）。なければ null */
function newYearTemplateFolder_() {
  const parents = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents();
  return parents.hasNext() ? parents.next() : null;
}

/** 年度フォルダを作る場所：「年度フォルダの置き場所」のURL。空ならテンプレートフォルダの親（なければマイドライブ） */
function newYearParent_(parentUrl, templateFolder) {
  const pm = /[-\w]{25,}/.exec(String(parentUrl || ''));
  if (pm) return DriveApp.getFolderById(pm[0]);
  const pp = templateFolder ? templateFolder.getParents() : null;
  return pp && pp.hasNext() ? pp.next() : DriveApp.getRootFolder();
}

/** 前の年の審査のファイル：parent の中のいちばん新しい「年_第回」のフォルダの「審査_年」。{ss, url, year} か null */
function newYearFindPrev_(parent) {
  let best = null;
  const it = parent.getFolders();
  while (it.hasNext()) {
    const f = it.next();
    const m = NEW_YEAR_FOLDER_RE.exec(f.getName());
    if (m && (!best || +m[1] > best.year)) best = { folder: f, year: +m[1] };
  }
  if (!best) return null;
  const files = best.folder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.getName() !== '審査_' + best.year) continue;
    try { return { ss: SpreadsheetApp.openById(f.getId()), url: f.getUrl(), year: best.year }; } catch (e) { return null; }
  }
  return null;
}

/** 'YYYY-MM-DD' を n 年進める（読めなければそのまま） */
function newYearAddYears_(date, n) {
  const m = /^(\d{4})(-\d{2}-\d{2})$/.exec(String(date || '').trim());
  return m ? (+m[1] + n) + m[2] : String(date || '').trim();
}

/** 画面の初めの値。前の年が見つかればその値から（開催回＋1・生年月日の区切り＋1年）、なければテンプレートの値から */
function newYearDefaults_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let prev = null;
  try { prev = newYearFindPrev_(newYearParent_(basicValue_('年度フォルダの置き場所'), newYearTemplateFolder_())); } catch (e) { prev = null; }
  const src = prev ? prev.ss : ss;
  const rows = settingsBasicRows_(src); // 92_gas_settings.js
  const value = function (label) { for (let i = 1; i < rows.length; i++) if (rows[i][0] === label) return String(rows[i][1]).trim(); return ''; };
  const num = value('開催回');
  return {
    num: /^\d+$/.test(num) ? String(+num + 1) : '',
    periods: periodsFromBasicRows(rows).periods, // 11_settings.js
    deadline: value('受付締切'),
    junior: newYearAddYears_(value('ジュニア部門の生年月日の区切り'), 1),
    parent: basicValue_('年度フォルダの置き場所'),
    prev: prev ? prev.url : '',
    prevNote: prev ? '前の年（' + prev.year + '年のファイル）の値を入れてあります。今年の規約に合わせて直してください。' :
      '前の年のフォルダが見つからないので、テンプレートの値を入れてあります。'
  };
}

function escapeHtml_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function newYearFormHtml_(d) {
  const input = function (name, value) { return '<input name="' + name + '" value="' + escapeHtml_(value || '') + '">'; };
  const per = d.periods || [];
  const periodRow = function (i) {
    const p = per[i - 1] || {};
    return '<label>開催期間' + i + (i > 1 ? '<span class="n">（分かれているときだけ。空なら使わない）</span>' : '<span class="n">（開始と終了。例：2027-05-08 21:00）</span>') +
      '</label><div class="two">' + input('start' + i, p.start) + input('end' + i, p.end) + '</div>';
  };
  return '<!DOCTYPE html><html><head><base target="_top"><style>' +
    'body{font-family:sans-serif;font-size:14px;margin:0 4px}label{display:block;margin-top:10px;font-weight:bold}' +
    'input{width:100%;box-sizing:border-box;padding:6px;font-size:14px}.n{font-weight:normal;color:#555;font-size:12px}' +
    '.two{display:flex;gap:6px}.two input{flex:1}p.n{margin:4px 0}' +
    'button{margin-top:16px;padding:8px 18px;font-size:14px}#msg{margin-top:14px;line-height:1.6}#msg li{margin:2px 0}' +
    '</style></head><body>' +
    '<p class="n">' + escapeHtml_(d.prevNote || '') + '</p>' +
    '<form id="f" onsubmit="return false">' +
    '<label>開催回<span class="n">（数字だけ。例：74）</span></label>' + input('num', d.num) +
    periodRow(1) + periodRow(2) + periodRow(3) +
    '<label>受付締切<span class="n">（例：2027-06-10 23:59。空なら締切なし）</span></label>' + input('deadline', d.deadline) +
    '<label>ジュニア部門の生年月日の区切り<span class="n">（この日以降に生まれた方が対象。例：2009-04-02）</span></label>' + input('junior', d.junior) +
    '<label>年度フォルダの置き場所<span class="n">（親フォルダのURL。空ならテンプレートフォルダと同じ場所）</span></label>' + input('parent', d.parent) +
    '<label>前年の審査用スプレッドシート<span class="n">（URL。空でもよい。案内メールの送り先と、局の一覧の「前年の局区分」を読むのに使う）</span></label>' + input('prev', d.prev) +
    '<button id="b" onclick="go()">作成する</button>' +
    '</form><div id="msg"></div>' +
    '<script>' +
    'function go(){var f=document.getElementById("f"),b=document.getElementById("b"),m=document.getElementById("msg");' +
    'var v={};["num","start1","end1","start2","end2","start3","end3","deadline","junior","parent","prev"].forEach(function(k){v[k]=f[k].value;});' +
    'b.disabled=true;m.textContent="作成しています。しばらくお待ちください…";' +
    'google.script.run.withSuccessHandler(function(r){' +
    'var a=function(u,t){return "<a href=\\""+u+"\\" target=\\"_blank\\">"+t+"</a>";};' +
    'm.innerHTML="作成しました："+a(r.folderUrl,r.folderName)+' +
    '"<br>審査のファイル："+a(r.url,"開く")+"　規約のファイル："+a(r.settingsUrl,"開く")+"　メールのファイル："+a(r.mailUrl,"開く")+' +
    '(r.publicMsg?"<br>"+r.publicMsg:"")+(r.shareMsg?"<br>"+r.shareMsg:"")+' +
    '"<p><b>やることの一覧</b></p><ol>' +
    '<li>新しい審査のファイルの「基本設定」の「その年の情報」（コンテスト名・主催者・問い合わせ先・委員会URLなど）を確かめる</li>' +
    '<li>昨年、市町村の合併・名前の変更はありませんでしたか？　あれば「マルチ一覧を取り込む」を実行してください</li>' +
    '<li>登録クラブに増減はありませんでしたか？　あれば「登録クラブ一覧を取り込む」を実行してください</li>' +
    '<li>前年の参加者への案内メールの一覧を作る（「案内メール」→「一覧を作る」）</li>' +
    '<li>メールでの受付は、新しい審査のファイルで「受付の自動実行を始める」を実行し、前の年のファイルでは止める</li></ol>";})' +
    '.withFailureHandler(function(e){b.disabled=false;m.textContent="エラー："+e.message;})' +
    '.newYearSetup(v);}' +
    '</script></body></html>';
}

/** 'YYYY-MM-DD' にそろえる（全角・「/」区切り・1桁の月日も読む）。読めなければ null */
function newYearDateText_(s) {
  const m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(toHankaku(String(s || '')).trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return m[1] + '-' + ('0' + +m[2]).slice(-2) + '-' + ('0' + +m[3]).slice(-2);
}

/** テンプレートの「基本設定」の label のファイル（規約のファイル・メールのファイル）。年度フォルダを作る前に、開けるか確かめる */
function newYearSourceFile_(label) {
  const url = basicValue_(label);
  const m = /[-\w]{25,}/.exec(url);
  if (!m) throw new Error('「基本設定」の「' + label + '」にURLがありません。先にこのテンプレートで「1. 初期設定」を実行してください');
  try { return DriveApp.getFileById(m[0]); } catch (err) {
    throw new Error(label + 'を開けません。「基本設定」の「' + label + '」のURLと、ファイルを見る権限を確かめてください：' + url);
  }
}

/** ダイアログから呼ばれる。作成したフォルダと3つのファイルのURLを返す */
function newYearSetup(form) {
  requireSetupAccount_('新年度の準備'); // 画面から直接呼ばれるので、ここでも確かめる
  // 画面の値を確かめる（年度フォルダを作る前に）
  const num = String(form.num || '').trim().replace(/^第|回$/g, '');
  if (!/^\d+$/.test(num)) throw new Error('開催回は数字で入れてください（例：74）');
  const periods = [];
  [1, 2, 3].forEach(function (i) {
    const a = String(form['start' + i] || (i === 1 ? form.start : '') || '').trim(); // start・end は前の画面の名前（開催期間1）
    const b = String(form['end' + i] || (i === 1 ? form.end : '') || '').trim();
    if (!a && !b) return;
    const s = settingsDateTimeText(a), e = settingsDateTimeText(b); // 11_settings.js
    if (!s || !e) throw new Error('開催期間' + i + 'の開始・終了の日時が読み取れません。日付と時刻の間は半角スペースで書いてください（例：2027-05-08 21:00）');
    if (jstStringToMinutes(s) >= jstStringToMinutes(e)) throw new Error('開催期間' + i + 'は、終了日時が開始日時より前になっています');
    periods.push({ start: s, end: e });
  });
  if (!periods.length) throw new Error('開催期間1に、開始日時と終了日時を入れてください（例：2027-05-08 21:00）');
  const year = periods[0].start.substring(0, 4);
  const lastEnd = Math.max.apply(null, periods.map(function (p) { return jstStringToMinutes(p.end); }));
  let deadline = String(form.deadline || '').trim();
  if (deadline) {
    const d = settingsDateTimeText(deadline);
    if (!d) throw new Error('受付締切が読み取れません（例：2027-06-10 23:59）');
    if (jstStringToMinutes(d) <= lastEnd) throw new Error('受付締切が、コンテストの終了日時より前になっています');
    deadline = d;
  }
  let junior = String(form.junior || '').trim();
  if (junior) {
    junior = newYearDateText_(junior);
    if (!junior) throw new Error('ジュニア部門の生年月日の区切りが読み取れません（例：2009-04-02）');
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const templateFolder = newYearTemplateFolder_();
  if (!templateFolder) throw new Error('テンプレートのスプレッドシートを、テンプレートフォルダの中に置いてください');
  const settingsFile = newYearSourceFile_(SETTINGS_FILE_LABEL);   // 92_gas_settings.js
  const mailFile = newYearSourceFile_(BOOK_FILES.mail.label);      // 91_gas_books.js
  const parent = newYearParent_(form.parent, templateFolder);
  const folderName = year + '_第' + num + '回';
  if (parent.getFoldersByName(folderName).hasNext()) {
    throw new Error('「' + folderName + '」というフォルダがすでにあります。開催回か置き場所を確かめてください');
  }

  // 1. 年度フォルダを作ってコピー
  const newFolder = parent.createFolder(folderName);
  let sheetFile = null, settingsCopy = null, mailCopy = null;
  const copies = {}; // テンプレートフォルダのファイルID → コピー（参加証の見本のつなぎ直しに使う）
  const files = templateFolder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.getId() === ss.getId()) sheetFile = f.makeCopy('審査_' + year, newFolder);
    else if (f.getId() === settingsFile.getId()) settingsCopy = f.makeCopy('規約_' + year, newFolder);
    else if (f.getId() === mailFile.getId()) mailCopy = f.makeCopy('メール_' + year, newFolder);
    else copies[f.getId()] = f.makeCopy(f.getName(), newFolder);
  }
  // テンプレートフォルダの外に置いてあったとき
  if (!settingsCopy) settingsCopy = settingsFile.makeCopy('規約_' + year, newFolder);
  if (!mailCopy) mailCopy = mailFile.makeCopy('メール_' + year, newFolder);
  const subs = templateFolder.getFolders();
  while (subs.hasNext()) newFolder.createFolder(subs.next().getName());
  const lf = newFolder.getFoldersByName(LOG_FOLDER_NAME);
  const logFolder = lf.hasNext() ? lf.next() : newFolder.createFolder(LOG_FOLDER_NAME);
  setupWebIntakeFolders_(logFolder); // 「提出ログ/Web受付」「Web受付/処理済み」（96_gas_intake.js。受付ページの提出の箱）

  // 2. 「基本設定」を書き換える（ほかの「その年の情報」と管理用アカウントはテンプレートのまま）
  const nss = SpreadsheetApp.openById(sheetFile.getId());
  setBasicValue_(nss, 'ファイルの種類', '審査用');
  setBasicValue_(nss, '開催回', num);
  settingsWritePeriods_(nss, periods); // 「開催期間1」から書き、余った行は空にする（92_gas_settings.js）
  setBasicValue_(nss, '受付締切', deadline);
  if (junior) setBasicValue_(nss, 'ジュニア部門の生年月日の区切り', junior);
  setBasicValue_(nss, 'ログのフォルダ', logFolder.getUrl());
  setBasicValue_(nss, '年度フォルダの置き場所', '');
  setBasicValue_(nss, SETTINGS_FILE_LABEL, settingsCopy.getUrl()); // コピーしたほう（テンプレートのものを書き換えないように）
  setBasicValue_(nss, BOOK_FILES.mail.label, mailCopy.getUrl());
  const certSample = certSampleForNewYear_(basicValue_(CERT_SAMPLE_LABEL), copies, newFolder, year); // 参加証の見本を年度フォルダのコピーにつなぎ直す（94_gas_certificate.js）
  if (certSample) setBasicValue_(nss, CERT_SAMPLE_LABEL, certSample);
  setBasicValue_(nss, GUIDE_PREV_LABEL, /[-\w]{25,}/.test(String(form.prev || '')) ? String(form.prev).trim() : ''); // 前の年の審査のファイル（99_gas_guidemail.js）
  // 交信ログの公開は、前の年の値を引き継ぐ（前の年のファイルが開けなければ、テンプレートの値のまま。指示書_交信ログの公開 の 4.）
  const prevId = /[-\w]{25,}/.exec(String(form.prev || ''));
  if (prevId) bookTry_(function () {
    const pv = settingsBasicValue_(SpreadsheetApp.openById(prevId[0]), SETTINGS_LOG_PUBLICATION_LABEL);
    if (pv) setBasicValue_(nss, SETTINGS_LOG_PUBLICATION_LABEL, pv);
  });

  // 3. シートの中身を空にする（シートは消さない。決まったこと E）
  settingsSpreadsheetCache_ = null; // 新しいファイルのつながりで開き直す
  NEW_YEAR_CLEAR.forEach(function (x) {
    x[1].forEach(function (name) { bookClearSheetFor_(nss, x[0], name); }); // 91_gas_books.js
  });
  bookSheetFor_(nss, BOOK_JUDGE, '変更履歴').appendRow([new Date(), Session.getActiveUser().getEmail() || '（不明）',
    'テンプレート「' + ss.getName() + '」から作成しました（第' + num + '回、' +
    periods.map(function (p) { return p.start + '〜' + p.end; }).join('、') + '）']);

  // 4. 「編集できる委員」に共有を付ける（審査・規約のファイルは編集者、メールのファイルは閲覧者。91_gas_books.js）
  const shareMsgs = bookShareCommittee_(nss);
  shareMsgs.forEach(function (m) { logHistory_(m); });

  // 5. 受付ページに登録する
  const publicMsg = registerPublicYear_(nss, year, num); // 98_gas_public_register.js
  logHistory_('新年度のフォルダ「' + folderName + '」を作りました');
  if (publicMsg) logHistory_(publicMsg);

  return { url: nss.getUrl(), settingsUrl: settingsCopy.getUrl(), mailUrl: mailCopy.getUrl(), folderUrl: newFolder.getUrl(),
    folderName: folderName, publicMsg: escapeHtml_(publicMsg), shareMsg: shareMsgs.map(escapeHtml_).join('<br>') };
}

/** 指定のスプレッドシートの「基本設定」の値を書き換える（行がなければ追加。説明は D 列） */
function setBasicValue_(ss, label, value) {
  const sh = ss.getSheetByName(SHEET_BASIC) || ss.insertSheet(SHEET_BASIC);
  const v = sh.getDataRange().getDisplayValues();
  for (let i = 1; i < v.length; i++) {
    if (v[i][0] === label) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  sh.appendRow([label, value, '', '']);
}
// ===== 96_gas_intake.js =====
/**
 * Gmailでのログ受付（GAS専用）
 *
 * このスプレッドシートのスクリプトを入れたGoogleアカウントのGmailに届いたメールを、15分ごとに調べる。
 *   1. 受信トレイの、まだ受け付けていないメールを探す（自分が送ったメールは除く）
 *   2. 添付ファイル（.txt など）または本文から、JARL形式のログを取り出す
 *   3. 原本を「提出ログ/原本」フォルダに保存し、メールのファイルの「受付履歴」シートに1行書く
 *   4. 件名の呼出符号・形式などを調べ、受付結果（不備があればその内容）を自動返信する
 *   5. 局ごとに採用するログ（同じ局は後の提出）を「提出ログ」フォルダの直下に置き、審査のファイルの「局の一覧」の左側を書く
 *   6. 受け付けたメールには「ログ受付/処理済み」のラベルを付けて、受信トレイから外す（アーカイブ）
 *      ログが見つからなかったメールには「ログ受付/ログなし」のラベルも付ける
 *   7. 公開ページのログ入力フォーム・電子ログのアップロードの提出（「提出ログ/Web受付」フォルダのファイル）も、
 *      メールと同じように受け付け、受付のメールを新しく送る。済んだファイルは「Web受付/処理済み」に移す
 *      （箱の決まりは docs/指示書_ログ入力フォーム.md の「2.」）
 *
 * 受付履歴・返信文面は、メールのファイル（メール_XXX。91_gas_books.js の BOOK_MAIL）に置く。
 * メールを読む・送る処理は、「基本設定」の「管理用アカウント」で実行したときだけ動く（requireMailAccount_）。
 * 共有者がメニューを押しても、その人の受信トレイは読まない（docs/指示書_メールを扱うアカウント.md、docs/指示書_シートの整理.md の D）
 *
 * 「提出ログ」フォルダの直下には採用したログだけが置かれるので、「3. フォルダのログを審査する」はそのまま使える。
 * 委員会は、審査のファイルの「局の一覧」の「採用する受付番号」に受付番号を入れ（「なし」なら採用しない）、
 * 「採用するログを決め直す」を実行すると、採用するログを変えられる（空なら自動：同じ局は後の提出）。
 */

const SHEET_INTAKE = '受付履歴';
const SHEET_REPLY = '返信文面';
const REPLY_HEADER = ['項目', 'メールに入る文面', '説明']; // 返信文面の見出し（シートの整理 G）
const COMMITTEE_URL_LABEL = '委員会URL';               // 「基本設定」の行。受付のメールの {委員会URL} に入る（シートの整理の追記）
const ORIGINAL_FOLDER_NAME = '原本';
const LABEL_DONE = 'ログ受付/処理済み';
const LABEL_NOLOG = 'ログ受付/ログなし';
const INTAKE_TRIGGER_FUNC = 'intakeTrigger';
const INTAKE_MAX_THREADS = 20;          // 1回に調べるスレッドの数
const INTAKE_TIME_LIMIT_MS = 4.5 * 60 * 1000; // 6分の制限より前に切り上げる
const PROP_PENDING_REPLY = 'intakePendingReply';
const WEB_INTAKE_FOLDER_NAME = 'Web受付';   // 「提出ログ」の中。公開ページ（src/public/63_gas_public_form.js の PUBLIC_FORM_BOX）が置く
const WEB_DONE_FOLDER_NAME = '処理済み';    // 「Web受付」の中。受け付けたファイルを移す
const INTAKE_MAIL_USE_LABEL = 'メールでの受付';         // 「基本設定」の行（使う／使わない。行は 91_gas_books.js の BASIC_ROWS が作る）
const INTAKE_MAIL_TO_LABEL = '受け付けるメールの宛先'; // 「基本設定」の行（空なら受信トレイの全部。書けばその宛先のメールだけ）
const INTAKE_MAIL_CHOICES = ['使う', '使わない'];
const MAIL_ACCOUNT_LABEL = '管理用アカウント'; // 「基本設定」の行（行は 91_gas_books.js の BASIC_ROWS が作る）。審査・送信のメニューも requireMailAccount_ で使う
const PROP_REPLY_BLOCK = 'intakeReplyBlock';
const PROP_SETTINGS_EMPTY = 'intakeSettingsEmpty'; // 規約が空で自動実行を止めたこと（変更履歴に何度も書かないため） // 返信を止めた理由（同じ理由を何度も変更履歴に書かないため）
const WEB_KEY_PREFIX = 'web:';              // Webの提出のメールIDの列は「web:」＋提出の番号（Gmailのメールの番号と重ならない）

const INTAKE_HEADER = ['受付日時', '送信元', '件名', '呼出符号', '種目', '開催部門', '交信数', '申告総得点', '状態',
  '不備・注意の内容', '原本', '返信', '採用', '受付番号', '原本のファイルID', 'メールID', '書かれた呼出符号'];
// 書かれた呼出符号：サマリーに書かれたままの呼出符号（「JA0RL-2」など、後ろの「-数字」を外したときだけ入る。2026-12-09 に最後に足した）
// 開催部門：開催部門のあるコンテスト（新潟など）で、そのログの開催部門（種目コードから。ないコンテストは空）。採用は「局と開催部門」ごとに決める
// 採用：採用しているログに ◯（局の一覧の「採用する受付番号」と自動の決まりで決める。委員は局の一覧で変える）
// 受付番号：「受付番号の頭」＋「-」＋3桁の通し番号（例 JA0VHF-001）。ログ1件（ログのないメールは1通）ごとに1つ。
// メールID：Gmailのメールの番号＋「#」＋そのメールの中のログの順番。重複受付の防止と、採用ファイルの目印に使う（委員は触らない）
const IC = {}; INTAKE_HEADER.forEach(function (h, i) { IC[h] = i; });

const REPLY_DEFAULTS = [
  ['件名', '【{コンテスト名}】ログ受付のお知らせ（{呼出符号}）', '返信メールの件名。{受付番号}も使える'],
  ['受付済み', '{呼出符号} 局\n\n{コンテスト名}のログを受け付けました。ありがとうございました。\n\n{エントリーの扱い}' +
    '受付番号：{受付番号}\n受付日時：{受付日時}\n参加種目：{種目}{部門（かっこ付き）}\n交信数：{交信数}\n申告総得点：{申告総得点}\n{注意の内容}',
    '不備がなかったときの本文'],
  ['不備あり', '{呼出符号} 局\n\n{コンテスト名}のログを受け取りましたが、次の不備がありました。\n\n{不備の内容}\n\n' +
    'お手数ですが、直したログを{締切}までに、件名に呼出符号を入れて、もう一度お送りください。\n' +
    '後から届いたログを採用します。期限までに届かない場合は、今回のログで審査します。\n\n{エントリーの扱い}' +
    '受付番号：{受付番号}\n受付日時：{受付日時}\n参加種目：{種目}{部門（かっこ付き）}\n交信数：{交信数}\n申告総得点：{申告総得点}',
    '不備があったが審査はできるときの本文'],
  ['受付不可', '{送信元} 様\n\n{コンテスト名}の受付用アドレスにメールをいただきましたが、ログを受け付けられませんでした。\n\n{不備の内容}\n\n' +
    'JARL形式（R2.1）の電子ログを、添付ファイルまたは本文に入れて、件名に呼出符号を入れてお送りください。\n' +
    'ログ以外のお問い合わせの場合は、委員会から改めてご連絡します。\n\n受付番号：{受付番号}\n受付日時：{受付日時}',
    'ログが見つからない・呼出符号が読めない・交信がないときの本文'],
  ['締切後', '{呼出符号} 局\n\n{コンテスト名}のログを受け取りましたが、締切（{締切}）を過ぎていました。\n' +
    '扱いは委員会で判断します。\n\n受付番号：{受付番号}\n受付日時：{受付日時}',
    '締切より後に届いたときの本文'],
  ['結び', '\n--\n{差出人名}\n※このメールは自動で送っています。',
    'どの本文にも最後に付ける文。{差出人名}は「基本設定」の「主催者」、{委員会URL}は「委員会URL」に置き換わる'],
  // LCRのメール送信（97_gas_lcrmail.js）で使う
  ['LCRの件名', '【{コンテスト名}】ログチェックレポート（{呼出符号}）', 'LCRを送るメールの件名'],
  ['LCRの本文', '{呼出符号} 局\n\n{コンテスト名}にご参加いただき、ありがとうございました。\n' +
    '貴局のログの審査結果（ログチェックレポート）をお送りします。\n\n{LCR}\n',
    'LCRを送るメールの本文。{LCR}の所にLCRが入る。最後に「結び」が付く']
];

// ------------------------------------------------------------------ メニューから
function menuIntakeSetup() {
  requireMailAccount_('受付用のシートを作る'); // メールのファイルは管理用アカウントだけが書ける
  setupIntakeSheets_();
  SpreadsheetApp.getUi().alert('メールのファイルの受付用のシート（受付履歴・返信文面）を用意しました。\n' +
    '「基本設定」の「受付締切」に締切日時（例：2026-06-10 23:59）を入れ、「返信文面」を確かめてから、\n' +
    '「受付の自動実行を始める（15分ごと）」を実行してください。');
}

function menuIntakeStart() {
  const ui = SpreadsheetApp.getUi();
  setupIntakeSheets_();
  if (!logFolderOrNull_()) throw new Error('「基本設定」シートに、ログのフォルダのURLを入れてください');
  const what = '受付の自動実行を始める';
  const empty = !basicValue_(MAIL_ACCOUNT_LABEL);
  if (!empty) requireMailAccount_(what); // 入っていて違うアカウントなら、ここで止める
  const me = currentMailUser_();
  if (!me) throw new Error(what + 'は、今のアカウントのアドレスが分からないため、実行できません。受付用のGmailアカウントで開いて実行してください。');
  const mail = intakeMailSetting_();
  const ok = ui.alert('受付の自動実行', (mail.use ?
    'このアカウント（' + me + '）のGmailに届いたメール' + (mail.to ? 'のうち、宛先が ' + mail.to + ' のもの' : '') + 'と、受付ページの提出を、15分ごとに受け付けます。\n' +
    '受付用のGmailアカウントで実行していることを確かめてください。始めますか？' :
    'メールでの受付を使わない設定です（「基本設定」の「' + INTAKE_MAIL_USE_LABEL + '」）。受信トレイは読まず、受付ページの提出だけを15分ごとに受け付けます。始めますか？') +
    (empty ? '\n\n「OK」を押すと、このアカウントを「基本設定」の「' + MAIL_ACCOUNT_LABEL + '」に入れます。' +
      'それから後は、ほかのアカウントでは受付や、メールを送るメニューが動きません。' : ''), ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  if (empty) {
    setBasicValue_(SpreadsheetApp.getActiveSpreadsheet(), MAIL_ACCOUNT_LABEL, me); // 95_gas_newyear.js
    logHistory_('「' + MAIL_ACCOUNT_LABEL + '」に ' + me + ' を入れました');
  }
  removeIntakeTriggers_();
  ScriptApp.newTrigger(INTAKE_TRIGGER_FUNC).timeBased().everyMinutes(15).create();
  logHistory_('受付の自動実行を始めました（15分ごと、' + me + '）');
  ui.alert('受付の自動実行を始めました。最初の受付処理は15分以内に動きます。\n今すぐ試すときは「今すぐ受付処理をする」を実行してください。');
}

/** どのアカウントでも動く（止めるだけ）。自動実行は始めたアカウントでないと止められないので、そのときは知らせる */
function menuIntakeStop() {
  const n = removeIntakeTriggers_();
  if (n) logHistory_('受付の自動実行を止めました');
  const want = basicValue_(MAIL_ACCOUNT_LABEL);
  const me = currentMailUser_();
  SpreadsheetApp.getUi().alert(n ? '受付の自動実行を止めました。' :
    'このアカウント' + (me ? '（' + me + '）' : '') + 'では、受付の自動実行は動いていませんでした。' +
    (want && want.toLowerCase() !== me ? '\nほかのアカウントで始めた自動実行は、ここからは止められません。' +
      MAIL_ACCOUNT_LABEL + '（' + want + '）で開いて、「受付の自動実行を止める」を実行してください。' : ''));
}

function menuIntakeNow() {
  setupIntakeSheets_();
  const r = runIntake_('今すぐ受付処理をする');
  const mailOff = !intakeMailSetting_().use;
  SpreadsheetApp.getUi().alert(r.busy ? 'ほかの受付処理が動いています。少し待ってから、もう一度実行してください。' :
    (mailOff ? 'メールでの受付を使わない設定です（「基本設定」の「' + INTAKE_MAIL_USE_LABEL + '」）。受信トレイは読まず、受付ページの提出だけを受け付けました。\n\n' : '') +
    '受付処理をしました。\n' + (mailOff ? '' : '新しいメール：' + r.messages + ' 通（ログ ' + r.logs + ' 件）\n') + 'Webの提出：' + r.web + ' 件\n返信：' + r.replies + ' 通' +
    (r.pending ? '\n※1日の送信上限のため、返信していないメールが ' + r.pending + ' 通あります（次回以降に送ります）' : '') +
    (r.more ? '\n※時間内に終わらなかったメールがあります。もう一度実行するか、次の自動実行を待ってください' : '') +
    (r.blocked ? '\n※' + r.blocked : ''));
}

/** 局の一覧の「採用する受付番号」を読んで、採用するログを決め直す（受付履歴とファイルを書き換えるので、管理用アカウントだけ） */
function menuIntakeRebuild() {
  requireMailAccount_('採用するログを決め直す');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { SpreadsheetApp.getUi().alert('受付処理が動いています。少し待ってから、もう一度実行してください。'); return; }
  try {
    setupIntakeSheets_();
    const r = syncAdopted_(intakeConfig_());
    logHistory_('採用するログを決め直しました（採用 ' + r.adopted + ' 局）');
    SpreadsheetApp.getUi().alert('採用するログを決め直し、「局の一覧」の左側を書き直しました。採用したログ：' + r.adopted + ' 局' +
      (r.notFound.length ? '\n\n※「採用する受付番号」の受付番号が、その局の受付履歴にありません（自動の決まりで採用しています）：\n' + r.notFound.join('\n') : ''));
  } finally { lock.releaseLock(); }
}

/**
 * 時間主導のトリガーから呼ばれる。管理用アカウントでないアカウントの自動実行が残っていたら、取り込まずに止め、
 * そのアカウントの自動実行を消す（履歴に残す）。行が空・アドレスが取れないときは、取り込まずに止めるだけ（次の回にまた調べる）
 */
function intakeTrigger() {
  try {
    runIntake_('受付の自動実行');
  } catch (e) {
    if (e && e.mailAccountBlock === 'other') {
      removeIntakeTriggers_();
      logHistory_(MAIL_ACCOUNT_LABEL + 'ではないアカウント（' + (currentMailUser_() || '不明') + '）の受付の自動実行を止めました');
      return;
    }
    if (e && e.mailAccountBlock) return;
    if (e && e.settingsEmpty) {
      // 規約がまだ入っていない（空のテンプレート）：15分ごとに落ちないように、変更履歴に1回だけ書いて止める。規約を入れれば次の回から受け付ける
      const props = PropertiesService.getScriptProperties();
      if (props.getProperty(PROP_SETTINGS_EMPTY) !== '1') logHistory_('受付の自動実行：' + e.message);
      props.setProperty(PROP_SETTINGS_EMPTY, '1');
      return;
    }
    throw e;
  }
}

/**
 * 受付で使う設定（loadConfig_）。規約のファイルが空（「1. 初期設定」したばかりのテンプレートで、規約をまだ読み込んでいない）なら、
 * 規約の直す所の一覧の代わりに、分かる言葉のエラーにする（エラーに settingsEmpty が付く。メールも受付ページの提出も受け付けずに残す）
 */
function intakeConfig_() {
  try {
    const cfg = loadConfig_();
    PropertiesService.getScriptProperties().setProperty(PROP_SETTINGS_EMPTY, '0');
    return cfg;
  } catch (e) {
    let empty = false;
    try { empty = settingsTablesEmpty(readSettingsTables_(settingsSpreadsheet_())); } catch (e2) { /* 規約のファイルが開けないときは、もとのエラーを出す */ }
    if (!empty) throw e;
    const err = new Error(SETTINGS_EMPTY_MESSAGE + '受付は、規約を入れるまで止めています（メールも受付ページの提出も、受け付けずにそのまま残しています）。' +
      '管理用アカウントで「規約をテキストから読み込む」を実行してください。');
    err.settingsEmpty = true;
    throw err;
  }
}

/** 実行しているアカウントのアドレス（小文字）。取れなければ '' */
function currentMailUser_() {
  try { return String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) { return ''; }
}

/**
 * 管理用アカウントだけのメニュー（メールを読む・送る、確定、取り込みなど）の初めに呼ぶ。実行しているアカウントが
 * 「基本設定」の「管理用アカウント」と同じでなければ（行が空・アドレスが取れないときも）、履歴に残してエラーで止める。
 * what はメニューの名前（エラーの文に出す）。送信担当・審査担当のメニューからも呼ぶ（名前は前のまま）。
 * エラーには mailAccountBlock（'empty'・'unknown'・'other'）が付く
 */
function requireMailAccount_(what) {
  const want = String(basicValue_(MAIL_ACCOUNT_LABEL) || '').trim();
  const me = currentMailUser_();
  let msg = '', kind = '';
  if (!want) {
    kind = 'empty';
    msg = '「基本設定」の「' + MAIL_ACCOUNT_LABEL + '」が空です。このファイルの持ち主のアカウント（受付用のGmail）で「受付の自動実行を始める」を実行すると入ります';
  } else if (!me) {
    kind = 'unknown';
    msg = what + 'は、' + MAIL_ACCOUNT_LABEL + '（' + want + '）で実行してください。今のアカウントのアドレスが分からないため、実行できません。';
  } else if (me !== want.toLowerCase()) {
    kind = 'other';
    msg = what + 'は、' + MAIL_ACCOUNT_LABEL + '（' + want + '）で実行してください。今のアカウント（' + me + '）では実行できません。';
  }
  if (!kind) return;
  try { logHistory_('止めました：' + what + '（実行したアカウント：' + (me || '不明') + '、' + MAIL_ACCOUNT_LABEL + '：' + (want || '空') + '）'); } catch (e) { /* 履歴に書けなくても止める */ }
  const err = new Error(msg);
  err.mailAccountBlock = kind;
  throw err;
}

function removeIntakeTriggers_() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === INTAKE_TRIGGER_FUNC) { ScriptApp.deleteTrigger(t); n++; }
  });
  return n;
}

// ------------------------------------------------------------------ シートの準備
/**
 * 「基本設定」の「メールでの受付」「受け付けるメールの宛先」を読む。{use, to}
 *   use：「使わない」（「しない」も同じ）なら false。空・行がないときは「使う」（今までと同じ動き）
 *   to：受け付けるメールの宛先。行がなければ前の名前の行「受付するメールの宛先」を読む
 */
function intakeMailSetting_() {
  const use = String(basicValue_(INTAKE_MAIL_USE_LABEL) || '').trim();
  return { use: !/^(使わない|しない)$/.test(use), to: String(basicValue_(INTAKE_MAIL_TO_LABEL) || basicValue_('受付するメールの宛先') || '').trim() };
}

/** 「メールでの受付」の値のセルを「使う／使わない」のプルダウンにする（行がなければ何もしない） */
function setIntakeMailDropdown_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BASIC);
  if (!sh || sh.getLastRow() < 2) return;
  sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function (r, i) {
    if (String(r[0]).trim() !== INTAKE_MAIL_USE_LABEL) return;
    sh.getRange(i + 2, 2).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(INTAKE_MAIL_CHOICES, true)
      .setAllowInvalid(false).setHelpText('使う＝メールのログを受け付ける、使わない＝受付ページの提出だけを受け付ける').build());
  });
}

/** 受付履歴（メールのファイル）。なければ決まった場所に作る（91_gas_books.js） */
function intakeSheet_() {
  return bookSheet_(BOOK_MAIL, SHEET_INTAKE);
}

/** 返信文面（メールのファイル）。送信担当（LCR・案内メール・参加証）の文面も同じシート */
function replySheet_() {
  return bookSheet_(BOOK_MAIL, SHEET_REPLY);
}

/**
 * 受付用のシート（メールのファイルの受付履歴・返信文面）と「Web受付」のフォルダを用意する。
 * 「基本設定」の行は 91_gas_books.js の BASIC_ROWS が作るので、ここでは作らない。
 * 受付履歴の見出しが今の形と違う（前の版のシートなど）ときは、エラーで止める（自動で移す仕組みは作らない：シートの整理 0.）
 */
function setupIntakeSheets_() {
  // ログのフォルダが入っていれば、「Web受付」と「Web受付/処理済み」のフォルダを作っておく（URLが違うときは何もしない。受付処理でエラーになる）
  try {
    const lf = logFolderOrNull_();
    if (lf) setupWebIntakeFolders_(lf);
  } catch (e) { /* 何もしない */ }
  const ih = intakeSheet_();
  const head = ih.getLastRow() >= 1 ? ih.getRange(1, 1, 1, INTAKE_HEADER.length).getDisplayValues()[0] : [];
  if (head.join('|') !== INTAKE_HEADER.join('|')) {
    // 「書かれた呼出符号」の列を足す前の受付履歴（最後の列だけない）は、見出しを足してそのまま使う
    const before = INTAKE_HEADER.slice(0, INTAKE_HEADER.length - 1);
    if (head.slice(0, before.length).join('|') === before.join('|') && !String(head[before.length] || '').trim()) {
      ih.getRange(1, INTAKE_HEADER.length).setValue(INTAKE_HEADER[INTAKE_HEADER.length - 1]).setFontWeight('bold');
      return setupIntakeSheetsRest_();
    }
    if (ih.getLastRow() > 1) {
      throw new Error('メールのファイルの「' + SHEET_INTAKE + '」の1行目の見出しが、今の形と違います。前の版のシートは使えません。' +
        '1行目を次の見出しにしてください：' + INTAKE_HEADER.join('｜'));
    }
    ih.getRange(1, 1, 1, INTAKE_HEADER.length).setValues([INTAKE_HEADER]).setFontWeight('bold');
    ih.setFrozenRows(1);
  }
  setupIntakeSheetsRest_();
}

/** 受付用のシートの準備の残り（「メールでの受付」のプルダウン・返信文面） */
function setupIntakeSheetsRest_() {
  setIntakeMailDropdown_();
  const rp = replySheet_();
  rp.getRange(1, 1, 1, REPLY_HEADER.length).setValues([REPLY_HEADER]).setFontWeight('bold');
  const haveR = rp.getLastRow() > 1 ? rp.getRange(2, 1, rp.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return r[0]; }) : [];
  REPLY_DEFAULTS.forEach(function (row) { if (haveR.indexOf(row[0]) < 0) rp.appendRow(row); });
}

/**
 * 「受付締切」の値から、後ろの「JST」「、JST」「（JST）」を除く（前の版の説明の例「2026-06-10 23:59、JST」を
 * そのまま写したときのため。公開ページの読み方と同じ）。返信の {締切} にも、除いたものを使う
 */
function intakeDeadlineText_(text) {
  return String(text || '').replace(/[\s、,，]*[（(]?\s*JST\s*[)）]?\s*$/i, '').trim();
}

/** 受付番号の文字列を作る */
function formatIntakeNo_(prefix, n) {
  const s = n < 1000 ? ('00' + n).slice(-3) : String(n);
  return prefix ? prefix + '-' + s : s;
}

/** 受付履歴にある受付番号のうち、一番大きい通し番号（頭の文字は問わない）。なければ 0 */
function maxIntakeNo_(sh) {
  if (sh.getLastRow() < 2) return 0;
  let max = 0;
  sh.getRange(2, IC['受付番号'] + 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function (r) {
    const m = /(\d+)$/.exec(String(r[0]).trim());
    if (m && String(r[0]).indexOf('#') < 0 && +m[1] > max) max = +m[1];
  });
  return max;
}

/** ログのフォルダ。URLが入っていなければ null（90_gas_main.js の logFolder_ はエラーにする） */
function logFolderOrNull_() {
  const m = /[-\w]{25,}/.exec(basicValue_('ログのフォルダ'));
  return m ? DriveApp.getFolderById(m[0]) : null;
}

function subFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/** ログのフォルダ（logFolder）の中に「Web受付」「Web受付/処理済み」を作る（あればそのまま）。「Web受付」を返す。新年度の準備からも呼ぶ */
function setupWebIntakeFolders_(logFolder) {
  const box = subFolder_(logFolder, WEB_INTAKE_FOLDER_NAME);
  subFolder_(box, WEB_DONE_FOLDER_NAME);
  return box;
}

function getLabel_(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}

/** 返信文面（メールのファイル）を読む。{項目: 文面}。シートにない項目は初めの文面。送信担当も使う */
function readReplyTemplates_() {
  const out = {};
  REPLY_DEFAULTS.forEach(function (r) { out[r[0]] = r[1]; });
  const sh = replySheet_();
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
      if (r[0] && String(r[1]).trim()) out[String(r[0]).trim()] = String(r[1]);
    });
  }
  return out;
}

// ------------------------------------------------------------------ 受付処理の本体
/**
 * what: 実行したメニューの名前（管理用アカウントでないときのエラーの文に出す）
 * 戻り値: {busy, messages, web, logs, replies, pending, more, blocked（受付のメールを送れなかった理由。なければ ''）}
 */
function runIntake_(what) {
  requireMailAccount_(what || '受付処理'); // メールに触る前に（違うアカウントなら、ここでエラーで止まる）
  const res = { busy: false, messages: 0, web: 0, logs: 0, replies: 0, pending: 0, more: false, blocked: '' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { res.busy = true; return res; }
  const t0 = Date.now();
  try {
    const props = PropertiesService.getScriptProperties();
    const mail = intakeMailSetting_();
    // 「メールでの受付」が「使わない」なら、受信トレイを読まない（受付ページの提出だけを受け付ける）
    const threads = mail.use ? GmailApp.search(intakeMailQuery(mail.to), 0, INTAKE_MAX_THREADS) : [];
    const hasPending = props.getProperty(PROP_PENDING_REPLY) === '1';
    const folder = logFolderOrNull_();
    const webBox = folder ? setupWebIntakeFolders_(folder) : null;
    const webFiles = webBox ? listWebIntakeFiles_(webBox) : [];
    if (threads.length === 0 && webFiles.length === 0 && !hasPending) return res; // 未処理のメール・提出がなければ、シートも開かずに終わる

    setupIntakeSheets_();
    if (!folder) throw new Error('「基本設定」シートに、ログのフォルダのURLを入れてください');
    const orig = subFolder_(folder, ORIGINAL_FOLDER_NAME);
    const cfg = intakeConfig_();
    const dl = intakeDeadlineText_(basicValue_('受付締切'));
    const deadline = dl ? jstStringToMinutes(dl) : null;
    if (dl && deadline == null) throw new Error('「基本設定」の「受付締切」が読み取れません（例：2026-06-10 23:59）');
    const sh = intakeSheet_();
    const known = {};
    if (sh.getLastRow() > 1) {
      sh.getRange(2, IC['メールID'] + 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function (r) {
        known[String(r[0]).split('#')[0]] = true;
      });
    }
    const me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
    const labelDone = threads.length ? getLabel_(LABEL_DONE) : null, labelNoLog = threads.length ? getLabel_(LABEL_NOLOG) : null;
    const counter = { prefix: basicValue_('受付番号の頭'), next: maxIntakeNo_(sh) + 1 };
    const newRows = [];

    for (let ti = 0; ti < threads.length; ti++) {
      if (Date.now() - t0 > INTAKE_TIME_LIMIT_MS) { res.more = true; break; }
      const th = threads[ti];
      let noLog = false, allDone = true;
      th.getMessages().forEach(function (msg) {
        const id = msg.getId();
        if (known[id]) return;
        if (me && emailOf_(msg.getFrom()) === me) return;
        if (Date.now() - t0 > INTAKE_TIME_LIMIT_MS) { allDone = false; return; }
        const rows = intakeMessage_(msg, cfg, deadline, orig, counter);
        known[id] = true;
        res.messages++;
        rows.forEach(function (r) { if (r.call) res.logs++; });
        if (rows.length === 1 && !rows[0].hasLog) noLog = true;
        rows.forEach(function (r) { newRows.push(r.row); });
      });
      if (!allDone) { res.more = true; break; }
      th.addLabel(labelDone);
      if (noLog) th.addLabel(labelNoLog);
      th.moveToArchive();
    }
    // Webの提出（受け付けたら、すでに受け付けていたものも「処理済み」に移す）
    const webDone = webBox ? subFolder_(webBox, WEB_DONE_FOLDER_NAME) : null;
    for (let wi = 0; wi < webFiles.length && !res.more; wi++) {
      if (Date.now() - t0 > INTAKE_TIME_LIMIT_MS) { res.more = true; break; }
      const wf = webFiles[wi];
      const key = WEB_KEY_PREFIX + wf.meta.id;
      if (!known[key]) {
        const r = intakeWebFile_(wf, cfg, deadline, orig, counter);
        known[key] = true;
        res.web++;
        if (r.call) res.logs++;
        newRows.push(r.row);
      }
      wf.file.moveTo(webDone);
    }
    if (newRows.length) {
      sh.getRange(sh.getLastRow() + 1, 1, newRows.length, INTAKE_HEADER.length).setNumberFormat('@').setValues(newRows);
    }
    if (newRows.length || hasPending) {
      const sa = syncAdopted_(cfg);
      const rp = sendPendingReplies_(cfg, dl, sa.notes);
      res.replies = rp.sent; res.pending = rp.pending; res.blocked = rp.blocked;
      props.setProperty(PROP_PENDING_REPLY, rp.pending ? '1' : '0');
      // 送れなかった理由は、変わったときだけ変更履歴に書く（15分ごとに同じ文が並ばないように）
      if (rp.blocked && props.getProperty(PROP_REPLY_BLOCK) !== rp.blocked) logHistory_('受付のメールを送りませんでした：' + rp.blocked);
      props.setProperty(PROP_REPLY_BLOCK, rp.blocked || '');
    }
    if (res.messages || res.web) logHistory_('受付処理：メール ' + res.messages + ' 通、Webの提出 ' + res.web + ' 件、ログ ' + res.logs + ' 件、返信 ' + res.replies + ' 通');
    return res;
  } finally {
    lock.releaseLock();
  }
}

function emailOf_(from) {
  const m = /<([^>]+)>/.exec(String(from || ''));
  return (m ? m[1] : String(from || '')).trim().toLowerCase();
}

/** 文字コードを判定して読む（UTF-8で読めなければShift_JIS） */
function decodeLogBlob_(blob) {
  const utf8 = blob.getDataAsString('UTF-8');
  return utf8.indexOf('�') >= 0 ? blob.getDataAsString('Shift_JIS') : utf8;
}

/**
 * 1通のメールを受け付ける。ログ1件ごとに受付履歴の1行を返す（ログがなければ1行）。
 * 戻り値: [{row, call, hasLog}]
 */
function intakeMessage_(msg, cfg, deadline, origFolder, counter) {
  const takeNo = function () { return formatIntakeNo_(counter.prefix, counter.next++); };
  const date = msg.getDate();
  const ms = date.getTime();
  const received = msToJstSeconds(ms);
  const stamp = received.replace(/[-:]/g, '').replace(' ', '-');
  const from = msg.getFrom();
  const subject = msg.getSubject() || '';
  const headers = {};
  ['Auto-Submitted', 'Precedence', 'X-Autoreply', 'X-Autorespond', 'List-Id'].forEach(function (k) {
    try { headers[k] = msg.getHeader(k); } catch (e) { headers[k] = ''; }
  });
  const auto = isAutoMail(from, headers);
  const id = msg.getId();

  // 「審査の形」が「電文」（JA0-OSO）：メールで届いた提出（Excel・Word・PDF・テキスト）はログにせず、受付ページから出してもらう（P3。No.346）
  if (cfg.judgeType === 'message') {
    let url = '';
    try { url = String(basicValue_('受付ページのURL') || '').trim(); } catch (e) { url = ''; }
    return [{ hasLog: false, call: '', row: intakeRow_(received, from, subject, '', '', '', '', '', INTAKE_STATUS.REJECT,
      problemsText([{ level: '不備', message: osoMailOnlyFormMessage(url) }]), '', auto ? '送らない（自動送信のメール）' : '未送信', id + '#0', '', takeNo()) }];
  }

  // ログを探す：添付ファイル → 本文
  const found = [], notes = [];
  msg.getAttachments({ includeInlineImages: false }).forEach(function (a) {
    const name = a.getName() || '添付ファイル';
    if (/\.(zip|lzh|lha|7z|rar|gz)$/i.test(name)) { notes.push('圧縮ファイル「' + name + '」は読めません。展開したテキストファイルを送ってください'); return; }
    if (/\.(docx?|xlsx?|pdf|jpe?g|png|gif)$/i.test(name)) { notes.push('「' + name + '」はログとして読めません（テキストファイルで送ってください）'); return; }
    const text = decodeLogBlob_(a);
    if (looksLikeLog(text)) found.push({ text: text, name: name, blob: a });
  });
  if (!found.length) {
    const body = extractLogFromText(msg.getPlainBody());
    if (body) found.push({ text: body, name: '本文.txt', blob: null });
  }

  const reply = auto ? '送らない（自動送信のメール）' : '未送信';
  if (!found.length) {
    const problems = [{ level: '不備', message: 'ログが見つかりませんでした（添付ファイルにも本文にも <SUMMARYSHEET VERSION=R2.1> がありません）' }]
      .concat(notes.map(function (n) { return { level: '不備', message: n }; }));
    return [{ hasLog: false, call: '', row: intakeRow_(received, from, subject, '', '', '', '', '',
      deadline != null && ms / 60000 > deadline ? INTAKE_STATUS.LATE : INTAKE_STATUS.REJECT,
      problemsText(problems), '', reply, id + '#0', '', takeNo()) }];
  }
  return found.map(function (f, i) {
    const parsed = parseJarlLog(f.text);
    const ev = evaluateSubmission(parsed, { subject: subject, receivedMinutes: ms / 60000, deadlineMinutes: deadline }, cfg);
    notes.forEach(function (n) { ev.problems.push({ level: '注意', message: n }); });
    const no = takeNo();
    const callName = (ev.callText || '不明').replace(/[\/\\]/g, '_');
    const fname = no + '_' + stamp + '_' + callName + '_' + f.name.replace(/[\/\\]/g, '_');
    const file = f.blob ? origFolder.createFile(f.blob.copyBlob().setName(fname))
      : origFolder.createFile(fname, f.text, MimeType.PLAIN_TEXT);
    file.setDescription('受付番号 ' + no + ' / メールID ' + id + '#' + i + ' / 送信元 ' + from + ' / 件名 ' + subject);
    return { hasLog: true, call: ev.callText, row: intakeRow_(received, from, subject, ev.callText, ev.category, ev.section, ev.qsoCount,
      ev.declaredTotal, ev.status, problemsText(ev.problems), file.getUrl(), reply, id + '#' + i, file.getId(), no, ev.callRaw) };
  });
}

/**
 * 「Web受付」の中の、受け付けていないファイル（説明欄が箱の決まりの JSON のもの）を、提出の順に返す。[{file, meta}]
 * 説明欄が決まりの形でないファイルは、受け付けずにそのまま置いておく
 */
function listWebIntakeFiles_(box) {
  const out = [];
  const it = box.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const meta = parseWebIntakeMeta(f.getDescription());
    if (meta) out.push({ file: f, meta: meta });
  }
  out.sort(function (a, b) { return a.meta.submittedAt < b.meta.submittedAt ? -1 : a.meta.submittedAt > b.meta.submittedAt ? 1 : 0; });
  return out;
}

/**
 * Webの提出を1件受け付けて、受付履歴の1行を返す。{row, call}
 *   受付日時：submittedAt（紙ログで届いた日があれば、その日の 00:00）。締切の判定もこれで行う
 *   送信元：email（紙ログでメールアドレスが空なら「紙ログ（郵送）」）。メールアドレスがなければ受付のメールは送らない
 */
function intakeWebFile_(wf, cfg, deadline, origFolder, counter) {
  const m = wf.meta;
  const w = webIntakeInfo(m);
  const text = decodeLogBlob_(wf.file.getBlob());
  const parsed = parseJarlLog(text);
  const ev = evaluateSubmission(parsed, { subject: parsed.summary.CALLSIGN || '', receivedMinutes: w.receivedMinutes, deadlineMinutes: deadline }, cfg);
  const no = formatIntakeNo_(counter.prefix, counter.next++);
  const stamp = w.received.replace(/[-:]/g, '').replace(' ', '-');
  const callName = (ev.callText || '不明').replace(/[\/\\]/g, '_');
  const copy = wf.file.makeCopy(no + '_' + stamp + '_' + callName + '_' + (m.paper ? '紙ログ' : 'Web') + '.txt', origFolder);
  copy.setDescription('受付番号 ' + no + ' / メールID ' + WEB_KEY_PREFIX + m.id + '#0 / 送信元 ' + w.from + ' / ' + w.subject);
  return { call: ev.callText, row: intakeRow_(w.received, w.from, w.subject, ev.callText, ev.category, ev.section, ev.qsoCount,
    ev.declaredTotal, ev.status, problemsText(ev.problems), copy.getUrl(), w.reply, WEB_KEY_PREFIX + m.id + '#0', copy.getId(), no, ev.callRaw) };
}

function intakeRow_(received, from, subject, call, cat, section, qsos, total, status, problems, url, reply, key, fileId, no, callRaw) {
  const r = [];
  r[IC['受付日時']] = received; r[IC['送信元']] = from; r[IC['件名']] = subject; r[IC['呼出符号']] = call;
  r[IC['種目']] = cat; r[IC['開催部門']] = section || ''; r[IC['交信数']] = String(qsos); r[IC['申告総得点']] = String(total); r[IC['状態']] = status;
  r[IC['不備・注意の内容']] = problems; r[IC['原本']] = url; r[IC['返信']] = reply;
  r[IC['採用']] = ''; r[IC['受付番号']] = no; r[IC['原本のファイルID']] = fileId; r[IC['メールID']] = key;
  r[IC['書かれた呼出符号']] = callRaw && String(callRaw).toUpperCase() !== String(call || '').toUpperCase() ? callRaw : '';
  return r;
}

// ------------------------------------------------------------------ 採用するログと局の一覧
/**
 * 受付履歴から、局（＋開催部門）のエントリーごとに採用するログを決め、「提出ログ」直下のファイルと、審査のファイルの「局の一覧」の左側をそろえる。
 * エントリー：1つの局が1つの種目に出したもの（1局が出せる種目の数 cfg.entriesPerStation が 2 以上のコンテストだけ、1局に2つ以上。
 * 決め方は 05_intake.js の intakeEntries・chooseEntries。docs/指示書_1局が2つの種目に出る.md の 4.2）。1 なら今までどおり、局ごとに1つ。
 * 委員会の判断は、局の一覧のエントリーの行の「採用する受付番号」（空なら自動の決まり、「なし」なら採用しない）から読む（adoptDecision）。
 * 局の一覧を書くのは審査担当の関数（90_gas_main.js の stationListRead_・stationListWriteLeft_。行の鍵は stationKey_(本体, 開催部門, エントリー)）。
 * 「提出ログ」のファイルの名前は「呼出符号[_開催部門][_エントリーN].txt」（N は2以上のときだけ。審査の ENTRY_FILE_RE で読む）。
 * cfg を省くと読む（intakeConfig_）。
 * 戻り値：{adopted（採用したエントリーの数）, notFound（「採用する受付番号」が、その局の受付履歴にない文の一覧）, notes（提出の key → エントリーの扱い）}
 */
function syncAdopted_(cfg) {
  const out = { adopted: 0, notFound: [], notes: {} };
  const sh = intakeSheet_();
  const folder = logFolderOrNull_();
  if (!folder) return out;
  cfg = cfg || intakeConfig_();
  const multi = Math.max(1, +cfg.entriesPerStation || 1) > 1;
  const n = sh.getLastRow() - 1;
  const data = n > 0 ? sh.getRange(2, 1, n, INTAKE_HEADER.length).getDisplayValues() : [];
  // 局の一覧の「採用する受付番号」：鍵は stationKey_(本体, 開催部門, エントリー)。エントリー1（空）の鍵は「本体|開催部門」のまま
  const adoptNos = {}, adoptNsOf = {};
  stationListRead_().forEach(function (st) {
    if (!st.adoptNo || adoptNos[st.key] != null) return;
    adoptNos[st.key] = st.adoptNo;
    const b = stationKey_(st.base, st.section);
    (adoptNsOf[b] = adoptNsOf[b] || []).push(Math.max(1, +st.entry || 1));
  });
  const rows = data.map(function (r) {
    const b = r[IC['呼出符号']] ? normalizeCall(r[IC['呼出符号']]).base : '';
    return { key: r[IC['メールID']], base: b ? stationKey_(b, r[IC['開催部門']]) : '', callBase: b, section: r[IC['開催部門']],
      receivedAt: r[IC['受付日時']], status: r[IC['状態']], code: r[IC['種目']], no: r[IC['受付番号']], r: r };
  });
  const byKey = {};
  rows.forEach(function (row) { byKey[row.key] = row; });
  const res = intakeEntries(rows, cfg, function (b, k) {
    const row = rows.filter(function (x) { return x.base === b; })[0];
    return row ? adoptNos[stationKey_(row.callBase, row.section, k)] || '' : '';
  }, function (b) { return adoptNsOf[b] || []; });
  out.notes = res.notes;
  const adoptedKeys = {}; // 提出の key → エントリーの番号
  Object.keys(res.entries).forEach(function (b) {
    res.entries[b].forEach(function (e) { if (e.key) adoptedKeys[e.key] = e.no; });
  });

  // 「提出ログ」直下の、受付処理が置いたファイル（説明欄が「受付:」で始まる）
  const managed = {};
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const d = String(f.getDescription() || '');
    if (d.indexOf('受付:') === 0) managed[d.substring(3)] = f;
  }
  rows.forEach(function (row) {
    const no = adoptedKeys[row.key];
    if (!no) return;
    // 開催部門ごと・エントリーごとに別のファイル（エントリーは2つ目から「_エントリー2」）
    const name = row.r[IC['呼出符号']].replace(/[\/\\]/g, '_') + (row.section ? '_' + row.section : '') + (no > 1 ? '_エントリー' + no : '') + '.txt';
    const cur = managed[row.key];
    if (cur) { if (cur.getName() !== name) cur.setName(name); delete managed[row.key]; return; }
    const id = row.r[IC['原本のファイルID']];
    if (!id) return;
    const copy = DriveApp.getFileById(id).makeCopy(name, folder);
    copy.setDescription('受付:' + row.key);
  });
  Object.keys(managed).forEach(function (k) { managed[k].setTrashed(true); }); // 採用しなくなったもの

  // 採用の列
  if (n > 0) {
    sh.getRange(2, IC['採用'] + 1, n, 1).setValues(rows.map(function (row) { return [adoptedKeys[row.key] ? '◯' : '']; }));
  }

  // 局の一覧の左側（エントリーごとに1行）：提出回数・採用中の受付番号・受付の状態・申告の種目
  const entries = [];
  Object.keys(res.entries).forEach(function (b) {
    const all = rows.filter(function (x) { return x.base === b; });
    const ents = res.entries[b].length ? res.entries[b] : [{ no: 1, key: null, forced: false, none: false, notFound: '' }];
    ents.forEach(function (e) {
      const mine = all.filter(function (x) { return res.rowEntry[x.key] === e.no; });
      if (!mine.length && !e.key) return;
      const latest = mine.slice().sort(function (x, y) { return x.receivedAt < y.receivedAt ? 1 : x.receivedAt > y.receivedAt ? -1 : 0; })[0];
      const pick = (e.key && byKey[e.key]) || latest;
      let status = pick.status;
      if (!e.key) status += e.none ? '（委員会が採用しない）' : '（採用なし）';
      else if (e.forced) status += '（委員会が採用）';
      if (e.notFound) {
        status += '（採用する受付番号「' + e.notFound + '」がありません）';
        out.notFound.push(pick.r[IC['呼出符号']] + (pick.section ? '（' + pick.section + '）' : '') + (multi ? '（エントリー' + e.no + '）' : '') + '：「' + e.notFound + '」');
      }
      const w = { call: all[0].r[IC['呼出符号']], section: all[0].section || '', count: mine.length, adoptedNo: e.key ? pick.r[IC['受付番号']] : '', status: status, category: pick.r[IC['種目']] };
      if (multi) w.entry = e.no;
      entries.push(w);
      if (e.key) out.adopted++;
    });
  });
  if (entries.length) stationListWriteLeft_(entries); // 90_gas_main.js（審査担当）
  return out;
}

// ------------------------------------------------------------------ 自動返信
/**
 * 「返信」が「未送信」の行に返信する（1通のメールに複数のログがあれば、まとめて1通）。1日の上限を超える分は次回に回す。
 * notes：syncAdopted_ の notes（提出の key → エントリーの扱い）。返事の {エントリーの扱い} に入る（entryNoteText）
 */
function sendPendingReplies_(cfg, deadlineText, notes) {
  const sh = intakeSheet_();
  const out = { sent: 0, pending: 0, blocked: '' };
  const n = sh.getLastRow() - 1;
  if (n <= 0) return out;
  const data = sh.getRange(2, 1, n, INTAKE_HEADER.length).getDisplayValues();
  const groups = {}, order = [];
  data.forEach(function (r, i) {
    if (r[IC['返信']] !== '未送信') return;
    const mid = String(r[IC['メールID']]).split('#')[0];
    if (!groups[mid]) { groups[mid] = []; order.push(mid); }
    groups[mid].push(i);
  });
  if (!order.length) return out;
  const tpl = readReplyTemplates_();
  const title = contestTitle(cfg);
  const senderName = basicValue_(ORGANIZER_LABEL) || title; // 「主催者」（90_gas_main.js）。空ならコンテスト名
  const committeeUrl = basicValue_(COMMITTEE_URL_LABEL);
  // 文面で {委員会URL} を使っているのに「委員会URL」が空なら、送らずに「未送信」のまま残す（入れたら次の受付処理で送る）
  if (!committeeUrl) {
    const used = ['件名', '結び'].concat(order.map(function (mid) { return data[groups[mid][0]][IC['状態']]; }))
      .filter(function (k, i, a) { return a.indexOf(k) === i && String(tpl[k] || '').indexOf('{委員会URL}') >= 0; });
    if (used.length) {
      out.blocked = '返信文面の「' + used.join('」「') + '」に {委員会URL} がありますが、「基本設定」の「' + COMMITTEE_URL_LABEL +
        '」が空です。委員会のホームページのURLを入れてください（入れるまで受付のメールは送らず、入れたら次の受付処理で送ります）';
      out.pending = order.length;
      return out;
    }
  }
  order.forEach(function (mid) {
    if (MailApp.getRemainingDailyQuota() < 1) { out.pending++; return; }
    const idx = groups[mid];
    const bodies = idx.map(function (i) { return replyBody_(data[i], tpl, title, deadlineText, senderName, committeeUrl, notes); });
    const first = data[idx[0]];
    const vars = replyVars_(first, title, deadlineText, senderName, committeeUrl);
    const body = bodies.join('\n\n────────────────\n\n') + fillTemplate(tpl['結び'], vars);
    const subject = fillTemplate(tpl['件名'], vars);
    let mark;
    try {
      if (mid.indexOf(WEB_KEY_PREFIX) === 0) {
        // Webの提出：返信する元のメールがないので、入れてもらったメールアドレスに新しく送る
        GmailApp.sendEmail(first[IC['送信元']], subject, body, { name: senderName });
      } else {
        GmailApp.getMessageById(mid).reply(body, { name: senderName, subject: subject });
      }
      mark = '送信済み ' + msToJstSeconds(Date.now()).substring(0, 16);
      out.sent++;
    } catch (e) {
      mark = '送信できず：' + (e && e.message ? e.message : e);
    }
    idx.forEach(function (i) { sh.getRange(i + 2, IC['返信'] + 1).setValue(mark); });
  });
  return out;
}

function replyVars_(r, title, deadlineText, senderName, committeeUrl, entryNotes) {
  const entryText = entryNoteText(entryNotes && entryNotes[r[IC['メールID']]]); // 05_intake.js。1つ目の種目・1種目のコンテストは ''
  const probs = String(r[IC['不備・注意の内容']] || '');
  // 【情報】（種目コードの読み替え。No.288）は注意に入れず、{エントリーの扱い} の前に1行で書く
  const infos = probs.split('\n').filter(function (l) { return l.indexOf('【情報】') >= 0; }).map(function (l) { return l.replace(/^・?【情報】/, '') + '。'; });
  const notes = probs.split('\n').filter(function (l) { return l.indexOf('【不備】') < 0 && l.indexOf('【情報】') < 0 && l.trim(); });
  return {
    'コンテスト名': title, '差出人名': senderName || title, '呼出符号': r[IC['呼出符号']] || '（不明）', '送信元': r[IC['送信元']],
    '受付番号': r[IC['受付番号']], '受付日時': r[IC['受付日時']], '種目': r[IC['種目']], '交信数': r[IC['交信数']], '申告総得点': r[IC['申告総得点']],
    '不備の内容': probs, '注意の内容': notes.length ? '\n次の点を確かめてください（受付には影響しません）。\n' + notes.join('\n') + '\n' : '',
    '締切': deadlineText || '締切', '委員会URL': committeeUrl || '', '部門': r[IC['開催部門']] || '',
    '部門（かっこ付き）': r[IC['開催部門']] ? '（' + r[IC['開催部門']] + '）' : '', // 開催部門のないコンテストは空（参加種目の後ろに付ける。ユーザーが決めた）
    'エントリーの扱い': (infos.length ? infos.join('\n') + '\n\n' : '') + (entryText ? entryText + '\n\n' : '') // 1局が2つ以上の種目に出るコンテストで、2つ目の種目・出し直し・数を超えたとき（No.210）
  };
}

function replyBody_(r, tpl, title, deadlineText, senderName, committeeUrl, notes) {
  const status = r[IC['状態']];
  return fillTemplate(tpl[status] || tpl['受付済み'], replyVars_(r, title, deadlineText, senderName, committeeUrl, notes));
}

// ===== 97_gas_lcrmail.js =====
/**
 * LCRのメール送信（GAS専用）
 *
 * 「3. フォルダのログを審査する」で作った LCR/_LCRデータ.json から、局ごとにLCRをメールの本文で送る。
 * 無料のGmailは1日に送れる数に上限（100通）があるので、上限まで送ったら止め、残りは翌日以降に送る。
 *
 *   送信リストを作る      : 「LCR送信」シートに、局ごとの送り先と状態を書く（送る前に委員が確かめる）
 *   試しに1通、自分に送る : 1局目のLCRを、実行した人のアドレスに送る（状態は変えない）
 *   今すぐ送る            : 「未送信」の局に、1日の上限まで送る
 *   毎日の自動送信を始める: 今すぐ送り、そのあと毎日1回送る。全局送り終えたら自動で止まる
 *
 * 送り先：「送り先の指定」（委員が入力）→ サマリーのEMAIL欄 → 受付メールの送信元 の順
 * 状態  ：未送信・送信済み・送らない（委員が選ぶ）・送り先なし・メールアドレスなし（紙ログ）・送信できず
 *         送り直すときは、状態を「未送信」に戻す（審査し直してLCRが変わったときなど）
 * 文面  ：「返信文面」シートの「LCRの件名」「LCRの本文」「結び」。{受付ページのURL} {委員会URL} なども差し込める（使っていて空なら止める）
 *         返信先は「問い合わせ先」（メールアドレスのとき。案内メール・参加証と同じ。申し送り No.177）。付けられないときは画面に注意を出す
 *         開催部門のあるコンテスト（新潟）は、LCR が開催部門ごとに1通。{部門} が使え、件名に {部門} がなければ「（7MHz部門）」を後ろに付ける
 * シート：「LCR送信」「受付履歴」「返信文面」はメールのファイル（91_gas_books.js の BOOK_MAIL。共有者は見るだけ）。
 *         そのため、送信リストを作るのも管理用アカウントだけ（シートの整理 G）
 */

const SHEET_LCRMAIL = 'LCR送信';
const LCRMAIL_TRIGGER_FUNC = 'lcrMailTrigger';
const LCRMAIL_TRIGGER_HOUR = 9;               // 毎日の自動送信の時刻（9時台）
const LCRMAIL_TIME_LIMIT_MS = 4.5 * 60 * 1000; // 6分の制限より前に切り上げる

// ------------------------------------------------------------------ メニューから
function menuLcrMailList() {
  try { requireMailAccount_('LCRの送信リストを作る'); } catch (e) { SpreadsheetApp.getUi().alert(e.message); return; } // メールのファイルに書くため（シートの整理 G）
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { SpreadsheetApp.getUi().alert('ほかの処理（受付・LCR送信）が動いています。少し待ってから、もう一度実行してください。'); return; }
  try {
    let data;
    try { data = loadLcrData_(); } catch (e) { SpreadsheetApp.getUi().alert(e.message); return; } // ログのフォルダが空・まだ審査していないなど（エラーで落とさない）
    const st = syncLcrMailList_(data).stats;
    SpreadsheetApp.getUi().alert('メールのファイルの「' + SHEET_LCRMAIL + '」シートに送信リストを作りました。\n' + book_(BOOK_MAIL).getUrl() + '\n\n' + lcrMailStatsText_(st) +
      '\n\n送り先を確かめてください。直すときは「送り先の指定」の列に入れ、送らない局は「状態」を「送らない」にします。\n' +
      '文面は、メールのファイルの「返信文面」シートの「LCRの件名」「LCRの本文」で直せます。');
  } finally { lock.releaseLock(); }
}

function menuLcrMailTest() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('LCRを試しに自分に送る'); } catch (e) { ui.alert(e.message); return; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
  const me = Session.getEffectiveUser().getEmail();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { ui.alert('ほかの処理（受付・LCR送信）が動いています。少し待ってから、もう一度実行してください。'); return; }
  try {
    let data;
    try { data = loadLcrData_(); } catch (e) { ui.alert(e.message); return; } // ログのフォルダが空・まだ審査していないなど
    const sync = syncLcrMailList_(data);
    const row = sync.rows.filter(function (r) { return r[LC['状態']] === LCRMAIL_STATUS.PENDING; })[0] || sync.rows[0];
    if (!row) { ui.alert('送るLCRがありません。'); return; }
    if (MailApp.getRemainingDailyQuota() < 1) { ui.alert('今日の送信の上限に達しています。明日、もう一度試してください。'); return; }
    const item = sync.itemByName[row[LC['LCRファイル名']]];
    let ctx;
    try { ctx = lcrMailContext_(); } catch (e) { ui.alert(e.message); return; } // 文面で使うURLが空など
    const mail = buildLcrMail_(item, ctx);
    GmailApp.sendEmail(me, '【試し】' + mail.subject,
      '※試しの送信です。本来の送り先：' + (row[LC['送り先']] || '（なし）') + '（' + row[LC['送り先の根拠']] + '）\n\n' + mail.body,
      mail.options);
    logHistory_('LCRを試しに送りました（' + row[LC['呼出符号']] + ' の分を ' + me + ' へ）');
    ui.alert(row[LC['呼出符号']] + ' 局のLCRを、試しに ' + me + ' へ送りました。受信したメールで見え方を確かめてください。\n' +
      '（「LCR送信」シートの状態は変わりません）' + (ctx.replyTo ? '' : '\n\n' + MAIL_NO_REPLY_TO_NOTE));
  } finally { lock.releaseLock(); }
}

function menuLcrMailNow() {
  const r = runLcrMail_();
  SpreadsheetApp.getUi().alert(lcrMailResultText_(r));
}

function menuLcrMailStart() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('LCRの自動送信を始める'); } catch (e) { ui.alert(e.message); return; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
  const me = Session.getEffectiveUser().getEmail();
  const ok = ui.alert('LCRの自動送信', 'このアカウント（' + me + '）から、「LCR送信」シートの「未送信」の局へLCRを送ります。\n' +
    '今すぐ1日の上限まで送り、残りは毎日' + LCRMAIL_TRIGGER_HOUR + '時台に送ります。全局送り終えたら自動で止まります。\n\n' +
    (mailReplyTo_() ? '' : MAIL_NO_REPLY_TO_NOTE + '\n\n') +
    '先に「送信リストを作る」で送り先を確かめましたか？始めますか？', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  removeLcrMailTriggers_();
  const r = runLcrMail_();
  if (r.busy || r.error) { ui.alert(lcrMailResultText_(r)); return; }
  if (r.stats.pending > 0) {
    ScriptApp.newTrigger(LCRMAIL_TRIGGER_FUNC).timeBased().everyDays(1).atHour(LCRMAIL_TRIGGER_HOUR).create();
    logHistory_('LCRの自動送信を始めました（毎日' + LCRMAIL_TRIGGER_HOUR + '時台、' + me + '）');
    ui.alert(lcrMailResultText_(r) + '\n\n残りは毎日' + LCRMAIL_TRIGGER_HOUR + '時台に自動で送ります。');
  } else {
    ui.alert(lcrMailResultText_(r) + '\n\n「未送信」の局がないので、自動送信は始めていません。');
  }
}

function menuLcrMailStop() {
  const n = removeLcrMailTriggers_();
  logHistory_('LCRの自動送信を止めました');
  SpreadsheetApp.getUi().alert(n ? 'LCRの自動送信を止めました。' : 'LCRの自動送信は動いていませんでした。');
}

/** 毎日の時間主導トリガーから呼ばれる。全局送り終えたらトリガーを消す */
function lcrMailTrigger() {
  const r = runLcrMail_();
  if (!r.busy && !r.error && r.stats.pending === 0) {
    removeLcrMailTriggers_();
    logHistory_('LCRの送信が終わったので、自動送信を止めました（' + lcrMailStatsText_(r.stats).replace(/\n/g, '、') + '）');
  }
}

function removeLcrMailTriggers_() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === LCRMAIL_TRIGGER_FUNC) { ScriptApp.deleteTrigger(t); n++; }
  });
  return n;
}

// ------------------------------------------------------------------ 送信の本体
/**
 * 「未送信」の局に、1日の上限と時間の許す限り送る。
 * 戻り値: {busy, error, sent, failed, quotaOut, timeOut, stats}
 */
function runLcrMail_() {
  const res = { busy: false, error: '', sent: 0, failed: 0, quotaOut: false, timeOut: false, stats: null, noReplyTo: false };
  const lock = LockService.getScriptLock(); // 受付処理と同じロック（送信の枠を取り合わないように）
  if (!lock.tryLock(10000)) { res.busy = true; return res; }
  const t0 = Date.now();
  try {
    // 毎日の自動送信が、ほかのアカウントで残っていても送らない
  try { requireMailAccount_('LCRを送る'); } catch (e) { res.error = e.message; return res; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
    let data;
    try { data = loadLcrData_(); } catch (e) { res.error = e.message; return res; }
    const sync = syncLcrMailList_(data);
    const sh = lcrMailSheet_();
    let ctx;
    try { ctx = lcrMailContext_(); } catch (e) { res.error = e.message; return res; }
    res.noReplyTo = !ctx.replyTo;
    for (let i = 0; i < sync.rows.length; i++) {
      const row = sync.rows[i];
      if (row[LC['状態']] !== LCRMAIL_STATUS.PENDING) continue;
      if (Date.now() - t0 > LCRMAIL_TIME_LIMIT_MS) { res.timeOut = true; break; }
      if (MailApp.getRemainingDailyQuota() < 1) { res.quotaOut = true; break; }
      const item = sync.itemByName[row[LC['LCRファイル名']]];
      const now = msToJstSeconds(Date.now()).substring(0, 16);
      try {
        const mail = buildLcrMail_(item, ctx);
        GmailApp.sendEmail(row[LC['送り先']], mail.subject, mail.body, mail.options);
        row[LC['状態']] = LCRMAIL_STATUS.SENT;
        row[LC['送信日時']] = now;
        res.sent++;
      } catch (e) {
        row[LC['状態']] = LCRMAIL_STATUS.FAILED;
        row[LC['送信日時']] = now;
        row[LC['メモ']] = '送信できず：' + (e && e.message ? e.message : e);
        res.failed++;
      }
      // 1局ずつシートに書く（途中で止まっても、送った局を二重に送らないように）
      sh.getRange(i + 2, 1, 1, LCRMAIL_HEADER.length).setNumberFormat('@').setValues([row]);
    }
    res.stats = lcrMailStats_(sync.rows);
    if (res.sent || res.failed) {
      logHistory_('LCRをメールで送りました：' + res.sent + ' 通' + (res.failed ? '（送信できず ' + res.failed + ' 通）' : '') +
        '、残りの未送信 ' + res.stats.pending + ' 局' + (res.noReplyTo ? '（「問い合わせ先」がメールアドレスでないので、返信先なし）' : ''));
    }
    return res;
  } finally {
    lock.releaseLock();
  }
}

/** 文面・コンテスト名・差出人名（送る前に1回だけ読む） */
function lcrMailContext_() {
  ensureLcrTemplates_();
  const title = contestTitle(sendConfig_()); // 規約が空なら分かる言葉で止める（99_gas_guidemail.js）
  const tpl = readReplyTemplates_();
  const links = mailLinkVars_(); // {受付ページのURL} {委員会URL} {レコードのページのURL} など（99_gas_guidemail.js）
  checkMailLinks_('LCRのメールの文面', [tpl['LCRの件名'], tpl['LCRの本文'], tpl['結び']], links);
  return { tpl: tpl, title: title, name: basicValue_(ORGANIZER_LABEL) || title, links: links, replyTo: mailReplyTo_() }; // 返信先（99_gas_guidemail.js）
}

/** 1局分のメール（件名・本文・差出人名・送るときの指定（差出人名・返信先）） */
function buildLcrMail_(item, ctx) {
  const section = String(item.section || ''); // 開催部門名（新潟の「7MHz部門」など。なければ ''。申し送り No.147）
  const vars = Object.assign({ 'コンテスト名': ctx.title, '差出人名': ctx.name, '呼出符号': item.call, '種目': item.category || '', '部門': section,
    'LCR': String(item.text || '').replace(/\r?\n$/, '') }, ctx.links || {});
  // 同じ局に開催部門ごとに届くので、件名で見分けられるように、件名の文面に {部門} がなければ後ろに付ける（本文のLCRの見出しにも出る）
  const subjectTpl = ctx.tpl['LCRの件名'];
  return {
    // 1局が2つ以上の種目に出るコンテストも同じく、件名の文面に {種目} がなければ後ろに「（NCHF）」を付ける（No.212）
    subject: fillTemplate(subjectTpl, vars) + (section && String(subjectTpl).indexOf('{部門}') < 0 ? '（' + section + '）' : '') +
      (item.entry && String(subjectTpl).indexOf('{種目}') < 0 ? '（' + item.entry + '）' : ''),
    body: fillTemplate(ctx.tpl['LCRの本文'], vars) + fillTemplate(ctx.tpl['結び'], vars),
    name: ctx.name,
    options: ctx.replyTo ? { name: ctx.name, replyTo: ctx.replyTo } : { name: ctx.name }
  };
}

// ------------------------------------------------------------------ データと送信リスト
/** LCR/_LCRデータ.json を読む */
function loadLcrData_() {
  const folder = logFolder_();
  const it = folder.getFoldersByName(LCR_FOLDER_NAME);
  const df = it.hasNext() ? it.next().getFilesByName(LCR_DATA_FILE) : null;
  if (!df || !df.hasNext()) throw new Error('先に「3. フォルダのログを審査する」を実行してください。');
  const data = JSON.parse(df.next().getBlob().getDataAsString('UTF-8'));
  if (!data.items || !data.items.length) throw new Error('LCRのデータに局がありません。「3. フォルダのログを審査する」を実行し直してください。');
  if (data.items[0].logFile === undefined) {
    throw new Error('審査結果が前の版のツールで作られています（メールアドレスが入っていません）。\nもう一度「3. フォルダのログを審査する」を実行してから送ってください。');
  }
  data.folder = folder;
  return data;
}

/**
 * 審査結果から送信リストを作り直して「LCR送信」シートに書く。
 * 戻り値: {rows, itemByName, stats}
 */
function syncLcrMailList_(data) {
  const sh = lcrMailSheet_();
  ensureLcrTemplates_();
  const senders = intakeSenderMap_(data.folder);
  const itemByName = {};
  const items = data.items.map(function (x) {
    itemByName[x.name] = x;
    // 開催部門のあるコンテストは、同じ局が開催部門ごとに1行（「種目」の列に開催部門名を添える）
    return { name: x.name, call: x.call, category: (x.category || '') + (x.section ? '（' + x.section + '）' : ''), email: x.email, sender: senders[x.logFile] || '' };
  });
  const n = sh.getLastRow() - 1;
  const old = n > 0 ? sh.getRange(2, 1, n, LCRMAIL_HEADER.length).getDisplayValues() : [];
  const rows = mergeLcrMailRows(items, old);
  if (n > 0) sh.getRange(2, 1, n, Math.max(LCRMAIL_HEADER.length, sh.getLastColumn())).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, LCRMAIL_HEADER.length).setNumberFormat('@').setValues(rows);
  const vr = sh.getMaxRows() - 1;
  if (vr > 0) {
    sh.getRange(2, LC['状態'] + 1, vr, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList([LCRMAIL_STATUS.PENDING, LCRMAIL_STATUS.SKIP, LCRMAIL_STATUS.SENT, LCRMAIL_STATUS.NOADDR, LCRMAIL_STATUS.PAPER, LCRMAIL_STATUS.FAILED], true)
      .setAllowInvalid(false)
      .setHelpText('未送信＝次に送る、送らない＝送らない、送信済み・送り先なし・メールアドレスなし（紙ログ）・送信できず＝ツールが入れる（送り直すときは「未送信」に戻す）').build());
  }
  return { rows: rows, itemByName: itemByName, stats: lcrMailStats_(rows) };
}

/**
 * 採用したログのファイル名 → 受付メールの送信元。
 * 受付処理が「提出ログ」直下に置いたファイルの説明欄（受付:メールID）から、「受付履歴」の送信元をたどる
 */
function intakeSenderMap_(folder) {
  const out = {};
  const sh = intakeSheet_(); // メールのファイルの受付履歴（96_gas_intake.js）
  if (sh.getLastRow() < 2) return out;
  const byKey = {};
  sh.getRange(2, 1, sh.getLastRow() - 1, INTAKE_HEADER.length).getDisplayValues().forEach(function (r) {
    if (r[IC['メールID']]) byKey[r[IC['メールID']]] = r[IC['送信元']];
  });
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const d = String(f.getDescription() || '');
    if (d.indexOf('受付:') === 0 && byKey[d.substring(3)]) out[f.getName()] = byKey[d.substring(3)];
  }
  return out;
}

/** 「LCR送信」シート（メールのファイル） */
function lcrMailSheet_() {
  return bookSheet_(BOOK_MAIL, SHEET_LCRMAIL); // 91_gas_books.js
}

/** 「返信文面」シート（メールのファイル）に、LCRの件名・本文の行がなければ足す */
function ensureLcrTemplates_() {
  const rp = replySheet_(); // 96_gas_intake.js
  const have = rp.getLastRow() > 1 ? rp.getRange(2, 1, rp.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return r[0]; }) : [];
  REPLY_DEFAULTS.forEach(function (row) { if (have.indexOf(row[0]) < 0) rp.appendRow(row); });
}

function lcrMailStats_(rows) {
  const st = { total: rows.length, sent: 0, pending: 0, skip: 0, noaddr: 0, paper: 0, failed: 0 };
  rows.forEach(function (r) {
    const s = String(r[LC['状態']]);
    if (s.indexOf(LCRMAIL_STATUS.SENT) === 0) st.sent++;
    else if (s === LCRMAIL_STATUS.PENDING) st.pending++;
    else if (s === LCRMAIL_STATUS.SKIP) st.skip++;
    else if (s === LCRMAIL_STATUS.NOADDR) st.noaddr++;
    else if (s === LCRMAIL_STATUS.PAPER) st.paper++;
    else if (s === LCRMAIL_STATUS.FAILED) st.failed++;
  });
  return st;
}

function lcrMailStatsText_(st) {
  return '全 ' + st.total + ' 局：送信済み ' + st.sent + '、未送信 ' + st.pending + '、送らない ' + st.skip +
    '\n送り先なし ' + st.noaddr + '、送信できず ' + st.failed +
    (st.paper ? '\nメールアドレスなし（紙ログ） ' + st.paper + '（メールでは送りません。郵送などで送ってください）' : '');
}

function lcrMailResultText_(r) {
  if (r.busy) return 'ほかの処理（受付・LCR送信）が動いています。少し待ってから、もう一度実行してください。';
  if (r.error) return r.error;
  let s = 'LCRを ' + r.sent + ' 通送りました。' + (r.failed ? '（送信できず ' + r.failed + ' 通。「LCR送信」シートのメモを見てください）' : '');
  if (r.quotaOut) s += '\n今日の送信の上限に達したので、ここで止めました。';
  if (r.timeOut) s += '\n時間内に送りきれなかったので、ここで止めました。';
  return s + '\n\n' + lcrMailStatsText_(r.stats) +
    (r.stats.noaddr ? '\n\n※送り先なしの局は、「送り先の指定」にアドレスを入れると、次の送信で送ります。' : '') +
    (r.noReplyTo && (r.sent || r.stats.pending) ? '\n\n' + MAIL_NO_REPLY_TO_NOTE : '');
}
// ===== 98_gas_public_register.js =====
/**
 * 受付ページへの登録（GAS専用。Web担当）
 *
 * 受付ページ（別のスクリプト。src/public/）は、受付ページ専用のスプレッドシートの「登録」の表を見て、
 * 各年の審査用スプレッドシートを読む。新年度の準備で作った審査用スプレッドシートを、この表に足す。
 * 表のあるスプレッドシートのURLは、テンプレートの「基本設定」の「受付ページのスプレッドシート」に入れておく
 * （受付ページのメニュー「審査用スプレッドシートを登録する」でテンプレートのURLを入れると書かれる）。
 */

const PUBLIC_REGISTRY_LABEL = '受付ページのスプレッドシート'; // シートの整理 段階1で名前を付け替えた（設定担当。申し送り No.75）
const PUBLIC_REGISTRY_SHEET = '登録';
// 受付ページの 60_public_page.js の PUBLIC_REGISTRY_COLUMNS と同じにする
const PUBLIC_REGISTRY_HEADER = ['年', '開催回', 'コンテスト名', '審査用スプレッドシートのURL'];

/**
 * 審査用スプレッドシート ss を、受付ページの「登録」の表に足す（同じ年があれば書き換える）。
 * ss の「基本設定」の「受付ページのスプレッドシート」が空なら、何もしない。
 * 新年度の準備を止めないように、エラーにはしない。結果の文を返す（何もしなければ空）
 */
function registerPublicYear_(ss, year, num) {
  const sh = ss.getSheetByName(SHEET_BASIC);
  const v = sh ? sh.getDataRange().getDisplayValues() : [];
  const basic = {};
  for (let i = 1; i < v.length; i++) basic[String(v[i][0]).trim()] = String(v[i][1]).trim();
  const url = basic[PUBLIC_REGISTRY_LABEL] || '';
  if (!url) return '';
  try {
    const m = /[-\w]{25,}/.exec(url);
    if (!m) throw new Error('「基本設定」の「' + PUBLIC_REGISTRY_LABEL + '」のURLが読み取れません');
    const reg = SpreadsheetApp.openById(m[0]);
    let rs = reg.getSheetByName(PUBLIC_REGISTRY_SHEET);
    if (!rs) {
      rs = reg.insertSheet(PUBLIC_REGISTRY_SHEET);
      rs.getRange(1, 1, 1, PUBLIC_REGISTRY_HEADER.length).setValues([PUBLIC_REGISTRY_HEADER]).setFontWeight('bold');
      rs.setFrozenRows(1);
    }
    const row = [String(year), String(num || basic['開催回'] || '').replace(/^第|回$/g, ''), basic['コンテスト名'] || '', ss.getUrl()];
    const rv = rs.getDataRange().getDisplayValues();
    let at = rs.getLastRow() + 1;
    for (let i = rv.length - 1; i >= 1; i--) if (String(rv[i][0]).trim() === row[0]) { at = i + 1; break; }
    rs.getRange(at, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    return '受付ページの「登録」に ' + year + ' 年を登録しました';
  } catch (err) {
    return '受付ページの「登録」に登録できませんでした（受付ページのメニューから登録してください）：' + (err && err.message || err);
  }
}
// ===== 99_gas_guidemail.js =====
/**
 * 前年の参加者への案内メール（GAS専用。メール送信担当）
 *
 * 新しい年のコンテストの数週間前に、前の年の参加者（受付履歴で採用のログがあり、メールアドレスが分かっている局）へ、
 * 案内のメールを1通ずつ送る。委員がメニューから送る（自動の時刻指定はしない）。全体の決まりは docs/指示書_案内メール.md
 *
 *   一覧を作る        : 「基本設定」の「前年の審査用スプレッドシート」の受付履歴から「案内メール」シートを作る。
 *                       もう一覧があるときは、送信済み・「送る／送らない」の選びを消さずに、足りない局だけ足す
 *   試しに自分に送る  : 1局目の中身で、実行している人のアドレスに1通だけ送る（状態は変えない）
 *   送る              : 「送る」で未送信の局に送る。1日の上限を超える分は残し、次に押すと続きから送る
 *
 * シート：「案内メール」はメールのファイル（91_gas_books.js の BOOK_MAIL）。前の年の受付履歴・案内メールも、前の年のメールのファイルから読む
 * 文面：「返信文面」シート（メールのファイル）の「案内メールの件名」「案内メールの本文」「結び」。差出人名は「基本設定」の「主催者」
 * 案内不要の連絡先は「問い合わせ先」（受付用のアドレスに返信されると、受付の処理が「受付不可」と自動で返信してしまうため）。
 * 「問い合わせ先」がメールアドレスなら、メールの返信先（Reply-To）にもする
 */

const SHEET_GUIDE = '案内メール';
const GUIDE_PREV_LABEL = '前年の審査用スプレッドシート';
const GUIDE_PUBLIC_URL_LABEL = '受付ページのURL'; // シートの整理 段階1で名前を付け替えた（設定担当。申し送り No.75）
const GUIDE_RESULT_URL_LABEL = '結果のページのURL'; // Web担当の RESULT_PAGE_URL_LABEL（60_public_page.js）と同じ名前。値は Web担当が書き込む（申し送り No.56・No.57）
const GUIDE_CONTACT_LABEL = '問い合わせ先';
const GUIDE_TIME_LIMIT_MS = 4.5 * 60 * 1000; // 6分の制限より前に切り上げる

const GUIDE_RECORD_URL_LABEL = 'レコードのページのURL'; // 値は Web担当が書き込む（シートの整理の追記2）

/**
 * LCR・案内メール・参加証のメールと参加証の見本に差し込める、「基本設定」のURLなど（差し込み口の名前 → 行の名前）。
 * {公開ページのURL} は {受付ページのURL} の前の名前（委員が書き換えた文面に残っていても動くように）。
 * 「基本設定」の行は「1. 初期設定」が作る（91_gas_books.js の BASIC_ROWS）。値は Web担当のメニューなどで入る
 */
const MAIL_LINK_LABELS = {
  '受付ページのURL': GUIDE_PUBLIC_URL_LABEL, '公開ページのURL': GUIDE_PUBLIC_URL_LABEL, '結果のページのURL': GUIDE_RESULT_URL_LABEL,
  'レコードのページのURL': GUIDE_RECORD_URL_LABEL, '委員会URL': COMMITTEE_URL_LABEL, '問い合わせ先': GUIDE_CONTACT_LABEL
};

/** 差し込み口の名前 → 「基本設定」の値 */
function mailLinkVars_() {
  const v = {};
  Object.keys(MAIL_LINK_LABELS).forEach(function (k) { v[k] = basicValue_(MAIL_LINK_LABELS[k]); });
  return v;
}

/**
 * LCR・案内メール・参加証で使う規約の設定（loadConfig_）。規約がまだ入っていない（「1. 初期設定」したばかりの空のテンプレート）なら、
 * 規約の直す所の一覧の代わりに、分かる言葉のエラーにする（審査・受付と同じ文。settingsTablesEmpty・SETTINGS_EMPTY_MESSAGE は 11_settings.js。申し送り No.181）
 */
function sendConfig_() {
  try {
    return loadConfig_();
  } catch (e) {
    let empty = false;
    try { empty = settingsTablesEmpty(readSettingsTables_(settingsSpreadsheet_())); } catch (e2) { /* 規約のファイルが開けないときは、もとのエラーを出す */ }
    if (!empty) throw e;
    throw new Error(SETTINGS_EMPTY_MESSAGE + '（「規約をテキストから読み込む」は管理用アカウントで実行します）');
  }
}

/**
 * LCR・案内メール・参加証のメールの返信先：「基本設定」の「問い合わせ先」がメールアドレスなら、そのアドレス。
 * メールアドレスでない・空なら ''（返信先を付けない。返信は送ったアカウント＝受付用の Gmail に届く）。申し送り No.177
 */
function mailReplyTo_() {
  return pickEmail(basicValue_(GUIDE_CONTACT_LABEL));
}

// 返信先を付けられないときに、送る前・送ったあとの画面に出す注意（返信が受付用の Gmail に届き、受付の処理が自動で返信してしまうため）
const MAIL_NO_REPLY_TO_NOTE = '※「基本設定」の「問い合わせ先」がメールアドレスでないので、返信先を付けられません。返信は受付用の Gmail に届きます。' +
  '受付の自動実行を止めてから送ってください（「メールでの受付」→「受付の自動実行を止める」）。';

/**
 * 文面で使っている URL などの差し込み口の値が空なら、送る前にエラーで止める（どの行に入れるかを知らせる）。
 *   what : 「LCRのメール」など。texts : 文面の並び。vars : 差し込みの値（MAIL_LINK_LABELS の名前だけを見る）
 */
function checkMailLinks_(what, texts, vars) {
  const links = {};
  Object.keys(MAIL_LINK_LABELS).forEach(function (k) { links[k] = vars[k]; });
  const empty = emptyTemplateVars(texts, links);
  if (empty.length) {
    throw new Error(what + 'で使っている次の値が空なので、止めました：' + empty.map(function (k) { return '{' + k + '}'; }).join(' ') + '\n' +
      empty.map(guideVarSource_).join('、') + 'に入れてください（文面から外すときは、メールのファイルの「返信文面」シートで直します）。');
  }
}

// 「返信文面」に足す行（委員が書き換えられる）
const GUIDE_TEMPLATE_ROWS = [
  ['案内メールの件名', '【{コンテスト名}】開催のご案内', '前年の参加者への案内メールの件名'],
  // 初めの本文は、ユーザーの文例（シートの整理の追記。2026-10-22）
  ['案内メールの本文', '{呼出符号} 局\n\n昨年はご参加いただき、ありがとうございました。\n今年も{コンテスト名}を、次のとおり開催します。\n\n' +
    '開催日時：{開催期間}\nログの締切：{受付締切}\n\n' +
    '{ログの出し方}\n{受付ページのURL}\n\n' +
    '皆様のご参加をお待ちしています。\n\n規約等は委員会公式ホームページまで\n{委員会URL}\n',
    '前年の参加者への案内メールの本文。最後に「結び」が付く。差し込めるのは {呼出符号} {コンテスト名} {開催回} {開催期間} {受付締切} {ログの出し方} {受付ページのURL} {結果のページのURL} {レコードのページのURL} {委員会URL} {問い合わせ先} {差出人名}'],
  // {ログの出し方}（No.349）：ふつうは1つ目、「審査の形」が「電文」のコンテスト（JA0-OSO。受付ページだけで受け付ける）は2つ目の文
  ['案内メールのログの出し方', 'ログは、電子ログ（JARL形式）をメールで送るか、次の受付ページのフォームで入力・アップロードして提出してください。',
    '案内メールの本文の {ログの出し方} に入る文'],
  ['案内メールのログの出し方（受付ページだけ）', 'ログは、次の受付ページのフォームから提出してください（1交信ずつ入れるか、指定の Excel のファイルを添付してください）。Word・PDF のファイルや、メールでの提出は受け付けません。',
    '「審査の形」が「電文」のコンテスト（JA0-OSO）で、案内メールの本文の {ログの出し方} に入る文']
];

// ------------------------------------------------------------------ メニューから
function menuGuideList() {
  const ui = SpreadsheetApp.getUi();
  // 「案内メール」シートはメールのファイル（共有者は見るだけ）なので、一覧を作るのも管理用アカウントだけ（シートの整理 G）
  try { requireMailAccount_('案内メールの一覧を作る'); } catch (e) { ui.alert(e.message); return; }
  const lock = LockService.getScriptLock(); // 受付・LCR送信と同じロック（送信の枠を取り合わないように）
  if (!lock.tryLock(10000)) { ui.alert('ほかの処理（受付・メール送信）が動いています。少し待ってから、もう一度実行してください。'); return; }
  try {
    setupGuide_();
    let prev, prevMail;
    try { prev = openPrevSpreadsheet_(); prevMail = openPrevMailBook_(prev); } catch (e) { ui.alert(e.message); return; }
    const stations = guideStationsFromIntake(readPrevIntake_(prevMail));
    const prevSkip = readGuideRows_(prevMail.getSheetByName(SHEET_GUIDE))
      .filter(function (r) { return String(r[GC['送る／送らない']]).trim() === GUIDE_SKIP; })
      .map(function (r) { return guideStationKey(r[GC['呼出符号']]); });
    const sh = guideSheet_();
    const m = mergeGuideRows(stations, readGuideRows_(sh), prevSkip);
    writeGuideRows_(sh, m.rows);
    logHistory_('案内メールの一覧を作りました（' + prev.getName() + ' から。足した局 ' + m.added + '）');
    ui.alert('メールのファイルの「' + SHEET_GUIDE + '」シートに一覧を作りました（' + prev.getName() + ' の受付履歴から。足した局 ' + m.added + '）。\n' +
      book_(BOOK_MAIL).getUrl() + '\n\n' +
      guideStatsText(guideStats(m.rows)) + '\n\n送り先を確かめてください。送らない局は「送る／送らない」を「送らない」にします。\n' +
      '文面は、メールのファイルの「返信文面」シートの「案内メールの件名」「案内メールの本文」で直せます。');
  } finally { lock.releaseLock(); }
}

function menuGuideTest() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('案内メールを試しに自分に送る'); } catch (e) { ui.alert(e.message); return; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
  const me = Session.getEffectiveUser().getEmail();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { ui.alert('ほかの処理（受付・メール送信）が動いています。少し待ってから、もう一度実行してください。'); return; }
  try {
    setupGuide_();
    const rows = readGuideRows_(guideSheet_());
    const row = rows.filter(isGuideTarget)[0] || rows[0];
    if (!row) { ui.alert('先に「案内メールの一覧を作る」を実行してください。'); return; }
    if (MailApp.getRemainingDailyQuota() < 1) { ui.alert('今日の送信の上限に達しています。明日、もう一度試してください。'); return; }
    let ctx;
    try { ctx = guideMailContext_(); } catch (e) { ui.alert(e.message); return; }
    const mail = buildGuideMail_(row, ctx);
    GmailApp.sendEmail(me, '【試し】' + mail.subject, '※試しの送信です。本来の送り先：' + (row[GC['送り先']] || '（なし）') + '\n\n' + mail.body, mail.options);
    logHistory_('案内メールを試しに送りました（' + row[GC['呼出符号']] + ' の分を ' + me + ' へ）');
    ui.alert(row[GC['呼出符号']] + ' 局あての案内メールを、試しに ' + me + ' へ送りました。受信したメールで見え方を確かめてください。\n' +
      '（「' + SHEET_GUIDE + '」シートの状態は変わりません）');
  } finally { lock.releaseLock(); }
}

function menuGuideSend() {
  const ui = SpreadsheetApp.getUi();
  try { requireMailAccount_('案内メールを送る'); } catch (e) { ui.alert(e.message); return; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
  const me = Session.getEffectiveUser().getEmail();
  const ok = ui.alert('案内メールを送る', 'このアカウント（' + me + '）から、「' + SHEET_GUIDE + '」シートの「送る」で未送信の局へ、案内メールを1通ずつ送ります。\n' +
    '1日の上限を超える分は残ります。そのときは、明日もう一度このメニューを押すと続きから送ります。\n\n' +
    '先に「試しに自分に送る」で文面を確かめましたか？送りますか？', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  ui.alert(guideResultText_(runGuideMail_()));
}

// ------------------------------------------------------------------ 送信の本体
/**
 * 「送る」で未送信の局に、1日の上限と時間の許す限り送る。
 * 戻り値: {busy, error, sent, failed, quotaOut, timeOut, stats}
 */
function runGuideMail_() {
  const res = { busy: false, error: '', sent: 0, failed: 0, quotaOut: false, timeOut: false, stats: null };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { res.busy = true; return res; }
  const t0 = Date.now();
  try {
  try { requireMailAccount_('案内メールを送る'); } catch (e) { res.error = e.message; return res; } // メールを扱うアカウントでなければ止める（96_gas_intake.js。申し送り No.65）
    setupGuide_();
    const sh = guideSheet_();
    const rows = readGuideRows_(sh);
    if (!rows.length) { res.error = '先に「案内メールの一覧を作る」を実行してください。'; return res; }
    let ctx;
    try { ctx = guideMailContext_(); } catch (e) { res.error = e.message; return res; }
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!isGuideTarget(row)) continue;
      if (Date.now() - t0 > GUIDE_TIME_LIMIT_MS) { res.timeOut = true; break; }
      if (MailApp.getRemainingDailyQuota() < 1) { res.quotaOut = true; break; }
      try {
        const mail = buildGuideMail_(row, ctx);
        GmailApp.sendEmail(pickEmail(row[GC['送り先']]), mail.subject, mail.body, mail.options);
        row[GC['状態']] = GUIDE_STATUS.SENT + ' ' + msToJstSeconds(Date.now()).substring(0, 16);
        res.sent++;
      } catch (e) {
        row[GC['状態']] = GUIDE_STATUS.FAILED + '：' + (e && e.message ? e.message : e);
        res.failed++;
      }
      // 1局ずつシートに書く（途中で止まっても、送った局に二重に送らないように）
      sh.getRange(i + 2, GC['状態'] + 1).setNumberFormat('@').setValue(row[GC['状態']]);
    }
    res.stats = guideStats(rows);
    if (res.sent || res.failed) {
      logHistory_('案内メールを送りました：' + res.sent + ' 通' + (res.failed ? '（送信できず ' + res.failed + ' 通）' : '') +
        '、残りの未送信 ' + res.stats.pending + ' 局');
    }
    return res;
  } finally {
    lock.releaseLock();
  }
}

/** 文面と差し込みの値（送る前に1回だけ読む）。文面で使っている値が空なら、送る前に止める */
function guideMailContext_() {
  const cfg = sendConfig_();
  const tpl = readReplyTemplates_();
  GUIDE_TEMPLATE_ROWS.forEach(function (r) { if (!tpl[r[0]]) tpl[r[0]] = r[1]; });
  const title = contestTitle(cfg);
  const dl = intakeDeadlineText_(basicValue_('受付締切')); // 96_gas_intake.js
  const vars = {
    'コンテスト名': title,
    '開催回': String(basicValue_('開催回')).replace(/^第|回$/g, ''),
    // 開催部門のあるコンテストは「7MHz部門 2026/5/17 13:00～2026/5/17 16:00（時報まで）、ハイバンド部門 …」（30_lcr.js の lcrPeriodText）
    // 開催期間が空（「基本設定」の「開催期間1」が空）なら空にする（文面で使っていれば、送る前に止まる）
    '開催期間': !(cfg.periods || []).length ? '' : ((cfg.sections || []).length ? cfg.sections.map(function (x) { return x.name + ' ' + lcrPeriodText(x.periods, cfg.endExclusive); }).join('、')
      : lcrPeriodText(cfg.periods, cfg.endExclusive)) + '（JST）',
    '受付締切': dl ? lcrDate(dl) + '（JST）' : '',
    '差出人名': basicValue_(ORGANIZER_LABEL) || title,
    // 電文の形（JA0-OSO）は受付ページだけで受け付ける（Word・PDF・メールは受け付けない。No.349）
    'ログの出し方': tpl[cfg.judgeType === 'message' ? '案内メールのログの出し方（受付ページだけ）' : '案内メールのログの出し方']
  };
  Object.assign(vars, mailLinkVars_()); // {受付ページのURL} {委員会URL} など
  const empty = emptyTemplateVars([tpl['案内メールの件名'], tpl['案内メールの本文'], tpl['結び']], vars);
  if (empty.length) {
    throw new Error('案内メールの文面で使っている次の値が空なので、送りませんでした：' + empty.map(function (k) { return '{' + k + '}'; }).join(' ') + '\n' +
      empty.map(guideVarSource_).join('、') + 'に入れてください（文面から外すときは、メールのファイルの「返信文面」シートで直します）。');
  }
  return { tpl: tpl, vars: vars, name: vars['差出人名'], replyTo: mailReplyTo_() };
}

/** 差し込みの値をどこに入れるか（エラーの案内に使う） */
function guideVarSource_(k) {
  if (k === '開催期間') return '「基本設定」の「開催期間1」';
  return '「基本設定」の「' + (MAIL_LINK_LABELS[k] || k) + '」';
}

/** 1局分のメール（件名・本文・送るときの指定（差出人名・返信先）） */
function buildGuideMail_(row, ctx) {
  const vars = Object.assign({ '呼出符号': row[GC['呼出符号']] }, ctx.vars);
  const options = { name: ctx.name };
  if (ctx.replyTo) options.replyTo = ctx.replyTo;
  return {
    subject: fillTemplate(ctx.tpl['案内メールの件名'], vars),
    body: fillTemplate(ctx.tpl['案内メールの本文'], vars) + fillTemplate(ctx.tpl['結び'], vars),
    options: options
  };
}

// ------------------------------------------------------------------ シート
/** 「返信文面」（メールのファイル）に案内メールの行がなければ足す（案内メールのメニューを使うたびに呼ぶ）。「基本設定」の行は「1. 初期設定」が作る */
function setupGuide_() {
  const rp = replySheet_(); // 96_gas_intake.js
  const have = rp.getLastRow() > 1 ? rp.getRange(2, 1, rp.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return r[0]; }) : [];
  GUIDE_TEMPLATE_ROWS.forEach(function (row) { if (have.indexOf(row[0]) < 0) rp.appendRow(row); });
}

/** 「案内メール」シート（メールのファイル） */
function guideSheet_() {
  return bookSheet_(BOOK_MAIL, SHEET_GUIDE); // 91_gas_books.js
}

/** 「基本設定」の「前年の審査用スプレッドシート」を開く */
function openPrevSpreadsheet_() {
  const url = basicValue_(GUIDE_PREV_LABEL);
  const m = /[-\w]{25,}/.exec(url);
  if (!m) throw new Error('「基本設定」の「' + GUIDE_PREV_LABEL + '」に、前の年の審査用スプレッドシートのURLを入れてください。');
  try { return SpreadsheetApp.openById(m[0]); } catch (e) {
    throw new Error('前の年の審査用スプレッドシートを開けません。「基本設定」の「' + GUIDE_PREV_LABEL + '」のURLと、ファイルを見る権限を確かめてください：' + url);
  }
}

/** 前の年の審査のファイルから、前の年のメールのファイル（受付履歴・案内メール）を開く */
function openPrevMailBook_(prev) {
  try { return bookFor_(prev, BOOK_MAIL); } catch (e) {
    throw new Error('前の年のメールのファイルを開けません（' + prev.getName() + '）。' + e.message);
  }
}

/** 前の年の「受付履歴」（前の年のメールのファイル）を読む。列は見出しの名前で探す */
function readPrevIntake_(prevMail) {
  const sh = prevMail.getSheetByName(SHEET_INTAKE);
  if (!sh || sh.getLastRow() < 2) throw new Error('前の年のメールのファイル（' + prevMail.getName() + '）に「' + SHEET_INTAKE + '」がないか、空です。');
  const v = sh.getDataRange().getDisplayValues();
  const h = v[0].map(function (x) { return String(x).trim(); });
  const col = { call: h.indexOf('呼出符号'), sender: h.indexOf('送信元'), adopted: h.indexOf('採用') };
  if (col.call < 0 || col.sender < 0 || col.adopted < 0) {
    throw new Error('前の年の「' + SHEET_INTAKE + '」に「呼出符号」「送信元」「採用」の列が見つかりません（' + prevMail.getName() + '）。');
  }
  return v.slice(1).map(function (r) {
    return { call: r[col.call], sender: r[col.sender], adopted: String(r[col.adopted]).trim() === '◯' };
  });
}

/** 「案内メール」シートの行（見出しを除く。表示どおりの文字列）。シートがなければ [] */
function readGuideRows_(sh) {
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, GUIDE_HEADER.length).getDisplayValues()
    .filter(function (r) { return String(r[GC['呼出符号']]).trim(); });
}

function writeGuideRows_(sh, rows) {
  const n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, 1, n, GUIDE_HEADER.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, GUIDE_HEADER.length).setNumberFormat('@').setValues(rows);
  const vr = sh.getMaxRows() - 1;
  if (vr > 0) {
    sh.getRange(2, GC['送る／送らない'] + 1, vr, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList([GUIDE_SEND, GUIDE_SKIP], true).setAllowInvalid(false)
      .setHelpText('送る＝案内メールを送る、送らない＝送らない（次の年も初めから「送らない」になる）').build());
  }
}

function guideResultText_(r) {
  if (r.busy) return 'ほかの処理（受付・メール送信）が動いています。少し待ってから、もう一度実行してください。';
  if (r.error) return r.error;
  let s = '案内メールを ' + r.sent + ' 通送りました。' + (r.failed ? '（送信できず ' + r.failed + ' 通。「' + SHEET_GUIDE + '」シートの状態を見てください）' : '');
  if (r.quotaOut) s += '\n今日の送信の上限に達したので、ここで止めました。明日、もう一度「案内メールを送る」を押すと続きから送ります。';
  if (r.timeOut) s += '\n時間内に送りきれなかったので、ここで止めました。もう一度「案内メールを送る」を押すと続きから送ります。';
  return s + '\n\n' + guideStatsText(r.stats) + (r.stats.pending ? '\n残り ' + r.stats.pending + ' 局です。' : '');
}
