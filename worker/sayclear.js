/* Say It Clearly – pronunciation scoring helper (Cloudflare Worker).
   The page POSTs a 16 kHz mono WAV of the learner's take plus the sentence it should be;
   this Worker forwards it to Azure Speech pronunciation assessment and returns Azure's JSON.
   The Azure key lives only here, as the secret AZURE_KEY (never in the page or the repo).
   Optional plain variable AZURE_REGION (default westus). */
const ORIGINS = ['https://mnghhub.github.io'];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    const json = (o, status = 200) =>
      new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);

    // Natural voice: GET /tts?text=...&slow=1 returns an MP3 (Azure neural voice).
    if (req.method === 'GET' && url.pathname === '/tts') {
      if (!env.AZURE_KEY) return json({ error: 'AZURE_KEY secret is not set on the Worker' }, 500);
      const text = (url.searchParams.get('text') || '').trim().slice(0, 200);
      if (!text) return json({ error: 'missing text' }, 400);
      const slow = url.searchParams.get('slow') === '1';
      const voice = env.AZURE_VOICE || 'en-US-JennyNeural';
      const x = s => s.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
      const ssml = `<speak version="1.0" xml:lang="en-US"><voice name="${voice}"><prosody rate="${slow ? '-35%' : '-5%'}">${x(text)}</prosody></voice></speak>`;
      const region = env.AZURE_REGION || 'westus';
      const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': env.AZURE_KEY,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          'User-Agent': 'sayclear',
        },
        body: ssml,
      });
      if (!r.ok) return json({ error: 'azure tts ' + r.status, detail: (await r.text()).slice(0, 300) }, 502);
      return new Response(r.body, {
        headers: { ...cors, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=2592000' },
      });
    }

    // Health check: open the Worker URL in a browser to see if the key is set.
    if (req.method === 'GET') return json({ ok: true, keySet: !!env.AZURE_KEY, region: env.AZURE_REGION || 'westus', tts: true });

    if (req.method !== 'POST' || url.pathname !== '/assess') return json({ error: 'not found' }, 404);
    if (origin && !ORIGINS.includes(origin)) return json({ error: 'forbidden' }, 403);
    if (!env.AZURE_KEY) return json({ error: 'AZURE_KEY secret is not set on the Worker' }, 500);

    const text = (url.searchParams.get('text') || '').trim().slice(0, 300);
    if (!text) return json({ error: 'missing text' }, 400);
    const audio = await req.arrayBuffer();
    if (audio.byteLength < 1000 || audio.byteLength > 1_500_000) return json({ error: 'audio too short or too long' }, 400);

    const cfg = {
      ReferenceText: text,
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      EnableMiscue: 'True',
      NBestPhonemeCount: 5,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(cfg));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);

    const region = env.AZURE_REGION || 'westus';
    const r = await fetch(
      `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': env.AZURE_KEY,
          'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
          'Pronunciation-Assessment': btoa(bin),
          Accept: 'application/json',
        },
        body: audio,
      },
    );
    const body = await r.text();
    if (!r.ok) return json({ error: 'azure ' + r.status, detail: body.slice(0, 300) }, 502);
    return new Response(body, { headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};
