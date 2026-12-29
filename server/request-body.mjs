const maxBytes = 65536;
const refuse = (status, error) => ({ status, error });

// Reads the whole request before any database work, so a slow or unfinished
// upload holds up only itself. Returns { body } or { status, error }.
export async function readRequestBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) return refuse(415, 'Wymagany format JSON.');
  let body;
  // Vercel Functions pre-parse JSON requests and consume the request stream.
  // Support that form as well as the raw Node HTTP stream used locally.
  // Its getter throws on malformed JSON.
  let parsed;
  try { parsed = req.body; } catch { return refuse(400, 'Niepoprawne dane.'); }
  if (parsed !== undefined) {
    const raw = typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) return refuse(413, 'Za duże żądanie.');
    try { body = typeof parsed === 'string' ? JSON.parse(raw) : parsed; }
    catch { return refuse(400, 'Niepoprawne dane.'); }
  } else {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) return refuse(413, 'Za duże żądanie.');
      chunks.push(buffer);
    }
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return refuse(400, 'Niepoprawne dane.'); }
  }
  return body && typeof body === 'object' && !Array.isArray(body) ? { body } : refuse(400, 'Niepoprawne dane.');
}
