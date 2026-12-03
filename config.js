// 実験の設定（ここだけ書き換えれば動く）
window.CONFIG = {
  ENDPOINT: "https://script.google.com/macros/s/AKfycbzuAcRqCjkP2WMfOdkzUPLVN2s8dJLMjRUjqZ4U3nF8Wc2RErYyXW3ktGc1ueEqtfGZAg/exec",   // Apps Script の …/exec
  TOKEN: "walkmr2026",                                    // Code.gs の TOKEN と同じ
  STIMULI: "stimuli/stimuli.json",                        // 刺激の一覧
  DISPLAY_MS: 3000,           // 1枚の表示時間（通知が来た直後の視線を見る）
  FIXATION_MS: 1000,          // 画像の前の「＋」の時間
  FIX_JITTER: 0.15,           // 「＋」の位置を画像中央から±何割ずらすか（中央バイアス対策）
  N_CHECKS: 2,                // 本番の途中で精度を確かめる回数
  CALIB_ROUNDS: 5,            // キャリブレーションの周回数（9点 × 5周）
  MAX_ERR_RATIO: 0.25,        // 精度確認の合格ライン（画像一辺に対する誤差の割合）
  MAX_RECALIB: 2,             // やり直しの最大回数
  FACE_MIN_WIDTH: 0.30,       // 顔の幅が映像の幅のこの割合以上で「近さOK」（小さいほど遠くても通る）
  // 使うUI条件。ハザード（あり／なし）× この数 が1人の中の条件数になる。null なら stimuli.json の全条件
  // UIなし／中央・大・濃い／中央・中・薄い／右上・小／下・3枚重ね
  CONDS: ["none", "MC_L_a90_n1", "MC_M_a30_n1", "TR_S_a60_n1", "BC_M_a60_n3"],
};
