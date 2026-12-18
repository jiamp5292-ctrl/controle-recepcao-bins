import { neon } from '@neondatabase/serverless';

const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};
const reply = (statusCode, body) => ({ statusCode, headers, body: JSON.stringify(body) });

export const handler = async (event) => {
  const expectedPassword = process.env.APP_ACCESS_PASSWORD;
  const supplied = (event.headers?.authorization || event.headers?.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!expectedPassword) return reply(503, { error: 'APP_ACCESS_PASSWORD não foi configurada no Netlify.' });
  if (!supplied || supplied !== expectedPassword) return reply(401, { error: 'Senha de acesso inválida.' });
  if (!process.env.DATABASE_URL) return reply(503, { error: 'DATABASE_URL não foi configurada no Netlify.' });

  try {
    const sql = neon(process.env.DATABASE_URL);
    if (event.httpMethod === 'GET') {
      const rows = await sql`SELECT data, revision FROM public.recepcao_bins_state WHERE id = 1`;
      return reply(200, rows.length ? { data: rows[0].data, revision: Number(rows[0].revision) } : { data: null, revision: 0 });
    }
    if (event.httpMethod === 'PUT') {
      let input;
      try { input = JSON.parse(event.body || '{}'); }
      catch { return reply(400, { error: 'Corpo JSON inválido.' }); }
      if (!input.data || typeof input.data !== 'object' || !Number.isInteger(Number(input.revision)) || Number(input.revision) < 0) {
        return reply(400, { error: 'Dados ou revisão inválidos.' });
      }
      const revision = Number(input.revision);
      const rows = await sql`
        INSERT INTO public.recepcao_bins_state (id, data, revision, updated_at)
        VALUES (1, ${JSON.stringify(input.data)}::jsonb, 1, NOW())
        ON CONFLICT (id) DO UPDATE
          SET data = EXCLUDED.data,
              revision = public.recepcao_bins_state.revision + 1,
              updated_at = NOW()
          WHERE public.recepcao_bins_state.revision = ${revision}
        RETURNING revision
      `;
      if (!rows.length) return reply(409, { error: 'Os dados foram alterados por outra sessão. Atualize a página antes de continuar.' });
      return reply(200, { ok: true, revision: Number(rows[0].revision) });
    }
    return reply(405, { error: 'Método não permitido.' });
  } catch (error) {
    console.error('Neon database error:', error);
    return reply(500, { error: 'Erro interno ao acessar o banco de dados.' });
  }
};
