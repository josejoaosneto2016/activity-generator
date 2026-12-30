const { databaseConfigured, supabase } = require('./subscribers');

module.exports = async function releaseEstimate(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido.' });
  }
  try {
    if (databaseConfigured()) {
      const response = await supabase('/rest/v1/activity_generator_release?select=estimate&singleton=eq.true');
      if (response.ok) {
        const rows = await response.json();
        return res.status(200).json({ estimate: rows[0]?.estimate || '' });
      }
    }
  } catch {
    // A página pública pode ser exibida mesmo quando a configuração está indisponível.
  }
  return res.status(503).json({ error: 'Não foi possível consultar o prazo de liberação.' });
};
