const SUPABASE_URL = 'https://vqimjctsfgncertfzqtp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_96sOYIhhPFIIBxeGLgJRdg_TqvNUwiy';
const REPO = 'hannesassarsson/garmin-bridge';

const WORKFLOWS = {
  sync: { file: 'garmin-sync.yml', inputs: { mode: 'daily' } },
  morning: { file: 'coach-morning-check.yml', inputs: { force: 'true' } },
  evening: { file: 'coach-evening-check.yml', inputs: { force: 'true' } },
  passes: { file: 'coach-analysis.yml', inputs: {} },
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Endast POST tillåts.' });
  }

  const { token, action } = req.body ?? {};
  if (typeof token !== 'string' || token.length < 20 || !WORKFLOWS[action]) {
    return res.status(400).json({ error: 'Ogiltig begäran.' });
  }

  // Verify the same personal access token used by Coach OS before allowing a workflow run.
  try {
    const verify = await fetch(`${SUPABASE_URL}/rest/v1/rpc/coach_feed`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token }),
    });
    if (!verify.ok) return res.status(401).json({ error: 'Åtkomstnyckeln godkändes inte.' });
    await verify.arrayBuffer();
  } catch {
    return res.status(503).json({ error: 'Kunde inte verifiera åtkomsten just nu.' });
  }

  const githubToken = process.env.COACH_GITHUB_TOKEN;
  if (!githubToken) return res.status(503).json({ error: 'Manuell körning är inte konfigurerad på servern ännu.' });

  const workflow = WORKFLOWS[action];
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${workflow.file}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${githubToken}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main', inputs: workflow.inputs }),
    });
    if (response.status !== 204) {
      // Do not return upstream details that might contain sensitive configuration.
      return res.status(502).json({ error: `GitHub kunde inte starta körningen (HTTP ${response.status}).` });
    }
    return res.status(202).json({ accepted: true, action });
  } catch {
    return res.status(502).json({ error: 'Kunde inte kontakta GitHub Actions.' });
  }
}
