/**
 * ด่านตรวจสิทธิ์ก่อนทุกคำขอ (Cloudflare Pages Functions middleware)
 *
 * ปัญหาเดิม: API ใต้ /api/* ทั้งหมด (รวม POST/PUT/DELETE และการลบข้อมูลเป็นชุดที่ /api/process/morder)
 * ไม่มีการตรวจสิทธิ์เลย ใครก็อ่าน/แก้/ลบฐานข้อมูลคำสั่งซื้อได้
 *
 * กติกาใหม่: ทั้งเว็บเป็นระบบหลังบ้าน ต้องล็อกอินก่อนทั้งหมด
 *  - ปล่อยผ่านเฉพาะ: หน้า login, ไฟล์ CSS ของหน้า login, และ API login/logout
 *  - คำขออื่น ๆ ต้องมี cookie "kkf_session" ที่ตรงกับ ADMIN_SESSION_SECRET
 *      • /api/* ที่ไม่ผ่าน -> ตอบ 401
 *      • หน้าเว็บที่ไม่ผ่าน -> เด้งไป /login.html
 */

const OPEN_PATHS = new Set([
  "/login.html",
  "/gb.css",
  "/api/auth/login",
  "/api/auth/logout",
]);

// เทียบสตริงแบบ constant-time กัน timing attack
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const path = new URL(request.url).pathname;

  if (OPEN_PATHS.has(path)) return next();

  const secret = env.ADMIN_SESSION_SECRET;
  const authed = !!secret && safeEqual(readCookie(request, "kkf_session"), secret);
  if (authed) return next();

  if (path.startsWith("/api/")) {
    return new Response(
      JSON.stringify({ error: "Unauthorized: ต้องล็อกอินแอดมินก่อน" }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }
  return Response.redirect(new URL("/login.html", request.url).toString(), 302);
}
