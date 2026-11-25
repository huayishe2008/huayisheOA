// Cloudflare Worker：定时唤醒 Zeabur 上的话艺社 OA，触发周报 / 月复盘任务。
// 变量：OA_BASE_URL、CRON_SECRET。定时器在 wrangler.toml 或 Dashboard 中配置。
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(env));
  },

  async fetch(request, env) {
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405 });
    if (String(request.headers.get('x-admin-key') || '') !== String(env.CRON_SECRET || '')) {
      return new Response('unauthorized', { status: 403 });
    }
    const result = await runCron(env);
    return Response.json(result);
  },
};

async function runCron(env) {
  if (!env.OA_BASE_URL || !env.CRON_SECRET) {
    return { ok: false, error: '缺少 OA_BASE_URL 或 CRON_SECRET' };
  }
  const url = String(env.OA_BASE_URL).replace(/\/$/, '') + '/api/internal/cron';
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'x-cron-key': env.CRON_SECRET },
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, body: text.slice(0, 500) };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
