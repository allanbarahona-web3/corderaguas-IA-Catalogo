module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.status(405).end(); return; }
  const filename = req.query.filename;
  const download = req.query.download;
  if (typeof filename !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/.test(filename)) { res.status(404).end(); return; }
  if (download !== undefined && download !== '1') { res.status(400).end(); return; }
  try {
    const origin = new URL(process.env.PUBLIC_API_URL || '');
    if (origin.protocol !== 'https:' || origin.origin !== process.env.PUBLIC_API_URL) throw new Error('invalid API origin');
    const target = new URL('/fichas-tecnicas/' + filename, origin);
    if (download === '1') target.searchParams.set('download', '1');
    const upstream = await fetch(target, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5000) });
    if (upstream.status !== 302) { res.status(upstream.status === 404 ? 404 : 503).end(); return; }
    const location = new URL(upstream.headers.get('location'));
    if (location.protocol !== 'https:') throw new Error('invalid redirect');
    res.setHeader('Location', location.href);
    res.status(302).end();
  } catch { res.status(503).end(); }
};
