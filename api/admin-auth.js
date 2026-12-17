import { getStorageStatus, verifyAdminPasscode, extractAdminPasscode } from './_storage.js';

export default async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = body.trim() ? JSON.parse(body) : {};
    } catch {
      return res.status(400).json({ error: 'Некорректный формат запроса' });
    }
  }

  if (!verifyAdminPasscode(extractAdminPasscode(req, body))) {
    return res.status(401).json({ error: 'Неверный пароль доступа' });
  }

  return res.status(200).json({
    authorized: true,
    storage: getStorageStatus()
  });
}