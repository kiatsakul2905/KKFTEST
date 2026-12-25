/** ออกจากระบบ: ลบ cookie kkf_session */
export async function onRequestPost() {
  const cookie = "kkf_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";
  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Set-Cookie": cookie },
  });
}
