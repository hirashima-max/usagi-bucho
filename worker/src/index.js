/**
 * usagi-form — receives form posts from the うさぎ部長 site,
 * verifies a Cloudflare Turnstile token, then emails via Resend.
 *
 * Accepts multipart/form-data or JSON with:
 *   form:  "contact" | "newsletter" | "diagnosis"
 *   name, email, message, interest (contact)
 *   name, email (newsletter)
 *   email, band (diagnosis — post-diagnostic sequence signup;
 *     band is "stay" | "move" | "gap". The diagnosis answers themselves
 *     are never sent by the page and never stored here.)
 *   cf-turnstile-response  (Turnstile token)
 *   _honey                 (honeypot, must be empty)
 *
 * Also serves GET /u?t=<token> — unsubscribe for the diagnosis sequence.
 */

import { SEQUENCE_DAYS, renderEmail } from "./sequence.js";

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extra },
  });

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return {
    ok,
    headers: {
      "access-control-allow-origin": ok ? origin : allowed[0] || "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400",
      vary: "origin",
    },
  };
}

async function readBody(request) {
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) return await request.json();
  const fd = await request.formData();
  return Object.fromEntries(fd.entries());
}

async function verifyTurnstile(token, ip, secret) {
  if (!secret) return { success: true, skipped: true }; // not configured yet
  if (!token) return { success: false };
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  return await r.json();
}

async function sendMail(env, { to, subject, html, replyTo, scheduledAt }) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env.FROM_EMAIL,
      to: [to],
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
      // Resend accepts scheduled_at up to 30 days ahead (ISO 8601).
      ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
    }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
  return await r.json();
}

async function cancelScheduled(env, id) {
  try {
    await fetch(`https://api.resend.com/emails/${id}/cancel`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}` },
    });
  } catch {
    // Already sent or already cancelled — nothing to do.
  }
}

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || ""));

const SIGNUP_KEY = (email) => "signup:" + email.toLowerCase();

async function loadSignup(env, email) {
  if (!env.SIGNUPS) return null;
  const raw = await env.SIGNUPS.get(SIGNUP_KEY(email));
  return raw ? JSON.parse(raw) : null;
}

async function saveSignup(env, rec) {
  if (!env.SIGNUPS) return;
  await env.SIGNUPS.put(SIGNUP_KEY(rec.email), JSON.stringify(rec));
  await env.SIGNUPS.put("token:" + rec.token, rec.email.toLowerCase());
}

async function unsubscribe(env, token) {
  if (!env.SIGNUPS || !token) return false;
  const email = await env.SIGNUPS.get("token:" + token);
  if (!email) return false;
  const rec = await loadSignup(env, email);
  if (!rec) return false;
  rec.unsubscribed = true;
  for (const id of rec.emailIds || []) await cancelScheduled(env, id);
  rec.emailIds = [];
  await saveSignup(env, rec);
  return true;
}

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);

    // Unsubscribe link from sequence emails (no Origin header — plain GET).
    if (request.method === "GET" && reqUrl.pathname === "/u") {
      const done = await unsubscribe(env, reqUrl.searchParams.get("t") || "");
      const msg = done
        ? "配信を停止しました。ありがとうございました。"
        : "リンクが確認できませんでした。お手数ですが、このメールへの返信でお知らせください。";
      return new Response(
        `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><title>配信停止｜うさぎ部長</title></head><body style="font-family:sans-serif;line-height:1.9;padding:40px 20px"><p>${msg}</p><p><a href="https://usagibucho.com/">うさぎ部長トップへ</a></p></body></html>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
      );
    }

    const origin = request.headers.get("origin") || "";
    const c = cors(origin, env);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: c.headers });
    if (request.method !== "POST") return json({ ok: false, error: "method" }, 405, c.headers);
    if (!c.ok) return json({ ok: false, error: "origin" }, 403, c.headers);

    let d;
    try { d = await readBody(request); } catch { return json({ ok: false, error: "body" }, 400, c.headers); }

    // Honeypot: bots fill hidden fields
    if (d._honey) return json({ ok: true }, 200, c.headers);

    const form = d.form === "newsletter" ? "newsletter" : d.form === "diagnosis" ? "diagnosis" : "contact";
    const email = String(d.email || "").trim().slice(0, 200);
    // The diagnosis signup intentionally has no name field: the page sends
    // only the email address and the result band.
    const name = form === "diagnosis" ? "" : String(d.name || "").trim().slice(0, 100);
    if (!isEmail(email) || (form !== "diagnosis" && !name)) return json({ ok: false, error: "invalid" }, 400, c.headers);

    const ip = request.headers.get("cf-connecting-ip");
    const ts = await verifyTurnstile(d["cf-turnstile-response"], ip, env.TURNSTILE_SECRET);
    if (!ts.success) return json({ ok: false, error: "turnstile" }, 403, c.headers);

    if (!env.RESEND_API_KEY) return json({ ok: false, error: "not_configured" }, 500, c.headers);

    const when = new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });

    try {
      if (form === "diagnosis") {
        const band = ["stay", "move", "gap"].includes(d.band) ? d.band : null;
        if (!band) return json({ ok: false, error: "invalid" }, 400, c.headers);

        // Re-signup replaces the old record: cancel anything still pending.
        const prev = await loadSignup(env, email);
        if (prev && !prev.unsubscribed) {
          for (const id of prev.emailIds || []) await cancelScheduled(env, id);
        }

        const rec = {
          email,
          band,
          ts: Date.now(),
          token: crypto.randomUUID(),
          unsubscribed: false,
          emailIds: [],
        };
        await saveSignup(env, rec);

        const BAND_LABELS = {
          stay: "残る側の材料が、揃っています",
          move: "動く側のシグナルが、強く出ています",
          gap: "決める材料が、まだ足りません",
        };
        const bandLabel = BAND_LABELS[band];

        await sendMail(env, {
          to: env.OWNER_EMAIL,
          subject: `【うさぎ部長サイト】診断後メール登録：${bandLabel}`,
          replyTo: email,
          html: `<h2>診断後メール登録</h2>
<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif">
<tr><td><b>メール</b></td><td>${esc(email)}</td></tr>
<tr><td><b>診断結果</b></td><td>${esc(bandLabel)}</td></tr>
<tr><td><b>日時</b></td><td>${esc(when)}</td></tr>
</table>`,
        });

        // Schedule the 5-email sequence only once sending to subscribers is
        // actually possible (verified domain in FROM_EMAIL). Until then the
        // signup is stored and the owner is notified, but nothing is sent to
        // the subscriber — see SEQUENCE_ENABLED in wrangler.toml.
        if (env.SEQUENCE_ENABLED === "true") {
          const unsubUrl = `${env.WORKER_BASE_URL || ""}/u?t=${rec.token}`;
          for (const step of SEQUENCE_DAYS) {
            const msg = renderEmail(step, { band, unsubUrl });
            const scheduledAt =
              step.day === 0 ? null : new Date(rec.ts + step.day * 86400000).toISOString();
            const res = await sendMail(env, {
              to: email,
              subject: msg.subject,
              html: msg.html,
              ...(scheduledAt ? { scheduledAt } : {}),
            });
            if (res && res.id) rec.emailIds.push(res.id);
          }
          await saveSignup(env, rec);
        }
        return json({ ok: true }, 200, c.headers);
      }

      if (form === "newsletter") {
        await sendMail(env, {
          to: env.OWNER_EMAIL,
          subject: `【うさぎ部長サイト】メルマガ登録: ${name}`,
          replyTo: email,
          html: `<h2>メルマガ登録</h2>
<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif">
<tr><td><b>お名前</b></td><td>${esc(name)}</td></tr>
<tr><td><b>メール</b></td><td>${esc(email)}</td></tr>
<tr><td><b>日時</b></td><td>${esc(when)}</td></tr>
<tr><td><b>IP</b></td><td>${esc(ip)}</td></tr>
</table>`,
        });
        if (env.SEND_WELCOME === "true") {
          await sendMail(env, {
            to: email,
            subject: "【うさぎ部長】登録ありがとうございます ― 読書リストはこちら",
            html: `<p>${esc(name)} さん</p>
<p>メルマガへのご登録ありがとうございます。登録特典の読書リストはこちらです。</p>
<p><a href="${esc(env.GIFT_URL)}">${esc(env.GIFT_URL)}</a></p>
<p>外資の年収と評価の仕組みについて、不定期でお届けします。<br>うさぎ部長</p>`,
          });
        }
        return json({ ok: true, url: env.GIFT_URL }, 200, c.headers);
      }

      // contact
      const message = String(d.message || "").trim().slice(0, 5000);
      const interest = String(d.interest || "").trim().slice(0, 100);
      if (!message) return json({ ok: false, error: "invalid" }, 400, c.headers);
      await sendMail(env, {
        to: env.OWNER_EMAIL,
        subject: `【うさぎ部長サイト】新しい相談: ${name}`,
        replyTo: email,
        html: `<h2>新しい相談</h2>
<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif">
<tr><td><b>お名前</b></td><td>${esc(name)}</td></tr>
<tr><td><b>メール</b></td><td>${esc(email)}</td></tr>
<tr><td><b>ご希望</b></td><td>${esc(interest)}</td></tr>
<tr><td><b>日時</b></td><td>${esc(when)}</td></tr>
<tr><td><b>IP</b></td><td>${esc(ip)}</td></tr>
</table>
<h3>今、迷っていること</h3>
<p style="white-space:pre-wrap;font-family:sans-serif">${esc(message)}</p>`,
      });
      return json({ ok: true }, 200, c.headers);
    } catch (e) {
      return json({ ok: false, error: "send_failed", detail: String(e.message || e) }, 502, c.headers);
    }
  },
};
