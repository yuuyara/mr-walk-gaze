/* 歩きMR 視線実験 — 実験サイト本体
 * URLパラメータ（テスト用）:
 *   ?sim=1    カメラを使わず疑似視線で最後まで通す
 *   ?fast=1   表示時間を短くする
 */
const C = window.CONFIG;
const Q = new URLSearchParams(location.search);
const SIM = Q.get("sim") === "1";
const FAST = Q.get("fast") === "1";
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function show(id) { document.querySelectorAll(".screen").forEach(s => s.classList.remove("on")); if (id) $(id).classList.add("on"); window.scrollTo(0, 0); }
const until = (el, ev = "click") => new Promise(r => el.addEventListener(ev, r, { once: true }));

// ---------- 記録するデータ ----------
const R = {
  participant_id: "P" + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6),
  started_at: new Date().toISOString(), sim: SIM, version: "2026-12-v4",
  env: { ua: navigator.userAgent, screen: [screen.width, screen.height], dpr: devicePixelRatio },
  env_check: null, pre: null, post: null, calibrations: [], midchecks: [], trials: [], events: [], face_log: [], face_at_start: null, pauses: [],
};
const log = (type, extra = {}) => R.events.push({ type, t: Math.round(performance.now()), ...extra });

// ---------- 視線の取得 ----------
let rec = null, simTarget = null;
function onGaze(x, y) { if (rec && x != null) rec.push([x, y, performance.now()]); }
async function startGaze() {
  if (SIM) {   // 疑似視線: 目標の周りにノイズを足した点
    setInterval(() => { if (rec && simTarget) onGaze(simTarget[0] + (Math.random() - .5) * 120, simTarget[1] + (Math.random() - .5) * 120); }, 33);
    return;
  }
  webgazer.params.faceMeshSolutionPath = "https://cdn.jsdelivr.net/npm/webgazer@3.5.3/dist/mediapipe/face_mesh";
  webgazer.params.saveDataAcrossSessions = false;
  webgazer.params.videoViewerWidth = 480;          // 映像を大きく
  webgazer.params.videoViewerHeight = 360;
  webgazer.params.faceFeedbackBoxRatio = 0.85;     // 顔を合わせる枠を大きく（近づいてもらうため）
  webgazer.setGazeListener(d => { if (d) onGaze(d.x, d.y); });
  await webgazer.begin();
  // WebGazer標準の枠（顔が少しでも入れば緑）は使わず、顔の大きさと位置を自分で判定する
  webgazer.showVideoPreview(true).showFaceOverlay(true).showFaceFeedbackBox(false).showPredictionPoints(false).applyKalmanFilter(true);
  startFaceMonitor();
}
function hideVideo() { if (!SIM) webgazer.showVideoPreview(false).showFaceOverlay(false).showFaceFeedbackBox(false); }

// ---------- 顔の距離・位置の判定 ----------
// 顔の特徴点の範囲から「映像の幅に対する顔の幅」と「顔の中心」を求める
let face = { status: "none", w: 0, cx: .5, cy: .5 };
function measureFace() {
  if (SIM) return { status: "ok", w: C.FACE_MIN_WIDTH, cx: .5, cy: .5 };
  const v = document.getElementById("webgazerVideoFeed");
  let pos = null;
  try { pos = webgazer.getTracker().getPositions(); } catch (e) {}
  if (!pos || !pos.length || !v || !v.videoWidth) return { status: "none", w: 0, cx: .5, cy: .5 };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pos) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = (x1 - x0) / v.videoWidth, cx = (x0 + x1) / 2 / v.videoWidth, cy = (y0 + y1) / 2 / v.videoHeight;
  let status = "ok";
  if (w < C.FACE_MIN_WIDTH) status = "far";
  else if (Math.abs(cx - .5) > .15 || Math.abs(cy - .5) > .2) status = "off";
  return { status, w: +w.toFixed(3), cx: +cx.toFixed(3), cy: +cy.toFixed(3) };
}
const FACE_TEXT = {
  none: "顔が見つかりません。カメラの正面に顔を向けてください",
  far: "もっと画面に顔を近づけてください",
  off: "顔を枠の中央に合わせてください",
  ok: "OK：この距離と位置を保ってください",
};
function startFaceMonitor() {
  const box = document.createElement("div"); box.id = "faceGuide";
  const host = () => document.getElementById("webgazerVideoContainer");
  let lastLog = 0, badSince = null;
  setInterval(() => {
    face = measureFace();
    const h = host();
    if (h && box.parentNode !== h) h.appendChild(box);
    box.className = face.status === "ok" ? "ok" : "ng";
    const size = face.status === "none" ? "" : `（顔の大きさ ${Math.round(face.w * 100)}% ／ 目安 ${Math.round(C.FACE_MIN_WIDTH * 100)}%以上）`;
    document.querySelectorAll(".faceMsg").forEach(el => { el.textContent = FACE_TEXT[face.status] + size; el.className = "faceMsg " + (face.status === "ok" ? "ok" : "ng"); });
    // 顔が1秒以上「OKでない」状態が続いたときだけ、キャリブレーション中に映像と注意を出す
    if (face.status === "ok") { badSince = null; document.body.classList.remove("face-bad"); }
    else { badSince ??= performance.now(); if (performance.now() - badSince > 1000) document.body.classList.add("face-bad"); }
    const now = performance.now();   // 1秒ごとに顔の大きさと位置を記録（解析で、途中で離れた・動いた人を見つけるため）
    if (now - lastLog > 1000 && R.face_log.length < 3000) { R.face_log.push([Math.round(now), face.w, face.cx, face.cy]); lastLog = now; }
  }, 200);
}
// 「OK」が1秒続いたら進めるようにする。20秒たっても近づけない人は、そのまま進めるようにする
async function waitFaceOk(btn, recordStart = true) {
  const label = btn.textContent; btn.disabled = true;
  const t0 = performance.now(); let okSince = null;
  while (true) {
    if (face.status === "ok") { okSince ??= performance.now(); if (performance.now() - okSince > 1000) { btn.disabled = false; btn.textContent = label; } }
    else { okSince = null; btn.disabled = true; }
    if (btn.disabled && performance.now() - t0 > 20000) { btn.disabled = false; btn.textContent = "近づけない場合：この距離で始める"; }
    const clicked = await Promise.race([until(btn).then(() => true), sleep(200).then(() => false)]);
    if (clicked && !btn.disabled) break;
  }
  if (recordStart) R.face_at_start = { ...face, forced: face.status !== "ok" };
  return face.status !== "ok";   // true = 顔がOKでないまま進んだ
}

// ---------- ステージ ----------
const stage = $("#stage"), msg = $("#stageMsg");
function stageOn(calib) { show(null); stage.classList.add("on"); stage.classList.toggle("calib", !!calib); msg.textContent = ""; }
function stageOff() { stage.classList.remove("on"); }
function makeDot(px, py) {
  const d = document.createElement("div"); d.className = "dot";
  d.style.left = px + "%"; d.style.top = py + "%"; stage.appendChild(d); return d;
}

// キャリブレーション: 9点を1回ずつ（順番はランダム）× 5周。1点ずつ表示する
// キャリブレーション中だけ、カメラ映像と顔の枠を小さく表示する（点と重ならない位置）
function showCompactVideo(on) {
  document.body.classList.toggle("calib-cam", on);
  if (SIM) return;
  if (on) {
    // WebGazer は一度 showVideoPreview(false) すると内部の showVideo 設定まで false になり、
    // showVideoPreview(true) だけでは映像が戻らない。映像そのものを明示的に表示し直す
    webgazer.params.showVideo = true;
    webgazer.showVideo(true).showVideoPreview(true).showFaceOverlay(true).showFaceFeedbackBox(false);
  } else hideVideo();
}

async function calibrate(rounds = C.CALIB_ROUNDS) {
  stageOn(true); showCompactVideo(true);
  const pts = []; for (const y of [10, 50, 90]) for (const x of [10, 50, 90]) pts.push([x, y]);
  const t0 = performance.now();
  for (let round = 1; round <= rounds; round++) {
    for (const [i, [px, py]] of shuffle([...pts]).entries()) {
      msg.innerHTML = `赤い点の<b>中心を見ながら</b>クリックしてください<br>${round} / ${rounds} 周目（${i + 1} / 9）`;
      const d = makeDot(px, py); simTarget = [innerWidth * px / 100, innerHeight * py / 100];
      await until(d); d.remove(); await sleep(150);
    }
  }
  msg.textContent = ""; showCompactVideo(false);
  return Math.round(performance.now() - t0);
}

// 精度確認: 点を見つめてもらい、推定位置とのずれ（中央値）を測る
async function validate(points, header = "") {
  // 説明 →「始める」ボタン → 3・2・1 のカウントダウン → 点を表示
  stageOn(true);
  const errs = [];
  msg.style.pointerEvents = "auto";
  msg.innerHTML = `${header}<p class="big" style="margin:0 0 8px">視線の確認をします</p>`
    + `これから赤い点が ${points.length} か所に順番に出ます。<br><b>クリックはせずに</b>、点の中心をじっと見つめてください。`
    + `<br><br><button class="primary" id="btnValid">始める</button>`;
  await until($("#btnValid"));
  msg.style.pointerEvents = "none"; stage.classList.remove("calib");   // ここからはカーソルを隠す
  for (const n of [3, 2, 1]) { msg.innerHTML = `<span class="count">${n}</span>`; await sleep(FAST ? 150 : 1000); }
  msg.textContent = "";
  for (const [px, py] of points) {
    const d = makeDot(px, py); d.style.pointerEvents = "none";
    const tx = innerWidth * px / 100, ty = innerHeight * py / 100; simTarget = [tx, ty];
    await sleep(700); rec = []; await sleep(1500);
    rec.forEach(([x, y]) => errs.push(Math.hypot(x - tx, y - ty))); rec = null; d.remove();
  }
  errs.sort((a, b) => a - b);
  const med = errs.length ? errs[Math.floor(errs.length / 2)] : Infinity;
  const side = imageSide();
  return { median_px: Math.round(med), ratio: +(med / side).toFixed(3), n: errs.length, screen: [innerWidth, innerHeight] };
}
const MID3 = [[50, 50], [25, 25], [75, 75]];
const RECALIB_ROUNDS = 2;   // 途中のやり直しは短く
const VALID5 = [[50, 50], [20, 20], [80, 20], [20, 80], [80, 80]];

// ---------- 刺激と条件の割り当て ----------
// stimuli.json: { conds:[UI条件], scenes:[{ id, hazard_boxes, variants:{ "1|none":{img,ui_boxes}, "0|none":…, … } }] }
//   "1|…" = ハザードあり版、"0|…" = ハザードなし版
let STIM = null;
async function loadStimuli() {
  const res = await fetch(C.STIMULI, { cache: "no-store" });
  if (!res.ok) throw new Error(`刺激ファイル（${C.STIMULI}）が見つかりません。site/stimuli/ の直下に stimuli.json があるか確認してください`);
  STIM = await res.json();
  if (C.CONDS) {   // 設定で選んだ条件だけを使う
    const miss = C.CONDS.filter(c => !STIM.conds.includes(c));
    if (miss.length) throw new Error("stimuli.json にない条件: " + miss.join(", "));
    STIM.conds = C.CONDS;
  }
  R.conds = STIM.conds;
}
// 方法C: 1人が見る風景は各1回。どの風景に「ハザード有無 × UI」のどの組み合わせを当てるかは人ごとにランダム。
// ただし1人の中で、各組み合わせがちょうど同じ回数になるようにする（風景数が組み合わせ数の倍数のとき完全に均等）
function buildTrials() {
  const cells = [];
  for (const h of [1, 0]) for (const c of STIM.conds) cells.push([h, c]);
  const scenes = shuffle([...STIM.scenes]);
  const reps = Math.floor(scenes.length / cells.length);
  let pool = []; for (let k = 0; k < reps; k++) pool.push(...cells);
  pool.push(...shuffle([...cells]).slice(0, scenes.length - pool.length));   // 端数はランダム
  pool = shuffle(pool);
  return scenes.map((s, i) => {
    const [h, cond] = pool[i], v = s.variants[`${h}|${cond}`];
    return { scene: s.id, hazard: !!h, hazard_boxes: h ? (s.hazard_boxes || []) : [], cond, img: v.img, ui_boxes: v.ui_boxes || [] };
  });
}
function imageSide() { return Math.min(innerWidth, innerHeight) * 0.88; }
function imageRect() { const s = imageSide(); return { left: (innerWidth - s) / 2, top: (innerHeight - s) / 2, width: s, height: s }; }

// 本番中に顔がずれたか（1秒以上「OKでない」状態が続くと body.face-bad が付く）
const faceBad = () => !SIM && document.body.classList.contains("face-bad");
// 待つ間に顔がずれたら false を返して途中で止める
async function watchedSleep(ms) {
  const end = performance.now() + ms;
  while (performance.now() < end) { if (faceBad()) return false; await sleep(Math.min(100, end - performance.now())); }
  return true;
}
// 一時停止：映像と枠を出し、顔が戻って「再開」を押すまで待つ
async function pauseForFace(info) {
  const t0 = performance.now();
  $("#stim").style.display = "none"; $("#fix").style.display = "none";
  stageOn(true); document.body.classList.add("pause-cam"); showCompactVideo(true);
  msg.style.pointerEvents = "auto";
  msg.innerHTML = `<p class="big" style="margin:0 0 8px">顔の位置がずれたため、一時停止しました</p>`
    + `上の映像の枠が<b style="color:#2ecc71">緑</b>になるように、画面に顔を近づけて正面に戻してください。<br>`
    + `<span class="faceMsg"></span><br><br><button class="primary" id="btnResume">再開する（同じ写真からやり直します）</button>`;
  const forced = await waitFaceOk($("#btnResume"), false);
  msg.style.pointerEvents = "none"; msg.textContent = "";
  showCompactVideo(false); document.body.classList.remove("pause-cam");
  R.pauses.push({ ...info, pause_ms: Math.round(performance.now() - t0), forced });
  stageOn(false);
  for (const n of [3, 2, 1]) { msg.innerHTML = `<span class="count">${n}</span>`; await sleep(FAST ? 150 : 700); }
  msg.textContent = "";
}
const MAX_RETRY = 3;   // 同じ写真でやり直す上限（超えたらそのまま記録し、face_issue を付ける）

async function runTrials(list) {
  stageOn(false);
  const img = $("#stim"), fix = $("#fix"), T = FAST ? 800 : C.DISPLAY_MS;
  const checkAt = [];   // 途中の精度確認を等間隔に入れる
  for (let k = 1; k <= C.N_CHECKS; k++) checkAt.push(Math.round(list.length * k / (C.N_CHECKS + 1)));
  const checksDone = new Set();
  R.midchecks = [];
  for (let i = 0, retry = 0; i < list.length; i++) {
    if (checkAt.includes(i) && i > 0 && !checksDone.has(i)) {
      checksDone.add(i);
      img.style.display = "none"; fix.style.display = "none";
      const head = `<p class="big" style="margin:0 0 16px">写真は残り <b>${list.length - i}</b> 枚です</p>`;
      const mc = { before_trial: i, ...(await validate(MID3, head)) };
      // 精度が落ちていたら、その場で短いキャリブレーション（2周）をやり直して、もう一度確認する
      if (mc.ratio > C.MAX_ERR_RATIO) {
        stageOn(false); stage.classList.add("calib");
        msg.style.pointerEvents = "auto";
        msg.innerHTML = `<p class="big" style="margin:0 0 8px">視線の位置が少しずれてきました</p>`
          + `画面との距離と顔の位置を確かめてから、短い位置合わせ（約1分）をします。<br><br><button class="primary" id="btnRecal">位置合わせを始める</button>`;
        await until($("#btnRecal")); msg.style.pointerEvents = "none";
        const ms = await calibrate(RECALIB_ROUNDS);
        mc.recalib = { ...(await validate(MID3)), calib_ms: ms, rounds: RECALIB_ROUNDS };
      }
      R.midchecks.push(mc);
      stageOn(false);
    }
    const t = list[i];
    if (faceBad() && retry < MAX_RETRY) { await pauseForFace({ before_trial: i, scene: t.scene, phase: "before" }); }
    const r = imageRect();
    // 「＋」の位置を画像中央から少しずらす（毎回中央から見始めるのを防ぐ）
    const fu = .5 + (Math.random() * 2 - 1) * C.FIX_JITTER, fv = .5 + (Math.random() * 2 - 1) * C.FIX_JITTER;
    Object.assign(fix.style, { left: (r.left + r.width * fu) + "px", top: (r.top + r.height * fv) + "px" });
    img.style.display = "none"; fix.style.display = "block"; simTarget = [r.left + r.width * fu, r.top + r.height * fv];
    t.fix = [+fu.toFixed(3), +fv.toFixed(3)];
    img.src = t.img;
    const tf = performance.now(); await img.decode().catch(() => {});
    let ok = await watchedSleep(Math.max(0, (FAST ? 300 : C.FIXATION_MS) - (performance.now() - tf)));
    let samples = [], t0 = performance.now();
    if (ok) {
      Object.assign(img.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      fix.style.display = "none"; img.style.display = "block";
      simTarget = [r.left + r.width * (.3 + Math.random() * .4), r.top + r.height * (.3 + Math.random() * .4)];
      rec = []; t0 = performance.now(); ok = await watchedSleep(T); samples = rec; rec = null;
    }
    if (!ok && retry < MAX_RETRY) {   // 顔がずれた：中断して同じ写真からやり直す
      retry++;
      await pauseForFace({ trial: i, scene: t.scene, retry, phase: samples.length ? "display" : "fixation", shown_ms: samples.length ? Math.round(performance.now() - t0) : 0 });
      i--; continue;
    }
    // 視線は画像に対する正規化座標 [u, v, ミリ秒] で保存（画像外も残す。解析で除外）
    t.pts = samples.map(([x, y, ts]) => [+((x - r.left) / r.width).toFixed(4), +((y - r.top) / r.height).toFixed(4), Math.round(ts - t0)]);
    t.rect = [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; t.order = i;
    t.retries = retry; if (!ok) t.face_issue = true;
    R.trials.push(t); retry = 0;
  }
  img.style.display = "none"; stageOff();
}

// ---------- アンケート ----------
function formData(form) { return Object.fromEntries(new FormData(form).entries()); }
// 実際に見せたUIの例（同じ風景に各UIを重ねた画像）を並べ、それぞれ5段階で答えてもらう
const RATE_Q = [["attract", "このUIに<b>目を引かれた</b>"], ["obstruct", "このUIで<b>前（道）が見にくかった</b>"]];
let rateOrder = [];
function drawRatings() {
  const ui = STIM.conds.filter(c => c !== "none");
  const scene = STIM.scenes[0];
  rateOrder = shuffle([...ui]);
  $("#uiRate").innerHTML = rateOrder.map((c, k) => `
    <div class="rateCard">
      <img src="${scene.variants["0|" + c].img}" alt="UIの例 ${k + 1}">
      ${RATE_Q.map(([q, label]) => `
        <div class="rateRow"><span class="rateLabel">${label}</span>
          <div class="scale"><span class="end">全くそう思わない</span>
            ${[1, 2, 3, 4, 5].map(v => `<label><input type="radio" name="rate_${q}_${c}" value="${v}"><span>${v}</span></label>`).join("")}
          <span class="end">とてもそう思う</span></div></div>`).join("")}
    </div>`).join("");
}

// ---------- 送信 ----------
async function send() {
  R.finished_at = new Date().toISOString();
  const body = JSON.stringify({ token: C.TOKEN, ...R });
  for (let k = 0; k < 3; k++) {
    try {
      const r = await (await fetch(C.ENDPOINT, { method: "POST", body })).json();   // text/plain で送る（CORS回避）
      if (r.ok) return true;
    } catch (e) {}
    await sleep(1500 * (k + 1));
  }
  return false;
}
function download() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(R)], { type: "application/json" }));
  a.download = `gaze_${R.participant_id}.json`; a.click();
}

// ---------- 全体の流れ ----------
async function main() {
  if (!SIM && (matchMedia("(pointer: coarse)").matches || innerWidth < 900)) { show("#s-device"); return; }
  const stimLoad = loadStimuli();

  show("#s-consent");
  $("#agree").onchange = e => $("#btnConsent").disabled = !e.target.checked;
  await until($("#btnConsent")); log("consent");

  show("#s-env");
  const envc = [...document.querySelectorAll(".envc")];
  envc.forEach(c => c.onchange = () => $("#btnEnv").disabled = !envc.every(x => x.checked));
  await until($("#btnEnv")); R.env_check = envc.map(c => c.checked);

  show("#s-pre");
  while (true) {
    await until($("#btnPre"));
    const d = formData($("#preForm"));
    const miss = ["age", "vision", "glasses_now", "xr", "walkphone"].filter(k => !d[k]);
    if (!miss.length) { R.pre = d; break; }
    $("#preErr").textContent = "未回答の項目があります（性別は任意です）。";
  }

  show("#s-cam");
  while (true) {
    await until($("#btnCam"));
    try { await startGaze(); break; }
    catch (e) { $("#camErr").textContent = "カメラを起動できませんでした。ブラウザのアドレスバー横からカメラを許可して、もう一度押してください。"; }
  }
  if (!SIM) { $("#camHint").style.display = "block"; await waitFaceOk($("#btnCamOk")); $("#camHint").style.display = "none"; }
  try { await document.documentElement.requestFullscreen(); } catch (e) {}
  await stimLoad;
  hideVideo();

  // キャリブレーション → 精度確認（不合格なら最大2回やり直し）
  for (let attempt = 0; ; attempt++) {
    const ms = await calibrate();
    const v = await validate(VALID5); R.calibrations.push({ ...v, calib_ms: ms });
    if (v.ratio <= C.MAX_ERR_RATIO || attempt >= C.MAX_RECALIB) break;
    stageOn(false);
    msg.innerHTML = `視線の読み取りがまだ不安定です。<br>顔の明るさと画面との距離を確かめて、もう一度位置合わせをします。<br><br><button class="primary" id="btnRe">もう一度</button>`;
    msg.style.pointerEvents = "auto"; stage.classList.add("calib");
    await until($("#btnRe")); msg.style.pointerEvents = "none";
  }
  stageOff();

  const list = buildTrials();
  $("#nTrials").textContent = list.length;
  show("#s-task"); await until($("#btnTask"));
  await runTrials(list);
  if (!SIM) webgazer.pause();
  try { await document.exitFullscreen(); } catch (e) {}

  show("#s-post"); drawRatings();
  while (true) {
    await until($("#btnPost"));
    const d = formData($("#postForm"));
    const rateKeys = rateOrder.flatMap(c => RATE_Q.map(([q]) => `rate_${q}_${c}`));
    const miss = ["noticed_ui", "read_ui", "noticed_hazard", "unnatural", "focus", ...rateKeys].filter(k => !d[k]);
    if (!miss.length) {
      const ui_ratings = Object.fromEntries(rateOrder.map(c => [c, Object.fromEntries(RATE_Q.map(([q]) => [q, +d[`rate_${q}_${c}`]]))]));
      for (const k of rateKeys) delete d[k];
      R.post = { ...d, ui_ratings, ui_rating_order: rateOrder }; break;
    }
    $("#postErr").textContent = "未回答の項目があります（感想は任意です）。";
  }

  show("#s-end");
  try { webgazer.end(); } catch (e) {}
  $("#endId").textContent = `参加ID: ${R.participant_id}`;
  if (await send()) {
    $("#endTitle").textContent = "ご協力ありがとうございました";
    $("#endMsg").textContent = "データの送信が完了しました。このページを閉じて終了してください。";
  } else {
    $("#endTitle").textContent = "送信できませんでした";
    $("#endMsg").textContent = "お手数ですが、下のボタンでデータを保存し、実験担当者に送ってください。";
    $("#endDl").style.display = "flex"; $("#btnDl").onclick = download;
  }
}
// どこかで止まったら、理由を画面に出す（参加者には担当者への連絡をお願いする）
function fail(e) {
  console.error(e);
  try { stageOff(); } catch (_) {}
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("on"));
  $("#camHint").style.display = "none";
  const el = $("#s-end"); el.classList.add("on");
  $("#endTitle").textContent = "エラーが発生しました";
  $("#endMsg").textContent = "お手数ですが、この画面を撮影して実験担当者に送ってください。詳細: " + (e && e.message ? e.message : e);
  if (R.trials.length) { $("#endDl").style.display = "flex"; $("#btnDl").onclick = download; }
}
window.addEventListener("unhandledrejection", e => fail(e.reason));
main().catch(fail);
