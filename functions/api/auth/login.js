/**
 * ล็อกอินแอดมิน: รับรหัสผ่าน เทียบกับ ADMIN_PASSWORD ใน env
 * ถ้าถูก -> ตั้ง cookie "kkf_session" = ADMIN_SESSION_SECRET (httpOnly) ให้ 7 วัน
 * ด่าน _middleware.js จะเทียบ cookie นี้ก่อนยอมให้เข้าหน้าเว็บหรือเรียก API
 */

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) {
    // ยังไม่ตั้งค่า env -> ตอบกลาง ๆ ไม่บอกว่าขาดตัวแปรอะไร
    return new Response(JSON.stringify({ error: "Service unavailable" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }

  let password = "";
  try {
    const body = await request.json();
    password = typeof body?.password === "string" ? body.password : "";
  } catch {
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!safeEqual(password, env.ADMIN_PASSWORD)) {
    return new Response(JSON.stringify({ error: "รหัสผ่านไม่ถูกต้อง" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const maxAge = 60 * 60 * 24 * 7; // 7 วัน
  const cookie =
    `kkf_session=${encodeURIComponent(env.ADMIN_SESSION_SECRET)}; ` +
    `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Set-Cookie": cookie },
  });
}
