/**
 * Post-diagnostic email sequence (Day 0/2/4/6/7) — copy approved as v2 drafts
 * on 2026-12-22, with Day 4 reframed to Hide's own case (his instruction).
 *
 * Scheduling: Resend `scheduled_at` (Resend supports up to 30 days ahead),
 * so all five emails are created at signup time. No cron needed.
 * Cancellation on unsubscribe uses the stored Resend email IDs.
 *
 * Links: per the v2 rules, UTM parameters are only for links that land on
 * usagibucho.com itself. Every link below points at note / Google Forms,
 * where UTMs do not reach our GA4, so links are kept plain and traffic is
 * read from referrers instead.
 *
 * TODO before go-live (see implementation-status.md):
 *   - ARTICLE_DAY2_URL: the "box ceiling" article is not published yet.
 *   - GUIDE_URL: final magazine / playbook URL to confirm.
 *   - Day 4 body: Hide's own 3-axis scores and evaluator reading must be
 *     written in (placeholder below). Do NOT enable the sequence with the
 *     placeholder still in place.
 */

export const LINKS = {
  CHECK_SHEET_URL: "https://forms.gle/oHdDoRM4g8cW3Pcj8", // 3変数チェックシート (Google Form, auto-delivers the PDF)
  ARTICLE_DAY2_URL: "", // TODO: publish the Day 2 article, then paste its URL
  SAMPLE_URL: "https://note.com/cerebro1977/n/n0b37a815cc96", // 個別査定サンプル
  APPLY_URL: "https://note.com/cerebro1977/n/nb95816a5ae26", // 個別査定 申込ページ
  GUIDE_URL: "", // TODO: 『外資キャリアの地図』 magazine / playbook URL
};

const BAND_LABELS = {
  stay: "残る側の材料が、揃っています",
  move: "動く側のシグナルが、強く出ています",
  gap: "決める材料が、まだ足りません",
};

const p = (t) => `<p style="font-family:sans-serif;line-height:1.9">${t}</p>`;
const link = (url, label) =>
  url ? p(`・<a href="${url}">${label}</a>`) : p(`・${label}（リンク準備中）`);

function footer(unsubUrl) {
  return (
    p("うさぎ部長") +
    `<p style="font-family:sans-serif;font-size:12px;color:#666">このメールは、無料診断後の案内として登録いただいた方へお送りしています。配信の停止は<a href="${unsubUrl}">こちら</a>からいつでもできます。</p>`
  );
}

/** Steps in send order. `day` is the offset in days from signup. */
export const SEQUENCE_DAYS = [
  {
    day: 0,
    subject: "診断の詳細解説と、3変数チェックシートをお送りします",
    body: ({ band, unsubUrl }) =>
      p("診断お疲れさまでした。うさぎ部長です。") +
      p(
        `先ほどの読み（結果の種類：${BAND_LABELS[band] || band}）は、評価会議で実際に見られる3つの条件——抜けられるか、推す人がいるか、枠と順番——に照らした大まかな現在地です。断定はしません。ただ、昇進も年収も、あなたがいない部屋で決まる以上、「実績を積めば自然に上がる」とは限らない、という点だけは先にお伝えしておきます。`
      ) +
      p("約束した資料をお送りします。") +
      link(LINKS.CHECK_SHEET_URL, "3変数チェックシート") +
      p("年収は、才能より先に業種・ロール・地域で決まります。まず自分の数字を3分で埋めてみてください。埋まらない欄があれば、そこが次の材料です。") +
      p("このメールは、診断後に登録いただいた方へ5通だけお送りする案内の1通目です。不要であれば、末尾からいつでも止められます。") +
      footer(unsubUrl),
  },
  {
    day: 2,
    subject: "最高評価でも、昇進と年収が止まる理由",
    body: ({ unsubUrl }) =>
      p("最高評価をもらったのに、昇進も年収も動かなかった。そういう相談は珍しくありません。") +
      p("理由の多くは成果不足ではありません。グレードや職種レンジという「箱」の天井に当たっているケースです。箱の中では、どれだけ成果を積んでも上限は動きません。評価会議で止まるのは、成果が足りない人ではなく、箱の読み違いをしている人です。") +
      p("見分け方はシンプルです。同じグレードの同僚が、過去にどこまで上がったか。そこが天井の目安になります。チェックシートの数字と並べてみてください。") +
      p("詳しくはこちらの記事に書きました。") +
      link(LINKS.ARTICLE_DAY2_URL, "最高評価でも、昇進と年収が止まる理由（記事）") +
      footer(unsubUrl),
  },
  {
    day: 4,
    subject: "私自身を、個別査定にかけてみました",
    body: ({ unsubUrl }) =>
      p("個別査定（¥5,000）で何が返ってくるのか、申込前に把握できるよう、私自身を同じ査定にかけてみました。") +
      // TODO (Hide): replace this paragraph with his real 3-axis scores and
      // the evaluator reading of his own case before the sequence goes live.
      p("【差し替え予定】3軸レーダー（自己イメージ／心の筋力／広い視野）の私自身のスコアと、評価する側からの読みを、ここにそのまま載せます。") +
      p("読みどころは3点です。面談で伺った経歴と現職の条件を、3軸のレーダーで現在地として示すこと。残る場合と動く場合、両方の年収レンジを、オファーのレンジを決める側の視点で読むこと。そして「届け方の査定」——上司が評価会議で語れる場面になっているかどうかです。") +
      p("交付は面談後3営業日以内です。") +
      link(LINKS.SAMPLE_URL, "個別査定のサンプル（私自身の結果）") +
      footer(unsubUrl),
  },
  {
    day: 6,
    subject: "個別査定のご案内（毎月5名まで）",
    body: ({ unsubUrl }) =>
      p("個別査定の申込を受け付けています。毎月5名までというのは運用上の上限で、面談と交付の質を保つための枠です。") +
      p("よくある懸念に先に答えます。お名前や会社名を公開することはありません。面談内容が外部に出ることもありません。査定料¥5,000は、その後コーチングに進む場合、全額を充当します。つまり査定は、コーチングの入口であると同時に、単体でも現在地が分かる設計です。") +
      p("申込はこちらからどうぞ。") +
      link(LINKS.APPLY_URL, "個別査定に申し込む") +
      p("今すぐでなくても構いません。ただ、評価の確定時期や組織変更の直後は、材料の鮮度が一番高い時期です。") +
      footer(unsubUrl),
  },
  {
    day: 7,
    subject: "診断後のメールは、これで最後です",
    body: ({ unsubUrl }) =>
      p("診断後の案内は、このメールで最後です。ここからは週1回の週報で、評価会議の裏側と外資キャリアの読みをお届けします。無言で混ぜることはしません。") +
      p("査定に進むほどではないが、まず地図だけ手に入れたい方へ。¥500のガイド（マガジン「外資キャリアの地図」／30・60・90プレイブック）があります。必須のステップではありません。必要なときにどうぞ。") +
      link(LINKS.GUIDE_URL, "¥500ガイドを見る") +
      p("診断へのご参加、ありがとうございました。") +
      footer(unsubUrl),
  },
];

export function renderEmail(step, ctx) {
  return { subject: step.subject, html: step.body(ctx) };
}
